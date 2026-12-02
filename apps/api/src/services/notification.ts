import mongoose from 'mongoose';
import {
  NotificationType,
  NotificationPriority,
  NotificationSourceModule,
  NotificationPreferences,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from '@finora/shared';
import { Notification, INotification } from '../models/Notification';
import { IUser } from '../models/User';

export interface CreateNotificationInput {
  userId: string | mongoose.Types.ObjectId;
  type: NotificationType;
  category: string;
  title: string;
  message: string;
  priority?: NotificationPriority;
  sourceModule: NotificationSourceModule;
  sourceRecordId?: string | null;
  actionUrl?: string | null;
  scheduledFor?: Date | null;
  expiresAt?: Date | null;
  deduplicationKey?: string | null;
  metadata?: Record<string, any>;
  reopenIfResolved?: boolean;
}

/**
 * Ensures notification action URLs strictly point to relative in-app paths (prevents open redirects).
 */
export function sanitizeActionUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  return trimmed.slice(0, 250);
}

/**
 * Resolves effective notification preferences with defaults for legacy users.
 */
export function resolveNotificationPreferences(user?: Pick<IUser, 'preferences'> | null): NotificationPreferences {
  const n = user?.preferences?.notifications;
  return {
    upcomingReminders: n?.upcomingReminders ?? user?.preferences?.notifyDueDates ?? DEFAULT_NOTIFICATION_PREFERENCES.upcomingReminders,
    overdueAlerts: n?.overdueAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.overdueAlerts,
    investmentChitReminders: n?.investmentChitReminders ?? DEFAULT_NOTIFICATION_PREFERENCES.investmentChitReminders,
    lendingBorrowingReminders: n?.lendingBorrowingReminders ?? DEFAULT_NOTIFICATION_PREFERENCES.lendingBorrowingReminders,
    accountSecurityAlerts: n?.accountSecurityAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.accountSecurityAlerts,
    systemNotifications: n?.systemNotifications ?? DEFAULT_NOTIFICATION_PREFERENCES.systemNotifications,
    creditCardReminderDays: (n?.creditCardReminderDays as any) ?? DEFAULT_NOTIFICATION_PREFERENCES.creditCardReminderDays,
    obligationReminderDays: (n?.obligationReminderDays as any) ?? DEFAULT_NOTIFICATION_PREFERENCES.obligationReminderDays,
  };
}

/**
 * Creates a notification idempotently.
 * - If deduplicationKey exists and is active, updates title/message/priority/metadata safely without duplicating or resetting isRead.
 * - If deduplicationKey exists and is resolved:
 *   - By default preserves resolved status (so scheduler doesn't recreate already-handled notifications).
 *   - If reopenIfResolved=true (e.g. an obligation was reopened by deleting a repayment), restores active unread state.
 * - Handles concurrent inserts (E11000) cleanly via retry lookup.
 */
const inFlightDedupLocks = new Map<string, Promise<any>>();
let indexInitDone = false;

async function ensureNotificationIndexes(): Promise<void> {
  if (indexInitDone) return;
  try {
    await Notification.init();
    indexInitDone = true;
  } catch {
    // Index initialization may retry cleanly on next operation
  }
}

export async function createOrUpdateNotification(
  input: CreateNotificationInput
): Promise<{ notification: INotification; created: boolean }> {
  await ensureNotificationIndexes();
  const userObjId =
    typeof input.userId === 'string' ? new mongoose.Types.ObjectId(input.userId) : input.userId;

  const dedupKey = input.deduplicationKey ? input.deduplicationKey.trim() : null;
  if (!dedupKey) {
    return executeCreateOrUpdateNotification(userObjId, null, input);
  }

  const lockKey = `${userObjId.toString()}:${dedupKey}`;
  const prior = inFlightDedupLocks.get(lockKey) || Promise.resolve();
  const nextOp = prior
    .catch(() => undefined)
    .then(() => executeCreateOrUpdateNotification(userObjId, dedupKey, input));

  inFlightDedupLocks.set(lockKey, nextOp);
  try {
    return await nextOp;
  } finally {
    if (inFlightDedupLocks.get(lockKey) === nextOp) {
      inFlightDedupLocks.delete(lockKey);
    }
  }
}

