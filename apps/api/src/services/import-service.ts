import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  ImportBalanceEffectSummaryItem,
  ImportBatchDeletionDependency,
  ImportBatchDeletionPreview,
  ImportCommitResponse,
  PaymentMethod,
  TransactionStatus,
  TransactionType,
  classifyPaymentStatus,
  formatDateToInput,
  fromCents,
  parseDateInput,
  safeAdd,
  safeSubtract,
  toCents,
} from '@finora/shared';
import { Transaction, ITransaction } from '../models/Transaction';
import { BankAccount } from '../models/BankAccount';
import { CreditCard } from '../models/CreditCard';
import { CashAccount } from '../models/CashAccount';
import { Category } from '../models/Category';
import { ChitFundCollection } from '../models/ChitFundCollection';
import { ChitFundPayout } from '../models/ChitFundPayout';
import { ChitFundAdjustment } from '../models/ChitFundAdjustment';
import { InvestmentContribution } from '../models/InvestmentContribution';
import { Investment } from '../models/Investment';
import { EmiOccurrence } from '../models/EmiOccurrence';
import { RecurringOccurrence } from '../models/RecurringOccurrence';
import { ImportBatch, IImportBatch } from '../models/ImportBatch';
import { ImportPreviewSession } from '../models/ImportPreviewSession';
import { AuditLog } from '../models/AuditLog';
import {
  calculatePersonalCashInHand,
  recalculateAccountBalance,
  recalculateCreditCardOutstanding,
} from './financial';
import { computeTransactionFingerprint } from './import-parser';
import { syncBudgetNotificationsForUser } from './notification-scheduler';
import { AppError } from '../utils/api-response';
import { IUser } from '../models/User';

const BANK_FUNDED_METHODS = new Set<string>([
  PaymentMethod.UPI,
  PaymentMethod.DEBIT_CARD,
  PaymentMethod.NET_BANKING,
  PaymentMethod.BANK_TRANSFER,
]);

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function generateBatchCode(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `IMP-${y}${m}${d}-${rand}`;
}

/**
 * Detects whether the active MongoDB connection supports multi-document ACID transactions.
 */
function supportsMongoTransactions(): boolean {
  try {
    const client = mongoose.connection.getClient() as any;
    const topologyType = client?.topology?.description?.type;
    if (topologyType === 'ReplicaSetWithPrimary' || topologyType === 'Sharded') {
      return true;
    }
    const uri = (mongoose.connection as any)?._connectionString || '';
    return typeof uri === 'string' && uri.startsWith('mongodb+srv://');
  } catch {
    return false;
  }
}

export interface CommitImportRowInput {
  rowKey: string;
  sheetName: string;
  rowNumber: number;
  type: 'income' | 'expense';
  date: string; // YYYY-MM-DD
  title: string;
  amount: number;
  category: string;
  paymentMethod: PaymentMethod;
  paymentChannel: 'online' | 'offline' | 'other';
  accountId?: string | null;
  creditCardId?: string | null;
  merchantOrRecipient?: string | null;
  notes?: string | null;
  isPastTransaction: boolean;
  paymentStatusRaw?: string | null;
  paymentStatusConfirmedReceived?: boolean;
  duplicateStatus?: 'new' | 'possible_duplicate' | 'exact_duplicate';
  duplicateOverride?: 'none' | 'import_anyway' | 'not_duplicate';
  fingerprint?: string;
  isMonthlySalaryEntry?: boolean;
}

