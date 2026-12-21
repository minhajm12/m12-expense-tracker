import mongoose, { Schema, Document, Model } from 'mongoose';
import {
  ImportBatchStatus,
  ImportBalanceEffectSummaryItem,
  ImportFileFormat,
} from '@finora/shared';

export interface IImportBatch extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  batchCode: string;
  clientRequestId?: string;
  originalFilename: string;
  fileFormat: ImportFileFormat;
  fileSizeBytes: number;
  fileHash?: string;
  defaultTransactionType: 'income' | 'expense' | 'mixed';
  transactionTypes: Array<'income' | 'expense'>;
  worksheetNames: string[];
  totalRowsDetected: number;
  individualTransactionsDetected: number;
  summaryRowsExcluded: number;
  pendingRowsSkipped: number;
  importedCount: number;
  skippedDuplicateCount: number;
  invalidCount: number;
  excludedByUserCount: number;
  pastTransactionCount: number;
  normalTransactionCount: number;
  totalImportedAmount: number;
  totalPastAmount: number;
  totalNormalAmount: number;
  status: ImportBatchStatus;
  failureReason?: string;
  atomicityMode?: 'mongodb_transaction' | 'compensating_rollback';
  balanceEffectsSummary: ImportBalanceEffectSummaryItem[];
  importedAt: Date;
  deletedAt?: Date;
  deletedByUserId?: mongoose.Types.ObjectId;
  deletionSummary?: {
    deletedTransactionCount: number;
    pastDeletedCount: number;
    normalDeletedCount: number;
    reversedTargets: string[];
  };
  sourceMetadata?: {
    detectedLayout?: string;
    salaryRowsImported?: number;
    notes?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const BalanceEffectSummarySchema = new Schema(
  {
    targetType: {
      type: String,
      enum: ['bank_account', 'credit_card', 'cash'],
      required: true,
    },
    targetId: { type: String },
    targetName: { type: String, required: true },
    netAmount: { type: Number, required: true },
    transactionCount: { type: Number, required: true },
  },
  { _id: false }
);

const ImportBatchSchema = new Schema<IImportBatch>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Import batch owner userId is required'],
      index: true,
    },
    batchCode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    clientRequestId: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    fileFormat: {
      type: String,
      enum: ['xlsx', 'xls', 'csv'],
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      default: 0,
      min: 0,
    },
    fileHash: {
      type: String,
      trim: true,
      index: true,
    },
    defaultTransactionType: {
      type: String,
      enum: ['income', 'expense', 'mixed'],
      required: true,
    },
    transactionTypes: {
      type: [String],
      enum: ['income', 'expense'],
      default: [],
    },
    worksheetNames: {
      type: [String],
      default: [],
    },
    totalRowsDetected: { type: Number, default: 0 },
    individualTransactionsDetected: { type: Number, default: 0 },
    summaryRowsExcluded: { type: Number, default: 0 },
    pendingRowsSkipped: { type: Number, default: 0 },
    importedCount: { type: Number, default: 0 },
    skippedDuplicateCount: { type: Number, default: 0 },
    invalidCount: { type: Number, default: 0 },
    excludedByUserCount: { type: Number, default: 0 },
    pastTransactionCount: { type: Number, default: 0 },
    normalTransactionCount: { type: Number, default: 0 },
    totalImportedAmount: { type: Number, default: 0 },
    totalPastAmount: { type: Number, default: 0 },
    totalNormalAmount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['processing', 'completed', 'failed', 'deleting', 'deleted'],
      default: 'processing',
      index: true,
    },
    failureReason: { type: String, maxlength: 500 },
    atomicityMode: {
      type: String,
      enum: ['mongodb_transaction', 'compensating_rollback'],
    },
    balanceEffectsSummary: {
      type: [BalanceEffectSummarySchema],
      default: [],
    },
    importedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    deletedAt: { type: Date },
    deletedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    deletionSummary: {
      deletedTransactionCount: { type: Number },
      pastDeletedCount: { type: Number },
      normalDeletedCount: { type: Number },
      reversedTargets: { type: [String] },
    },
    sourceMetadata: {
      detectedLayout: { type: String },
      salaryRowsImported: { type: Number },
      notes: { type: String, maxlength: 500 },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        ret.userId = ret.userId ? ret.userId.toString() : undefined;
        if (ret.deletedByUserId) ret.deletedByUserId = ret.deletedByUserId.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  }
);

ImportBatchSchema.index({ userId: 1, importedAt: -1, _id: -1 });
ImportBatchSchema.index({ userId: 1, status: 1, importedAt: -1 });
ImportBatchSchema.index({ userId: 1, fileHash: 1 });
ImportBatchSchema.index(
  { userId: 1, clientRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientRequestId: { $type: 'string' } },
  }
);

export const ImportBatch: Model<IImportBatch> =
  mongoose.models.ImportBatch || mongoose.model<IImportBatch>('ImportBatch', ImportBatchSchema);
