'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/toast';
import { CategoryManagement } from '@/components/settings/category-management';
import { NotificationPreferencesCard } from '@/components/settings/notification-preferences-card';
import {
  Coins,
  CreditCard,
  Repeat,
  Sliders,
  Building2,
  ArrowRight,
  Wallet,
  ArrowLeftRight,
  HandCoins,
  Landmark,
  PieChart,
  TrendingUp,
  ShoppingBasket,
} from 'lucide-react';
import { BankAccount, ModulePreferences } from '@finora/shared';
import { emitDataChange } from '@/lib/data-sync';

export default function ApplicationSettingsPage() {
  const { user, refreshUser } = useAuth();
  const [expenseTracker, setExpenseTracker] = useState(true);
  const [emi, setEmi] = useState(true);
  const [lendingBorrowing, setLendingBorrowing] = useState(true);
  const [budget, setBudget] = useState(true);
  const [recurringTransactions, setRecurringTransactions] = useState(true);
  const [creditCards, setCreditCards] = useState(true);
  const [chitFund, setChitFund] = useState(true);
  const [investment, setInvestment] = useState(true);
  const [groceryList, setGroceryList] = useState(true);
  const [saving, setSaving] = useState(false);

  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // Sync state with user preferences
  useEffect(() => {
    if (user?.modulePreferences) {
      setExpenseTracker(user.modulePreferences.expenseTracker !== false);
      setEmi(user.modulePreferences.emi !== false);
      setLendingBorrowing(user.modulePreferences.lendingBorrowing !== false);
      setBudget(user.modulePreferences.budget !== false);
      setRecurringTransactions(user.modulePreferences.recurringTransactions !== false);
      setCreditCards(user.modulePreferences.creditCards !== false);
      setChitFund(user.modulePreferences.chitFund !== false);
      setInvestment(user.modulePreferences.investment !== false);
      setGroceryList(user.modulePreferences.groceryList !== false);
    }
  }, [user]);

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  const fetchAccounts = async () => {
    setLoadingAccounts(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/accounts`, { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.success) {
        setAccounts(json.data || []);
      }
    } catch {
      // Ignored
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  const isChitFundEnabled = user?.modulePreferences?.chitFund !== false;
  const designatedChitFundAccount = accounts.find((a) => (a as any).isChitFundAccount || (a as any).isDesignatedForChitFund);

  const toggleModule = async (key: keyof ModulePreferences) => {
    const current = {
      expenseTracker,
      emi,
      lendingBorrowing,
      budget,
      recurringTransactions,
      creditCards,
      chitFund,
      investment,
      groceryList,
    };
    const updated = { ...current, [key]: !current[key] };

    // Update local state
    if (key === 'expenseTracker') setExpenseTracker(updated.expenseTracker);
    if (key === 'emi') setEmi(updated.emi);
    if (key === 'lendingBorrowing') setLendingBorrowing(updated.lendingBorrowing);
    if (key === 'budget') setBudget(updated.budget);
    if (key === 'recurringTransactions') setRecurringTransactions(updated.recurringTransactions);
    if (key === 'creditCards') setCreditCards(updated.creditCards);
    if (key === 'chitFund') setChitFund(updated.chitFund);
    if (key === 'investment') setInvestment(updated.investment);
    if (key === 'groceryList') setGroceryList(updated.groceryList);

    setSaving(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/module-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(updated),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Feature preference updated successfully`);
        await refreshUser();
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to update preferences');
        // Revert local state
        setExpenseTracker(current.expenseTracker);
        setEmi(current.emi);
        setLendingBorrowing(current.lendingBorrowing);
        setBudget(current.budget);
        setRecurringTransactions(current.recurringTransactions);
        setCreditCards(current.creditCards);
        setChitFund(current.chitFund);
        setInvestment(current.investment);
        setGroceryList(current.groceryList);
      }
    } catch {
      toast.error('Network error saving preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-in fade-in duration-300">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <Sliders className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Application Settings</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Customize modular workspaces, feature visibility, designated fund accounts, and category items.
            </p>
          </div>
        </div>
      </div>

      {/* Features & Modules Card */}
      <Card className="border-border shadow-xs">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg font-semibold">Features & Modules</CardTitle>
              <CardDescription className="text-xs text-muted-foreground mt-0.5">
                Enable or disable modular workspaces independently for your account. All underlying records,
                accounts, and transactions remain securely preserved when a module is disabled.
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-xs">
              Per-User Storage
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="divide-y divide-border/60">
          {[
            {
              key: 'expenseTracker' as const,
              title: 'Expense Tracker — Transactions',
              description: 'Record income, expenses, and financial transactions.',
              icon: ArrowLeftRight,
              colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
              enabled: expenseTracker,
            },
            {
              key: 'emi' as const,
              title: 'EMI Management',
              description: 'Track EMI schedules, payments, and remaining installments.',
              icon: Landmark,
              colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
              enabled: emi,
            },
            {
              key: 'lendingBorrowing' as const,
              title: 'Lending & Borrowing',
              description: 'Track money lent to others and money borrowed.',
              icon: HandCoins,
              colorClass: 'bg-purple-500/10 text-purple-500 border-purple-500/20',
              enabled: lendingBorrowing,
            },
            {
              key: 'budget' as const,
              title: 'Budget Management',
              description: 'Set category budgets and monitor spending.',
              icon: PieChart,
              colorClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
              enabled: budget,
            },
            {
              key: 'recurringTransactions' as const,
              title: 'Recurring Transactions',
              description: 'Manage subscriptions, bills, and recurring payments.',
              icon: Repeat,
              colorClass: 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20',
              enabled: recurringTransactions,
            },
            {
              key: 'creditCards' as const,
              title: 'Credit Card Management',
              description: 'Track card expenses, outstanding balances, and repayments.',
              icon: CreditCard,
              colorClass: 'bg-[#CC0000]/10 text-[#CC0000] border-[#CC0000]/20',
              enabled: creditCards,
            },
            {
              key: 'chitFund' as const,
              title: 'Chit Fund Management',
              description: 'Manage chit members, collections, winners, payouts, and balances.',
              icon: Coins,
              colorClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
              enabled: chitFund,
            },
            {
              key: 'investment' as const,
              title: 'Investment Management',
              description: 'Track capital investments, mutual funds, stocks, and external chit funds.',
              icon: TrendingUp,
              colorClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
              enabled: investment,
            },
            {
              key: 'groceryList' as const,
              title: 'Grocery List',
              description: 'Manage grocery items, checklists, and purchased statuses.',
              icon: ShoppingBasket,
              colorClass: 'bg-teal-500/10 text-teal-500 border-teal-500/20',
              enabled: groceryList,
            },
          ].map((m) => {
            const Icon = m.icon;
            return (
              <div key={m.key} className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-bold border ${m.colorClass}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-foreground">{m.title}</h3>
                      <Badge variant={m.enabled ? 'success' : 'secondary'} className="text-[10px]">
                        {m.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                      {m.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-center">
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={() => toggleModule(m.key)}
                      disabled={saving}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                  </label>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Chit Fund Bank Account Designation Card (Only when Chit Fund is enabled) */}
      {isChitFundEnabled && (
        <Card className="border-border shadow-xs">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-semibold">Designated Chit Fund Bank Account</CardTitle>
                <CardDescription className="text-xs text-muted-foreground mt-0.5">
                  Identifies the single bank account designated to receive and hold chit fund pool money.
                </CardDescription>
              </div>
              <Link href="/accounts">
                <Button size="sm" variant="outline" className="gap-2 text-xs">
                  <Wallet className="h-3.5 w-3.5" />
                  Manage Accounts
                </Button>
              </Link>
            </div>
          </CardHeader>

          <CardContent>
            {loadingAccounts ? (
              <p className="text-xs text-muted-foreground">Checking designated accounts...</p>
            ) : designatedChitFundAccount ? (
              <div className="flex items-center justify-between p-4 rounded-xl border border-primary/20 bg-primary/5">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-foreground">
                        {designatedChitFundAccount.accountName}
                      </p>
                      <Badge variant="success" className="text-[10px]">
                        Designated Account
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {designatedChitFundAccount.bankName} • Account Balance: ₹
                      {designatedChitFundAccount.currentBalance.toLocaleString()}
                    </p>
                  </div>
                </div>

                <Link href="/accounts">
                  <Button size="sm" variant="ghost" className="gap-1 text-xs">
                    <span>Reassign</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="p-4 rounded-xl border border-dashed border-border text-center space-y-2">
                <p className="text-sm font-medium text-muted-foreground">
                  No bank account is currently designated for Chit Fund.
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Designate an account in the Accounts section by checking &quot;Use this account for Chit Fund&quot;. Only one account can be designated at a time.
                </p>
                <Link href="/accounts" className="inline-block pt-1">
                  <Button size="sm" variant="outline" className="text-xs">
                    Designate Bank Account
                  </Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Notification Preferences Section */}
      <NotificationPreferencesCard />

      {/* Categories Items Section */}
      <CategoryManagement />
    </div>
  );
}
