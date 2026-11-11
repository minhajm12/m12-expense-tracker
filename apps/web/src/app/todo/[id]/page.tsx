'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  TodoList,
  TodoTask,
  TodoListType,
  TodoTaskPriority,
  TodoTaskRecurrence,
  TodoTaskType,
} from '@finora/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import {
  ArrowLeft,
  Plus,
  Edit2,
  Trash2,
  CheckSquare,
  Sparkles,
  Filter,
} from 'lucide-react';
import { TodoIcon, getTodoColor } from '@/components/todo/todo-icons';
import { TodoTaskItem } from '@/components/todo/todo-task-item';
import { TodoTaskInlineInput } from '@/components/todo/todo-task-inline-input';
import { TodoTaskDialog } from '@/components/todo/todo-task-dialog';
import { TodoListDialog } from '@/components/todo/todo-list-dialog';
import { TodoDeleteDialog } from '@/components/todo/todo-delete-dialog';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { emitDataChange, useDataSync } from '@/lib/data-sync';
import { cn } from '@/lib/utils';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function TodoListDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const listId = params.id as string;

  const [list, setList] = useState<TodoList | null>(() => {
    const cached = getCachedData<{ list: TodoList; tasks: TodoTask[] }>(
      `${getApiUrl()}/api/v1/todo/lists/${listId}`
    );
    return cached ? cached.data.list : null;
  });

  const [tasks, setTasks] = useState<TodoTask[]>(() => {
    const cached = getCachedData<{ list: TodoList; tasks: TodoTask[] }>(
      `${getApiUrl()}/api/v1/todo/lists/${listId}`
    );
    return cached ? cached.data.tasks : [];
  });

  const [allLists, setAllLists] = useState<TodoList[]>([]);
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(`${getApiUrl()}/api/v1/todo/lists/${listId}`);
  });

  const [filterMode, setFilterMode] = useState<'all' | 'pending' | 'completed'>('all');

  // Task Dialog
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TodoTask | null>(null);

  // Edit List Dialog
  const [listDialogOpen, setListDialogOpen] = useState(false);

  // Delete Task Dialog
  const [deleteTaskDialogOpen, setDeleteTaskDialogOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState<TodoTask | null>(null);
  const [isDeletingTask, setIsDeletingTask] = useState(false);

  // Delete List Dialog
  const [deleteListDialogOpen, setDeleteListDialogOpen] = useState(false);
  const [isDeletingList, setIsDeletingList] = useState(false);

  const fetchDetails = useCallback(
    async (forceNetwork = false) => {
      const url = `${getApiUrl()}/api/v1/todo/lists/${listId}`;
      try {
        const result = await cachedFetch<{
          list: TodoList;
          tasks: TodoTask[];
        }>(url, undefined, { force: forceNetwork, topics: ['todo'] });

        const payload = (result as any)?.data ? (result as any).data : result;
        if (payload && payload.list && Array.isArray(payload.tasks)) {
          setList(payload.list);
          setTasks(payload.tasks);
        }
      } catch (err) {
        console.error('Error fetching list details:', err);
        toast.error('Failed to load list details');
      } finally {
        setLoading(false);
      }
    },
    [listId]
  );

  const fetchAllLists = useCallback(async () => {
    try {
      const result = await cachedFetch<TodoList[]>(
        `${getApiUrl()}/api/v1/todo/lists`,
        undefined,
        { topics: ['todo'] }
      );
      const listsData = Array.isArray(result) ? result : (result as any)?.data;
      if (Array.isArray(listsData)) {
        setAllLists(listsData);
      }
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => {
    fetchDetails();
    fetchAllLists();
  }, [fetchDetails, fetchAllLists]);

  useDataSync(() => {
    fetchDetails(true);
  }, ['todo']);

  // Computed stats
  const totalCount = tasks.length;
  const completedCount = tasks.filter((t) => t.isCompleted).length;
  const pendingCount = totalCount - completedCount;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Filtered task view
  const visibleTasks = useMemo(() => {
    if (filterMode === 'pending') return tasks.filter((t) => !t.isCompleted);
    if (filterMode === 'completed') return tasks.filter((t) => t.isCompleted);
    return tasks;
  }, [tasks, filterMode]);

  // Inline Quick Task Add
  const handleInlineAddTask = async (title: string): Promise<boolean> => {
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          listId,
          title,
          priority: 'none',
          taskType: 'one_time',
        }),
      });

      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const newTask = json.data as TodoTask;
        setTasks((prev) => [...prev, newTask]);
        setList((prev) =>
          prev
            ? {
                ...prev,
                totalTaskCount: (prev.totalTaskCount || 0) + 1,
                pendingTaskCount: (prev.pendingTaskCount || 0) + 1,
              }
            : prev
        );
        toast.success('Task added');
        emitDataChange('todo');
        fetchDetails(true);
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

  // Toggle Task Completion
  const handleToggleTask = async (task: TodoTask) => {
    // Optimistic UI update
    const previousTasks = [...tasks];
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, isCompleted: !t.isCompleted } : t))
    );

    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/tasks/${task.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ completed: !task.isCompleted }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setTasks(previousTasks); // Rollback
        toast.error(json.error?.message || 'Failed to toggle task');
      } else {
        emitDataChange('todo');
        fetchDetails(true);
      }
    } catch {
      setTasks(previousTasks); // Rollback
      toast.error('Network error updating task status');
    }
  };

  // Save Task (Create or Edit Dialog)
  const handleSaveTaskDialog = async (data: {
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
      body: JSON.stringify(data),
    });

    const json = await res.json();
    if (res.ok && json.success && json.data) {
      const savedTask = json.data as TodoTask;
      if (isEditing) {
        setTasks((prev) => prev.map((t) => (t.id === savedTask.id ? savedTask : t)));
      } else {
        setTasks((prev) => [...prev, savedTask]);
        setList((prev) =>
          prev
            ? {
                ...prev,
                totalTaskCount: (prev.totalTaskCount || 0) + 1,
                pendingTaskCount: (prev.pendingTaskCount || 0) + 1,
              }
            : prev
        );
      }
      toast.success(isEditing ? 'Task updated' : 'Task created');
      emitDataChange('todo');
      fetchDetails(true);
      return true;
    } else {
      toast.error(json.error?.message || 'Failed to save task');
      return false;
    }
  };

  // Save List Settings
  const handleSaveListSettings = async (data: {
    name: string;
    description?: string;
    icon?: string;
    color?: string;
    listType: TodoListType;
  }): Promise<boolean> => {
    const res = await fetch(`${getApiUrl()}/api/v1/todo/lists/${listId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(data),
    });

    const json = await res.json();
    if (res.ok && json.success) {
      toast.success('List settings updated');
      emitDataChange('todo');
      fetchDetails(true);
      return true;
    } else {
      toast.error(json.error?.message || 'Failed to update list');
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
        const wasCompleted = deletingTask.isCompleted;
        setTasks((prev) => prev.filter((t) => t.id !== deletedId));
        setList((prev) =>
          prev
            ? {
                ...prev,
                totalTaskCount: Math.max(0, (prev.totalTaskCount || 0) - 1),
                pendingTaskCount: wasCompleted
                  ? prev.pendingTaskCount
                  : Math.max(0, (prev.pendingTaskCount || 0) - 1),
                completedTaskCount: wasCompleted
                  ? Math.max(0, (prev.completedTaskCount || 0) - 1)
                  : prev.completedTaskCount,
              }
            : prev
        );
        toast.success('Task deleted');
        setDeleteTaskDialogOpen(false);
        setDeletingTask(null);
        emitDataChange('todo');
        fetchDetails(true);
      } else {
        toast.error(json.error?.message || 'Failed to delete task');
      }
    } catch {
      toast.error('Network error deleting task');
    } finally {
      setIsDeletingTask(false);
    }
  };

  // Confirm Delete List
  const handleConfirmDeleteList = async () => {
    if (!list) return;
    try {
      setIsDeletingList(true);
      const res = await fetch(`${getApiUrl()}/api/v1/todo/lists/${listId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`"${list.name}" deleted`);
        emitDataChange('todo');
        router.push('/todo');
      } else {
        toast.error(json.error?.message || 'Failed to delete list');
      }
    } catch {
      toast.error('Network error deleting list');
    } finally {
      setIsDeletingList(false);
    }
  };

  // Move Task Up/Down (Persist Reordering)
  const handleMoveTask = async (task: TodoTask, direction: 'up' | 'down') => {
    const index = tasks.findIndex((t) => t.id === task.id);
    if (index === -1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= tasks.length) return;

    const reordered = [...tasks];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setTasks(reordered); // optimistic

    try {
      await fetch(`${getApiUrl()}/api/v1/todo/tasks/reorder`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ orderedTaskIds: reordered.map((t) => t.id) }),
      });
      emitDataChange('todo');
    } catch {
      fetchDetails(true); // reload original on error
    }
  };

  const color = getTodoColor(list?.color);

  if (loading && !list) {
    return (
      <div className="space-y-6">
        <div className="h-6 w-32 bg-muted rounded animate-pulse" />
        <div className="rounded-xl border border-border p-6 space-y-4">
          <Skeleton className="h-8 w-60" />
          <Skeleton className="h-4 w-96" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!list) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border border-dashed border-border bg-card/30">
        <h2 className="text-base font-semibold text-foreground">List not found</h2>
        <p className="text-xs text-muted-foreground mt-1 mb-4">
          The requested list may have been deleted or moved.
        </p>
        <Link href="/todo">
          <Button size="sm" variant="outline" className="gap-2">
            <ArrowLeft className="h-4 w-4" />
            <span>Return to All Lists</span>
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Back Navigation & Action Buttons */}
      <div className="flex items-center justify-between">
        <Link
          href="/todo"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>All Lists</span>
        </Link>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setListDialogOpen(true)}
            className="h-8 text-xs gap-1.5"
          >
            <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
            <span>Edit List</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteListDialogOpen(true)}
            className="h-8 text-xs text-destructive hover:bg-destructive/10 gap-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </Button>
        </div>
      </div>

      {/* List Header Card */}
      <div className="rounded-2xl border border-border bg-card/60 p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={cn(
                'flex h-12 w-12 items-center justify-center rounded-2xl border shrink-0',
                color.bg,
                color.text,
                color.border
              )}
            >
              <TodoIcon name={list.icon} className="h-6 w-6" />
            </div>

            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-foreground">{list.name}</h1>
                {list.listType === 'checklist' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-[11px] font-medium text-muted-foreground border border-border">
                    <CheckSquare className="h-3 w-3" />
                    Reusable Checklist
                  </span>
                )}
              </div>
              {list.description && (
                <p className="text-xs text-muted-foreground mt-0.5">{list.description}</p>
              )}
            </div>
          </div>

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
        </div>

        {/* Progress & Counts Strip */}
        <div className="mt-6 pt-5 border-t border-border/60 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              <strong className="text-foreground font-semibold">{completedCount}</strong> of {totalCount} completed
            </span>
            <span className="font-semibold text-foreground">
              {percent}% {pendingCount > 0 && <span className="text-muted-foreground font-normal">({pendingCount} pending)</span>}
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-muted/60">
            <div
              className={cn(
                'h-full transition-all duration-300 rounded-full',
                percent === 100 ? 'bg-emerald-500' : 'bg-primary'
              )}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Inline Quick Task Input */}
      <TodoTaskInlineInput
        placeholder={`+ Add a task to ${list.name}...`}
        onAddTask={handleInlineAddTask}
      />

      {/* Filter Tabs & Task List Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 p-0.5 bg-muted/60 rounded-lg border border-border w-fit">
            {[
              { id: 'all', label: `All (${totalCount})` },
              { id: 'pending', label: `Pending (${pendingCount})` },
              { id: 'completed', label: `Completed (${completedCount})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id as any)}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-medium transition-all',
                  filterMode === f.id
                    ? 'bg-background text-foreground shadow-2xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tasks List */}
        {visibleTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center rounded-xl border border-dashed border-border bg-card/20">
            <p className="text-xs text-muted-foreground">
              {filterMode === 'all'
                ? 'No tasks in this list yet. Type above or click "+ Add Task" to begin.'
                : filterMode === 'pending'
                ? 'No pending tasks left! All tasks are completed.'
                : 'No completed tasks in this list yet.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleTasks.map((task, idx) => (
              <TodoTaskItem
                key={task.id}
                task={task}
                canReorder={filterMode === 'all' && visibleTasks.length > 1}
                onToggle={handleToggleTask}
                onEdit={(t) => {
                  setEditingTask(t);
                  setTaskDialogOpen(true);
                }}
                onDelete={(t) => {
                  setDeletingTask(t);
                  setDeleteTaskDialogOpen(true);
                }}
                onMoveUp={idx > 0 ? (t) => handleMoveTask(t, 'up') : undefined}
                onMoveDown={idx < visibleTasks.length - 1 ? (t) => handleMoveTask(t, 'down') : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {/* Task Dialog (Add / Edit) */}
      <TodoTaskDialog
        open={taskDialogOpen}
        onOpenChange={setTaskDialogOpen}
        task={editingTask}
        lists={allLists.length > 0 ? allLists : [list]}
        defaultListId={list.id}
        onSave={handleSaveTaskDialog}
      />

      {/* Edit List Settings Dialog */}
      <TodoListDialog
        open={listDialogOpen}
        onOpenChange={setListDialogOpen}
        list={list}
        onSave={handleSaveListSettings}
      />

      {/* Delete Task Confirmation Dialog */}
      <TodoDeleteDialog
        open={deleteTaskDialogOpen}
        onOpenChange={setDeleteTaskDialogOpen}
        title="Delete Task"
        description={
          deletingTask
            ? `Are you sure you want to delete "${deletingTask.title}"? This cannot be undone.`
            : 'Are you sure you want to delete this task?'
        }
        confirmLabel="Delete Task"
        isDeleting={isDeletingTask}
        onConfirm={handleConfirmDeleteTask}
      />

      {/* Delete List Confirmation Dialog */}
      <TodoDeleteDialog
        open={deleteListDialogOpen}
        onOpenChange={setDeleteListDialogOpen}
        title="Delete List"
        description={`Are you sure you want to delete "${list.name}"? All ${totalCount} tasks and completion records will be permanently removed.`}
        confirmLabel="Delete List & Tasks"
        isDeleting={isDeletingList}
        onConfirm={handleConfirmDeleteList}
      />
    </div>
  );
}
