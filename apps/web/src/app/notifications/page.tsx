'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bell,
  Check,
  CheckCheck,
  Trash2,
  Archive,
  RefreshCw,
  AlertTriangle,
  Clock,
  ShieldAlert,
  CheckCircle2,
  TrendingUp,
  CreditCard,
  Landmark,
  Sliders,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  APP_TIMEZONE,
  getLocalDateParts,
  NotificationItem,
  NotificationListResponse,
  NotificationSourceModule,
} from '@finora/shared';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/ui/empty-state';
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
import { toast } from '@/components/ui/toast';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { useDataSync } from '@/lib/data-sync';
import {
  useNotifications,
  sanitizeSafeInternalUrl,
  formatNotificationRelativeTime,
} from '@/lib/notifications';
import { cn } from '@/lib/utils';

type FilterTab = 'all' | 'unread' | 'read';

const MODULE_META: Record<NotificationSourceModule, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  credit_cards: { label: 'Credit Card', icon: CreditCard },
  emi: { label: 'EMI', icon: Clock },
  investments: { label: 'Investment', icon: TrendingUp },
  chit_fund: { label: 'Chit Fund', icon: Landmark },
  lending_borrowing: { label: 'Lending & Borrowing', icon: Landmark },
  recurring: { label: 'Recurring', icon: Clock },
  budgets: { label: 'Budget', icon: AlertTriangle },
  profile: { label: 'Profile', icon: Bell },
  security: { label: 'Security', icon: ShieldAlert },
  system: { label: 'System', icon: Bell },
};