export interface CommitImportBatchInput {
  user: IUser;
  sessionId?: string;
  clientRequestId: string;
  defaultType: 'income' | 'expense';
  filename?: string;
  fileFormat?: 'xlsx' | 'xls' | 'csv';
  fileSizeBytes?: number;
  fileHash?: string;
  worksheetNames?: string[];
  totalRowsDetected?: number;
  individualTransactionsDetected?: number;
  summaryRowsExcluded?: number;
  pendingRowsSkipped?: number;
  skippedDuplicateCount?: number;
  invalidCount?: number;
  excludedByUserCount?: number;
  rows: CommitImportRowInput[];
  notes?: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Commits an approved batch of imported transactions safely using the authoritative Transaction
 * model, category validation, bank/card/cash ownership checks, chit-fund balance protection,
 * `isPastRecorded` historical accounting flag, idempotency keys, and single-pass authoritative
 * balance recalculations.
 */
export async function commitImportBatch(input: CommitImportBatchInput): Promise<ImportCommitResponse> {
  const userId = input.user._id;
  const userIdStr = userId.toString();

  // 1. Idempotency check: prevent duplicate submission / retry double-creation
  const existingBatch = await ImportBatch.findOne({
    userId,
    clientRequestId: input.clientRequestId,
  });
  if (existingBatch) {
    if (existingBatch.status === 'completed' || existingBatch.status === 'deleted') {
      return {
        batch: existingBatch.toJSON() as any,
        alreadyProcessed: true,
        importedCount: existingBatch.importedCount,
        pastTransactionCount: existingBatch.pastTransactionCount,
        normalTransactionCount: existingBatch.normalTransactionCount,
        skippedDuplicateCount: existingBatch.skippedDuplicateCount,
        invalidCount: existingBatch.invalidCount,
        excludedByUserCount: existingBatch.excludedByUserCount,
        pendingRowsSkipped: existingBatch.pendingRowsSkipped,
        totalImportedAmount: existingBatch.totalImportedAmount,
        balanceEffectsSummary: existingBatch.balanceEffectsSummary || [],
      };
    }
    if (existingBatch.status === 'processing') {
      throw new AppError(
        'This import batch is currently being processed. Please wait a moment and check Settings → Import Data.',
        409,
        'IMPORT_ALREADY_PROCESSING'
      );
    }
  }

  // Load preview session if provided (verify ownership strictly!)
  let previewSession = null;
  if (input.sessionId && mongoose.Types.ObjectId.isValid(input.sessionId)) {
    previewSession = await ImportPreviewSession.findOne({ _id: input.sessionId, userId });
  }

  // 2. Pre-fetch user-owned categories, bank accounts, and credit cards ONCE (no N+1!)
  const [userCategories, userAccounts, userCards] = await Promise.all([
    Category.find({ userId }).lean(),
    BankAccount.find({ userId, isArchived: false }).lean(),
    CreditCard.find({ userId, isArchived: false }).lean(),
  ]);

  const catByTypeAndName = new Map<string, { id: mongoose.Types.ObjectId; name: string }>();
  for (const c of userCategories) {
    catByTypeAndName.set(`${c.type}:${c.name.trim().toLowerCase()}`, { id: c._id, name: c.name });
  }
  const accountMap = new Map(userAccounts.map((a) => [a._id.toString(), a]));
  const cardMap = new Map(userCards.map((c) => [c._id.toString(), c]));

  // 3. Authoritative server-side validation of every single row BEFORE writing anything
  interface ValidatedRow {
    raw: CommitImportRowInput;
    txType: TransactionType;
    resolvedCategory: string;
    resolvedCategoryId?: mongoose.Types.ObjectId;
    accountId?: mongoose.Types.ObjectId;
    creditCardId?: mongoose.Types.ObjectId;
    paymentMethod: PaymentMethod;
    paymentChannel: 'online' | 'offline' | 'other';
    parsedDate: Date;
    fingerprint: string;
    idempotencyKey: string;
  }

  const validatedRows: ValidatedRow[] = [];
  const rowErrors: Array<{ rowKey: string; message: string }> = [];
  const chitDebitTotalsByAccount = new Map<string, number>();

  for (let i = 0; i < input.rows.length; i++) {
    const r = input.rows[i];

    // Enforce pending-income safety rule on server too!
    if (r.type === 'income' && r.paymentStatusRaw) {
      const statusCls = classifyPaymentStatus(r.paymentStatusRaw);
      if (statusCls === 'pending' && !r.paymentStatusConfirmedReceived) {
        rowErrors.push({
          rowKey: r.rowKey,
          message: `"${r.title}" has status "${r.paymentStatusRaw}" and cannot be imported as received income unless confirmed received or excluded.`,
        });
        continue;
      }
    }

    // Validate category strictly against existing user categories (or Uncategorized)
    const trimmedCat = (r.category || '').trim();
    let resolvedCategory = 'Uncategorized';
    let resolvedCategoryId: mongoose.Types.ObjectId | undefined;
    if (trimmedCat && trimmedCat.toLowerCase() !== 'uncategorized') {
      const foundCat = catByTypeAndName.get(`${r.type}:${trimmedCat.toLowerCase()}`);
      if (!foundCat) {
        rowErrors.push({
          rowKey: r.rowKey,
          message: `Category "${trimmedCat}" does not exist for ${r.type} transactions. Select an existing category or Uncategorized.`,
        });
        continue;
      }
      resolvedCategory = foundCat.name;
      resolvedCategoryId = foundCat.id;
    }

    // Validate date
    const parsedDate = parseDateInput(r.date);
    if (isNaN(parsedDate.getTime())) {
      rowErrors.push({ rowKey: r.rowKey, message: `Invalid date "${r.date}" for "${r.title}".` });
      continue;
    }

    // Validate payment method + owned account / credit card
    let accountObjId: mongoose.Types.ObjectId | undefined;
    let cardObjId: mongoose.Types.ObjectId | undefined;
    let paymentMethod = r.paymentMethod || PaymentMethod.OTHER;
    let paymentChannel = r.paymentChannel || 'offline';

    if (paymentMethod === PaymentMethod.CREDIT_CARD) {
      if (!r.creditCardId) {
        if (!r.isPastTransaction) {
          rowErrors.push({
            rowKey: r.rowKey,
            message: `Valid credit card is required for "${r.title}".`,
          });
          continue;
        }
        // Past transactions preserve paymentMethod even when card reference is omitted
      } else if (!cardMap.has(r.creditCardId)) {
        rowErrors.push({
          rowKey: r.rowKey,
          message: `Selected credit card was not found or is archived for "${r.title}".`,
        });
        continue;
      } else {
        cardObjId = new mongoose.Types.ObjectId(r.creditCardId);
      }
    } else if (BANK_FUNDED_METHODS.has(paymentMethod)) {
      if (!r.accountId) {
        if (!r.isPastTransaction) {
          rowErrors.push({
            rowKey: r.rowKey,
            message: `Valid bank account is required for "${r.title}" (${paymentMethod}).`,
          });
          continue;
        }
        // Past transactions preserve paymentMethod without forcing an account reference
      } else if (!accountMap.has(r.accountId)) {
        rowErrors.push({
          rowKey: r.rowKey,
          message: `Selected bank account was not found or is archived for "${r.title}".`,
        });
        continue;
      } else {
        accountObjId = new mongoose.Types.ObjectId(r.accountId);
        // Track normal expenses against designated Chit Fund accounts
        if (!r.isPastTransaction && r.type === 'expense') {
          const acc = accountMap.get(r.accountId)!;
          if (acc.isChitFundAccount) {
            chitDebitTotalsByAccount.set(
              r.accountId,
              safeAdd(chitDebitTotalsByAccount.get(r.accountId) || 0, r.amount)
            );
          }
        }
      }
    } else if (r.accountId) {
      if (!accountMap.has(r.accountId)) {
        rowErrors.push({
          rowKey: r.rowKey,
          message: `Selected bank account was not found or is archived for "${r.title}".`,
        });
        continue;
      }
      accountObjId = new mongoose.Types.ObjectId(r.accountId);
    }

    const fingerprint =
      r.fingerprint ||
      computeTransactionFingerprint({
        userId: userIdStr,
        type: r.type,
        date: r.date,
        amount: r.amount,
        title: r.title,
      });

    validatedRows.push({
      raw: r,
      txType: r.type === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
      resolvedCategory,
      resolvedCategoryId,
      accountId: accountObjId,
      creditCardId: cardObjId,
      paymentMethod,
      paymentChannel,
      parsedDate,
      fingerprint,
      idempotencyKey: `import:${input.clientRequestId}:${r.rowKey}:${i}`.slice(0, 180),
    });
  }

  if (rowErrors.length > 0) {
    throw new AppError(
      `${rowErrors.length} transaction(s) failed server validation and cannot be imported.`,
      400,
      'IMPORT_VALIDATION_FAILED',
      rowErrors.slice(0, 20)
    );
  }

  // Enforce Chit Fund personal available funds rule for normal expenses
  for (const [accId, totalDebit] of chitDebitTotalsByAccount.entries()) {
    const acc = accountMap.get(accId)!;
    const [collections, payouts, adjustments] = await Promise.all([
      ChitFundCollection.find({ userId, receivingBankAccountId: acc._id }).lean(),
      ChitFundPayout.find({ userId, sourceBankAccountId: acc._id }).lean(),
      ChitFundAdjustment.find({ userId, bankAccountId: acc._id }).lean(),
    ]);
    const totalColl = collections.reduce((s, c) => s + (c.actualAmountReceived || 0), 0);
    const totalPay = payouts.reduce((s, p) => s + (p.amount || 0), 0);
    const totalAdj = adjustments.reduce((s, a) => s + (a.amount || 0), 0);
    const chitHeld = Math.max(0, safeAdd(safeSubtract(totalColl, totalPay), totalAdj));
    const personalAvailable = safeSubtract(acc.currentBalance, chitHeld);

    if (totalDebit > personalAvailable) {
      throw new AppError(
        `Total normal expenses (₹${totalDebit.toLocaleString('en-IN')}) exceed personal available balance (₹${personalAvailable.toLocaleString('en-IN')}) in designated Chit Fund account "${acc.accountName}". Mark historical expenses as Past Transaction or choose a different account.`,
        400,
        'INSUFFICIENT_PERSONAL_FUNDS'
      );
    }
  }

  // Compute batch-level statistics
  const txTypeSet = new Set<'income' | 'expense'>();
  const sheetSet = new Set<string>(input.worksheetNames || previewSession?.sheets.map((s) => s.name) || []);
  let pastCount = 0;
  let normalCount = 0;
  let totalCents = 0;
  let pastCents = 0;
  let normalCents = 0;
  let salaryRowsImported = 0;

  const affectedAccountIds = new Set<string>();
  const affectedCardIds = new Set<string>();
  let cashAffected = false;

  const effectAgg = new Map<string, ImportBalanceEffectSummaryItem>();

  for (const vr of validatedRows) {
    txTypeSet.add(vr.raw.type);
    sheetSet.add(vr.raw.sheetName);
    const cents = toCents(vr.raw.amount);
    totalCents += cents;

    if (vr.raw.isMonthlySalaryEntry) salaryRowsImported++;

    if (vr.raw.isPastTransaction) {
      pastCount++;
      pastCents += cents;
    } else {
      normalCount++;
      normalCents += cents;
      const signedCents = vr.raw.type === 'income' ? cents : -cents;

      if (vr.accountId) {
        const idStr = vr.accountId.toString();
        affectedAccountIds.add(idStr);
        const key = `bank:${idStr}`;
        const accName = accountMap.get(idStr)?.accountName || 'Bank Account';
        const cur = effectAgg.get(key) || {
          targetType: 'bank_account' as const,
          targetId: idStr,
          targetName: accName,
          netAmount: 0,
          transactionCount: 0,
        };
        cur.netAmount = fromCents(toCents(cur.netAmount) + signedCents);
        cur.transactionCount += 1;
        effectAgg.set(key, cur);
      } else if (vr.creditCardId) {
        const idStr = vr.creditCardId.toString();
        affectedCardIds.add(idStr);
        const key = `card:${idStr}`;
        const cardName = cardMap.get(idStr)?.cardNickname || 'Credit Card';
        // Expense on card increases outstanding (+amount)
        const cardDelta = vr.raw.type === 'expense' ? cents : -cents;
        const cur = effectAgg.get(key) || {
          targetType: 'credit_card' as const,
          targetId: idStr,
          targetName: cardName,
          netAmount: 0,
          transactionCount: 0,
        };
        cur.netAmount = fromCents(toCents(cur.netAmount) + cardDelta);
        cur.transactionCount += 1;
        effectAgg.set(key, cur);
      } else if (vr.paymentMethod === PaymentMethod.CASH) {
        cashAffected = true;
        const key = 'cash:personal';
        const cur = effectAgg.get(key) || {
          targetType: 'cash' as const,
          targetName: 'Personal Cash in Hand',
          netAmount: 0,
          transactionCount: 0,
        };
        cur.netAmount = fromCents(toCents(cur.netAmount) + signedCents);
        cur.transactionCount += 1;
        effectAgg.set(key, cur);
      }
    }
  }

  const batchDefaultType: 'income' | 'expense' | 'mixed' =
    txTypeSet.size > 1 ? 'mixed' : txTypeSet.has('expense') ? 'expense' : 'income';
  const balanceEffectsSummary = Array.from(effectAgg.values());

  // 4. Persist batch + transactions atomically (MongoDB transaction when supported, else compensating rollback)
  const useMongoTx = supportsMongoTransactions();
  const atomicityMode: 'mongodb_transaction' | 'compensating_rollback' = useMongoTx
    ? 'mongodb_transaction'
    : 'compensating_rollback';

  const batchFilename = previewSession?.filename || input.filename || 'spreadsheet-import';
  const batchFormat = previewSession?.fileFormat || input.fileFormat || 'xlsx';
  const batchSizeBytes = previewSession?.fileSizeBytes ?? input.fileSizeBytes ?? 0;
  const batchFileHash = previewSession?.fileHash || input.fileHash;

  const batchPayload = {
    userId,
    batchCode: generateBatchCode(),
    clientRequestId: input.clientRequestId,
    originalFilename: batchFilename,
    fileFormat: batchFormat,
    fileSizeBytes: batchSizeBytes,
    fileHash: batchFileHash,
    defaultTransactionType: batchDefaultType,
    transactionTypes: Array.from(txTypeSet),
    worksheetNames: Array.from(sheetSet),
    totalRowsDetected: previewSession?.totalRowsDetected ?? input.totalRowsDetected ?? validatedRows.length,
    individualTransactionsDetected: input.individualTransactionsDetected ?? validatedRows.length,
    summaryRowsExcluded: input.summaryRowsExcluded ?? 0,
    pendingRowsSkipped: input.pendingRowsSkipped ?? 0,
    importedCount: validatedRows.length,
    skippedDuplicateCount: input.skippedDuplicateCount ?? 0,
    invalidCount: input.invalidCount ?? 0,
    excludedByUserCount: input.excludedByUserCount ?? 0,
    pastTransactionCount: pastCount,
    normalTransactionCount: normalCount,
    totalImportedAmount: fromCents(totalCents),
    totalPastAmount: fromCents(pastCents),
    totalNormalAmount: fromCents(normalCents),
    status: 'processing' as const,
    atomicityMode,
    balanceEffectsSummary,
    importedAt: new Date(),
    sourceMetadata: {
      salaryRowsImported,
      notes: input.notes,
    },
  };

  let createdBatch: IImportBatch;
  const session = useMongoTx ? await mongoose.startSession() : null;

  const executeInsertAndReconcile = async (activeSession?: mongoose.ClientSession): Promise<IImportBatch> => {
    const batchDocs = await ImportBatch.create([batchPayload], activeSession ? { session: activeSession } : undefined);
    const batchDoc = batchDocs[0];

    try {
      // Chunk inserts in groups of 100 for safe memory/performance on large files
      const CHUNK_SIZE = 100;
      for (let start = 0; start < validatedRows.length; start += CHUNK_SIZE) {
        const chunk = validatedRows.slice(start, start + CHUNK_SIZE);
        const docsToInsert = chunk.map((vr) => {
          const acc = vr.accountId ? accountMap.get(vr.accountId.toString()) : undefined;
          return {
            userId,
            type: vr.txType,
            title: vr.raw.title,
            amount: vr.raw.amount,
            currency: acc?.currency || input.user.currency || 'INR',
            date: vr.parsedDate,
            category: vr.resolvedCategory,
            categoryId: vr.resolvedCategoryId,
            paymentMethod: vr.paymentMethod,
            paymentChannel: vr.paymentChannel,
            accountId: vr.accountId,
            creditCardId: vr.creditCardId,
            merchantOrRecipient: vr.raw.merchantOrRecipient || undefined,
            tags: ['imported'],
            notes: vr.raw.notes || undefined,
            status: TransactionStatus.COMPLETED,
            idempotencyKey: vr.idempotencyKey,
            isExcludedFromBudget: false,
            isPastRecorded: vr.raw.isPastTransaction,
            importBatchId: batchDoc._id,
            importSource: 'spreadsheet_import' as const,
            importFingerprint: vr.fingerprint,
            importSheetName: vr.raw.sheetName,
            importRowNumber: vr.raw.rowNumber,
            importOriginalStatus: vr.raw.paymentStatusRaw || undefined,
            importBalanceEffectApplied: !vr.raw.isPastTransaction,
            importEditedAfterImport: false,
          };
        });

        await Transaction.insertMany(docsToInsert, {
          ordered: true,
          ...(activeSession ? { session: activeSession } : {}),
        });
      }

      // Authoritatively recalculate every affected account, card, and cash in hand EXACTLY ONCE
      for (const accId of affectedAccountIds) {
        await recalculateAccountBalance(accId, userId, activeSession);
      }
      for (const cardId of affectedCardIds) {
        await recalculateCreditCardOutstanding(cardId, userId, activeSession);
      }
      if (cashAffected) {
        await calculatePersonalCashInHand(userId, activeSession);
      }

      batchDoc.status = 'completed';
      await batchDoc.save(activeSession ? { session: activeSession } : undefined);

      // Write audit log inside the same logical flow
      await AuditLog.create(
        [
          {
            userId,
            action: 'IMPORT_BATCH_COMPLETED',
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            details: {
              batchId: batchDoc._id.toString(),
              batchCode: batchDoc.batchCode,
              originalFilename: batchDoc.originalFilename,
              importedCount: batchDoc.importedCount,
              pastTransactionCount: batchDoc.pastTransactionCount,
              normalTransactionCount: batchDoc.normalTransactionCount,
              totalImportedAmount: batchDoc.totalImportedAmount,
              atomicityMode,
            },
          },
        ],
        activeSession ? { session: activeSession } : undefined
      );

      return batchDoc;
    } catch (err) {
      if (!activeSession) {
        // Compensating rollback for standalone MongoDB topology
        try {
          await Transaction.deleteMany({ userId, importBatchId: batchDoc._id });
          for (const accId of affectedAccountIds) {
            await recalculateAccountBalance(accId, userId);
          }
          for (const cardId of affectedCardIds) {
            await recalculateCreditCardOutstanding(cardId, userId);
          }
          if (cashAffected) {
            await calculatePersonalCashInHand(userId);
          }
          batchDoc.status = 'failed';
          batchDoc.failureReason = err instanceof Error ? err.message.slice(0, 450) : 'Import failed and rolled back';
          await batchDoc.save();
        } catch (rollbackErr) {
          console.error('[ImportService] Compensating rollback error:', rollbackErr);
        }
      }
      throw err;
    }
  };

  try {
    if (session) {
      let txResult!: IImportBatch;
      await session.withTransaction(async () => {
        txResult = await executeInsertAndReconcile(session);
      });
      createdBatch = txResult;
    } else {
      createdBatch = await executeInsertAndReconcile(undefined);
    }
  } finally {
    if (session) {
      await session.endSession();
    }
  }

  // Cleanup preview session after successful import
  if (previewSession) {
    await ImportPreviewSession.deleteOne({ _id: previewSession._id, userId }).catch(() => {});
  }

  // Non-blocking budget threshold notification check if normal expenses were imported
  if (validatedRows.some((vr) => vr.raw.type === 'expense' && !vr.raw.isPastTransaction)) {
    try {
      await syncBudgetNotificationsForUser(input.user);
    } catch (err) {
      console.error('[ImportService] Budget notification sync failed:', err);
    }
  }

  return {
    batch: createdBatch.toJSON() as any,
    alreadyProcessed: false,
    importedCount: createdBatch.importedCount,
    pastTransactionCount: createdBatch.pastTransactionCount,
    normalTransactionCount: createdBatch.normalTransactionCount,
    skippedDuplicateCount: createdBatch.skippedDuplicateCount,
    invalidCount: createdBatch.invalidCount,
    excludedByUserCount: createdBatch.excludedByUserCount,
    pendingRowsSkipped: createdBatch.pendingRowsSkipped,
    totalImportedAmount: createdBatch.totalImportedAmount,
    balanceEffectsSummary: createdBatch.balanceEffectsSummary || [],
  };
}

/**
 * Inspects all transactions belonging to an import batch for deletion safety:
 * - Linked refunds outside this batch
 * - Investment contributions / payouts
 * - EMI occurrences
 * - Recurring occurrences
 * - Chit fund collections
 * - Cash account adjustments
 * - Transactions edited after import
 * - Exact account / card / cash balance reversals required
 */
export async function buildBatchDeletionPreview(
  userId: mongoose.Types.ObjectId,
  batchId: string
): Promise<ImportBatchDeletionPreview> {
  if (!mongoose.Types.ObjectId.isValid(batchId)) {
    throw new AppError('Invalid import batch ID', 400, 'INVALID_BATCH_ID');
  }

  const batch = await ImportBatch.findOne({ _id: batchId, userId });
  if (!batch) {
    throw new AppError('Import batch not found', 404, 'BATCH_NOT_FOUND');
  }

  const batchTxs = await Transaction.find({ userId, importBatchId: batch._id }).lean();
  const txIds = batchTxs.map((t) => t._id);
  const txById = new Map(batchTxs.map((t) => [t._id.toString(), t]));

  const [accounts, cards] = await Promise.all([
    BankAccount.find({ userId }).select('_id accountName').lean(),
    CreditCard.find({ userId }).select('_id cardNickname').lean(),
  ]);
  const accountMap = new Map(accounts.map((a) => [a._id.toString(), a.accountName]));
  const cardMap = new Map(cards.map((c) => [c._id.toString(), c.cardNickname]));

  const blockingDependencies: ImportBatchDeletionDependency[] = [];
  const editedTransactions: ImportBatchDeletionDependency[] = [];

  if (txIds.length > 0) {
    // Run ALL dependency checks in parallel
    const [
      externalLinkedRefunds,
      investmentContribs,
      investmentPayouts,
      emiOccurrences,
      recurringOccurrences,
      chitCollections,
      cashAccountsWithAdj,
    ] = await Promise.all([
      Transaction.find({
        userId,
        originalExpenseId: { $in: txIds },
        importBatchId: { $ne: batch._id },
        status: { $ne: TransactionStatus.CANCELLED },
      })
        .select('_id title amount date originalExpenseId')
        .lean(),
      InvestmentContribution.find({ userId, transactionId: { $in: txIds } })
        .select('_id transactionId actualAmount')
        .lean(),
      Investment.find({ userId, payoutTransactionId: { $in: txIds } })
        .select('_id name payoutTransactionId')
        .lean(),
      EmiOccurrence.find({ userId, transactionId: { $in: txIds } })
        .select('_id transactionId installmentNumber')
        .lean(),
      RecurringOccurrence.find({ userId, transactionId: { $in: txIds } })
        .select('_id transactionId occurrenceKey')
        .lean(),
      ChitFundCollection.find({ userId, transactionId: { $in: txIds } })
        .select('_id transactionId collectionPeriod')
        .lean(),
      CashAccount.find({ userId, 'adjustments.transactionId': { $in: txIds } })
        .select('adjustments')
        .lean(),
    ]);

    const addDep = (
      txId: string,
      type: ImportBatchDeletionDependency['dependencyType'],
      reason: string,
      blocking: boolean
    ) => {
      const tx = txById.get(txId);
      if (!tx) return;
      const entry: ImportBatchDeletionDependency = {
        transactionId: txId,
        title: tx.title,
        amount: tx.amount,
        date: formatDateToInput(tx.date, 'Asia/Kolkata'),
        reason,
        dependencyType: type,
        blocking,
      };
      if (blocking) blockingDependencies.push(entry);
      else editedTransactions.push(entry);
    };

    for (const ref of externalLinkedRefunds) {
      if (ref.originalExpenseId) {
        addDep(
          ref.originalExpenseId.toString(),
          'linked_refund',
          `Referenced by refund "${ref.title}" (₹${ref.amount.toLocaleString('en-IN')}). Unlink the refund first.`,
          true
        );
      }
    }
    for (const ic of investmentContribs) {
      if (ic.transactionId) {
        addDep(
          ic.transactionId.toString(),
          'investment_contribution',
          'Linked to an Investment contribution record.',
          true
        );
      }
    }
    for (const ip of investmentPayouts) {
      if (ip.payoutTransactionId) {
        addDep(
          ip.payoutTransactionId.toString(),
          'investment_payout',
          `Linked to payout for investment "${ip.name}".`,
          true
        );
      }
    }
    for (const eo of emiOccurrences) {
      if (eo.transactionId) {
        addDep(
          eo.transactionId.toString(),
          'emi_occurrence',
          `Linked to EMI installment #${eo.installmentNumber}.`,
          true
        );
      }
    }
    for (const ro of recurringOccurrences) {
      if (ro.transactionId) {
        addDep(
          ro.transactionId.toString(),
          'recurring_occurrence',
          `Linked to recurring occurrence ${ro.occurrenceKey}.`,
          true
        );
      }
    }
    for (const cc of chitCollections) {
      if (cc.transactionId) {
        addDep(
          cc.transactionId.toString(),
          'chit_collection',
          `Linked to Chit Fund collection (${cc.collectionPeriod}).`,
          true
        );
      }
    }
    for (const ca of cashAccountsWithAdj) {
      for (const adj of ca.adjustments || []) {
        if (adj.transactionId && txById.has(adj.transactionId.toString())) {
          addDep(
            adj.transactionId.toString(),
            'cash_adjustment',
            'Linked to a Personal Cash adjustment entry.',
            true
          );
        }
      }
    }

    for (const tx of batchTxs) {
      if (tx.importEditedAfterImport) {
        addDep(
          tx._id.toString(),
          'edited_after_import',
          'This imported transaction was edited after import. Deleting the batch will remove it and reconcile its current balance effect.',
          false
        );
      }
    }
  }

  // Calculate exact reversals using LIVE transaction state (handles post-import edits safely!)
  let pastCount = 0;
  let normalCount = 0;
  const reversalAgg = new Map<string, ImportBalanceEffectSummaryItem>();

  for (const tx of batchTxs) {
    if (tx.isPastRecorded) {
      pastCount++;
      continue;
    }
    normalCount++;
    if (tx.status !== TransactionStatus.COMPLETED) continue;

    const cents = toCents(tx.amount);
    // Reversal is the exact opposite of the transaction's live balance effect
    const reverseBankCents =
      tx.type === TransactionType.INCOME ? -cents : tx.type === TransactionType.EXPENSE ? cents : 0;

    if (tx.accountId && reverseBankCents !== 0) {
      const idStr = tx.accountId.toString();
      const key = `bank:${idStr}`;
      const cur = reversalAgg.get(key) || {
        targetType: 'bank_account' as const,
        targetId: idStr,
        targetName: accountMap.get(idStr) || 'Bank Account',
        netAmount: 0,
        transactionCount: 0,
      };
      cur.netAmount = fromCents(toCents(cur.netAmount) + reverseBankCents);
      cur.transactionCount += 1;
      reversalAgg.set(key, cur);
    } else if (tx.creditCardId) {
      const idStr = tx.creditCardId.toString();
      const key = `card:${idStr}`;
      const reverseCardCents = tx.type === TransactionType.EXPENSE ? -cents : 0;
      const cur = reversalAgg.get(key) || {
        targetType: 'credit_card' as const,
        targetId: idStr,
        targetName: cardMap.get(idStr) || 'Credit Card',
        netAmount: 0,
        transactionCount: 0,
      };
      cur.netAmount = fromCents(toCents(cur.netAmount) + reverseCardCents);
      cur.transactionCount += 1;
      reversalAgg.set(key, cur);
    } else if (tx.paymentMethod === PaymentMethod.CASH && !tx.isUntrackedCash && tx.cashSource !== 'untracked_cash' && reverseBankCents !== 0) {
      const key = 'cash:personal';
      const cur = reversalAgg.get(key) || {
        targetType: 'cash' as const,
        targetName: 'Personal Cash in Hand',
        netAmount: 0,
        transactionCount: 0,
      };
      cur.netAmount = fromCents(toCents(cur.netAmount) + reverseBankCents);
      cur.transactionCount += 1;
      reversalAgg.set(key, cur);
    }
  }

  return {
    batch: batch.toJSON() as any,
    transactionCount: batchTxs.length,
    pastTransactionCount: pastCount,
    normalTransactionCount: normalCount,
    estimatedReversals: Array.from(reversalAgg.values()),
    blockingDependencies,
    editedTransactions,
    canDelete: batch.status === 'completed' && blockingDependencies.length === 0,
  };
}

/**
 * Safely deletes all transactions owned by a specific import batch and authenticated user,
 * reconciles affected account/card/cash balances exactly once, protects against concurrent
 * or repeated deletion via an atomic state lock, and preserves batch audit history.
 */
export async function deleteImportBatchSafely(params: {
  userId: mongoose.Types.ObjectId;
  batchId: string;
  acknowledgeEditedTransactions?: boolean;
  ipAddress?: string;
  userAgent?: string;
}): Promise<{
  batch: any;
  alreadyDeleted: boolean;
  deletedTransactionCount: number;
  pastDeletedCount: number;
  normalDeletedCount: number;
  reversedTargets: string[];
}> {
  const { userId, batchId, acknowledgeEditedTransactions, ipAddress, userAgent } = params;

  if (!mongoose.Types.ObjectId.isValid(batchId)) {
    throw new AppError('Invalid import batch ID', 400, 'INVALID_BATCH_ID');
  }

  // Check if batch exists for this user first (handles idempotent already-deleted check cleanly)
  const existing = await ImportBatch.findOne({ _id: batchId, userId });
  if (!existing) {
    throw new AppError('Import batch not found', 404, 'BATCH_NOT_FOUND');
  }
  if (existing.status === 'deleted') {
    throw new AppError(
      'This import batch has already been deleted. No further balance changes were made.',
      409,
      'BATCH_ALREADY_DELETED'
    );
  }
  if (existing.status === 'deleting') {
    throw new AppError(
      'This import batch is currently being deleted. Please wait a moment.',
      409,
      'BATCH_DELETION_IN_PROGRESS'
    );
  }
  if (existing.status !== 'completed') {
    throw new AppError(
      `Only completed import batches can be deleted (current status: ${existing.status}).`,
      400,
      'INVALID_BATCH_STATUS'
    );
  }

  // 1. Acquire atomic lock so concurrent double-clicks cannot delete twice or double-reverse!
  const lockedBatch = await ImportBatch.findOneAndUpdate(
    { _id: batchId, userId, status: 'completed' },
    { $set: { status: 'deleting' } },
    { new: true }
  );

  if (!lockedBatch) {
    throw new AppError(
      'This import batch is already being deleted or has already been removed.',
      409,
      'BATCH_ALREADY_LOCKED'
    );
  }

  try {
    // 2. Run dependency inspection while locked
    const preview = await buildBatchDeletionPreview(userId, batchId);

    if (preview.blockingDependencies.length > 0) {
      // Revert lock safely before throwing!
      await ImportBatch.updateOne(
        { _id: batchId, userId, status: 'deleting' },
        { $set: { status: 'completed' } }
      );
      throw new AppError(
        `Cannot delete import batch: ${preview.blockingDependencies.length} transaction(s) are linked to other financial records (refunds, investments, EMIs, recurring, chit, or cash adjustments). Resolve those dependencies first.`,
        409,
        'BATCH_HAS_DEPENDENCIES',
        preview.blockingDependencies
      );
    }

    if (preview.editedTransactions.length > 0 && !acknowledgeEditedTransactions) {
      await ImportBatch.updateOne(
        { _id: batchId, userId, status: 'deleting' },
        { $set: { status: 'completed' } }
      );
      throw new AppError(
        `${preview.editedTransactions.length} transaction(s) in this batch were edited after import. Confirm acknowledgment to delete them and reconcile their current balance effects.`,
        409,
        'EDITED_TRANSACTIONS_CONFIRM_REQUIRED',
        preview.editedTransactions
      );
    }

    // 3. Collect exact affected targets from LIVE transactions belonging ONLY to this batch + user
    const batchTxs = await Transaction.find({ userId, importBatchId: lockedBatch._id });
    const affectedAccountIds = new Set<string>();
    const affectedCardIds = new Set<string>();
    let cashAffected = false;
    let pastDeletedCount = 0;
    let normalDeletedCount = 0;

    for (const tx of batchTxs) {
      if (tx.isPastRecorded) {
        pastDeletedCount++;
        // Past transactions never affected current balances — skip balance recalculation targets!
        continue;
      }
      normalDeletedCount++;
      if (tx.accountId) affectedAccountIds.add(tx.accountId.toString());
      if (tx.creditCardId) affectedCardIds.add(tx.creditCardId.toString());
      if (tx.paymentMethod === PaymentMethod.CASH && !tx.isUntrackedCash && tx.cashSource !== 'untracked_cash') {
        cashAffected = true;
      }
    }

    const useMongoTx = supportsMongoTransactions();
    const session = useMongoTx ? await mongoose.startSession() : null;
    let deletedTransactionCount = 0;
    const reversedTargets = preview.estimatedReversals.map((r) => r.targetName);

    const performDeletion = async (activeSession?: mongoose.ClientSession) => {
      const delRes = await Transaction.deleteMany(
        { userId, importBatchId: lockedBatch._id },
        activeSession ? { session: activeSession } : undefined
      );
      deletedTransactionCount = delRes.deletedCount || 0;

      // Authoritatively recalculate ONLY affected accounts/cards/cash that had live (non-past) transactions!
      for (const accId of affectedAccountIds) {
        await recalculateAccountBalance(accId, userId, activeSession);
      }
      for (const cardId of affectedCardIds) {
        await recalculateCreditCardOutstanding(cardId, userId, activeSession);
      }
      if (cashAffected) {
        await calculatePersonalCashInHand(userId, activeSession);
      }

      const now = new Date();
      await ImportBatch.updateOne(
        { _id: lockedBatch._id, userId },
        {
          $set: {
            status: 'deleted',
            deletedAt: now,
            deletedByUserId: userId,
            deletionSummary: {
              deletedTransactionCount,
              pastDeletedCount,
              normalDeletedCount,
              reversedTargets,
            },
          },
        },
        activeSession ? { session: activeSession } : undefined
      );

      await AuditLog.create(
        [
          {
            userId,
            action: 'IMPORT_BATCH_DELETED',
            ipAddress,
            userAgent,
            details: {
              batchId: lockedBatch._id.toString(),
              batchCode: lockedBatch.batchCode,
              originalFilename: lockedBatch.originalFilename,
              deletedTransactionCount,
              pastDeletedCount,
              normalDeletedCount,
              reversedTargets,
            },
          },
        ],
        activeSession ? { session: activeSession } : undefined
      );
    };

    try {
      if (session) {
        await session.withTransaction(async () => {
          await performDeletion(session);
        });
      } else {
        await performDeletion(undefined);
      }
    } finally {
      if (session) await session.endSession();
    }

    const updatedBatch = await ImportBatch.findOne({ _id: lockedBatch._id, userId });
    return {
      batch: updatedBatch!.toJSON(),
      alreadyDeleted: false,
      deletedTransactionCount,
      pastDeletedCount,
      normalDeletedCount,
      reversedTargets,
    };
  } catch (err) {
    // If anything failed before marking deleted, restore status back to 'completed' safely so user can inspect/retry!
    await ImportBatch.updateOne(
      { _id: lockedBatch._id, userId, status: 'deleting' },
      { $set: { status: 'completed' } }
    ).catch(() => {});
    throw err;
  }
}

export async function listUserImportBatches(params: {
  userId: mongoose.Types.ObjectId;
  page: number;
  limit: number;
  status?: string;
}) {
  const filter: Record<string, unknown> = { userId: params.userId };
  if (params.status && params.status !== 'all') {
    filter.status = params.status;
  }
  const skip = (params.page - 1) * params.limit;
  const [total, docs] = await Promise.all([
    ImportBatch.countDocuments(filter),
    ImportBatch.find(filter)
      .sort({ importedAt: -1, createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(params.limit),
  ]);

  return {
    items: docs.map((d) => d.toJSON()),
    total,
    page: params.page,
    limit: params.limit,
    totalPages: Math.ceil(total / params.limit),
    hasMore: skip + docs.length < total,
  };
}

export async function getImportBatchDetails(params: {
  userId: mongoose.Types.ObjectId;
  batchId: string;
  page: number;
  limit: number;
  search?: string;
}) {
  if (!mongoose.Types.ObjectId.isValid(params.batchId)) {
    throw new AppError('Invalid import batch ID', 400, 'INVALID_BATCH_ID');
  }

  const batch = await ImportBatch.findOne({ _id: params.batchId, userId: params.userId });
  if (!batch) {
    throw new AppError('Import batch not found', 404, 'BATCH_NOT_FOUND');
  }

  const txFilter: Record<string, unknown> = {
    userId: params.userId,
    importBatchId: batch._id,
  };

  if (params.search && params.search.trim()) {
    const rx = { $regex: escapeRegex(params.search.trim()), $options: 'i' };
    txFilter.$or = [{ title: rx }, { category: rx }, { notes: rx }, { importSheetName: rx }];
  }

  const skip = (params.page - 1) * params.limit;
  const [total, rawTxs, accounts, cards] = await Promise.all([
    Transaction.countDocuments(txFilter),
    Transaction.find(txFilter)
      .sort({ date: -1, importRowNumber: 1, _id: -1 })
      .skip(skip)
      .limit(params.limit)
      .lean(),
    BankAccount.find({ userId: params.userId }).select('_id accountName').lean(),
    CreditCard.find({ userId: params.userId }).select('_id cardNickname').lean(),
  ]);

  const accMap = new Map(accounts.map((a) => [a._id.toString(), a.accountName]));
  const cardMap = new Map(cards.map((c) => [c._id.toString(), c.cardNickname]));

  const transactions = rawTxs.map((t: any) => ({
    ...t,
    id: t._id.toString(),
    _id: t._id.toString(),
    accountId: t.accountId ? t.accountId.toString() : undefined,
    creditCardId: t.creditCardId ? t.creditCardId.toString() : undefined,
    categoryId: t.categoryId ? t.categoryId.toString() : undefined,
    importBatchId: t.importBatchId ? t.importBatchId.toString() : undefined,
    accountName: t.accountId ? accMap.get(t.accountId.toString()) : undefined,
    creditCardName: t.creditCardId ? cardMap.get(t.creditCardId.toString()) : undefined,
    date: t.date instanceof Date ? t.date.toISOString() : t.date,
    createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : t.createdAt,
    updatedAt: t.updatedAt instanceof Date ? t.updatedAt.toISOString() : t.updatedAt,
  }));

  return {
    batch: batch.toJSON(),
    transactions,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.ceil(total / params.limit),
      hasMore: skip + transactions.length < total,
    },
  };
}
