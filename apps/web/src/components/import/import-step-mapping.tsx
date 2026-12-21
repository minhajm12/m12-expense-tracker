'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  Plus,
  Table2,
  Ban,
} from 'lucide-react';
import {
  BankAccount,
  CreditCard,
  ImportColumnMapping,
  ImportDefaultType,
  ImportDetectedTable,
  ImportMappableField,
  ImportParseResponse,
  PaymentMethod,
  TransactionCategory,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';

const FIELD_OPTIONS: Array<{ value: ImportMappableField; label: string }> = [
  { value: 'ignore', label: 'Ignore Column' },
  { value: 'date', label: 'Transaction Date' },
  { value: 'title', label: 'Description / Project *' },
  { value: 'amount', label: 'Amount *' },
  { value: 'incomeAmount', label: 'Income / Credit Amount' },
  { value: 'expenseAmount', label: 'Expense / Debit Amount' },
  { value: 'type', label: 'Transaction Type (Inc/Exp)' },
  { value: 'category', label: 'Category' },
  { value: 'status', label: 'Payment Status' },
  { value: 'paymentMethod', label: 'Payment Method' },
  { value: 'account', label: 'Bank Account / Card' },
  { value: 'merchant', label: 'Merchant / Client' },
  { value: 'notes', label: 'Notes / Remarks' },
];

export interface MappingConfigState {
  selectedSheets: string[];
  selectedTableIds: string[];
  includeSalaryColumns: Record<string, boolean>;
  tableMappings: Record<string, ImportColumnMapping>;
  tableTypes: Record<string, 'income' | 'expense' | 'mixed'>;
  defaultCategory: string;
  categoryMappings: Record<string, string>;
  salaryDay: number | 'last';
  yearOverride: string;
  defaultPastTransaction: boolean;
  defaultPaymentMethod: PaymentMethod;
  defaultAccountId: string;
  defaultCreditCardId: string;
}

interface ImportStepMappingProps {
  parseData: ImportParseResponse;
  defaultType: ImportDefaultType;
  config: MappingConfigState;
  onChangeConfig: (updater: (prev: MappingConfigState) => MappingConfigState) => void;
  categories: TransactionCategory[];
  onCategoryCreated: (newCat: TransactionCategory) => void;
  accounts: BankAccount[];
  creditCards: CreditCard[];
  accountsLoading?: boolean;
  accountsError?: string | null;
  onRetryLoadAccounts?: () => void;
  analyzing: boolean;
  onBack: () => void;
  onAnalyze: () => void;
}

export function ImportStepMapping({
  parseData,
  defaultType,
  config,
  onChangeConfig,
  categories,
  onCategoryCreated,
  accounts,
  creditCards,
  accountsLoading = false,
  accountsError = null,
  onRetryLoadAccounts,
  analyzing,
  onBack,
  onAnalyze,
}: ImportStepMappingProps) {
  const [createCatName, setCreateCatName] = useState<string>('');
  const [createCatForRaw, setCreateCatForRaw] = useState<string | null>(null);
  const [creatingCat, setCreatingCat] = useState(false);

  const typedCategories = categories.filter((c) => c.type === defaultType);
  const activeTypedCategories = typedCategories.filter((c) => c.isEnabled !== false);
  const disabledTypedCategories = typedCategories.filter((c) => c.isEnabled === false);

  const toggleSheet = (name: string) => {
    onChangeConfig((prev) => {
      const exists = prev.selectedSheets.includes(name);
      const next = exists
        ? prev.selectedSheets.filter((s) => s !== name)
        : [...prev.selectedSheets, name];
      return { ...prev, selectedSheets: next };
    });
  };

  const toggleTable = (tableId: string) => {
    onChangeConfig((prev) => {
      const exists = prev.selectedTableIds.includes(tableId);
      const next = exists
        ? prev.selectedTableIds.filter((id) => id !== tableId)
        : [...prev.selectedTableIds, tableId];
      return { ...prev, selectedTableIds: next };
    });
  };

  const updateColumnMap = (tableId: string, colIndex: number, field: ImportMappableField) => {
    onChangeConfig((prev) => ({
      ...prev,
      tableMappings: {
        ...prev.tableMappings,
        [tableId]: {
          ...(prev.tableMappings[tableId] || {}),
          [String(colIndex)]: field,
        },
      },
    }));
  };

  const updateTableType = (tableId: string, t: 'income' | 'expense' | 'mixed') => {
    onChangeConfig((prev) => ({
      ...prev,
      tableTypes: { ...prev.tableTypes, [tableId]: t },
    }));
  };

  const toggleSummaryCol = (tableId: string, colIndex: number, nextVal: boolean) => {
    onChangeConfig((prev) => ({
      ...prev,
      includeSalaryColumns: {
        ...prev.includeSalaryColumns,
        [`${tableId}:${colIndex}`]: nextVal,
      },
    }));
  };

  const handleConfirmCreateCategory = async () => {
    const trimmed = createCatName.trim();
    if (!trimmed) {
      toast.error('Please enter a category name');
      return;
    }
    setCreatingCat(true);
    try {
      const res = await authFetch(`${getApiUrl()}/api/v1/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          type: defaultType,
          icon: defaultType === 'income' ? 'TrendingUp' : 'ShoppingBag',
          color: defaultType === 'income' ? '#10b981' : '#f97316',
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        toast.success(`Category "${json.data.name}" created`);
        onCategoryCreated(json.data);
        if (createCatForRaw) {
          onChangeConfig((prev) => ({
            ...prev,
            categoryMappings: {
              ...prev.categoryMappings,
              [createCatForRaw]: json.data.name,
            },
          }));
        }
        setCreateCatForRaw(null);
        setCreateCatName('');
      } else {
        toast.error(json.error?.message || 'Failed to create category');
      }
    } catch {
      toast.error('Network error creating category');
    } finally {
      setCreatingCat(false);
    }
  };

  const visibleSheets = parseData.sheets.filter((s) => !s.isEmpty);
  const hasAnySummaryMatrix = visibleSheets.some((s) =>
    s.tables.some(
      (t) =>
        config.selectedSheets.includes(s.name) &&
        t.classification === 'summary_matrix' &&
        (t.summaryColumns || []).some((sc) => sc.action === 'extract_monthly_entry')
    )
  );
  const bankMethodSelected = [
    PaymentMethod.UPI,
    PaymentMethod.DEBIT_CARD,
    PaymentMethod.NET_BANKING,
    PaymentMethod.BANK_TRANSFER,
  ].includes(config.defaultPaymentMethod);

  return (
    <div className="space-y-5">
      {/* Previous file upload notice (advisory, never blocks!) */}
      {parseData.previousBatchMatch && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-xs">
          <History className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-foreground">
              This file matches a previous upload ({parseData.previousBatchMatch.originalFilename})
            </p>
            <p className="text-muted-foreground">
              Imported on{' '}
              {new Date(parseData.previousBatchMatch.importedAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}{' '}
              ({parseData.previousBatchMatch.importedCount} txns, status:{' '}
              <span className="capitalize">{parseData.previousBatchMatch.status}</span>). You can still
              continue — duplicate detection will identify already-imported rows so only genuinely new
              records are selected.
            </p>
          </div>
        </div>
      )}

      {/* Warnings */}
      {parseData.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-1 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Parser Notices
          </div>
          <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
            {parseData.warnings.slice(0, 6).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Defaults Card: Historical Mode, Payment Method/Account, Default Category, Year */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-primary" />
            Import Defaults ({parseData.fileInfo.filename})
          </h3>
          <Badge variant="outline" className="text-[10px] font-mono uppercase">
            {parseData.fileInfo.format} • {(parseData.fileInfo.sizeBytes / 1024).toFixed(1)} KB
          </Badge>
        </div>

        {/* Mark as Past Transaction default toggle */}
        <label className="flex items-start gap-3 p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 cursor-pointer">
          <Checkbox
            checked={config.defaultPastTransaction}
            onCheckedChange={(checked) =>
              onChangeConfig((prev) => ({
                ...prev,
                defaultPastTransaction: Boolean(checked),
              }))
            }
            className="mt-0.5"
          />
          <div className="min-w-0 space-y-0.5">
            <span className="text-xs font-semibold text-foreground block">
              Mark imported transactions as Past Transactions by default
            </span>
            <span className="text-[11px] text-muted-foreground block leading-relaxed">
              Recommended for historical spreadsheets. Past transactions appear in Income/Expenses,
              Category Wise, and Reports without changing your current Bank Balance or Cash in Hand.
              You can toggle this per row or in bulk during Review.
            </span>
          </div>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Default Category */}
          <div className="space-y-1.5">
            <Label className="text-xs">Default Category</Label>
            <Select
              value={config.defaultCategory || 'Uncategorized'}
              onValueChange={(v) => onChangeConfig((prev) => ({ ...prev, defaultCategory: v }))}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Uncategorized" className="text-xs">
                  Uncategorized
                </SelectItem>
                {activeTypedCategories.map((c) => (
                  <SelectItem key={c.id} value={c.name} className="text-xs">
                    {c.name}
                  </SelectItem>
                ))}
                {disabledTypedCategories.length > 0 &&
                  disabledTypedCategories.map((c) => (
                    <SelectItem key={c.id} value={c.name} className="text-xs text-muted-foreground">
                      {c.name} (Disabled)
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          {/* Default Payment Method */}
          <div className="space-y-1.5">
            <Label className="text-xs">Payment Method</Label>
            <Select
              value={config.defaultPaymentMethod}
              onValueChange={(v) =>
                onChangeConfig((prev) => ({
                  ...prev,
                  defaultPaymentMethod: v as PaymentMethod,
                }))
              }
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PaymentMethod.OTHER} className="text-xs">
                  Unspecified / Historical
                </SelectItem>
                <SelectItem value={PaymentMethod.BANK_TRANSFER} className="text-xs">
                  Bank Transfer
                </SelectItem>
                <SelectItem value={PaymentMethod.UPI} className="text-xs">
                  UPI
                </SelectItem>
                <SelectItem value={PaymentMethod.NET_BANKING} className="text-xs">
                  Net Banking
                </SelectItem>
                <SelectItem value={PaymentMethod.DEBIT_CARD} className="text-xs">
                  Debit Card
                </SelectItem>
                <SelectItem value={PaymentMethod.CASH} className="text-xs">
                  Cash in Hand
                </SelectItem>
                {defaultType === 'expense' && (
                  <SelectItem value={PaymentMethod.CREDIT_CARD} className="text-xs">
                    Credit Card
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          {/* Account / Credit Card */}
          {bankMethodSelected ? (
            <div className="space-y-1.5">
              <Label className="text-xs">
                Bank Account {!config.defaultPastTransaction && <span className="text-destructive">*</span>}
              </Label>
              {accountsLoading ? (
                <div className="h-9 px-3 rounded-md border border-border bg-muted/30 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  Loading accounts...
                </div>
              ) : accountsError ? (
                <div className="h-9 px-2.5 rounded-md border border-destructive/40 bg-destructive/5 flex items-center justify-between gap-2 text-[11px] text-destructive">
                  <span className="truncate">Load failed</span>
                  {onRetryLoadAccounts && (
                    <button type="button" onClick={onRetryLoadAccounts} className="underline font-medium shrink-0">
                      Retry
                    </button>
                  )}
                </div>
              ) : accounts.length === 0 ? (
                <div className="h-9 px-2.5 rounded-md border border-dashed border-amber-500/40 bg-amber-500/5 flex items-center text-[11px] text-amber-700 dark:text-amber-400">
                  No active bank accounts
                </div>
              ) : (
                <Select
                  value={
                    config.defaultPastTransaction
                      ? config.defaultAccountId || '__none__'
                      : config.defaultAccountId || ''
                  }
                  onValueChange={(v) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      defaultAccountId: v === '__none__' ? '' : v,
                    }))
                  }
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select bank account" />
                  </SelectTrigger>
                  <SelectContent>
                    {config.defaultPastTransaction && (
                      <SelectItem value="__none__" className="text-xs">
                        None (Historical only)
                      </SelectItem>
                    )}
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id} className="text-xs">
                        {a.accountName} ({a.bankName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {!config.defaultPastTransaction && !accountsLoading && !accountsError && accounts.length > 0 && !config.defaultAccountId && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                  Select a bank account for normal transactions (or pick per row in Review).
                </p>
              )}
            </div>
          ) : config.defaultPaymentMethod === PaymentMethod.CREDIT_CARD ? (
            <div className="space-y-1.5">
              <Label className="text-xs">
                Credit Card {!config.defaultPastTransaction && <span className="text-destructive">*</span>}
              </Label>
              {accountsLoading ? (
                <div className="h-9 px-3 rounded-md border border-border bg-muted/30 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  Loading cards...
                </div>
              ) : accountsError ? (
                <div className="h-9 px-2.5 rounded-md border border-destructive/40 bg-destructive/5 flex items-center justify-between gap-2 text-[11px] text-destructive">
                  <span className="truncate">Load failed</span>
                  {onRetryLoadAccounts && (
                    <button type="button" onClick={onRetryLoadAccounts} className="underline font-medium shrink-0">
                      Retry
                    </button>
                  )}
                </div>
              ) : creditCards.length === 0 ? (
                <div className="h-9 px-2.5 rounded-md border border-dashed border-amber-500/40 bg-amber-500/5 flex items-center text-[11px] text-amber-700 dark:text-amber-400">
                  No active credit cards
                </div>
              ) : (
                <Select
                  value={
                    config.defaultPastTransaction
                      ? config.defaultCreditCardId || '__none__'
                      : config.defaultCreditCardId || ''
                  }
                  onValueChange={(v) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      defaultCreditCardId: v === '__none__' ? '' : v,
                    }))
                  }
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select credit card" />
                  </SelectTrigger>
                  <SelectContent>
                    {config.defaultPastTransaction && (
                      <SelectItem value="__none__" className="text-xs">
                        None (Historical only)
                      </SelectItem>
                    )}
                    {creditCards.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.cardNickname} ({c.issuingBank})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-xs">Account Reference</Label>
              <div className="h-9 px-3 rounded-md border border-dashed border-border flex items-center text-[11px] text-muted-foreground">
                {config.defaultPaymentMethod === PaymentMethod.CASH
                  ? 'Personal Cash in Hand'
                  : 'No account linked'}
              </div>
            </div>
          )}

          {/* Year Override (optional) */}
          <div className="space-y-1.5">
            <Label className="text-xs">Year Override (Optional)</Label>
            <Input
              type="number"
              min={1990}
              max={2100}
              placeholder="Auto-detected"
              value={config.yearOverride}
              onChange={(e) => onChangeConfig((prev) => ({ ...prev, yearOverride: e.target.value }))}
              className="h-9 text-xs font-mono"
            />
          </div>
        </div>

        {/* Monthly Salary Entry Date Selector (shown when a summary matrix salary column is extracted) */}
        {hasAnySummaryMatrix && (
          <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                Monthly Summary Entry Day (e.g. Salary)
              </p>
              <p className="text-[11px] text-muted-foreground">
                Standalone monthly entries (e.g. Salary) are auto-named &ldquo;Salary — January{' '}
                {config.yearOverride.trim() || parseData.sheets.find((s) => config.selectedSheets.includes(s.name))?.detectedYear || 'YYYY'}
                &rdquo;. Dates inferred from month headings default to the 1st of the month and are marked editable in Review.
              </p>
            </div>
            <Select
              value={config.salaryDay === 'last' ? 'last' : String(config.salaryDay)}
              onValueChange={(v) =>
                onChangeConfig((prev) => ({
                  ...prev,
                  salaryDay: v === 'last' ? 'last' : parseInt(v, 10),
                }))
              }
            >
              <SelectTrigger className="h-9 w-full sm:w-48 text-xs shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1" className="text-xs">1st of month (Default)</SelectItem>
                <SelectItem value="5" className="text-xs">5th of month</SelectItem>
                <SelectItem value="7" className="text-xs">7th of month</SelectItem>
                <SelectItem value="10" className="text-xs">10th of month</SelectItem>
                <SelectItem value="15" className="text-xs">15th of month</SelectItem>
                <SelectItem value="25" className="text-xs">25th of month</SelectItem>
                <SelectItem value="28" className="text-xs">28th of month</SelectItem>
                <SelectItem value="last" className="text-xs">Last day of month</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Worksheet Selection */}
      {visibleSheets.length > 1 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-foreground">Worksheets ({visibleSheets.length})</h3>
          <div className="flex flex-wrap gap-2">
            {visibleSheets.map((s) => {
              const checked = config.selectedSheets.includes(s.name);
              return (
                <label
                  key={s.name}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                    checked ? 'border-primary bg-primary/5 text-foreground' : 'border-border text-muted-foreground'
                  }`}
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggleSheet(s.name)} />
                  <span className="font-medium">{s.name}</span>
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    {s.tables.length} table{s.tables.length !== 1 ? 's' : ''}
                  </Badge>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Detected Tables & Column Mapping */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Table2 className="h-4 w-4 text-primary" />
          Detected Tables &amp; Column Mapping
        </h3>

        {visibleSheets
          .filter((s) => config.selectedSheets.includes(s.name))
          .flatMap((s) => s.tables)
          .map((tbl: ImportDetectedTable) => {
            const isMatrix = tbl.classification === 'summary_matrix';
            const isSummary = tbl.classification === 'summary';
            const isIncluded = config.selectedTableIds.includes(tbl.id);
            const mapping = config.tableMappings[tbl.id] || tbl.detectedMapping;
            const tableType = config.tableTypes[tbl.id] || tbl.detectedType || defaultType;

            return (
              <div
                key={tbl.id}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
                  isMatrix
                    ? 'border-blue-500/30 bg-blue-500/[0.03]'
                    : isSummary
                    ? 'border-border bg-muted/20 opacity-85'
                    : isIncluded
                    ? 'border-emerald-500/30 bg-card'
                    : 'border-border bg-muted/10 opacity-75'
                }`}
              >
                {/* Table Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {!isMatrix && (
                      <Checkbox
                        checked={isIncluded}
                        onCheckedChange={() => toggleTable(tbl.id)}
                        className="mt-0.5"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground break-words">
                          {tbl.title}
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          Sheet: {tbl.sheetName}
                        </Badge>
                        {isMatrix ? (
                          <Badge className="text-[10px] bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 hover:bg-blue-500/15">
                            Monthly Summary Matrix
                          </Badge>
                        ) : isSummary ? (
                          <Badge variant="secondary" className="text-[10px] gap-1">
                            <Ban className="h-3 w-3" /> Summary Excluded
                          </Badge>
                        ) : (
                          <Badge className="text-[10px] bg-[#05A100]/15 text-[#05A100] border border-[#05A100]/30 hover:bg-[#05A100]/15 gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Transactions
                          </Badge>
                        )}
                        <Badge variant="secondary" className="text-[10px] font-mono">
                          {tbl.dataRowCount} rows
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{tbl.classificationReason}</p>
                    </div>
                  </div>

                  {/* Table type selector for transaction tables */}
                  {!isMatrix && !isSummary && isIncluded && (
                    <Select
                      value={tableType}
                      onValueChange={(v) => updateTableType(tbl.id, v as 'income' | 'expense' | 'mixed')}
                    >
                      <SelectTrigger className="h-8 w-full sm:w-36 text-xs shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="income" className="text-xs">Income Table</SelectItem>
                        <SelectItem value="expense" className="text-xs">Expense Table</SelectItem>
                        <SelectItem value="mixed" className="text-xs">Mixed (Inc &amp; Exp)</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {/* Summary Matrix Column Rules */}
                {isMatrix && tbl.summaryColumns && (
                  <div className="space-y-2 pt-2 border-t border-border/50">
                    <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                      <Info className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      Column-level rules (Annual/Monthly Grand Totals &amp; duplicate stream totals are never imported):
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {tbl.summaryColumns
                        .filter((sc) => sc.action !== 'month_label')
                        .map((sc) => {
                          const overrideKey = `${tbl.id}:${sc.colIndex}`;
                          const isLockedExcluded =
                            sc.action === 'exclude_total';
                          const checked =
                            isLockedExcluded
                              ? false
                              : config.includeSalaryColumns[overrideKey] !== undefined
                              ? config.includeSalaryColumns[overrideKey]
                              : sc.action === 'extract_monthly_entry';

                          return (
                            <label
                              key={overrideKey}
                              className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs ${
                                isLockedExcluded
                                  ? 'border-border bg-muted/30 cursor-not-allowed opacity-80'
                                  : checked
                                  ? 'border-[#05A100]/40 bg-[#05A100]/5 cursor-pointer'
                                  : 'border-border bg-card cursor-pointer'
                              }`}
                            >
                              <Checkbox
                                checked={checked}
                                disabled={isLockedExcluded}
                                onCheckedChange={(c) => toggleSummaryCol(tbl.id, sc.colIndex, Boolean(c))}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-foreground">{sc.header}</span>
                                  {sc.action === 'extract_monthly_entry' && (
                                    <Badge variant="outline" className="text-[9px] py-0 border-[#05A100]/40 text-[#05A100]">
                                      Monthly Entries
                                    </Badge>
                                  )}
                                  {sc.action === 'exclude_total' && (
                                    <Badge variant="secondary" className="text-[9px] py-0">
                                      Always Excluded
                                    </Badge>
                                  )}
                                  {sc.action === 'exclude_duplicate_stream' && (
                                    <Badge variant="outline" className="text-[9px] py-0 border-amber-500/40 text-amber-600 dark:text-amber-400">
                                      Duplicate Stream
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-[11px] text-muted-foreground leading-snug">{sc.reason}</p>
                              </div>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* Column Mapping UI for included transaction tables */}
                {!isMatrix && isIncluded && (
                  <div className="space-y-2.5 pt-2 border-t border-border/50">
                    {isSummary && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>
                          This table was detected as summary totals. Leave it unchecked unless these rows are
                          genuine individual transactions — importing totals creates duplicate financial records.
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground flex-wrap">
                      <Columns3 className="h-3.5 w-3.5 text-primary" />
                      <span>Verify Column Mapping:</span>
                      {tbl.headers.some((h) => h.isMerged) && (
                        <Badge
                          variant="outline"
                          className="text-[10px] py-0 border-blue-500/40 text-blue-600 dark:text-blue-400 bg-blue-500/5"
                        >
                          Merged cells detected
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {tbl.headers.map((h) => {
                        const isMergedCol = Boolean(h.isMerged && h.mergeRange);
                        const mappedField = mapping[String(h.index)] || 'ignore';
                        return (
                          <div
                            key={h.index}
                            className={`p-2.5 rounded-lg border space-y-1.5 min-w-0 ${
                              isMergedCol
                                ? 'border-blue-500/35 bg-blue-500/[0.04]'
                                : 'border-border bg-muted/20'
                            }`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-xs font-semibold text-foreground truncate" title={h.label}>
                                  {h.label}
                                </p>
                                {isMergedCol && (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] py-0 px-1.5 font-mono border-blue-500/40 text-blue-600 dark:text-blue-400 shrink-0"
                                  >
                                    Merged {h.mergeRange}
                                  </Badge>
                                )}
                              </div>
                              <p
                                className="text-[10px] text-muted-foreground truncate"
                                title={h.sampleValues.join(', ')}
                              >
                                {h.sampleValues.length > 0
                                  ? `e.g. ${h.sampleValues.slice(0, 2).join(', ')}`
                                  : 'No samples'}
                              </p>
                            </div>
                            <Select
                              value={mappedField}
                              onValueChange={(v) => updateColumnMap(tbl.id, h.index, v as ImportMappableField)}
                            >
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {FIELD_OPTIONS.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {/* Category Mapping */}
      {parseData.detectedSpreadsheetCategories.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">Category Mapping</h3>
            <p className="text-xs text-muted-foreground">
              Map detected spreadsheet categories to existing M12 categories. New categories are never
              created automatically.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {parseData.detectedSpreadsheetCategories.map((rawCat) => {
              const autoMatch = typedCategories.find(
                (c) => c.name.trim().toLowerCase() === rawCat.trim().toLowerCase()
              );
              const mapped = config.categoryMappings[rawCat] || autoMatch?.name || '';
              return (
                <div
                  key={rawCat}
                  className="flex flex-col xsm:flex-row xsm:items-center gap-2 p-2.5 rounded-lg border border-border bg-muted/15"
                >
                  <span className="text-xs font-medium text-foreground xsm:w-36 truncate shrink-0" title={rawCat}>
                    {rawCat}
                  </span>
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <Select
                      value={mapped || '__default__'}
                      onValueChange={(v) =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          categoryMappings: {
                            ...prev.categoryMappings,
                            [rawCat]: v === '__default__' ? '' : v,
                          },
                        }))
                      }
                    >
                      <SelectTrigger className="h-8 text-xs flex-1 min-w-0">
                        <SelectValue placeholder="Use Default Category" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__default__" className="text-xs">
                          Use Default ({config.defaultCategory || 'Uncategorized'})
                        </SelectItem>
                        <SelectItem value="Uncategorized" className="text-xs">
                          Uncategorized
                        </SelectItem>
                        {typedCategories.map((c) => (
                          <SelectItem key={c.id} value={c.name} className="text-xs">
                            {c.name} {c.isEnabled === false ? '(Disabled)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!mapped && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        title={`Create "${rawCat}" category`}
                        onClick={() => {
                          setCreateCatForRaw(rawCat);
                          setCreateCatName(rawCat);
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-col-reverse xsm:flex-row xsm:items-center justify-between gap-2 pt-3 border-t border-border">
        <Button type="button" variant="outline" size="sm" onClick={onBack} disabled={analyzing}>
          Back to Upload
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onAnalyze}
          disabled={analyzing || config.selectedSheets.length === 0}
          className="gap-2"
        >
          {analyzing && <Loader2 className="h-4 w-4 animate-spin" />}
          {analyzing ? 'Detecting Duplicates...' : 'Analyze & Review Transactions'}
        </Button>
      </div>

      {/* Explicit Create Category Confirmation Dialog */}
      <Dialog open={Boolean(createCatForRaw)} onOpenChange={(o) => !o && setCreateCatForRaw(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create New {defaultType === 'income' ? 'Income' : 'Expense'} Category</DialogTitle>
            <DialogDescription className="text-xs">
              Confirm creating a new M12 category for &ldquo;{createCatForRaw}&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-xs">Category Name</Label>
            <Input
              value={createCatName}
              onChange={(e) => setCreateCatName(e.target.value)}
              className="h-9 text-sm"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCreateCatForRaw(null)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleConfirmCreateCategory} disabled={creatingCat}>
              {creatingCat && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Create Category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
