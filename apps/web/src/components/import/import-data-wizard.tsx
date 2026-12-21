'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { Check, FileSpreadsheet } from 'lucide-react';
import {
  BankAccount,
  CreditCard,
  ImportCandidateRow,
  ImportCommitResponse,
  ImportDefaultType,
  ImportExcludedRow,
  ImportParseResponse,
  PaymentChannel,
  PaymentMethod,
  TransactionCategory,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { emitDataChange } from '@/lib/data-sync';
import { ImportStepUpload } from './import-step-upload';
import { ImportStepMapping, MappingConfigState } from './import-step-mapping';
import { ImportStepReview } from './import-step-review';
import { ImportStepConfirm } from './import-step-confirm';
import { ImportStepComplete } from './import-step-complete';

type WizardStep = 'upload' | 'mapping' | 'review' | 'confirm' | 'complete';

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 'upload', label: 'Upload' },
  { id: 'mapping', label: 'Map & Configure' },
  { id: 'review', label: 'Review' },
  { id: 'confirm', label: 'Confirm' },
  { id: 'complete', label: 'Done' },
];

function createClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp-${crypto.randomUUID()}`;
  }
  return `imp-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

interface ImportDataWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultType: ImportDefaultType;
  onImportSuccess?: () => void;
}

