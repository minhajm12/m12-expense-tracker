'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  ShoppingBasket,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  PackageCheck,
} from 'lucide-react';
import { GroceryItem, GroceryListResponse } from '@finora/shared';
import { cachedFetch, getCachedData, invalidateCache } from '@/lib/api-cache';
import { emitDataChange, useDataSync } from '@/lib/data-sync';
import { cn } from '@/lib/utils';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function GroceryListPage() {
  const groceryUrl = `${getApiUrl()}/api/v1/todo/grocery`;

  const [items, setItems] = useState<GroceryItem[]>(() => {
    const cached = getCachedData<GroceryListResponse>(groceryUrl);
    return cached?.data?.items ? cached.data.items : [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(groceryUrl);
  });
  const [error, setError] = useState<string | null>(null);

  // New item inputs
  const [itemName, setItemName] = useState('');
  const [itemQuantity, setItemQuantity] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  // Clear all dialog state
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  // Filter tab: 'all' | 'pending' | 'purchased'
  const [filter, setFilter] = useState<'all' | 'pending' | 'purchased'>('all');

  const fetchGroceryList = useCallback(async (forceNetwork = false) => {
    setError(null);
    try {
      const result = await cachedFetch<GroceryListResponse>(
        groceryUrl,
        undefined,
        { force: forceNetwork, topics: ['todo', 'grocery'], staleTime: 30000 }
      );
      const resData = (result as any)?.data ? (result as any).data : result;
      if (resData && Array.isArray(resData.items)) {
        setItems(resData.items);
      }
    } catch (err: any) {
      console.error('Failed to load grocery items:', err);
      setError(err?.message || 'Failed to load grocery items');
    } finally {
      setLoading(false);
    }
  }, [groceryUrl]);

  useEffect(() => {
    fetchGroceryList();
  }, [fetchGroceryList]);

  useDataSync(() => {
    fetchGroceryList(true);
  }, ['todo', 'grocery', 'all']);

  // Derived counts
  const totalCount = items.length;
  const purchasedCount = useMemo(() => items.filter((i) => i.isPurchased).length, [items]);
  const pendingCount = totalCount - purchasedCount;

  // Filtered view
  const visibleItems = useMemo(() => {
    if (filter === 'pending') return items.filter((i) => !i.isPurchased);
    if (filter === 'purchased') return items.filter((i) => i.isPurchased);
    return items;
  }, [items, filter]);

  // Handle Add Item
  const handleAddItem = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedName = itemName.trim();
    if (!trimmedName) {
      toast.error('Item name is required');
      return;
    }

    setIsAdding(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/grocery/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: trimmedName,
          quantity: itemQuantity.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success && json.data) {
        const newItem: GroceryItem = json.data;
        // Immediate UI update
        setItems((prev) => [newItem, ...prev]);
        setItemName('');
        setItemQuantity('');
        toast.success(`Added "${newItem.name}" to grocery list`);
        invalidateCache(['todo', 'grocery']);
        emitDataChange('grocery');
      } else {
        toast.error(json.error?.message || 'Failed to add grocery item');
      }
    } catch {
      toast.error('Network error adding grocery item');
    } finally {
      setIsAdding(false);
    }
  };

  // Handle Toggle Checkbox
  const handleToggleItem = async (item: GroceryItem) => {
    const nextPurchased = !item.isPurchased;

    // Optimistic UI update
    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id
          ? {
              ...i,
              isPurchased: nextPurchased,
              purchasedAt: nextPurchased ? new Date().toISOString() : null,
            }
          : i
      )
    );

    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/grocery/items/${item.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ isPurchased: nextPurchased }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        // Rollback on failure
        setItems((prev) =>
          prev.map((i) => (i.id === item.id ? { ...i, isPurchased: item.isPurchased } : i))
        );
        toast.error(json.error?.message || 'Failed to update item status');
      } else {
        invalidateCache(['todo', 'grocery']);
        emitDataChange('grocery');
      }
    } catch {
      // Rollback on failure
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, isPurchased: item.isPurchased } : i))
      );
      toast.error('Network error updating item');
    }
  };

  // Handle Delete Single Item
  const handleDeleteItem = async (itemId: string, name: string) => {
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/grocery/items/${itemId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setItems((prev) => prev.filter((i) => i.id !== itemId));
        toast.success(`Removed "${name}"`);
        invalidateCache(['todo', 'grocery']);
        emitDataChange('grocery');
      } else {
        toast.error(json.error?.message || 'Failed to remove item');
      }
    } catch {
      toast.error('Network error removing item');
    }
  };

  // Handle Clear All
  const handleConfirmClearAll = async () => {
    setIsClearing(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/todo/grocery/clear`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setItems([]);
        setShowClearConfirm(false);
        toast.success('Grocery list cleared successfully');
        invalidateCache(['todo', 'grocery']);
        emitDataChange('grocery');
      } else {
        toast.error(json.error?.message || 'Failed to clear grocery list');
      }
    } catch {
      toast.error('Network error clearing grocery list');
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <ShoppingBasket className="h-5 w-5" />
            </div>
            Grocery List
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your grocery shopping items.
          </p>
        </div>

        {/* Clear All Action */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchGroceryList(true)}
            className="h-9 gap-1.5"
            title="Refresh list"
            disabled={loading}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowClearConfirm(true)}
            disabled={items.length === 0 || loading || isClearing}
            className="h-9 gap-1.5 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear All</span>
          </Button>
        </div>
      </div>

      {/* KPI / Status Summary */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Card className="border-border/60 bg-card/60 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Total Items
            </span>
            <ShoppingBasket className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-foreground mt-2 font-mono">
            {loading ? <Skeleton className="h-7 w-12" /> : totalCount}
          </div>
        </Card>

        <Card className="border-border/60 bg-card/60 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-amber-500 dark:text-amber-400 uppercase tracking-wider">
              Pending
            </span>
            <Clock className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-amber-500 dark:text-amber-400 mt-2 font-mono">
            {loading ? <Skeleton className="h-7 w-12" /> : pendingCount}
          </div>
        </Card>

        <Card className="border-border/60 bg-card/60 backdrop-blur-sm p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-500 dark:text-emerald-400 uppercase tracking-wider">
              Purchased
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-emerald-500 dark:text-emerald-400 mt-2 font-mono">
            {loading ? <Skeleton className="h-7 w-12" /> : purchasedCount}
          </div>
        </Card>
      </div>

      {/* Add Grocery Item Card */}
      <Card className="border-border/60 shadow-sm bg-card">
        <CardHeader className="pb-3 pt-4 px-4 sm:px-6">
          <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            Add Grocery Item
          </CardTitle>
          <CardDescription className="text-xs">
            Enter the grocery item name and optional quantity to add to your list.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6 pb-4">
          <form onSubmit={handleAddItem} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="flex-1">
              <Input
                placeholder="Item name (e.g. Milk, Eggs, Bread, Rice...)"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                disabled={isAdding}
                className="h-10 text-sm"
                autoFocus
              />
            </div>
            <div className="w-full sm:w-44">
              <Input
                placeholder="Quantity (e.g. 2 kg, 1 dozen)"
                value={itemQuantity}
                onChange={(e) => setItemQuantity(e.target.value)}
                disabled={isAdding}
                className="h-10 text-sm"
              />
            </div>
            <Button
              type="submit"
              disabled={isAdding || !itemName.trim()}
              className="h-10 px-5 gap-1.5 font-medium shrink-0 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Plus className={cn('h-4 w-4', isAdding && 'animate-spin')} />
              <span>{isAdding ? 'Adding...' : 'Add Item'}</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Filter Tabs & List Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
        <div className="flex items-center gap-1.5">
          <Button
            variant={filter === 'all' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setFilter('all')}
            className="h-8 text-xs font-medium"
          >
            All ({totalCount})
          </Button>
          <Button
            variant={filter === 'pending' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setFilter('pending')}
            className="h-8 text-xs font-medium"
          >
            Pending ({pendingCount})
          </Button>
          <Button
            variant={filter === 'purchased' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setFilter('purchased')}
            className="h-8 text-xs font-medium"
          >
            Purchased ({purchasedCount})
          </Button>
        </div>

        {purchasedCount > 0 && filter !== 'pending' && (
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            {purchasedCount} of {totalCount} items purchased
          </span>
        )}
      </div>

      {/* API Error State */}
      {error && !loading && (
        <Card className="border-rose-500/30 bg-rose-500/5 p-4 text-center">
          <div className="flex flex-col items-center gap-2">
            <AlertCircle className="h-6 w-6 text-rose-500" />
            <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchGroceryList(true)}
              className="mt-2 text-xs"
            >
              Retry
            </Button>
          </div>
        </Card>
      )}

      {/* Loading Skeleton */}
      {loading && items.length === 0 && (
        <div className="space-y-2.5">
          {[1, 2, 3, 4, 5].map((idx) => (
            <Card key={idx} className="p-3.5 border-border/60">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-1">
                  <Skeleton className="h-5 w-5 rounded" />
                  <Skeleton className="h-5 w-48" />
                </div>
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && visibleItems.length === 0 && (
        <Card className="border-border/60 bg-muted/10 p-10 text-center">
          <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
            <div className="h-14 w-14 rounded-2xl bg-muted/60 border border-border flex items-center justify-center text-muted-foreground mb-4">
              <ShoppingBasket className="h-7 w-7 opacity-70" />
            </div>
            <h3 className="text-base font-semibold text-foreground">
              {filter === 'all'
                ? 'Your grocery list is empty'
                : filter === 'pending'
                ? 'No pending items'
                : 'No purchased items yet'}
            </h3>
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              {filter === 'all'
                ? 'Add grocery items above to maintain your shopping list. Items stay saved until you clear them.'
                : filter === 'pending'
                ? 'All items on your list have been marked as purchased!'
                : 'Check items off as you shop to track your purchased groceries.'}
            </p>
          </div>
        </Card>
      )}

      {/* Grocery Items List */}
      {!loading && visibleItems.length > 0 && (
        <div className="space-y-2">
          {visibleItems.map((item) => {
            const isChecked = item.isPurchased;

            return (
              <div
                key={item.id}
                className={cn(
                  'group flex items-center justify-between gap-3 rounded-lg border px-4 py-3 transition-all duration-150',
                  isChecked
                    ? 'border-border/40 bg-muted/20 opacity-75'
                    : 'border-border bg-card hover:border-border/80 shadow-xs'
                )}
              >
                {/* Left: Checkbox & Name */}
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <Checkbox
                    id={`grocery-item-${item.id}`}
                    checked={isChecked}
                    onCheckedChange={() => handleToggleItem(item)}
                    aria-label={`Mark ${item.name} as ${isChecked ? 'pending' : 'purchased'}`}
                    className="h-5 w-5 rounded border-muted-foreground/40 data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600 cursor-pointer"
                  />

                  <label
                    htmlFor={`grocery-item-${item.id}`}
                    className="cursor-pointer min-w-0 flex-1 select-none"
                  >
                    <span
                      className={cn(
                        'text-sm font-medium transition-all block truncate',
                        isChecked
                          ? 'line-through text-muted-foreground/80'
                          : 'text-foreground'
                      )}
                    >
                      {item.name}
                    </span>
                  </label>
                </div>

                {/* Right: Quantity Badge & Delete */}
                <div className="flex items-center gap-2 shrink-0">
                  {item.quantity && (
                    <Badge
                      variant="secondary"
                      className={cn(
                        'text-xs font-normal px-2.5 py-0.5 border border-border/50',
                        isChecked && 'opacity-60 line-through'
                      )}
                    >
                      {item.quantity}
                    </Badge>
                  )}

                  {isChecked && (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 hidden sm:inline-flex items-center gap-1"
                    >
                      <PackageCheck className="h-3 w-3" />
                      Purchased
                    </Badge>
                  )}

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleDeleteItem(item.id, item.name)}
                    className="h-8 w-8 text-muted-foreground opacity-60 hover:opacity-100 hover:text-rose-500 hover:bg-rose-500/10"
                    title="Remove item"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Clear All Confirmation Dialog */}
      <AlertDialog open={showClearConfirm} onOpenChange={setShowClearConfirm}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <Trash2 className="h-5 w-5" />
              Clear All Grocery Items
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground leading-relaxed pt-1">
              Are you sure you want to clear all grocery items? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel disabled={isClearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmClearAll}
              disabled={isClearing}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {isClearing ? 'Clearing...' : 'Clear All'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
