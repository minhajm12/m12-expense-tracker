'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { ListChecks, Sun, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';
import { TodoSummary, TodoTask } from '@finora/shared';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { useDataSync, emitDataChange } from '@/lib/data-sync';
import { cn } from '@/lib/utils';

const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export function TodoDashboardWidget() {
  const [summary, setSummary] = useState<TodoSummary | null>(() => {
    const cached = getCachedData<TodoSummary>(`${getApiUrl()}/api/v1/todo/summary`);
    return cached ? cached.data : null;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    return !getCachedData(`${getApiUrl()}/api/v1/todo/summary`);
  });

  const fetchSummary = useCallback(async (forceNetwork = false) => {
    try {
      const result = await cachedFetch<TodoSummary>(
        `${getApiUrl()}/api/v1/todo/summary`,
        undefined,
        { force: forceNetwork, topics: ['todo'], staleTime: 60000 }
      );
      const summaryData = (result as any)?.data ? (result as any).data : result;
      if (summaryData && typeof summaryData.pendingTodayCount === 'number') {
        setSummary(summaryData);
      }
    } catch {
      // Non-critical: avoid breaking financial dashboard
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useDataSync(() => {
    fetchSummary(true);
  }, ['todo']);

  const handleToggleTask = async (task: TodoTask) => {
    try {
      await fetch(`${getApiUrl()}/api/v1/todo/tasks/${task.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ completed: !task.isCompleted }),
      });
      emitDataChange('todo');
      fetchSummary(true);
    } catch {
      // non-critical
    }
  };

  if (loading && !summary) {
    return (
      <Card className="border-border/60">
        <CardHeader className="p-4 pb-2">
          <Skeleton className="h-4 w-32" />
        </CardHeader>
        <CardContent className="p-4 pt-2 space-y-2">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </CardContent>
      </Card>
    );
  }

  // Don't render anything if the user has 0 lists and 0 tasks (clean onboarding)
  if (!summary || (summary.totalListsCount === 0 && summary.pendingTodayCount === 0 && summary.overdueCount === 0)) {
    return null;
  }

  return (
    <Card className="border-border/60 bg-card/60 transition-all hover:bg-card">
      <CardHeader className="flex flex-row items-center justify-between p-4 pb-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ListChecks className="h-4 w-4" />
          </div>
          <div>
            <CardTitle className="text-sm font-semibold text-foreground">Today&apos;s To-Do &amp; Habits</CardTitle>
            <CardDescription className="text-[11px]">Tasks scheduled for today</CardDescription>
          </div>
        </div>

        <Link href="/todo/my-day">
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground">
            <span>My Day</span>
            <ArrowRight className="h-3 w-3" />
          </Button>
        </Link>
      </CardHeader>

      <CardContent className="p-4 pt-2 space-y-3">
        {/* Metric pills */}
        <div className="grid grid-cols-3 gap-2">
          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/40 border border-border/60 text-center">
            <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Pending</span>
            <span className="text-sm font-bold text-foreground mt-0.5">{summary.pendingTodayCount}</span>
          </div>

          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/40 border border-border/60 text-center">
            <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Completed</span>
            <span className="text-sm font-bold text-emerald-500 mt-0.5">{summary.completedTodayCount}</span>
          </div>

          <div className="flex flex-col items-center justify-center p-2 rounded-lg bg-muted/40 border border-border/60 text-center">
            <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Overdue</span>
            <span className={cn('text-sm font-bold mt-0.5', summary.overdueCount > 0 ? 'text-rose-400' : 'text-muted-foreground')}>
              {summary.overdueCount}
            </span>
          </div>
        </div>

        {/* Task preview list */}
        {summary.previewTodayTasks && summary.previewTodayTasks.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            {summary.previewTodayTasks.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border/50 bg-background/50 hover:bg-background text-xs transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Checkbox
                    checked={t.isCompleted}
                    onCheckedChange={() => handleToggleTask(t)}
                    aria-label={`Toggle ${t.title}`}
                    className="shrink-0"
                  />
                  <span className={cn('truncate select-none', t.isCompleted ? 'line-through text-muted-foreground' : 'text-foreground')}>
                    {t.title}
                  </span>
                </div>

                {t.priority && t.priority !== 'none' && (
                  <span
                    className={cn(
                      'text-[9px] px-1.5 py-0.2 rounded font-semibold uppercase shrink-0',
                      t.priority === 'high'
                        ? 'bg-rose-500/10 text-rose-400'
                        : t.priority === 'medium'
                        ? 'bg-amber-500/10 text-amber-400'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {t.priority}
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : summary.pendingTodayCount === 0 ? (
          <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>All done for today! Zero pending tasks.</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
