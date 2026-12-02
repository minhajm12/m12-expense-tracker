'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck, ArrowRight } from 'lucide-react';
import { NotificationItem, NotificationSourceModule } from '@finora/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  useNotifications,
  sanitizeSafeInternalUrl,
  formatNotificationRelativeTime,
} from '@/lib/notifications';

const MODULE_LABELS: Record<NotificationSourceModule, string> = {
  credit_cards: 'Credit Card',
  emi: 'EMI',
  investments: 'Investment',
  chit_fund: 'Chit Fund',
  lending_borrowing: 'Lending',
  recurring: 'Recurring',
  budgets: 'Budget',
  profile: 'Profile',
  security: 'Security',
  system: 'System',
};

function getPriorityVariant(priority: NotificationItem['priority']) {
  if (priority === 'critical' || priority === 'high') return 'destructive' as const;
  if (priority === 'medium') return 'warning' as const;
  return 'secondary' as const;
}

export function NotificationBell() {
  const router = useRouter();
  const {
    unreadCount,
    previewNotifications,
    isLoadingPreview,
    fetchPreview,
    markAsRead,
    markAllAsRead,
  } = useNotifications();
  const [open, setOpen] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      fetchPreview(8);
    }
  };

  const handleItemClick = async (item: NotificationItem) => {
    if (!item.isRead) {
      await markAsRead(item.id);
    }
    const safeUrl = sanitizeSafeInternalUrl(item.actionUrl);
    setOpen(false);
    if (safeUrl) {
      router.push(safeUrl);
    } else {
      router.push('/notifications');
    }
  };

  const badgeLabel = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : 'Notifications'
          }
          title="Notifications"
          className="relative h-9 w-9 rounded-full border border-border/70 bg-muted/40 hover:bg-muted transition-colors"
        >
          <Bell className="h-4 w-4 text-foreground" />
          {unreadCount > 0 && (
            <span
              className={cn(
                'absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-purple-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-background shadow-sm'
              )}
            >
              {badgeLabel}
            </span>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(calc(100vw-1rem),390px)] p-0 overflow-hidden border-border bg-card shadow-2xl"
      >
        {/* Popover Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 bg-muted/20">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="h-4 w-4 text-purple-500 shrink-0" />
            <h3 className="text-sm font-semibold text-foreground truncate">Notifications</h3>
            {unreadCount > 0 && (
              <Badge variant="default" className="h-5 px-1.5 text-[10px] bg-purple-600 text-white">
                {unreadCount} unread
              </Badge>
            )}
          </div>

          {unreadCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => markAllAsRead()}
              className="h-7 px-2 text-xs text-purple-500 hover:text-purple-400 hover:bg-purple-500/10 gap-1 shrink-0"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span className="hidden xsm:inline">Mark all read</span>
            </Button>
          )}
        </div>

        {/* Recent Preview List */}
        <div className="max-h-[360px] overflow-y-auto divide-y divide-border/60">
          {isLoadingPreview && previewNotifications.length === 0 ? (
            <div className="p-4 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-1.5 animate-pulse">
                  <div className="h-3.5 w-2/3 rounded bg-muted" />
                  <div className="h-3 w-full rounded bg-muted/70" />
                </div>
              ))}
            </div>
          ) : previewNotifications.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted/60 text-muted-foreground">
                <Bell className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-foreground">You&apos;re all caught up</p>
              <p className="mt-1 text-xs text-muted-foreground">
                No payment reminders, overdue alerts, or security notices right now.
              </p>
            </div>
          ) : (
            previewNotifications.map((item) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleItemClick(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleItemClick(item);
                  }
                }}
                className={cn(
                  'group relative flex items-start gap-3 px-4 py-3 text-left transition-colors cursor-pointer hover:bg-muted/50 focus:outline-none focus:bg-muted/60',
                  !item.isRead
                    ? 'bg-purple-500/[0.06] border-l-2 border-l-purple-500'
                    : 'opacity-80'
                )}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!item.isRead && (
                        <span className="h-2 w-2 rounded-full bg-purple-500 shrink-0" />
                      )}
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                        {MODULE_LABELS[item.sourceModule] || 'Alert'}
                      </span>
                      {(item.priority === 'critical' || item.priority === 'high') && (
                        <Badge
                          variant={getPriorityVariant(item.priority)}
                          className="h-4 px-1.5 text-[9px] uppercase"
                        >
                          {item.priority}
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      {formatNotificationRelativeTime(item.createdAt)}
                    </span>
                  </div>

                  <p
                    className={cn(
                      'text-xs leading-snug line-clamp-1',
                      !item.isRead ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'
                    )}
                  >
                    {item.title}
                  </p>
                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {item.message}
                  </p>
                </div>

                {!item.isRead && (
                  <button
                    type="button"
                    title="Mark as read"
                    aria-label="Mark notification as read"
                    onClick={(e) => {
                      e.stopPropagation();
                      markAsRead(item.id);
                    }}
                    className="mt-0.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-border bg-muted/20 px-4 py-2.5">
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1 text-xs font-semibold text-purple-500 hover:text-purple-400 transition-colors"
          >
            <span>View All Notifications</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
