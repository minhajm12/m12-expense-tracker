'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { MonthYearPicker } from '@/components/ui/month-year-picker';
import {
  TrendingDown,
  TrendingUp,
  Receipt,
  Calendar,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Layers,
  ArrowDownLeft,
  DollarSign,
  PieChart as PieChartIcon,
  Tag,
  CreditCard,
  Building2,
  ExternalLink,
  X,
  RotateCcw,
  Sliders,
  Check,
  Search,
  Sparkles,
  Minus,
  Eye,
  Trash2,
  Upload,
  Pencil,
} from 'lucide-react';
import {
  formatCurrency,
  MonthlyExpensesReportData,
  MonthlyExpenseTransaction,
  MonthlyExpenseCategoryBreakdown,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { useDataSync } from '@/lib/data-sync';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
  PieChart,
  Pie,
} from 'recharts';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { FlowAnalyticsSection } from '@/components/analytics/flow-analytics-section';
import { EditTransactionDialog } from '@/components/transactions/edit-transaction-modal';
import dynamic from 'next/dynamic';

const ImportDataWizard = dynamic(
  () => import('@/components/import/import-data-wizard').then((m) => m.ImportDataWizard),
  { ssr: false }
);

const EXPENSE_CHART_COLORS = [
  '#CC0000',
  '#E60000',
  '#B30000',
  '#FF1A1A',
  '#990000',
  '#FF3333',
  '#800000',
  '#E62E2E',
];

