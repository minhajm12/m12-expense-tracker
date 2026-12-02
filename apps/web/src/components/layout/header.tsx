'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Sun, Moon, Menu, Activity, LogOut, User as UserIcon, Bell } from 'lucide-react';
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
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  useEffect(() => {
    setMounted(true);

    const checkApiHealth = async () => {
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
        const res = await fetch(`${apiUrl}/health`, { method: 'GET', cache: 'no-store' });
        if (res.ok) {
          setApiOnline(true);
        } else {
          setApiOnline(false);
        }
      } catch {
        setApiOnline(false);
      }
    };

    checkApiHealth();
    const interval = setInterval(checkApiHealth, 15000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-border bg-background/80 px-4 md:px-8 backdrop-blur-md">
      <div className="flex items-center gap-3 min-w-0">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden shrink-0"
          onClick={onMobileMenuToggle}
          aria-label="Toggle navigation"
        >
          <Menu className="h-5 w-5" />
        </Button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold text-sm tracking-tight text-foreground truncate">M12 Expense Tracker</span>
          <span className="text-muted-foreground/60 text-xs hidden sm:inline">/</span>
          <span className="text-xs text-muted-foreground hidden sm:inline truncate">Personal Finance Operating System</span>
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        {/* Live API Health Pill */}
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-muted/60 text-xs font-medium">
          <Activity
            className={`h-3.5 w-3.5 ${
              apiOnline === true
                ? 'text-emerald-500 animate-pulse'
                : apiOnline === false
                ? 'text-red-500'
                : 'text-amber-500'
            }`}
          />
          <span className="text-muted-foreground">API:</span>
          <span className={apiOnline ? 'text-emerald-600 font-semibold dark:text-emerald-400' : 'text-red-500'}>
            {apiOnline === true ? 'Connected' : apiOnline === false ? 'Offline' : 'Checking...'}
          </span>
        </div>

        {/* Theme Switcher */}
        {mounted && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        )}

        {/* Header Notification Bell */}
        {isAuthenticated && user && <NotificationBell />}

        {/* User / Auth State */}
        {isAuthenticated && user ? (
          <div className="pl-2 border-l border-border">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title={user.fullName}
                  aria-label={`Open account menu for ${user.fullName}`}
                  className="rounded-full p-0.5 transition-all hover:ring-2 hover:ring-purple-500/40 focus:outline-none focus:ring-2 focus:ring-purple-500/50"
                >
                  <UserAvatar user={user} size="sm" className="h-9 w-9" />
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex items-center gap-3">
                    <UserAvatar user={user} size="md" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-foreground truncate">{user.fullName}</p>
                        {user.role === 'admin' && (
                          <Badge variant="warning" className="text-[9px] px-1 py-0 uppercase shrink-0">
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
  );
}