async function executeCreateOrUpdateNotification(
  userObjId: mongoose.Types.ObjectId,
  dedupKey: string | null,
  input: CreateNotificationInput
): Promise<{ notification: INotification; created: boolean }> {
  const safeActionUrl = sanitizeActionUrl(input.actionUrl);

  if (dedupKey) {
    const existing = await Notification.findOne({
      userId: userObjId,
      deduplicationKey: dedupKey,
    });

    if (existing) {
      if (existing.status === 'archived') {
        return { notification: existing, created: false };
      }

      if (existing.status === 'resolved') {
        if (!input.reopenIfResolved) {
          return { notification: existing, created: false };
        }
        existing.status = 'active';
        existing.isRead = false;
        existing.readAt = null;
        existing.resolvedAt = null;
      }

      existing.title = input.title.trim().slice(0, 160);
      existing.message = input.message.trim().slice(0, 500);
      existing.priority = input.priority || existing.priority;
      existing.actionUrl = safeActionUrl;
      existing.metadata = input.metadata;
      if (input.scheduledFor !== undefined) existing.scheduledFor = input.scheduledFor;
      await existing.save();
      return { notification: existing, created: Boolean(input.reopenIfResolved) };
    }
  }

  try {
    const doc = await Notification.create({
      userId: userObjId,
      type: input.type,
      category: input.category.trim(),
      title: input.title.trim().slice(0, 160),
      message: input.message.trim().slice(0, 500),
      priority: input.priority || 'medium',
      sourceModule: input.sourceModule,
      sourceRecordId: input.sourceRecordId || null,
      actionUrl: safeActionUrl,
      isRead: false,
      readAt: null,
      status: 'active',
      scheduledFor: input.scheduledFor || null,
      expiresAt: input.expiresAt || null,
      deduplicationKey: dedupKey,
      metadata: input.metadata,
    });

    return { notification: doc, created: true };
  } catch (err: any) {
    // Handle race condition from concurrent scheduler workers via unique index
    if (err?.code === 11000 && dedupKey) {
      const concurrentExisting = await Notification.findOne({
        userId: userObjId,
        deduplicationKey: dedupKey,
      });
      if (concurrentExisting) {
        return { notification: concurrentExisting, created: false };
      }
    }
    throw err;
  }
}

/**
 * Non-blocking safe notification helper so notification errors never disrupt core financial transactions.
 */
export async function safeNotify(input: CreateNotificationInput): Promise<void> {
  try {
    await createOrUpdateNotification(input);
  } catch (err) {
    console.error('[NotificationService] Failed to record notification:', err);
  }
}

/**
 * Paginated retrieval for a user's Notification Center.
 */
export async function getUserNotifications(
  userId: string | mongoose.Types.ObjectId,
  options: { filter?: 'all' | 'unread' | 'read'; page?: number; limit?: number } = {}
) {
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const filter = options.filter || 'all';
  const page = Math.max(1, options.page || 1);
  const limit = Math.min(50, Math.max(1, options.limit || 20));
  const skip = (page - 1) * limit;

  const query: Record<string, any> = {
    userId: userObjId,
    status: { $ne: 'archived' },
  };

  if (filter === 'unread') {
    query.status = 'active';
    query.isRead = false;
  } else if (filter === 'read') {
    query.isRead = true;
  }

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(query),
    Notification.countDocuments({
      userId: userObjId,
      status: 'active',
      isRead: false,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    notifications: items.map((n) => n.toJSON()),
    unreadCount,
    total,
    page,
    limit,
    totalPages,
    hasMore: page < totalPages,
  };
}

/**
 * Fast unread count query for header badge polling.
 */
export async function getUnreadNotificationCount(
  userId: string | mongoose.Types.ObjectId
): Promise<number> {
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  return Notification.countDocuments({
    userId: userObjId,
    status: 'active',
    isRead: false,
  });
}

/**
 * Marks a single owned notification as read. Returns null if not found or owned by another user.
 */
export async function markNotificationAsRead(
  userId: string | mongoose.Types.ObjectId,
  notificationId: string
): Promise<INotification | null> {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) return null;
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;

  const doc = await Notification.findOne({
    _id: new mongoose.Types.ObjectId(notificationId),
    userId: userObjId,
    status: { $ne: 'archived' },
  });
  if (!doc) return null;

  if (!doc.isRead) {
    doc.isRead = true;
    doc.readAt = new Date();
    await doc.save();
  }
  return doc;
}

