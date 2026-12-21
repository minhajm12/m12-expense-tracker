'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { CategoryIcon } from '@/components/ui/category-icon';
import { MonthYearPicker } from '@/components/ui/month-year-picker';
import { CategoryWiseTrendChart } from '@/components/analytics/category-wise-trend-chart';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import {
  TrendingDown,
  TrendingUp,
  ArrowUpDown,
  RotateCcw,
  HelpCircle,
  ChevronRight,
  Layers,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';
import { formatCurrency, formatDateToInput } from '@finora/shared';
import { useDataSync } from '@/lib/data-sync';

interface CategoryCardItem {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  type: 'expense' | 'income';
  isEnabled: boolean;
  isProtected?: boolean;
  totalAmount: number;
  grossAmount?: number;
  refundAmount?: number;
  transactionCount: number;
  percentage: number;
}

interface CategoryWiseAnalyticsResponse {
  type: 'expense' | 'income';
  month?: string;
  monthLabel?: string;
  categories: CategoryCardItem[];
  uncategorized: CategoryCardItem | null;
  totalAmount: number;
  totalGrossAmount?: number;
  totalRefundAmount?: number;
  totalTransactions: number;
}

type SortOption = 'highest_amount' | 'lowest_amount' | 'most_transactions' | 'alphabetical';

export default function CategoryWisePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'income' ? 'income' : 'expense';
  const initialMonth = searchParams.get('month') || '';

  const [activeTab, setActiveTab] = useState<'expense' | 'income'>(initialTab);
  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [sortBy, setSortBy] = useState<SortOption>('highest_amount');
  const [data, setData] = useState<CategoryWiseAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Synchronize state when URL query params change externally
  useEffect(() => {
    const m = searchParams.get('month') || '';
    if (m !== selectedMonth) {
      setSelectedMonth(m);
    }
    const t = searchParams.get('tab') === 'income' ? 'income' : 'expense';
    if (t !== activeTab) {
      setActiveTab(t);
    }
  }, [searchParams]);

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  const fetchAnalytics = useCallback(async (type: 'expense' | 'income', month: string, forceNetwork = false) => {
    const monthQuery = month ? `&month=${month}` : '';
    const url = `${getApiUrl()}/api/v1/categories/analytics?type=${type}${monthQuery}`;
    const cached = getCachedData<CategoryWiseAnalyticsResponse>(url);
    if (!cached) {
      setLoading(true);
    } else {
      setData(cached.data);
    }

    try {
      const result = await cachedFetch<CategoryWiseAnalyticsResponse>(url, undefined, {
        staleTime: 30000,
        cacheTime: 300000,
        topics: ['categories', 'transactions', 'all'],
        force: forceNetwork,
      });
      if (result) {
        setData(result);
      }
    } catch {
      if (!cached) {
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics(activeTab, selectedMonth, false);
  }, [activeTab, selectedMonth, fetchAnalytics]);

  // Synchronize with URL search params when tab changes
  const handleTabChange = (val: string) => {
    const newTab = val === 'income' ? 'income' : 'expense';
    setActiveTab(newTab);
    const params = new URLSearchParams(window.location.search);
    params.set('tab', newTab);
    if (selectedMonth) {
      params.set('month', selectedMonth);
    }
    router.replace(`/category-wise?${params.toString()}`);
  };

  // Synchronize with URL search params when month filter changes
  const handleMonthChange = (monthVal: string) => {
    setSelectedMonth(monthVal);
    const params = new URLSearchParams(window.location.search);
    if (monthVal) {
      params.set('month', monthVal);
    } else {
      params.delete('month');
    }
    router.replace(`/category-wise?${params.toString()}`);
  };

  // Real-time synchronization on transactions or categories changes
  useDataSync(() => {
    fetchAnalytics(activeTab, selectedMonth, true);
  }, ['transactions', 'categories', 'all']);

  // Sort categories based on selected sort option
  const sortedCategories = useMemo(() => {
    if (!data?.categories) return [];
    const list = [...data.categories];

    switch (sortBy) {
      case 'highest_amount':
        return list.sort((a, b) => b.totalAmount - a.totalAmount);
      case 'lowest_amount':
        return list.sort((a, b) => a.totalAmount - b.totalAmount);
      case 'most_transactions':
        return list.sort((a, b) => b.transactionCount - a.transactionCount);
      case 'alphabetical':
        return list.sort((a, b) => a.name.localeCompare(b.name));
      default:
        return list;
    }
  }, [data?.categories, sortBy]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Layers className="h-7 w-7 text-primary" />
            Category Wise
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Explore your {selectedMonth ? (data?.monthLabel || selectedMonth) : 'all-time'} income and expenses by category.
          </p>
        </div>

        {/* Global Overview Pill */}
        {data && (
          <div className="flex items-center gap-3 bg-card border border-border/70 rounded-xl px-4 py-2.5 shadow-xs">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                {selectedMonth ? (data.monthLabel || selectedMonth) : 'All-Time'} {activeTab === 'expense' ? 'Net Spending' : 'Total Income'}
              </p>
              <p
                className={`text-lg sm:text-xl font-bold ${
                  activeTab === 'expense' ? 'text-rose-500' : 'text-[#05A100]'
                }`}
              >
                {formatCurrency(data.totalAmount)}
              </p>
            </div>
            <div className="h-8 w-px bg-border/70 mx-1" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                Transactions
              </p>
              <p className="text-lg sm:text-xl font-bold text-foreground">
                {data.totalTransactions}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Prominent Full-Width Category Wise Trend Line Chart */}
      <CategoryWiseTrendChart
        activeType={activeTab}
        onTypeChange={handleTabChange}
        initialMonth={selectedMonth || undefined}
      />

      {/* Tabs and Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: Type Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className="w-full sm:w-auto"
        >
          <TabsList className="grid w-full sm:w-auto grid-cols-2 bg-muted/70 p-1 rounded-xl">
            <TabsTrigger
              value="expense"
              className="flex items-center gap-2 text-xs sm:text-sm font-medium py-1.5 px-4 rounded-lg data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs"
            >
              <TrendingDown className="h-4 w-4 text-rose-500" />
              Expenses
            </TabsTrigger>
            <TabsTrigger
              value="income"
              className="flex items-center gap-2 text-xs sm:text-sm font-medium py-1.5 px-4 rounded-lg data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs"
            >
              <TrendingUp className="h-4 w-4 text-[#05A100]" />
              Income
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Right: Month/Year Filter + Sort Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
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

          {/* Month & Year Picker Dropdown */}
          <div className="w-[155px]">
            <MonthYearPicker
              value={selectedMonth}
              onChange={handleMonthChange}
              placeholder="All Time"
              className="h-8 text-xs font-medium"
            />
          </div>

          {/* Reset button if month filter is active */}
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

          {/* Divider */}
          <div className="h-5 w-px bg-border hidden sm:block mx-0.5" />

          {/* Sorting Dropdown */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground font-medium hidden sm:inline">Sort:</span>
            <Select value={sortBy} onValueChange={(val) => setSortBy(val as SortOption)}>
              <SelectTrigger className="w-[160px] h-8 text-xs font-medium">
                <SelectValue placeholder="Sort categories" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="highest_amount">Highest Amount</SelectItem>
                <SelectItem value="lowest_amount">Lowest Amount</SelectItem>
                <SelectItem value="most_transactions">Most Transactions</SelectItem>
                <SelectItem value="alphabetical">Alphabetical (A-Z)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Card key={i} className="p-5 space-y-3 bg-card border-border">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
              <Skeleton className="h-8 w-full mt-4" />
            </Card>
          ))}
        </div>
      ) : sortedCategories.length === 0 && !data?.uncategorized ? (
        <Card className="p-12 text-center border-dashed border-border bg-card/50">
          <Layers className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-50" />
          <h3 className="text-base font-semibold text-foreground">
            {selectedMonth
              ? `No Recorded Categories in ${data?.monthLabel || selectedMonth}`
              : 'No Recorded Categories'}
          </h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
            {selectedMonth
              ? `There are no recorded ${activeTab} transactions for ${data?.monthLabel || selectedMonth}. Try selecting another month or reset to All-Time.`
              : `There are currently no recorded ${activeTab} transactions. Once transactions are logged, their category summaries will appear here automatically.`}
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
        <div className="space-y-6">
          {/* Category Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
            {sortedCategories.map((cat) => {
              const hasRefunds = Boolean(cat.refundAmount && cat.refundAmount > 0);

              return (
                <Link
                  key={cat.id}
                  href={`/category-wise/${cat.id}?tab=${activeTab}${selectedMonth ? `&month=${selectedMonth}` : ''}`}
                  className="group block"
                >
                  <Card className="h-full bg-card/70 hover:bg-card border-border/80 hover:border-foreground/30 transition-all duration-200 shadow-xs hover:shadow-md cursor-pointer flex flex-col justify-between p-5 rounded-2xl relative overflow-hidden">
                    {/* Top Row: Icon, Name & Status */}
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0 shadow-inner"
                            style={{
                              backgroundColor: `${cat.color || '#10b981'}20`,
                              color: cat.color || '#10b981',
                            }}
                          >
                            <CategoryIcon name={cat.icon} className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                              {cat.name}
                              {!cat.isEnabled && (
                                <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-normal text-muted-foreground border-border">
                                  Disabled
                                </Badge>
                              )}
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              {cat.transactionCount} {cat.transactionCount === 1 ? 'transaction' : 'transactions'}
                            </p>
                          </div>
                        </div>

                        <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all mt-1" />
                      </div>

                      {/* Amounts Display */}
                      <div className="mt-4">
                        <div className="flex items-baseline justify-between">
                          <span className="text-xs font-medium text-muted-foreground">
                            {activeTab === 'expense' ? 'Net Spent' : 'Total Received'}
                          </span>
                          <span
                            className={`text-xl font-bold tracking-tight ${
                              activeTab === 'expense' ? 'text-rose-500' : 'text-[#05A100]'
                            }`}
                          >
                            {activeTab === 'expense' ? `- ` : `+ `}
                            {formatCurrency(cat.totalAmount)}
                          </span>
                        </div>

                        {/* Gross & Refund adjustment breakdown for expenses */}
                        {activeTab === 'expense' && hasRefunds && (
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground/90 mt-1 pt-1 border-t border-border/50">
                            <span>Gross: {formatCurrency(cat.grossAmount || 0)}</span>
                            <span className="text-emerald-500 font-medium">
                              - {formatCurrency(cat.refundAmount || 0)} refunded
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom: Percentage Progress Bar */}
                    <div className="mt-4 pt-3 border-t border-border/60">
                      <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
                        <span className="font-medium text-[11px] uppercase tracking-wider">
                          Share of {activeTab === 'expense' ? 'Expenses' : 'Income'}
                        </span>
                        <span className="font-semibold text-foreground text-xs">
                          {cat.percentage}%
                        </span>
                      </div>
                      <div className="w-full bg-muted/80 rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, Math.max(3, cat.percentage))}%`,
                            backgroundColor: cat.color || (activeTab === 'expense' ? '#f43f5e' : '#10b981'),
                          }}
                        />
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>

          {/* Uncategorized Transactions Section if any exist */}
          {data?.uncategorized && (
            <div className="mt-8 pt-6 border-t border-border">
              <div className="mb-3">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <HelpCircle className="h-4 w-4" />
                  Unassigned Transactions
                </h3>
                <p className="text-xs text-muted-foreground">
                  Transactions without an active category assignment. Click to inspect or reassign them.
                </p>
              </div>

              <Link
                href={`/category-wise/uncategorized?tab=${activeTab}${selectedMonth ? `&month=${selectedMonth}` : ''}`}
                className="group block max-w-md"
              >
                <Card className="bg-muted/40 hover:bg-muted/70 border-border hover:border-foreground/30 transition-all p-4 rounded-xl cursor-pointer flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-muted-foreground/10 text-muted-foreground flex items-center justify-center">
                      <HelpCircle className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                        Uncategorized {activeTab === 'expense' ? 'Expenses' : 'Income'}
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        {data.uncategorized.transactionCount}{' '}
                        {data.uncategorized.transactionCount === 1 ? 'transaction' : 'transactions'} •{' '}
                        {data.uncategorized.percentage}% of total
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`text-base font-bold ${
                        activeTab === 'expense' ? 'text-rose-500' : 'text-[#05A100]'
                      }`}
                    >
                      {activeTab === 'expense' ? `- ` : `+ `}
                      {formatCurrency(data.uncategorized.totalAmount)}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </Card>
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
