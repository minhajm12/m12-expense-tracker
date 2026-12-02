'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from '@/components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import {
  CreditCard as CreditCardIcon,
  Plus,
  RefreshCw,
  ArrowDownLeft,
  RotateCcw,
  Calendar,
  ShieldCheck,
  Percent,
  CheckCircle2,
  FileText,
  Pencil,
  Sparkles,
} from 'lucide-react';
import {
  CreditCard,
  CreditCardNetwork,
  CreditCardRepaymentMode,
  BankAccount,
  CreditCardStatement,
  formatCurrency,
  parseDateInput,
  formatDateToInput,
} from '@finora/shared';
import { emitDataChange, useDataSync } from '@/lib/data-sync';
import { cachedFetch, getCachedData } from '@/lib/api-cache';
import { CreditCardVisual } from '@/components/credit-cards/credit-card-visual';

function formatCycleDate(dateStr?: string): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function CreditCardsPage() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
  const cardsUrl = `${getApiUrl()}/api/v1/credit-cards`;
  const accsUrl = `${getApiUrl()}/api/v1/accounts`;

  const cachedCards = typeof window !== 'undefined' ? getCachedData<CreditCard[]>(cardsUrl) : null;
  const cachedAccs = typeof window !== 'undefined' ? getCachedData<BankAccount[]>(accsUrl) : null;

  const [cards, setCards] = useState<CreditCard[]>(cachedCards ? cachedCards.data : []);
  const [accounts, setAccounts] = useState<BankAccount[]>(cachedAccs ? cachedAccs.data : []);
  const [loading, setLoading] = useState(!cachedCards);

  // Modals
  const [showAddCardModal, setShowAddCardModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showRepaymentModal, setShowRepaymentModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [selectedCardForAction, setSelectedCardForAction] = useState<CreditCard | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Add Card Form State
  const [cardNickname, setCardNickname] = useState('');
  const [issuingBank, setIssuingBank] = useState('');
  const [network, setNetwork] = useState<CreditCardNetwork>(CreditCardNetwork.VISA);
  const [lastFourDigits, setLastFourDigits] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [closingDay, setClosingDay] = useState('15');
  const [gracePeriodDays, setGracePeriodDays] = useState('15');
  const [openingOutstanding, setOpeningOutstanding] = useState('0');
  const [openingOutstandingDate, setOpeningOutstandingDate] = useState(() => formatDateToInput(new Date()));

  // Edit Card Form State
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editNickname, setEditNickname] = useState('');
  const [editBank, setEditBank] = useState('');
  const [editNetwork, setEditNetwork] = useState<CreditCardNetwork>(CreditCardNetwork.VISA);
  const [editLastFour, setEditLastFour] = useState('');
  const [editLimit, setEditLimit] = useState('');
  const [editClosingDay, setEditClosingDay] = useState('15');
  const [editGracePeriodDays, setEditGracePeriodDays] = useState('15');
  const [editAnnualFee, setEditAnnualFee] = useState('0');
  const [editRewards, setEditRewards] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Repayment Form State
  const [repaymentCardId, setRepaymentCardId] = useState('');
  const [repaymentSourceAccountId, setRepaymentSourceAccountId] = useState('');
  const [repaymentAmount, setRepaymentAmount] = useState('');
  const [repaymentNotes, setRepaymentNotes] = useState('');
  const [repaymentMode, setRepaymentMode] = useState<CreditCardRepaymentMode>(CreditCardRepaymentMode.FULL_CURRENT);
  const [applyRedemption, setApplyRedemption] = useState(false);
  const [redemptionCredit, setRedemptionCredit] = useState('');
  const [redemptionNotes, setRedemptionNotes] = useState('');

  // Refund Form State
  const [refundTitle, setRefundTitle] = useState('');
  const [refundAmount, setRefundAmount] = useState('');

  const fetchData = async (forceNetwork = false) => {
    const cachedC = getCachedData<CreditCard[]>(cardsUrl);
    if (!cachedC) {
      setLoading(true);
    }
    try {
      const [cardsData, accsData] = await Promise.all([
        cachedFetch<CreditCard[]>(cardsUrl, undefined, {
          staleTime: 30000,
          cacheTime: 300000,
          topics: ['credit-cards', 'all'],
          force: forceNetwork,
        }),
        cachedFetch<BankAccount[]>(accsUrl, undefined, {
          staleTime: 60000,
          cacheTime: 300000,
          topics: ['accounts', 'all'],
          force: forceNetwork,
        }),
      ]);

      if (cardsData && Array.isArray(cardsData)) {
        setCards(cardsData);
        if (cardsData.length > 0 && !repaymentCardId) {
          setRepaymentCardId(cardsData[0].id);
        }
      }
      if (accsData && Array.isArray(accsData)) {
        setAccounts(accsData);
        if (accsData.length > 0 && !repaymentSourceAccountId) {
          setRepaymentSourceAccountId(accsData[0].id);
        }
      }
    } catch {
      toast.error('Network error loading credit card information');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchData();
    } else {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useDataSync(fetchData, ['credit-cards', 'transactions', 'accounts']);

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardNickname || !issuingBank || !creditLimit) {
      toast.error('Nickname, bank, and limit are required');
      return;
    }

    setSubmitting(true);
    try {
      const parsedOpeningOutstanding = parseFloat(openingOutstanding) || 0;
      const res = await fetch(`${getApiUrl()}/api/v1/credit-cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          cardNickname,
          issuingBank,
          network,
          lastFourDigits: lastFourDigits || undefined,
          creditLimit: parseFloat(creditLimit),
          billingCycleClosingDay: parseInt(closingDay, 10),
          gracePeriodDays: parseInt(gracePeriodDays, 10) || 15,
          openingOutstanding: parsedOpeningOutstanding,
          openingOutstandingDate: openingOutstandingDate
            ? parseDateInput(openingOutstandingDate).toISOString()
            : new Date().toISOString(),
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Credit card "${cardNickname}" added successfully!`);
        setShowAddCardModal(false);
        setCardNickname('');
        setIssuingBank('');
        setLastFourDigits('');
        setCreditLimit('');
        setClosingDay('15');
        setGracePeriodDays('15');
        setOpeningOutstanding('0');
        setOpeningOutstandingDate(formatDateToInput(new Date()));
        fetchData();
      } else {
        toast.error(json.error?.message || 'Failed to create credit card');
      }
    } catch {
      toast.error('Network error creating card');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEditCard = (card: CreditCard) => {
    setEditingCardId(card.id);
    setEditNickname(card.cardNickname);
    setEditBank(card.issuingBank);
    setEditNetwork(card.network);
    setEditLastFour(card.lastFourDigits || '');
    setEditLimit(card.creditLimit.toString());
    setEditClosingDay(card.billingCycleClosingDay.toString());
    setEditGracePeriodDays((card.gracePeriodDays ?? 15).toString());
    setEditAnnualFee((card.annualFee || 0).toString());
    setEditRewards(card.rewardsNotes || '');
    setEditNotes(card.notes || '');
    setShowEditModal(true);
  };

  const handleUpdateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCardId || !editNickname || !editBank || !editLimit) {
      toast.error('Card nickname, bank, and credit limit are required');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/credit-cards/${editingCardId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          cardNickname: editNickname,
          issuingBank: editBank,
          network: editNetwork,
          lastFourDigits: editLastFour || undefined,
          creditLimit: parseFloat(editLimit),
          billingCycleClosingDay: parseInt(editClosingDay, 10),
          gracePeriodDays: parseInt(editGracePeriodDays, 10) || 15,
          annualFee: parseFloat(editAnnualFee) || 0,
          rewardsNotes: editRewards || undefined,
          notes: editNotes || undefined,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Credit card "${editNickname}" updated successfully!`);
        setShowEditModal(false);
        setEditingCardId(null);
        fetchData();
      } else {
        toast.error(json.error?.message || 'Failed to update credit card');
      }
    } catch {
      toast.error('Network error updating card');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedCard = cards.find((c) => c.id === repaymentCardId);
    if (!repaymentCardId || !repaymentSourceAccountId) {
      toast.error('Please select card and source bank account');
      return;
    }

    const outstanding = selectedCard?.currentOutstanding || 0;
    const prevCycleDue = selectedCard?.previousCycleOutstanding ?? 0;
    const stmtDue = selectedCard?.latestStatementRemaining ?? prevCycleDue;

    let liabilitySettled = 0;
    if (repaymentMode === CreditCardRepaymentMode.FULL_CURRENT) {
      liabilitySettled = outstanding;
    } else if (repaymentMode === CreditCardRepaymentMode.PREVIOUS_CYCLE) {
      liabilitySettled = prevCycleDue;
    } else if (repaymentMode === CreditCardRepaymentMode.STATEMENT_DUE) {
      liabilitySettled = stmtDue;
    } else {
      liabilitySettled = parseFloat(repaymentAmount);
    }

    if (isNaN(liabilitySettled) || liabilitySettled <= 0) {
      toast.error('Repayment liability amount must be greater than 0');
      return;
    }
    if (selectedCard && liabilitySettled > outstanding) {
      toast.error(`Liability settled cannot exceed current outstanding balance of ₹${outstanding}`);
      return;
    }

    const redemptionNum = applyRedemption ? parseFloat(redemptionCredit) || 0 : 0;
    if (applyRedemption && (isNaN(redemptionNum) || redemptionNum <= 0)) {
      toast.error('Please enter a valid redemption credit amount greater than 0');
      return;
    }
    if (applyRedemption && redemptionNum > liabilitySettled) {
      toast.error(`Redemption credit (₹${redemptionNum}) cannot exceed settled liability (₹${liabilitySettled})`);
      return;
    }

    const actualBankPayment = Math.max(0, liabilitySettled - redemptionNum);

    setSubmitting(true);
    try {
      const idempotencyKey = `repay-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const res = await fetch(`${getApiUrl()}/api/v1/credit-cards/repayment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          creditCardId: repaymentCardId,
          sourceAccountId: repaymentSourceAccountId,
          repaymentMode,
          amount: actualBankPayment,
          liabilitySettled,
          redemptionCredit: redemptionNum,
          redemptionNotes: applyRedemption ? redemptionNotes.trim() || undefined : undefined,
          isFullRepayment: repaymentMode === CreditCardRepaymentMode.FULL_CURRENT && !applyRedemption,
          date: parseDateInput(new Date()).toISOString(),
          notes: repaymentNotes || undefined,
          idempotencyKey,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(
          applyRedemption
            ? `Repayment posted! ₹${liabilitySettled.toLocaleString()} settled (₹${actualBankPayment.toLocaleString()} paid from bank, ₹${redemptionNum.toLocaleString()} redeemed).`
            : repaymentMode === CreditCardRepaymentMode.FULL_CURRENT
              ? 'Full repayment posted! Card outstanding completely settled.'
              : 'Repayment posted! Liability settled and available credit restored.'
        );
        setShowRepaymentModal(false);
        setRepaymentAmount('');
        setRepaymentNotes('');
        setApplyRedemption(false);
        setRedemptionCredit('');
        setRedemptionNotes('');
        setRepaymentMode(CreditCardRepaymentMode.FULL_CURRENT);
        fetchData();
        emitDataChange('credit-cards');
      } else {
        toast.error(json.error?.message || 'Repayment failed');
      }
    } catch {
      toast.error('Network error posting repayment');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCardForAction || !refundAmount || !refundTitle) {
      toast.error('Refund amount and title are required');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `refund-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const res = await fetch(`${getApiUrl()}/api/v1/credit-cards/${selectedCardForAction.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          amount: parseFloat(refundAmount),
          title: refundTitle,
          idempotencyKey,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success('Refund recorded! Card balance reduced consistently.');
        setShowRefundModal(false);
        setRefundAmount('');
        setRefundTitle('');
        fetchData();
        emitDataChange('credit-cards');
      } else {
        toast.error(json.error?.message || 'Refund failed');
      }
    } catch {
      toast.error('Network error recording refund');
    } finally {
      setSubmitting(false);
    }
  };

  const totalOutstanding = cards.reduce((sum, c) => sum + (c.currentOutstanding || 0), 0);
  const totalLimit = cards.reduce((sum, c) => sum + (c.creditLimit || 0), 0);
  const totalAvailable = cards.reduce((sum, c) => sum + (c.availableCredit || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Credit Card Management</h1>
            <Badge variant="default">{cards.length} Cards</Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Double-entry liability accounting: purchases count as expenses once; repayments settle debt without double-counting
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cards.length > 0 && accounts.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowRepaymentModal(true)}
              className="gap-2"
            >
              <ArrowDownLeft className="h-4 w-4" />
              Pay Card Bill
            </Button>
          )}
          <Button onClick={() => setShowAddCardModal(true)} size="sm" className="gap-2">
            <Plus className="h-4 w-4" />
            Add Credit Card
          </Button>
        </div>
      </div>

      {/* Aggregate Cards Overview Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-card border-border shadow-sm">
          <CardContent className="p-5 sm:p-6">
            <p className="text-xs uppercase font-semibold tracking-wider text-muted-foreground">
              Total Outstanding Debt
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#CC0000] mt-1 font-mono">
              {formatCurrency(totalOutstanding, user?.currency || 'INR')}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              {totalLimit > 0 ? `${Math.round((totalOutstanding / totalLimit) * 100)}% total credit utilization` : 'No active limits'}
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card border-border shadow-sm">
          <CardContent className="p-5 sm:p-6">
            <p className="text-xs uppercase font-semibold tracking-wider text-muted-foreground">
              Total Available Credit
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#05A100] mt-1 font-mono">
              {formatCurrency(totalAvailable, user?.currency || 'INR')}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Aggregate unused credit line ready for deployment
            </p>
          </CardContent>
        </Card>

        <Card className="bg-card border-purple-500/25 bg-purple-500/[0.03] shadow-sm">
          <CardContent className="p-5 sm:p-6">
            <p className="text-xs uppercase font-semibold tracking-wider text-purple-400">
              Total Credit Limit
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground mt-1 font-mono">
              {formatCurrency(totalLimit, user?.currency || 'INR')}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Across {cards.length} active credit {cards.length === 1 ? 'facility' : 'facilities'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Credit Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          <Skeleton className="h-[420px] w-full rounded-2xl" />
          <Skeleton className="h-[420px] w-full rounded-2xl" />
          <Skeleton className="h-[420px] w-full rounded-2xl hidden xl:block" />
        </div>
      ) : cards.length === 0 ? (
        <EmptyState
          icon={CreditCardIcon}
          title="No credit cards registered"
          description="Add your first card to record credit purchases, track billing cycles, and settle repayments seamlessly."
          actionLabel="Add Credit Card"
          onAction={() => setShowAddCardModal(true)}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6">
          {cards.map((c, idx) => {
            const utilization = c.creditLimit > 0 ? Math.round((c.currentOutstanding / c.creditLimit) * 100) : 0;

            return (
              <div
                key={c.id}
                className="rounded-2xl border border-border bg-card shadow-sm hover:border-purple-500/40 transition-all p-3.5 sm:p-4 flex flex-col justify-between gap-4"
              >
                {/* Realistic M12 Credit Card Face */}
                <CreditCardVisual
                  card={c}
                  cardholderName={user?.fullName}
                  variantIndex={idx}
                  onClick={() => router.push(`/credit-cards/${c.id}`)}
                />

                {/* Supporting Financial Summary Panel */}
                <div className="space-y-3 px-0.5">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                        Current Outstanding
                      </p>
                      <p className="text-xl font-black text-[#CC0000] font-mono">
                        {formatCurrency(c.currentOutstanding, 'INR')}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                        Available Credit
                      </p>
                      <p className="text-lg font-bold text-foreground font-mono">
                        {formatCurrency(c.availableCredit, 'INR')}
                      </p>
                    </div>
                  </div>

                  {/* Cycle Outstanding Pills */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl bg-muted/40 p-2.5 border border-border/70">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground block font-semibold">
                        Previous-Cycle
                      </span>
                      <span className="font-mono font-bold text-foreground mt-0.5 block">
                        {formatCurrency(c.previousCycleOutstanding ?? 0, 'INR')}
                      </span>
                    </div>
                    <div className="rounded-xl bg-muted/40 p-2.5 border border-border/70">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground block font-semibold">
                        Ongoing-Cycle
                      </span>
                      <span className="font-mono font-bold text-foreground mt-0.5 block">
                        {formatCurrency(c.ongoingCycleOutstanding ?? 0, 'INR')}
                      </span>
                    </div>
                  </div>

                  {/* Utilization Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>Credit Utilization</span>
                      <span className={utilization > 70 ? 'text-amber-500 font-bold font-mono' : 'text-foreground font-medium font-mono'}>
                        {utilization}% &bull; Limit {formatCurrency(c.creditLimit, 'INR')}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          utilization > 80
                            ? 'bg-[#CC0000]'
                            : utilization > 50
                            ? 'bg-amber-500'
                            : 'bg-purple-500'
                        }`}
                        style={{ width: `${Math.min(utilization, 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Billing Information: Previous Cycle & Current Cycle Dates */}
                  <div className="rounded-xl bg-muted/30 border border-border/80 p-2.5 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground font-semibold border-b border-border/60 pb-1">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-purple-400" />
                        Billing Information
                      </span>
                      <span>Grace: {c.gracePeriodDays ?? 15}d</span>
                    </div>
                    <div className="grid grid-cols-1 xsm:grid-cols-2 gap-2">
                      {/* Previous Cycle */}
                      <div className="space-y-0.5 rounded-lg bg-background/60 p-2 border border-border/60">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
                          Previous Cycle
                        </span>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-muted-foreground">Closing:</span>
                          <span className="font-mono font-semibold text-foreground whitespace-nowrap">
                            {formatCycleDate(c.previousClosingDate)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-muted-foreground">Due:</span>
                          <span className="font-mono font-semibold text-amber-500 whitespace-nowrap">
                            {formatCycleDate(c.previousPaymentDueDate)}
                          </span>
                        </div>
                      </div>

                      {/* Current Cycle */}
                      <div className="space-y-0.5 rounded-lg bg-purple-500/[0.05] p-2 border border-purple-500/25">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-purple-400 block">
                          Current Cycle
                        </span>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-muted-foreground">Closing:</span>
                          <span className="font-mono font-semibold text-foreground whitespace-nowrap">
                            {formatCycleDate(c.nextClosingDate)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-muted-foreground">Due:</span>
                          <span className="font-mono font-semibold text-[#05A100] whitespace-nowrap">
                            {formatCycleDate(c.nextPaymentDueDate)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70 px-0.5">
                  <button
                    type="button"
                    onClick={() => router.push(`/credit-cards/${c.id}`)}
                    className="text-xs font-semibold text-purple-400 hover:text-purple-300 transition-colors"
                  >
                    Details &rarr;
                  </button>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenEditCard(c);
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 flex items-center gap-1"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardForAction(c);
                        setShowRefundModal(true);
                      }}
                      className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2"
                    >
                      Refund
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRepaymentCardId(c.id);
                        setRepaymentMode(CreditCardRepaymentMode.FULL_CURRENT);
                        setRepaymentAmount(c.currentOutstanding.toString());
                        setShowRepaymentModal(true);
                      }}
                      className="text-xs text-foreground hover:text-[#05A100] font-semibold underline underline-offset-2"
                    >
                      Repay
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Credit Card Modal */}
      <Dialog open={showAddCardModal} onOpenChange={setShowAddCardModal}>
        <DialogContent className="max-w-lg md:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Credit Card</DialogTitle>
            <DialogDescription>
              M12 Expense Tracker tracks card liabilities securely without requiring full card numbers, CVVs, or PINs.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCard} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Card Nickname *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Infinia Metal, Sapphire"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={cardNickname}
                  onChange={(e) => setCardNickname(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Issuing Bank *
                </label>
                <input
                  type="text"
                  placeholder="e.g. HDFC Bank, Chase, SBI"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={issuingBank}
                  onChange={(e) => setIssuingBank(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Network
                </label>
                <Select
                  value={network}
                  onValueChange={(val) => setNetwork(val as CreditCardNetwork)}
                >
                  <SelectTrigger className="h-10 text-sm uppercase">
                    <SelectValue placeholder="Network" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(CreditCardNetwork).map((n) => (
                      <SelectItem key={n} value={n} className="uppercase">
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Last 4 Digits (Optional)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="4321"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={lastFourDigits}
                  onChange={(e) => setLastFourDigits(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Credit Limit *
                </label>
                <input
                  type="number"
                  step="1"
                  placeholder="100000"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Cycle Closing Day (1-31) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={closingDay}
                  onChange={(e) => setClosingDay(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Grace Period (Days) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={gracePeriodDays}
                  onChange={(e) => setGracePeriodDays(e.target.value)}
                  required
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground -mt-1">
              Number of calendar days after the statement closing date before payment is due.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Opening Outstanding (if any)
                </label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={openingOutstanding}
                  onChange={(e) => setOpeningOutstanding(e.target.value)}
                />
              </div>

              {parseFloat(openingOutstanding) > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Outstanding As Of Date *
                  </label>
                  <DatePicker
                    value={openingOutstandingDate}
                    onChange={setOpeningOutstandingDate}
                    placeholder="Select date of outstanding balance"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Accurately places the opening balance in its appropriate billing cycle.
                  </p>
                </div>
              )}
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setShowAddCardModal(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Save Credit Card
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Repayment Modal */}
      <Dialog open={showRepaymentModal} onOpenChange={setShowRepaymentModal}>
        <DialogContent className="max-w-lg max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="p-6 pb-4 border-b border-border shrink-0">
            <DialogTitle>Credit Card Repayment</DialogTitle>
            <DialogDescription>
              Settle credit card liability from a bank account. Reduces bank balance and card outstanding without counting as a second expense.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRepayment} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 space-y-4 min-h-0">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Target Credit Card *
                </label>
                <Select
                  value={repaymentCardId || undefined}
                  onValueChange={setRepaymentCardId}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select Credit Card *" />
                  </SelectTrigger>
                  <SelectContent>
                    {cards.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.cardNickname} (Outstanding: {formatCurrency(c.currentOutstanding, 'INR')})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Source Bank Account *
                </label>
                <Select
                  value={repaymentSourceAccountId || undefined}
                  onValueChange={setRepaymentSourceAccountId}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select Bank Account *" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.accountName} (Balance: {formatCurrency(acc.currentBalance, acc.currency)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Repayment Card Balance Overview */}
              {(() => {
                const selectedCard = cards.find((c) => c.id === repaymentCardId);
                if (!selectedCard) return null;
                return (
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">Total Outstanding</span>
                      <span className="text-lg font-black text-[#CC0000]">
                        {formatCurrency(selectedCard.currentOutstanding, 'INR')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800 text-xs">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">Previous-Cycle Due</span>
                        <span className="font-mono font-bold text-slate-200">
                          {formatCurrency(selectedCard.previousCycleOutstanding ?? 0, 'INR')}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">Ongoing-Cycle</span>
                        <span className="font-mono font-bold text-slate-200">
                          {formatCurrency(selectedCard.ongoingCycleOutstanding ?? 0, 'INR')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Repayment Mode Selection */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                  Repayment Mode *
                </label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(() => {
                    const selectedCard = cards.find((c) => c.id === repaymentCardId);
                    const total = selectedCard?.currentOutstanding || 0;
                    const prev = selectedCard?.previousCycleOutstanding ?? 0;
                    const stmt = selectedCard?.latestStatementRemaining ?? prev;

                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setRepaymentMode(CreditCardRepaymentMode.FULL_CURRENT)}
                          className={`p-2.5 rounded-lg border text-left transition-all ${
                            repaymentMode === CreditCardRepaymentMode.FULL_CURRENT
                              ? 'border-primary bg-primary/10 text-primary font-bold'
                              : 'border-border/60 hover:bg-muted/40 text-muted-foreground'
                          }`}
                        >
                          <div className="font-semibold text-foreground text-xs">Full Outstanding</div>
                          <div className="font-mono text-[11px] text-[#CC0000]">{formatCurrency(total, 'INR')}</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRepaymentMode(CreditCardRepaymentMode.PREVIOUS_CYCLE)}
                          className={`p-2.5 rounded-lg border text-left transition-all ${
                            repaymentMode === CreditCardRepaymentMode.PREVIOUS_CYCLE
                              ? 'border-primary bg-primary/10 text-primary font-bold'
                              : 'border-border/60 hover:bg-muted/40 text-muted-foreground'
                          }`}
                        >
                          <div className="font-semibold text-foreground text-xs">Previous-Cycle</div>
                          <div className="font-mono text-[11px] text-foreground">{formatCurrency(prev, 'INR')}</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRepaymentMode(CreditCardRepaymentMode.STATEMENT_DUE)}
                          className={`p-2.5 rounded-lg border text-left transition-all ${
                            repaymentMode === CreditCardRepaymentMode.STATEMENT_DUE
                              ? 'border-primary bg-primary/10 text-primary font-bold'
                              : 'border-border/60 hover:bg-muted/40 text-muted-foreground'
                          }`}
                        >
                          <div className="font-semibold text-foreground text-xs">Statement Due</div>
                          <div className="font-mono text-[11px] text-foreground">{formatCurrency(stmt, 'INR')}</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRepaymentMode(CreditCardRepaymentMode.CUSTOM_PARTIAL)}
                          className={`p-2.5 rounded-lg border text-left transition-all ${
                            repaymentMode === CreditCardRepaymentMode.CUSTOM_PARTIAL
                              ? 'border-primary bg-primary/10 text-primary font-bold'
                              : 'border-border/60 hover:bg-muted/40 text-muted-foreground'
                          }`}
                        >
                          <div className="font-semibold text-foreground text-xs">Custom Partial</div>
                          <div className="text-[11px] text-muted-foreground">Specify amount</div>
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>

              {repaymentMode === CreditCardRepaymentMode.CUSTOM_PARTIAL && (
                <div className="space-y-1.5 animate-in fade-in duration-150">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Custom Repayment Amount *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="0.00"
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                    value={repaymentAmount}
                    onChange={(e) => setRepaymentAmount(e.target.value)}
                    required={repaymentMode === CreditCardRepaymentMode.CUSTOM_PARTIAL}
                  />
                </div>
              )}

              {/* Reward Points / Cashback Redemption Toggle */}
              <div className="pt-2 border-t border-border/60 space-y-3">
                <div className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    id="applyRedemptionCheckbox"
                    checked={applyRedemption}
                    onChange={(e) => setApplyRedemption(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring cursor-pointer"
                  />
                  <label
                    htmlFor="applyRedemptionCheckbox"
                    className="text-xs font-semibold leading-none cursor-pointer select-none text-foreground flex items-center gap-1.5"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Redeem Reward Points / Cashback against this Bill
                  </label>
                </div>

                {applyRedemption && (
                  <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/5 space-y-3 animate-in fade-in duration-150">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Redemption Credit Amount (₹) *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        placeholder="e.g. 750"
                        className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                        value={redemptionCredit}
                        onChange={(e) => setRedemptionCredit(e.target.value)}
                        required={applyRedemption}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Redemption Source / Remarks (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. HDFC Reward Points or Cred Cashback"
                        className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        value={redemptionNotes}
                        onChange={(e) => setRedemptionNotes(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Live Settlement & Bank Deduction Breakdown */}
              {(() => {
                const selectedCard = cards.find((c) => c.id === repaymentCardId);
                const prev = selectedCard?.previousCycleOutstanding ?? 0;
                const stmt = selectedCard?.latestStatementRemaining ?? prev;

                let previewSettled = 0;
                if (repaymentMode === CreditCardRepaymentMode.FULL_CURRENT) {
                  previewSettled = selectedCard?.currentOutstanding || 0;
                } else if (repaymentMode === CreditCardRepaymentMode.PREVIOUS_CYCLE) {
                  previewSettled = prev;
                } else if (repaymentMode === CreditCardRepaymentMode.STATEMENT_DUE) {
                  previewSettled = stmt;
                } else {
                  previewSettled = parseFloat(repaymentAmount) || 0;
                }

                const previewRedemption = applyRedemption ? parseFloat(redemptionCredit) || 0 : 0;
                const previewNetBank = Math.max(0, previewSettled - previewRedemption);
                const remainingDebt = Math.max(0, (selectedCard?.currentOutstanding || 0) - previewSettled);

                return (
                  <div className="p-3.5 rounded-xl border border-border bg-muted/30 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Card Liability Settled:</span>
                      <span className="font-mono font-bold text-foreground">
                        {formatCurrency(previewSettled, 'INR')}
                      </span>
                    </div>
                    {applyRedemption && (
                      <div className="flex items-center justify-between text-amber-500">
                        <span>Reward / Cashback Credit:</span>
                        <span className="font-mono font-bold">
                          - {formatCurrency(previewRedemption, 'INR')}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1.5 border-t border-border/60 text-sm font-semibold">
                      <span className="text-foreground">Actual Bank Deduction:</span>
                      <span className="font-mono font-bold text-emerald-500">
                        {formatCurrency(previewNetBank, 'INR')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5">
                      <span>Remaining Card Debt after Repayment:</span>
                      <span className="font-mono font-bold text-foreground">
                        {formatCurrency(remainingDebt, 'INR')}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground pt-0.5">
                      Only the net bank deduction is debited from your bank account. Card debt is settled by the full liability amount.
                    </p>
                  </div>
                );
              })()}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Monthly bill settlement"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={repaymentNotes}
                  onChange={(e) => setRepaymentNotes(e.target.value)}
                />
              </div>
            </div>

            <DialogFooter className="p-4 border-t border-border bg-muted/20 shrink-0">
              <Button type="button" variant="outline" onClick={() => setShowRepaymentModal(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Post Repayment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Refund Modal */}
      <Dialog
        open={Boolean(showRefundModal && selectedCardForAction)}
        onOpenChange={(open) => {
          if (!open) {
            setShowRefundModal(false);
            setSelectedCardForAction(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Merchant Refund</DialogTitle>
            <DialogDescription>
              Refund against {selectedCardForAction?.cardNickname}. Directly reduces card outstanding and net expense.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRefund} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Refund Description *
              </label>
              <input
                type="text"
                placeholder="e.g. Returned Item, Cancelled Flight"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={refundTitle}
                onChange={(e) => setRefundTitle(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Refund Amount *
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                required
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setShowRefundModal(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Post Refund
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Credit Card Modal */}
      <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Credit Card</DialogTitle>
            <DialogDescription>
              Update card limits, cycle dates, and nickname. Outstanding liabilities are preserved.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdateCard} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Card Nickname *
                </label>
                <input
                  type="text"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={editNickname}
                  onChange={(e) => setEditNickname(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Issuing Bank *
                </label>
                <input
                  type="text"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={editBank}
                  onChange={(e) => setEditBank(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Card Network
                </label>
                <Select
                  value={editNetwork}
                  onValueChange={(val) => setEditNetwork(val as CreditCardNetwork)}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Card Network" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(CreditCardNetwork).map((n) => (
                      <SelectItem key={n} value={n}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Last 4 Digits (Optional)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={editLastFour}
                  onChange={(e) => setEditLastFour(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Total Credit Limit *
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono font-bold"
                  value={editLimit}
                  onChange={(e) => setEditLimit(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Annual Fee
                </label>
                <input
                  type="number"
                  step="0.01"
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={editAnnualFee}
                  onChange={(e) => setEditAnnualFee(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Cycle Closing Day (1-31) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={editClosingDay}
                  onChange={(e) => setEditClosingDay(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Grace Period (Days) *
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-mono"
                  value={editGracePeriodDays}
                  onChange={(e) => setEditGracePeriodDays(e.target.value)}
                  required
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground -mt-1">
              Number of calendar days after the statement closing date before payment is due.
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Rewards / Notes (Optional)
              </label>
              <textarea
                placeholder="e.g. 5% cashback on groceries and dining..."
                className="flex min-h-[60px] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={editRewards}
                onChange={(e) => setEditRewards(e.target.value)}
              />
            </div>

            <DialogFooter className="pt-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setShowEditModal(false)}>
                Cancel
              </Button>
              <Button type="submit" isLoading={submitting}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
