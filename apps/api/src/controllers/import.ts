import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import {
  MAX_IMPORT_FILE_BYTES,
  importAnalyzeSchema,
  importCheckDuplicatesSchema,
  importCommitSchema,
  importDeleteBatchSchema,
  paginationQuerySchema,
} from '@finora/shared';
import { ImportPreviewSession } from '../models/ImportPreviewSession';
import { ImportBatch } from '../models/ImportBatch';
import { Category, ensureUserCategories } from '../models/Category';
import { sendError, sendSuccess, AppError } from '../utils/api-response';
import {
  buildImportAnalyzeSummary,
  extractImportCandidates,
  fileUploadSpreadsheetAdapter,
  sanitizeSheetsForParseResponse,
} from '../services/import-parser';
import { applyDuplicateDetection, detectDuplicatesForRows } from '../services/import-duplicate';
import {
  buildBatchDeletionPreview,
  commitImportBatch,
  deleteImportBatchSafely,
  getImportBatchDetails,
  listUserImportBatches,
} from '../services/import-service';

const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_PREVIEW_SESSION_BYTES = 8 * 1024 * 1024; // 8 MB safety margin below Mongo 16 MB doc cap

const rawSpreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMPORT_FILE_BYTES,
    files: 1,
  },
}).single('file');

/**
 * Custom multer wrapper so spreadsheet upload errors return accurate, domain-specific messages.
 */
export const spreadsheetUploadMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  rawSpreadsheetUpload(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        sendError(
          res,
          `Spreadsheet file must be ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB or smaller.`,
          400,
          'FILE_TOO_LARGE'
        );
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        sendError(res, 'Only a single spreadsheet file can be uploaded at a time.', 400, 'INVALID_UPLOAD');
        return;
      }
      sendError(res, err.message || 'Spreadsheet upload failed.', 400, 'UPLOAD_ERROR');
      return;
    }
    next(err);
  });
};

/**
 * POST /api/v1/imports/parse
 * Uploads, validates, and analyzes a spreadsheet (.xlsx, .xls, .csv) in memory,
 * storing a TTL-bounded user-scoped preview session in MongoDB.
 */
export const parseSpreadsheet = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const file = req.file;
  if (!file) {
    sendError(res, 'Please select a spreadsheet file (.xlsx, .xls, or .csv) to upload.', 400, 'MISSING_FILE');
    return;
  }

  const rawDefaultType = typeof req.body?.defaultType === 'string' ? req.body.defaultType.toLowerCase() : 'income';
  const defaultType: 'income' | 'expense' = rawDefaultType === 'expense' ? 'expense' : 'income';

  const parsed = await fileUploadSpreadsheetAdapter.loadWorkbook({
    buffer: file.buffer,
    filename: file.originalname,
    mimeType: file.mimetype,
  });

  // Guard MongoDB 16 MB document size limit
  const serializedSize = Buffer.byteLength(JSON.stringify(parsed.sheets), 'utf8');
  if (serializedSize > MAX_PREVIEW_SESSION_BYTES) {
    throw new AppError(
      'This spreadsheet is too large to analyze in a single import session. Please split it by year or worksheet and upload smaller files.',
      400,
      'WORKBOOK_TOO_LARGE'
    );
  }

  // Ensure user's categories exist and extract initial spreadsheet category hints
  await ensureUserCategories(userId);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const sessionDoc = await ImportPreviewSession.create({
    userId,
    filename: file.originalname.slice(0, 255),
    fileFormat: parsed.format,
    fileSizeBytes: file.size,
    fileHash: parsed.fileHash,
    defaultType,
    totalRowsDetected: parsed.totalRowsDetected,
    sheets: parsed.sheets,
    warnings: parsed.warnings,
    expiresAt,
  });

  // Check for previously completed/deleted batch with identical file hash (advisory only — does NOT block!)
  const prevBatch = await ImportBatch.findOne({
    userId,
    fileHash: parsed.fileHash,
    status: { $in: ['completed', 'deleted'] },
  })
    .sort({ importedAt: -1 })
    .lean();

  // Discover spreadsheet category column unique values for quick mapping UI
  const userCategories = await Category.find({ userId }).lean();
  const initialExtract = extractImportCandidates({
    userId: userId.toString(),
    session: sessionDoc,
    defaultType,
    defaultPastTransaction: true,
    userCategories: userCategories.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      type: c.type,
      isEnabled: c.isEnabled !== false,
    })),
  });

  sendSuccess(
    res,
    {
      sessionId: sessionDoc._id.toString(),
      expiresAt: expiresAt.toISOString(),
      fileInfo: {
        filename: sessionDoc.filename,
        format: sessionDoc.fileFormat,
        sizeBytes: sessionDoc.fileSizeBytes,
        fileHash: sessionDoc.fileHash,
      },
      defaultType,
      totalRowsDetected: sessionDoc.totalRowsDetected,
      sheets: sanitizeSheetsForParseResponse(sessionDoc.sheets),
      detectedSpreadsheetCategories: initialExtract.detectedSpreadsheetCategories,
      previousBatchMatch: prevBatch
        ? {
            batchId: prevBatch._id.toString(),
            batchCode: prevBatch.batchCode,
            originalFilename: prevBatch.originalFilename,
            importedAt: prevBatch.importedAt.toISOString(),
            importedCount: prevBatch.importedCount,
            status: prevBatch.status,
          }
        : null,
      warnings: Array.from(new Set([...parsed.warnings, ...initialExtract.warnings])),
    },
    'Spreadsheet analyzed successfully'
  );
};

