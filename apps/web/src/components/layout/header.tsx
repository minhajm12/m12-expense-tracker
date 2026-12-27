'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Sun, Moon, Menu, Activity, LogOut, User as UserIcon, Bell, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/auth-context';
import { useNotifications } from '@/lib/notifications';
import { useLogoutConfirmation } from './logout-dialog';
import { NotificationBell } from './notification-bell';
import { RecordTransactionModal } from '@/components/transactions/record-transaction-modal';

interface HeaderProps {
  onMobileMenuToggle?: () => void;
}

export function Header({ onMobileMenuToggle }: HeaderProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const { unreadCount } = useNotifications();
  const { openLogoutConfirm } = useLogoutConfirmation();
  const [mounted, setMounted] = useState(false);
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [showPostTxModal, setShowPostTxModal] = useState(false);
  const consecutiveFailuresRef = useRef(0);

  useEffect(() => {
    setMounted(true);

    let cancelled = false;
    let activeController: AbortController | null = null;

    const checkApiHealth = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        consecutiveFailuresRef.current = 2;
        if (!cancelled) setApiStatus('offline');
        return;
      }

      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
        const res = await fetch(`${apiUrl}/health/ready`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (cancelled) return;

        if (res.ok) {
          const body = await res.json().catch(() => null);
          if (body && body.ok === false) {
            consecutiveFailuresRef.current += 1;
          } else {
            consecutiveFailuresRef.current = 0;
            setApiStatus('online');
            return;
          }
        } else {
          consecutiveFailuresRef.current += 1;
        }

        if (consecutiveFailuresRef.current >= 2) {
          setApiStatus('offline');
        }
      } catch {
        if (cancelled || controller.signal.aborted) return;
        consecutiveFailuresRef.current += 1;
        if (consecutiveFailuresRef.current >= 2) {
          setApiStatus('offline');
        }
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const handleOnline = () => {
      consecutiveFailuresRef.current = 0;
      checkApiHealth();
    };
    const handleOffline = () => {
      consecutiveFailuresRef.current = 2;
      setApiStatus('offline');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkApiHealth();
      }
    };

    checkApiHealth();
    const interval = setInterval(checkApiHealth, 45000);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      activeController?.abort();
      clearInterval(interval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const apiTooltip =
    apiStatus === 'online'
      ? 'API and database are connected and healthy'
      : apiStatus === 'offline'
      ? 'API is disconnected or database is unavailable'
      : 'Checking API connection...';

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between gap-2 border-b border-border bg-background/80 px-3 sm:px-4 md:px-8 backdrop-blur-md">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0 h-9 w-9"
            onClick={onMobileMenuToggle}
            aria-label="Toggle navigation"
          >
            <Menu className="h-5 w-5" />
          </Button>

          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-sm tracking-tight text-foreground xsm:hidden">M12</span>
            <span className="font-bold text-sm tracking-tight text-foreground truncate hidden xsm:inline">
              M12 Expense Tracker
            </span>
            <span className="text-muted-foreground/60 text-xs hidden md:inline">/</span>
            <span className="text-xs text-muted-foreground hidden md:inline truncate">
              Personal Finance Operating System
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Global Post Transaction Shortcut */}
          {isAuthenticated && user && (
            <Button
              type="button"
              size="sm"
              onClick={() => setShowPostTxModal(true)}
              className="h-8 px-2 sm:px-3 text-xs font-semibold gap-1.5"
              title="Post a new transaction"
              aria-label="Post Transaction"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline whitespace-nowrap">Post Transaction</span>
            </Button>
          )}

          {/* Icon-only API Health Indicator */}
          <span
            role="status"
            aria-label={apiTooltip}
            title={apiTooltip}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted/60 shrink-0"
          >
            <Activity
              className={`h-4 w-4 ${
                apiStatus === 'online'
                  ? 'text-emerald-500'
                  : apiStatus === 'offline'
                  ? 'text-rose-500'
                  : 'text-amber-500 animate-pulse'
              }`}
            />
          </span>

          {/* Theme Switcher */}
          {mounted && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 sm:h-9 sm:w-9"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title="Toggle color theme"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          )}

          {/* Header Notification Bell */}
          {isAuthenticated && user && <NotificationBell />}

          {/* User / Auth State */}
          {isAuthenticated && user ? (
            <div className="pl-1.5 sm:pl-2 border-l border-border">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title={user.fullName}
                    aria-label={`Open account menu for ${user.fullName}`}
                    className="rounded-full p-0.5 transition-all hover:ring-2 hover:ring-purple-500/40 focus:outline-none focus:ring-2 focus:ring-purple-500/50"
                  >
                    <UserAvatar user={user} size="sm" className="h-8 w-8 sm:h-9 sm:w-9" />
                  </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex items-center gap-3">
                      <UserAvatar user={user} size="md" />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {user.fullName}
                          </p>
                          {user.role === 'admin' && (
                            <Badge
                              variant="warning"
                              className="text-[9px] px-1 py-0 uppercase shrink-0"
                            >
                              Admin
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
                      </div>
                    </div>
                  </DropdownMenuLabel>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    onSelect={() => router.push('/profile')}
                    className="gap-2.5 py-2"
                  >
                    <UserIcon className="h-4 w-4 text-purple-400" />
                    <span>My Profile</span>
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    onSelect={() => router.push('/notifications')}
                    className="justify-between gap-2.5 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <Bell className="h-4 w-4 text-purple-400" />
                      <span>Notifications</span>
                    </div>
                    {unreadCount > 0 && (
                      <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-purple-600 px-1.5 text-[10px] font-bold text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </DropdownMenuItem>

                  <DropdownMenuSeparator />

                  <DropdownMenuItem
                    onSelect={() => openLogoutConfirm()}
                    className="gap-2.5 py-2 text-rose-500 focus:text-rose-400 focus:bg-rose-500/10"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Logout</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : (
            <div className="flex items-center gap-2 pl-2 border-l border-border">
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Sign In
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm">Get Started</Button>
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* Global Post Transaction Modal */}
      {isAuthenticated && user && (
        <RecordTransactionModal
          isOpen={showPostTxModal}
          onClose={() => setShowPostTxModal(false)}
          defaultPastRecorded={false}
        />
      )}
    </>
  );
}
