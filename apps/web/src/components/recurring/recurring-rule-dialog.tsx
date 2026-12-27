'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CUSTOM_FREQUENCY_BOUNDS,
  CustomFrequencyUnit,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_INVESTMENT_CATEGORIES,
  PaymentChannel,
  PaymentMethod,
  RecurringFrequency,
  RecurringRule,
  TransactionType,
  computeNextRecurringDate,
  formatDateToInput,
  formatRecurringFrequency,
  parseDateInput,
} from '@finora/shared';
import { Pencil, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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

interface CategoryOption {
  id: string;
  name: string;
  type: string;
}

interface RecurringRuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingRule: RecurringRule | null;
  accounts: Array<{ id: string; accountName: string }>;
  cards: Array<{ id: string; cardNickname: string }>;
  currency?: string;
  onSaved: () => void;
}

function getDefaultDateString(offsetDays = 1) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatDateToInput(d);
}

export function RecurringRuleDialog({
  open,
  onOpenChange,
  editingRule,
  accounts,
  cards,
  currency = 'INR',
  onSaved,
}: RecurringRuleDialogProps) {
  const isEditMode = Boolean(editingRule);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [category, setCategory] = useState('Utilities');
  const [frequency, setFrequency] = useState<RecurringFrequency>(RecurringFrequency.MONTHLY);
  const [customIntervalValue, setCustomIntervalValue] = useState('2');
  const [customIntervalUnit, setCustomIntervalUnit] = useState<CustomFrequencyUnit>(
    CustomFrequencyUnit.WEEKS
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.UPI);
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel>(PaymentChannel.ONLINE);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedCardId, setSelectedCardId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [nextExecutionDate, setNextExecutionDate] = useState(() => getDefaultDateString(1));
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isFlexibleDate, setIsFlexibleDate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [categories, setCategories] = useState<CategoryOption[]>([]);

  const wasOpenRef = useRef(false);
  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      cachedFetch<CategoryOption[]>(`${getApiUrl()}/api/v1/categories?enabledOnly=true`, undefined, {
        staleTime: 60000,
        topics: ['categories'],
      })
        .then((cats) => {
          if (Array.isArray(cats)) setCategories(cats);
        })
        .catch(() => {
          // Fall back to default categories silently
        });

      if (editingRule) {
        setTitle(editingRule.title || '');
        setAmount(String(editingRule.amount ?? ''));
        setType(editingRule.type || TransactionType.EXPENSE);
        setCategory(editingRule.category || '');
        setFrequency(editingRule.frequency || RecurringFrequency.MONTHLY);
        setCustomIntervalValue(
          editingRule.customIntervalValue ? String(editingRule.customIntervalValue) : '2'
        );
        setCustomIntervalUnit(
          (editingRule.customIntervalUnit as CustomFrequencyUnit) || CustomFrequencyUnit.WEEKS
        );
        setPaymentMethod(editingRule.paymentMethod || PaymentMethod.UPI);
        setPaymentChannel(editingRule.paymentChannel || PaymentChannel.ONLINE);
        setSelectedAccountId(editingRule.accountId || '');
        setSelectedCardId(editingRule.creditCardId || '');
        setStartDate(editingRule.startDate ? formatDateToInput(editingRule.startDate) : '');
        setEndDate(editingRule.endDate ? formatDateToInput(editingRule.endDate) : '');
        setNextExecutionDate(
          editingRule.nextExecutionDate
            ? formatDateToInput(editingRule.nextExecutionDate)
            : getDefaultDateString(1)
        );
        setNotes(editingRule.notes || '');
        setIsActive(editingRule.isActive !== false);
        setIsFlexibleDate(Boolean(editingRule.isFlexibleDate));
      } else {
        setTitle('');
        setAmount('');
        setType(TransactionType.EXPENSE);
        setCategory(DEFAULT_EXPENSE_CATEGORIES[0].name);
        setFrequency(RecurringFrequency.MONTHLY);
        setCustomIntervalValue('2');
        setCustomIntervalUnit(CustomFrequencyUnit.WEEKS);
        setPaymentMethod(PaymentMethod.UPI);
        setPaymentChannel(PaymentChannel.ONLINE);
        setSelectedAccountId(accounts[0]?.id || '');
        setSelectedCardId(cards[0]?.id || '');
        setStartDate('');
        setEndDate('');
        setNextExecutionDate(getDefaultDateString(1));
        setNotes('');
        setIsActive(true);
        setIsFlexibleDate(false);
      }
    }
    wasOpenRef.current = open;
  }, [open, editingRule, accounts, cards]);

  const categoryOptions = useMemo(() => {
    const dynamic = categories.filter((c) => c.type === type).map((c) => c.name);
    const defaults = (
      type === TransactionType.INCOME
        ? DEFAULT_INCOME_CATEGORIES
        : type === TransactionType.INVESTMENT
        ? DEFAULT_INVESTMENT_CATEGORIES
        : DEFAULT_EXPENSE_CATEGORIES
    ).map((c) => c.name);

    const names = Array.from(new Set(dynamic.length > 0 ? dynamic : defaults));
    if (category && !names.some((n) => n.toLowerCase() === category.toLowerCase())) {
      names.unshift(category);
    }
    return names;
  }, [categories, type, category]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Schedule title is required');
      return;
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast.error('Amount must be greater than 0');
      return;
    }

    if (!nextExecutionDate) {
      toast.error('Next due date is required');
      return;
    }

    if (startDate && endDate && endDate < startDate) {
      toast.error('End date cannot be earlier than start date');
      return;
    }

    if (paymentMethod === PaymentMethod.CREDIT_CARD && !selectedCardId && cards.length > 0) {
      toast.error('Please select a credit card');
      return;
    }

    const bounds = CUSTOM_FREQUENCY_BOUNDS[customIntervalUnit];
    const parsedInterval = Number(customIntervalValue);
    if (frequency === RecurringFrequency.CUSTOM) {
      if (
        !Number.isInteger(parsedInterval) ||
        parsedInterval < bounds.min ||
        parsedInterval > bounds.max
      ) {
        toast.error(
          `Repeat interval for ${customIntervalUnit} must be a whole number between ${bounds.min} and ${bounds.max}`
        );
        return;
      }
    }

    const payload: Record<string, any> = {
      title: title.trim(),
      amount: parsedAmount,
      type,
      category: category || categoryOptions[0] || 'Other expenses',
      frequency,
      customIntervalValue: frequency === RecurringFrequency.CUSTOM ? parsedInterval : null,
      customIntervalUnit: frequency === RecurringFrequency.CUSTOM ? customIntervalUnit : null,
      paymentMethod,
      paymentChannel,
      accountId:
        paymentMethod === PaymentMethod.CREDIT_CARD || paymentMethod === PaymentMethod.CASH
          ? null
          : selectedAccountId || null,
      creditCardId: paymentMethod === PaymentMethod.CREDIT_CARD ? selectedCardId || null : null,
      startDate: startDate ? parseDateInput(startDate).toISOString() : null,
      endDate: endDate ? parseDateInput(endDate).toISOString() : null,
      nextExecutionDate: parseDateInput(nextExecutionDate).toISOString(),
      notes: notes.trim(),
      isActive,
      isFlexibleDate,
    };

    if (isEditMode && editingRule?.status !== 'active' && isActive) {
      payload.status = 'active';
    }

    setSubmitting(true);
    try {
      const url = isEditMode
        ? `${getApiUrl()}/api/v1/recurring/${editingRule!.id}`
        : `${getApiUrl()}/api/v1/recurring`;
      const res = await fetch(url, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(
          isEditMode
            ? 'Recurring schedule updated successfully'
            : 'Recurring schedule created successfully'
        );
        onOpenChange(false);
        onSaved();
      } else {
        toast.error(
          json.error?.message ||
            (isEditMode ? 'Failed to update recurring rule' : 'Failed to create recurring rule')
        );
      }
    } catch {
      toast.error(
        isEditMode
          ? 'Network error updating recurring schedule'
          : 'Network error creating recurring schedule'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="w-[calc(100vw-1.5rem)] sm:w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEditMode ? (
              <Pencil className="h-5 w-5 text-purple-400" />
            ) : (
              <Sparkles className="h-5 w-5 text-emerald-500" />
            )}
            <span>{isEditMode ? 'Edit Recurring Schedule' : 'New Recurring Schedule'}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isEditMode
              ? 'Updates apply to future executions only. Previously logged transactions remain unchanged.'
              : 'Schedule recurring expenses, income, or investment contributions.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Schedule Title *
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Spotify Subscription, Apartment Rent"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Amount ({currency}) *
              </label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1500"
                className="font-mono"
                required
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Frequency *
              </label>
              <Select
                value={frequency}
                onValueChange={(val) => setFrequency(val as RecurringFrequency)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={RecurringFrequency.DAILY}>Daily</SelectItem>
                  <SelectItem value={RecurringFrequency.WEEKLY}>Weekly</SelectItem>
                  <SelectItem value={RecurringFrequency.MONTHLY}>Monthly</SelectItem>
                  <SelectItem value={RecurringFrequency.QUARTERLY}>Quarterly</SelectItem>
                  <SelectItem value={RecurringFrequency.YEARLY}>Yearly</SelectItem>
                  <SelectItem value={RecurringFrequency.CUSTOM}>Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {frequency === RecurringFrequency.CUSTOM && (
            <div className="rounded-lg border border-purple-500/25 bg-purple-500/[0.04] p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 xsm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Repeat Every *
                  </label>
                  <Input
                    type="number"
                    min={CUSTOM_FREQUENCY_BOUNDS[customIntervalUnit].min}
                    max={CUSTOM_FREQUENCY_BOUNDS[customIntervalUnit].max}
                    step={1}
                    value={customIntervalValue}
                    onChange={(e) => setCustomIntervalValue(e.target.value)}
                    placeholder="e.g. 2"
                    className="font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Unit *
                  </label>
                  <Select
                    value={customIntervalUnit}
                    onValueChange={(val) => setCustomIntervalUnit(val as CustomFrequencyUnit)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CustomFrequencyUnit.DAYS}>Days</SelectItem>
                      <SelectItem value={CustomFrequencyUnit.WEEKS}>Weeks</SelectItem>
                      <SelectItem value={CustomFrequencyUnit.MONTHS}>Months</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {nextExecutionDate &&
                Number.isInteger(Number(customIntervalValue)) &&
                Number(customIntervalValue) >= 1 && (
                  <p className="text-[11px] text-muted-foreground">
                    Schedule:{' '}
                    <span className="font-semibold text-foreground">
                      {formatRecurringFrequency(
                        RecurringFrequency.CUSTOM,
                        Number(customIntervalValue),
                        customIntervalUnit
                      )}
                    </span>{' '}
                    • Following occurrence:{' '}
                    <span className="font-medium text-foreground">
                      {computeNextRecurringDate(
                        parseDateInput(nextExecutionDate),
                        RecurringFrequency.CUSTOM,
                        Number(customIntervalValue),
                        customIntervalUnit
                      ).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}
                    </span>
                  </p>
                )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Transaction Type *
              </label>
              <Select
                value={type}
                onValueChange={(val) => {
                  const newType = val as TransactionType;
                  setType(newType);
                  const nextDefaults =
                    newType === TransactionType.INVESTMENT
                      ? DEFAULT_INVESTMENT_CATEGORIES
                      : newType === TransactionType.INCOME
                      ? DEFAULT_INCOME_CATEGORIES
                      : DEFAULT_EXPENSE_CATEGORIES;
                  const matchingDynamic = categories.find((c) => c.type === newType);
                  setCategory(matchingDynamic?.name || nextDefaults[0].name);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={TransactionType.EXPENSE}>Expense</SelectItem>
                  <SelectItem value={TransactionType.INCOME}>Income</SelectItem>
                  <SelectItem value={TransactionType.INVESTMENT}>Investment</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Category *
              </label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select category" />
                </SelectTrigger>
                <SelectContent>
                  {categoryOptions.map((catName) => (
                    <SelectItem key={catName} value={catName}>
                      {catName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Payment Method *
              </label>
              <Select
                value={paymentMethod}
                onValueChange={(val) => {
                  const pm = val as PaymentMethod;
                  setPaymentMethod(pm);
                  if (pm === PaymentMethod.CREDIT_CARD && !selectedCardId && cards.length > 0) {
                    setSelectedCardId(cards[0].id);
                  } else if (pm === PaymentMethod.CASH) {
                    setPaymentChannel(PaymentChannel.OFFLINE);
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PaymentMethod.UPI}>UPI</SelectItem>
                  <SelectItem value={PaymentMethod.NET_BANKING}>Net Banking</SelectItem>
                  <SelectItem value={PaymentMethod.DEBIT_CARD}>Debit Card</SelectItem>
                  <SelectItem value={PaymentMethod.CREDIT_CARD}>Credit Card</SelectItem>
                  <SelectItem value={PaymentMethod.BANK_TRANSFER}>Bank Transfer</SelectItem>
                  <SelectItem value={PaymentMethod.CASH}>Cash</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Payment Channel *
              </label>
              <Select
                value={paymentChannel}
                onValueChange={(val) => setPaymentChannel(val as PaymentChannel)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PaymentChannel.ONLINE}>Online</SelectItem>
                  <SelectItem value={PaymentChannel.OFFLINE}>Offline</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {paymentMethod === PaymentMethod.CREDIT_CARD ? (
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Select Credit Card
              </label>
              <Select
                value={selectedCardId || undefined}
                onValueChange={(val) => setSelectedCardId(val)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a card..." />
                </SelectTrigger>
                <SelectContent>
                  {cards.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.cardNickname}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : paymentMethod !== PaymentMethod.CASH ? (
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Select Bank Account
              </label>
              <Select
                value={selectedAccountId || 'none'}
                onValueChange={(val) => setSelectedAccountId(val === 'none' ? '' : val)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="None / External" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None / External</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.accountName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Next Due Date *
              </label>
              <DatePicker
                value={nextExecutionDate}
                onChange={(d) => setNextExecutionDate(d || '')}
                allowClear={false}
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Start Date (Optional)
              </label>
              <DatePicker
                value={startDate}
                onChange={setStartDate}
                placeholder="Not set"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                End Date (Optional)
              </label>
              <DatePicker
                value={endDate}
                onChange={setEndDate}
                placeholder="No end date"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Schedule Status
              </label>
              <Select
                value={isActive ? 'active' : 'paused'}
                onValueChange={(val) => setIsActive(val === 'active')}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Notes (Optional)
            </label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Account number, contract ID"
            />
          </div>

          <div className="flex items-center space-x-2 pt-1">
            <input
              type="checkbox"
              id="recurringIsFlexibleDate"
              checked={isFlexibleDate}
              onChange={(e) => setIsFlexibleDate(e.target.checked)}
              className="h-4 w-4 rounded border-input text-primary focus:ring-ring cursor-pointer"
            />
            <label
              htmlFor="recurringIsFlexibleDate"
              className="text-xs font-semibold leading-none cursor-pointer select-none text-foreground"
            >
              Flexible / Random Payment Date (No strict calendar due date)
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
            <Button
              type="submit"
              disabled={submitting}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {submitting
                ? isEditMode
                  ? 'Saving...'
                  : 'Creating...'
                : isEditMode
                ? 'Save Changes'
                : 'Save Schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