function getIstDateKey(date: Date): string {
  const { year, month, day } = getLocalDateParts(date, APP_TIMEZONE);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDateGroupLabel(createdIso: string, todayKey: string, yesterdayKey: string): 'Today' | 'Yesterday' | 'Earlier' {
  const d = new Date(createdIso);
  if (isNaN(d.getTime())) return 'Earlier';
  const itemKey = getIstDateKey(d);
  if (itemKey === todayKey) return 'Today';
  if (itemKey === yesterdayKey) return 'Yesterday';
  return 'Earlier';
}

function getPriorityBadgeProps(priority: NotificationItem['priority']) {
  switch (priority) {
    case 'critical':
      return { variant: 'destructive' as const, label: 'Critical' };
    case 'high':
      return { variant: 'destructive' as const, label: 'High' };
    case 'medium':
      return { variant: 'warning' as const, label: 'Medium' };
    default:
      return { variant: 'secondary' as const, label: 'Low' };
  }
}

export default function NotificationsPage() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuth();
  const {
    unreadCount,
    isSyncing,
    syncNow,
    markAsRead,
    markAllAsRead,
    archiveNotificationItem,
    deleteNotificationItem,
    clearRead,
  } = useNotifications();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    setLoading(true);
    try {
      const res = await authFetch(
        `${getApiUrl()}/api/v1/notifications?filter=${filter}&page=${page}&limit=20`,
        { method: 'GET', cache: 'no-store' }
      );
      if (res.ok) {
        const json = await res.json();
        const data = json.data as NotificationListResponse | undefined;
        if (json.success && data) {
          setItems(data.notifications || []);
          setTotal(data.total || 0);
          setTotalPages(Math.max(1, data.totalPages || 1));
        }
      }
    } catch {
      toast.error('Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, user, filter, page]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useDataSync(
    () => {
      loadNotifications();
    },
    ['notifications', 'all']
  );

  const handleFilterChange = (next: string) => {
    setFilter((next as FilterTab) || 'all');
    setPage(1);
  };

  const handleSync = async () => {
    await syncNow(false);
    await loadNotifications();
    toast.success('Notifications checked and updated.');
  };

  const handleMarkAll = async () => {
    await markAllAsRead();
    await loadNotifications();
    toast.success('All notifications marked as read.');
  };

  const handleConfirmClearRead = async () => {
    setClearing(true);
    try {
      const count = await clearRead();
      setClearDialogOpen(false);
      await loadNotifications();
      toast.success(
        count > 0
          ? `Cleared ${count} read notification${count === 1 ? '' : 's'}.`
          : 'No read notifications to clear.'
      );
    } finally {
      setClearing(false);
    }
  };

  const handleOpenNotification = async (item: NotificationItem) => {
    if (!item.isRead) {
      await markAsRead(item.id);
    }
    const safeUrl = sanitizeSafeInternalUrl(item.actionUrl);
    if (safeUrl) {
      router.push(safeUrl);
    }
  };

  const groupedItems = useMemo(() => {
    const now = new Date();
    const todayKey = getIstDateKey(now);
    const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayKey = getIstDateKey(yesterdayDate);

    const groups: Record<'Today' | 'Yesterday' | 'Earlier', NotificationItem[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };

    for (const item of items) {
      const label = getDateGroupLabel(item.createdAt, todayKey, yesterdayKey);
      groups[label].push(item);
    }

    return (['Today', 'Yesterday', 'Earlier'] as const)
      .filter((label) => groups[label].length > 0)
      .map((label) => ({ label, entries: groups[label] }));
  }, [items]);

  const hasReadOrResolved = items.some((n) => n.isRead || n.status === 'resolved');

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-300">
      {/* Header Row */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/15 text-purple-500 border border-purple-500/25">
              <Bell className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                  Notifications
                </h1>
                {unreadCount > 0 && (
                  <Badge className="bg-purple-600 text-white hover:bg-purple-600">
                    {unreadCount} unread
                  </Badge>
                )}
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Actionable financial reminders, overdue obligations, milestones, and account security alerts.
              </p>
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSync}
            disabled={isSyncing}
            className="gap-1.5 text-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isSyncing && 'animate-spin')} />
            <span>Check Updates</span>
          </Button>

          {unreadCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleMarkAll}
              className="gap-1.5 text-xs border-purple-500/30 text-purple-500 hover:bg-purple-500/10 hover:text-purple-400"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>Mark All as Read</span>
            </Button>
          )}

          {(hasReadOrResolved || filter === 'read' || filter === 'all') && total > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setClearDialogOpen(true)}
              className="gap-1.5 text-xs text-muted-foreground hover:text-rose-500 hover:border-rose-500/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Read</span>
            </Button>
          )}

          <Link href="/settings/application#notifications">
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-xs">
              <Sliders className="h-3.5 w-3.5" />
              <span>Preferences</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-col xsm:flex-row xsm:items-center xsm:justify-between gap-3">
        <Tabs value={filter} onValueChange={handleFilterChange} className="w-full xsm:w-auto">
          <TabsList className="grid grid-cols-3 w-full xsm:w-auto">
            <TabsTrigger value="all" className="px-4">
              All
            </TabsTrigger>
            <TabsTrigger value="unread" className="px-4 gap-1.5">
              <span>Unread</span>
              {unreadCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-purple-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="read" className="px-4">
              Read
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <p className="text-xs text-muted-foreground">
          Showing {items.length} of {total} notification{total === 1 ? '' : 's'}
        </p>
      </div>

      {/* Notifications List */}
      {loading && items.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="border-border">
              <CardContent className="p-4 sm:p-5 space-y-2 animate-pulse">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-4 w-32 rounded bg-muted" />
                  <div className="h-3.5 w-16 rounded bg-muted" />
                </div>
                <div className="h-4 w-2/3 rounded bg-muted" />
                <div className="h-3.5 w-full rounded bg-muted/70" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={filter === 'unread' ? CheckCircle2 : Bell}
          title={
            filter === 'unread'
              ? 'No unread notifications'
              : filter === 'read'
              ? 'No read notifications'
              : 'No notifications yet'
          }
          description={
            filter === 'unread'
              ? 'All upcoming dues, alerts, and account notifications have been reviewed.'
              : filter === 'read'
              ? 'Notifications you mark as read or resolve will appear here.'
              : 'Upcoming credit card bills, EMIs, investment dues, chit payouts, and security events will appear here.'
          }
          actionLabel={filter === 'all' ? 'Check Updates Now' : 'Show All Notifications'}
          onAction={filter === 'all' ? handleSync : () => handleFilterChange('all')}
        />
      ) : (
        <div className="space-y-6">
          {groupedItems.map((group) => (
            <section key={group.label} className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </h2>
                <div className="h-px flex-1 bg-border/70" />
              </div>

              <div className="space-y-2.5">
                {group.entries.map((item) => {
                  const moduleInfo = MODULE_META[item.sourceModule] || MODULE_META.system;
                  const ModuleIcon = moduleInfo.icon;
                  const priorityProps = getPriorityBadgeProps(item.priority);
                  const safeActionUrl = sanitizeSafeInternalUrl(item.actionUrl);

                  return (
                    <Card
                      key={item.id}
                      className={cn(
                        'transition-all duration-150 border-border',
                        !item.isRead
                          ? 'border-l-4 border-l-purple-500 bg-card shadow-sm'
                          : 'bg-card/60 opacity-85 hover:opacity-100'
                      )}
                    >
                      <CardContent className="p-3.5 sm:p-5">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div
                              className={cn(
                                'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                                item.type === 'overdue' || item.priority === 'critical'
                                  ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                                  : item.type === 'security'
                                  ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                  : !item.isRead
                                  ? 'bg-purple-500/10 text-purple-500 border-purple-500/20'
                                  : 'bg-muted/60 text-muted-foreground border-border'
                              )}
                            >
                              <ModuleIcon className="h-4 w-4" />
                            </div>

                            <div className="min-w-0 flex-1 space-y-1.5">
                              {/* Metadata Pills */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!item.isRead && (
                                  <span
                                    className="inline-block h-2 w-2 rounded-full bg-purple-500 shrink-0"
                                    aria-label="Unread"
                                  />
                                )}
                                <Badge variant="outline" className="text-[10px] font-medium px-2 py-0">
                                  {moduleInfo.label}
                                </Badge>
                                <Badge
                                  variant={priorityProps.variant}
                                  className="text-[10px] px-2 py-0"
                                >
                                  {priorityProps.label}
                                </Badge>
                                {item.status === 'resolved' && (
                                  <Badge variant="success" className="text-[10px] px-2 py-0">
                                    Resolved
                                  </Badge>
                                )}
                                <span className="text-[11px] text-muted-foreground">
                                  {formatNotificationRelativeTime(item.createdAt)}
                                </span>
                              </div>

                              {/* Title & Message */}
                              <div>
                                <h3
                                  className={cn(
                                    'text-sm leading-snug break-words',
                                    !item.isRead
                                      ? 'font-semibold text-foreground'
                                      : 'font-medium text-foreground/85'
                                  )}
                                >
                                  {item.title}
                                </h3>
                                <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed break-words">
                                  {item.message}
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:shrink-0 pt-1 sm:pt-0">
                            {safeActionUrl && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => handleOpenNotification(item)}
                                className="h-8 px-2.5 text-xs gap-1"
                              >
                                <span>Open</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </Button>
                            )}

                            {!item.isRead && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={async () => {
                                  await markAsRead(item.id);
                                  await loadNotifications();
                                }}
                                title="Mark as read"
                                className="h-8 px-2.5 text-xs gap-1"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span className="hidden xsm:inline">Mark Read</span>
                              </Button>
                            )}

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await archiveNotificationItem(item.id);
                                await loadNotifications();
                                toast.info('Notification archived.');
                              }}
                              title="Archive notification"
                              aria-label="Archive notification"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </Button>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await deleteNotificationItem(item.id);
                                await loadNotifications();
                                toast.info('Notification deleted.');
                              }}
                              title="Delete notification"
                              aria-label="Delete notification"
                              className="h-8 w-8 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || loading}
            className="gap-1.5 text-xs"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Previous</span>
          </Button>
          <span className="text-xs font-medium text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || loading}
            className="gap-1.5 text-xs"
          >
            <span>Next</span>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Clear Read Confirmation AlertDialog */}
      <AlertDialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Read Notifications?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove all read and resolved notifications from your inbox. Unread active alerts and upcoming reminders will remain untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmClearRead}
              disabled={clearing}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {clearing ? 'Clearing...' : 'Clear Read Notifications'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