export default function ExpensesPage() {
  const getCurrentMonthKey = () => {
    const d = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    });
    return formatter.format(d);
  };

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());

  const getExpensesUrl = (month: string) => `${getApiUrl()}/api/v1/reports/expenses-summary?month=${month}`;
  const cachedExp = typeof window !== 'undefined' ? getCachedData<MonthlyExpensesReportData>(getExpensesUrl(selectedMonth)) : null;

  const [data, setData] = useState<MonthlyExpensesReportData | null>(cachedExp ? cachedExp.data : null);
  const [loading, setLoading] = useState<boolean>(!cachedExp);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [viewingTransaction, setViewingTransaction] = useState<MonthlyExpenseTransaction | null>(null);

  // Active Expense Categories configuration modal state
  const [showCategoriesModal, setShowCategoriesModal] = useState<boolean>(false);
  const [availableCategories, setAvailableCategories] = useState<Array<{ name: string; isCustom: boolean; isConfigured: boolean; icon?: string; color?: string }>>([]);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [savingCategories, setSavingCategories] = useState<boolean>(false);
  const [loadingCategories, setLoadingCategories] = useState<boolean>(false);
  const [categorySearch, setCategorySearch] = useState<string>('');

  // Category Transactions Modal State (Task 2)
  const [modalCategory, setModalCategory] = useState<any | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [modalMonthTab, setModalMonthTab] = useState<'current' | 'previous'>('current');
  const [prevMonthTransactions, setPrevMonthTransactions] = useState<MonthlyExpenseTransaction[]>([]);
  const [loadingPrevMonthTx, setLoadingPrevMonthTx] = useState(false);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);
  const [showImportWizard, setShowImportWizard] = useState<boolean>(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingTxInitial, setEditingTxInitial] = useState<Partial<MonthlyExpenseTransaction> | null>(null);

  const refreshPrevMonthCategoryTxs = async () => {
    if (!modalCategory || !data?.previousMonthComparison?.previousMonth) return;
    setLoadingPrevMonthTx(true);
    try {
      const prevKey = data.previousMonthComparison.previousMonth;
      const res = await authFetch(
        `${getApiUrl()}/api/v1/transactions?category=${encodeURIComponent(modalCategory.category)}&month=${prevKey}&type=expense&limit=100`
      );
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setPrevMonthTransactions(json.data || []);
        }
      }
    } catch {
      // silent fallback
    } finally {
      setLoadingPrevMonthTx(false);
    }
  };

  const openCategoryModal = async (cat: any) => {
    setModalCategory(cat);
    setModalMonthTab('current');
    setIsCategoryModalOpen(true);

    if (data?.previousMonthComparison?.previousMonth) {
      setLoadingPrevMonthTx(true);
      try {
        const prevKey = data.previousMonthComparison.previousMonth;
        const res = await authFetch(
          `${getApiUrl()}/api/v1/transactions?category=${encodeURIComponent(cat.category)}&month=${prevKey}&type=expense&limit=100`
        );
        if (res.ok) {
          const json = await res.json();
          if (json.success) {
            setPrevMonthTransactions(json.data || []);
          }
        }
      } catch {
        // silent fallback
      } finally {
        setLoadingPrevMonthTx(false);
      }
    }
  };

  const handleDeleteTransactionFromModal = async (txId: string) => {
    if (!window.confirm('Are you sure you want to delete this expense transaction?')) return;
    setDeletingTxId(txId);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/transactions/${txId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast.success('Transaction deleted');
        if (modalMonthTab === 'previous') {
          setPrevMonthTransactions((prev) => prev.filter((t) => t.id !== txId && (t as any)._id !== txId));
        }
        await fetchExpensesReport(true);
      } else {
        const errJson = await res.json().catch(() => ({}));
        toast.error(errJson.error?.message || 'Failed to delete transaction');
      }
    } catch {
      toast.error('Network error deleting transaction');
    } finally {
      setDeletingTxId(null);
    }
  };

  // Month navigation helpers
  const handlePrevMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const prevY = prevDate.getFullYear();
    const prevM = String(prevDate.getMonth() + 1).padStart(2, '0');
    setSelectedMonth(`${prevY}-${prevM}`);
  };

  const handleNextMonth = () => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    const nextY = nextDate.getFullYear();
    const nextM = String(nextDate.getMonth() + 1).padStart(2, '0');
    setSelectedMonth(`${nextY}-${nextM}`);
  };

  const handleCurrentMonth = () => {
    setSelectedMonth(getCurrentMonthKey());
  };

  const fetchExpensesReport = async (forceNetwork = false) => {
    const currentUrl = getExpensesUrl(selectedMonth);
    const cached = getCachedData<MonthlyExpensesReportData>(currentUrl);
    if (!cached) {
      setLoading(true);
    } else {
      setData(cached.data);
    }

    try {
      const result = await cachedFetch<MonthlyExpensesReportData>(
        currentUrl,
        () => authFetch(currentUrl),
        {
          staleTime: 30000,
          cacheTime: 300000,
          topics: ['transactions', 'accounts', 'credit-cards', 'all'],
          force: forceNetwork,
        }
      );
      if (result) {
        setData(result);
      }
    } catch (err: any) {
      if (!cached) {
        toast.error(err.message || 'Error fetching expense report');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExpensesReport(false);
  }, [selectedMonth]);

  useDataSync(() => fetchExpensesReport(true), ['transactions', 'accounts', 'credit-cards', 'all']);

  // Filtered transactions if a category is selected
  const displayedTransactions = useMemo(() => {
    if (!data?.allTransactions) return [];
    if (!selectedCategory) return data.allTransactions;
    return data.allTransactions.filter((tx) => tx.category === selectedCategory);
  }, [data, selectedCategory]);

  // Only display categories with genuine positive spending (>= ₹1.00 in either current or previous month)
  // Sorted descending by current month amount, then previous month amount, then category name
  const displayedActualCategories = useMemo(() => {
    if (!data?.actualExpenseCategories) return [];
    return [...data.actualExpenseCategories]
      .filter(
        (c) =>
          (c.transactionCount > 0 && c.amount > 0) ||
          ((c.prevTransactionCount || 0) > 0 && (c.previousAmount || 0) > 0)
      )
      .sort((a, b) => {
        const curDiff = b.amount - a.amount;
        if (curDiff !== 0) return curDiff;
        const prevDiff = (b.previousAmount || 0) - (a.previousAmount || 0);
        if (prevDiff !== 0) return prevDiff;
        return a.category.localeCompare(b.category);
      });
  }, [data?.actualExpenseCategories]);

  // Open Active Expense Categories configuration modal
  const openCategoriesModal = async () => {
    setShowCategoriesModal(true);
    setLoadingCategories(true);
    setCategorySearch('');
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/reports/expense-categories`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setAvailableCategories(json.data.categories || []);
          setSelectedCategories(
            new Set((json.data.configuredCategories || []).map((c: string) => c.trim().toLowerCase()))
          );
        }
      }
    } catch {
      toast.error('Failed to load active expense categories');
    } finally {
      setLoadingCategories(false);
    }
  };

  const handleToggleCategory = (catName: string) => {
    const key = catName.trim().toLowerCase();
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleSaveCategories = async () => {
    setSavingCategories(true);
    try {
      const chosenNames = availableCategories
        .filter((c) => selectedCategories.has(c.name.trim().toLowerCase()))
        .map((c) => c.name);

      const res = await authFetch(`${getApiUrl()}/api/v1/reports/expense-categories`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categories: chosenNames }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success('Active expense categories updated');
        setShowCategoriesModal(false);
        await fetchExpensesReport(true);
      } else {
        toast.error(json.error?.message || 'Failed to update active categories');
      }
    } catch {
      toast.error('Network error saving active expense categories');
    } finally {
      setSavingCategories(false);
    }
  };

  const filteredModalCategories = useMemo(() => {
    if (!categorySearch.trim()) return availableCategories;
    const q = categorySearch.toLowerCase().trim();
    return availableCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [availableCategories, categorySearch]);

  return (
    <div className="space-y-6">
      {/* Page Header with Month Navigation */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <TrendingDown className="h-6 w-6 text-foreground" />
            Expenses Report
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Analyse spending breakdown, daily trends, and category distribution for {data?.monthLabel || selectedMonth}
          </p>
        </div>

        {/* Month Selector Controls */}
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <Button
            variant="outline"
            size="icon"
            onClick={handlePrevMonth}
            className="h-9 w-9"
            title="Previous month"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <MonthYearPicker
            value={selectedMonth}
            onChange={(m) => setSelectedMonth(m)}
            className="w-[150px]"
          />

          <Button
            variant="outline"
            size="icon"
            onClick={handleNextMonth}
            className="h-9 w-9"
            title="Next month"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>

          {selectedMonth !== getCurrentMonthKey() && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCurrentMonth}
              className="text-xs text-muted-foreground h-9"
            >
              Current Month
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={openCategoriesModal}
            className="h-9 gap-1.5 text-xs font-semibold border-rose-500/50 text-rose-600 dark:text-rose-400 hover:border-rose-500"
            title="Configure Active Expense Categories"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Active Categories</span>
            <span className="sm:hidden">Categories</span>
            {data?.configuredCategories && (
              <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px] border-rose-500/40 text-rose-600 dark:text-rose-400">
                {data.configuredCategories.length}
              </Badge>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowImportWizard(true)}
            className="h-9 gap-1.5 text-xs font-semibold"
            title="Import Expense Data from Excel or CSV"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Import Data</span>
            <span className="sm:hidden">Import</span>
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={() => fetchExpensesReport(true)}
            className="h-9 w-9"
            title="Refresh"
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* KPI Overview Cards (5 responsive cards: Total Expenses, Actual Expense, Expense Count, Top Category, Daily Average) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {/* Total Expenses */}
        <Card className="shadow-sm border-border bg-card min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Total Expenses
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-[#CC0000]/10 text-rose-600 dark:text-[#CC0000] flex items-center justify-center font-bold">
              ₹
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-8 w-32 mb-1" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground font-mono truncate">
                  {formatCurrency(data?.totalExpenses || 0)}
                </div>
                {Boolean(data?.linkedRefunds && data.linkedRefunds > 0) && (
                  <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                    <span>Gross: {formatCurrency(data?.grossExpenses || 0)}</span>
                    <span>•</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      Refunds: -{formatCurrency(data?.linkedRefunds || 0)}
                    </span>
                  </div>
                )}
                {data?.previousMonthComparison?.changePercentage !== null &&
                  data?.previousMonthComparison?.changePercentage !== undefined && (
                    <div className="flex items-center gap-1.5 text-xs">
                      {data.previousMonthComparison.changePercentage > 0 ? (
                        <span className="text-rose-600 dark:text-[#CC0000] font-medium flex items-center">
                          <TrendingUp className="h-3.5 w-3.5 mr-0.5 inline" />
                          +{data.previousMonthComparison.changePercentage}%
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-medium flex items-center">
                          <TrendingDown className="h-3.5 w-3.5 mr-0.5 inline" />
                          {data.previousMonthComparison.changePercentage}%
                        </span>
                      )}
                      <span className="text-muted-foreground text-[11px]">vs last month</span>
                    </div>
                  )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Actual Expense (Authoritative Active Expense Categories Total) */}
        <Card className="shadow-sm border-rose-500/40 bg-rose-500/[0.04] min-w-0 ring-1 ring-rose-500/20">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <div className="flex items-center gap-1.5">
              <CardTitle className="text-xs font-bold text-rose-600 dark:text-[#CC0000] uppercase tracking-wider">
                Actual Expense
              </CardTitle>
              <Badge variant="outline" className="text-[9px] px-1 py-0 border-rose-500/40 text-rose-600 dark:text-[#CC0000] font-semibold">
                Active
              </Badge>
            </div>
            <div className="h-8 w-8 rounded-lg border border-rose-500/40 text-rose-600 dark:text-[#CC0000] flex items-center justify-center font-bold">
              ₹
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-8 w-32 mb-1" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-black tracking-tight text-rose-600 dark:text-[#CC0000] font-mono truncate">
                  {formatCurrency(data?.totalActualExpense || 0)}
                </div>
                <div className="flex items-center justify-between text-[11px] pt-0.5">
                  <span className="text-muted-foreground truncate">
                    {data?.configuredCategories?.length || 0} active categories
                  </span>
                  <button
                    type="button"
                    onClick={openCategoriesModal}
                    className="text-rose-600 dark:text-rose-400 hover:underline font-semibold inline-flex items-center gap-0.5 shrink-0 ml-1"
                  >
                    Edit
                  </button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Transaction Count */}
        <Card className="shadow-sm border-border bg-card min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Expense Count
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-foreground/10 text-foreground flex items-center justify-center">
              <Receipt className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-8 w-20 mb-1" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
                  {data?.transactionCount || 0}
                </div>
                <p className="text-[11px] text-muted-foreground">Recorded this month</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Highest Expense Category */}
        <Card className="shadow-sm border-border bg-card min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Top Category
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-foreground/10 text-foreground flex items-center justify-center">
              <Layers className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-8 w-28 mb-1" />
            ) : (
              <div className="space-y-1">
                <div className="text-lg font-bold tracking-tight text-foreground truncate">
                  {data?.highestCategory ? data.highestCategory.name : '—'}
                </div>
                <p className="text-[11px] text-muted-foreground font-mono truncate">
                  {data?.highestCategory ? formatCurrency(data.highestCategory.amount) : 'No expenses recorded'}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Average Daily Spending */}
        <Card className="shadow-sm border-border bg-card min-w-0">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Daily Average
            </CardTitle>
            <div className="h-8 w-8 rounded-lg bg-foreground/10 text-foreground flex items-center justify-center">
              <Calendar className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-8 w-24 mb-1" />
            ) : (
              <div className="space-y-1">
                <div className="text-2xl font-bold tracking-tight text-foreground font-mono truncate">
                  {formatCurrency(data?.averageDailySpend || 0)}
                </div>
                <p className="text-[11px] text-muted-foreground">Across {data?.daysInMonth || 30} days</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dedicated Actual Expense Section */}
      <Card className="shadow-sm border-border bg-card min-w-0">
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                <Sliders className="h-4 w-4 text-rose-600 dark:text-[#CC0000]" />
                Actual Expense
              </CardTitle>
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-rose-500/40 text-rose-600 dark:text-[#CC0000] font-medium">
                {data?.monthLabel || selectedMonth}
              </Badge>
            </div>
            <CardDescription className="text-xs mt-0.5">
              Monthly spending across your active core expense categories
            </CardDescription>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Total Actual</span>
              <span className="font-mono text-lg font-bold text-rose-600 dark:text-[#CC0000]">
                {formatCurrency(data?.totalActualExpense || 0)}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={openCategoriesModal}
              className="text-xs h-8 gap-1.5 border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
            >
              <Sliders className="h-3 w-3" />
              Configure Categories
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((idx) => (
                <Skeleton key={idx} className="h-20 w-full rounded-lg" />
              ))}
            </div>
          ) : displayedActualCategories.length === 0 ? (
            <div className="p-8 text-center border border-dashed rounded-lg border-border/80 bg-muted/10">
              <div className="max-w-sm mx-auto space-y-2">
                <Sliders className="h-8 w-8 mx-auto text-muted-foreground/60" />
                <h4 className="text-sm font-semibold text-foreground">
                  {data?.configuredCategories && data.configuredCategories.length > 0
                    ? 'No Expenses in Active Categories'
                    : 'No Active Categories Configured'}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {data?.configuredCategories && data.configuredCategories.length > 0
                    ? `None of your ${data.configuredCategories.length} active configured categories have registered spending for ${data?.monthLabel || selectedMonth}.`
                    : 'Select your core active expense categories to track actual monthly living expenses separately from total cash outflows.'}
                </p>
                <Button
                  size="sm"
                  onClick={openCategoriesModal}
                  className="mt-2 text-xs bg-rose-600 hover:bg-rose-700 text-white font-medium"
                >
                  {data?.configuredCategories && data.configuredCategories.length > 0
                    ? 'Manage Active Categories'
                    : 'Select Active Categories'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
                {displayedActualCategories.map((cat, idx) => {
                  const catColor = cat.color || EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length];
                  return (
                    <div
                      key={cat.category}
                      onClick={() => openCategoryModal(cat)}
                      className="p-3.5 rounded-xl border border-border bg-card/60 hover:bg-muted/40 hover:border-primary/40 transition-all cursor-pointer flex flex-col justify-between gap-2.5 min-w-0 shadow-sm group"
                      title="Click to view category transactions"
                    >
                      {/* Category Header */}
                      <div className="flex items-center justify-between text-xs gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-background"
                            style={{ backgroundColor: catColor }}
                          />
                          <span className="font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                            {cat.category}
                          </span>
                        </div>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0 font-mono">
                          {cat.transactionCount} txn{cat.transactionCount !== 1 ? 's' : ''}
                        </Badge>
                      </div>

                      {/* Previous vs Current Month Row */}
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/40 text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground block truncate">
                            {data?.previousMonthComparison?.previousMonthLabel || 'Prev Month'}
                          </span>
                          <span className="font-mono text-xs font-semibold text-muted-foreground block mt-0.5">
                            {formatCurrency(cat.previousAmount || 0)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-muted-foreground block truncate">
                            {data?.monthLabel || 'Current Month'}
                          </span>
                          <span className={`font-mono text-sm font-bold block mt-0.5 ${cat.amount > 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {formatCurrency(cat.amount)}
                          </span>
                        </div>
                      </div>

                      {/* Comparison Difference & Indicator */}
                      <div className="flex items-center justify-between pt-1 border-t border-border/30 text-[11px]">
                        <span className="text-muted-foreground text-[10px]">Difference</span>
                        {cat.isNewSpending ? (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 font-medium border-purple-500/40 text-purple-400 bg-purple-500/10 flex items-center gap-1"
                          >
                            <Sparkles className="h-2.5 w-2.5" />
                            New Spending
                          </Badge>
                        ) : cat.trend === 'increase' ? (
                          <span className="font-mono font-semibold text-rose-500 flex items-center gap-1 text-[11px]">
                            <TrendingUp className="h-3 w-3" />
                            +{formatCurrency(cat.difference || 0)} {cat.percentageChange !== null ? `(+${cat.percentageChange}%)` : ''}
                          </span>
                        ) : cat.trend === 'decrease' ? (
                          <span className="font-mono font-semibold text-emerald-500 flex items-center gap-1 text-[11px]">
                            <TrendingDown className="h-3 w-3" />
                            -{formatCurrency(Math.abs(cat.difference || 0))} {cat.percentageChange !== null ? `(${cat.percentageChange}%)` : ''}
                          </span>
                        ) : (
                          <span className="font-mono text-muted-foreground flex items-center gap-1 text-[11px]">
                            <Minus className="h-3 w-3" />
                            ₹0.00 (0%)
                          </span>
                        )}
                      </div>

                      {/* Click hint footer */}
                      <div className="text-[10px] text-muted-foreground/60 flex items-center justify-between pt-0.5 border-t border-border/20">
                        <span>Click for transactions</span>
                        <ChevronRight className="h-3 w-3 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Total Actual Expense Summary Row */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-rose-500/[0.04] border border-rose-500/20 text-xs">
                <span className="text-muted-foreground font-medium">
                  Total for {displayedActualCategories.length} active {displayedActualCategories.length === 1 ? 'category' : 'categories'} with spending ({data?.monthLabel || selectedMonth})
                </span>
                <span className="font-mono font-bold text-sm text-rose-600 dark:text-[#CC0000]">
                  {formatCurrency(data?.totalActualExpense || 0)}
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Visual Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Spending Breakdown (Donut Chart) */}
        <Card className="shadow-sm border-border bg-card min-w-0 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-foreground">
              <PieChartIcon className="h-4 w-4 text-rose-600 dark:text-[#CC0000]" />
              Category Breakdown
            </CardTitle>
            <CardDescription className="text-xs">
              Spending distribution across categories for {data?.monthLabel}
            </CardDescription>
          </CardHeader>
          <CardContent className="min-w-0">
            {loading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : !data?.categoryBreakdown || data.categoryBreakdown.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-muted-foreground text-xs">
                <PieChartIcon className="h-8 w-8 mb-2 opacity-30 text-rose-500" />
                No expenses recorded for this month
              </div>
            ) : (
              <div className="h-[280px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.categoryBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={95}
                      paddingAngle={2}
                    >
                      {data.categoryBreakdown.map((_, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={EXPENSE_CHART_COLORS[index % EXPENSE_CHART_COLORS.length]}
                          stroke="hsl(var(--background))"
                          strokeWidth={2}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => [formatCurrency(val), 'Spent']}
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        borderColor: 'hsl(var(--border))',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: 'hsl(var(--card-foreground))',
                      }}
                      itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                      labelStyle={{ color: 'hsl(var(--card-foreground))' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Daily Spending Trend (Bar Chart) */}
        <Card className="shadow-sm border-border bg-card min-w-0 overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-foreground">
              <Calendar className="h-4 w-4 text-rose-600 dark:text-[#CC0000]" />
              Daily Spending Trend
            </CardTitle>
            <CardDescription className="text-xs">
              Day-by-day spending pattern throughout {data?.monthLabel}
            </CardDescription>
          </CardHeader>
          <CardContent className="min-w-0">
            {loading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : !data?.dailySpendingTrend || data.dailySpendingTrend.length === 0 ? (
              <div className="h-[280px] flex flex-col items-center justify-center text-muted-foreground text-xs">
                <Calendar className="h-8 w-8 mb-2 opacity-30 text-rose-500" />
                No daily spending data available
              </div>
            ) : (
              <div className="h-[280px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.dailySpendingTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.2} />
                    <XAxis
                      dataKey="day"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) => (v >= 1000 ? `₹${v / 1000}k` : `₹${v}`)}
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    />
                    <Tooltip
                      formatter={(val: number) => [formatCurrency(val), 'Spent']}
                      labelFormatter={(label) => `Day ${label}`}
                      contentStyle={{
                        backgroundColor: 'hsl(var(--card))',
                        borderColor: 'hsl(var(--border))',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: 'hsl(var(--card-foreground))',
                      }}
                      itemStyle={{ color: 'hsl(var(--card-foreground))' }}
                      labelStyle={{ color: 'hsl(var(--card-foreground))' }}
                    />
                    <Bar dataKey="amount" fill="#CC0000" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Advanced Expense Trend Analytics (after existing graphs) */}
      <FlowAnalyticsSection type="expense" defaultMonth={selectedMonth} />

      {/* Category Breakdown & Details */}
      <Card className="shadow-sm border-border bg-card min-w-0">
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold text-foreground">Category Details</CardTitle>
            <CardDescription className="text-xs">
              Click a category to filter the transaction list below
            </CardDescription>
          </div>
          {selectedCategory && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedCategory(null)}
              className="text-xs gap-1.5 h-8"
            >
              <X className="h-3.5 w-3.5" /> Clear Filter ({selectedCategory})
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : !data?.categoryBreakdown || data.categoryBreakdown.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              No categories recorded for this month
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              {data.categoryBreakdown.map((cat, idx) => {
                const isSelected = selectedCategory === cat.category;
                return (
                  <div
                    key={cat.category}
                    onClick={() =>
                      setSelectedCategory(isSelected ? null : cat.category)
                    }
                    className={`p-3 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2 min-w-0 ${isSelected
                      ? 'border-rose-500 bg-[#CC0000]/5 ring-1 ring-rose-500'
                      : 'border-border bg-muted/20 hover:bg-muted/40'
                      }`}
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{
                            backgroundColor: EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length],
                          }}
                        />
                        <span className="font-semibold text-foreground truncate">{cat.category}</span>
                        {cat.isConfigured && (
                          <Badge variant="outline" className="text-[9px] px-1 py-0 border-rose-500/40 text-rose-600 dark:text-[#CC0000] font-semibold shrink-0">
                            Active
                          </Badge>
                        )}
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 shrink-0">
                          {cat.transactionCount} txn{cat.transactionCount !== 1 ? 's' : ''}
                        </Badge>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono font-bold text-foreground block">
                          {formatCurrency(cat.amount)}
                        </span>
                        {Boolean(cat.refundAmount && cat.refundAmount > 0) && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block">
                            Gross: {formatCurrency(cat.grossAmount || (cat.amount + (cat.refundAmount || 0)))} • Ref: -{formatCurrency(cat.refundAmount || 0)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Progress Bar of Category Share (Red palette) */}
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-full bg-[#CC0000]/15 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-rose-600 dark:bg-[#CC0000] rounded-full transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(1, cat.percentage))}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-muted-foreground shrink-0 w-8 text-right">
                        {cat.percentage}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Expense Transactions List */}
      <Card className="shadow-sm border-border bg-card min-w-0">
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold text-foreground">
              {selectedCategory ? `${selectedCategory} Transactions` : 'All Expense Transactions'}
            </CardTitle>
            <CardDescription className="text-xs">
              Showing {displayedTransactions.length} transaction{displayedTransactions.length !== 1 ? 's' : ''} for {data?.monthLabel}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : displayedTransactions.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No expense transactions found for this period
            </div>
          ) : (
            <div className="space-y-2">
              {displayedTransactions.map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => setViewingTransaction(tx)}
                  className="flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:bg-muted/30 transition-colors cursor-pointer text-xs gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#CC0000]/10 text-rose-600 dark:text-[#CC0000] shrink-0">
                      <TrendingDown className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-foreground truncate">{tx.title}</span>
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-normal">
                          {tx.category}
                        </Badge>
                        {Boolean(tx.refundAmount && tx.refundAmount > 0) && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 font-normal"
                          >
                            ₹{(tx.refundAmount || 0).toLocaleString()} refunded
                          </Badge>
                        )}
                        {tx.isPastRecorded && (
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10 font-normal"
                          >
                            Past-Recorded
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                        <span>
                          {new Date(tx.date).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                        {tx.accountName && (
                          <span>• {tx.accountName}</span>
                        )}
                        {tx.merchantOrRecipient && (
                          <span className="truncate">• {tx.merchantOrRecipient}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="font-mono font-bold text-rose-600 dark:text-[#CC0000] block text-sm">
                        -{formatCurrency(tx.refundAmount && tx.refundAmount > 0 ? (tx.netAmount ?? (tx.amount - tx.refundAmount)) : tx.amount)}
                      </span>
                      {Boolean(tx.refundAmount && tx.refundAmount > 0) && (
                        <span className="text-[10px] text-muted-foreground line-through block">
                          Gross: {formatCurrency(tx.grossAmount || tx.amount)}
                        </span>
                      )}
                      <span className="text-[10px] text-muted-foreground uppercase">
                        {tx.paymentMethod?.replace('_', ' ')}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-purple-400"
                      title="Edit Transaction"
                      aria-label={`Edit ${tx.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingTxId(tx.id);
                        setEditingTxInitial(tx);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Transaction Detail Dialog */}
      <Dialog
        open={Boolean(viewingTransaction)}
        onOpenChange={(open) => !open && setViewingTransaction(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">Expense Transaction Detail</DialogTitle>
            <DialogDescription className="text-xs">
              Complete metadata for this expense entry
            </DialogDescription>
          </DialogHeader>

          {viewingTransaction && (
            <div className="space-y-3.5 py-2 text-xs">
              <div className="p-3 rounded-lg bg-muted/40 border border-border flex items-center justify-between">
                <div>
                  <span className="text-muted-foreground block text-[11px]">Amount</span>
                  <span className="font-mono text-xl font-bold text-rose-600 dark:text-[#CC0000]">
                    -{formatCurrency(viewingTransaction.amount)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="outline" className="text-xs">
                    {viewingTransaction.category}
                  </Badge>
                  {viewingTransaction.isPastRecorded && (
                    <Badge
                      variant="outline"
                      className="text-[10px] py-0 px-1.5 border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10 font-normal"
                    >
                      Past-Recorded
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Title</span>
                  <span className="font-medium text-foreground">{viewingTransaction.title}</span>
                </div>
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Date</span>
                  <span className="font-medium text-foreground">
                    {new Date(viewingTransaction.date).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Account / Source</span>
                  <span className="font-medium text-foreground">
                    {viewingTransaction.accountName || viewingTransaction.paymentMethod || '—'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Payment Method</span>
                  <span className="font-medium text-foreground capitalize">
                    {viewingTransaction.paymentMethod?.replace('_', ' ') || '—'}
                  </span>
                </div>
              </div>

              {viewingTransaction.merchantOrRecipient && (
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Merchant / Recipient</span>
                  <span className="font-medium text-foreground">{viewingTransaction.merchantOrRecipient}</span>
                </div>
              )}

              {viewingTransaction.notes && (
                <div className="p-2.5 rounded-lg border border-border bg-card">
                  <span className="text-[11px] text-muted-foreground block">Notes</span>
                  <span className="font-medium text-foreground">{viewingTransaction.notes}</span>
                </div>
              )}

              {Boolean(viewingTransaction.refunds && viewingTransaction.refunds.length > 0) && (
                <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <RotateCcw className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Linked Offsets / Refunds / Split Close ({viewingTransaction.refunds?.length || 0})</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 py-1 border-y border-border/50 text-[11px] text-center">
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Gross</span>
                      <span className="font-mono font-bold text-foreground">
                        {formatCurrency(viewingTransaction.grossAmount || viewingTransaction.amount)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Refunded</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        -{formatCurrency(viewingTransaction.refundAmount || 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-[10px]">Net</span>
                      <span className="font-mono font-bold text-[#CC0000]">
                        {formatCurrency(viewingTransaction.netAmount || 0)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    {viewingTransaction.refunds?.map((r, i) => (
                      <div
                        key={r.id || i}
                        className="flex items-center justify-between p-2 rounded bg-background border border-border text-[11px]"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-medium text-foreground">{r.title || 'Offset'}</p>
                            {r.refundClassification === 'gpay_split_close' && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 border-purple-500/40 text-purple-400 bg-purple-500/10">
                                GPay Split Close
                              </Badge>
                            )}
                            {r.refundClassification === 'purchase_cashback' && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 border-amber-500/40 text-amber-400 bg-amber-500/10">
                                Cashback
                              </Badge>
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            {new Date(r.date).toLocaleDateString('en-IN')} • {r.paymentMethod?.replace('_', ' ')}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          +₹{r.amount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DialogFooter className="pt-3 border-t border-border/60 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingTransaction(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    const tx = viewingTransaction;
                    setViewingTransaction(null);
                    setEditingTxId(tx.id);
                    setEditingTxInitial(tx);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Transaction
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Active Expense Categories Configuration Modal */}
      <Dialog open={showCategoriesModal} onOpenChange={setShowCategoriesModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
              <Sliders className="h-4 w-4 text-rose-600 dark:text-[#CC0000]" />
              Configure Active Expense Categories
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select which expense categories to include in your monthly Actual Expense calculation.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {/* Search Box */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search categories..."
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
                className="pl-8 h-8 text-xs"
              />
            </div>

            {loadingCategories ? (
              <div className="space-y-2 py-4">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : filteredModalCategories.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">
                No expense categories found.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {filteredModalCategories.map((cat) => {
                  const isChecked = selectedCategories.has(cat.name.trim().toLowerCase());
                  return (
                    <div
                      key={cat.name}
                      onClick={() => handleToggleCategory(cat.name)}
                      className={`flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${isChecked
                        ? 'border-rose-500/50 bg-rose-500/[0.04] text-foreground font-medium ring-1 ring-rose-500/20'
                        : 'border-border bg-card hover:bg-muted/30 text-muted-foreground'
                        }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${isChecked
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'border-muted-foreground/40 bg-background'
                            }`}
                        >
                          {isChecked && <Check className="h-3 w-3" />}
                        </div>
                        <span className="truncate">{cat.name}</span>
                        {cat.isCustom && (
                          <Badge variant="outline" className="text-[9px] py-0 px-1 shrink-0">
                            Custom
                          </Badge>
                        )}
                      </div>
                      {isChecked && (
                        <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                          Active
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="p-3 rounded-lg bg-muted/40 border border-border text-[11px] text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground">Rule Definition:</p>
              <p>
                <strong>Actual Expense</strong> sums net spending from the selected active categories for the selected month.
                <br />
                <strong>Exclusions:</strong> Credit card debt repayments, transfers, and pass-through money are automatically excluded.
                <br />
                <strong>Refunds:</strong> Linked refunds are deducted from the respective category and total.
                <br />
                <strong>₹0 Display:</strong> Active categories with ₹0 spend in the selected month remain visible.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCategoriesModal(false)}
                disabled={savingCategories}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleSaveCategories}
                disabled={savingCategories || loadingCategories}
                className="text-xs bg-rose-600 hover:bg-rose-700 text-white font-semibold gap-1.5"
              >
                {savingCategories ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Saving...
                  </>
                ) : (
                  'Save Configuration'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Category Transactions Comparison Modal (Task 2) */}
      <Dialog open={isCategoryModalOpen} onOpenChange={setIsCategoryModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="p-4 sm:p-5 border-b border-border/80 shrink-0">
            <div className="flex items-center gap-3">
              <div
                className="w-4 h-4 rounded-full shrink-0"
                style={{ backgroundColor: modalCategory?.color || '#f97316' }}
              />
              <div>
                <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2 text-foreground">
                  {modalCategory?.category} Expenses
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Monthly breakdown & transactions for {modalCategory?.category}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Monthly Comparison KPI Banner */}
          <div className="p-4 sm:p-5 bg-muted/20 border-b border-border/60 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded-lg border border-border/60 bg-card">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block truncate">
                  {data?.previousMonthComparison?.previousMonthLabel || 'Prev Month'}
                </span>
                <span className="font-mono text-sm sm:text-base font-bold text-muted-foreground block mt-0.5">
                  {formatCurrency(modalCategory?.previousAmount || 0)}
                </span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  {modalCategory?.prevTransactionCount || 0} txn{modalCategory?.prevTransactionCount !== 1 ? 's' : ''}
                </span>
              </div>

              <div className="p-2.5 rounded-lg border border-border/60 bg-card">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block truncate">
                  {data?.monthLabel || 'Current Month'}
                </span>
                <span className="font-mono text-sm sm:text-base font-bold text-foreground block mt-0.5">
                  {formatCurrency(modalCategory?.amount || 0)}
                </span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  {modalCategory?.transactionCount || 0} txn{modalCategory?.transactionCount !== 1 ? 's' : ''}
                </span>
              </div>

              <div className="p-2.5 rounded-lg border border-border/60 bg-card">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Difference</span>
                <span
                  className={`font-mono text-sm sm:text-base font-bold block mt-0.5 ${(modalCategory?.difference || 0) > 0
                    ? 'text-rose-500'
                    : (modalCategory?.difference || 0) < 0
                      ? 'text-emerald-500'
                      : 'text-muted-foreground'
                    }`}
                >
                  {(modalCategory?.difference || 0) >= 0 ? '+' : ''}
                  {formatCurrency(modalCategory?.difference || 0)}
                </span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  vs previous month
                </span>
              </div>

              <div className="p-2.5 rounded-lg border border-border/60 bg-card">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">Change</span>
                <div className="mt-1">
                  {modalCategory?.isNewSpending ? (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-purple-500/40 text-purple-400 bg-purple-500/10 font-medium">
                      New Spending
                    </Badge>
                  ) : modalCategory?.percentageChange !== null && modalCategory?.percentageChange !== undefined ? (
                    <span
                      className={`font-mono text-sm sm:text-base font-bold flex items-center gap-1 ${modalCategory.trend === 'increase'
                        ? 'text-rose-500'
                        : modalCategory.trend === 'decrease'
                          ? 'text-emerald-500'
                          : 'text-muted-foreground'
                        }`}
                    >
                      {modalCategory.trend === 'increase' ? (
                        <TrendingUp className="h-3.5 w-3.5" />
                      ) : modalCategory.trend === 'decrease' ? (
                        <TrendingDown className="h-3.5 w-3.5" />
                      ) : (
                        <Minus className="h-3.5 w-3.5" />
                      )}
                      {modalCategory.percentageChange >= 0 ? `+${modalCategory.percentageChange}%` : `${modalCategory.percentageChange}%`}
                    </span>
                  ) : (
                    <span className="font-mono text-sm text-muted-foreground">0%</span>
                  )}
                </div>
              </div>
            </div>

            {/* Month Switcher Tabs inside Modal */}
            <div className="flex flex-col xsm:flex-row items-start xsm:items-center gap-2 mt-4 pt-3 border-t border-border/50">
              <span className="text-xs text-muted-foreground font-medium shrink-0">View Transactions:</span>
              <div className="flex flex-wrap items-center p-0.5 rounded-lg bg-muted border border-border text-xs w-full xsm:w-auto">
                <button
                  type="button"
                  onClick={() => setModalMonthTab('current')}
                  className={`flex-1 xsm:flex-none px-3 py-1.5 rounded-md font-semibold transition-all text-center ${modalMonthTab === 'current'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {data?.monthLabel || 'Current Month'} ({modalCategory?.transactionCount || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setModalMonthTab('previous')}
                  className={`flex-1 xsm:flex-none px-3 py-1.5 rounded-md font-semibold transition-all text-center ${modalMonthTab === 'previous'
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                    }`}
                >
                  {data?.previousMonthComparison?.previousMonthLabel || 'Previous Month'} ({modalCategory?.prevTransactionCount || 0})
                </button>
              </div>
            </div>
          </div>

          {/* Modal Transaction List (scrollable) */}
          <div className="p-4 sm:p-5 flex-1 overflow-y-auto space-y-2.5 min-h-[160px] max-h-[400px]">
            {modalMonthTab === 'previous' && loadingPrevMonthTx ? (
              <div className="space-y-2">
                <Skeleton className="h-14 w-full rounded-lg" />
                <Skeleton className="h-14 w-full rounded-lg" />
              </div>
            ) : (
              (() => {
                const list =
                  modalMonthTab === 'current'
                    ? data?.allTransactions?.filter((tx) => tx.category === modalCategory?.category) || []
                    : prevMonthTransactions;

                if (list.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-muted-foreground">
                      No expense transactions recorded for {modalCategory?.category} in{' '}
                      {modalMonthTab === 'current'
                        ? data?.monthLabel || 'this month'
                        : data?.previousMonthComparison?.previousMonthLabel || 'previous month'}
                      .
                    </div>
                  );
                }

                return list.map((tx: any) => {
                  const txId = tx.id || tx._id;
                  return (
                    <div
                      key={txId}
                      className="flex items-center justify-between p-3 rounded-lg border border-border bg-card/60 hover:bg-muted/40 transition-colors text-xs gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-foreground truncate">{tx.title}</span>
                          {tx.isPastRecorded && (
                            <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-amber-500/40 text-amber-500 bg-amber-500/10">
                              Past-Recorded
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                          <span>
                            {new Date(tx.date).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                          {tx.accountName && <span>• {tx.accountName}</span>}
                          {tx.paymentMethod && <span className="uppercase">• {tx.paymentMethod.replace('_', ' ')}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <span className="font-mono font-bold text-rose-600 dark:text-[#CC0000] text-sm block">
                            -{formatCurrency(tx.amount)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={() => setViewingTransaction(tx)}
                            title="View Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-purple-400"
                            onClick={() => {
                              setEditingTxId(txId);
                              setEditingTxInitial(tx);
                            }}
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDeleteTransactionFromModal(txId)}
                            disabled={deletingTxId === txId}
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()
            )}
          </div>
        </DialogContent>
      </Dialog>

      <EditTransactionDialog
        open={Boolean(editingTxId)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTxId(null);
            setEditingTxInitial(null);
          }
        }}
        transactionId={editingTxId}
        initialTransaction={editingTxInitial as any}
        onSuccess={async () => {
          await fetchExpensesReport(true);
          if (isCategoryModalOpen && modalMonthTab === 'previous') {
            await refreshPrevMonthCategoryTxs();
          }
        }}
      />

      <ImportDataWizard
        open={showImportWizard}
        onOpenChange={setShowImportWizard}
        defaultType="expense"
        onImportSuccess={() => fetchExpensesReport(true)}
      />
    </div>
  );
}
