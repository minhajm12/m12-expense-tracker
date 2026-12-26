'use client';

import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Layers, Search, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CategoryIcon } from '@/components/ui/category-icon';
import { cn } from '@/lib/utils';

export interface CategoryMultiSelectOption {
  id: string;
  name: string;
  color?: string;
  icon?: string;
  isEnabled?: boolean;
  hasData?: boolean;
}

export interface CategoryMultiSelectProps {
  options: CategoryMultiSelectOption[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  allLabel?: string;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  align?: 'start' | 'center' | 'end';
  showNoDataHint?: boolean;
}

export function CategoryMultiSelect({
  options,
  selectedIds,
  onChange,
  allLabel = 'All Categories',
  placeholder,
  emptyText = 'No matching categories found',
  disabled = false,
  className,
  align = 'start',
  showNoDataHint = false,
}: CategoryMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const optionMap = useMemo(() => {
    const map = new Map<string, CategoryMultiSelectOption>();
    for (const opt of options) map.set(opt.id, opt);
    return map;
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.name.toLowerCase().includes(q));
  }, [options, search]);

  const selectedNames = useMemo(
    () =>
      selectedIds
        .map((id) => optionMap.get(id)?.name)
        .filter((name): name is string => Boolean(name)),
    [selectedIds, optionMap]
  );

  const triggerText = useMemo(() => {
    if (selectedIds.length === 0) return placeholder || allLabel;
    if (selectedIds.length === 1) {
      return optionMap.get(selectedIds[0])?.name || '1 Category Selected';
    }
    return `${selectedIds.length} Categories Selected`;
  }, [selectedIds, optionMap, placeholder, allLabel]);

  const tooltipTitle =
    selectedIds.length === 0
      ? allLabel
      : selectedNames.length > 0
      ? selectedNames.join(', ')
      : triggerText;

  const allSelected =
    options.length > 0 && options.every((opt) => selectedSet.has(opt.id));

  const handleToggle = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const handleSelectAll = () => {
    const allIds = options.map((opt) => opt.id);
    onChange(Array.from(new Set(allIds)));
  };

  const handleClearFilter = () => {
    onChange([]);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={`Category filter: ${triggerText}`}
          disabled={disabled}
          title={tooltipTitle}
          className={cn(
            'h-8 min-w-[180px] max-w-full justify-between gap-2 px-2.5 text-xs font-medium bg-background border-border hover:bg-accent/50 transition-colors',
            selectedIds.length > 0 &&
              'border-[#8B5CF6]/50 bg-[#8B5CF6]/[0.06] text-foreground hover:bg-[#8B5CF6]/10',
            className
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0 flex-1">
            <Layers
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                selectedIds.length > 0 ? 'text-[#8B5CF6]' : 'text-muted-foreground'
              )}
            />
            <span className="truncate">{triggerText}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-80" />
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align={align}
        sideOffset={6}
        className="w-[276px] max-w-[calc(100vw-1.5rem)] p-0 border-border bg-card shadow-2xl overflow-hidden"
      >
        {/* Search Input */}
        <div className="p-2 border-b border-border/70">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search categories..."
              aria-label="Search categories"
              className="h-8 pl-8 pr-7 text-xs bg-background/80 border-border/80 focus-visible:ring-1"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Select All / Clear Filter Actions */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-border/60 bg-muted/25">
          <button
            type="button"
            onClick={handleSelectAll}
            disabled={options.length === 0 || allSelected}
            className="text-[11px] font-medium text-[#8B5CF6] hover:text-[#7C3AED] disabled:text-muted-foreground/50 disabled:cursor-not-allowed transition-colors"
          >
            {allSelected ? 'All Selected' : 'Select All'}
          </button>
          <button
            type="button"
            onClick={handleClearFilter}
            disabled={selectedIds.length === 0}
            className="text-[11px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Clear Filter
          </button>
        </div>

        {/* Scrollable Category List */}
        <div
          role="listbox"
          aria-multiselectable="true"
          className="max-h-[256px] overflow-y-auto p-1.5 space-y-0.5"
        >
          {options.length === 0 ? (
            <div className="py-6 px-3 text-center text-xs text-muted-foreground">
              No categories available
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="py-6 px-3 text-center text-xs text-muted-foreground">
              {emptyText}
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const isSelected = selectedSet.has(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleToggle(opt.id)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-left text-xs transition-colors',
                    isSelected
                      ? 'bg-[#8B5CF6]/10 text-foreground hover:bg-[#8B5CF6]/15'
                      : 'text-foreground/90 hover:bg-muted/60'
                  )}
                >
                  <Checkbox
                    checked={isSelected}
                    tabIndex={-1}
                    aria-hidden="true"
                    className="pointer-events-none shrink-0"
                  />
                  {opt.icon ? (
                    <span
                      className="h-5 w-5 rounded-md flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${opt.color || '#8B5CF6'}22`,
                        color: opt.color || '#8B5CF6',
                      }}
                    >
                      <CategoryIcon name={opt.icon} className="h-3 w-3" />
                    </span>
                  ) : (
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: opt.color || '#8B5CF6' }}
                    />
                  )}
                  <span className="flex-1 min-w-0 flex items-center gap-1.5">
                    <span className="truncate font-medium" title={opt.name}>
                      {opt.name}
                    </span>
                    {opt.isEnabled === false && (
                      <Badge
                        variant="outline"
                        className="text-[9px] px-1 py-0 text-muted-foreground border-border shrink-0 font-normal"
                      >
                        Disabled
                      </Badge>
                    )}
                    {showNoDataHint && opt.hasData === false && (
                      <span className="text-[10px] text-muted-foreground/70 shrink-0">
                        No data
                      </span>
                    )}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-[#8B5CF6] shrink-0" />}
                </button>
              );
            })
          )}
        </div>

        {/* Status Footer */}
        <div className="px-2.5 py-1.5 border-t border-border/60 bg-muted/20 flex items-center justify-between text-[10px] text-muted-foreground">
          <span>
            {selectedIds.length === 0
              ? `Showing ${allLabel}`
              : `${selectedIds.length} of ${options.length} selected`}
          </span>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={handleClearFilter}
              className="text-[#8B5CF6] hover:underline font-medium"
            >
              Show all
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
