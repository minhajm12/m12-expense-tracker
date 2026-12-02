'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { NotificationItem, NotificationListResponse } from '@finora/shared';
import { useAuth } from './auth-context';
import { authFetch, getApiUrl } from './api-client';
import { emitDataChange, useDataSync } from './data-sync';

const ALLOWED_NOTIFICATION_ROUTE_PREFIXES = [
  '/dashboard',
  '/transactions',
  '/expenses',
  '/income',
  '/accounts',
  '/credit-cards',
  '/emi',
  '/investments',
  '/chit-fund',
  '/lending-borrowing',
  '/budgets',
  '/recurring',
  '/reports',
  '/grocery-list',
  '/todo',
  '/notifications',
  '/profile',
  '/settings',
];

/**
 * Validates that an internal notification actionUrl is a safe relative Next.js route.
 */
export function sanitizeSafeInternalUrl(actionUrl?: string | null): string | null {
  if (!actionUrl || typeof actionUrl !== 'string') return null;
  const trimmed = actionUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  const basePath = trimmed.split('?')[0].split('#')[0];
  const allowed = ALLOWED_NOTIFICATION_ROUTE_PREFIXES.some(
    (prefix) => basePath === prefix || basePath.startsWith(`${prefix}/`)
  );
  return allowed ? trimmed : null;
}

/**
 * Formats an ISO timestamp into a concise human-readable relative label.
 */
export function formatNotificationRelativeTime(isoDate?: string | null): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

interface NotificationsContextType {
  unreadCount: number;
  previewNotifications: NotificationItem[];
  isLoadingPreview: boolean;
  isSyncing: boolean;
  refreshUnreadCount: () => Promise<void>;
  fetchPreview: (limit?: number) => Promise<void>;
  syncNow: (silent?: boolean) => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  archiveNotificationItem: (id: string) => Promise<void>;
  deleteNotificationItem: (id: string) => Promise<void>;
  clearRead: () => Promise<number>;
}

