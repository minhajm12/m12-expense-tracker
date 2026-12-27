'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BankAccount,
  CreditCard,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_INVESTMENT_CATEGORIES,
  PaymentChannel,
  PaymentMethod,
  RefundClassification,
  RefundableExpenseItem,
  Transaction,
  TransactionType,
  formatCurrency,
  formatDateToInput,
  parseDateInput,
} from '@finora/shared';
import { AlertCircle, Loader2, Pencil, RotateCcw, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { cachedFetch } from '@/lib/api-cache';
import { emitDataChange } from '@/lib/data-sync';
import { useAuth } from '@/lib/auth-context';

interface CategoryItem {
  id: string;
  name: string;
  type: string;
  isDefault?: boolean;
}

interface EditTransactionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transactionId: string | null;
  initialTransaction?: Partial<Transaction> | null;
  onSuccess?: (updated: Transaction) => void;
}

const isGPaySplitCategoryName = (cat?: string | null) =>
  (cat || '').trim().toLowerCase() === 'gpay split close';

export function EditTransactionDialog({
  open,
  onOpenChange,
  transactionId,
  initialTransaction,
  onSuccess,
}: EditTransactionDialogProps) {
  const { user } = useAuth();
  const [loadingTx, setLoadingTx] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Dependencies
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);

  // Form fields
  const [editType, setEditType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState(() => formatDateToInput(new Date()));
  const [editCategory, setEditCategory] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>(PaymentMethod.UPI);
  const [editPaymentChannel, setEditPaymentChannel] = useState<PaymentChannel>(PaymentChannel.ONLINE);
  const [editAccountId, setEditAccountId] = useState('');
  const [editCreditCardId, setEditCreditCardId] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editIsPastRecorded, setEditIsPastRecorded] = useState(false);
  const [isRecurringGenerated, setIsRecurringGenerated] = useState(false);

  // Refund / GPay Split Close state
  const [editRefundClassification, setEditRefundClassification] = useState<RefundClassification>(
    RefundClassification.LINKED_REFUND
  );
  const [editOriginalExpenseId, setEditOriginalExpenseId] = useState('');
  const [editCandidates, setEditCandidates] = useState<RefundableExpenseItem[]>([]);
  const [editCandidateSearch, setEditCandidateSearch] = useState('');
  const [loadingEditCandidates, setLoadingEditCandidates] = useState(false);
  const [existingLinkedAmount, setExistingLinkedAmount] = useState(0);
  const [existingLinkedExpenseId, setExistingLinkedExpenseId] = useState<string | null>(null);

  const loadedTxRef = useRef<string | null>(null);
  const candidateSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const candidateAbortRef = useRef<AbortController | null>(null);
  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  const populateForm = useCallback((tx: Partial<Transaction>) => {
    setEditType((tx.type as TransactionType) || TransactionType.EXPENSE);
    setEditTitle(tx.title || '');
    setEditAmount(tx.amount !== undefined ? String(tx.amount) : '');
    setEditDate(tx.date ? formatDateToInput(tx.date) : formatDateToInput(new Date()));
    setEditCategory(tx.category || '');
    setEditPaymentMethod((tx.paymentMethod as PaymentMethod) || PaymentMethod.UPI);
    setEditPaymentChannel((tx.paymentChannel as PaymentChannel) || PaymentChannel.ONLINE);
    setEditAccountId(
      typeof tx.accountId === 'object' && tx.accountId
        ? (tx.accountId as any).id || (tx.accountId as any)._id || ''
        : (tx.accountId as string) || ''
    );
    setEditCreditCardId(
      typeof tx.creditCardId === 'object' && tx.creditCardId
        ? (tx.creditCardId as any).id || (tx.creditCardId as any)._id || ''
        : (tx.creditCardId as string) || ''
    );
    setEditMerchant(tx.merchantOrRecipient || '');
    setEditNotes(tx.notes || '');
    setEditIsPastRecorded(Boolean(tx.isPastRecorded));
    setIsRecurringGenerated(Boolean(tx.recurringRuleId));
    setExistingLinkedAmount(tx.originalExpenseId ? Number(tx.amount || 0) : 0);
    setExistingLinkedExpenseId(tx.originalExpenseId || null);

    const isSplit = isGPaySplitCategoryName(tx.category);
    const defaultCls = isSplit
      ? RefundClassification.GPAY_SPLIT_CLOSE
      : RefundClassification.LINKED_REFUND;
    setEditRefundClassification((tx.refundClassification as RefundClassification) || defaultCls);
    setEditOriginalExpenseId(tx.originalExpenseId || '');
  }, []);

  const fetchCandidates = useCallback(
    async (searchQuery = '', includeExpenseId?: string) => {
      candidateAbortRef.current?.abort();
      const controller = new AbortController();
      candidateAbortRef.current = controller;
      setLoadingEditCandidates(true);
      try {
        const params = new URLSearchParams({ onlyWithRemaining: 'true', limit: '30' });
        if (searchQuery.trim()) params.set('search', searchQuery.trim());
        if (includeExpenseId) params.set('includeExpenseId', includeExpenseId);
        const res = await fetch(
          `${getApiUrl()}/api/v1/transactions/refundable-candidates?${params.toString()}`,
          { credentials: 'include', signal: controller.signal }
        );
        const json = await res.json();
        if (!controller.signal.aborted && res.ok && json.success) {
          setEditCandidates(json.data || []);
        }
      } catch {
        // Ignore aborted or transient errors
      } finally {
        if (!controller.signal.aborted) {
          setLoadingEditCandidates(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (candidateSearchTimerRef.current) clearTimeout(candidateSearchTimerRef.current);
      candidateAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open || !transactionId) {
      loadedTxRef.current = null;
      return;
    }

    if (loadedTxRef.current === transactionId) return;
    loadedTxRef.current = transactionId;

    if (initialTransaction) {
      populateForm(initialTransaction);
    }

    setEditCandidateSearch('');
    setLoadingTx(true);

    Promise.all([
      fetch(`${getApiUrl()}/api/v1/transactions/${transactionId}`, { credentials: 'include' }).then(
        (r) => r.json()
      ),
      cachedFetch<BankAccount[]>(`${getApiUrl()}/api/v1/accounts`, undefined, {
        staleTime: 60000,
        topics: ['accounts'],
      }),
      cachedFetch<CreditCard[]>(`${getApiUrl()}/api/v1/credit-cards`, undefined, {
        staleTime: 60000,
        topics: ['credit-cards'],
      }),
      cachedFetch<CategoryItem[]>(`${getApiUrl()}/api/v1/categories?enabledOnly=true`, undefined, {
        staleTime: 60000,
        topics: ['categories'],
      }),
    ])
      .then(([txJson, accsData, cardsData, catsData]) => {
        if (Array.isArray(accsData)) setAccounts(accsData);
        if (Array.isArray(cardsData)) setCreditCards(cardsData);
        if (Array.isArray(catsData)) setCategories(catsData);

        if (txJson?.success && txJson.data) {
          const fresh: Transaction = txJson.data;
          populateForm(fresh);
          const isRefundOrSplit =
            fresh.type === TransactionType.INCOME &&
            (fresh.category?.trim().toLowerCase() === 'refunds received' ||
              isGPaySplitCategoryName(fresh.category) ||
              Boolean(fresh.originalExpenseId));
          if (isRefundOrSplit) {
            fetchCandidates('', fresh.originalExpenseId || undefined);
          }
        } else {
          toast.error(txJson?.error?.message || 'Failed to load transaction details');
        }
      })
      .catch(() => {
        toast.error('Network error loading transaction details');
      })
      .finally(() => {
        setLoadingTx(false);
      });
  }, [open, transactionId, initialTransaction, populateForm, fetchCandidates]);

  const filteredCategories = categories.filter((c) => c.type === editType);
  const defaultCats =
    editType === TransactionType.INCOME
      ? DEFAULT_INCOME_CATEGORIES
      : editType === TransactionType.INVESTMENT
      ? DEFAULT_INVESTMENT_CATEGORIES
      : DEFAULT_EXPENSE_CATEGORIES;
  const effectiveCategories: CategoryItem[] =
    filteredCategories.length > 0
      ? [...filteredCategories]
      : defaultCats.map((c) => ({ id: c.name, name: c.name, type: editType }));

  if (
    editCategory &&
    !effectiveCategories.some((c) => c.name.toLowerCase() === editCategory.toLowerCase())
  ) {
    effectiveCategories.unshift({
      id: `current-${editCategory}`,
      name: editCategory,
      type: editType,
    });
  }

  const isRefundCat =
    editType === TransactionType.INCOME &&
    editCategory.trim().toLowerCase() === 'refunds received';
  const isGPaySplitCat =
    editType === TransactionType.INCOME && isGPaySplitCategoryName(editCategory);
  const isOffsetSectionVisible = isRefundCat || isGPaySplitCat;

  const isLinkedClassification =
    editRefundClassification === RefundClassification.LINKED_REFUND ||
    editRefundClassification === RefundClassification.PURCHASE_CASHBACK ||
    (isGPaySplitCat && editRefundClassification === RefundClassification.GPAY_SPLIT_CLOSE);

  const selectedExpense = editCandidates.find((e) => e.id === editOriginalExpenseId);
  const parsedEditAmount = parseFloat(editAmount) || 0;
  // When editing an already-linked offset on the same expense, its own current amount is available again
  const effectiveRemainingForEdit = selectedExpense
    ? selectedExpense.remainingRefundable +
      (existingLinkedExpenseId && selectedExpense.id === existingLinkedExpenseId
        ? existingLinkedAmount
        : 0)
    : 0;
  const isExceedingLimit =
    isOffsetSectionVisible &&
    isLinkedClassification &&
    Boolean(selectedExpense) &&
    parsedEditAmount > effectiveRemainingForEdit + 0.001;

  const handlePaymentMethodChange = (newMethod: PaymentMethod) => {
    setEditPaymentMethod(newMethod);
    if (newMethod === PaymentMethod.CREDIT_CARD) {
      setEditPaymentChannel(PaymentChannel.OFFLINE);
      setEditAccountId('');
      if (!editCreditCardId && creditCards.length > 0) {
        setEditCreditCardId(creditCards[0].id);
      }
    } else {
      setEditCreditCardId('');
      if (newMethod === PaymentMethod.UPI) {
        setEditPaymentChannel(PaymentChannel.ONLINE);
      } else if (newMethod === PaymentMethod.CASH) {
        setEditPaymentChannel(PaymentChannel.OFFLINE);
        setEditAccountId('');
      }
      if (!editAccountId && newMethod !== PaymentMethod.CASH && accounts.length > 0) {
        setEditAccountId(accounts[0].id);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionId) return;

    if (!editTitle.trim()) {
      toast.error('Transaction title is required');
      return;
    }

    const parsedAmount = parseFloat(editAmount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast.error('Amount must be a positive number');
      return;
    }

    if (editPaymentMethod === PaymentMethod.CREDIT_CARD && !editCreditCardId) {
      toast.error('Please select a credit card');
      return;
    }
    if (
      [
        PaymentMethod.UPI,
        PaymentMethod.DEBIT_CARD,
        PaymentMethod.NET_BANKING,
        PaymentMethod.BANK_TRANSFER,
      ].includes(editPaymentMethod) &&
      !editAccountId
    ) {
      toast.error('Please select a bank account');
      return;
    }

    if (isOffsetSectionVisible && isLinkedClassification) {
      if (!editOriginalExpenseId) {
        toast.error(
          isGPaySplitCat
            ? 'Please select the original expense to offset, or switch to unlinked.'
            : 'Please select the original expense for this refund.'
        );
        return;
      }
      if (isExceedingLimit && selectedExpense) {
        toast.error(
          `Amount exceeds remaining eligible expense offset (₹${effectiveRemainingForEdit.toLocaleString()})`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const matchedCat = effectiveCategories.find((c) => c.name === editCategory);
      const payload: Record<string, any> = {
        type: editType,
        title: editTitle.trim(),
        amount: parsedAmount,
        date: parseDateInput(editDate).toISOString(),
        category: editCategory,
        categoryId:
          matchedCat?.id && !matchedCat.id.startsWith('current-') && matchedCat.id !== matchedCat.name
            ? matchedCat.id
            : undefined,
        paymentMethod: editPaymentMethod,
        paymentChannel: editPaymentChannel,
        accountId:
          editPaymentMethod === PaymentMethod.CREDIT_CARD || editPaymentMethod === PaymentMethod.CASH
            ? undefined
            : editAccountId || undefined,
        creditCardId: editPaymentMethod === PaymentMethod.CREDIT_CARD ? editCreditCardId : undefined,
        merchantOrRecipient: editMerchant.trim(),
        notes: editNotes.trim(),
        isPastRecorded: editIsPastRecorded,
      };

      if (isOffsetSectionVisible) {
        payload.refundClassification = editRefundClassification;
        payload.originalExpenseId = isLinkedClassification ? editOriginalExpenseId : '';
        if (!isLinkedClassification && existingLinkedExpenseId) {
          payload.originalExpenseId = '';
        }
      } else if (existingLinkedExpenseId) {
        // Switching away from refund / GPay Split Close category unlinks offset cleanly
        payload.originalExpenseId = '';
        payload.refundClassification = RefundClassification.UNLINKED_REFUND;
      }

      const res = await fetch(`${getApiUrl()}/api/v1/transactions/${transactionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Transaction "${editTitle.trim()}" updated successfully`);
        emitDataChange('transactions');
        emitDataChange('accounts');
        emitDataChange('credit-cards');
        onOpenChange(false);
        onSuccess?.(json.data);
      } else {
        toast.error(json.error?.message || 'Failed to update transaction');
      }
    } catch {
      toast.error('Network error updating transaction');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="w-[calc(100vw-1.5rem)] sm:w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-purple-400" />
            <span>Edit Transaction</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            Balances, net expenses, and category reports recalculate automatically.
            {isRecurringGenerated && ' Editing this entry will not modify its recurring template.'}
          </DialogDescription>
        </DialogHeader>

        {loadingTx && !editTitle ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading transaction details...</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            {/* 1. Transaction Type */}
            <div className="grid grid-cols-3 gap-1 xsm:gap-1.5 p-1 rounded-lg bg-muted">
              <button
                type="button"
                onClick={() => setEditType(TransactionType.EXPENSE)}
                className={`py-2 px-1 text-[11px] xsm:text-xs font-semibold rounded-md transition-all truncate ${
                  editType === TransactionType.EXPENSE
                    ? 'bg-[#CC0000] text-white shadow'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Expense (-)
              </button>
              <button
                type="button"
                onClick={() => setEditType(TransactionType.INCOME)}
                className={`py-2 text-xs font-semibold rounded-md transition-all ${
                  editType === TransactionType.INCOME
                    ? 'bg-[#05A100] text-white shadow'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Income (+)
              </button>
              <button
                type="button"
                onClick={() => setEditType(TransactionType.INVESTMENT)}
                className={`py-2 text-xs font-semibold rounded-md transition-all ${
                  editType === TransactionType.INVESTMENT
                    ? 'bg-purple-600 text-white shadow'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Investment
              </button>
            </div>

            {/* 2. Title */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Title *
              </label>
              <input
                type="text"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>

            {/* 3 & 4. Amount and Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Amount ({user?.currency || 'INR'}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Date *
                </label>
                <DatePicker
                  value={editDate}
                  onChange={(d) => setEditDate(d || formatDateToInput(new Date()))}
                  allowClear={false}
                />
              </div>
            </div>

            {/* 5. Category */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Category *
              </label>
              <Select
                value={editCategory}
                onValueChange={(val) => {
                  setEditCategory(val);
                  if (editType === TransactionType.INCOME) {
                    if (isGPaySplitCategoryName(val)) {
                      setEditRefundClassification(RefundClassification.GPAY_SPLIT_CLOSE);
                      fetchCandidates('', editOriginalExpenseId || existingLinkedExpenseId || undefined);
                    } else if (val.trim().toLowerCase() === 'refunds received') {
                      if (editRefundClassification === RefundClassification.GPAY_SPLIT_CLOSE) {
                        setEditRefundClassification(RefundClassification.LINKED_REFUND);
                      }
                      fetchCandidates('', editOriginalExpenseId || existingLinkedExpenseId || undefined);
                    }
                  }
                }}
              >
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue placeholder="Select Category" />
                </SelectTrigger>
                <SelectContent>
                  {effectiveCategories.map((c) => (
                    <SelectItem key={c.id} value={c.name}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Linked Refund / Cashback / GPay Split Close Section */}
            {isOffsetSectionVisible && (
              <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-3">
                <div className="flex items-center gap-2">
                  {isGPaySplitCat ? (
                    <Users className="h-4 w-4 text-purple-400" />
                  ) : (
                    <RotateCcw className="h-4 w-4 text-foreground" />
                  )}
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {isGPaySplitCat
                      ? 'Link to Original Expense / Expense Offset'
                      : 'Refund & Cashback Offset'}
                  </span>
                </div>

                {isGPaySplitCat && (
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Credits your bank/cash balance once while reducing your net share of the linked expense — excluded from ordinary personal income.
                  </p>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Classification *
                  </label>
                  <Select
                    value={editRefundClassification}
                    onValueChange={(val) => {
                      const next = val as RefundClassification;
                      setEditRefundClassification(next);
                      if (
                        next === RefundClassification.UNLINKED_REFUND ||
                        next === RefundClassification.GENERAL_CASHBACK
                      ) {
                        setEditOriginalExpenseId('');
                      }
                    }}
                  >
                    <SelectTrigger className="h-10 text-sm">
                      <SelectValue placeholder="Select Classification" />
                    </SelectTrigger>
                    <SelectContent>
                      {isGPaySplitCat ? (
                        <>
                          <SelectItem value={RefundClassification.GPAY_SPLIT_CLOSE}>
                            Linked GPay Split Close (Reduces linked expense)
                          </SelectItem>
                          <SelectItem value={RefundClassification.UNLINKED_REFUND}>
                            Unlinked Recovery (Not linked to a tracked expense)
                          </SelectItem>
                        </>
                      ) : (
                        <>
                          <SelectItem value={RefundClassification.LINKED_REFUND}>
                            Linked Refund (Offsets a specific expense)
                          </SelectItem>
                          <SelectItem value={RefundClassification.PURCHASE_CASHBACK}>
                            Purchase Cashback (Tied to a specific purchase)
                          </SelectItem>
                          <SelectItem value={RefundClassification.UNLINKED_REFUND}>
                            Unlinked Refund (General return without tracked purchase)
                          </SelectItem>
                          <SelectItem value={RefundClassification.GENERAL_CASHBACK}>
                            General Cashback (Card / bank reward)
                          </SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {isLinkedClassification && (
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>Select Original Expense *</span>
                      {loadingEditCandidates && (
                        <span className="text-[11px] text-muted-foreground animate-pulse">
                          Loading expenses...
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      placeholder="Search eligible expenses by title, merchant, or category..."
                      value={editCandidateSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditCandidateSearch(val);
                        if (candidateSearchTimerRef.current) {
                          clearTimeout(candidateSearchTimerRef.current);
                        }
                        candidateSearchTimerRef.current = setTimeout(() => {
                          fetchCandidates(
                            val,
                            editOriginalExpenseId || existingLinkedExpenseId || undefined
                          );
                        }, 250);
                      }}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />

                    {editCandidates.length === 0 ? (
                      <div className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                        {loadingEditCandidates
                          ? 'Searching eligible expenses...'
                          : 'No eligible expenses found.'}
                      </div>
                    ) : (
                      <Select
                        value={editOriginalExpenseId}
                        onValueChange={setEditOriginalExpenseId}
                      >
                        <SelectTrigger className="h-10 text-sm">
                          <SelectValue placeholder="-- Select original expense --" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          {editCandidates.map((expense) => {
                            const maxForThis =
                              expense.remainingRefundable +
                              (existingLinkedExpenseId && expense.id === existingLinkedExpenseId
                                ? existingLinkedAmount
                                : 0);
                            return (
                              <SelectItem key={expense.id} value={expense.id}>
                                <div className="flex flex-col text-left py-0.5">
                                  <span className="font-medium text-foreground">
                                    {expense.title} • {formatCurrency(expense.amount)}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">
                                    {new Date(expense.date).toLocaleDateString('en-IN')} •{' '}
                                    {expense.category} • Eligible Offset:{' '}
                                    {formatCurrency(maxForThis)}
                                  </span>
                                </div>
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    )}

                    {selectedExpense && (
                      <div className="rounded-md border border-border bg-card p-3 space-y-2 mt-2 text-[11px]">
                        <div className="grid grid-cols-1 xsm:grid-cols-3 gap-2">
                          <div>
                            <span className="text-muted-foreground block">Original:</span>
                            <span className="font-semibold text-foreground font-mono">
                              {formatCurrency(selectedExpense.amount)}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Other Offsets:</span>
                            <span className="font-semibold text-foreground font-mono">
                              {formatCurrency(
                                Math.max(0, selectedExpense.amount - effectiveRemainingForEdit)
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Max Eligible:</span>
                            <span className="font-bold text-foreground font-mono">
                              {formatCurrency(effectiveRemainingForEdit)}
                            </span>
                          </div>
                        </div>
                        {parsedEditAmount > 0 && (
                          <div className="pt-1 border-t border-border/50 flex justify-between">
                            <span className="text-muted-foreground">Projected Net Expense:</span>
                            <span className="font-bold font-mono text-foreground">
                              {formatCurrency(Math.max(0, effectiveRemainingForEdit - parsedEditAmount))}
                            </span>
                          </div>
                        )}
                        {isExceedingLimit && (
                          <div className="rounded bg-red-500/10 border border-red-500/30 p-2 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>
                              Amount exceeds remaining eligible offset ({formatCurrency(effectiveRemainingForEdit)}).
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 6 & 7. Payment Method & Channel */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Payment Method *
                </label>
                <Select
                  value={editPaymentMethod}
                  onValueChange={(val) => handlePaymentMethodChange(val as PaymentMethod)}
                >
                  <SelectTrigger className="h-10 text-sm capitalize">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(PaymentMethod).map((m) => (
                      <SelectItem key={m} value={m} className="capitalize">
                        {m.replace('_', ' ')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Payment Channel *
                </label>
                <Select
                  value={editPaymentChannel}
                  onValueChange={(val) => setEditPaymentChannel(val as PaymentChannel)}
                >
                  <SelectTrigger className="h-10 text-sm capitalize">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(PaymentChannel).map((ch) => (
                      <SelectItem key={ch} value={ch} className="capitalize">
                        {ch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* 8. Bank Account or Credit Card */}
            {editPaymentMethod === PaymentMethod.CREDIT_CARD ? (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                  <span>Credit Card *</span>
                  <Link href="/credit-cards" className="text-[11px] text-primary hover:underline">
                    Manage Cards
                  </Link>
                </label>
                <Select value={editCreditCardId || undefined} onValueChange={setEditCreditCardId}>
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select Credit Card" />
                  </SelectTrigger>
                  <SelectContent>
                    {creditCards.map((card) => (
                      <SelectItem key={card.id} value={card.id}>
                        {card.cardNickname} • {card.issuingBank}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : editPaymentMethod !== PaymentMethod.CASH ? (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Bank Account *
                </label>
                <Select value={editAccountId || undefined} onValueChange={setEditAccountId}>
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select Bank Account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.accountName} {acc.bankName ? `• ${acc.bankName}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {/* 9. Merchant & Notes */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Merchant / Recipient (Optional)
              </label>
              <input
                type="text"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={editMerchant}
                onChange={(e) => setEditMerchant(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Notes (Optional)
              </label>
              <textarea
                className="flex min-h-[60px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>

            {/* 10. Past-Recorded Toggle */}
            <div className="rounded-lg border border-border p-3 bg-muted/20">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsPastRecorded}
                  onChange={(e) => setEditIsPastRecorded(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-input text-primary focus:ring-ring"
                />
                <div>
                  <span className="text-xs font-semibold text-foreground block">
                    Past-Recorded Transaction — Do not adjust account balance
                  </span>
                  <span className="text-[11px] text-muted-foreground block mt-0.5">
                    Included in reports without changing current bank, cash, or card balances.
                  </span>
                </div>
              </label>
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting} disabled={isExceedingLimit}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
