'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { TodoList, TodoTask, TodoTaskPriority, TodoTaskRecurrence, TodoTaskType } from '@finora/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { CalendarClock, Plus, Calendar } from 'lucide-react';
import { TodoNavigationTabs } from '@/components/todo/todo-navigation-tabs';
import { TodoTaskItem } from '@/components/todo/todo-task-item';
import { TodoTaskDialog } from '@/components/todo/todo-task-dialog';
import { TodoDeleteDialog } from '@/components/todo/todo-delete-dialog';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { emitDataChange, useDataSync } from '@/lib/data-sync';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface UpcomingGroup {
  date: string;
  tasks: TodoTask[];
}

interface UpcomingData {
  upcomingGroups: UpcomingGroup[];
}

export default function UpcomingTodoPage() {
  const [groups, setGroups] = useState<UpcomingGroup[]>(() => {
    const cached = getCachedData<UpcomingData>(`${getApiUrl()}/api/v1/todo/upcoming`);
    return cached ? cached.data.upcomingGroups : [];
  });
  const [lists, setLists] = useState<TodoList[]>([]);
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(`${getApiUrl()}/api/v1/todo/upcoming`);
  });

  // Task Dialog (Add / Edit)
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TodoTask | null>(null);

  // Delete Task Dialog
  const [deleteTaskDialogOpen, setDeleteTaskDialogOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState<TodoTask | null>(null);
  const [isDeletingTask, setIsDeletingTask] = useState(false);

  const fetchUpcoming = useCallback(async (forceNetwork = false) => {
    try {
      const result = await cachedFetch<UpcomingData>(
        `${getApiUrl()}/api/v1/todo/upcoming`,
        undefined,
        { force: forceNetwork, topics: ['todo'] }
      );
      const upcomingData = (result as any)?.data ? (result as any).data : result;
      if (upcomingData && Array.isArray(upcomingData.upcomingGroups)) {
        setGroups(upcomingData.upcomingGroups);
      }
    } catch {
      toast.error('Failed to load upcoming tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLists = useCallback(async () => {
    try {
      const result = await cachedFetch<TodoList[]>(
        `${getApiUrl()}/api/v1/todo/lists`,
        undefined,
        { topics: ['todo'] }
      );
      const listsData = Array.isArray(result) ? result : (result as any)?.data;
      if (Array.isArray(listsData)) {
        setLists(listsData);
      }
    } catch {
      // non-critical
    }
  }, []);

  useEffect(() => {
    fetchUpcoming();
    fetchLists();
  }, [fetchUpcoming, fetchLists]);

  useDataSync(() => {
    fetchUpcoming(true);
  }, ['todo']);

  const formatDateHeader = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      const target = new Date(y, m - 1, d);
      return target.toLocaleDateString('en-IN', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  // Toggle Task Completion
  const handleToggleTask = async (task: TodoTask) => {
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks/${task.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          completed: !task.isCompleted,
          scheduledDate: task.scheduledDate,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error?.message || 'Failed to toggle task');
      } else {
        emitDataChange('todo');
        fetchUpcoming(true);
      }
    } catch {
      toast.error('Network error toggling task');
    }
  };

  // Save Task (Create or Edit Dialog)
  const handleSaveTaskDialog = async (taskData: {
    listId: string;
    title: string;
    description?: string;
    priority: TodoTaskPriority;
    dueDate?: string | null;
    taskType: TodoTaskType;
    recurrence: TodoTaskRecurrence;
    recurrenceDays?: number[];
  }): Promise<boolean> => {
    const isEditing = Boolean(editingTask);
    const url = isEditing
      ? `${getApiUrl()}/api/v1/todo/tasks/${editingTask!.id}`
      : `${getApiUrl()}/api/v1/todo/tasks`;

    const method = isEditing ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(taskData),
    });

    const json = await res.json();
    if (res.ok && json.success) {
      toast.success(isEditing ? 'Task updated' : 'Task created');
      emitDataChange('todo');
      fetchUpcoming(true);
      return true;
    } else {
      toast.error(json.error?.message || 'Failed to save task');
      return false;
    }
  };

  // Confirm Delete Task
  const handleConfirmDeleteTask = async () => {
    if (!deletingTask) return;
    try {
      setIsDeletingTask(true);
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks/${deletingTask.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success('Task deleted');
        setDeleteTaskDialogOpen(false);
        setDeletingTask(null);
        emitDataChange('todo');
        fetchUpcoming(true);
      } else {
        toast.error(json.error?.message || 'Failed to delete task');
      }
    } catch {
      toast.error('Network error deleting task');
    } finally {
      setIsDeletingTask(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Navigation Sub-Tabs */}
      <TodoNavigationTabs />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <CalendarClock className="h-6 w-6 text-primary" />
            <span>Upcoming</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Tasks, deadlines, and recurring schedules planned across the next 14 days.
          </p>
        </div>

        {lists.length > 0 && (
          <Button
            size="sm"
            onClick={() => {
              setEditingTask(null);
              setTaskDialogOpen(true);
            }}
            className="gap-1.5 shadow-xs shrink-0 self-start sm:self-center"
          >
            <Plus className="h-4 w-4" />
            <span>Add Task</span>
          </Button>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && groups.length === 0 && (
        <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border border-dashed border-border bg-card/30">
          <Calendar className="h-10 w-10 text-muted-foreground/60 mb-3" />
          <h2 className="text-base font-semibold text-foreground">No upcoming tasks scheduled</h2>
          <p className="text-xs text-muted-foreground max-w-sm mt-1">
            Tasks with future due dates or scheduled recurring days will appear organized here.
          </p>
        </div>
      )}

      {/* Grouped Date Sections */}
      {!loading && groups.length > 0 && (
        <div className="space-y-6">
          {groups.map((group) => (
            <div key={group.date} className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground border-b border-border/60 pb-1.5">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                <span>{formatDateHeader(group.date)}</span>
                <span className="text-muted-foreground font-normal">({group.tasks.length})</span>
              </div>

              <div className="space-y-2">
                {group.tasks.map((task) => (
                  <TodoTaskItem
                    key={`${task.id}-${group.date}`}
                    task={task}
                    showList={true}
                    onToggle={handleToggleTask}
                    onEdit={(t) => {
                      setEditingTask(t);
                      setTaskDialogOpen(true);
                    }}
                    onDelete={(t) => {
                      setDeletingTask(t);
                      setDeleteTaskDialogOpen(true);
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Task Dialog */}
      <TodoTaskDialog
        open={taskDialogOpen}
        onOpenChange={setTaskDialogOpen}
        task={editingTask}
        lists={lists}
        defaultListId={lists[0]?.id}
        onSave={handleSaveTaskDialog}
      />

      {/* Delete Task Confirmation */}
      <TodoDeleteDialog
        open={deleteTaskDialogOpen}
        onOpenChange={setDeleteTaskDialogOpen}
        title="Delete Task"
        description={
          deletingTask
            ? `Are you sure you want to delete "${deletingTask.title}"?`
            : 'Are you sure you want to delete this task?'
        }
        confirmLabel="Delete Task"
        isDeleting={isDeletingTask}
        onConfirm={handleConfirmDeleteTask}
      />
    </div>
  );
}
