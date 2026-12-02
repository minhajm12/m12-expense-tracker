import mongoose, { Schema, Document, Model } from 'mongoose';
import {
  NotificationType,
  NotificationPriority,
  NotificationStatus,
  NotificationSourceModule,
} from '@finora/shared';

export interface INotification extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  type: NotificationType;
  category: string;
  title: string;
  message: string;
  priority: NotificationPriority;
  sourceModule: NotificationSourceModule;
  sourceRecordId?: string | null;
  actionUrl?: string | null;
  isRead: boolean;
  readAt?: Date | null;
  status: NotificationStatus;
  resolvedAt?: Date | null;
  scheduledFor?: Date | null;
  expiresAt?: Date | null;
  deduplicationKey?: string | null;
  metadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    type: {
      type: String,
      enum: ['reminder', 'overdue', 'payment', 'investment', 'security', 'account', 'system'],
      required: true,
      index: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
      required: true,
    },
    sourceModule: {
      type: String,
      enum: [
        'credit_cards',
        'emi',
        'investments',
        'chit_fund',
        'lending_borrowing',
        'recurring',
        'budgets',
        'profile',
        'security',
        'system',
      ],
      required: true,
      index: true,
    },
    sourceRecordId: {
      type: String,
      default: null,
    },
    actionUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 250,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['active', 'resolved', 'archived'],
      default: 'active',
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    scheduledFor: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    deduplicationKey: {
      type: String,
      default: null,
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, any>) => {
        ret.id = ret._id ? ret._id.toString() : undefined;
        delete ret._id;
        delete ret.__v;
        delete ret.userId;
        delete ret.deduplicationKey;
        return ret;
      },
    },
  }
);

// Query-aligned indexes
NotificationSchema.index({ userId: 1, status: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, sourceModule: 1, sourceRecordId: 1, status: 1 });
NotificationSchema.index(
  { userId: 1, deduplicationKey: 1 },
  {
    unique: true,
    partialFilterExpression: { deduplicationKey: { $type: 'string' } },
  }
);

export const Notification: Model<INotification> =
  mongoose.models.Notification || mongoose.model<INotification>('Notification', NotificationSchema);
