'use client';

import React, { useMemo, useState } from 'react';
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
import { DatePicker } from '@/components/ui/date-picker';
import { toast } from '@/components/ui/toast';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  History,
  Info,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  BankAccount,
  CreditCard,
  ImportCandidateRow,
  ImportDefaultType,
  ImportExcludedRow,
  PaymentChannel,
  PaymentMethod,
  TransactionCategory,
  formatCurrency,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';

type ReviewTab =
  | 'all'
  | 'new'
  | 'possible_duplicate'
  | 'exact_duplicate'
  | 'pending'
  | 'invalid'
  | 'excluded';

const PAGE_SIZE = 50;

const BANK_FUNDED_METHODS = new Set<PaymentMethod>([
  PaymentMethod.UPI,
  PaymentMethod.DEBIT_CARD,
  PaymentMethod.NET_BANKING,
  PaymentMethod.BANK_TRANSFER,
]);

interface ImportStepReviewProps {
  totalSpreadsheetRows: number;
  defaultType: ImportDefaultType;
  rows: ImportCandidateRow[];
  excludedSummaryRows: ImportExcludedRow[];
  categories: TransactionCategory[];
  accounts: BankAccount[];
  creditCards: CreditCard[];
  accountsLoading?: boolean;
  accountsError?: string | null;
  onRetryLoadAccounts?: () => void;
  onChangeRows: (updater: (prev: ImportCandidateRow[]) => ImportCandidateRow[]) => void;
  onBack: () => void;
  onContinue: () => void;
}

function revalidateRow(
  row: ImportCandidateRow,
  categories: TransactionCategory[]
): ImportCandidateRow {
  const errs: string[] = [];
  if (!row.title || !row.title.trim()) errs.push('Description / Title is missing');
  if (!row.date || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) errs.push('Transaction date is required (YYYY-MM-DD)');
  if (row.amount === null || !Number.isFinite(row.amount) || row.amount <= 0) {
    errs.push('Amount must be greater than zero');
  }

  let catValid = true;
  let catId = row.categoryId;
  if (row.category && row.category.toLowerCase() !== 'uncategorized') {
    const matched = categories.find(
      (c) => c.type === row.type && c.name.trim().toLowerCase() === row.category.trim().toLowerCase()
    );
    if (matched) {
      catId = matched.id;
    } else {
      catValid = false;
      errs.push(`Category "${row.category}" does not exist for ${row.type}`);
    }
  } else {
    catId = undefined;
  }

  const bankMethod = BANK_FUNDED_METHODS.has(row.paymentMethod);

  if (!row.isPastTransaction && bankMethod && !row.accountId) {
    errs.push('Select a bank account for normal bank-funded transaction');
  }
  if (!row.isPastTransaction && row.paymentMethod === PaymentMethod.CREDIT_CARD && !row.creditCardId) {
    errs.push('Select a credit card for normal credit card transaction');
  }

  const isPendingIncome = row.type === 'income' && row.paymentStatusClass === 'pending';
  const validationStatus = isPendingIncome ? 'pending' : errs.length > 0 ? 'invalid' : 'valid';

  return {
    ...row,
    categoryId: catId,
    categoryValid: catValid,
    validationErrors: errs,
    validationStatus,
    selected: validationStatus === 'valid' ? row.selected : false,
  };
}

