'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Activity,
  AlertCircle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { LineChart, Line, CartesianGrid, XAxis, YAxis } from 'recharts';
import { TrendAnalyticsResponse, formatDateToInput } from '@finora/shared';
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
  formatIndianAxisTick,
  formatRupeesWhole,
  toSeriesToken,
} from './analytics-utils';

interface CategoryWiseTrendChartProps {
  activeType: 'expense' | 'income';
  onTypeChange: (nextType: 'expense' | 'income') => void;
  initialMonth?: string;
}

export function CategoryWiseTrendChart({
  activeType,
  onTypeChange,
  initialMonth,
}: CategoryWiseTrendChartProps) {
  const isIncome = activeType === 'income';
  const todayStr = formatDateToInput(new Date());
  const currentYear = parseInt(todayStr.slice(0, 4), 10);
  const currentMonth = initialMonth || todayStr.slice(0, 7);

  const [filter, setFilter] = useState<AnalyticsFilterState>({
    mode: initialMonth ? 'month' : 'all',
    year: currentYear,
    month: currentMonth,
    startDate: `${currentYear}-01-01`,
    endDate: todayStr,
  });

  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(new Set());
  const [knownOptions, setKnownOptions] = useState<CategoryMultiSelectOption[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([currentYear, currentYear - 1]);

  const [data, setData] = useState<TrendAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  // When switching between Expense and Income, reset category selection so lists never mix
  useEffect(() => {
    setSelectedCategoryIds([]);
    setKnownOptions([]);
    setHiddenKeys(new Set());
    setData(null);
  }, [activeType]);

  const sortedCategoryIds = useMemo(
    () => [...selectedCategoryIds].sort(),
    [selectedCategoryIds]
  );
  const categoryParam = sortedCategoryIds.join(',');

  const queryUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('type', activeType);
    params.set('mode', filter.mode);
    if (filter.mode === 'year') {
      params.set('year', String(filter.year));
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
    return `${getApiUrl()}/api/v1/reports/category-trends?${params.toString()}`;
  }, [activeType, filter, categoryParam]);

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
        // Clear previous selection's data immediately so stale figures never display under a new filter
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
          setError(err?.message || 'Failed to load category trend chart');
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [queryUrl]
  );

  useEffect(() => {
    fetchTrends(false);
  }, [fetchTrends]);

  useDataSync(
    () => fetchTrends(true),
    ['transactions', 'categories', 'accounts', 'credit-cards', 'all']
  );

  const toggleSeriesKey = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const categoryOptions = useMemo<CategoryMultiSelectOption[]>(() => {
    const base = data?.allCategoryOptions?.length ? data.allCategoryOptions : knownOptions;
    return base;
  }, [data?.allCategoryOptions, knownOptions]);

  const selectedNames = useMemo(() => {
    const optMap = new Map(categoryOptions.map((o) => [o.id, o.name]));
    return selectedCategoryIds.map((id) => optMap.get(id)).filter((n): n is string => Boolean(n));
  }, [categoryOptions, selectedCategoryIds]);

  const isFiltered = selectedCategoryIds.length > 0;
  const isSingleSelected = selectedCategoryIds.length === 1;
  const isMultiSelected = selectedCategoryIds.length > 1;

  const { chartConfig, seriesMeta, chartData } = useMemo(() => {
    const cats = data?.categories || [];
    const config: ChartConfig = {};

    // Single category selected -> render crisp primary purple accent line
    if (isSingleSelected && data?.selectedCategory) {
      const singleColor = '#8B5CF6';
      config.selected = {
        label: data.selectedCategory.name,
        color: singleColor,
      };
      const rows = (data.series || []).map((pt) => ({
        label: pt.label,
        key: pt.key,
        selected: pt.total,
      }));
      return {
        chartConfig: config,
        seriesMeta: [
          {
            id: data.selectedCategory.id,
            name: data.selectedCategory.name,
            token: 'selected',
            color: singleColor,
            isEnabled: cats[0]?.isEnabled ?? true,
            isCombined: false,
          },
        ],
        chartData: rows,
      };
    }

    const meta = cats.map((cat, idx) => {
      const token = toSeriesToken('cw', idx);
      const color = cat.color || M12_CATEGORY_SERIES_COLORS[idx % M12_CATEGORY_SERIES_COLORS.length];
      config[token] = {
        label: cat.isEnabled ? cat.name : `${cat.name} (Disabled)`,
        color,
      };
      return {
        id: cat.id,
        name: cat.name,
        token,
        color,
        isEnabled: cat.isEnabled,
        isCombined: false,
      };
    });

    // When 2+ categories are selected, also plot the non-double-counted combined total series
    if (isMultiSelected && cats.length > 1) {
      config.combinedTotal = {
        label: 'Combined Total',
        color: '#8B5CF6',
      };
      meta.unshift({
        id: '__combined__',
        name: 'Combined Total',
        token: 'combinedTotal',
        color: '#8B5CF6',
        isEnabled: true,
        isCombined: true,
      });
    }

    const rows = (data?.series || []).map((pt) => {
      const row: Record<string, string | number> = { label: pt.label, key: pt.key };
      for (const m of meta) {
        row[m.token] = m.isCombined ? pt.total : pt.categories[m.id] ?? 0;
      }
      return row;
    });

    return { chartConfig: config, seriesMeta: meta, chartData: rows };
  }, [data, isSingleSelected, isMultiSelected]);

  const hasChartData = useMemo(() => {
    if (!chartData.length || !seriesMeta.length) return false;
    return chartData.some((row) =>
      seriesMeta.some((m) => Number(row[m.token] || 0) > 0)
    );
  }, [chartData, seriesMeta]);

  const xAxisInterval = chartData.length > 24 ? Math.ceil(chartData.length / 12) - 1 : chartData.length > 14 ? 1 : 0;
  const selectedLabel =
    selectedCategoryIds.length === 0
      ? 'All Categories'
      : selectedCategoryIds.length === 1
      ? data?.selectedCategory?.name || selectedNames[0] || '1 Category'
      : `${selectedCategoryIds.length} Categories Selected`;
  const selectedTooltip =
    selectedNames.length > 0 ? selectedNames.join(', ') : selectedLabel;

  return (
    <Card className="w-full border-border bg-card shadow-sm rounded-2xl overflow-hidden">
      <CardHeader className="pb-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Activity className="h-5 w-5 text-[#8B5CF6] shrink-0" />
              <CardTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                {isSingleSelected
                  ? `${selectedLabel} — ${isIncome ? 'Income' : 'Expense'} Trend`
                  : isMultiSelected
                  ? `${selectedCategoryIds.length} Categories — ${isIncome ? 'Income' : 'Expense'} Trend`
                  : `Category Wise ${isIncome ? 'Income' : 'Expense'} Trend`}
              </CardTitle>
              {data?.rangeLabel && (
                <Badge
                  variant="outline"
                  className="text-[11px] font-mono border-[#8B5CF6]/40 text-[#8B5CF6] bg-[#8B5CF6]/10"
                >
                  {data.rangeLabel}
                </Badge>
              )}
              {data?.granularity && (
                <Badge variant="secondary" className="text-[10px] capitalize font-medium">
                  {data.granularity}ly view
                </Badge>
              )}
            </div>
            <CardDescription className="text-xs mt-1">
              {isSingleSelected
                ? `Historical ${isIncome ? 'income' : 'net spending'} trajectory for ${selectedLabel} (${isIncome ? 'excludes refunds' : 'net of linked refunds'}).`
                : isMultiSelected
                ? `Combined ${isIncome ? 'income' : 'net spending'} and individual lines for: ${selectedTooltip} (${isIncome ? 'excludes refunds' : 'net of linked refunds'}).`
                : data && data.totalCategoriesWithData > data.shownCategoriesCount
                ? `Showing top ${data.shownCategoriesCount} of ${data.totalCategoriesWithData} categories with activity. Select one or more categories to isolate their history.`
                : `Interactive multi-category ${isIncome ? 'income' : 'net spending'} comparison. Click legend labels to toggle individual series.`}
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchTrends(true)}
            disabled={loading}
            className="h-8 text-xs gap-1.5 self-start lg:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {/* Filters Row: Type + Category + Time Period */}
        <div className="flex flex-col gap-3 pt-3 border-t border-border/60">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Transaction Type Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl border border-border/70 bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => onTypeChange('expense')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    activeType === 'expense'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
                  Expenses
                </button>
                <button
                  type="button"
                  onClick={() => onTypeChange('income')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    activeType === 'income'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5 text-[#05A100]" />
                  Income
                </button>
              </div>

              {/* Reusable Multi-Category Selector */}
              <CategoryMultiSelect
                options={categoryOptions}
                selectedIds={selectedCategoryIds}
                onChange={(nextIds) => {
                  setSelectedCategoryIds(nextIds);
                  setHiddenKeys(new Set());
                }}
                allLabel="All Categories"
                showNoDataHint={true}
                className="w-full xsm:w-[215px]"
              />
              {isFiltered && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedCategoryIds([]);
                    setHiddenKeys(new Set());
                  }}
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear Filter
                </Button>
              )}
            </div>
          </div>

          <AnalyticsFilterBar
            value={filter}
            availableYears={availableYears}
            showAllTime={true}
            onChange={(next) => setFilter(next)}
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        {/* Dynamic Summary Strip */}
        {loading && !data ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : data?.summary ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            <div className="rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/[0.05] p-3 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                {isIncome ? 'Total Income' : 'Net Spending'}
              </span>
              <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                {formatRupeesWhole(data.summary.total)}
              </span>
              {!isIncome && data.summary.refunds > 0 ? (
                <span className="text-[10px] text-emerald-500 block truncate">
                  Refunds: -{formatRupeesWhole(data.summary.refunds)}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground block truncate">
                  {data.rangeLabel}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                {data.summary.averagePerMonth !== null ? 'Avg / Month' : 'Avg / Day'}
              </span>
              <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                {formatRupeesWhole(
                  data.summary.averagePerMonth !== null
                    ? data.summary.averagePerMonth
                    : data.summary.averagePerBucket
                )}
              </span>
              <span className="text-[10px] text-muted-foreground block">
                {data.summary.averagePerMonth !== null
                  ? `${data.summary.monthCount} month${data.summary.monthCount === 1 ? '' : 's'}`
                  : `${data.series.length} days`}
              </span>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                {data.granularity === 'day'
                  ? 'Highest Day'
                  : data.granularity === 'week'
                  ? 'Highest Week'
                  : data.granularity === 'year'
                  ? 'Highest Year'
                  : 'Highest Month'}
              </span>
              <span className="font-mono text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                {data.summary.highestBucket
                  ? formatRupeesWhole(data.summary.highestBucket.amount)
                  : '—'}
              </span>
              <span className="text-[10px] text-muted-foreground block truncate">
                {data.summary.highestBucket?.label || 'No activity'}
              </span>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                Transactions
              </span>
              <span className="font-mono text-sm sm:text-base font-bold text-foreground block mt-0.5">
                {data.summary.transactionCount}
              </span>
              <span className="text-[10px] text-muted-foreground block">Completed records</span>
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/20 p-3 min-w-0 col-span-2 sm:col-span-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                {isMultiSelected ? 'Selected Categories' : 'Selected Category'}
              </span>
              <span className="text-sm font-bold text-foreground block truncate mt-0.5" title={selectedTooltip}>
                {selectedLabel}
              </span>
              <span className="text-[10px] text-muted-foreground block truncate" title={selectedTooltip}>
                {isMultiSelected
                  ? data.summary.highestCategory
                    ? `Top: ${data.summary.highestCategory.name}`
                    : selectedTooltip
                  : !isFiltered && data.summary.highestCategory
                  ? `Top: ${data.summary.highestCategory.name}`
                  : isIncome
                  ? 'Income category'
                  : 'Expense category'}
              </span>
            </div>
          </div>
        ) : null}

        {/* Error State */}
        {error && (
          <div className="p-6 rounded-xl border border-rose-500/30 bg-rose-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-foreground">Unable to load category trend chart</p>
                <p className="text-xs text-muted-foreground mt-0.5">{error}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchTrends(true)}
              className="text-xs gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        )}

        {/* Full-Width Interactive Line Chart */}
        {!error && (
          <div className="rounded-xl border border-border/80 bg-background/60 p-3 sm:p-4 min-w-0 overflow-hidden">
            {loading && !data ? (
              <Skeleton className="h-[300px] sm:h-[340px] w-full rounded-lg" />
            ) : !hasChartData ? (
              <div className="h-[280px] sm:h-[320px] flex flex-col items-center justify-center text-muted-foreground text-xs border border-dashed border-border/70 rounded-lg text-center px-4 gap-2">
                <Activity className="h-8 w-8 opacity-30 text-[#8B5CF6]" />
                <p className="font-medium text-foreground/80">
                  No {isIncome ? 'income' : 'expense'} data for {selectedLabel}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Try widening your time period filter or choosing different categories.
                </p>
                {isFiltered && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedCategoryIds([]);
                      setHiddenKeys(new Set());
                    }}
                    className="h-7 text-xs gap-1 mt-1"
                  >
                    <X className="h-3 w-3" />
                    Clear Filter
                  </Button>
                )}
              </div>
            ) : (
              <ChartContainer
                config={chartConfig}
                className="h-[290px] sm:h-[340px] w-full aspect-auto"
              >
                <LineChart
                  data={chartData}
                  margin={{ top: 12, right: 16, left: 0, bottom: 6 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.5} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    interval={xAxisInterval}
                    tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={58}
                    tickFormatter={formatIndianAxisTick}
                    tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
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
                        hiddenKeys={hiddenKeys}
                        onToggleKey={toggleSeriesKey}
                      />
                    }
                  />
                  {seriesMeta.map((series) => (
                    <Line
                      key={series.token}
                      type="monotone"
                      dataKey={series.token}
                      name={series.token}
                      stroke={`var(--color-${series.token})`}
                      strokeWidth={series.isCombined ? 2.75 : isSingleSelected ? 2.75 : 2}
                      strokeDasharray={series.isCombined ? '5 4' : undefined}
                      dot={{
                        r:
                          (series.isCombined || isSingleSelected) && chartData.length <= 24
                            ? 3.5
                            : 0,
                        fill: `var(--color-${series.token})`,
                      }}
                      activeDot={{ r: 5 }}
                      hide={hiddenKeys.has(series.token)}
                    />
                  ))}
                </LineChart>
              </ChartContainer>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
