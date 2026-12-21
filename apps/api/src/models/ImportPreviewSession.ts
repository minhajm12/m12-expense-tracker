import mongoose, { Schema, Document, Model } from 'mongoose';
import {
  ImportDefaultType,
  ImportDetectedTable,
  ImportFileFormat,
} from '@finora/shared';

export interface IStoredParsedRow {
  rowNumber: number; // 1-indexed Excel row number
  cells: Array<{
    c: number; // 0-indexed column
    v: string | number | boolean | null; // raw primitive value
    t?: string; // cell type ('n' | 's' | 'b' | 'd' | 'e')
    w?: string; // formatted display text
    f?: string; // formula string (read-only metadata for summary detection)
    nf?: string; // number format
  }>;
  monthHint?: number | null;
  yearHint?: number | null;
  sectionLabel?: string | null;
  isSubtotalRow?: boolean;
}

export interface IStoredMergedRange {
  sR: number; // 0-indexed start row
  eR: number; // 0-indexed end row
  sC: number; // 0-indexed start col
  eC: number; // 0-indexed end col
}

export interface IStoredParsedTable extends ImportDetectedTable {
  rows: IStoredParsedRow[];
  isHeaderlessContinuation?: boolean;
}

export interface IStoredParsedSheet {
  name: string;
  rowCount: number;
  colCount: number;
  detectedYear: number | null;
  isEmpty: boolean;
  mergedRanges?: IStoredMergedRange[];
  tables: IStoredParsedTable[];
}

export interface IImportPreviewSession extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  filename: string;
  fileFormat: ImportFileFormat;
  fileSizeBytes: number;
  fileHash: string;
  defaultType: ImportDefaultType;
  totalRowsDetected: number;
  sheets: IStoredParsedSheet[];
  warnings: string[];
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ImportPreviewSessionSchema = new Schema<IImportPreviewSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    filename: {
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
      required: true,
      min: 0,
    },
    fileHash: {
      type: String,
      required: true,
    },
    defaultType: {
      type: String,
      enum: ['income', 'expense'],
      required: true,
    },
    totalRowsDetected: {
      type: Number,
      default: 0,
    },
    sheets: {
      type: Schema.Types.Mixed,
      required: true,
    },
    warnings: {
      type: [String],
      default: [],
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

ImportPreviewSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
ImportPreviewSessionSchema.index({ userId: 1, createdAt: -1 });

export const ImportPreviewSession: Model<IImportPreviewSession> =
  mongoose.models.ImportPreviewSession ||
  mongoose.model<IImportPreviewSession>('ImportPreviewSession', ImportPreviewSessionSchema);