export function ImportStepReview({
  totalSpreadsheetRows,
  defaultType,
  rows,
  excludedSummaryRows,
  categories,
  accounts,
  creditCards,
  accountsLoading = false,
  accountsError = null,
  onRetryLoadAccounts,
  onChangeRows,
  onBack,
  onContinue,
}: ImportStepReviewProps) {
  const [activeTab, setActiveTab] = useState<ReviewTab>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [bulkCategory, setBulkCategory] = useState('');
  const [editingRow, setEditingRow] = useState<ImportCandidateRow | null>(null);
  const [editLastBankAccountId, setEditLastBankAccountId] = useState<string>('');
  const [editLastCreditCardId, setEditLastCreditCardId] = useState<string>('');
  const [editWasPendingIncome, setEditWasPendingIncome] = useState(false);
  const [editOriginalPendingLabel, setEditOriginalPendingLabel] = useState<string>('Pending');
  const [editFormError, setEditFormError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [inspectingDupRow, setInspectingDupRow] = useState<ImportCandidateRow | null>(null);

  const openEditDialog = (row: ImportCandidateRow) => {
    setEditingRow({ ...row });
    setEditLastBankAccountId(row.accountId || '');
    setEditLastCreditCardId(row.creditCardId || '');
    setEditWasPendingIncome(row.type === 'income' && row.paymentStatusClass === 'pending');
    setEditOriginalPendingLabel(row.paymentStatusRaw || 'Pending');
    setEditFormError(null);
  };

  const closeEditDialog = () => {
    setEditingRow(null);
    setEditFormError(null);
  };

  const accountNameMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, `${a.accountName} (${a.bankName})`])),
    [accounts]
  );
  const cardNameMap = useMemo(
    () => new Map(creditCards.map((c) => [c.id, `${c.cardNickname} (${c.issuingBank})`])),
    [creditCards]
  );

  // Dynamic live summary computed strictly from approved/analyzed records (never mixes excluded summary totals!)
  const summary = useMemo(() => {
    let newCount = 0;
    let possibleDupCount = 0;
    let exactDupCount = 0;
    let pendingCount = 0;
    let invalidCount = 0;
    let excludedByUserCount = 0;
    let selectedCount = 0;
    let selectedPastCount = 0;
    let selectedNormalCount = 0;
    let selectedTotalCents = 0;

    for (const r of rows) {
      if (r.excludedByUser) {
        excludedByUserCount++;
      }
      if (r.validationStatus === 'invalid') invalidCount++;
      else if (r.validationStatus === 'pending') pendingCount++;

      if (r.duplicateStatus === 'exact_duplicate' && r.duplicateOverride === 'none') exactDupCount++;
      else if (r.duplicateStatus === 'possible_duplicate' && r.duplicateOverride === 'none') possibleDupCount++;
      else if (r.validationStatus === 'valid' && !r.excludedByUser) newCount++;

      if (r.selected && !r.excludedByUser && r.validationStatus === 'valid') {
        selectedCount++;
        if (r.isPastTransaction) selectedPastCount++;
        else selectedNormalCount++;
        selectedTotalCents += Math.round((r.amount || 0) * 100);
      }
    }

    const excludedSummaryCents = excludedSummaryRows.reduce(
      (sum, s) => sum + Math.round(Math.abs(s.amount || 0) * 100),
      0
    );

    return {
      newCount,
      possibleDupCount,
      exactDupCount,
      pendingCount,
      invalidCount,
      excludedByUserCount,
      selectedCount,
      selectedPastCount,
      selectedNormalCount,
      selectedTotal: Math.round(selectedTotalCents) / 100,
      excludedSummaryTotal: Math.round(excludedSummaryCents) / 100,
    };
  }, [rows, excludedSummaryRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeTab === 'new' && (r.validationStatus !== 'valid' || r.excludedByUser || (r.duplicateStatus !== 'new' && r.duplicateOverride === 'none'))) {
        return false;
      }
      if (activeTab === 'possible_duplicate' && !(r.duplicateStatus === 'possible_duplicate')) {
        return false;
      }
      if (activeTab === 'exact_duplicate' && !(r.duplicateStatus === 'exact_duplicate')) {
        return false;
      }
      if (activeTab === 'pending' && r.validationStatus !== 'pending') {
        return false;
      }
      if (activeTab === 'invalid' && r.validationStatus !== 'invalid') {
        return false;
      }
      if (activeTab === 'excluded' && !r.excludedByUser) {
        return false;
      }
      if (q) {
        const hay = `${r.title} ${r.category} ${r.date || ''} ${r.sheetName} ${r.merchantOrRecipient || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, activeTab, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  // Bulk Actions
  const handleSelectAllEligible = () => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (r.excludedByUser || r.validationStatus !== 'valid') return r;
        if (r.duplicateStatus === 'exact_duplicate' && r.duplicateOverride === 'none') return r;
        return { ...r, selected: true };
      })
    );
  };

  const handleDeselectAll = () => {
    onChangeRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const handleBulkPast = (isPast: boolean) => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (!r.selected) return r;
        return revalidateRow({ ...r, isPastTransaction: isPast }, categories);
      })
    );
    toast.success(`Marked selected transactions as ${isPast ? 'Past Transactions' : 'Normal Transactions'}`);
  };

  const handleBulkCategory = (catName: string) => {
    if (!catName) return;
    setBulkCategory('');
    onChangeRows((prev) =>
      prev.map((r) => {
        if (!r.selected) return r;
        return revalidateRow({ ...r, category: catName }, categories);
      })
    );
    toast.success(`Assigned "${catName}" to selected transactions`);
  };

  const handleBulkExclude = (exclude: boolean) => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (exclude) {
          if (!r.selected) return r;
          return { ...r, excludedByUser: true, selected: false };
        }
        // Include back when on Excluded tab
        if (r.excludedByUser && r.validationStatus === 'valid') {
          return { ...r, excludedByUser: false, selected: r.duplicateStatus === 'new' };
        }
        return r;
      })
    );
  };

  const toggleRowSelected = (rowKey: string, nextVal: boolean) => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        if (nextVal && (r.validationStatus !== 'valid' || r.excludedByUser)) return r;
        return { ...r, selected: nextVal };
      })
    );
  };

  const toggleRowPast = (rowKey: string, nextVal: boolean) => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        return revalidateRow({ ...r, isPastTransaction: nextVal }, categories);
      })
    );
  };

  const handleDuplicateDecision = (
    rowKey: string,
    decision: 'exclude' | 'import_anyway' | 'not_duplicate'
  ) => {
    onChangeRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        if (decision === 'exclude') {
          return { ...r, excludedByUser: true, selected: false, duplicateOverride: 'none' };
        }
        return {
          ...r,
          excludedByUser: false,
          duplicateOverride: decision,
          selected: r.validationStatus === 'valid',
        };
      })
    );
    setInspectingDupRow(null);
  };

  const handleSaveEditedRow = async () => {
    if (!editingRow) return;
    setEditFormError(null);

    const isPendingStill = editingRow.type === 'income' && editingRow.paymentStatusClass === 'pending';
    const revalidated = revalidateRow(editingRow, categories);

    // Block saving an invalid normal transaction when required account/card or date/amount is missing
    if (!isPendingStill) {
      if (!revalidated.title.trim()) {
        setEditFormError('Description is required.');
        return;
      }
      if (!revalidated.date || !/^\d{4}-\d{2}-\d{2}$/.test(revalidated.date)) {
        setEditFormError('Please select a valid transaction date.');
        return;
      }
      if (revalidated.amount === null || !Number.isFinite(revalidated.amount) || revalidated.amount <= 0) {
        setEditFormError('Amount must be greater than zero.');
        return;
      }
      if (!revalidated.isPastTransaction && BANK_FUNDED_METHODS.has(revalidated.paymentMethod) && !revalidated.accountId) {
        setEditFormError('Please select a bank account for this normal transaction, or mark it as a Past Transaction.');
        return;
      }
      if (!revalidated.isPastTransaction && revalidated.paymentMethod === PaymentMethod.CREDIT_CARD && !revalidated.creditCardId) {
        setEditFormError('Please select a credit card for this normal transaction, or mark it as a Past Transaction.');
        return;
      }
    }

    setSavingEdit(true);
    try {

      // Re-run server duplicate detection when date/amount/title/category changed
      if (revalidated.date && revalidated.amount && revalidated.title) {
        const res = await authFetch(`${getApiUrl()}/api/v1/imports/check-duplicates`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rows: [
              {
                rowKey: revalidated.rowKey,
                type: revalidated.type,
                date: revalidated.date,
                title: revalidated.title,
                amount: revalidated.amount,
                category: revalidated.category,
                accountId: revalidated.accountId || null,
                isMonthlySalaryEntry: revalidated.isMonthlySalaryEntry,
              },
            ],
          }),
        });
        if (res.ok) {
          const json = await res.json();
          const dupResult = json.data?.results?.[0];
          if (dupResult) {
            revalidated.duplicateStatus = dupResult.duplicateStatus;
            revalidated.duplicateMatch = dupResult.duplicateMatch;
            revalidated.fingerprint = dupResult.fingerprint || revalidated.fingerprint;
            if (dupResult.duplicateStatus === 'new') {
              revalidated.duplicateOverride = 'none';
            }
          }
        }
      }

      // Auto-select valid edited row if not excluded and not an unreviewed exact duplicate
      if (
        revalidated.validationStatus === 'valid' &&
        !revalidated.excludedByUser &&
        (revalidated.duplicateStatus === 'new' || revalidated.duplicateOverride !== 'none')
      ) {
        revalidated.selected = true;
      }

      onChangeRows((prev) => prev.map((r) => (r.rowKey === revalidated.rowKey ? revalidated : r)));
      closeEditDialog();
      toast.success('Transaction updated and re-validated');
    } catch {
      toast.error('Failed to re-check duplicates');
    } finally {
      setSavingEdit(false);
    }
  };

  const typedCats = categories.filter((c) => c.type === (editingRow?.type || defaultType));
  const bulkCats = categories.filter((c) => c.type === defaultType);

  const tabs: Array<{ id: ReviewTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: rows.length },
    { id: 'new', label: 'New', count: summary.newCount },
    { id: 'possible_duplicate', label: 'Possible Dup', count: summary.possibleDupCount },
    { id: 'exact_duplicate', label: 'Exact Dup', count: summary.exactDupCount },
    { id: 'pending', label: 'Pending', count: summary.pendingCount },
    { id: 'invalid', label: 'Invalid', count: summary.invalidCount },
    { id: 'excluded', label: 'Excluded', count: summary.excludedByUserCount + excludedSummaryRows.length },
  ];

  const getAccountLabel = (r: ImportCandidateRow) => {
    if (r.creditCardId) {
      return cardNameMap.get(r.creditCardId) || (accountsLoading ? 'Loading...' : 'Credit Card');
    }
    if (r.accountId) {
      return accountNameMap.get(r.accountId) || (accountsLoading ? 'Loading...' : 'Bank Account');
    }
    if (r.paymentMethod === PaymentMethod.CASH) return 'Cash in Hand';
    if (BANK_FUNDED_METHODS.has(r.paymentMethod)) {
      return r.isPastTransaction
        ? `${r.paymentMethod.replace(/_/g, ' ')} (Historical)`
        : `${r.paymentMethod.replace(/_/g, ' ')} — Account required`;
    }
    return r.paymentMethod === PaymentMethod.OTHER ? 'Unspecified' : r.paymentMethod.replace(/_/g, ' ');
  };

  return (
    <div className="space-y-4">
      {/* Review Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="rounded-xl border border-border bg-card p-2.5">
          <span className="text-[10px] text-muted-foreground block uppercase tracking-wider">Rows / Detected</span>
          <span className="text-sm font-bold font-mono text-foreground">
            {totalSpreadsheetRows} / {rows.length}
          </span>
        </div>
        <div className="rounded-xl border border-border bg-muted/20 p-2.5">
          <span className="text-[10px] text-muted-foreground block uppercase tracking-wider">Summaries Excluded</span>
          <span className="text-sm font-bold font-mono text-foreground">
            {excludedSummaryRows.length}
          </span>
          {summary.excludedSummaryTotal > 0 && (
            <span className="text-[10px] text-muted-foreground block font-mono truncate">
              ({formatCurrency(summary.excludedSummaryTotal)} ignored)
            </span>
          )}
        </div>
        <div className="rounded-xl border border-[#05A100]/30 bg-[#05A100]/5 p-2.5">
          <span className="text-[10px] text-[#05A100] block uppercase tracking-wider font-semibold">Selected</span>
          <span className="text-sm font-bold font-mono text-[#05A100]">
            {summary.selectedCount} txn{summary.selectedCount !== 1 ? 's' : ''}
          </span>
          <span className="text-[10px] text-foreground block font-mono truncate font-semibold">
            {formatCurrency(summary.selectedTotal)}
          </span>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5">
          <span className="text-[10px] text-amber-700 dark:text-amber-400 block uppercase tracking-wider">Past / Normal</span>
          <span className="text-sm font-bold font-mono text-foreground">
            {summary.selectedPastCount} / {summary.selectedNormalCount}
          </span>
        </div>
        <div className="rounded-xl border border-orange-500/30 bg-orange-500/5 p-2.5">
          <span className="text-[10px] text-orange-600 dark:text-orange-400 block uppercase tracking-wider">Duplicates</span>
          <span className="text-sm font-bold font-mono text-foreground">
            {summary.exactDupCount} exact • {summary.possibleDupCount} poss.
          </span>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5">
          <span className="text-[10px] text-rose-600 dark:text-rose-400 block uppercase tracking-wider">Pending / Invalid</span>
          <span className="text-sm font-bold font-mono text-foreground">
            {summary.pendingCount} / {summary.invalidCount}
          </span>
        </div>
      </div>

      {/* Tabs (scrollable on tiny screens without page overflow) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                setPage(1);
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted/40'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`px-1.5 py-0 rounded text-[10px] font-mono ${
                  active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Bulk Actions */}
      <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search description, category, date, sheet..."
              className="h-8 pl-8 text-xs bg-card"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <Button type="button" variant="outline" size="sm" className="h-8 text-[11px]" onClick={handleSelectAllEligible}>
              Select Eligible
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8 text-[11px]" onClick={handleDeselectAll}>
              Deselect All
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] gap-1 border-amber-500/40 text-amber-700 dark:text-amber-400"
            onClick={() => handleBulkPast(true)}
            disabled={summary.selectedCount === 0}
          >
            <History className="h-3 w-3" /> Mark Selected Past
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] gap-1"
            onClick={() => handleBulkPast(false)}
            disabled={summary.selectedCount === 0}
          >
            <Wallet className="h-3 w-3" /> Mark Selected Normal
          </Button>
          <Select
            value={bulkCategory || undefined}
            onValueChange={handleBulkCategory}
            disabled={summary.selectedCount === 0}
          >
            <SelectTrigger className="h-7 w-40 text-[11px] bg-card">
              <SelectValue placeholder="Assign category..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Uncategorized" className="text-xs">
                Uncategorized
              </SelectItem>
              {bulkCats.map((c) => (
                <SelectItem key={c.id} value={c.name} className="text-xs">
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px] gap-1 text-destructive"
            onClick={() => handleBulkExclude(true)}
            disabled={summary.selectedCount === 0}
          >
            <Ban className="h-3 w-3" /> Exclude Selected
          </Button>
          {activeTab === 'excluded' && summary.excludedByUserCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-[11px] gap-1"
              onClick={() => handleBulkExclude(false)}
            >
              <RotateCcw className="h-3 w-3" /> Restore Valid
            </Button>
          )}
        </div>
      </div>

      {/* Desktop Review Table */}
      <div className="hidden md:block rounded-xl border border-border overflow-x-auto bg-card">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b border-border text-muted-foreground">
            <tr>
              <th className="py-2.5 px-2.5 text-left w-9">Sel</th>
              <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Date</th>
              <th className="py-2.5 px-2.5 text-left min-w-[180px]">Description</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Amount</th>
              <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Category</th>
              <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Method / Acct</th>
              <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Past Txn</th>
              <th className="py-2.5 px-2.5 text-left whitespace-nowrap">Status / Dup</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {pagedRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-muted-foreground">
                  {activeTab === 'excluded' && excludedSummaryRows.length > 0
                    ? 'No user-excluded rows. See Excluded Summary Rows below.'
                    : 'No transactions match this filter.'}
                </td>
              </tr>
            ) : (
              pagedRows.map((r) => {
                const canSelect = r.validationStatus === 'valid' && !r.excludedByUser;
                const isDup = r.duplicateStatus !== 'new';
                return (
                  <tr
                    key={r.rowKey}
                    className={`hover:bg-muted/20 transition-colors ${
                      r.excludedByUser
                        ? 'opacity-55 bg-muted/10'
                        : r.validationStatus === 'invalid'
                        ? 'bg-rose-500/[0.03]'
                        : r.validationStatus === 'pending'
                        ? 'bg-amber-500/[0.04]'
                        : ''
                    }`}
                  >
                    <td className="py-2.5 px-2.5 align-top">
                      <Checkbox
                        checked={r.selected}
                        disabled={!canSelect}
                        onCheckedChange={(c) => toggleRowSelected(r.rowKey, Boolean(c))}
                        aria-label={`Select ${r.title}`}
                      />
                    </td>
                    <td className="py-2.5 px-2.5 align-top whitespace-nowrap">
                      <div className="font-mono text-foreground">{r.date || '—'}</div>
                      {r.isSuggestedDate && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-0.5" title={r.suggestedDateReason}>
                          <Info className="h-2.5 w-2.5" /> Inferred
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 align-top">
                      <div className="font-semibold text-foreground break-words max-w-[260px]">
                        {r.title || <span className="text-destructive italic">Missing description</span>}
                      </div>
                      <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span>{r.sheetName} #{r.rowNumber}</span>
                        {r.isMonthlySalaryEntry && (
                          <Badge variant="outline" className="text-[9px] py-0 border-blue-500/40 text-blue-600 dark:text-blue-400">
                            Monthly Salary
                          </Badge>
                        )}
                        {r.paymentStatusRaw && (
                          <Badge variant="outline" className="text-[9px] py-0">
                            {r.paymentStatusRaw}
                          </Badge>
                        )}
                      </div>
                      {r.validationErrors.length > 0 && (
                        <p className="text-[10px] text-destructive mt-0.5">{r.validationErrors[0]}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 align-top text-right font-mono font-semibold whitespace-nowrap">
                      <span className={r.type === 'income' ? 'text-[#05A100]' : 'text-rose-600 dark:text-[#CC0000]'}>
                        {r.amount !== null ? formatCurrency(r.amount) : '—'}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 align-top whitespace-nowrap">
                      <Badge
                        variant={r.categoryValid ? 'outline' : 'destructive'}
                        className="text-[10px] font-normal"
                      >
                        {r.category || 'Uncategorized'}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-2.5 align-top whitespace-nowrap text-muted-foreground">
                      {getAccountLabel(r)}
                    </td>
                    <td className="py-2.5 px-2.5 align-top text-center">
                      <div className="flex justify-center">
                        <Checkbox
                          checked={r.isPastTransaction}
                          onCheckedChange={(c) => toggleRowPast(r.rowKey, Boolean(c))}
                          aria-label={`Mark ${r.title} as past transaction`}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 align-top whitespace-nowrap">
                      <div className="flex flex-col gap-1 items-start">
                        {r.excludedByUser ? (
                          <Badge variant="secondary" className="text-[10px]">Excluded</Badge>
                        ) : r.validationStatus === 'invalid' ? (
                          <Badge variant="destructive" className="text-[10px] gap-1">
                            <AlertTriangle className="h-2.5 w-2.5" /> Invalid
                          </Badge>
                        ) : r.validationStatus === 'pending' ? (
                          <Badge className="text-[10px] gap-1 bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/15">
                            <Clock className="h-2.5 w-2.5" /> Pending
                          </Badge>
                        ) : isDup && r.duplicateOverride === 'none' ? (
                          <button
                            type="button"
                            onClick={() => setInspectingDupRow(r)}
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                              r.duplicateStatus === 'exact_duplicate'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                : 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30'
                            }`}
                          >
                            <Copy className="h-2.5 w-2.5" />
                            {r.duplicateStatus === 'exact_duplicate' ? 'Exact Dup' : 'Possible Dup'}
                          </button>
                        ) : isDup && r.duplicateOverride !== 'none' ? (
                          <Badge variant="outline" className="text-[10px] border-blue-500/40 text-blue-600 dark:text-blue-400">
                            {r.duplicateOverride === 'import_anyway' ? 'Import Anyway' : 'Not Duplicate'}
                          </Badge>
                        ) : (
                          <Badge className="text-[10px] gap-1 bg-[#05A100]/15 text-[#05A100] border border-[#05A100]/30 hover:bg-[#05A100]/15">
                            <Sparkles className="h-2.5 w-2.5" /> New
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Edit row"
                          onClick={() => openEditDialog(r)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={r.excludedByUser ? 'Restore row' : 'Exclude row'}
                          onClick={() =>
                            onChangeRows((prev) =>
                              prev.map((item) =>
                                item.rowKey === r.rowKey
                                  ? {
                                      ...item,
                                      excludedByUser: !item.excludedByUser,
                                      selected: item.excludedByUser
                                        ? item.validationStatus === 'valid' && item.duplicateStatus === 'new'
                                        : false,
                                    }
                                  : item
                              )
                            )
                          }
                        >
                          {r.excludedByUser ? (
                            <RotateCcw className="h-3.5 w-3.5 text-primary" />
                          ) : (
                            <Ban className="h-3.5 w-3.5 text-muted-foreground" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Transaction Cards */}
      <div className="md:hidden space-y-2.5">
        {pagedRows.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
            {activeTab === 'excluded' && excludedSummaryRows.length > 0
              ? 'No user-excluded rows. See Excluded Summary Rows below.'
              : 'No transactions match this filter.'}
          </div>
        ) : (
          pagedRows.map((r) => {
            const canSelect = r.validationStatus === 'valid' && !r.excludedByUser;
            const isDup = r.duplicateStatus !== 'new';
            return (
              <div
                key={r.rowKey}
                className={`rounded-xl border p-3 space-y-2.5 text-xs ${
                  r.excludedByUser
                    ? 'border-border bg-muted/15 opacity-60'
                    : r.validationStatus === 'invalid'
                    ? 'border-rose-500/40 bg-rose-500/[0.03]'
                    : r.validationStatus === 'pending'
                    ? 'border-amber-500/40 bg-amber-500/[0.04]'
                    : 'border-border bg-card'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <Checkbox
                    checked={r.selected}
                    disabled={!canSelect}
                    onCheckedChange={(c) => toggleRowSelected(r.rowKey, Boolean(c))}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-foreground break-words leading-snug">
                        {r.title || 'Missing description'}
                      </span>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          r.type === 'income' ? 'text-[#05A100]' : 'text-rose-600 dark:text-[#CC0000]'
                        }`}
                      >
                        {r.amount !== null ? formatCurrency(r.amount) : '—'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
                      <span className="font-mono">{r.date || 'No date'}</span>
                      {r.isSuggestedDate && (
                        <span className="text-[10px] text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5">
                          <Info className="h-2.5 w-2.5" /> Inferred
                        </span>
                      )}
                      <span>•</span>
                      <span>{r.category || 'Uncategorized'}</span>
                      <span>•</span>
                      <span className="capitalize">{getAccountLabel(r)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      {r.isMonthlySalaryEntry && (
                        <Badge variant="outline" className="text-[9px] py-0 border-blue-500/40 text-blue-600 dark:text-blue-400">
                          Monthly Salary
                        </Badge>
                      )}
                      {r.paymentStatusRaw && (
                        <Badge variant="outline" className="text-[9px] py-0">
                          {r.paymentStatusRaw}
                        </Badge>
                      )}
                      {r.excludedByUser ? (
                        <Badge variant="secondary" className="text-[9px] py-0">Excluded</Badge>
                      ) : r.validationStatus === 'invalid' ? (
                        <Badge variant="destructive" className="text-[9px] py-0">Invalid</Badge>
                      ) : r.validationStatus === 'pending' ? (
                        <Badge className="text-[9px] py-0 bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/15">
                          Pending
                        </Badge>
                      ) : null}
                    </div>
                    {r.validationErrors.length > 0 && (
                      <p className="text-[11px] text-destructive">{r.validationErrors[0]}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <Checkbox
                      checked={r.isPastTransaction}
                      onCheckedChange={(c) => toggleRowPast(r.rowKey, Boolean(c))}
                    />
                    <span>Past Transaction</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {isDup && r.duplicateOverride === 'none' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-[10px] border-orange-500/40 text-orange-600 dark:text-orange-400"
                        onClick={() => setInspectingDupRow(r)}
                      >
                        Inspect Dup
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[10px]"
                      onClick={() => openEditDialog(r)}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {safePage} of {totalPages} ({filteredRows.length} rows)
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Excluded Summary Rows Breakdown (shown on Excluded tab) */}
      {activeTab === 'excluded' && excludedSummaryRows.length > 0 && (
        <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h4 className="text-xs font-semibold text-foreground">
              Automatically Excluded Summary / Total Rows ({excludedSummaryRows.length})
            </h4>
            <span className="text-[11px] font-mono text-muted-foreground">
              Excluded from import &amp; duplicate detection
            </span>
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {excludedSummaryRows.map((s) => (
              <div
                key={s.rowKey}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2 rounded-lg border border-border/60 bg-card text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-medium text-foreground">{s.rawSummary}</span>
                  <span className="text-muted-foreground ml-1.5">
                    ({s.sheetName} #{s.rowNumber})
                  </span>
                  <p className="text-muted-foreground">{s.reason}</p>
                </div>
                {s.amount !== null && s.amount !== undefined && (
                  <span className="font-mono text-muted-foreground shrink-0">
                    {formatCurrency(s.amount)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer Navigation */}
      <div className="flex flex-col-reverse xsm:flex-row xsm:items-center justify-between gap-2 pt-3 border-t border-border">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          Back to Mapping
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onContinue}
          disabled={summary.selectedCount === 0}
          className="gap-1.5"
        >
          <CheckCircle2 className="h-4 w-4" />
          Review Confirmation ({summary.selectedCount})
        </Button>
      </div>

      {/* Inline Row Edit Dialog */}
      <Dialog open={Boolean(editingRow)} onOpenChange={(o) => !o && closeEditDialog()}>
        <DialogContent className="max-w-md w-[calc(100%-1.5rem)] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base">Edit Imported Transaction</DialogTitle>
            <DialogDescription className="text-xs">
              Changes immediately update validation and re-check for duplicates.
            </DialogDescription>
          </DialogHeader>
          {editingRow && (
            <div className="space-y-3 py-1 text-xs">
              {editFormError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-[11px] text-destructive flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{editFormError}</span>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs">Description</Label>
                <Input
                  value={editingRow.title}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditFormError(null);
                    setEditingRow((prev) => (prev ? { ...prev, title: val } : prev));
                  }}
                  className="h-9 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 xsm:grid-cols-2 gap-3">
                <div className="space-y-1 min-w-0">
                  <Label className="text-xs">Transaction Date</Label>
                  <DatePicker
                    value={editingRow.date || ''}
                    onChange={(nextDate) => {
                      setEditFormError(null);
                      setEditingRow((prev) =>
                        prev ? { ...prev, date: nextDate || null, isSuggestedDate: false } : prev
                      );
                    }}
                    allowClear={false}
                    placeholder="Select transaction date"
                  />
                </div>
                <div className="space-y-1 min-w-0">
                  <Label className="text-xs">Amount (₹)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={editingRow.amount ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setEditFormError(null);
                      setEditingRow((prev) =>
                        prev
                          ? {
                              ...prev,
                              amount: raw ? parseFloat(raw) : null,
                            }
                          : prev
                      );
                    }}
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>

              {editingRow.isSuggestedDate && editingRow.suggestedDateReason && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{editingRow.suggestedDateReason}</span>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select
                  value={editingRow.category || 'Uncategorized'}
                  onValueChange={(v) =>
                    setEditingRow((prev) => (prev ? { ...prev, category: v } : prev))
                  }
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Uncategorized" className="text-xs">
                      Uncategorized
                    </SelectItem>
                    {typedCats.map((c) => (
                      <SelectItem key={c.id} value={c.name} className="text-xs">
                        {c.name} {c.isEnabled === false ? '(Disabled)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 xsm:grid-cols-2 gap-3">
                <div className="space-y-1 min-w-0">
                  <Label className="text-xs">Payment Method</Label>
                  <Select
                    value={editingRow.paymentMethod}
                    onValueChange={(v) => {
                      const method = v as PaymentMethod;
                      setEditFormError(null);
                      const rememberedBankId = editingRow.accountId || editLastBankAccountId;
                      const rememberedCardId = editingRow.creditCardId || editLastCreditCardId;
                      if (editingRow.accountId) setEditLastBankAccountId(editingRow.accountId);
                      if (editingRow.creditCardId) setEditLastCreditCardId(editingRow.creditCardId);

                      setEditingRow((prev) => {
                        if (!prev) return prev;
                        const nextChannel =
                          method === PaymentMethod.CASH || method === PaymentMethod.OTHER
                            ? PaymentChannel.OFFLINE
                            : PaymentChannel.ONLINE;

                        if (BANK_FUNDED_METHODS.has(method)) {
                          const candidateId = prev.accountId || rememberedBankId;
                          const isCompatible =
                            Boolean(candidateId) &&
                            (accountsLoading || accounts.some((a) => a.id === candidateId));
                          return {
                            ...prev,
                            paymentMethod: method,
                            paymentChannel: nextChannel,
                            accountId: isCompatible ? candidateId : undefined,
                            creditCardId: undefined,
                          };
                        }

                        if (method === PaymentMethod.CREDIT_CARD) {
                          const candidateCardId = prev.creditCardId || rememberedCardId;
                          const isCompatible =
                            Boolean(candidateCardId) &&
                            (accountsLoading || creditCards.some((c) => c.id === candidateCardId));
                          return {
                            ...prev,
                            paymentMethod: method,
                            paymentChannel: nextChannel,
                            accountId: undefined,
                            creditCardId: isCompatible ? candidateCardId : undefined,
                          };
                        }

                        return {
                          ...prev,
                          paymentMethod: method,
                          paymentChannel: nextChannel,
                          accountId: undefined,
                          creditCardId: undefined,
                        };
                      });
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PaymentMethod.OTHER} className="text-xs">Unspecified</SelectItem>
                      <SelectItem value={PaymentMethod.BANK_TRANSFER} className="text-xs">Bank Transfer</SelectItem>
                      <SelectItem value={PaymentMethod.UPI} className="text-xs">UPI</SelectItem>
                      <SelectItem value={PaymentMethod.NET_BANKING} className="text-xs">Net Banking</SelectItem>
                      <SelectItem value={PaymentMethod.DEBIT_CARD} className="text-xs">Debit Card</SelectItem>
                      <SelectItem value={PaymentMethod.CASH} className="text-xs">Cash in Hand</SelectItem>
                      {editingRow.type === 'expense' && (
                        <SelectItem value={PaymentMethod.CREDIT_CARD} className="text-xs">Credit Card</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {BANK_FUNDED_METHODS.has(editingRow.paymentMethod) && (
                  <div className="space-y-1 min-w-0">
                    <Label className="text-xs">
                      Bank Account {!editingRow.isPastTransaction && <span className="text-destructive">*</span>}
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
                      <div className="min-h-9 px-2.5 py-1.5 rounded-md border border-dashed border-amber-500/40 bg-amber-500/5 flex items-center text-[11px] text-amber-700 dark:text-amber-400">
                        No active bank accounts found. Add one in Accounts or keep Past Transaction checked.
                      </div>
                    ) : (
                      <Select
                        value={
                          editingRow.isPastTransaction
                            ? editingRow.accountId || '__none__'
                            : editingRow.accountId || ''
                        }
                        onValueChange={(v) => {
                          const nextId = v === '__none__' ? undefined : v;
                          setEditFormError(null);
                          if (nextId) setEditLastBankAccountId(nextId);
                          setEditingRow((prev) => (prev ? { ...prev, accountId: nextId } : prev));
                        }}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue placeholder="Select bank account" />
                        </SelectTrigger>
                        <SelectContent>
                          {editingRow.isPastTransaction && (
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
                  </div>
                )}

                {editingRow.paymentMethod === PaymentMethod.CREDIT_CARD && (
                  <div className="space-y-1 min-w-0">
                    <Label className="text-xs">
                      Credit Card {!editingRow.isPastTransaction && <span className="text-destructive">*</span>}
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
                      <div className="min-h-9 px-2.5 py-1.5 rounded-md border border-dashed border-amber-500/40 bg-amber-500/5 flex items-center text-[11px] text-amber-700 dark:text-amber-400">
                        No active credit cards found. Add one in Cards or keep Past Transaction checked.
                      </div>
                    ) : (
                      <Select
                        value={
                          editingRow.isPastTransaction
                            ? editingRow.creditCardId || '__none__'
                            : editingRow.creditCardId || ''
                        }
                        onValueChange={(v) => {
                          const nextCardId = v === '__none__' ? undefined : v;
                          setEditFormError(null);
                          if (nextCardId) setEditLastCreditCardId(nextCardId);
                          setEditingRow((prev) => (prev ? { ...prev, creditCardId: nextCardId } : prev));
                        }}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue placeholder="Select credit card" />
                        </SelectTrigger>
                        <SelectContent>
                          {editingRow.isPastTransaction && (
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
                )}

                {editingRow.paymentMethod === PaymentMethod.CASH && (
                  <div className="space-y-1 min-w-0">
                    <Label className="text-xs">Account Reference</Label>
                    <div className="h-9 px-3 rounded-md border border-dashed border-border flex items-center text-[11px] text-muted-foreground">
                      Personal Cash in Hand
                    </div>
                  </div>
                )}
              </div>

              {editWasPendingIncome && (
                <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 cursor-pointer">
                  <Checkbox
                    checked={editingRow.paymentStatusClass === 'received'}
                    onCheckedChange={(c) =>
                      setEditingRow((prev) =>
                        prev
                          ? {
                              ...prev,
                              paymentStatusClass: c ? 'received' : 'pending',
                              paymentStatusRaw: c ? 'Received (Confirmed)' : editOriginalPendingLabel,
                            }
                          : prev
                      )
                    }
                  />
                  <span className="text-[11px] leading-snug">
                    Confirm this pending income has actually been received (enables importing as income; amount must be &gt; 0).
                  </span>
                </label>
              )}

              <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border bg-muted/20 cursor-pointer">
                <Checkbox
                  className="mt-0.5"
                  checked={editingRow.isPastTransaction}
                  onCheckedChange={(c) => {
                    const isPast = Boolean(c);
                    setEditFormError(null);
                    setEditingRow((prev) => {
                      if (!prev) return prev;
                      if (!isPast) {
                        if (
                          BANK_FUNDED_METHODS.has(prev.paymentMethod) &&
                          !prev.accountId &&
                          editLastBankAccountId &&
                          (accountsLoading || accounts.some((a) => a.id === editLastBankAccountId))
                        ) {
                          return { ...prev, isPastTransaction: false, accountId: editLastBankAccountId };
                        }
                        if (
                          prev.paymentMethod === PaymentMethod.CREDIT_CARD &&
                          !prev.creditCardId &&
                          editLastCreditCardId &&
                          (accountsLoading || creditCards.some((card) => card.id === editLastCreditCardId))
                        ) {
                          return { ...prev, isPastTransaction: false, creditCardId: editLastCreditCardId };
                        }
                      }
                      // Preserve existing accountId, creditCardId, and paymentMethod when checking OR unchecking!
                      return { ...prev, isPastTransaction: isPast };
                    });
                  }}
                />
                <div className="space-y-0.5">
                  <span className="text-xs font-medium block">
                    Mark as Past Transaction (does not change current balance)
                  </span>
                  <span className="text-[10px] text-muted-foreground block">
                    Keeps your selected payment method and account reference for history without altering current balance.
                  </span>
                </div>
              </label>
            </div>
          )}
          <DialogFooter className="flex-col-reverse xsm:flex-row gap-2">
            <Button type="button" variant="outline" size="sm" onClick={closeEditDialog}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={handleSaveEditedRow} disabled={savingEdit}>
              {savingEdit && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Duplicate Inspection Dialog */}
      <Dialog open={Boolean(inspectingDupRow)} onOpenChange={(o) => !o && setInspectingDupRow(null)}>
        <DialogContent className="max-w-lg w-[calc(100%-1.5rem)] max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <Copy className="h-4 w-4 text-orange-500" />
              {inspectingDupRow?.duplicateStatus === 'exact_duplicate'
                ? 'Exact Duplicate Detected'
                : 'Possible Duplicate Detected'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Existing M12 transactions are never modified or deleted during duplicate detection.
            </DialogDescription>
          </DialogHeader>
          {inspectingDupRow && inspectingDupRow.duplicateMatch && (
            <div className="space-y-3 text-xs">
              <div className="p-2.5 rounded-lg bg-orange-500/10 border border-orange-500/30 text-orange-700 dark:text-orange-300">
                <span className="font-semibold">Match reason:</span>{' '}
                {inspectingDupRow.duplicateMatch.matchReason} (
                {inspectingDupRow.duplicateMatch.similarityScore}% match)
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-border p-3 space-y-1 bg-muted/20">
                  <Badge variant="outline" className="text-[10px]">Incoming Spreadsheet Row</Badge>
                  <p className="font-semibold text-foreground break-words pt-1">
                    {inspectingDupRow.title}
                  </p>
                  <p className="font-mono font-bold text-foreground">
                    {inspectingDupRow.amount !== null ? formatCurrency(inspectingDupRow.amount) : '—'}
                  </p>
                  <p className="text-muted-foreground font-mono">{inspectingDupRow.date}</p>
                  <p className="text-muted-foreground">Category: {inspectingDupRow.category}</p>
                  <p className="text-muted-foreground">Account: {getAccountLabel(inspectingDupRow)}</p>
                </div>

                <div className="rounded-lg border border-primary/30 p-3 space-y-1 bg-primary/5">
                  <Badge className="text-[10px]">
                    {inspectingDupRow.duplicateMatch.source === 'intra_file'
                      ? 'Another Row in File'
                      : 'Existing M12 Record'}
                  </Badge>
                  <p className="font-semibold text-foreground break-words pt-1">
                    {inspectingDupRow.duplicateMatch.title}
                  </p>
                  <p className="font-mono font-bold text-foreground">
                    {formatCurrency(inspectingDupRow.duplicateMatch.amount)}
                  </p>
                  <p className="text-muted-foreground font-mono">{inspectingDupRow.duplicateMatch.date}</p>
                  <p className="text-muted-foreground">
                    Category: {inspectingDupRow.duplicateMatch.category}
                  </p>
                  {inspectingDupRow.duplicateMatch.accountName && (
                    <p className="text-muted-foreground">
                      Account: {inspectingDupRow.duplicateMatch.accountName}
                    </p>
                  )}
                  {inspectingDupRow.duplicateMatch.isPastRecorded && (
                    <Badge variant="outline" className="text-[9px] py-0 border-amber-500/40 text-amber-600">
                      Past-Recorded
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => inspectingDupRow && handleDuplicateDecision(inspectingDupRow.rowKey, 'exclude')}
            >
              Exclude Row
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                inspectingDupRow && handleDuplicateDecision(inspectingDupRow.rowKey, 'not_duplicate')
              }
            >
              Mark Not Duplicate
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() =>
                inspectingDupRow && handleDuplicateDecision(inspectingDupRow.rowKey, 'import_anyway')
              }
            >
              Import Anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
