'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { CheckCircle2, ChevronLeft, ChevronRight, Calendar, ArrowRight } from 'lucide-react';
import { TodoNavigationTabs } from '@/components/todo/todo-navigation-tabs';
import { TodoIcon, getTodoColor } from '@/components/todo/todo-icons';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { useDataSync } from '@/lib/data-sync';
import { cn } from '@/lib/utils';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface CompletionItem {
  id: string;
  taskId: string;
  title: string;
  description: string;
  taskType: string;
  recurrence: string;
  listId: string;
  listName: string;
  listIcon: string;
  listColor: string;
  scheduledDate: string;
  completedAt: string;
}

interface CompletedApiResponse {
  success: boolean;
  data: CompletionItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export default function CompletedTodoPage() {
  const [filter, setFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [page, setPage] = useState(1);
  const [completions, setCompletions] = useState<CompletionItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [loading, setLoading] = useState(true);

  const fetchCompleted = useCallback(
    async (forceNetwork = false) => {
      setLoading(true);
      const url = `${getApiUrl()}/api/v1/todo/completed?filter=${filter}&page=${page}&limit=20`;
      try {
        const result = await cachedFetch<any>(
          url,
          undefined,
          { force: forceNetwork, topics: ['todo'] }
        );
        const items = Array.isArray(result)
          ? result
          : Array.isArray(result?.data)
          ? result.data
          : Array.isArray(result?.items)
          ? result.items
          : [];

        const paginationData = result?.pagination || (result as any)?.data?.pagination;

        setCompletions(items);
        if (paginationData) {
          setPagination(paginationData);
        }
      } catch {
        toast.error('Failed to load completed task history');
      } finally {
        setLoading(false);
      }
    },
    [filter, page]
  );

  useEffect(() => {
    fetchCompleted();
  }, [fetchCompleted]);

  useDataSync(() => {
    fetchCompleted(true);
  }, ['todo']);

  const formatCompletionTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('en-IN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return isoString;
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
            <CheckCircle2 className="h-6 w-6 text-emerald-500" />
            <span>Completed Tasks</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Historical audit log of finished one-time tasks and recurring habit completions.
          </p>
        </div>

        {/* Date Filter Tabs */}
        <div className="flex items-center gap-1 p-0.5 bg-muted/60 rounded-lg border border-border w-fit">
          {[
            { id: 'all', label: 'All Time' },
            { id: 'today', label: 'Today' },
            { id: '7days', label: 'Last 7 Days' },
            { id: '30days', label: 'Last 30 Days' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id as any);
                setPage(1);
              }}
              className={cn(
                'px-3 py-1 rounded-md text-xs font-medium transition-all',
                filter === f.id
                  ? 'bg-background text-foreground shadow-2xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && completions.length === 0 && (
        <div className="flex flex-col items-center justify-center p-12 text-center rounded-2xl border border-dashed border-border bg-card/30">
          <CheckCircle2 className="h-10 w-10 text-muted-foreground/50 mb-3" />
          <h2 className="text-base font-semibold text-foreground">No completed tasks found</h2>
          <p className="text-xs text-muted-foreground max-w-sm mt-1">
            Completed tasks matching the selected filter will appear in this history log.
          </p>
        </div>
      )}

      {/* Completions List */}
      {!loading && completions.length > 0 && (
        <div className="space-y-2.5">
          {completions.map((item) => {
            const listColor = getTodoColor(item.listColor);

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-card/60 transition-all hover:bg-card"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500 shrink-0">
                    <CheckCircle2 className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground line-through opacity-85 truncate">
                      {item.title}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      {item.listId && (
                        <Link
                          href={`/todo/${item.listId}`}
                          className={cn(
                            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border hover:opacity-80 transition-opacity',
                            listColor.bg,
                            listColor.text,
                            listColor.border
                          )}
                        >
                          <TodoIcon name={item.listIcon} className="h-2.5 w-2.5" />
                          <span>{item.listName}</span>
                        </Link>
                      )}

                      <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Calendar className="h-2.5 w-2.5 text-muted-foreground/70" />
                        <span>Completed on {formatCompletionTime(item.completedAt)}</span>
                      </span>

                      {item.recurrence !== 'none' && (
                        <span className="px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-400 text-[9px] font-medium uppercase tracking-wider">
                          {item.recurrence}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {item.listId && (
                  <Link
                    href={`/todo/${item.listId}`}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0 p-1 rounded-md hover:bg-muted transition-colors"
                  >
                    <span className="hidden sm:inline">View List</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            );
          })}

          {/* Pagination Controls */}
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t border-border">
              <span className="text-xs text-muted-foreground">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total completions)
              </span>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 gap-1 text-xs"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pagination.hasMore}
                  onClick={() => setPage((p) => p + 1)}
                  className="h-8 gap-1 text-xs"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
