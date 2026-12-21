'use client';

import React, { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, CheckCircle2, History, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import {
  BankAccount,
  CreditCard,
  ImportCandidateRow,
  ImportDefaultType,
  PaymentMethod,
  formatCurrency,
} from '@finora/shared';

interface ImportStepConfirmProps {
  filename: string;
  defaultType: ImportDefaultType;
  rows: ImportCandidateRow[];
  summaryRowsExcluded: number;
  accounts: BankAccount[];
  creditCards: CreditCard[];
  committing: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}

export function ImportStepConfirm({
  filename,
  defaultType,
  rows,
  summaryRowsExcluded,
  accounts,
  creditCards,
  committing,
  error,
  onBack,
  onConfirm,
}: ImportStepConfirmProps) {
  const stats = useMemo(() => {
    const selected = rows.filter((r) => r.selected && !r.excludedByUser && r.validationStatus === 'valid');
    const past = selected.filter((r) => r.isPastTransaction);
    const normal = selected.filter((r) => !r.isPastTransaction);
    const dupSkipped = rows.filter(
      (r) =>
        !r.selected &&
        (r.duplicateStatus === 'exact_duplicate' || r.duplicateStatus === 'possible_duplicate')
    ).length;
    const pendingSkipped = rows.filter((r) => r.validationStatus === 'pending' && !r.selected).length;
    const invalidSkipped = rows.filter((r) => r.validationStatus === 'invalid').length;
    const excludedCount = rows.filter((r) => r.excludedByUser).length;

    const totalAmt = selected.reduce((s, r) => s + (r.amount || 0), 0);
    const pastAmt = past.reduce((s, r) => s + (r.amount || 0), 0);
    const normalAmt = normal.reduce((s, r) => s + (r.amount || 0), 0);

    const accMap = new Map(accounts.map((a) => [a.id, `${a.accountName} (${a.bankName})`]));
    const cardMap = new Map(creditCards.map((c) => [c.id, `${c.cardNickname} (${c.issuingBank})`]));

    const effects = new Map<string, { label: string; delta: number; count: number; isCard?: boolean }>();
    for (const r of normal) {
      const signed = r.type === 'income' ? r.amount || 0 : -(r.amount || 0);
      if (r.accountId) {
        const key = `bank:${r.accountId}`;
        const cur = effects.get(key) || { label: accMap.get(r.accountId) || 'Bank Account', delta: 0, count: 0 };
        cur.delta += signed;
        cur.count += 1;
        effects.set(key, cur);
      } else if (r.creditCardId) {
        const key = `card:${r.creditCardId}`;
        const delta = r.type === 'expense' ? r.amount || 0 : -(r.amount || 0);
        const cur = effects.get(key) || {
          label: cardMap.get(r.creditCardId) || 'Credit Card',
          delta: 0,
          count: 0,
          isCard: true,
        };
        cur.delta += delta;
        cur.count += 1;
        effects.set(key, cur);
      } else if (r.paymentMethod === PaymentMethod.CASH) {
        const key = 'cash';
        const cur = effects.get(key) || { label: 'Personal Cash in Hand', delta: 0, count: 0 };
        cur.delta += signed;
        cur.count += 1;
        effects.set(key, cur);
      }
    }

    return {
      selected,
      past,
      normal,
      dupSkipped,
      pendingSkipped,
      invalidSkipped,
      excludedCount,
      totalAmt,
      pastAmt,
      normalAmt,
      effects: Array.from(effects.values()),
    };
  }, [rows, accounts, creditCards]);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 flex items-start gap-3">
        <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Confirm Final Import Batch</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            You are about to import <span className="font-semibold text-foreground">{stats.selected.length}</span>{' '}
            approved {defaultType} transaction(s) from <span className="font-medium text-foreground break-all">{filename}</span>.
            All records will be linked to a single import batch so you can inspect or safely delete the
            entire batch later from <span className="font-medium text-foreground">Settings → Import Data</span>.
          </p>
        </div>
      </div>

      {/* Totals Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-card p-3.5">
          <span className="text-[11px] text-muted-foreground block">Transactions to Import</span>
          <span className="text-xl font-bold font-mono text-foreground">{stats.selected.length}</span>
          <span className="text-[11px] text-muted-foreground block font-mono mt-0.5">
            {formatCurrency(stats.totalAmt)}
          </span>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
          <span className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <History className="h-3 w-3" /> Past Transactions
          </span>
          <span className="text-xl font-bold font-mono text-foreground">{stats.past.length}</span>
          <span className="text-[11px] text-muted-foreground block font-mono mt-0.5">
            {formatCurrency(stats.pastAmt)} • No balance change
          </span>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
            <Wallet className="h-3 w-3" /> Normal Transactions
          </span>
          <span className="text-xl font-bold font-mono text-foreground">{stats.normal.length}</span>
          <span className="text-[11px] text-muted-foreground block font-mono mt-0.5">
            {formatCurrency(stats.normalAmt)} • Adjusts balances
          </span>
        </div>
        <div className="rounded-xl border border-border bg-muted/20 p-3.5">
          <span className="text-[11px] text-muted-foreground block">Skipped / Excluded</span>
          <span className="text-xl font-bold font-mono text-foreground">
            {stats.dupSkipped + stats.pendingSkipped + stats.invalidSkipped + stats.excludedCount + summaryRowsExcluded}
          </span>
          <span className="text-[11px] text-muted-foreground block mt-0.5">
            {summaryRowsExcluded} summary • {stats.dupSkipped} dup • {stats.pendingSkipped} pending
          </span>
        </div>
      </div>

      {/* Balance Impact Preview */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Current Account Balance Impact Preview
        </h4>
        {stats.effects.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Zero balance changes — all selected records are marked as Past Transactions (or have no
              tracked bank/card/cash balance impact).
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            {stats.effects.map((eff) => (
              <div
                key={eff.label}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-border bg-muted/20 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Wallet className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="font-medium text-foreground truncate">{eff.label}</span>
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    {eff.count} txn{eff.count !== 1 ? 's' : ''}
                  </Badge>
                </div>
                <span
                  className={`font-mono font-bold shrink-0 ${
                    eff.isCard
                      ? eff.delta > 0
                        ? 'text-rose-600 dark:text-[#CC0000]'
                        : 'text-[#05A100]'
                      : eff.delta >= 0
                      ? 'text-[#05A100]'
                      : 'text-rose-600 dark:text-[#CC0000]'
                  }`}
                >
                  {eff.isCard
                    ? `${eff.delta >= 0 ? '+' : ''}${formatCurrency(eff.delta)} outstanding`
                    : `${eff.delta >= 0 ? '+' : ''}${formatCurrency(eff.delta)}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2.5 text-xs text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="min-w-0 break-words">{error}</div>
        </div>
      )}

      <div className="flex flex-col-reverse xsm:flex-row xsm:items-center justify-between gap-2 pt-3 border-t border-border">
        <Button type="button" variant="outline" size="sm" onClick={onBack} disabled={committing}>
          Back to Review
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onConfirm}
          disabled={committing || stats.selected.length === 0}
          className="gap-2 bg-[#05A100] hover:bg-[#048500] text-white"
        >
          {committing && <Loader2 className="h-4 w-4 animate-spin" />}
          {committing
            ? `Importing ${stats.selected.length} transaction(s)...`
            : `Confirm & Import ${stats.selected.length} Transaction(s)`}
        </Button>
      </div>
    </div>
  );
}
