'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  GitCompare,
  Layers,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import {
  TrendAnalyticsResponse,
  formatCurrency,
  formatDateToInput,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { useDataSync } from '@/lib/data-sync';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  CategoryMultiSelect,
  CategoryMultiSelectOption,
} from '@/components/ui/category-multi-select';
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { AnalyticsFilterBar, AnalyticsFilterState } from './analytics-filter-bar';
import {
  M12_CATEGORY_SERIES_COLORS,
  M12_EXPENSE_COLORS,
  M12_INCOME_COLORS,
  formatIndianAxisTick,
  formatRupeesWhole,
  toSeriesToken,
} from './analytics-utils';

interface FlowAnalyticsSectionProps {
  type: 'income' | 'expense';
  defaultMonth?: string;
}

export function FlowAnalyticsSection({ type, defaultMonth }: FlowAnalyticsSectionProps) {
  const isIncome = type === 'income';
  const todayStr = formatDateToInput(new Date());
  const currentYear = parseInt(todayStr.slice(0, 4), 10);
  const currentMonth = defaultMonth || todayStr.slice(0, 7);

  const [filter, setFilter] = useState<AnalyticsFilterState>({
    mode: 'year',
    year: currentYear,
    month: currentMonth,
    startDate: `${currentYear}-01-01`,
    endDate: todayStr,
  });

  const [comparePrevYear, setComparePrevYear] = useState<boolean>(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [knownOptions, setKnownOptions] = useState<CategoryMultiSelectOption[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([currentYear, currentYear - 1]);
  const [showOverlaySeries, setShowOverlaySeries] = useState<boolean>(false);
  const [hiddenTotalKeys, setHiddenTotalKeys] = useState<Set<string>>(new Set());
  const [hiddenCategoryKeys, setHiddenCategoryKeys] = useState<Set<string>>(new Set());

  const [data, setData] = useState<TrendAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const endpoint = isIncome ? '/api/v1/reports/income-trends' : '/api/v1/reports/expense-trends';

  const sortedCategoryIds = useMemo(
    () => [...selectedCategoryIds].sort(),
    [selectedCategoryIds]
  );
  const categoryParam = sortedCategoryIds.join(',');

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('mode', filter.mode);
    if (filter.mode === 'year') {
      params.set('year', String(filter.year));
      if (comparePrevYear) {
        params.set('compareYear', String(filter.year - 1));
      }
    } else if (filter.mode === 'month') {
      params.set('month', filter.month);
    } else if (filter.mode === 'custom') {
      params.set('startDate', filter.startDate);
      params.set('endDate', filter.endDate);
    }
    if (categoryParam) {
      params.set('categories', categoryParam);
    }
    params.set('limit', '6');
    return `${getApiUrl()}${endpoint}?${params.toString()}`;
  }, [endpoint, filter, comparePrevYear, categoryParam]);

  const fetchTrends = useCallback(
    async (forceNetwork = false) => {
      const requestId = ++requestIdRef.current;
      const cached = getCachedData<TrendAnalyticsResponse>(queryUrl);
      if (cached) {
        setData(cached.data);
        if (cached.data.allCategoryOptions) setKnownOptions(cached.data.allCategoryOptions);
        if (cached.data.availableYears?.length) setAvailableYears(cached.data.availableYears);
        setError(null);
        if (!forceNetwork && !cached.isStale) {
          setLoading(false);
          return;
        }
      } else {
        // Clear previous response immediately so stale totals/titles never appear under a new selection
        setData(null);
        setLoading(true);
        setError(null);
      }

      try {
        const result = await cachedFetch<TrendAnalyticsResponse>(
          queryUrl,
          () => authFetch(queryUrl),
          {
            staleTime: 30000,
            cacheTime: 300000,
            topics: ['transactions', 'categories', 'all'],
            force: forceNetwork,
          }
        );
        if (requestId !== requestIdRef.current) return;
        if (result) {
          setData(result);
          if (result.allCategoryOptions) setKnownOptions(result.allCategoryOptions);
          if (result.availableYears?.length) setAvailableYears(result.availableYears);
          setError(null);
        }
      } catch (err: any) {
        if (requestId !== requestIdRef.current) return;
        if (!cached) {
          setError(err?.message || `Failed to load ${type} trend analytics`);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [queryUrl, type]
  );

  useEffect(() => {
    fetchTrends(false);
  }, [fetchTrends]);

  useDataSync(
    () => fetchTrends(true),
    ['transactions', 'categories', 'accounts', 'credit-cards', 'all']
  );

  const toggleSeriesKey = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    key: string
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Build ChartConfig & flattened data for Total Trend Line Chart
  const totalChartConfig = useMemo<ChartConfig>(() => {
    const config: ChartConfig = isIncome
      ? {
          total: { label: 'Total Income (Excl. Refunds)', color: M12_INCOME_COLORS.total },
          activeTotal: { label: 'Active Categories Income', color: M12_INCOME_COLORS.active },
          allIncoming: { label: 'All Inflows (Incl. Refunds)', color: M12_INCOME_COLORS.allIncoming },
          comparisonTotal: {
            label: `${filter.year - 1} Income`,
            color: M12_INCOME_COLORS.comparison,
          },
        }
      : {
          total: { label: 'Net Expense', color: M12_EXPENSE_COLORS.net },
          gross: { label: 'Gross Expense', color: M12_EXPENSE_COLORS.gross },
          refunds: { label: 'Refunds', color: M12_EXPENSE_COLORS.refunds },
          comparisonTotal: {
            label: `${filter.year - 1} Net Expense`,
            color: M12_EXPENSE_COLORS.comparison,
          },
        };
    return config;
  }, [isIncome, filter.year]);

  const totalChartData = useMemo(() => {
    if (!data?.series) return [];
    return data.series.map((pt) => ({
      label: pt.label,
      key: pt.key,
      total: pt.total,
      gross: pt.gross ?? 0,
      refunds: pt.refunds ?? 0,
      activeTotal: pt.activeTotal ?? 0,
      allIncoming: pt.allIncoming ?? 0,
      comparisonTotal: pt.comparisonTotal ?? 0,
    }));
  }, [data?.series]);

  // Build ChartConfig & flattened data for Category Trend Line Chart
  const { categoryChartConfig, categorySeriesMeta, categoryChartData } = useMemo(() => {
    const cats = data?.categories || [];
    const config: ChartConfig = {};
    const meta = cats.map((cat, idx) => {
      const token = toSeriesToken('cat', idx);
      const color = cat.color || M12_CATEGORY_SERIES_COLORS[idx % M12_CATEGORY_SERIES_COLORS.length];
      config[token] = {
        label: cat.isEnabled ? cat.name : `${cat.name} (Disabled)`,
        color,
      };
      return { ...cat, token, color };
    });

    const rows = (data?.series || []).map((pt) => {
      const row: Record<string, string | number> = { label: pt.label, key: pt.key };
      for (const m of meta) {
        row[m.token] = pt.categories[m.id] ?? 0;
      }
      return row;
    });

    return { categoryChartConfig: config, categorySeriesMeta: meta, categoryChartData: rows };
  }, [data?.categories, data?.series]);

  const categoryOptions = useMemo<CategoryMultiSelectOption[]>(() => {
    const base = data?.allCategoryOptions?.length ? data.allCategoryOptions : knownOptions;
    const selectedSet = new Set(selectedCategoryIds);
    return base.filter((opt) => opt.isEnabled || opt.hasData || selectedSet.has(opt.id));
  }, [data?.allCategoryOptions, knownOptions, selectedCategoryIds]);

  const selectedNames = useMemo(() => {
    const optMap = new Map(categoryOptions.map((o) => [o.id, o.name]));
    return selectedCategoryIds.map((id) => optMap.get(id)).filter((n): n is string => Boolean(n));
  }, [categoryOptions, selectedCategoryIds]);

  const isFiltered = selectedCategoryIds.length > 0;
  const isSingleSelected = selectedCategoryIds.length === 1;
  const isMultiSelected = selectedCategoryIds.length > 1;
  const selectedLabel =
    selectedCategoryIds.length === 0
      ? 'All Categories'
      : selectedCategoryIds.length === 1
      ? data?.selectedCategory?.name || selectedNames[0] || '1 Category'
      : `${selectedCategoryIds.length} Categories Selected`;
  const selectedTooltip = selectedNames.length > 0 ? selectedNames.join(', ') : selectedLabel;

  const hasTotalData = useMemo(() => {
    if (!totalChartData.length) return false;
    return totalChartData.some((d) => d.total > 0 || d.gross > 0 || d.refunds > 0 || d.comparisonTotal > 0);
  }, [totalChartData]);

  const hasCategoryData = useMemo(() => {
    return categorySeriesMeta.length > 0 && categorySeriesMeta.some((c) => c.total > 0 || c.transactionCount > 0);
  }, [categorySeriesMeta]);

  const xAxisInterval = totalChartData.length > 20 ? Math.ceil(totalChartData.length / 10) - 1 : 0;

  return (
    <section className="space-y-4 pt-2">
      {/* Section Header + Controls */}
      <Card className="border-border bg-card shadow-sm">
        <CardHeader className="pb-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Activity className="h-5 w-5 text-[#8B5CF6]" />
                <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  {isIncome ? 'Income Trend Analytics' : 'Expense Trend Analytics'}
                </CardTitle>
                {data?.rangeLabel && (
                  <Badge
                    variant="outline"
                    className="text-[11px] font-mono border-[#8B5CF6]/40 text-[#8B5CF6] bg-[#8B5CF6]/10"
                  >
                    {data.rangeLabel}
                  </Badge>
                )}
              </div>
              <CardDescription className="text-xs mt-1">
                {isIncome
                  ? 'Server-aggregated time-series trends excluding refund offsets (reconciled with Main Reports & Category Wise).'
                  : 'Server-aggregated net spending trends preserving linked refunds and excluding credit card repayments & transfers.'}
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {filter.mode === 'year' && (
                <Button
                  type="button"
                  size="sm"
                  variant={comparePrevYear ? 'default' : 'outline'}
                  onClick={() => setComparePrevYear((p) => !p)}
                  className={
                    comparePrevYear
                      ? 'h-8 text-xs gap-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white'
                      : 'h-8 text-xs gap-1.5'
                  }
                >
                  <GitCompare className="h-3.5 w-3.5" />
                  Compare {filter.year - 1}
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchTrends(true)}
                disabled={loading}
                className="h-8 text-xs gap-1.5"
                title="Refresh trend analytics"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-border/60">
            <AnalyticsFilterBar
              value={filter}
              availableYears={availableYears}
              onChange={(next) => {
                setFilter(next);
                if (next.mode !== 'year') setComparePrevYear(false);
              }}
            />

            {/* Reusable Multi-Category filter */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Category:
              </span>
              <CategoryMultiSelect
                options={categoryOptions}
                selectedIds={selectedCategoryIds}
                onChange={(nextIds) => {
                  setSelectedCategoryIds(nextIds);
                  setHiddenCategoryKeys(new Set());
                }}
                allLabel="All Categories"
                align="end"
                className="w-full xsm:w-[205px]"
              />
              {isFiltered && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedCategoryIds([]);
                    setHiddenCategoryKeys(new Set());
                  }}
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Filter
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        {/* Dynamic Period Summary Strip */}
        <CardContent className="pt-0 space-y-4">
          {loading && !data ? (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}
            </div>
          ) : data?.summary ? (
            <div
              className={`grid grid-cols-2 xsm:grid-cols-2 sm:grid-cols-3 ${
                isIncome ? 'xl:grid-cols-5' : 'xl:grid-cols-6'
              } gap-2.5`}
            >
              {isIncome ? (
                <>
                  <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/[0.05] p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Total Income
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {formatRupeesWhole(data.summary.total)}
                    </span>
                    {data.summary.activeTotal !== undefined && (
                      <span className="text-[10px] text-emerald-500 block truncate">
                        Active: {formatRupeesWhole(data.summary.activeTotal)}
                      </span>
                    )}
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      {data.mode === 'month' ? 'Daily Average' : 'Avg Monthly'}
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {formatRupeesWhole(
                        data.mode === 'month'
                          ? data.summary.averagePerBucket
                          : data.summary.averagePerMonth ?? data.summary.averagePerBucket
                      )}
                    </span>
                    <span className="text-[10px] text-muted-foreground block">
                      {data.mode === 'month'
                        ? `Across ${data.series.length} days`
                        : `${data.summary.monthCount} month${data.summary.monthCount === 1 ? '' : 's'}`}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      {data.mode === 'month' ? 'Highest Day' : 'Highest Month'}
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {data.summary.highestBucket
                        ? formatRupeesWhole(data.summary.highestBucket.amount)
                        : '—'}
                    </span>
                    <span className="text-[10px] text-muted-foreground block truncate">
                      {data.summary.highestBucket?.label || 'No income'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Top Category
                    </span>
                    <span className="text-sm font-bold text-foreground block truncate mt-0.5">
                      {data.summary.highestCategory?.name || '—'}
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground block truncate">
                      {data.summary.highestCategory
                        ? formatRupeesWhole(data.summary.highestCategory.amount)
                        : '—'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Transactions
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block mt-0.5">
                      {data.summary.transactionCount}
                    </span>
                    {data.summary.refunds > 0 ? (
                      <span className="text-[10px] text-muted-foreground block truncate">
                        Excl. {formatRupeesWhole(data.summary.refunds)} refunds
                      </span>
                    ) : (
                      <span className="text-[10px] text-muted-foreground block">Completed entries</span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Gross Expense
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {formatRupeesWhole(data.summary.gross)}
                    </span>
                    <span className="text-[10px] text-muted-foreground block">Before refunds</span>
                  </div>

                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-emerald-500 block">
                      Refunds
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-emerald-500 block truncate mt-0.5">
                      -{formatRupeesWhole(data.summary.refunds)}
                    </span>
                    <span className="text-[10px] text-muted-foreground block truncate">
                      {data.summary.unlinkedRefunds > 0
                        ? `Unlinked: ${formatRupeesWhole(data.summary.unlinkedRefunds)}`
                        : 'Linked & card refunds'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/[0.05] p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-[#8B5CF6] block">
                      Net Expense
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {formatRupeesWhole(data.summary.total)}
                    </span>
                    <span className="text-[10px] text-muted-foreground block">Authoritative spend</span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      {data.mode === 'month' ? 'Daily Average' : 'Avg Monthly'}
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {formatRupeesWhole(
                        data.mode === 'month'
                          ? data.summary.averagePerBucket
                          : data.summary.averagePerMonth ?? data.summary.averagePerBucket
                      )}
                    </span>
                    <span className="text-[10px] text-muted-foreground block">
                      {data.mode === 'month'
                        ? `Across ${data.series.length} days`
                        : `${data.summary.monthCount} month${data.summary.monthCount === 1 ? '' : 's'}`}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      {data.mode === 'month' ? 'Highest Day' : 'Highest Month'}
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                      {data.summary.highestBucket
                        ? formatRupeesWhole(data.summary.highestBucket.amount)
                        : '—'}
                    </span>
                    <span className="text-[10px] text-muted-foreground block truncate">
                      {data.summary.highestBucket?.label || 'No spend'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Top Category / Count
                    </span>
                    <span className="text-sm font-bold text-foreground block truncate mt-0.5">
                      {data.summary.highestCategory?.name || '—'}
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground block truncate">
                      {data.summary.transactionCount} txns
                    </span>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {/* Error State */}
          {error && (
            <div className="p-6 rounded-xl border border-rose-500/30 bg-rose-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Unable to load trend analytics</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{error}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchTrends(true)}
                className="text-xs gap-1.5 shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </Button>
            </div>
          )}

          {/* Side-by-Side Primary Line Charts */}
          {!error && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
              {/* Chart 1: Total Trend */}
              <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 sm:p-4 min-w-0 overflow-hidden space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      {isIncome ? (
                        <TrendingUp className="h-4 w-4 text-[#8B5CF6] shrink-0" />
                      ) : (
                        <TrendingDown className="h-4 w-4 text-[#8B5CF6] shrink-0" />
                      )}
                      <span className="truncate" title={selectedTooltip}>
                        {isIncome ? 'Total Income Trend' : 'Total Expense Trend'}
                        {isFiltered ? ` — ${selectedLabel}` : ''}
                      </span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {data?.granularity === 'day'
                        ? 'Daily totals'
                        : data?.granularity === 'week'
                        ? 'Weekly totals'
                        : data?.granularity === 'year'
                        ? 'Yearly totals'
                        : 'Monthly totals'}{' '}
                      for {data?.rangeLabel || filter.year}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant={showOverlaySeries ? 'secondary' : 'outline'}
                    onClick={() => setShowOverlaySeries((v) => !v)}
                    className="h-7 text-[11px] px-2.5 shrink-0"
                  >
                    {isIncome
                      ? showOverlaySeries
                        ? 'Hide Active/All'
                        : 'Show Active/All'
                      : showOverlaySeries
                      ? 'Hide Gross/Refunds'
                      : 'Show Gross/Refunds'}
                  </Button>
                </div>

                {loading && !data ? (
                  <Skeleton className="h-[260px] w-full rounded-lg" />
                ) : !hasTotalData ? (
                  <div className="h-[260px] flex flex-col items-center justify-center text-muted-foreground text-xs border border-dashed border-border/70 rounded-lg gap-2 px-4 text-center">
                    <Activity className="h-7 w-7 opacity-30 text-[#8B5CF6]" />
                    <span>
                      No {type} data recorded for {isFiltered ? selectedLabel : 'this filter'}
                    </span>
                    {isFiltered && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedCategoryIds([]);
                          setHiddenCategoryKeys(new Set());
                        }}
                        className="h-7 text-xs gap-1"
                      >
                        <X className="h-3 w-3" />
                        Clear Filter
                      </Button>
                    )}
                  </div>
                ) : (
                  <ChartContainer config={totalChartConfig} className="h-[260px] sm:h-[280px] w-full aspect-auto">
                    <LineChart
                      data={totalChartData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        interval={xAxisInterval}
                        tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tickFormatter={formatIndianAxisTick}
                        tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            valueFormatter={(val) => formatRupeesWhole(val)}
                          />
                        }
                      />
                      <ChartLegend
                        content={
                          <ChartLegendContent
                            hiddenKeys={hiddenTotalKeys}
                            onToggleKey={(k) => toggleSeriesKey(setHiddenTotalKeys, k)}
                          />
                        }
                      />
                      <Line
                        type="monotone"
                        dataKey="total"
                        stroke="var(--color-total)"
                        strokeWidth={2.5}
                        dot={{ r: totalChartData.length <= 15 ? 3 : 0, fill: 'var(--color-total)' }}
                        activeDot={{ r: 5 }}
                        hide={hiddenTotalKeys.has('total')}
                      />
                      {isIncome && showOverlaySeries && (
                        <>
                          <Line
                            type="monotone"
                            dataKey="activeTotal"
                            stroke="var(--color-activeTotal)"
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4 }}
                            hide={hiddenTotalKeys.has('activeTotal')}
                          />
                          <Line
                            type="monotone"
                            dataKey="allIncoming"
                            stroke="var(--color-allIncoming)"
                            strokeWidth={1.75}
                            strokeDasharray="4 4"
                            dot={false}
                            hide={hiddenTotalKeys.has('allIncoming')}
                          />
                        </>
                      )}
                      {!isIncome && showOverlaySeries && (
                        <>
                          <Line
                            type="monotone"
                            dataKey="gross"
                            stroke="var(--color-gross)"
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4 }}
                            hide={hiddenTotalKeys.has('gross')}
                          />
                          <Line
                            type="monotone"
                            dataKey="refunds"
                            stroke="var(--color-refunds)"
                            strokeWidth={1.75}
                            dot={false}
                            activeDot={{ r: 4 }}
                            hide={hiddenTotalKeys.has('refunds')}
                          />
                        </>
                      )}
                      {comparePrevYear && filter.mode === 'year' && (
                        <Line
                          type="monotone"
                          dataKey="comparisonTotal"
                          stroke="var(--color-comparisonTotal)"
                          strokeWidth={1.75}
                          strokeDasharray="5 5"
                          dot={false}
                          hide={hiddenTotalKeys.has('comparisonTotal')}
                        />
                      )}
                    </LineChart>
                  </ChartContainer>
                )}
              </div>

              {/* Chart 2: Category Trend */}
              <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 sm:p-4 min-w-0 overflow-hidden space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <Layers className="h-4 w-4 text-[#8B5CF6] shrink-0" />
                      <span className="truncate">
                        {isIncome ? 'Income Category Trend' : 'Expense Category Trend'}
                      </span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate" title={selectedTooltip}>
                      {isSingleSelected
                        ? `Isolated trend for ${selectedLabel}`
                        : isMultiSelected
                        ? `Showing selected categories: ${selectedTooltip}`
                        : data && data.totalCategoriesWithData > data.shownCategoriesCount
                        ? `Showing top ${data.shownCategoriesCount} of ${data.totalCategoriesWithData} active categories`
                        : 'Click legend items to show/hide categories'}
                    </p>
                  </div>
                  {isFiltered && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedCategoryIds([]);
                        setHiddenCategoryKeys(new Set());
                      }}
                      className="h-7 text-[11px] px-2 text-muted-foreground hover:text-foreground shrink-0 gap-1"
                    >
                      <X className="h-3 w-3" />
                      Clear Filter
                    </Button>
                  )}
                </div>

                {loading && !data ? (
                  <Skeleton className="h-[260px] w-full rounded-lg" />
                ) : !hasCategoryData ? (
                  <div className="h-[260px] flex flex-col items-center justify-center text-muted-foreground text-xs border border-dashed border-border/70 rounded-lg">
                    <Layers className="h-7 w-7 mb-2 opacity-30 text-[#8B5CF6]" />
                    No category {type} activity for this filter
                  </div>
                ) : (
                  <ChartContainer
                    config={categoryChartConfig}
                    className="h-[260px] sm:h-[280px] w-full aspect-auto"
                  >
                    <LineChart
                      data={categoryChartData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        interval={xAxisInterval}
                        tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={54}
                        tickFormatter={formatIndianAxisTick}
                        tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                      />
                      <ChartTooltip
                        content={
                          <ChartTooltipContent
                            valueFormatter={(val) => formatRupeesWhole(val)}
                          />
                        }
                      />
                      <ChartLegend
                        content={
                          <ChartLegendContent
                            hiddenKeys={hiddenCategoryKeys}
                            onToggleKey={(k) => toggleSeriesKey(setHiddenCategoryKeys, k)}
                          />
                        }
                      />
                      {categorySeriesMeta.map((cat) => (
                        <Line
                          key={cat.token}
                          type="monotone"
                          dataKey={cat.token}
                          name={cat.token}
                          stroke={`var(--color-${cat.token})`}
                          strokeWidth={isSingleSelected ? 2.5 : 2}
                          dot={{ r: totalChartData.length <= 15 && isSingleSelected ? 3 : 0 }}
                          activeDot={{ r: 4 }}
                          hide={hiddenCategoryKeys.has(cat.token)}
                        />
                      ))}
                    </LineChart>
                  </ChartContainer>
                )}
              </div>
            </div>
          )}

          {/* Optional Year-over-Year Monthly Comparison Bar Chart */}
          {!error && comparePrevYear && filter.mode === 'year' && hasTotalData && (
            <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 sm:p-4 min-w-0 overflow-hidden space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <BarChart3 className="h-4 w-4 text-[#8B5CF6]" />
                    Monthly {isIncome ? 'Income' : 'Expense'} Comparison ({filter.year - 1} vs {filter.year})
                  </h3>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {isFiltered
                      ? `Calendar month-by-month comparison for ${selectedTooltip}`
                      : 'Calendar month-by-month comparison across selected years'}
                  </p>
                </div>
                {data?.summary.comparisonTotal !== undefined && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground font-mono">
                      {filter.year - 1}: {formatCurrency(data.summary.comparisonTotal)}
                    </span>
                    <span className="text-muted-foreground">→</span>
                    <span className="text-foreground font-bold font-mono">
                      {filter.year}: {formatCurrency(data.summary.total)}
                    </span>
                    {data.summary.comparisonPercentage !== null &&
                      data.summary.comparisonPercentage !== undefined && (
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {data.summary.comparisonPercentage > 0 ? '+' : ''}
                          {data.summary.comparisonPercentage}%
                        </Badge>
                      )}
                  </div>
                )}
              </div>

              <ChartContainer config={totalChartConfig} className="h-[220px] sm:h-[240px] w-full aspect-auto">
                <BarChart
                  data={totalChartData}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={54}
                    tickFormatter={formatIndianAxisTick}
                    tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        valueFormatter={(val) => formatRupeesWhole(val)}
                      />
                    }
                  />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar
                    dataKey="comparisonTotal"
                    name="comparisonTotal"
                    fill="var(--color-comparisonTotal)"
                    radius={[3, 3, 0, 0]}
                    opacity={0.65}
                  />
                  <Bar
                    dataKey="total"
                    name="total"
                    fill="var(--color-total)"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