/**
 * Marks all unread notifications belonging to the user as read.
 */
export async function markAllNotificationsAsRead(
  userId: string | mongoose.Types.ObjectId
): Promise<number> {
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const res = await Notification.updateMany(
    {
      userId: userObjId,
      status: { $ne: 'archived' },
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );
  return res.modifiedCount || 0;
}

/**
 * Archives an owned notification (removes from Notification Center list cleanly).
 */
export async function archiveNotification(
  userId: string | mongoose.Types.ObjectId,
  notificationId: string
): Promise<INotification | null> {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) return null;
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;

  const doc = await Notification.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(notificationId),
      userId: userObjId,
    },
    {
      $set: {
        status: 'archived',
        isRead: true,
        readAt: new Date(),
      },
    },
    { new: true }
  );
  return doc;
}

/**
 * Deletes an owned notification permanently.
 */
export async function deleteNotification(
  userId: string | mongoose.Types.ObjectId,
  notificationId: string
): Promise<boolean> {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) return false;
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const res = await Notification.deleteOne({
    _id: new mongoose.Types.ObjectId(notificationId),
    userId: userObjId,
  });
  return (res.deletedCount || 0) > 0;
}

/**
 * Clears all read/resolved notifications for a user (keeps active unread obligations intact).
 */
export async function clearReadNotifications(
  userId: string | mongoose.Types.ObjectId
): Promise<number> {
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const res = await Notification.deleteMany({
    userId: userObjId,
    $or: [{ isRead: true }, { status: 'resolved' }],
  });
  return res.deletedCount || 0;
}

/**
 * Automatically resolves active notifications for an underlying source record
 * when its obligation is completed/paid/settled/cancelled/deleted.
 */
export async function resolveNotificationsBySource(
  userId: string | mongoose.Types.ObjectId,
  sourceModule: NotificationSourceModule,
  sourceRecordId: string,
  categories?: string[]
): Promise<number> {
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const query: Record<string, any> = {
    userId: userObjId,
    sourceModule,
    sourceRecordId,
    status: 'active',
  };

  if (categories && categories.length > 0) {
    query.category = { $in: categories };
  }

  const now = new Date();
  const res = await Notification.updateMany(query, {
    $set: {
      status: 'resolved',
      resolvedAt: now,
      isRead: true,
      readAt: now,
    },
  });
  return res.modifiedCount || 0;
}

/**
 * Non-blocking wrapper around resolveNotificationsBySource so notification failures
 * never interrupt core financial operations.
 */
export async function safeResolveNotificationsBySource(
  userId: string | mongoose.Types.ObjectId,
  sourceModule: NotificationSourceModule,
  sourceRecordId: string,
  categories?: string[]
): Promise<void> {
  try {
    await resolveNotificationsBySource(userId, sourceModule, sourceRecordId, categories);
  } catch (err) {
    console.error('[NotificationService] Failed to resolve notifications:', err);
  }
}

/**
 * Resolves active notifications matching explicit deduplication keys (e.g. resolving 'due' reminder once 'overdue').
 */
export async function resolveNotificationsByDeduplicationKeys(
  userId: string | mongoose.Types.ObjectId,
  deduplicationKeys: string[]
): Promise<number> {
  if (!deduplicationKeys.length) return 0;
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;
  const now = new Date();
  const res = await Notification.updateMany(
    {
      userId: userObjId,
      deduplicationKey: { $in: deduplicationKeys },
      status: 'active',
    },
    {
      $set: {
        status: 'resolved',
        resolvedAt: now,
        isRead: true,
        readAt: now,
      },
    }
  );
  return res.modifiedCount || 0;
}
