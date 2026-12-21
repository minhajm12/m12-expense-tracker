'use client';

import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Upload, FileSpreadsheet, AlertCircle, Info, Loader2, ArrowRight } from 'lucide-react';
import { ImportDefaultType, MAX_IMPORT_FILE_BYTES } from '@finora/shared';

interface ImportStepUploadProps {
  defaultType: ImportDefaultType;
  uploading: boolean;
  error: string | null;
  onFileSelected: (file: File) => void;
}

export function ImportStepUpload({
  defaultType,
  uploading,
  error,
  onFileSelected,
}: ImportStepUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const maxMb = Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024));

  const validateAndAccept = (file: File | undefined) => {
    if (!file) return;
    setSelectedFile(file);
    onFileSelected(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (uploading) return;
    const file = e.dataTransfer.files?.[0];
    validateAndAccept(file);
  };

  return (
    <div className="space-y-5">
      {/* Intro banner */}
      <div className="rounded-xl border border-border bg-muted/30 p-3.5 sm:p-4 flex items-start gap-3">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            defaultType === 'income'
              ? 'bg-[#05A100]/15 text-[#05A100]'
              : 'bg-[#CC0000]/15 text-rose-600 dark:text-[#CC0000]'
          }`}
        >
          <FileSpreadsheet className="h-5 w-5" />
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-foreground">
              Upload {defaultType === 'income' ? 'Income' : 'Expense'} Spreadsheet
            </h3>
            <Badge variant="outline" className="text-[10px]">
              Default: {defaultType === 'income' ? 'Income' : 'Expense'}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Upload your Excel or CSV file. M12 will automatically analyze worksheets, detect individual
            transaction tables, exclude summary/grand totals, check for duplicates, and let you review
            and mark historical records as Past Transactions before anything is saved.
          </p>
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`relative rounded-2xl border-2 border-dashed p-6 sm:p-10 text-center transition-all cursor-pointer ${
          dragging
            ? 'border-primary bg-primary/5 scale-[1.005]'
            : 'border-border hover:border-primary/60 hover:bg-muted/20'
        } ${uploading ? 'opacity-70 pointer-events-none' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            validateAndAccept(file);
            e.target.value = '';
          }}
        />

        <div className="flex flex-col items-center justify-center gap-3">
          {uploading ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Analyzing {selectedFile?.name || 'spreadsheet'}...
                </p>
                <p className="text-xs text-muted-foreground">
                  Inspecting worksheets, detecting tables, excluding summary rows, and checking formats
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Upload className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Drop your spreadsheet here, or click to browse
                </p>
                <p className="text-xs text-muted-foreground">
                  Supports <span className="font-mono font-medium">.xlsx</span>,{' '}
                  <span className="font-mono font-medium">.xls</span>, and{' '}
                  <span className="font-mono font-medium">.csv</span> up to {maxMb} MB
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" className="mt-1 gap-1.5 text-xs">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Choose File
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Error alert */}
      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="min-w-0 break-words">{error}</div>
        </div>
      )}

      {/* Format & Security Notes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-border bg-card p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Info className="h-3.5 w-3.5 text-primary shrink-0" />
            Using Google Sheets?
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Open your sheet in Google Sheets and choose{' '}
            <span className="font-medium text-foreground">File → Download → Microsoft Excel (.xlsx)</span>{' '}
            (or CSV), then upload it here. Multi-sheet workbooks and monthly sections are supported.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Info className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            Safe Financial Import
          </div>
          <p className="text-muted-foreground leading-relaxed">
            Nothing is saved during analysis. Macros and executable formulas are never run. You will
            review every row, exclude duplicates, and manage past-transaction balance protection before
            importing.
          </p>
        </div>
      </div>
    </div>
  );
}
