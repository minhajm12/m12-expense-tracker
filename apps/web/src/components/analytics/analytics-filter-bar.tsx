'use client';

import React, { useState, useEffect } from 'react';
import { Calendar, Filter, RotateCcw, X } from 'lucide-react';
import { AnalyticsTimeMode, formatDateToInput } from '@finora/shared';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { MonthYearPicker } from '@/components/ui/month-year-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface AnalyticsFilterState {
  mode: AnalyticsTimeMode;
  year: number;
  month: string; // YYYY-MM
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

interface AnalyticsFilterBarProps {
  value: AnalyticsFilterState;
  availableYears: number[];
  showAllTime?: boolean;
  onChange: (next: AnalyticsFilterState) => void;
  className?: string;
}

export function AnalyticsFilterBar({
  value,
  availableYears,
  showAllTime = false,
  onChange,
  className,
}: AnalyticsFilterBarProps) {
  const [draftStart, setDraftStart] = useState(value.startDate);
  const [draftEnd, setDraftEnd] = useState(value.endDate);
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    setDraftStart(value.startDate);
    setDraftEnd(value.endDate);
    setDateError(null);
  }, [value.startDate, value.endDate, value.mode]);

  const currentYear = Number(formatDateToInput(new Date()).slice(0, 4));
  const currentMonth = formatDateToInput(new Date()).slice(0, 7);

  const yearOptions = React.useMemo(() => {
    const set = new Set<number>([currentYear, value.year, ...availableYears]);
    return Array.from(set).sort((a, b) => b - a);
  }, [availableYears, currentYear, value.year]);

  const modes: Array<{ id: AnalyticsTimeMode; label: string }> = [
    ...(showAllTime ? [{ id: 'all' as AnalyticsTimeMode, label: 'All Time' }] : []),
    { id: 'year', label: 'Yearly' },
    { id: 'month', label: 'Monthly' },
    { id: 'custom', label: 'Custom Range' },
  ];

  const handleModeSelect = (nextMode: AnalyticsTimeMode) => {
    setDateError(null);
    if (nextMode === 'custom') {
      const s = value.startDate || `${value.year}-01-01`;
      const e = value.endDate || formatDateToInput(new Date());
      setDraftStart(s);
      setDraftEnd(e);
      onChange({
        ...value,
        mode: 'custom',
        startDate: s,
        endDate: e > s ? e : s,
      });
      return;
    }
    onChange({ ...value, mode: nextMode });
  };

  const handleApplyCustom = () => {
    if (!draftStart || !draftEnd) {
      setDateError('Please select both a start date and an end date.');
      return;
    }
    if (draftStart > draftEnd) {
      setDateError('Start date cannot be after end date.');
      return;
    }
    setDateError(null);
    onChange({
      ...value,
      mode: 'custom',
      startDate: draftStart,
      endDate: draftEnd,
    });
  };

  const handleReset = () => {
    setDateError(null);
    onChange({
      mode: 'year',
      year: currentYear,
      month: currentMonth,
      startDate: `${currentYear}-01-01`,
      endDate: formatDateToInput(new Date()),
    });
  };

  const isFilteredFromDefault =
    value.mode !== 'year' || value.year !== currentYear;

  return (
    <div className={cn('space-y-2.5', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Mode Switcher */}
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border/70 bg-muted/40 p-1">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeSelect(m.id)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap',
                value.mode === m.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Mode-specific controls */}
        {value.mode === 'year' && (
          <Select
            value={String(value.year)}
            onValueChange={(v) => onChange({ ...value, year: parseInt(v, 10) })}
          >
            <SelectTrigger className="h-8 w-[112px] text-xs font-mono font-semibold">
              <Calendar className="h-3.5 w-3.5 mr-1.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              {yearOptions.map((y) => (
                <SelectItem key={y} value={String(y)} className="text-xs font-mono">
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {value.mode === 'month' && (
          <div className="w-[160px]">
            <MonthYearPicker
              value={value.month}
              onChange={(m) => onChange({ ...value, month: m || currentMonth })}
              className="h-8 text-xs font-medium"
            />
          </div>
        )}

        {value.mode === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="w-full xsm:w-[150px]">
              <DatePicker
                value={draftStart}
                onChange={(d) => {
                  setDraftStart(d);
                  setDateError(null);
                }}
                placeholder="Start date"
                className="h-8 text-xs"
                allowClear={false}
              />
            </div>
            <span className="text-xs text-muted-foreground hidden xsm:inline">to</span>
            <div className="w-full xsm:w-[150px]">
              <DatePicker
                value={draftEnd}
                onChange={(d) => {
                  setDraftEnd(d);
                  setDateError(null);
                }}
                placeholder="End date"
                className="h-8 text-xs"
                allowClear={false}
              />
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleApplyCustom}
              className="h-8 text-xs gap-1.5 bg-[#7C3AED] hover:bg-[#6D28D9] text-white"
            >
              <Filter className="h-3.5 w-3.5" />
              Apply Filter
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-8 text-xs gap-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filter
            </Button>
          </div>
        )}

        {value.mode !== 'custom' && isFilteredFromDefault && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="h-8 text-xs gap-1 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        )}
      </div>

      {dateError && (
        <p className="text-xs text-rose-500 font-medium">{dateError}</p>
      )}
    </div>
  );
}
