'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { CategoryIcon } from '@/components/ui/category-icon';
import { MonthYearPicker } from '@/components/ui/month-year-picker';
import {
  ArrowLeft,
  RotateCcw,
  Calendar,
  CreditCard,
  Building2,
  Tag,
  Clock,
  Sparkles,
  Layers,
  HelpCircle,
  TrendingDown,
  TrendingUp,
  Receipt,
  Minus,
  Pencil,
} from 'lucide-react';
import { formatCurrency, formatDateToInput, CategoryMonthlyComparison } from '@finora/shared';
import { useDataSync } from '@/lib/data-sync';
import { EditTransactionDialog } from '@/components/transactions/edit-transaction-modal';

function formatDate(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

interface CategoryDetailsStats {
  totalAmount: number;
  grossAmount?: number;
  refundAmount?: number;
  transactionCount: number;
}

interface CategoryDetailsCategory {
  id: string;
  name: string;
  type: 'expense' | 'income' | 'investment';
  icon?: string;
  color?: string;
  isCustom?: boolean;
  isEnabled?: boolean;
  isProtected?: boolean;
}

interface CategoryTransactionItem {
  id: string;
  title: string;
  amount: number;
  currency: string;
  date: string;
  category: string;
  paymentMethod: string;
  paymentChannel: string;
  accountId?: { accountName?: string; bankName?: string } | string;
  creditCardId?: { cardName?: string; bankName?: string; last4Digits?: string } | string;
  merchantOrRecipient?: string;
  notes?: string;
  status: string;
  isPastRecorded?: boolean;
  hasLinkedRefund?: boolean;
  refundAmount?: number;
  netExpense?: number;
}

export default function CategoryDetailsPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();

  const categoryId = params.id as string;
  const tabParam = searchParams.get('tab') || 'expenses';
  const initialMonth = searchParams.get('month') || '';

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [statsMonthLabel, setStatsMonthLabel] = useState<string>('');
  const [category, setCategory] = useState<CategoryDetailsCategory | null>(null);
  const [stats, setStats] = useState<CategoryDetailsStats | null>(null);
  const [monthlyComparison, setMonthlyComparison] = useState<CategoryMonthlyComparison | null>(null);
  const [loadingHeader, setLoadingHeader] = useState(true);

  const [transactions, setTransactions] = useState<CategoryTransactionItem[]>([]);
  const [loadingTxs, setLoadingTxs] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingTxInitial, setEditingTxInitial] = useState<Partial<CategoryTransactionItem> | null>(null);

  // Sync state if URL query params change
  useEffect(() => {
    const m = searchParams.get('month') || '';
    if (m !== selectedMonth) {
      setSelectedMonth(m);
    }
  }, [searchParams]);

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  // 1. Fetch category metadata & summary stats (optionally filtered by month)
  const fetchCategoryDetails = useCallback(async (month: string) => {
    setLoadingHeader(true);
    try {
      const typeQuery = tabParam === 'income' ? 'income' : 'expense';
      const monthQuery = month ? `&month=${month}` : '';
      const res = await fetch(
        `${getApiUrl()}/api/v1/categories/${categoryId}/details?type=${typeQuery}${monthQuery}`,
        { credentials: 'include' }
      );
      const json = await res.json();
      if (res.ok && json.success) {
        setCategory(json.data.category);
        setStats(json.data.stats);
        setStatsMonthLabel(json.data.monthLabel || '');
        setMonthlyComparison(json.data.monthlyComparison || null);
      } else {
        setCategory(null);
        setStats(null);
        setStatsMonthLabel('');
        setMonthlyComparison(null);
      }
    } catch {
      setCategory(null);
      setStats(null);
      setStatsMonthLabel('');
      setMonthlyComparison(null);
    } finally {
      setLoadingHeader(false);
    }
  }, [categoryId, tabParam]);

  // 2. Fetch transactions for this category (paginated: 20 per batch, filtered by month)
  const fetchTransactions = useCallback(
    async (targetPage: number, month: string, append = false) => {
      if (append) setLoadingMore(true);
      else setLoadingTxs(true);

      try {
        const typeQuery = tabParam === 'income' ? 'income' : 'expense';
        const monthQuery = month ? `&month=${month}` : '';
        const res = await fetch(
          `${getApiUrl()}/api/v1/categories/${categoryId}/transactions?page=${targetPage}&limit=20&type=${typeQuery}${monthQuery}`,
          { credentials: 'include' }
        );
        const json = await res.json();
        if (res.ok && json.success) {
          const newTxs: CategoryTransactionItem[] = json.data.transactions || [];
          setTransactions((prev) => (append ? [...prev, ...newTxs] : newTxs));
          setHasMore(Boolean(json.data.pagination?.hasMore));
          setTotalCount(json.data.pagination?.total || 0);
          setPage(targetPage);
        }
      } catch {
        // Ignored
      } finally {
        setLoadingTxs(false);
        setLoadingMore(false);
      }
    },
    [categoryId, tabParam]
  );

  useEffect(() => {
    fetchCategoryDetails(selectedMonth);
    fetchTransactions(1, selectedMonth, false);
  }, [fetchCategoryDetails, fetchTransactions, selectedMonth]);

  // Synchronize with URL search params when month filter changes
  const handleMonthChange = (monthVal: string) => {
    setSelectedMonth(monthVal);
    const p = new URLSearchParams(window.location.search);
    if (monthVal) {
      p.set('month', monthVal);
    } else {
      p.delete('month');
    }
    router.replace(`/category-wise/${categoryId}?${p.toString()}`);
  };

  // Listen for real-time transaction updates
  useDataSync(() => {
    fetchCategoryDetails(selectedMonth);
    fetchTransactions(1, selectedMonth, false);
  }, ['transactions', 'all']);

  const isIncome = category?.type === 'income' || tabParam === 'income';

  return (
    <div className="space-y-6 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Back button */}
      <div>
        <Link
          href={`/category-wise?tab=${tabParam}${selectedMonth ? `&month=${selectedMonth}` : ''}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors group mb-2"
        >
          <ArrowLeft className="h-3.5 w-3.5 group-hover:-translate-x-0.5 transition-transform" />
          Back to Category Wise
        </Link>
      </div>

      {/* Category Header Card */}
      {loadingHeader ? (
        <Card className="p-6 bg-card border-border">
          <div className="flex items-center gap-4">
            <Skeleton className="h-14 w-14 rounded-2xl" />
            <div className="space-y-2 flex-1">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-32" />
            </div>
            <Skeleton className="h-10 w-32" />
          </div>
        </Card>
      ) : category ? (
        <Card className="bg-card border-border/80 p-6 rounded-2xl shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            {/* Category Identity */}
            <div className="flex items-center gap-4">
              <div
                className="h-14 w-14 rounded-2xl flex items-center justify-center shrink-0 shadow-inner"
                style={{
                  backgroundColor: `${category.color || '#10b981'}25`,
                  color: category.color || '#10b981',
                }}
              >
                <CategoryIcon name={category.icon} className="h-7 w-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-foreground tracking-tight">
                    {category.name}
                  </h1>
                  <Badge
                    variant="outline"
                    className="capitalize text-xs font-medium border-border"
                  >
                    {category.type} Category
                  </Badge>
                  {category.isEnabled === false && (
                    <Badge variant="secondary" className="text-[10px] py-0">
                      Disabled
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {selectedMonth ? (statsMonthLabel || selectedMonth) : 'All-time'} activity • {stats?.transactionCount || totalCount}{' '}
                  {(stats?.transactionCount || totalCount) === 1 ? 'transaction' : 'transactions'}{' '}
                  recorded
                </p>
              </div>
            </div>

            {/* Total Spending / Income Pill */}
            <div className="flex flex-col sm:items-end justify-center bg-muted/30 border border-border/60 rounded-xl p-4">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {selectedMonth ? (statsMonthLabel || selectedMonth) : 'All-Time'} {isIncome ? 'Total Received' : 'Total Net Spent'}
              </span>
              <span
                className={`text-2xl font-bold tracking-tight ${
                  isIncome ? 'text-[#05A100]' : 'text-rose-500'
                }`}
              >
                {isIncome ? '+ ' : '- '}
                {formatCurrency(stats?.totalAmount || 0)}
              </span>

              {!isIncome && stats?.refundAmount && stats.refundAmount > 0 ? (
                <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-1">
                  <span>Gross: {formatCurrency(stats.grossAmount || 0)}</span>
                  <span className="text-emerald-500 font-medium">
                    ({formatCurrency(stats.refundAmount)} refunded)
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      {/* Monthly Comparison (Calendar Current Month vs Previous Month - Independent of Filter) */}
      {monthlyComparison && (
        <Card className="bg-card border-border/80 p-4 sm:p-5 rounded-2xl shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-4 border-b border-border/50">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-400" />
              <h3 className="text-sm font-semibold text-foreground">
                Monthly {isIncome ? 'Income' : 'Spending'} Comparison
              </h3>
              <Badge variant="outline" className="text-[10px] py-0 border-purple-500/30 text-purple-400">
                Independent of filters
              </Badge>
            </div>
            <span className="text-[11px] text-muted-foreground">
              {monthlyComparison.previousMonthLabel} vs {monthlyComparison.currentMonthLabel}
            </span>
          </div>

          <div className="grid grid-cols-1 xsm:grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
            {/* Previous Month */}
            <div className="p-3 rounded-xl bg-muted/40 border border-border/50 space-y-1">
              <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1.5">
                <Calendar className="h-3 w-3" />
                {monthlyComparison.previousMonthLabel}
              </span>
              <div className="font-mono text-base font-bold text-foreground">
                {formatCurrency(monthlyComparison.previousMonthAmount)}
              </div>
            </div>

            {/* Current Month */}
            <div className="p-3 rounded-xl bg-purple-500/[0.04] border border-purple-500/20 space-y-1">
              <span className="text-[11px] text-purple-400 font-medium flex items-center gap-1.5">
                <Calendar className="h-3 w-3" />
                {monthlyComparison.currentMonthLabel}
              </span>
              <div className="font-mono text-base font-bold text-purple-300">
                {formatCurrency(monthlyComparison.currentMonthAmount)}
              </div>
            </div>

            {/* Difference */}
            <div className="p-3 rounded-xl bg-muted/40 border border-border/50 space-y-1">
              <span className="text-[11px] text-muted-foreground font-medium">Difference</span>
              <div
                className={`font-mono text-base font-bold ${
                  monthlyComparison.difference > 0
                    ? isIncome
                      ? 'text-emerald-500'
                      : 'text-rose-500'
                    : monthlyComparison.difference < 0
                    ? isIncome
                      ? 'text-rose-500'
                      : 'text-emerald-500'
                    : 'text-muted-foreground'
                }`}
              >
                {monthlyComparison.difference > 0 ? '+' : ''}
                {formatCurrency(monthlyComparison.difference)}
              </div>
            </div>

            {/* Change / Trend */}
            <div className="p-3 rounded-xl bg-muted/40 border border-border/50 space-y-1">
              <span className="text-[11px] text-muted-foreground font-medium">Monthly Trend</span>
              <div className="flex items-center gap-1.5">
                {monthlyComparison.isNew ? (
                  <Badge className="bg-purple-600/20 text-purple-400 border border-purple-500/30 text-xs px-2 py-0.5">
                    {isIncome ? 'New Income' : 'New Spending'}
                  </Badge>
                ) : monthlyComparison.trend === 'increase' ? (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                      isIncome
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                    }`}
                  >
                    <TrendingUp className="h-3 w-3" />
                    +{monthlyComparison.percentageChange}%
                  </span>
                ) : monthlyComparison.trend === 'decrease' ? (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md ${
                      isIncome
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                    }`}
                  >
                    <TrendingDown className="h-3 w-3" />
                    {monthlyComparison.percentageChange}%
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border">
                    <Minus className="h-3 w-3" />
                    0.0%
                  </span>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Transactions List Section with Month/Year Filter */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-foreground">
              {selectedMonth ? `${statsMonthLabel || selectedMonth} Transactions` : 'All-Time Transactions'}
            </h2>
            <Badge variant="secondary" className="text-[11px] font-mono">
              {totalCount} {totalCount === 1 ? 'entry' : 'entries'}
            </Badge>
          </div>

          {/* Month/Year Filter Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Quick All-Time / Current Month Pills */}
            <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border/60">
              <Button
                type="button"
                variant={!selectedMonth ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => handleMonthChange('')}
                className={`h-7 px-2.5 text-xs font-medium rounded-md ${
                  !selectedMonth ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                All Time
              </Button>
              <Button
                type="button"
                variant={selectedMonth === formatDateToInput(new Date()).slice(0, 7) ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => handleMonthChange(formatDateToInput(new Date()).slice(0, 7))}
                className={`h-7 px-2.5 text-xs font-medium rounded-md ${
                  selectedMonth === formatDateToInput(new Date()).slice(0, 7)
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                This Month
              </Button>
            </div>

            {/* MonthYearPicker */}
            <div className="w-[150px]">
              <MonthYearPicker
                value={selectedMonth}
                onChange={handleMonthChange}
                placeholder="All Time"
                className="h-8 text-xs font-medium"
              />
            </div>

            {/* Reset Button */}
            {selectedMonth && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleMonthChange('')}
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                title="Reset to All-Time"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </Button>
            )}
          </div>
        </div>

        {loadingTxs ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <Card key={i} className="p-4 bg-card border-border flex items-center justify-between">
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-5 w-24" />
              </Card>
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <Card className="p-12 text-center border-dashed border-border bg-card/40">
            <Receipt className="h-10 w-10 text-muted-foreground mx-auto mb-2 opacity-50" />
            <h4 className="text-sm font-semibold text-foreground">
              {selectedMonth
                ? `No Transactions in ${statsMonthLabel || selectedMonth}`
                : 'No Transactions Found'}
            </h4>
            <p className="text-xs text-muted-foreground mt-0.5">
              {selectedMonth
                ? `No transactions recorded under this category for ${statsMonthLabel || selectedMonth}.`
                : 'No transactions have been recorded under this category yet.'}
            </p>
            {selectedMonth && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleMonthChange('')}
                className="mt-3 text-xs gap-1.5"
              >
                <RotateCcw className="h-3 w-3" />
                View All-Time
              </Button>
            )}
          </Card>
        ) : (
          <div className="space-y-2">
            {transactions.map((tx) => {
              const accountLabel =
                typeof tx.accountId === 'object' && tx.accountId
                  ? `${tx.accountId.accountName || tx.accountId.bankName || 'Bank Account'}`
                  : typeof tx.creditCardId === 'object' && tx.creditCardId
                  ? `${tx.creditCardId.cardName || 'Credit Card'}${
                      tx.creditCardId.last4Digits ? ` •••• ${tx.creditCardId.last4Digits}` : ''
                    }`
                  : tx.paymentMethod.replace('_', ' ').toUpperCase();

              return (
                <Card
                  key={tx.id}
                  className="bg-card/70 hover:bg-card border-border/80 transition-all p-3.5 sm:p-4 rounded-xl flex items-center justify-between gap-4"
                >
                  {/* Left: Indicator, Title, Date & Badges */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isIncome ? 'bg-emerald-500/10 text-[#05A100]' : 'bg-rose-500/10 text-rose-500'
                      }`}
                    >
                      {isIncome ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {tx.title}
                        </span>

                        {tx.isPastRecorded && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] py-0 px-1.5 font-normal bg-amber-500/10 text-amber-500 border border-amber-500/20"
                          >
                            Past-Recorded
                          </Badge>
                        )}

                        {tx.hasLinkedRefund && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] py-0 px-1.5 font-normal bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                          >
                            Refund Adjusted
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5 flex-wrap">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {formatDate(tx.date)}
                        </span>
                        <span>•</span>
                        <span>{accountLabel}</span>
                        {tx.merchantOrRecipient && (
                          <>
                            <span>•</span>
                            <span className="truncate">{tx.merchantOrRecipient}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Amounts & Edit Action */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p
                        className={`text-sm sm:text-base font-bold ${
                          isIncome ? 'text-[#05A100]' : 'text-rose-500'
                        }`}
                      >
                        {isIncome ? '+ ' : '- '}
                        {formatCurrency(tx.netExpense !== undefined ? tx.netExpense : tx.amount)}
                      </p>

                      {tx.hasLinkedRefund && tx.refundAmount && (
                        <p className="text-[11px] text-muted-foreground">
                          Orig: {formatCurrency(tx.amount)} (-{formatCurrency(tx.refundAmount)})
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-purple-400"
                      title="Edit Transaction"
                      aria-label={`Edit ${tx.title}`}
                      onClick={() => {
                        setEditingTxId(tx.id);
                        setEditingTxInitial(tx);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}

            {/* Load More Button */}
            {hasMore && (
              <div className="pt-4 text-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchTransactions(page + 1, selectedMonth, true)}
                  disabled={loadingMore}
                  className="rounded-xl px-6 text-xs font-medium"
                >
                  {loadingMore ? 'Loading more...' : 'Load More Transactions'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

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
        onSuccess={() => {
          fetchCategoryDetails(selectedMonth);
          fetchTransactions(1, selectedMonth, false);
        }}
      />
    </div>
  );
}
