'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  LayoutDashboard,
  Wallet,
  ArrowLeftRight,
  ArrowUpDown,
  TrendingDown,
  TrendingUp,
  ArrowDownLeft,
  CreditCard,
  PieChart,
  Repeat,
  FileText,
  Settings,
  ShieldAlert,
  Coins,
  HandCoins,
  Landmark,
  ChevronRight,
  ChevronDown,
  Layers,
  Sliders,
  RotateCcw,
  FileSpreadsheet,
  LogOut,
  ListChecks,
  ShoppingBasket,
  Bell,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/logo';
import { UserAvatar } from '@/components/ui/user-avatar';
import { useAuth } from '@/lib/auth-context';
import { useNotifications } from '@/lib/notifications';
import { useLogoutConfirmation } from './logout-dialog';

interface SidebarProps {
  className?: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}

export function Sidebar({ className, onNavigate, collapsed = false }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const { unreadCount } = useNotifications();
  const { openLogoutConfirm } = useLogoutConfirmation();
  const shouldReduceMotion = useReducedMotion();

  const expenseTrackerEnabled = user?.modulePreferences?.expenseTracker !== false;
  const emiEnabled = user?.modulePreferences?.emi !== false;
  const lendingEnabled = user?.modulePreferences?.lendingBorrowing !== false;
  const budgetEnabled = user?.modulePreferences?.budget !== false;
  const recurringEnabled = user?.modulePreferences?.recurringTransactions !== false;
  const creditCardsEnabled = user?.modulePreferences?.creditCards !== false;
  const chitFundEnabled = user?.modulePreferences?.chitFund !== false;
  const investmentEnabled = user?.modulePreferences?.investment !== false;
  const groceryListEnabled = user?.modulePreferences?.groceryList !== false;

  const isIncomeExpenseActive =
    pathname === '/transactions' ||
    pathname.startsWith('/transactions/') ||
    pathname === '/expenses' ||
    pathname.startsWith('/expenses/') ||
    pathname === '/income' ||
    pathname.startsWith('/income/') ||
    pathname === '/category-wise' ||
    pathname.startsWith('/category-wise/') ||
    pathname === '/pass-through' ||
    pathname.startsWith('/pass-through/');

  const [incomeExpenseOpen, setIncomeExpenseOpen] = useState(isIncomeExpenseActive);

  useEffect(() => {
    if (isIncomeExpenseActive) {
      setIncomeExpenseOpen(true);
    }
  }, [isIncomeExpenseActive]);

  const isSettingsActive =
    pathname === '/settings' ||
    pathname.startsWith('/settings/');

  const [settingsOpen, setSettingsOpen] = useState(isSettingsActive);

  useEffect(() => {
    if (isSettingsActive) {
      setSettingsOpen(true);
    }
  }, [isSettingsActive]);

  const incomeExpenseChildren = [
    { name: 'Transactions', href: '/transactions', icon: ArrowLeftRight },
    { name: 'Expenses', href: '/expenses', icon: TrendingDown },
    { name: 'Income', href: '/income', icon: TrendingUp },
    { name: 'Category Wise', href: '/category-wise', icon: Layers },
    { name: 'Pass-Through Money', href: '/pass-through', icon: ArrowDownLeft },
  ];

  const primaryNavigation = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard },
    { name: 'Accounts', href: '/accounts', icon: Wallet },
  ];

  const secondaryNavigation = [
    ...(lendingEnabled ? [{ name: 'Lending & Borrowing', href: '/lending-borrowing', icon: HandCoins }] : []),
    ...(emiEnabled ? [{ name: 'EMI Management', href: '/emi', icon: Landmark }] : []),
    ...(chitFundEnabled ? [{ name: 'Chit Fund', href: '/chit-fund', icon: Coins }] : []),
    ...(investmentEnabled ? [{ name: 'Investments', href: '/investments', icon: TrendingUp }] : []),
    ...(creditCardsEnabled ? [{ name: 'Credit Cards', href: '/credit-cards', icon: CreditCard }] : []),
    ...(budgetEnabled ? [{ name: 'Budgets', href: '/budgets', icon: PieChart }] : []),
    ...(recurringEnabled ? [{ name: 'Recurring', href: '/recurring', icon: Repeat }] : []),
    { name: 'Reports', href: '/reports', icon: FileText },
    ...(groceryListEnabled ? [{ name: 'Grocery List', href: '/grocery-list', icon: ShoppingBasket }] : []),
  ];

  const settingsChildren = [
    { name: 'Application Settings', href: '/settings/application', icon: Sliders },
    { name: 'Import Data', href: '/settings/import-data', icon: FileSpreadsheet },
    { name: 'Reset & Delete', href: '/settings/reset-delete', icon: RotateCcw },
  ];

  return (
    <>
      <aside
        className={cn(
          'flex h-full min-h-0 max-h-[100dvh] lg:h-screen w-64 flex-col border-r border-border bg-card/60 backdrop-blur-md px-4 py-6',
          collapsed && 'w-20 px-2 items-center',
          className
        )}
      >
        {/* Brand Header */}
        <div className="flex flex-col gap-1 px-2 mb-6">
          <Link href="/" className="flex items-center gap-2 py-1">
            <Logo height={32} className="h-8 max-w-[190px]" />
          </Link>
          <p className="text-[11px] text-muted-foreground font-medium pl-1">Personal Finance System</p>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
          <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70 mb-2">
            Platform Menu
          </p>

          {/* Top links: Dashboard, Accounts */}
          {primaryNavigation.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;

            return (
              <Link
                key={item.name}
                href={item.href}
                prefetch={true}
                onClick={onNavigate}
                className={cn(
                  'group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={cn(
                      'h-4 w-4 transition-colors',
                      isActive ? 'text-primary-foreground' : 'text-muted-foreground group-hover:text-foreground'
                    )}
                  />
                  <span>{item.name}</span>
                </div>
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100',
                    isActive && 'opacity-100 text-primary-foreground'
                  )}
                />
              </Link>
            );
          })}

          {/* Income & Expense Parent Item with Smooth Dropdown */}
          {expenseTrackerEnabled && (
            <div className="space-y-0.5">
              <button
                type="button"
                aria-expanded={incomeExpenseOpen}
                aria-controls="income-expense-submenu"
                onClick={() => setIncomeExpenseOpen((prev) => !prev)}
                className={cn(
                  'w-full group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 text-left',
                  isIncomeExpenseActive
                    ? 'bg-muted/70 text-foreground font-semibold'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <div className="flex items-center gap-3">
                  <ArrowUpDown
                    className={cn(
                      'h-4 w-4 transition-colors',
                      isIncomeExpenseActive ? 'text-primary font-bold' : 'text-muted-foreground group-hover:text-foreground'
                    )}
                  />
                  <span>Income & Expense</span>
                </div>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 text-muted-foreground transition-transform duration-200',
                    incomeExpenseOpen && 'rotate-180',
                    isIncomeExpenseActive && 'text-foreground'
                  )}
                />
              </button>

              {/* Nested Submenu: Transactions, Expenses, Income, Category Wise, Pass-Through Money */}
              <AnimatePresence initial={false}>
                {incomeExpenseOpen && (
                  <motion.div
                    id="income-expense-submenu"
                    role="region"
                    aria-label="Income & Expense submenu"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{
                      height: 'auto',
                      opacity: 1,
                      transition: shouldReduceMotion
                        ? { duration: 0 }
                        : {
                            height: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
                            opacity: { duration: 0.16, delay: 0.04 },
                          },
                    }}
                    exit={{
                      height: 0,
                      opacity: 0,
                      transition: shouldReduceMotion
                        ? { duration: 0 }
                        : {
                            height: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
                            opacity: { duration: 0.1 },
                          },
                    }}
                    className="overflow-hidden"
                  >
                    <div className="pl-3 py-1 space-y-1 ml-4 border-l border-border/70 my-1">
                      {incomeExpenseChildren.map((child) => {
                        const isChildActive = pathname === child.href;
                        const ChildIcon = child.icon;

                        return (
                          <Link
                            key={child.name}
                            href={child.href}
                            prefetch={true}
                            onClick={onNavigate}
                            className={cn(
                              'group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-150',
                              isChildActive
                                ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <ChildIcon
                                className={cn(
                                 'h-3.5 w-3.5 transition-colors shrink-0',
                                  isChildActive
                                    ? 'text-primary-foreground'
                                    : 'text-muted-foreground group-hover:text-foreground'
                                )}
                              />
                              <span>{child.name}</span>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Secondary Links: Lending, EMI, Chit Fund, Investments, Credit Cards, Budgets, Recurring, Reports, To-Do */}
          {secondaryNavigation.map((item) => {
            const isActive =
              item.href === '/grocery-list'
                ? pathname === '/grocery-list' || pathname.startsWith('/grocery-list/') || pathname === '/todo' || pathname.startsWith('/todo/')
                : pathname === item.href;
            const Icon = item.icon;

            return (
              <Link
                key={item.name}
                href={item.href}
                prefetch={true}
                onClick={onNavigate}
                className={cn(
                  'group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={cn(
                      'h-4 w-4 transition-colors',
                      isActive ? 'text-primary-foreground' : 'text-muted-foreground group-hover:text-foreground'
                    )}
                  />
                  <span>{item.name}</span>
                </div>
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100',
                    isActive && 'opacity-100 text-primary-foreground'
                  )}
                />
              </Link>
            );
          })}

          {/* Notifications Navigation Item (immediately above Settings) */}
          <Link
            href="/notifications"
            prefetch={true}
            onClick={onNavigate}
            title={collapsed ? 'Notifications' : undefined}
            className={cn(
              'group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150',
              pathname === '/notifications' || pathname.startsWith('/notifications/')
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              collapsed && 'justify-center px-2 relative'
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <Bell
                  className={cn(
                    'h-4 w-4 transition-colors',
                    pathname === '/notifications' || pathname.startsWith('/notifications/')
                      ? 'text-primary-foreground'
                      : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                {collapsed && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-purple-500 ring-2 ring-background" />
                )}
              </div>
              {!collapsed && <span className="truncate">Notifications</span>}
            </div>
            {!collapsed && unreadCount > 0 && (
              <span
                className={cn(
                  'inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold leading-none shrink-0',
                  pathname === '/notifications' || pathname.startsWith('/notifications/')
                    ? 'bg-white/20 text-white'
                    : 'bg-purple-600 text-white'
                )}
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>

          {/* Settings Accordion Dropdown */}
          <div className="space-y-0.5">
            <button
              type="button"
              aria-expanded={settingsOpen}
              aria-controls="settings-submenu"
              onClick={() => setSettingsOpen((prev) => !prev)}
              className={cn(
                'w-full group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 text-left',
                isSettingsActive
                  ? 'bg-muted/70 text-foreground font-semibold'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <div className="flex items-center gap-3">
                <Settings
                  className={cn(
                    'h-4 w-4 transition-colors',
                    isSettingsActive ? 'text-primary font-bold' : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                <span>Settings</span>
              </div>
              <ChevronDown
                className={cn(
                  'h-3.5 w-3.5 text-muted-foreground transition-transform duration-200',
                  settingsOpen && 'rotate-180',
                  isSettingsActive && 'text-foreground'
                )}
              />
            </button>

            {/* Nested Submenu: Application Settings, Reset & Delete */}
            <AnimatePresence initial={false}>
              {settingsOpen && (
                <motion.div
                  id="settings-submenu"
                  role="region"
                  aria-label="Settings submenu"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{
                    height: 'auto',
                    opacity: 1,
                    transition: shouldReduceMotion
                      ? { duration: 0 }
                      : {
                          height: { duration: 0.22, ease: [0.16, 1, 0.3, 1] },
                          opacity: { duration: 0.16, delay: 0.04 },
                        },
                  }}
                  exit={{
                    height: 0,
                    opacity: 0,
                    transition: shouldReduceMotion
                      ? { duration: 0 }
                      : {
                          height: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
                          opacity: { duration: 0.1 },
                        },
                  }}
                  className="overflow-hidden"
                >
                  <div className="pl-3 py-1 space-y-1 ml-4 border-l border-border/70 my-1">
                    {settingsChildren.map((child) => {
                      const isChildActive = pathname === child.href;
                      const ChildIcon = child.icon;

                      return (
                        <Link
                          key={child.name}
                          href={child.href}
                          prefetch={true}
                          onClick={onNavigate}
                          className={cn(
                            'group flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-150',
                            isChildActive
                              ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                          )}
                        >
                          <div className="flex items-center gap-2.5">
                            <ChildIcon
                              className={cn(
                                'h-3.5 w-3.5 transition-colors shrink-0',
                                isChildActive
                                  ? 'text-primary-foreground'
                                  : 'text-muted-foreground group-hover:text-foreground'
                              )}
                            />
                            <span>{child.name}</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Admin Item (if admin) */}
          {isAdmin && (
            <Link
              href="/admin"
              onClick={onNavigate}
              className={cn(
                'group flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150',
                pathname === '/admin'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <div className="flex items-center gap-3">
                <ShieldAlert
                  className={cn(
                    'h-4 w-4 transition-colors',
                    pathname === '/admin' ? 'text-primary-foreground' : 'text-muted-foreground group-hover:text-foreground'
                  )}
                />
                <span>Admin</span>
              </div>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase',
                  pathname === '/admin'
                    ? 'bg-white/20 text-white'
                    : 'bg-muted text-muted-foreground group-hover:bg-muted/80'
                )}
              >
                Admin
              </span>
            </Link>
          )}

          {/* Logout Action Button below Admin */}
          <button
            type="button"
            onClick={openLogoutConfirm}
            className="w-full group mt-2 flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition-all duration-150 border border-transparent hover:border-rose-500/20"
          >
            <div className="flex items-center gap-3">
              <LogOut className="h-4 w-4 text-rose-400 group-hover:text-rose-300 transition-colors" />
              <span>Logout</span>
            </div>
          </button>
        </nav>

        {/* User Profile Bottom Section */}
        <div className="mt-auto shrink-0 border-t border-border pt-3 px-1">
          {user && (
            <Link
              href="/profile"
              prefetch={true}
              onClick={onNavigate}
              title={user.fullName}
              aria-label={`Open profile for ${user.fullName}`}
              className={cn(
                'group flex items-center gap-3 rounded-xl p-2.5 transition-all duration-150 border',
                pathname === '/profile' || pathname.startsWith('/profile/')
                  ? 'bg-purple-500/15 border-purple-500/40 text-foreground shadow-xs'
                  : 'bg-muted/40 border-transparent hover:bg-muted hover:border-border/80',
                collapsed && 'justify-center px-2'
              )}
            >
              <UserAvatar user={user} size="md" />
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-foreground truncate group-hover:text-purple-400 transition-colors">
                    {user.fullName}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {user.email}
                  </p>
                </div>
              )}
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}
