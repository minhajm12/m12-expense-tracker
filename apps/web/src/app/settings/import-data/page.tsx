'use client';

import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  History,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  ImportBatchDeletionPreview,
  ImportBatchRecord,
  formatCurrency,
} from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { emitDataChange, useDataSync } from '@/lib/data-sync';

interface BatchTransactionItem {
  id: string;
  type: 'income' | 'expense';
  title: string;
  amount: number;
  date: string;
  category: string;
  paymentMethod?: string;
  accountName?: string;
  creditCardName?: string;
  isPastRecorded?: boolean;
  importSheetName?: string;
  importRowNumber?: number;
  importOriginalStatus?: string;
  importEditedAfterImport?: boolean;
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  completed: {
    label: 'Completed',
    className: 'bg-[#05A100]/15 text-[#05A100] border-[#05A100]/30',
  },
  deleted: {
    label: 'Deleted',
    className: 'bg-muted text-muted-foreground border-border',
  },
  failed: {
    label: 'Failed',
    className: 'bg-destructive/15 text-destructive border-destructive/30',
  },
  processing: {
    label: 'Processing',
    className: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
  },
  deleting: {
    label: 'Deleting',
    className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  },
};

function formatIstDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    time: d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }),
  };
}

export default function SettingsImportDataPage() {
  const [batches, setBatches] = useState<ImportBatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Batch detail modal state
  const [selectedBatch, setSelectedBatch] = useState<ImportBatchRecord | null>(null);
  const [detailTxs, setDetailTxs] = useState<BatchTransactionItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSearch, setDetailSearch] = useState('');
  const [detailPage, setDetailPage] = useState(1);
  const [detailTotalPages, setDetailTotalPages] = useState(1);
  const [detailTotal, setDetailTotal] = useState(0);

  // Safe deletion AlertDialog state
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [deletionPreview, setDeletionPreview] = useState<ImportBatchDeletionPreview | null>(null);
  const [ackEdited, setAckEdited] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchBatches = async (targetPage = page) => {
    setLoading(true);
    try {
      const res = await authFetch(
        `${getApiUrl()}/api/v1/imports/batches?page=${targetPage}&limit=20`
      );
      const json = await res.json();
      if (res.ok && json.success) {
        setBatches(json.data || []);
        const meta = json.pagination || json.meta || {};
        setTotalPages(Math.max(1, meta.totalPages || 1));
        setTotalCount(meta.total || 0);
        setPage(targetPage);
      } else {
        toast.error(json.error?.message || 'Failed to load import batches');
      }
    } catch {
      toast.error('Network error loading import history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBatches(1);
  }, []);

  useDataSync(() => fetchBatches(page), ['transactions', 'all']);

  const fetchBatchDetails = async (batch: ImportBatchRecord, targetPage = 1, q = '') => {
    setSelectedBatch(batch);
    setDetailLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
      });
      if (q.trim()) params.set('search', q.trim());
      const res = await authFetch(
        `${getApiUrl()}/api/v1/imports/batches/${batch.id}?${params.toString()}`
      );
      const json = await res.json();
      if (res.ok && json.success) {
        setSelectedBatch(json.data.batch);
        setDetailTxs(json.data.transactions || []);
        setDetailPage(json.data.pagination?.page || 1);
        setDetailTotalPages(Math.max(1, json.data.pagination?.totalPages || 1));
        setDetailTotal(json.data.pagination?.total || 0);
      } else {
        toast.error(json.error?.message || 'Failed to load batch transactions');
      }
    } catch {
      toast.error('Network error loading batch details');
    } finally {
      setDetailLoading(false);
    }
  };

  const openDeleteDialog = async (batch: ImportBatchRecord) => {
    setDeletingBatchId(batch.id);
    setDeletionPreview(null);
    setAckEdited(false);
    setPreviewLoading(true);
    try {
      const res = await authFetch(
        `${getApiUrl()}/api/v1/imports/batches/${batch.id}/deletion-preview`
      );
      const json = await res.json();
      if (res.ok && json.success) {
        setDeletionPreview(json.data);
      } else {
        toast.error(json.error?.message || 'Unable to inspect batch dependencies');
        setDeletingBatchId(null);
      }
    } catch {
      toast.error('Network error preparing batch deletion preview');
      setDeletingBatchId(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirmDeleteBatch = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!deletingBatchId || !deletionPreview || isDeleting) return;
    if (!deletionPreview.canDelete) return;
    if (deletionPreview.editedTransactions.length > 0 && !ackEdited) {
      toast.error('Please confirm the acknowledgment checkbox for edited transactions.');
      return;
    }

    setIsDeleting(true);
    try {
      const res = await authFetch(
        `${getApiUrl()}/api/v1/imports/batches/${deletingBatchId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ acknowledgeEditedTransactions: ackEdited }),
        }
      );
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(json.message || 'Import batch deleted safely');
        setDeletingBatchId(null);
        setDeletionPreview(null);
        setSelectedBatch(null);
        emitDataChange('all');
        await fetchBatches(page);
      } else {
        toast.error(json.error?.message || 'Failed to delete import batch');
      }
    } catch {
      toast.error('Network error deleting import batch');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              Import Data
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Review previous spreadsheet import batches, inspect imported transactions, or safely delete an entire batch.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchBatches(page)}
          disabled={loading}
          className="gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Info Banner */}
      <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground leading-relaxed">
        To import a new spreadsheet, open the <span className="font-semibold text-foreground">Income</span> or{' '}
        <span className="font-semibold text-foreground">Expenses</span> page and click{' '}
        <span className="font-semibold text-foreground">Import Data</span>. Deleting a batch here removes only the
        transactions linked to that exact batch — manually recorded transactions and other import batches are never affected.
      </div>

      {/* Batches Card */}
      <Card className="border-border shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            Import Batch History ({totalCount})
          </CardTitle>
          <CardDescription className="text-xs">
            Sorted by newest import first (Asia/Kolkata time).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : batches.length === 0 ? (
            <div className="py-10 text-center space-y-2 border border-dashed border-border rounded-xl">
              <FileSpreadsheet className="h-8 w-8 mx-auto text-muted-foreground/50" />
              <p className="text-sm font-semibold text-foreground">No import batches yet</p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Upload your historical Income or Expense spreadsheet from the Income or Expenses page to see your batches here.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block rounded-xl border border-border overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2.5 px-3 text-left">File / Batch</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Imported (IST)</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Type</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Imported</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Past / Normal</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Dup Skipped</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {batches.map((b) => {
                      const dt = formatIstDateTime(b.importedAt);
                      const st = STATUS_BADGE[b.status] || STATUS_BADGE.completed;
                      return (
                        <tr key={b.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailSearch('');
                                fetchBatchDetails(b, 1, '');
                              }}
                              className="text-left group"
                            >
                              <p className="font-semibold text-foreground group-hover:text-primary transition-colors break-all max-w-[260px]">
                                {b.originalFilename}
                              </p>
                              <p className="text-[10px] font-mono text-muted-foreground">
                                {b.batchCode} • {formatCurrency(b.totalImportedAmount)}
                              </p>
                            </button>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="text-foreground">{dt.date}</div>
                            <div className="text-[10px] text-muted-foreground">{dt.time}</div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {b.defaultTransactionType}
                            </Badge>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-foreground">
                            {b.importedCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-muted-foreground whitespace-nowrap">
                            {b.pastTransactionCount} / {b.normalTransactionCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-muted-foreground">
                            {b.skippedDuplicateCount}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <Badge variant="outline" className={`text-[10px] ${st.className}`}>
                              {st.label}
                            </Badge>
                            {b.status === 'deleted' && b.deletedAt && (
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                {formatIstDateTime(b.deletedAt).date}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-[11px] gap-1"
                                onClick={() => {
                                  setDetailSearch('');
                                  fetchBatchDetails(b, 1, '');
                                }}
                              >
                                <Eye className="h-3 w-3" /> Details
                              </Button>
                              {b.status === 'completed' && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-[11px] gap-1 text-destructive hover:bg-destructive/10 border-destructive/30"
                                  onClick={() => openDeleteDialog(b)}
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Cards */}
              <div className="md:hidden space-y-3">
                {batches.map((b) => {
                  const dt = formatIstDateTime(b.importedAt);
                  const st = STATUS_BADGE[b.status] || STATUS_BADGE.completed;
                  return (
                    <div
                      key={b.id}
                      className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground break-all leading-snug">
                            {b.originalFilename}
                          </p>
                          <p className="text-[10px] font-mono text-muted-foreground mt-0.5">
                            {b.batchCode} • {dt.date} {dt.time}
                          </p>
                        </div>
                        <Badge variant="outline" className={`text-[10px] shrink-0 ${st.className}`}>
                          {st.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/50 text-[11px]">
                        <div>
                          <span className="text-muted-foreground block">Imported</span>
                          <span className="font-mono font-bold text-foreground">{b.importedCount}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Past / Normal</span>
                          <span className="font-mono text-foreground">
                            {b.pastTransactionCount} / {b.normalTransactionCount}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Amount</span>
                          <span className="font-mono font-semibold text-foreground">
                            {formatCurrency(b.totalImportedAmount)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
                        <span className="text-[10px] text-muted-foreground capitalize">
                          {b.defaultTransactionType} • {b.skippedDuplicateCount} dup skipped
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-[11px]"
                            onClick={() => {
                              setDetailSearch('');
                              fetchBatchDetails(b, 1, '');
                            }}
                          >
                            Details
                          </Button>
                          {b.status === 'completed' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11px] text-destructive border-destructive/30"
                              onClick={() => openDeleteDialog(b)}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 text-xs text-muted-foreground">
                  <span>
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      disabled={page <= 1}
                      onClick={() => fetchBatches(page - 1)}
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-8 w-8"
                      disabled={page >= totalPages}
                      onClick={() => fetchBatches(page + 1)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Batch Details Dialog */}
      <Dialog open={Boolean(selectedBatch)} onOpenChange={(o) => !o && setSelectedBatch(null)}>
        <DialogContent className="w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold pr-6 break-all">
              {selectedBatch?.originalFilename}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {selectedBatch && (
                <>
                  Batch {selectedBatch.batchCode} • {formatIstDateTime(selectedBatch.importedAt).date}{' '}
                  {formatIstDateTime(selectedBatch.importedAt).time} IST •{' '}
                  {selectedBatch.status === 'deleted'
                    ? 'Deleted (audit history preserved)'
                    : `${selectedBatch.importedCount} imported (${selectedBatch.pastTransactionCount} past, ${selectedBatch.normalTransactionCount} normal)`}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
            {selectedBatch?.status === 'deleted' ? (
              <div className="rounded-xl border border-border bg-muted/20 p-5 text-center space-y-1.5 text-xs">
                <p className="font-semibold text-foreground">This import batch was deleted</p>
                {selectedBatch.deletedAt && (
                  <p className="text-muted-foreground">
                    Deleted on {formatIstDateTime(selectedBatch.deletedAt).date} at{' '}
                    {formatIstDateTime(selectedBatch.deletedAt).time} IST
                  </p>
                )}
                {selectedBatch.deletionSummary && (
                  <p className="text-muted-foreground">
                    Removed {selectedBatch.deletionSummary.deletedTransactionCount} transaction(s) (
                    {selectedBatch.deletionSummary.pastDeletedCount} past,{' '}
                    {selectedBatch.deletionSummary.normalDeletedCount} normal).
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-col xsm:flex-row xsm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={detailSearch}
                      onChange={(e) => setDetailSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && selectedBatch) {
                          fetchBatchDetails(selectedBatch, 1, detailSearch);
                        }
                      }}
                      placeholder="Search transactions in this batch..."
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => selectedBatch && fetchBatchDetails(selectedBatch, 1, detailSearch)}
                  >
                    Search
                  </Button>
                </div>

                {detailLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : detailTxs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    No active transactions remain in this batch.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detailTxs.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg border border-border bg-card text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-foreground break-words">{tx.title}</span>
                            <Badge variant="outline" className="text-[10px] py-0">
                              {tx.category}
                            </Badge>
                            {tx.isPastRecorded ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                              >
                                Past
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                              >
                                Normal
                              </Badge>
                            )}
                            {tx.importEditedAfterImport && (
                              <Badge variant="secondary" className="text-[9px] py-0">
                                Edited after import
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                            <span className="font-mono">
                              {new Date(tx.date).toLocaleDateString('en-IN', {
                                timeZone: 'Asia/Kolkata',
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </span>
                            {(tx.importSheetName || tx.importRowNumber) && (
                              <span>
                                Source: {tx.importSheetName || 'Sheet'} #{tx.importRowNumber || '—'}
                              </span>
                            )}
                            {(tx.accountName || tx.creditCardName) && (
                              <span>{tx.accountName || tx.creditCardName}</span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`font-mono font-bold shrink-0 ${
                            tx.type === 'income' ? 'text-[#05A100]' : 'text-rose-600 dark:text-[#CC0000]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatCurrency(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {detailTotalPages > 1 && selectedBatch && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
                    <span>
                      Page {detailPage} of {detailTotalPages} ({detailTotal} records)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={detailPage <= 1}
                        onClick={() => fetchBatchDetails(selectedBatch, detailPage - 1, detailSearch)}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        disabled={detailPage >= detailTotalPages}
                        onClick={() => fetchBatchDetails(selectedBatch, detailPage + 1, detailSearch)}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Batch Confirmation (shadcn AlertDialog) */}
      <AlertDialog
        open={Boolean(deletingBatchId)}
        onOpenChange={(o) => {
          if (!o && !isDeleting) {
            setDeletingBatchId(null);
            setDeletionPreview(null);
          }
        }}
      >
        <AlertDialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-4 w-4" />
              Delete Import Batch
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs leading-relaxed">
              Deleting this import batch will remove all transactions created by this file. Transactions
              created manually or through other import batches will not be affected.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {previewLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Inspecting dependencies and balance reversals...
            </div>
          ) : deletionPreview ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-1">
                <p className="font-semibold text-foreground break-all">
                  {deletionPreview.batch.originalFilename}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Imported {formatIstDateTime(deletionPreview.batch.importedAt).date} at{' '}
                  {formatIstDateTime(deletionPreview.batch.importedAt).time} IST
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-border p-2.5">
                  <span className="text-[10px] text-muted-foreground block">To Delete</span>
                  <span className="font-mono font-bold text-base text-foreground">
                    {deletionPreview.transactionCount}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                  <span className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center justify-center gap-1">
                    <History className="h-2.5 w-2.5" /> Past
                  </span>
                  <span className="font-mono font-bold text-base text-foreground">
                    {deletionPreview.pastTransactionCount}
                  </span>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-1">
                    <Wallet className="h-2.5 w-2.5" /> Normal
                  </span>
                  <span className="font-mono font-bold text-base text-foreground">
                    {deletionPreview.normalTransactionCount}
                  </span>
                </div>
              </div>

              {/* Balance Reversal Preview */}
              {deletionPreview.estimatedReversals.length > 0 ? (
                <div className="rounded-lg border border-border p-3 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Balance Adjustments to Reverse
                  </p>
                  {deletionPreview.estimatedReversals.map((rev, i) => (
                    <div key={i} className="flex items-center justify-between gap-2">
                      <span className="text-foreground truncate">
                        {rev.targetName} ({rev.transactionCount} txn{rev.transactionCount !== 1 ? 's' : ''})
                      </span>
                      <span className="font-mono font-semibold text-foreground shrink-0">
                        {rev.netAmount >= 0 ? '+' : ''}
                        {formatCurrency(rev.netAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  No current bank, credit card, or Cash in Hand balances will be changed (only past transactions or untracked records).
                </p>
              )}

              {/* Blocking Dependencies */}
              {deletionPreview.blockingDependencies.length > 0 && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 space-y-1.5 text-destructive">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Deletion Blocked — Linked Dependencies Found
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    {deletionPreview.blockingDependencies.slice(0, 6).map((d, i) => (
                      <li key={i}>
                        <span className="font-medium">{d.title}:</span> {d.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Edited After Import Warning */}
              {deletionPreview.canDelete && deletionPreview.editedTransactions.length > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 cursor-pointer">
                  <Checkbox
                    checked={ackEdited}
                    onCheckedChange={(c) => setAckEdited(Boolean(c))}
                    className="mt-0.5"
                  />
                  <span className="text-[11px] leading-snug text-foreground">
                    <strong>{deletionPreview.editedTransactions.length} transaction(s)</strong> were
                    edited after import. I understand deleting this batch will remove them and reconcile
                    their current balance effects.
                  </span>
                </label>
              )}
            </div>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                previewLoading ||
                isDeleting ||
                !deletionPreview ||
                !deletionPreview.canDelete ||
                (deletionPreview.editedTransactions.length > 0 && !ackEdited)
              }
              onClick={handleConfirmDeleteBatch}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Delete Batch Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