/**
 * POST /api/v1/imports/analyze
 * Extracts individual transaction candidates using user-confirmed sheet/table/column/category
 * mappings, excludes all summary rows FIRST, and runs intelligent duplicate detection.
 */
export const analyzeImportSession = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const validated = importAnalyzeSchema.parse(req.body);

  if (!mongoose.Types.ObjectId.isValid(validated.sessionId)) {
    sendError(res, 'Invalid import session ID', 400, 'INVALID_SESSION_ID');
    return;
  }

  const sessionDoc = await ImportPreviewSession.findOne({
    _id: validated.sessionId,
    userId,
  });
  if (!sessionDoc) {
    sendError(
      res,
      'Import session expired or not found. Please re-upload your spreadsheet.',
      404,
      'SESSION_EXPIRED'
    );
    return;
  }

  await ensureUserCategories(userId);
  const userCategories = await Category.find({ userId }).lean();

  const extracted = extractImportCandidates({
    userId: userId.toString(),
    session: sessionDoc,
    selectedSheets: validated.selectedSheets,
    selectedTableIds: validated.selectedTableIds,
    includeSalaryColumns: validated.includeSalaryColumns,
    tableMappings: validated.tableMappings,
    tableTypes: validated.tableTypes,
    defaultType: validated.defaultType,
    defaultCategory: validated.defaultCategory,
    categoryMappings: validated.categoryMappings,
    salaryDay: validated.salaryDay,
    yearOverride: validated.yearOverride,
    defaultPastTransaction: validated.defaultPastTransaction,
    defaultPaymentMethod: validated.defaultPaymentMethod,
    defaultPaymentChannel: validated.defaultPaymentChannel,
    defaultAccountId: validated.defaultAccountId,
    defaultCreditCardId: validated.defaultCreditCardId,
    userCategories: userCategories.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      type: c.type,
      isEnabled: c.isEnabled !== false,
    })),
  });

  // Run duplicate detection ONLY on individual transaction candidates (summary rows already excluded!)
  const rowsWithDuplicates = await applyDuplicateDetection(userId, extracted.rows);
  const summary = buildImportAnalyzeSummary(
    sessionDoc.totalRowsDetected,
    rowsWithDuplicates,
    extracted.excludedSummaryRows
  );

  sendSuccess(res, {
    sessionId: sessionDoc._id.toString(),
    rows: rowsWithDuplicates,
    excludedSummaryRows: extracted.excludedSummaryRows,
    detectedSpreadsheetCategories: extracted.detectedSpreadsheetCategories,
    summary,
    warnings: Array.from(new Set([...sessionDoc.warnings, ...extracted.warnings])),
  });
};

