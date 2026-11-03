'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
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
import {
  AlertTriangle,
  RotateCcw,
  Trash2,
  Trophy,
  Sparkles,
  TrendingUp,
  Coins,
  HandCoins,
  Landmark,
  ShieldCheck,
  UserX,
  Database,
} from 'lucide-react';
import { emitDataChange } from '@/lib/data-sync';

export default function ResetDeletePage() {
  const router = useRouter();
  const { user, refreshUser, logout } = useAuth();

  // Feature availability derived from user saved configuration
  const isChitFundEnabled = user?.modulePreferences?.chitFund !== false;
  const isInvestmentEnabled = user?.modulePreferences?.investment !== false;
  const isLendingBorrowingEnabled = user?.modulePreferences?.lendingBorrowing !== false;
  const isEmiEnabled = user?.modulePreferences?.emi !== false;

  // Investment Reset State
  const [investmentsList, setInvestmentsList] = useState<any[]>([]);
  const [loadingInvestmentsList, setLoadingInvestmentsList] = useState(false);
  const [selectedInvestmentId, setSelectedInvestmentId] = useState<string>('');
  const [showResetSingleInvestmentModal, setShowResetSingleInvestmentModal] = useState(false);
  const [isResettingSingleInvestment, setIsResettingSingleInvestment] = useState(false);
  const [showResetAllInvestmentsModal, setShowResetAllInvestmentsModal] = useState(false);
  const [confirmationPhraseInvestments, setConfirmationPhraseInvestments] = useState('');
  const [isResettingAllInvestments, setIsResettingAllInvestments] = useState(false);

  // Chit Fund & Cycle Reset State
  const [fund, setFund] = useState<any>(null);
  const [cycles, setCycles] = useState<any[]>([]);
  const [loadingCycles, setLoadingCycles] = useState(false);
  const [selectedCyclePeriod, setSelectedCyclePeriod] = useState<string>('');
  const [resetReason, setResetReason] = useState<string>('');
  const [showResetFundModal, setShowResetFundModal] = useState(false);
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [isResettingFund, setIsResettingFund] = useState(false);
  const [showResetCycleModal, setShowResetCycleModal] = useState(false);
  const [isResettingCycle, setIsResettingCycle] = useState(false);

  // Winner Reset State
  const [showResetWinnerModal, setShowResetWinnerModal] = useState(false);
  const [winnerCycles, setWinnerCycles] = useState<any[]>([]);
  const [loadingWinnerCycles, setLoadingWinnerCycles] = useState(false);
  const [selectedWinnerCycleId, setSelectedWinnerCycleId] = useState<string>('');
  const [isResettingWinner, setIsResettingWinner] = useState(false);

  // Lending & Borrowing Reset State
  const [showResetLendingModal, setShowResetLendingModal] = useState(false);
  const [confirmationPhraseLending, setConfirmationPhraseLending] = useState('');
  const [isResettingLending, setIsResettingLending] = useState(false);

  // EMI Reset State
  const [showResetEmiModal, setShowResetEmiModal] = useState(false);
  const [confirmationPhraseEmi, setConfirmationPhraseEmi] = useState('');
  const [isResettingEmi, setIsResettingEmi] = useState(false);

  // Reset All Financial Data State
  const [showOptionBModal, setShowOptionBModal] = useState(false);
  const [confirmationPhraseB, setConfirmationPhraseB] = useState('');
  const [passwordB, setPasswordB] = useState('');
  const [isResettingB, setIsResettingB] = useState(false);

  // Permanent Account Deletion State
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [confirmationPhraseDeleteAccount, setConfirmationPhraseDeleteAccount] = useState('');
  const [deleteAccountPassword, setDeleteAccountPassword] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const getApiUrl = () => process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
  const getAuthHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
  });

  // Fetch investments when modal or page opens
  const fetchInvestments = async () => {
    setLoadingInvestmentsList(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/investments`, { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.success) {
        setInvestmentsList(json.data || []);
      }
    } catch {
      // Ignored
    } finally {
      setLoadingInvestmentsList(false);
    }
  };

  // Fetch Chit Fund cycles
  const fetchCycles = async () => {
    setLoadingCycles(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund/cycles`, { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.success) {
        setCycles(json.data || []);
      }
    } catch {
      // Ignored
    } finally {
      setLoadingCycles(false);
    }
  };

  // Fetch Chit Fund details
  const fetchFund = async () => {
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund`, { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.success) {
        setFund(json.data);
      }
    } catch {
      // Ignored
    }
  };

  useEffect(() => {
    if (isInvestmentEnabled) fetchInvestments();
    if (isChitFundEnabled) {
      fetchFund();
      fetchCycles();
    }
  }, [isInvestmentEnabled, isChitFundEnabled]);

  // Execute Single Investment Reset
  const handleExecuteResetSingleInvestment = async () => {
    if (!selectedInvestmentId) return;
    setIsResettingSingleInvestment(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/investments/${selectedInvestmentId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Investment deleted and records cleared');
        setShowResetSingleInvestmentModal(false);
        setSelectedInvestmentId('');
        fetchInvestments();
        emitDataChange('investments');
        emitDataChange('transactions');
      } else {
        toast.error(json.error?.message || 'Failed to delete investment');
      }
    } catch {
      toast.error('Network error during single investment reset');
    } finally {
      setIsResettingSingleInvestment(false);
    }
  };

  // Execute Reset All Investments
  const handleExecuteResetAllInvestments = async () => {
    if (confirmationPhraseInvestments !== 'RESET INVESTMENTS') {
      toast.error('Please type RESET INVESTMENTS to confirm');
      return;
    }
    setIsResettingAllInvestments(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/reset-investments`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ confirmationPhrase: 'RESET INVESTMENTS' }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'All investment records have been reset');
        setShowResetAllInvestmentsModal(false);
        setConfirmationPhraseInvestments('');
        fetchInvestments();
        emitDataChange('investments');
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset investments');
      }
    } catch {
      toast.error('Network error during investment reset');
    } finally {
      setIsResettingAllInvestments(false);
    }
  };

  // Execute Reset Chit Fund
  const handleExecuteResetFund = async () => {
    if (confirmationPhrase !== 'RESET CHIT FUND') {
      toast.error('Please type RESET CHIT FUND to confirm');
      return;
    }
    setIsResettingFund(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund/reset`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ confirmationPhrase: 'RESET CHIT FUND' }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Chit Fund has been reset');
        setShowResetFundModal(false);
        setConfirmationPhrase('');
        fetchFund();
        fetchCycles();
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset chit fund');
      }
    } catch {
      toast.error('Network error during chit fund reset');
    } finally {
      setIsResettingFund(false);
    }
  };

  // Execute Reset Cycle
  const handleExecuteResetCycle = async () => {
    if (!selectedCyclePeriod) return;
    setIsResettingCycle(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund/cycles/${selectedCyclePeriod}/reset`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ reason: resetReason || undefined }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Monthly cycle reset successfully');
        setShowResetCycleModal(false);
        setSelectedCyclePeriod('');
        setResetReason('');
        fetchCycles();
        fetchFund();
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset monthly cycle');
      }
    } catch {
      toast.error('Network error resetting cycle');
    } finally {
      setIsResettingCycle(false);
    }
  };

  // Open Winner Reset Modal
  const openResetWinnerModal = async () => {
    setShowResetWinnerModal(true);
    setLoadingWinnerCycles(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund/cycles`, { credentials: 'include' });
      const json = await res.json();
      if (res.ok && json.success) {
        const won = (json.data || []).filter((c: any) => c.winnerMemberId || c.isCompleted);
        setWinnerCycles(won);
      }
    } catch {
      // Ignored
    } finally {
      setLoadingWinnerCycles(false);
    }
  };

  // Execute Reset Winner
  const handleExecuteResetWinner = async () => {
    if (!selectedWinnerCycleId) return;
    setIsResettingWinner(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/chit-fund/cycles/${selectedWinnerCycleId}/reset-winner`, {
        method: 'POST',
        credentials: 'include',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Winner selection has been reset');
        setShowResetWinnerModal(false);
        setSelectedWinnerCycleId('');
        fetchCycles();
        fetchFund();
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset winner');
      }
    } catch {
      toast.error('Network error resetting winner');
    } finally {
      setIsResettingWinner(false);
    }
  };

  // Execute Reset Lending & Borrowing
  const handleExecuteResetLending = async () => {
    if (confirmationPhraseLending !== 'RESET LENDING DATA') {
      toast.error('Please type RESET LENDING DATA to confirm');
      return;
    }
    setIsResettingLending(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/reset-lending-borrowing`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ confirmationPhrase: 'RESET LENDING DATA' }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Lending and borrowing records reset successfully');
        setShowResetLendingModal(false);
        setConfirmationPhraseLending('');
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset lending and borrowing data');
      }
    } catch {
      toast.error('Network error during lending reset');
    } finally {
      setIsResettingLending(false);
    }
  };

  // Execute Reset EMI
  const handleExecuteResetEmi = async () => {
    if (confirmationPhraseEmi !== 'RESET EMI DATA') {
      toast.error('Please type RESET EMI DATA to confirm');
      return;
    }
    setIsResettingEmi(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/reset-emi`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ confirmationPhrase: 'RESET EMI DATA' }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'All EMI data and schedules reset successfully');
        setShowResetEmiModal(false);
        setConfirmationPhraseEmi('');
        emitDataChange('all');
      } else {
        toast.error(json.error?.message || 'Failed to reset EMI data');
      }
    } catch {
      toast.error('Network error during EMI reset');
    } finally {
      setIsResettingEmi(false);
    }
  };

  // Execute Reset All Financial Data
  const handleExecuteResetB = async () => {
    if (confirmationPhraseB !== 'RESET FINANCIAL DATA') {
      toast.error('Please type RESET FINANCIAL DATA to confirm');
      return;
    }
    if (!passwordB) {
      toast.error('Password is required');
      return;
    }
    setIsResettingB(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/reset-financial-data`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          confirmationPhrase: 'RESET FINANCIAL DATA',
          password: passwordB,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'All financial data has been wiped');
        setShowOptionBModal(false);
        setConfirmationPhraseB('');
        setPasswordB('');
        emitDataChange('all');
        await refreshUser();
      } else {
        toast.error(json.error?.message || 'Failed to reset financial data');
      }
    } catch {
      toast.error('Network error during financial wipe');
    } finally {
      setIsResettingB(false);
    }
  };

  // Execute Delete Account Permanently
  const handleExecuteDeleteAccountPermanently = async () => {
    if (confirmationPhraseDeleteAccount !== 'DELETE') {
      toast.error('Please type DELETE to confirm permanent account deletion');
      return;
    }
    if (!deleteAccountPassword) {
      toast.error('Password is required');
      return;
    }
    setIsDeletingAccount(true);
    try {
      const res = await fetch(`${getApiUrl()}/api/v1/settings/delete-account-permanently`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          confirmationPhrase: 'DELETE',
          password: deleteAccountPassword,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Your account and all associated data have been permanently deleted');
        setShowDeleteAccountModal(false);
        setConfirmationPhraseDeleteAccount('');
        setDeleteAccountPassword('');
        await logout();
        router.replace('/register');
      } else {
        toast.error(json.error?.message || 'Failed to delete account');
      }
    } catch {
      toast.error('Network error during permanent account deletion');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-in fade-in duration-300">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-destructive/10 text-destructive shadow-xs border border-destructive/20">
            <RotateCcw className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Reset & Delete</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Permanently reset modular ledger records, wipe financial balances, or permanently delete your account.
            </p>
          </div>
        </div>
      </div>

      {/* Critical Actions Group: Reset All & Delete Account */}
      <div className="space-y-4">
        {/* Reset All Financial Data */}
        <Card className="border-destructive/40 shadow-xs overflow-hidden bg-destructive/[0.02]">
          <CardHeader className="bg-destructive/10 border-b border-destructive/20 pb-4">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-bold text-destructive">
                Reset All Financial Data
              </CardTitle>
              <Badge variant="destructive" className="text-[10px]">
                Complete Financial Wipe
              </Badge>
            </div>
            <CardDescription className="text-xs text-destructive/80 mt-1">
              Wipes all transactions, accounts, cards, chit funds, EMIs, and investments across the system.
              Your login credentials remain intact.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                Clears all financial balances and records without deleting your user profile or changing your login.
              </p>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowOptionBModal(true)}
                className="shrink-0 rounded-xl"
              >
                Reset All Financial Data
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Delete Account Permanently */}
        <Card className="border-destructive/60 shadow-sm overflow-hidden bg-destructive/[0.04] ring-1 ring-destructive/20">
          <CardHeader className="bg-destructive/15 border-b border-destructive/25 pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold text-destructive flex items-center gap-2">
                  <UserX className="h-4 w-4" />
                  Delete Account Permanently
                </CardTitle>
                <Badge variant="destructive" className="text-[10px]">
                  Irreversible
                </Badge>
              </div>
            </div>
            <CardDescription className="text-xs text-destructive/90 mt-1">
              Completely eradicates your user profile, credentials, sessions, and all financial data.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                Permanently deletes your account and logs you out. You cannot log back in with these credentials.
              </p>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowDeleteAccountModal(true)}
                className="shrink-0 rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete Account Permanently
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Feature-Specific Resets (Shown only when feature is enabled) */}
      <div className="space-y-6 pt-4 border-t border-border">
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" />
          Modular Data Resets
        </h2>

        {/* Investment Management Reset */}
        {isInvestmentEnabled && (
          <Card className="border-border shadow-xs overflow-hidden">
            <CardHeader className="bg-muted/30 border-b border-border/60 pb-4">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" />
                  Investment Data Reset
                </CardTitle>
                <Badge variant="outline" className="text-[10px] text-emerald-500 border-emerald-500/30">
                  Safe & Isolated
                </Badge>
              </div>
              <CardDescription className="text-xs mt-1">
                Manage and reset investment records without altering unrelated bank accounts, chit fund records, or EMI loans.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 space-y-6">
              {/* Option 1: Reset Single Investment */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Option 1: Reset / Delete Single Investment
                </h4>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <Select
                    value={selectedInvestmentId || undefined}
                    onValueChange={setSelectedInvestmentId}
                    disabled={loadingInvestmentsList}
                  >
                    <SelectTrigger className="w-full sm:w-[320px] h-9 text-xs">
                      <SelectValue placeholder={loadingInvestmentsList ? 'Loading...' : 'Select an Investment'} />
                    </SelectTrigger>
                    <SelectContent>
                      {investmentsList.map((inv) => (
                        <SelectItem key={inv.id} value={inv.id} className="text-xs">
                          {inv.name} ({inv.investmentType})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!selectedInvestmentId || isResettingSingleInvestment}
                    onClick={() => setShowResetSingleInvestmentModal(true)}
                    className="text-xs rounded-xl"
                  >
                    Reset Selected Investment
                  </Button>
                </div>
              </div>

              {/* Option 2: Reset All Investments */}
              <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-destructive">
                    Option 2: Reset All Investment Records
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Wipes all investments, contributions, and payout transactions while keeping bank accounts and chit funds intact.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowResetAllInvestmentsModal(true)}
                  className="shrink-0 rounded-xl text-xs"
                >
                  Reset All Investments
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Chit Fund Resets */}
        {isChitFundEnabled && (
          <Card className="border-border shadow-xs overflow-hidden">
            <CardHeader className="bg-muted/30 border-b border-border/60 pb-4">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Coins className="h-4 w-4 text-amber-500" />
                  Chit Fund Data Resets
                </CardTitle>
                <Badge variant="outline" className="text-[10px] text-amber-500 border-amber-500/30">
                  Chit Fund Module
                </Badge>
              </div>
              <CardDescription className="text-xs mt-1">
                Perform full chit fund resets, cycle period resets, or reverse winner lot selections.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 space-y-6">
              {/* Option 1: Complete Chit Fund Reset */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Complete Chit Fund Reset
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Deletes all members, collections, cycles, winners, and payouts. Bank account designation is preserved.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowResetFundModal(true)}
                  className="shrink-0 rounded-xl text-xs"
                >
                  Reset Chit Fund
                </Button>
              </div>

              {/* Option 2: Reset Monthly Cycle */}
              <div className="pt-4 border-t border-border/60 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Reset Monthly Cycle & Collections
                </h4>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  <Select
                    value={selectedCyclePeriod || undefined}
                    onValueChange={setSelectedCyclePeriod}
                    disabled={loadingCycles}
                  >
                    <SelectTrigger className="w-full sm:w-[260px] h-9 text-xs">
                      <SelectValue placeholder="Select Cycle Month" />
                    </SelectTrigger>
                    <SelectContent>
                      {cycles.map((c) => (
                        <SelectItem key={c.period} value={c.period} className="text-xs">
                          {c.period} (Month {c.monthNumber})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!selectedCyclePeriod || isResettingCycle}
                    onClick={() => setShowResetCycleModal(true)}
                    className="text-xs rounded-xl"
                  >
                    Reset Selected Cycle
                  </Button>
                </div>
              </div>

              {/* Option 3: Reset Selected Winner */}
              <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Reset Selected Winner (Rerun Spin)
                  </h4>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Clears the winner selection for a completed cycle so a new winner can be spun.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={openResetWinnerModal}
                  className="shrink-0 rounded-xl text-xs"
                >
                  Reset Winner
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Lending & Borrowing Reset */}
        {isLendingBorrowingEnabled && (
          <Card className="border-border shadow-xs overflow-hidden">
            <CardHeader className="bg-muted/30 border-b border-border/60 pb-4">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <HandCoins className="h-4 w-4 text-purple-500" />
                  Lending & Borrowing Reset
                </CardTitle>
                <Badge variant="outline" className="text-[10px] text-purple-500 border-purple-500/30">
                  Lending Module
                </Badge>
              </div>
              <CardDescription className="text-xs mt-1">
                Wipes all recorded money lent and money borrowed entries, repayments, and settlement records.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                  Clears all lending and borrowing debt ledgers while leaving bank accounts and expenses intact.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowResetLendingModal(true)}
                  className="shrink-0 rounded-xl text-xs"
                >
                  Reset Lending Data
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* EMI Reset */}
        {isEmiEnabled && (
          <Card className="border-border shadow-xs overflow-hidden">
            <CardHeader className="bg-muted/30 border-b border-border/60 pb-4">
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-amber-500" />
                  EMI Management Reset
                </CardTitle>
                <Badge variant="outline" className="text-[10px] text-amber-500 border-amber-500/30">
                  EMI Module
                </Badge>
              </div>
              <CardDescription className="text-xs mt-1">
                Wipes all loan rules, schedule occurrences, down payments, and EMI tracking records.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">
                  Clears all EMI schedules and historical installment records without altering unrelated bank accounts.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowResetEmiModal(true)}
                  className="shrink-0 rounded-xl text-xs"
                >
                  Reset EMI Data
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* ================= MODALS & DIALOGS ================= */}

      {/* 1. Reset All Financial Data Modal */}
      <Dialog open={showOptionBModal} onOpenChange={setShowOptionBModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              Confirm Financial Data Wipe
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This action permanently deletes all transactions, bank accounts, cards, and module ledgers.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Type <strong className="text-foreground">RESET FINANCIAL DATA</strong> to confirm:
              </label>
              <Input
                value={confirmationPhraseB}
                onChange={(e) => setConfirmationPhraseB(e.target.value)}
                placeholder="RESET FINANCIAL DATA"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Account Password *</label>
              <Input
                type="password"
                value={passwordB}
                onChange={(e) => setPasswordB(e.target.value)}
                placeholder="Enter your account password"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowOptionBModal(false)}
              disabled={isResettingB}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetB}
              disabled={confirmationPhraseB !== 'RESET FINANCIAL DATA' || !passwordB || isResettingB}
            >
              {isResettingB ? 'Wiping Data...' : 'Confirm Financial Wipe'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2. Permanent Account Deletion Modal */}
      <Dialog open={showDeleteAccountModal} onOpenChange={setShowDeleteAccountModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive flex items-center gap-2">
              <UserX className="h-5 w-5" />
              Delete Account Permanently
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              All credentials, records, and accounts will be permanently destroyed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                Type <strong className="text-foreground">DELETE</strong> to confirm:
              </label>
              <Input
                value={confirmationPhraseDeleteAccount}
                onChange={(e) => setConfirmationPhraseDeleteAccount(e.target.value)}
                placeholder="DELETE"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">Account Password *</label>
              <Input
                type="password"
                value={deleteAccountPassword}
                onChange={(e) => setDeleteAccountPassword(e.target.value)}
                placeholder="Enter your account password"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDeleteAccountModal(false)}
              disabled={isDeletingAccount}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteDeleteAccountPermanently}
              disabled={
                confirmationPhraseDeleteAccount !== 'DELETE' || !deleteAccountPassword || isDeletingAccount
              }
            >
              {isDeletingAccount ? 'Deleting Account...' : 'Permanently Delete Account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 3. Single Investment Reset Modal */}
      <Dialog open={showResetSingleInvestmentModal} onOpenChange={setShowResetSingleInvestmentModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-destructive" />
              Delete Selected Investment?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Permanently removes this investment and its associated contribution records.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetSingleInvestmentModal(false)}
              disabled={isResettingSingleInvestment}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetSingleInvestment}
              disabled={isResettingSingleInvestment}
            >
              {isResettingSingleInvestment ? 'Deleting...' : 'Delete Investment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 4. Reset All Investments Modal */}
      <Dialog open={showResetAllInvestmentsModal} onOpenChange={setShowResetAllInvestmentsModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive">
              Reset All Investment Data
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Type <strong className="text-foreground">RESET INVESTMENTS</strong> to wipe all investment records.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <Input
              value={confirmationPhraseInvestments}
              onChange={(e) => setConfirmationPhraseInvestments(e.target.value)}
              placeholder="RESET INVESTMENTS"
              className="h-9 text-xs"
            />
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetAllInvestmentsModal(false)}
              disabled={isResettingAllInvestments}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetAllInvestments}
              disabled={confirmationPhraseInvestments !== 'RESET INVESTMENTS' || isResettingAllInvestments}
            >
              {isResettingAllInvestments ? 'Resetting...' : 'Reset Investments'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. Reset Chit Fund Modal */}
      <Dialog open={showResetFundModal} onOpenChange={setShowResetFundModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive">
              Reset Entire Chit Fund
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Type <strong className="text-foreground">RESET CHIT FUND</strong> to wipe all chit fund data.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <Input
              value={confirmationPhrase}
              onChange={(e) => setConfirmationPhrase(e.target.value)}
              placeholder="RESET CHIT FUND"
              className="h-9 text-xs"
            />
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetFundModal(false)}
              disabled={isResettingFund}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetFund}
              disabled={confirmationPhrase !== 'RESET CHIT FUND' || isResettingFund}
            >
              {isResettingFund ? 'Resetting...' : 'Reset Chit Fund'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 6. Reset Chit Cycle Modal */}
      <Dialog open={showResetCycleModal} onOpenChange={setShowResetCycleModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Reset Cycle: {selectedCyclePeriod}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Clears collections and resets payment statuses for this monthly cycle.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2 space-y-2">
            <Input
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder="Reason for reset (optional)"
              className="h-9 text-xs"
            />
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetCycleModal(false)}
              disabled={isResettingCycle}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteResetCycle}
              disabled={isResettingCycle}
            >
              {isResettingCycle ? 'Resetting...' : 'Reset Cycle'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 7. Reset Winner Modal */}
      <Dialog open={showResetWinnerModal} onOpenChange={setShowResetWinnerModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              Reset Chit Cycle Winner
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Select a completed cycle to clear its winner and allow respinning.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <Select
              value={selectedWinnerCycleId}
              onValueChange={setSelectedWinnerCycleId}
              disabled={loadingWinnerCycles}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select Cycle with Winner" />
              </SelectTrigger>
              <SelectContent>
                {winnerCycles.map((c) => (
                  <SelectItem key={c._id} value={c._id} className="text-xs">
                    {c.period} (Month {c.monthNumber})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetWinnerModal(false)}
              disabled={isResettingWinner}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleExecuteResetWinner}
              disabled={!selectedWinnerCycleId || isResettingWinner}
            >
              {isResettingWinner ? 'Resetting...' : 'Reset Winner'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 8. Reset Lending Modal */}
      <Dialog open={showResetLendingModal} onOpenChange={setShowResetLendingModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive">
              Reset Lending & Borrowing Data
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Type <strong className="text-foreground">RESET LENDING DATA</strong> to clear all lending and borrowing debt ledgers.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <Input
              value={confirmationPhraseLending}
              onChange={(e) => setConfirmationPhraseLending(e.target.value)}
              placeholder="RESET LENDING DATA"
              className="h-9 text-xs"
            />
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetLendingModal(false)}
              disabled={isResettingLending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetLending}
              disabled={confirmationPhraseLending !== 'RESET LENDING DATA' || isResettingLending}
            >
              {isResettingLending ? 'Resetting...' : 'Reset Lending Data'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 9. Reset EMI Modal */}
      <Dialog open={showResetEmiModal} onOpenChange={setShowResetEmiModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-destructive">
              Reset EMI Schedules
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Type <strong className="text-foreground">RESET EMI DATA</strong> to clear all loan agreements and schedules.
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <Input
              value={confirmationPhraseEmi}
              onChange={(e) => setConfirmationPhraseEmi(e.target.value)}
              placeholder="RESET EMI DATA"
              className="h-9 text-xs"
            />
          </div>
          <DialogFooter className="pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowResetEmiModal(false)}
              disabled={isResettingEmi}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleExecuteResetEmi}
              disabled={confirmationPhraseEmi !== 'RESET EMI DATA' || isResettingEmi}
            >
              {isResettingEmi ? 'Resetting...' : 'Reset EMI Data'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
