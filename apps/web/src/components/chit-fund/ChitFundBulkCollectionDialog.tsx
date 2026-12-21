'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  CheckCircle2,
  Coins,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  BankAccount,
  BulkChitCollectionResponse,
  ChitFund,
  ChitFundCollection,
  ChitFundMember,
  formatCurrency,
  formatCyclePillLabel,
  formatDateToInput,
  getChitCycleInfo,
  parseDateInput,
  safeAdd,
  safeSubtract,
} from '@finora/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { emitDataChange } from '@/lib/data-sync';

interface BulkCollectionRowState {
  memberId: string;
  amountStr: string;
  paymentMethod: 'upi' | 'cash_in_hand';
  notes: string;
}

interface ChitFundBulkCollectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fund: ChitFund | null;
  members: ChitFundMember[];
  collections: ChitFundCollection[];
  bankAccounts: BankAccount[];
  availableCyclePeriods: string[];
  initialPeriod?: string;
  onSuccess: () => Promise<void>;
}

function generateBatchKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `bulk-${crypto.randomUUID()}`;
  }
  return `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ChitFundBulkCollectionDialog({
  open,
  onOpenChange,
  fund,
  members,
  collections,
  bankAccounts,
  availableCyclePeriods,
  initialPeriod,
  onSuccess,
}: ChitFundBulkCollectionDialogProps) {
  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

  const [cyclePeriod, setCyclePeriod] = useState<string>(
    () => initialPeriod || fund?.currentPeriod || getChitCycleInfo(new Date()).cyclePeriod
  );
  const [collectionDate, setCollectionDate] = useState<string>(() =>
    formatDateToInput(new Date())
  );
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<'upi' | 'cash_in_hand'>('upi');
  const [receivingBankAccountId, setReceivingBankAccountId] = useState<string>('');
  const [isAlreadyPaid, setIsAlreadyPaid] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRows, setSelectedRows] = useState<Record<string, BulkCollectionRowState>>({});
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Preserves the same idempotencyKey across network retries for an unmodified batch;
  // regenerated whenever dialog opens cleanly or batch composition changes.
  const idempotencyKeyRef = useRef<string>(generateBatchKey());

  const wasOpenRef = useRef(false);

  // Reset form session cleanly ONLY when transitioning from closed -> open
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const defaultCycle = (
        initialPeriod ||
        fund?.currentPeriod ||
        getChitCycleInfo(new Date()).cyclePeriod
      ).trim();
      setCyclePeriod(defaultCycle);
      setCollectionDate(formatDateToInput(new Date()));
      setDefaultPaymentMethod('upi');
      const designated = bankAccounts.find((a) => a.isChitFundAccount);
      setReceivingBankAccountId(designated?.id || bankAccounts[0]?.id || '');
      setIsAlreadyPaid(false);
      setSearchQuery('');
      setSelectedRows({});
      setErrorMsg(null);
      idempotencyKeyRef.current = generateBatchKey();
    }
    wasOpenRef.current = open;
  }, [open, initialPeriod, fund?.currentPeriod, bankAccounts]);

  // Compute cycle-specific eligibility cleanly
  const cycleMemberInfoList = useMemo(() => {
    const normalizedCycle = (cyclePeriod || '').trim();
    const activeMembers = members
      .filter((m) => m.status === 'active')
      .sort((a, b) => a.name.localeCompare(b.name));

    return activeMembers.map((m) => {
      const memberCols = collections.filter(
        (c) =>
          (c.collectionPeriod || '').trim() === normalizedCycle &&
          ((c.memberId as any)?.id === m.id ||
            (c.memberId as any)?._id === m.id ||
            c.memberId === m.id)
      );
      const alreadyPaid = memberCols.reduce(
        (sum, c) => safeAdd(sum, c.actualAmountReceived || 0),
        0
      );
      const expected = m.totalExpectedPerPeriod || m.contributionPerChit || 5000;
      const remainingDue = Math.max(0, safeSubtract(expected, alreadyPaid));
      return {
        member: m,
        expected,
        alreadyPaid,
        remainingDue,
        isEligible: remainingDue > 0,
      };
    });
  }, [members, collections, cyclePeriod]);

  const eligibleMembers = useMemo(
    () => cycleMemberInfoList.filter((item) => item.isEligible),
    [cycleMemberInfoList]
  );

  const filteredEligibleMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return eligibleMembers;
    return eligibleMembers.filter((item) => item.member.name.toLowerCase().includes(q));
  }, [eligibleMembers, searchQuery]);

  const eligibleMap = useMemo(() => {
    const map = new Map<string, (typeof cycleMemberInfoList)[number]>();
    for (const item of eligibleMembers) {
      map.set(item.member.id, item);
    }
    return map;
  }, [eligibleMembers]);

  // Remove any previously selected member that is no longer eligible after switching cycle
  const handleCycleChange = (nextCycle: string) => {
    setCyclePeriod(nextCycle);
    setSelectedRows({});
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
  };

  const toggleMemberSelection = (memberId: string) => {
    const info = eligibleMap.get(memberId);
    if (!info) return;
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();

    setSelectedRows((prev) => {
      if (prev[memberId]) {
        const next = { ...prev };
        delete next[memberId];
        return next;
      }
      return {
        ...prev,
        [memberId]: {
          memberId,
          amountStr: info.remainingDue.toString(),
          paymentMethod: defaultPaymentMethod,
          notes: '',
        },
      };
    });
  };

  const handleSelectAllFiltered = () => {
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
    setSelectedRows((prev) => {
      const next = { ...prev };
      for (const item of filteredEligibleMembers) {
        if (!next[item.member.id]) {
          next[item.member.id] = {
            memberId: item.member.id,
            amountStr: item.remainingDue.toString(),
            paymentMethod: defaultPaymentMethod,
            notes: '',
          };
        }
      }
      return next;
    });
  };

  const handleDeselectAll = () => {
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
    setSelectedRows({});
  };

  const applyBatchDefaultMethod = (method: 'upi' | 'cash_in_hand') => {
    setDefaultPaymentMethod(method);
    idempotencyKeyRef.current = generateBatchKey();
    if (method === 'upi' && !receivingBankAccountId) {
      const designated = bankAccounts.find((a) => a.isChitFundAccount);
      setReceivingBankAccountId(designated?.id || bankAccounts[0]?.id || '');
    }
    // Synchronize all currently selected rows to the new default unless individually adjusted later
    setSelectedRows((prev) => {
      const next: Record<string, BulkCollectionRowState> = {};
      for (const [k, row] of Object.entries(prev)) {
        next[k] = { ...row, paymentMethod: method };
      }
      return next;
    });
  };

  const updateRowAmount = (memberId: string, amountStr: string) => {
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
    setSelectedRows((prev) => {
      const row = prev[memberId];
      if (!row) return prev;
      return { ...prev, [memberId]: { ...row, amountStr } };
    });
  };

  const updateRowMethod = (memberId: string, method: 'upi' | 'cash_in_hand') => {
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
    setSelectedRows((prev) => {
      const row = prev[memberId];
      if (!row) return prev;
      return { ...prev, [memberId]: { ...row, paymentMethod: method } };
    });
  };

  const removeSelectedRow = (memberId: string) => {
    setErrorMsg(null);
    idempotencyKeyRef.current = generateBatchKey();
    setSelectedRows((prev) => {
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
  };

  const selectedEntries = useMemo(() => {
    return Object.values(selectedRows)
      .map((row) => {
        const info = eligibleMap.get(row.memberId);
        if (!info) return null;
        const parsedAmount = parseFloat(row.amountStr);
        const validAmount = !isNaN(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
        const finalPaid = safeAdd(info.alreadyPaid, validAmount);
        const previewDue = Math.max(0, safeSubtract(info.expected, finalPaid));
        let previewStatus: 'invalid' | 'completed' | 'partial' | 'overpaid' = 'invalid';
        if (validAmount > 0) {
          if (finalPaid > info.expected) previewStatus = 'overpaid';
          else if (finalPaid === info.expected) previewStatus = 'completed';
          else previewStatus = 'partial';
        }
        return {
          row,
          info,
          parsedAmount,
          validAmount,
          previewDue,
          previewStatus,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.info.member.name.localeCompare(b.info.member.name));
  }, [selectedRows, eligibleMap]);

  const summaryMetrics = useMemo(() => {
    let totalExpected = 0;
    let totalAlreadyPaid = 0;
    let totalRemainingDue = 0;
    let totalNewCollection = 0;
    let totalNewUpi = 0;
    let totalNewCash = 0;
    let hasInvalidRow = false;

    for (const entry of selectedEntries) {
      totalExpected = safeAdd(totalExpected, entry.info.expected);
      totalAlreadyPaid = safeAdd(totalAlreadyPaid, entry.info.alreadyPaid);
      totalRemainingDue = safeAdd(totalRemainingDue, entry.info.remainingDue);
      if (entry.validAmount <= 0) {
        hasInvalidRow = true;
      } else {
        totalNewCollection = safeAdd(totalNewCollection, entry.validAmount);
        if (entry.row.paymentMethod === 'cash_in_hand') {
          totalNewCash = safeAdd(totalNewCash, entry.validAmount);
        } else {
          totalNewUpi = safeAdd(totalNewUpi, entry.validAmount);
        }
      }
    }

    return {
      selectedCount: selectedEntries.length,
      totalExpected,
      totalAlreadyPaid,
      totalRemainingDue,
      totalNewCollection,
      totalNewUpi,
      totalNewCash,
      hasInvalidRow,
    };
  }, [selectedEntries]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fund || submitting) return;
    setErrorMsg(null);

    if (selectedEntries.length === 0) {
      setErrorMsg('Please select at least one member to record payments.');
      return;
    }

    const invalidEntry = selectedEntries.find((entry) => entry.validAmount <= 0);
    if (invalidEntry) {
      setErrorMsg(`Please enter a valid positive payment amount for ${invalidEntry.info.member.name}.`);
      return;
    }

    const usesUpi = selectedEntries.some((entry) => entry.row.paymentMethod === 'upi');
    if (usesUpi && !isAlreadyPaid && !receivingBankAccountId && bankAccounts.length > 0) {
      setErrorMsg('Please select a receiving bank account for UPI payments.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-funds/${fund.id}/collections/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          collectionPeriod: cyclePeriod.trim(),
          collectionDate: parseDateInput(collectionDate).toISOString(),
          defaultPaymentMethod,
          defaultReceivingBankAccountId: usesUpi ? receivingBankAccountId || undefined : undefined,
          isAlreadyPaid,
          idempotencyKey: idempotencyKeyRef.current,
          items: selectedEntries.map((entry) => ({
            memberId: entry.info.member.id,
            actualAmountReceived: entry.validAmount,
            expectedAmount: entry.info.expected,
            paymentMethod: entry.row.paymentMethod,
            receivingBankAccountId:
              entry.row.paymentMethod === 'upi' ? receivingBankAccountId || undefined : undefined,
            isAlreadyPaid,
          })),
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        const data = json.data as BulkChitCollectionResponse;
        const currency = fund.currency || 'INR';
        toast.success(
          `Payments successfully recorded for ${data.recordedCount} member${data.recordedCount === 1 ? '' : 's'} (${formatCurrency(data.totalAmountCollected, currency)}).`
        );
        onOpenChange(false);
        await onSuccess();
        emitDataChange('accounts');
        emitDataChange('all');
      } else {
        const msg = json.error?.message || 'Failed to record bulk payments.';
        setErrorMsg(msg);
        toast.error(msg);
      }
    } catch {
      const msg = 'Network error while recording payments. Please retry safely.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const currency = fund?.currency || 'INR';
  const fullyPaidCountInCycle = cycleMemberInfoList.length - eligibleMembers.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="w-[calc(100vw-1rem)] sm:w-[calc(100vw-2rem)] max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-4 sm:px-6 pt-5 pb-3 border-b border-border shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-7">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold">Record Multiple Payments</DialogTitle>
                <DialogDescription className="text-xs">
                  Select multiple Chit Fund members, customize individual amounts or methods, and submit together.
                </DialogDescription>
              </div>
            </div>
            <Badge variant="outline" className="text-xs font-mono bg-purple-500/10 text-purple-400 border-purple-500/30">
              {formatCyclePillLabel(cyclePeriod)} ({cyclePeriod})
            </Badge>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
            {/* Batch Configuration Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Monthly Cycle *
                </label>
                <Select value={cyclePeriod} onValueChange={handleCycleChange}>
                  <SelectTrigger className="h-9 text-xs font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableCyclePeriods.map((cyc) => (
                      <SelectItem key={cyc} value={cyc} className="font-mono text-xs">
                        {formatCyclePillLabel(cyc)} ({cyc})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Payment Date *
                </label>
                <DatePicker
                  value={collectionDate}
                  onChange={(d) => setCollectionDate(d || formatDateToInput(new Date()))}
                  allowClear={false}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Default Method
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyBatchDefaultMethod('upi')}
                    className={`h-9 flex items-center justify-center gap-1 rounded-lg border text-xs font-semibold transition-all ${
                      defaultPaymentMethod === 'upi'
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-400'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5" />
                    UPI
                  </button>
                  <button
                    type="button"
                    onClick={() => applyBatchDefaultMethod('cash_in_hand')}
                    className={`h-9 flex items-center justify-center gap-1 rounded-lg border text-xs font-semibold transition-all ${
                      defaultPaymentMethod === 'cash_in_hand'
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted/40'
                    }`}
                  >
                    <Coins className="h-3.5 w-3.5" />
                    Cash
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Receiving Bank (UPI)
                </label>
                <Select
                  value={receivingBankAccountId || undefined}
                  onValueChange={setReceivingBankAccountId}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select bank account" />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id} className="text-xs">
                        {acc.accountName} {acc.isChitFundAccount ? '(Designated)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-2.5 pt-1 border-t border-border/60">
                <Checkbox
                  id="bulkAlreadyPaid"
                  checked={isAlreadyPaid}
                  onCheckedChange={(checked) => setIsAlreadyPaid(Boolean(checked))}
                />
                <label
                  htmlFor="bulkAlreadyPaid"
                  className="text-xs font-medium text-muted-foreground cursor-pointer select-none"
                >
                  <strong className="text-foreground">Already Paid / Historical Batch:</strong> Reclassify prior payments without modifying current bank or cash balances.
                </label>
              </div>
            </div>

            {/* Live Payment Summary Strip */}
            <div className="grid grid-cols-2 xsm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <div className="rounded-xl border border-border bg-card px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                  Selected Members
                </span>
                <span className="text-sm font-bold text-foreground font-mono">
                  {summaryMetrics.selectedCount} / {eligibleMembers.length}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-card px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                  Total Expected
                </span>
                <span className="text-sm font-bold text-foreground font-mono">
                  {formatCurrency(summaryMetrics.totalExpected, currency)}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-card px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                  Already Paid
                </span>
                <span className="text-sm font-bold text-muted-foreground font-mono">
                  {formatCurrency(summaryMetrics.totalAlreadyPaid, currency)}
                </span>
              </div>
              <div className="rounded-xl border border-border bg-card px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                  Remaining Due
                </span>
                <span className="text-sm font-bold text-amber-400 font-mono">
                  {formatCurrency(summaryMetrics.totalRemainingDue, currency)}
                </span>
              </div>
              <div className="col-span-2 xsm:col-span-1 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-purple-300 block font-semibold">
                  New Collection
                </span>
                <span className="text-sm font-extrabold text-emerald-400 font-mono">
                  {formatCurrency(summaryMetrics.totalNewCollection, currency)}
                </span>
                {(summaryMetrics.totalNewUpi > 0 || summaryMetrics.totalNewCash > 0) && (
                  <span className="text-[10px] text-muted-foreground block mt-0.5 font-mono">
                    UPI {formatCurrency(summaryMetrics.totalNewUpi, currency)} • Cash{' '}
                    {formatCurrency(summaryMetrics.totalNewCash, currency)}
                  </span>
                )}
              </div>
            </div>

            {/* Member Multi-Select Directory */}
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="p-3 border-b border-border/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 bg-muted/20">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-foreground">
                    1. Select Eligible Members ({eligibleMembers.length})
                  </span>
                  {fullyPaidCountInCycle > 0 && (
                    <Badge variant="outline" className="text-[10px] text-emerald-400 border-emerald-500/30">
                      {fullyPaidCountInCycle} already fully paid
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:flex-initial">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search member..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-8 w-full sm:w-44 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleSelectAllFiltered}
                    disabled={filteredEligibleMembers.length === 0}
                    className="h-8 text-[11px] px-2.5"
                  >
                    Select All
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={handleDeselectAll}
                    disabled={summaryMetrics.selectedCount === 0}
                    className="h-8 text-[11px] px-2.5"
                  >
                    Clear Selection
                  </Button>
                </div>
              </div>

              {eligibleMembers.length === 0 ? (
                <div className="p-6 text-center">
                  <CheckCircle2 className="h-7 w-7 text-emerald-400 mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-foreground">
                    All active members are already fully paid for {formatCyclePillLabel(cyclePeriod)}.
                  </p>
                </div>
              ) : filteredEligibleMembers.length === 0 ? (
                <div className="p-5 text-center text-xs text-muted-foreground">
                  No eligible members match &quot;{searchQuery}&quot;.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3">
                  {filteredEligibleMembers.map((item) => {
                    const checked = Boolean(selectedRows[item.member.id]);
                    return (
                      <label
                        key={item.member.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-purple-500/50 bg-purple-500/10 text-foreground'
                            : 'border-border bg-background hover:bg-muted/40'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleMemberSelection(item.member.id)}
                          />
                          <div className="min-w-0">
                            <span className="font-semibold block truncate">{item.member.name}</span>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              Paid {formatCurrency(item.alreadyPaid, currency)} /{' '}
                              {formatCurrency(item.expected, currency)}
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono font-bold text-amber-400 shrink-0">
                          {formatCurrency(item.remainingDue, currency)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Member Payment Editor */}
            {selectedEntries.length > 0 && (
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-border/70 bg-muted/20 flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">
                    2. Review &amp; Customize Payment Amounts ({selectedEntries.length})
                  </span>
                  <span className="text-[11px] text-muted-foreground hidden sm:inline">
                    Each member&apos;s amount and payment method can be adjusted independently
                  </span>
                </div>

                {/* Desktop Table Layout */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted/30 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="py-2.5 px-3">Member</th>
                        <th className="py-2.5 px-2 text-right">Expected</th>
                        <th className="py-2.5 px-2 text-right">Already Paid</th>
                        <th className="py-2.5 px-2 text-right">Remaining</th>
                        <th className="py-2.5 px-2 text-center">Method</th>
                        <th className="py-2.5 px-3 text-right">New Payment</th>
                        <th className="py-2.5 px-2 text-center">Status Preview</th>
                        <th className="py-2.5 px-2 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {selectedEntries.map(({ row, info, previewStatus }) => (
                        <tr key={info.member.id} className="hover:bg-muted/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">
                            {info.member.name}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-muted-foreground">
                            {formatCurrency(info.expected, currency)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-muted-foreground">
                            {formatCurrency(info.alreadyPaid, currency)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-amber-400">
                            {formatCurrency(info.remainingDue, currency)}
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            <div className="inline-flex rounded-md border border-border overflow-hidden">
                              <button
                                type="button"
                                onClick={() => updateRowMethod(info.member.id, 'upi')}
                                className={`px-2 py-1 text-[10px] font-semibold ${
                                  row.paymentMethod === 'upi'
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-background text-muted-foreground hover:bg-muted'
                                }`}
                              >
                                UPI
                              </button>
                              <button
                                type="button"
                                onClick={() => updateRowMethod(info.member.id, 'cash_in_hand')}
                                className={`px-2 py-1 text-[10px] font-semibold ${
                                  row.paymentMethod === 'cash_in_hand'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-background text-muted-foreground hover:bg-muted'
                                }`}
                              >
                                Cash
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              aria-label={`Payment amount for ${info.member.name}`}
                              value={row.amountStr}
                              onChange={(e) => updateRowAmount(info.member.id, e.target.value)}
                              className="h-8 w-28 rounded-lg border border-input bg-background px-2.5 text-right text-xs font-mono font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                            />
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                previewStatus === 'completed'
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                  : previewStatus === 'partial'
                                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                  : previewStatus === 'overpaid'
                                  ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                              }`}
                            >
                              {previewStatus === 'completed'
                                ? 'Fully Paid'
                                : previewStatus === 'partial'
                                ? 'Partially Paid'
                                : previewStatus === 'overpaid'
                                ? 'Overpaid'
                                : 'Invalid'}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeSelectedRow(info.member.id)}
                              aria-label={`Remove ${info.member.name}`}
                              className="h-7 w-7 text-muted-foreground hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Tablet Stacked Cards */}
                <div className="md:hidden divide-y divide-border/70">
                  {selectedEntries.map(({ row, info, previewStatus }) => (
                    <div key={info.member.id} className="p-3.5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-foreground truncate">{info.member.name}</h4>
                          <p className="text-[11px] font-mono text-muted-foreground">
                            Exp: {formatCurrency(info.expected, currency)} • Paid:{' '}
                            {formatCurrency(info.alreadyPaid, currency)} • Due:{' '}
                            <span className="text-amber-400 font-semibold">
                              {formatCurrency(info.remainingDue, currency)}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSelectedRow(info.member.id)}
                          aria-label={`Remove ${info.member.name}`}
                          className="p-1 text-muted-foreground hover:text-rose-500"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 xsm:grid-cols-2 gap-2.5 items-end">
                        <div className="space-y-1">
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                            Payment Amount
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            aria-label={`Payment amount for ${info.member.name}`}
                            value={row.amountStr}
                            onChange={(e) => updateRowAmount(info.member.id, e.target.value)}
                            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm font-mono font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex rounded-lg border border-border overflow-hidden">
                            <button
                              type="button"
                              onClick={() => updateRowMethod(info.member.id, 'upi')}
                              className={`px-2.5 py-1.5 text-xs font-semibold ${
                                row.paymentMethod === 'upi'
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-background text-muted-foreground'
                              }`}
                            >
                              UPI
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRowMethod(info.member.id, 'cash_in_hand')}
                              className={`px-2.5 py-1.5 text-xs font-semibold ${
                                row.paymentMethod === 'cash_in_hand'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-background text-muted-foreground'
                              }`}
                            >
                              Cash
                            </button>
                          </div>

                          <Badge
                            variant="outline"
                            className={`text-[10px] shrink-0 ${
                              previewStatus === 'completed'
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : previewStatus === 'partial'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                : previewStatus === 'overpaid'
                                ? 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {previewStatus === 'completed'
                              ? 'Fully Paid'
                              : previewStatus === 'partial'
                              ? 'Partial'
                              : previewStatus === 'overpaid'
                              ? 'Overpaid'
                              : 'Invalid'}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-400 font-medium">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Sticky Dialog Footer */}
          <DialogFooter className="px-4 sm:px-6 py-3.5 border-t border-border bg-card shrink-0 flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="text-xs text-muted-foreground text-center sm:text-left">
              {summaryMetrics.selectedCount > 0 ? (
                <span>
                  Recording <strong className="text-foreground">{summaryMetrics.selectedCount}</strong> payment
                  {summaryMetrics.selectedCount === 1 ? '' : 's'} totaling{' '}
                  <strong className="text-emerald-400 font-mono">
                    {formatCurrency(summaryMetrics.totalNewCollection, currency)}
                  </strong>
                </span>
              ) : (
                <span>Select members above to build a collection batch</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || summaryMetrics.selectedCount === 0 || summaryMetrics.hasInvalidRow}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                {submitting
                  ? `Recording ${summaryMetrics.selectedCount} Payments...`
                  : 'Record All Payments'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
