'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { TodoList, TodoTask, TodoTaskPriority, TodoTaskRecurrence, TodoTaskType } from '@finora/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Sun, Plus, AlertCircle, CheckCircle2, Calendar } from 'lucide-react';
import { TodoNavigationTabs } from '@/components/todo/todo-navigation-tabs';
import { TodoTaskItem } from '@/components/todo/todo-task-item';
import { TodoTaskInlineInput } from '@/components/todo/todo-task-inline-input';
import { TodoTaskDialog } from '@/components/todo/todo-task-dialog';
import { TodoDeleteDialog } from '@/components/todo/todo-delete-dialog';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { emitDataChange, useDataSync } from '@/lib/data-sync';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface MyDayData {
  date: string;
  overdue: TodoTask[];
  today: TodoTask[];
  completedToday: TodoTask[];
}

export default function MyDayPage() {
  const [data, setData] = useState<MyDayData>(() => {
    const cached = getCachedData<MyDayData>(`${getApiUrl()}/api/v1/todo/my-day`);
    return cached
      ? cached.data
      : { date: new Date().toISOString().split('T')[0], overdue: [], today: [], completedToday: [] };
  });

  const [lists, setLists] = useState<TodoList[]>([]);
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(`${getApiUrl()}/api/v1/todo/my-day`);
  });

  // Task Dialog (Add / Edit)
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TodoTask | null>(null);

  // Delete Task Dialog
  const [deleteTaskDialogOpen, setDeleteTaskDialogOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState<TodoTask | null>(null);
  const [isDeletingTask, setIsDeletingTask] = useState(false);

  const fetchMyDay = useCallback(async (forceNetwork = false) => {
    try {
      const result = await cachedFetch<MyDayData>(
        `${getApiUrl()}/api/v1/todo/my-day`,
        undefined,
        { force: forceNetwork, topics: ['todo'] }
      );
      const myDayData = (result as any)?.data ? (result as any).data : result;
      if (myDayData && Array.isArray(myDayData.today)) {
        setData(myDayData);
      }
    } catch {
      toast.error('Failed to load My Day tasks');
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
    fetchMyDay();
    fetchLists();
  }, [fetchMyDay, fetchLists]);

  useDataSync(() => {
    fetchMyDay(true);
  }, ['todo']);

  // Format today's date
  const displayDate = React.useMemo(() => {
    try {
      const parts = data.date ? data.date.split('-').map(Number) : [];
      if (parts.length === 3) {
        const d = new Date(parts[0], parts[1] - 1, parts[2]);
        return d.toLocaleDateString('en-IN', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        });
      }
    } catch {
      // fallback
    }
    return 'Today';
  }, [data.date]);

  // Toggle Task Completion
  const handleToggleTask = async (task: TodoTask) => {
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks/${task.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          completed: !task.isCompleted,
          scheduledDate: data.date,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error?.message || 'Failed to toggle task');
      } else {
        emitDataChange('todo');
        fetchMyDay(true);
      }
    } catch {
      toast.error('Network error toggling task');
    }
  };

  // Inline Quick Add Task to My Day
  const handleInlineAddTask = async (title: string): Promise<boolean> => {
    if (lists.length === 0) {
      toast.error('Please create a list first from All Lists.');
      return false;
    }

    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          listId: lists[0].id,
          title,
          dueDate: data.date,
          priority: 'none',
          taskType: 'one_time',
        }),
      });

      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const newTask = json.data as TodoTask;
        setData((prev) => ({
          ...prev,
          today: [...prev.today, newTask],
        }));
        toast.success(`Task added to ${lists[0].name}`);
        emitDataChange('todo');
        fetchMyDay(true);
        return true;
      } else {
        toast.error(json.error?.message || 'Failed to add task');
        return false;
      }
    } catch {
      toast.error('Network error adding task');
      return false;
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
    if (res.ok && json.success && json.data) {
      const savedTask = json.data as TodoTask;
      setData((prev) => {
        const isToday = !savedTask.dueDate || savedTask.dueDate.split('T')[0] === prev.date;
        if (isEditing) {
          return {
            ...prev,
            today: prev.today.map((t) => (t.id === savedTask.id ? savedTask : t)),
            overdue: prev.overdue.map((t) => (t.id === savedTask.id ? savedTask : t)),
            completedToday: prev.completedToday.map((t) => (t.id === savedTask.id ? savedTask : t)),
          };
        } else if (isToday) {
          return {
            ...prev,
            today: [...prev.today, savedTask],
          };
        }
        return prev;
      });
      toast.success(isEditing ? 'Task updated' : 'Task created');
      emitDataChange('todo');
      fetchMyDay(true);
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
        const deletedId = deletingTask.id;
        setData((prev) => ({
          ...prev,
          today: prev.today.filter((t) => t.id !== deletedId),
          overdue: prev.overdue.filter((t) => t.id !== deletedId),
          completedToday: prev.completedToday.filter((t) => t.id !== deletedId),
        }));
        toast.success('Task deleted');
        setDeleteTaskDialogOpen(false);
        setDeletingTask(null);
        emitDataChange('todo');
        fetchMyDay(true);
      } else {
        toast.error(json.error?.message || 'Failed to delete task');
      }
    } catch {
      toast.error('Network error deleting task');
    } finally {
      setIsDeletingTask(false);
    }
  };

  const totalActionable = data.overdue.length + data.today.length;
  const totalCompleted = data.completedToday.length;

  return (
    <div className="space-y-6">
      {/* Navigation Sub-Tabs */}
      <TodoNavigationTabs />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Sun className="h-6 w-6 text-amber-400" />
            <span>My Day</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            <span>{displayDate}</span>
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

      {/* Inline Quick Task Input */}
      {lists.length > 0 && (
        <TodoTaskInlineInput
          placeholder="+ Add a task for today, press Enter to save..."
          onAddTask={handleInlineAddTask}
        />
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      )}

      {/* Content Groups */}
      {!loading && (
        <div className="space-y-6">
          {/* 1. Overdue Section */}
          {data.overdue.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-400 uppercase tracking-wider">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Overdue ({data.overdue.length})</span>
              </div>
              <div className="space-y-2">
                {data.overdue.map((task) => (
                  <TodoTaskItem
                    key={task.id}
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
          )}

          {/* 2. Today Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-foreground">
              <span>Today ({data.today.length})</span>
            </div>
            {data.today.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-border bg-card/20 text-xs text-muted-foreground">
                No tasks scheduled for today. Type above to add a task or relax!
              </div>
            ) : (
              <div className="space-y-2">
                {data.today.map((task) => (
                  <TodoTaskItem
                    key={task.id}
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
            )}
          </div>

          {/* 3. Completed Today Section */}
          {data.completedToday.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-border/60">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Completed Today ({data.completedToday.length})</span>
              </div>
              <div className="space-y-2">
                {data.completedToday.map((task) => (
                  <TodoTaskItem
                    key={task.id}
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
          )}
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
