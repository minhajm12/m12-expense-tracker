'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { TodoList, TodoListType } from '@finora/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { Plus, Search, Folder, CheckSquare, Sparkles } from 'lucide-react';
import { TodoNavigationTabs } from '@/components/todo/todo-navigation-tabs';
import { TodoListCard } from '@/components/todo/todo-list-card';
import { TodoListDialog } from '@/components/todo/todo-list-dialog';
import { TodoDeleteDialog } from '@/components/todo/todo-delete-dialog';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { emitDataChange, useDataSync } from '@/lib/data-sync';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function TodoListsPage() {
  const [lists, setLists] = useState<TodoList[]>(() => {
    const cached = getCachedData<TodoList[]>(`${getApiUrl()}/api/v1/todo/lists`);
    return cached ? cached.data : [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(`${getApiUrl()}/api/v1/todo/lists`);
  });
  const [searchQuery, setSearchQuery] = useState('');

  // Dialog states
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingList, setEditingList] = useState<TodoList | null>(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingList, setDeletingList] = useState<TodoList | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchLists = useCallback(async (forceNetwork = false) => {
    const url = `${getApiUrl()}/api/v1/todo/lists`;
    try {
      const result = await cachedFetch<TodoList[]>(
        url,
        undefined,
        { force: forceNetwork, topics: ['todo'] }
      );
      const listsData = Array.isArray(result) ? result : (result as any)?.data;
      if (Array.isArray(listsData)) {
        setLists(listsData);
      }
    } catch (err: any) {
      console.error('Error fetching lists:', err);
      toast.error('Failed to load lists');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLists();
  }, [fetchLists]);

  useDataSync(() => {
    fetchLists(true);
  }, ['todo']);

  // Filtered lists by search
  const filteredLists = useMemo(() => {
    if (!searchQuery.trim()) return lists;
    const q = searchQuery.toLowerCase().trim();
    return lists.filter(
      (l) => l.name.toLowerCase().includes(q) || (l.description && l.description.toLowerCase().includes(q))
    );
  }, [lists, searchQuery]);

  // Aggregate stats
  const totalTasksAllLists = useMemo(
    () => lists.reduce((sum, l) => sum + (l.totalTaskCount || 0), 0),
    [lists]
  );
  const totalCompletedAllLists = useMemo(
    () => lists.reduce((sum, l) => sum + (l.completedTaskCount || 0), 0),
    [lists]
  );

  const handleOpenCreate = () => {
    setEditingList(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (list: TodoList) => {
    setEditingList(list);
    setDialogOpen(true);
  };

  const handleOpenDelete = (list: TodoList) => {
    setDeletingList(list);
    setDeleteDialogOpen(true);
  };

  const handleSaveList = async (data: {
    name: string;
    description?: string;
    icon?: string;
    color?: string;
    listType: TodoListType;
  }): Promise<boolean> => {
    const isEditing = Boolean(editingList);
    const url = isEditing
      ? `${getApiUrl()}/api/v1/todo/lists/${editingList!.id}`
      : `${getApiUrl()}/api/v1/todo/lists`;

    const method = isEditing ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(data),
    });

    const json = await res.json();
    if (res.ok && json.success) {
      const savedList = json.data as TodoList;
      if (isEditing) {
        setLists((prev) => prev.map((l) => (l.id === savedList.id ? { ...l, ...savedList } : l)));
      } else {
        setLists((prev) => [...prev, savedList]);
      }
      toast.success(isEditing ? 'List updated successfully' : 'List created successfully');
      emitDataChange('todo');
      fetchLists(true);
      return true;
    } else {
      toast.error(json.error?.message || 'Failed to save list');
      return false;
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingList) return;
    try {
      setIsDeleting(true);
      const res = await fetch(`${getApiUrl()}/api/v1/todo/lists/${deletingList.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const deletedId = deletingList.id;
        setLists((prev) => prev.filter((l) => l.id !== deletedId));
        toast.success(`"${deletingList.name}" deleted`);
        setDeleteDialogOpen(false);
        setDeletingList(null);
        emitDataChange('todo');
        fetchLists(true);
      } else {
        toast.error(json.error?.message || 'Failed to delete list');
      }
    } catch {
      toast.error('Network error during list deletion');
    } finally {
      setIsDeleting(false);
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
            <Folder className="h-6 w-6 text-primary" />
            <span>All Lists</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Organize work, personal tasks, and reusable grocery checklists across independent lists.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button onClick={handleOpenCreate} size="sm" className="gap-2 shadow-xs">
            <Plus className="h-4 w-4" />
            <span>New List</span>
          </Button>
        </div>
      </div>

      {/* Stats Summary Strip (when lists exist) */}
      {!loading && lists.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card/60 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">Total Lists</p>
            <p className="text-lg font-bold text-foreground mt-0.5">{lists.length}</p>
          </div>
          <div className="rounded-xl border border-border bg-card/60 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">Total Tasks</p>
            <p className="text-lg font-bold text-foreground mt-0.5">{totalTasksAllLists}</p>
          </div>
          <div className="rounded-xl border border-border bg-card/60 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">Completed Tasks</p>
            <p className="text-lg font-bold text-emerald-500 mt-0.5">{totalCompletedAllLists}</p>
          </div>
          <div className="rounded-xl border border-border bg-card/60 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">Pending Tasks</p>
            <p className="text-lg font-bold text-amber-500 mt-0.5">
              {Math.max(0, totalTasksAllLists - totalCompletedAllLists)}
            </p>
          </div>
        </div>
      )}

      {/* Search Input (when lists exist) */}
      {!loading && lists.length > 0 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search lists..."
            className="pl-9 h-9 text-xs"
          />
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl border border-border p-5 space-y-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-40" />
                </div>
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
              <div className="flex justify-between">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-12" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && lists.length === 0 && (
        <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border border-dashed border-border bg-card/30">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-4 border border-primary/20">
            <Folder className="h-7 w-7" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No lists created yet</h2>
          <p className="text-xs text-muted-foreground max-w-sm mt-1 mb-6">
            Create independent task lists like Work, Grocery, Daily Habits, or Projects to keep your day structured and productive.
          </p>
          <Button onClick={handleOpenCreate} size="sm" className="gap-2 shadow-xs">
            <Plus className="h-4 w-4" />
            <span>Create Your First List</span>
          </Button>
        </div>
      )}

      {/* Search No Results */}
      {!loading && lists.length > 0 && filteredLists.length === 0 && (
        <div className="p-8 text-center rounded-xl border border-border bg-card/40 text-xs text-muted-foreground">
          No lists matching &quot;{searchQuery}&quot; found.
        </div>
      )}

      {/* Lists Grid */}
      {!loading && filteredLists.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLists.map((list) => (
            <TodoListCard
              key={list.id}
              list={list}
              onEdit={handleOpenEdit}
              onDelete={handleOpenDelete}
            />
          ))}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <TodoListDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        list={editingList}
        onSave={handleSaveList}
      />

      {/* Delete List Confirmation Dialog */}
      <TodoDeleteDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="Delete List"
        description={
          deletingList
            ? `Are you sure you want to delete "${deletingList.name}"? All ${deletingList.totalTaskCount || 0} tasks and associated completion records will be permanently deleted.`
            : 'Are you sure you want to delete this list?'
        }
        confirmLabel="Delete List & Tasks"
        isDeleting={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