export function ImportDataWizard({
  open,
  onOpenChange,
  defaultType,
  onImportSuccess,
}: ImportDataWizardProps) {
  const [step, setStep] = useState<WizardStep>('upload');
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [parseData, setParseData] = useState<ImportParseResponse | null>(null);
  const [rows, setRows] = useState<ImportCandidateRow[]>([]);
  const [excludedSummaryRows, setExcludedSummaryRows] = useState<ImportExcludedRow[]>([]);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [clientRequestId, setClientRequestId] = useState<string>('');

  const [categories, setCategories] = useState<TransactionCategory[]>([]);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  const [config, setConfig] = useState<MappingConfigState>({
    selectedSheets: [],
    selectedTableIds: [],
    includeSalaryColumns: {},
    tableMappings: {},
    tableTypes: {},
    defaultCategory: 'Uncategorized',
    categoryMappings: {},
    salaryDay: 1,
    yearOverride: '',
    defaultPastTransaction: true,
    defaultPaymentMethod: PaymentMethod.OTHER,
    defaultAccountId: '',
    defaultCreditCardId: '',
  });

  // Load user's categories, bank accounts, and credit cards when dialog opens
  const loadMeta = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError(null);
    try {
      const [catRes, accRes, cardRes] = await Promise.all([
        authFetch(`${getApiUrl()}/api/v1/categories`),
        authFetch(`${getApiUrl()}/api/v1/accounts`),
        authFetch(`${getApiUrl()}/api/v1/credit-cards`),
      ]);
      const errors: string[] = [];
      if (catRes.ok) {
        const j = await catRes.json();
        if (j.success) setCategories(j.data || []);
      }
      if (accRes.ok) {
        const j = await accRes.json();
        if (j.success) {
          const loadedAccounts: BankAccount[] = (j.data || []).filter((a: BankAccount) => !a.isArchived);
          setAccounts(loadedAccounts);
          setConfig((prev) =>
            prev.defaultAccountId && !loadedAccounts.some((a) => a.id === prev.defaultAccountId)
              ? { ...prev, defaultAccountId: '' }
              : prev
          );
        } else {
          errors.push('bank accounts');
        }
      } else {
        errors.push('bank accounts');
      }
      if (cardRes.ok) {
        const j = await cardRes.json();
        if (j.success) {
          const loadedCards: CreditCard[] = (j.data || []).filter((c: CreditCard) => !c.isArchived);
          setCreditCards(loadedCards);
          setConfig((prev) =>
            prev.defaultCreditCardId && !loadedCards.some((c) => c.id === prev.defaultCreditCardId)
              ? { ...prev, defaultCreditCardId: '' }
              : prev
          );
        } else {
          errors.push('credit cards');
        }
      } else {
        errors.push('credit cards');
      }
      if (errors.length > 0) {
        setAccountsError(`Failed to load ${errors.join(' and ')}.`);
      }
    } catch {
      setAccountsError('Network error while loading bank accounts and credit cards.');
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    loadMeta();
  }, [open, loadMeta]);

  const resetWizard = () => {
    setStep('upload');
    setUploading(false);
    setAnalyzing(false);
    setCommitting(false);
    setError(null);
    setParseData(null);
    setRows([]);
    setExcludedSummaryRows([]);
    setCommitResult(null);
    setClientRequestId('');
    setConfig({
      selectedSheets: [],
      selectedTableIds: [],
      includeSalaryColumns: {},
      tableMappings: {},
      tableTypes: {},
      defaultCategory: 'Uncategorized',
      categoryMappings: {},
      salaryDay: 1,
      yearOverride: '',
      defaultPastTransaction: true,
      defaultPaymentMethod: PaymentMethod.OTHER,
      defaultAccountId: '',
      defaultCreditCardId: '',
    });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && (uploading || analyzing || committing)) {
      return; // Prevent accidental close mid-operation
    }
    onOpenChange(nextOpen);
    if (!nextOpen) {
      resetWizard();
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('defaultType', defaultType);

      const res = await authFetch(`${getApiUrl()}/api/v1/imports/parse`, {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || 'Failed to parse spreadsheet');
        return;
      }

      const data: ImportParseResponse = json.data;
      setParseData(data);

      // Initialize mapping config from server-detected defaults
      const nonEmptySheets = data.sheets.filter((s) => !s.isEmpty);
      const selectedTableIds: string[] = [];
      const tableMappings: MappingConfigState['tableMappings'] = {};
      const tableTypes: MappingConfigState['tableTypes'] = {};
      const includeSalaryColumns: Record<string, boolean> = {};

      for (const s of nonEmptySheets) {
        for (const t of s.tables) {
          if (t.defaultInclude) selectedTableIds.push(t.id);
          tableMappings[t.id] = { ...t.detectedMapping };
          tableTypes[t.id] = t.detectedType === 'mixed' ? 'mixed' : defaultType;
          if (t.summaryColumns) {
            for (const sc of t.summaryColumns) {
              if (sc.action === 'extract_monthly_entry') {
                includeSalaryColumns[`${t.id}:${sc.colIndex}`] = true;
              }
            }
          }
        }
      }

      setConfig((prev) => ({
        ...prev,
        selectedSheets: nonEmptySheets.map((s) => s.name),
        selectedTableIds,
        tableMappings,
        tableTypes,
        includeSalaryColumns,
        defaultPastTransaction: true,
        defaultCategory: 'Uncategorized',
      }));

      setClientRequestId(createClientRequestId());
      setStep('mapping');
    } catch {
      setError('Network error while uploading spreadsheet. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!parseData) return;
    setError(null);
    setAnalyzing(true);
    try {
      const parsedYear = config.yearOverride.trim() ? parseInt(config.yearOverride.trim(), 10) : null;
      const paymentChannel =
        config.defaultPaymentMethod === PaymentMethod.CASH ||
        config.defaultPaymentMethod === PaymentMethod.OTHER
          ? PaymentChannel.OFFLINE
          : PaymentChannel.ONLINE;

      const res = await authFetch(`${getApiUrl()}/api/v1/imports/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: parseData.sessionId,
          selectedSheets: config.selectedSheets,
          selectedTableIds: config.selectedTableIds,
          includeSalaryColumns: config.includeSalaryColumns,
          tableMappings: config.tableMappings,
          tableTypes: config.tableTypes,
          defaultType,
          defaultCategory: config.defaultCategory || 'Uncategorized',
          categoryMappings: config.categoryMappings,
          salaryDay: config.salaryDay,
          yearOverride: parsedYear && !isNaN(parsedYear) ? parsedYear : null,
          defaultPastTransaction: config.defaultPastTransaction,
          defaultPaymentMethod: config.defaultPaymentMethod,
          defaultPaymentChannel: paymentChannel,
          defaultAccountId: config.defaultAccountId || undefined,
          defaultCreditCardId: config.defaultCreditCardId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error?.message || 'Failed to analyze transactions');
        return;
      }

      setRows(json.data.rows || []);
      setExcludedSummaryRows(json.data.excludedSummaryRows || []);
      setStep('review');
    } catch {
      toast.error('Network error during transaction analysis');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCommit = async () => {
    if (!parseData || committing) return;
    setError(null);

    const approved = rows.filter(
      (r) => r.selected && !r.excludedByUser && r.validationStatus === 'valid' && r.date && r.amount
    );
    if (approved.length === 0) {
      setError('No valid transactions are selected for import.');
      return;
    }

    const dupSkipped = rows.filter(
      (r) =>
        !r.selected &&
        (r.duplicateStatus === 'exact_duplicate' || r.duplicateStatus === 'possible_duplicate')
    ).length;
    const pendingSkipped = rows.filter((r) => r.validationStatus === 'pending' && !r.selected).length;
    const invalidCount = rows.filter((r) => r.validationStatus === 'invalid').length;
    const excludedByUserCount = rows.filter((r) => r.excludedByUser).length;

    setCommitting(true);
    try {
      const payload = {
        sessionId: parseData.sessionId,
        clientRequestId: clientRequestId || createClientRequestId(),
        defaultType,
        filename: parseData.fileInfo.filename,
        fileFormat: parseData.fileInfo.format,
        fileSizeBytes: parseData.fileInfo.sizeBytes,
        fileHash: parseData.fileInfo.fileHash,
        worksheetNames: config.selectedSheets,
        totalRowsDetected: parseData.totalRowsDetected,
        individualTransactionsDetected: rows.length,
        summaryRowsExcluded: excludedSummaryRows.length,
        pendingRowsSkipped: pendingSkipped,
        skippedDuplicateCount: dupSkipped,
        invalidCount,
        excludedByUserCount,
        rows: approved.map((r) => ({
          rowKey: r.rowKey,
          sheetName: r.sheetName,
          rowNumber: r.rowNumber,
          type: r.type,
          date: r.date!,
          title: r.title,
          amount: r.amount!,
          category: r.category || 'Uncategorized',
          paymentMethod: r.paymentMethod,
          paymentChannel: r.paymentChannel,
          accountId: r.accountId || null,
          creditCardId: r.creditCardId || null,
          merchantOrRecipient: r.merchantOrRecipient || null,
          notes: r.notes || null,
          isPastTransaction: r.isPastTransaction,
          paymentStatusRaw: r.paymentStatusRaw || null,
          paymentStatusConfirmedReceived: r.paymentStatusClass === 'received',
          duplicateStatus: r.duplicateStatus,
          duplicateOverride: r.duplicateOverride || 'none',
          fingerprint: r.fingerprint || undefined,
          isMonthlySalaryEntry: Boolean(r.isMonthlySalaryEntry),
        })),
      };

      const res = await authFetch(`${getApiUrl()}/api/v1/imports/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || 'Import failed. No records were saved.');
        toast.error(json.error?.message || 'Import failed');
        return;
      }

      setCommitResult(json.data);
      setStep('complete');
      emitDataChange('all');
      onImportSuccess?.();
      toast.success(`Imported ${json.data.importedCount} transaction(s) successfully`);
    } catch {
      setError('Network error committing import. If you retry, idempotency prevents duplicate creation.');
      toast.error('Network error during import');
    } finally {
      setCommitting(false);
    }
  };

  const activeIdx = STEPS.findIndex((s) => s.id === step);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-6xl max-h-[94dvh] flex flex-col p-0 gap-0 overflow-hidden">
        {/* Sticky Wizard Header */}
        <DialogHeader className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5 pr-8">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                defaultType === 'income'
                  ? 'bg-[#05A100]/15 text-[#05A100]'
                  : 'bg-[#CC0000]/15 text-rose-600 dark:text-[#CC0000]'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-bold truncate">
                Import {defaultType === 'income' ? 'Income' : 'Expense'} Data
              </DialogTitle>
              <DialogDescription className="text-[11px] sm:text-xs truncate">
                Shared M12 Financial Data Import Engine
              </DialogDescription>
            </div>
          </div>

          {/* Stepper Indicator */}
          <div className="flex items-center gap-1.5 sm:gap-2 pt-3 overflow-x-auto">
            {STEPS.map((s, idx) => {
              const isCurrent = idx === activeIdx;
              const isDone = idx < activeIdx;
              return (
                <div key={s.id} className="flex items-center gap-1.5 shrink-0">
                  <div
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium ${
                      isCurrent
                        ? 'bg-primary text-primary-foreground'
                        : isDone
                        ? 'bg-[#05A100]/15 text-[#05A100]'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-mono font-bold bg-black/10 dark:bg-white/15">
                      {isDone ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                    </span>
                    <span className="hidden xsm:inline">{s.label}</span>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <span className="h-px w-3 bg-border shrink-0" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 min-w-0">
          {step === 'upload' && (
            <ImportStepUpload
              defaultType={defaultType}
              uploading={uploading}
              error={error}
              onFileSelected={handleFileSelected}
            />
          )}

          {step === 'mapping' && parseData && (
            <ImportStepMapping
              parseData={parseData}
              defaultType={defaultType}
              config={config}
              onChangeConfig={setConfig}
              categories={categories}
              onCategoryCreated={(newCat) => setCategories((prev) => [...prev, newCat])}
              accounts={accounts}
              creditCards={creditCards}
              accountsLoading={accountsLoading}
              accountsError={accountsError}
              onRetryLoadAccounts={loadMeta}
              analyzing={analyzing}
              onBack={() => {
                setStep('upload');
                setError(null);
              }}
              onAnalyze={handleAnalyze}
            />
          )}

          {step === 'review' && parseData && (
            <ImportStepReview
              totalSpreadsheetRows={parseData.totalRowsDetected}
              defaultType={defaultType}
              rows={rows}
              excludedSummaryRows={excludedSummaryRows}
              categories={categories}
              accounts={accounts}
              creditCards={creditCards}
              accountsLoading={accountsLoading}
              accountsError={accountsError}
              onRetryLoadAccounts={loadMeta}
              onChangeRows={setRows}
              onBack={() => setStep('mapping')}
              onContinue={() => {
                setError(null);
                setStep('confirm');
              }}
            />
          )}

          {step === 'confirm' && parseData && (
            <ImportStepConfirm
              filename={parseData.fileInfo.filename}
              defaultType={defaultType}
              rows={rows}
              summaryRowsExcluded={excludedSummaryRows.length}
              accounts={accounts}
              creditCards={creditCards}
              committing={committing}
              error={error}
              onBack={() => setStep('review')}
              onConfirm={handleCommit}
            />
          )}

          {step === 'complete' && commitResult && (
            <ImportStepComplete
              result={commitResult}
              onClose={() => handleOpenChange(false)}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
