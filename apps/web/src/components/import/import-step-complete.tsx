'use client';

import React from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, ExternalLink, History, Wallet } from 'lucide-react';
import { ImportCommitResponse, formatCurrency } from '@finora/shared';

interface ImportStepCompleteProps {
  result: ImportCommitResponse;
  onClose: () => void;
}

export function ImportStepComplete({ result, onClose }: ImportStepCompleteProps) {
  return (
    <div className="space-y-5 py-2">
      <div className="text-center space-y-2">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#05A100]/15 text-[#05A100]">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h3 className="text-lg font-bold text-foreground">
          {result.alreadyProcessed ? 'Import Already Completed' : 'Import Completed Successfully'}
        </h3>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Batch <span className="font-mono font-semibold text-foreground">{result.batch.batchCode}</span>{' '}
          for <span className="font-medium text-foreground break-all">{result.batch.originalFilename}</span>{' '}
          has been saved and reconciled.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div className="rounded-xl border border-border bg-card p-3">
          <span className="text-[11px] text-muted-foreground block">Imported</span>
          <span className="text-xl font-bold font-mono text-foreground">{result.importedCount}</span>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
          <span className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center justify-center gap-1">
            <History className="h-3 w-3" /> Past
          </span>
          <span className="text-xl font-bold font-mono text-foreground">{result.pastTransactionCount}</span>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1">
            <Wallet className="h-3 w-3" /> Normal
          </span>
          <span className="text-xl font-bold font-mono text-foreground">{result.normalTransactionCount}</span>
        </div>
        <div className="rounded-xl border border-border bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">Duplicates Skipped</span>
          <span className="text-xl font-bold font-mono text-foreground">{result.skippedDuplicateCount}</span>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Total Imported Amount</span>
          <span className="font-mono font-bold text-foreground">
            {formatCurrency(result.totalImportedAmount)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Invalid / Pending / Excluded Skipped</span>
          <span className="font-mono text-foreground">
            {result.invalidCount} invalid • {result.pendingRowsSkipped} pending • {result.excludedByUserCount} excluded
          </span>
        </div>
        {result.balanceEffectsSummary.length > 0 && (
          <div className="pt-2 border-t border-border/60 space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Normal Balance Effects Applied
            </span>
            {result.balanceEffectsSummary.map((eff, i) => (
              <div key={i} className="flex items-center justify-between gap-2">
                <span className="text-foreground truncate">
                  {eff.targetName}{' '}
                  <Badge variant="secondary" className="text-[9px] ml-1">
                    {eff.transactionCount}
                  </Badge>
                </span>
                <span className="font-mono font-semibold text-foreground">
                  {eff.netAmount >= 0 ? '+' : ''}
                  {formatCurrency(eff.netAmount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse xsm:flex-row xsm:items-center justify-between gap-2 pt-3 border-t border-border">
        <Link href="/settings/import-data" onClick={onClose}>
          <Button type="button" variant="outline" size="sm" className="w-full xsm:w-auto gap-1.5 text-xs">
            Manage in Settings → Import Data
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        </Link>
        <Button type="button" size="sm" onClick={onClose} className="w-full xsm:w-auto">
          Done
        </Button>
      </div>
    </div>
  );
}