/**
 * POST /api/v1/imports/check-duplicates
 * Re-runs duplicate detection when a user edits preview row fields (date/amount/title/category).
 */
export const recheckDuplicates = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const validated = importCheckDuplicatesSchema.parse(req.body);

  const dupMap = await detectDuplicatesForRows(userId, validated.rows);
  const results = validated.rows.map((r) => {
    const found = dupMap.get(r.rowKey);
    return (
      found || {
        rowKey: r.rowKey,
        duplicateStatus: 'new' as const,
        duplicateMatch: null,
        fingerprint: '',
      }
    );
  });

  sendSuccess(res, { results });
};

/**
 * POST /api/v1/imports/commit
 * Safely creates approved transactions using authoritative M12 validation, accounting,
 * idempotency, and batch provenance tracking.
 */
export const commitImport = async (req: Request, res: Response): Promise<void> => {
  const validated = importCommitSchema.parse(req.body);

  const result = await commitImportBatch({
    user: req.user!,
    sessionId: validated.sessionId,
    clientRequestId: validated.clientRequestId,
    defaultType: validated.defaultType,
    filename: validated.filename,
    fileFormat: validated.fileFormat,
    fileSizeBytes: validated.fileSizeBytes,
    fileHash: validated.fileHash,
    worksheetNames: validated.worksheetNames,
    totalRowsDetected: validated.totalRowsDetected,
    individualTransactionsDetected: validated.individualTransactionsDetected,
    summaryRowsExcluded: validated.summaryRowsExcluded,
    pendingRowsSkipped: validated.pendingRowsSkipped,
    skippedDuplicateCount: validated.skippedDuplicateCount,
    invalidCount: validated.invalidCount,
    excludedByUserCount: validated.excludedByUserCount,
    rows: validated.rows,
    notes: validated.notes,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  sendSuccess(
    res,
    result,
    result.alreadyProcessed
      ? 'This import batch was already processed (idempotent).'
      : `Successfully imported ${result.importedCount} transaction(s).`,
    result.alreadyProcessed ? 200 : 201
  );
};

/**
 * GET /api/v1/imports/batches
 * Lists the authenticated user's import batches (newest first).
 */
export const listImportBatches = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const pagination = paginationQuerySchema.parse(req.query);
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;

  const result = await listUserImportBatches({
    userId,
    page: pagination.page,
    limit: pagination.limit,
    status,
  });

  sendSuccess(res, result.items, undefined, 200, {
    timestamp: new Date().toISOString(),
    page: result.page,
    limit: result.limit,
    total: result.total,
    totalPages: result.totalPages,
    hasMore: result.hasMore,
  });
};

/**
 * GET /api/v1/imports/batches/:batchId
 * Returns batch metadata and paginated transactions belonging ONLY to this batch and user.
 */
export const getImportBatch = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { batchId } = req.params;
  const pagination = paginationQuerySchema.parse(req.query);

  const result = await getImportBatchDetails({
    userId,
    batchId,
    page: pagination.page,
    limit: pagination.limit,
    search: pagination.search,
  });

  sendSuccess(res, result, undefined, 200, {
    timestamp: new Date().toISOString(),
    ...result.pagination,
  });
};

/**
 * GET /api/v1/imports/batches/:batchId/deletion-preview
 * Previews counts, estimated balance reversals, blocking dependencies, and edited transactions.
 */
export const previewDeleteImportBatch = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { batchId } = req.params;

  const preview = await buildBatchDeletionPreview(userId, batchId);
  sendSuccess(res, preview);
};

/**
 * DELETE /api/v1/imports/batches/:batchId
 * Safely deletes all transactions belonging exclusively to this batch and user,
 * reconciles live balance effects exactly once, and preserves audit history.
 */
export const deleteImportBatch = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { batchId } = req.params;
  const validated = importDeleteBatchSchema.parse(req.body || {});

  const result = await deleteImportBatchSafely({
    userId,
    batchId,
    acknowledgeEditedTransactions: validated.acknowledgeEditedTransactions,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });

  sendSuccess(
    res,
    result,
    `Import batch deleted. ${result.deletedTransactionCount} transaction(s) removed safely.`
  );
};