const NotificationsContext = createContext<NotificationsContextType | undefined>(undefined);

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [previewNotifications, setPreviewNotifications] = useState<NotificationItem[]>([]);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncedUserIdRef = useRef<string | null>(null);

  const refreshUnreadCount = useCallback(async () => {
    if (!isAuthenticated || !user) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/notifications/unread-count`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && typeof json.data?.unreadCount === 'number') {
          setUnreadCount(json.data.unreadCount);
        }
      }
    } catch {
      // Non-blocking background poll
    }
  }, [isAuthenticated, user]);

  const fetchPreview = useCallback(
    async (limit = 8) => {
      if (!isAuthenticated || !user) {
        setPreviewNotifications([]);
        setUnreadCount(0);
        return;
      }
      setIsLoadingPreview(true);
      try {
        const res = await authFetch(
          `${getApiUrl()}/api/v1/notifications?filter=all&page=1&limit=${limit}`,
          { method: 'GET', cache: 'no-store' }
        );
        if (res.ok) {
          const json = await res.json();
          const data = json.data as NotificationListResponse | undefined;
          if (json.success && data) {
            setPreviewNotifications(data.notifications || []);
            setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : 0);
          }
        }
      } catch {
        // Non-blocking
      } finally {
        setIsLoadingPreview(false);
      }
    },
    [isAuthenticated, user]
  );

  const syncNow = useCallback(
    async (silent = false) => {
      if (!isAuthenticated || !user) return;
      if (!silent) setIsSyncing(true);
      try {
        const res = await authFetch(`${getApiUrl()}/api/v1/notifications/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && typeof json.data?.unreadCount === 'number') {
            setUnreadCount(json.data.unreadCount);
          }
          emitDataChange('notifications');
        }
      } catch {
        // Non-blocking
      } finally {
        if (!silent) setIsSyncing(false);
      }
    },
    [isAuthenticated, user]
  );

  const markAsRead = useCallback(
    async (id: string) => {
      if (!isAuthenticated || !user) return;
      setPreviewNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n))
      );
      try {
        const res = await authFetch(`${getApiUrl()}/api/v1/notifications/${id}/read`, {
          method: 'PATCH',
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && typeof json.data?.unreadCount === 'number') {
            setUnreadCount(json.data.unreadCount);
          }
          emitDataChange('notifications');
        }
      } catch {
        refreshUnreadCount();
      }
    },
    [isAuthenticated, user, refreshUnreadCount]
  );

  const markAllAsRead = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    const nowIso = new Date().toISOString();
    setPreviewNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, readAt: n.readAt || nowIso })));
    setUnreadCount(0);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/notifications/read-all`, {
        method: 'PATCH',
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && typeof json.data?.unreadCount === 'number') {
          setUnreadCount(json.data.unreadCount);
        }
        emitDataChange('notifications');
      }
    } catch {
      refreshUnreadCount();
    }
  }, [isAuthenticated, user, refreshUnreadCount]);

  const archiveNotificationItem = useCallback(
    async (id: string) => {
      if (!isAuthenticated || !user) return;
      setPreviewNotifications((prev) => prev.filter((n) => n.id !== id));
      try {
        const res = await authFetch(`${getApiUrl()}/api/v1/notifications/${id}/archive`, {
          method: 'PATCH',
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && typeof json.data?.unreadCount === 'number') {
            setUnreadCount(json.data.unreadCount);
          }
          emitDataChange('notifications');
        }
      } catch {
        refreshUnreadCount();
      }
    },
    [isAuthenticated, user, refreshUnreadCount]
  );

  const deleteNotificationItem = useCallback(
    async (id: string) => {
      if (!isAuthenticated || !user) return;
      setPreviewNotifications((prev) => prev.filter((n) => n.id !== id));
      try {
        const res = await authFetch(`${getApiUrl()}/api/v1/notifications/${id}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && typeof json.data?.unreadCount === 'number') {
            setUnreadCount(json.data.unreadCount);
          }
          emitDataChange('notifications');
        }
      } catch {
        refreshUnreadCount();
      }
    },
    [isAuthenticated, user, refreshUnreadCount]
  );

  const clearRead = useCallback(async (): Promise<number> => {
    if (!isAuthenticated || !user) return 0;
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/notifications`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          if (typeof json.data?.unreadCount === 'number') {
            setUnreadCount(json.data.unreadCount);
          }
          setPreviewNotifications((prev) => prev.filter((n) => !n.isRead && n.status !== 'resolved'));
          emitDataChange('notifications');
          return json.data?.deletedCount || 0;
        }
      }
    } catch {
      refreshUnreadCount();
    }
    return 0;
  }, [isAuthenticated, user, refreshUnreadCount]);

  // Reset state immediately on logout or user switch; sync once per authenticated user session
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      syncedUserIdRef.current = null;
      setUnreadCount(0);
      setPreviewNotifications([]);
      return;
    }

    refreshUnreadCount();

    if (syncedUserIdRef.current !== user.id) {
      syncedUserIdRef.current = user.id;
      syncNow(true);
    }

    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        refreshUnreadCount();
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [isAuthenticated, user?.id, refreshUnreadCount, syncNow]);

  // Keep unread badge synchronized when related financial data mutates
  useDataSync(
    () => {
      if (isAuthenticated && user?.id) {
        refreshUnreadCount();
      }
    },
    ['notifications', 'transactions', 'credit-cards', 'emi', 'investments', 'lending', 'budgets', 'recurring', 'user', 'all']
  );

  return (
    <NotificationsContext.Provider
      value={{
        unreadCount,
        previewNotifications,
        isLoadingPreview,
        isSyncing,
        refreshUnreadCount,
        fetchPreview,
        syncNow,
        markAsRead,
        markAllAsRead,
        archiveNotificationItem,
        deleteNotificationItem,
        clearRead,
      }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextType {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationsProvider');
  }
  return ctx;
}
