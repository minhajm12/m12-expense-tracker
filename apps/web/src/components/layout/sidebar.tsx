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
  LogOut,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/logo';
import { useAuth } from '@/lib/auth-context';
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

interface SidebarProps {
  className?: string;
  onNavigate?: () => void;
}

export function Sidebar({ className, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAdmin, logout } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const expenseTrackerEnabled = user?.modulePreferences?.expenseTracker !== false;
  const emiEnabled = user?.modulePreferences?.emi !== false;
  const lendingEnabled = user?.modulePreferences?.lendingBorrowing !== false;
  const budgetEnabled = user?.modulePreferences?.budget !== false;
  const recurringEnabled = user?.modulePreferences?.recurringTransactions !== false;
  const creditCardsEnabled = user?.modulePreferences?.creditCards !== false;
  const chitFundEnabled = user?.modulePreferences?.chitFund !== false;
  const investmentEnabled = user?.modulePreferences?.investment !== false;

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
  ];

  const settingsChildren = [
    { name: 'Application Settings', href: '/settings/application', icon: Sliders },
    { name: 'Reset & Delete', href: '/settings/reset-delete', icon: RotateCcw },
  ];

  const handleLogoutConfirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    try {
      setIsLoggingOut(true);
      await logout();
      setLogoutDialogOpen(false);
      if (onNavigate) onNavigate();
      router.push('/login');
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      <aside
        className={cn(
          'flex h-screen w-64 flex-col border-r border-border bg-card/60 backdrop-blur-md px-4 py-6',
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

          {/* Secondary Links: Lending, EMI, Chit Fund, Investments, Credit Cards, Budgets, Recurring, Reports */}
          {secondaryNavigation.map((item) => {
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
            onClick={() => setLogoutDialogOpen(true)}
            className="w-full group mt-2 flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition-all duration-150 border border-transparent hover:border-rose-500/20"
          >
            <div className="flex items-center gap-3">
              <LogOut className="h-4 w-4 text-rose-400 group-hover:text-rose-300 transition-colors" />
              <span>Logout</span>
            </div>
          </button>
        </nav>

        {/* Footer Info */}
        <div className="mt-auto border-t border-border pt-4 px-2">
          <div className="rounded-lg bg-muted/40 p-3">
            <p className="text-xs font-semibold text-foreground">M12 Expense Tracker</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Personal Finance System
            </p>
          </div>
        </div>
      </aside>

      {/* Logout Confirmation AlertDialog */}
      <AlertDialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Logout</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to log out of your M12 Expense Tracker account? You will need to sign in again to access your financial data.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isLoggingOut}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isLoggingOut}
              onClick={handleLogoutConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isLoggingOut ? 'Logging out...' : 'Logout'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
