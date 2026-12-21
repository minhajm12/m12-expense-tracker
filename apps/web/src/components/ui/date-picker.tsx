'use client';

import * as React from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatDateToInput } from '@finora/shared';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';

export interface DatePickerProps {
  value?: string; // YYYY-MM-DD (also tolerates ISO strings cleanly)
  onChange: (date: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  allowClear?: boolean;
}

function normalizeToDateInputString(rawValue?: string): string {
  if (!rawValue) return '';
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    return formatDateToInput(d);
  }
  return '';
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  className,
  disabled = false,
  allowClear = true,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);

  const normalizedValue = React.useMemo(
    () => normalizeToDateInputString(value),
    [value]
  );

  // Parse normalized YYYY-MM-DD cleanly into local calendar date (zero UTC shift)
  const parsedDate = React.useMemo(() => {
    if (!normalizedValue) return null;
    const [y, m, d] = normalizedValue.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }, [normalizedValue]);

  const [currentViewMonth, setCurrentViewMonth] = React.useState<Date>(
    () => parsedDate || new Date()
  );

  // Keep calendar month synchronized when value changes externally or popover opens
  React.useEffect(() => {
    if (parsedDate) {
      setCurrentViewMonth(new Date(parsedDate.getFullYear(), parsedDate.getMonth(), 1));
    } else if (open) {
      const now = new Date();
      setCurrentViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    }
  }, [normalizedValue, open, parsedDate]);

  const year = currentViewMonth.getFullYear();
  const month = currentViewMonth.getMonth(); // 0-indexed

  const currentYear = new Date().getFullYear();
  const yearOptions = React.useMemo(() => {
    const minY = Math.min(currentYear - 25, year, parsedDate ? parsedDate.getFullYear() : year);
    const maxY = Math.max(currentYear + 5, year, parsedDate ? parsedDate.getFullYear() : year);
    const opts: number[] = [];
    for (let y = minY; y <= maxY; y++) opts.push(y);
    return opts;
  }, [currentYear, year, parsedDate]);

  const monthOptions = React.useMemo(
    () =>
      Array.from({ length: 12 }, (_, idx) => ({
        value: idx,
        label: new Date(2024, idx, 1).toLocaleString('en-IN', { month: 'short' }),
      })),
    []
  );

  // Compute days in month
  const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0=Sun
  const totalDays = new Date(year, month + 1, 0).getDate();

  const handlePrevMonth = () => {
    setCurrentViewMonth(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentViewMonth(new Date(year, month + 1, 1));
  };

  const handleSelectDay = (day: number) => {
    const formattedMonth = String(month + 1).padStart(2, '0');
    const formattedDay = String(day).padStart(2, '0');
    onChange(`${year}-${formattedMonth}-${formattedDay}`);
    setOpen(false);
  };

  const formattedDisplay = parsedDate
    ? parsedDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  const todayStr = formatDateToInput(new Date());
  const [todayYear, todayMonth, todayDay] = todayStr.split('-').map(Number);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            'w-full justify-start text-left font-normal h-9 px-3 text-xs border-border bg-background hover:bg-accent/50',
            !normalizedValue && 'text-muted-foreground',
            className
          )}
        >
          <CalendarIcon className="mr-2 h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className="truncate">{formattedDisplay || placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[264px] max-w-[calc(100vw-1.5rem)] p-3" align="start">
        <div className="space-y-3">
          {/* Header with Month / Year quick-jump selects for historical dates */}
          <div className="flex items-center justify-between gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Previous month"
              className="h-7 w-7 p-0 shrink-0"
              onClick={handlePrevMonth}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-1 min-w-0 flex-1 justify-center">
              <select
                aria-label="Select month"
                value={month}
                onChange={(e) => setCurrentViewMonth(new Date(year, Number(e.target.value), 1))}
                className="h-7 rounded-md border border-border bg-background px-1.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-ring min-w-0"
              >
                {monthOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select year"
                value={year}
                onChange={(e) => setCurrentViewMonth(new Date(Number(e.target.value), month, 1))}
                className="h-7 rounded-md border border-border bg-background px-1.5 text-xs font-semibold text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-ring min-w-0"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Next month"
              className="h-7 w-7 p-0 shrink-0"
              onClick={handleNextMonth}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground">
            <span>Su</span>
            <span>Mo</span>
            <span>Tu</span>
            <span>We</span>
            <span>Th</span>
            <span>Fr</span>
            <span>Sa</span>
          </div>

          {/* Days */}
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div key={`empty-${i}`} className="h-7 w-7" />
            ))}
            {Array.from({ length: totalDays }).map((_, i) => {
              const day = i + 1;
              const isSelected =
                parsedDate &&
                parsedDate.getFullYear() === year &&
                parsedDate.getMonth() === month &&
                parsedDate.getDate() === day;

              const isToday =
                todayYear === year &&
                todayMonth - 1 === month &&
                todayDay === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={cn(
                    'h-7 w-7 rounded-md text-xs transition-colors flex items-center justify-center font-medium',
                    isSelected
                      ? 'bg-primary text-primary-foreground font-bold shadow'
                      : isToday
                      ? 'bg-muted text-foreground border border-border'
                      : 'hover:bg-accent hover:text-accent-foreground text-foreground'
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Quick Shortcuts */}
          <div className="pt-2 border-t border-border flex justify-between items-center text-[11px]">
            <button
              type="button"
              className="text-primary hover:underline font-medium"
              onClick={() => {
                onChange(formatDateToInput(new Date()));
                setOpen(false);
              }}
            >
              Today
            </button>
            {allowClear && (
              <button
                type="button"
                className="text-muted-foreground hover:underline"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
