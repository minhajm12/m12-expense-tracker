import { Request, Response } from 'express';
import {
  notificationQuerySchema,
  updateNotificationPreferencesSchema,
  DEFAULT_NOTIFICATION_PREFERENCES,
  UserRole,
} from '@finora/shared';
import { User } from '../models/User';
import { sendSuccess, sendError } from '../utils/api-response';
import {
  getUserNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  archiveNotification,
  deleteNotification,
  clearReadNotifications,
  resolveNotificationPreferences,
} from '../services/notification';
import {
  syncScheduledNotificationsForUser,
  runGlobalNotificationScheduler,
} from '../services/notification-scheduler';

/**
 * GET /api/v1/notifications
 * Paginated list of notifications for the authenticated user.
 */
export const listNotifications = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const query = notificationQuerySchema.parse(req.query);
  const data = await getUserNotifications(userId, query);
  sendSuccess(res, data);
};

/**
 * GET /api/v1/notifications/unread-count
 * Fast count endpoint for header/sidebar unread badge polling.
 */
export const getUnreadCount = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { unreadCount });
};

/**
 * PATCH /api/v1/notifications/:id/read
 * Marks a single notification owned by req.user as read.
 */
export const markRead = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { id } = req.params;

  const updated = await markNotificationAsRead(userId, id);
  if (!updated) {
    sendError(res, 'Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    return;
  }

  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { notification: updated.toJSON(), unreadCount }, 'Notification marked as read');
};

/**
 * PATCH /api/v1/notifications/read-all
 * Marks all active/unread notifications owned by req.user as read.
 */
export const markAllRead = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const modifiedCount = await markAllNotificationsAsRead(userId);
  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { modifiedCount, unreadCount }, 'All notifications marked as read');
};

/**
 * PATCH /api/v1/notifications/:id/archive
 * Archives a single owned notification.
 */
export const archiveOne = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { id } = req.params;

  const archived = await archiveNotification(userId, id);
  if (!archived) {
    sendError(res, 'Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    return;
  }

  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { id, unreadCount }, 'Notification dismissed');
};

/**
 * DELETE /api/v1/notifications/:id
 * Deletes a single owned notification permanently.
 */
export const deleteOne = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const { id } = req.params;

  const deleted = await deleteNotification(userId, id);
  if (!deleted) {
    sendError(res, 'Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    return;
  }

  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { id, unreadCount }, 'Notification deleted');
};

/**
 * DELETE /api/v1/notifications
 * Clears only read or resolved notifications for the authenticated user.
 */
export const clearRead = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const deletedCount = await clearReadNotifications(userId);
  const unreadCount = await getUnreadNotificationCount(userId);
  sendSuccess(res, { deletedCount, unreadCount }, 'Read and resolved notifications cleared');
};

/**
 * GET /api/v1/notifications/preferences
 */
export const getPreferences = async (req: Request, res: Response): Promise<void> => {
  const prefs = resolveNotificationPreferences(req.user);
  sendSuccess(res, { notifications: prefs });
};

/**
 * PUT /api/v1/notifications/preferences
 * Persists user-specific notification settings cleanly without overwriting unrelated preferences.
 */
export const updatePreferences = async (req: Request, res: Response): Promise<void> => {
  const userId = req.user!._id;
  const validated = updateNotificationPreferencesSchema.parse(req.body);

  const user = await User.findById(userId);
  if (!user) {
    sendError(res, 'User not found', 404, 'USER_NOT_FOUND');
    return;
  }

  const currentNotifPrefs = resolveNotificationPreferences(user);
  const nextNotifPrefs = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...currentNotifPrefs,
    ...validated,
    // Keep critical account/security alerts enforced or cleanly stored
    accountSecurityAlerts:
      validated.accountSecurityAlerts !== undefined ? validated.accountSecurityAlerts : currentNotifPrefs.accountSecurityAlerts,
  };

  user.preferences = {
    ...user.preferences,
    notifyDueDates: nextNotifPrefs.upcomingReminders,
    notifyBudgetAlerts: nextNotifPrefs.systemNotifications,
    notifications: nextNotifPrefs,
  };

  await user.save();
  sendSuccess(res, { notifications: nextNotifPrefs, user: user.toJSON() }, 'Notification preferences updated');
};

/**
 * POST /api/v1/notifications/sync
 * Evaluates due/overdue notifications for the current authenticated user safely.
 */
export const syncForCurrentUser = async (req: Request, res: Response): Promise<void> => {
  const user = req.user!;
  const refDateStr = typeof req.body?.referenceDate === 'string' ? req.body.referenceDate : undefined;
  const referenceDate = refDateStr && !isNaN(Date.parse(refDateStr)) ? new Date(refDateStr) : new Date();

  const result = await syncScheduledNotificationsForUser(user, referenceDate);
  const unreadCount = await getUnreadNotificationCount(user._id);
  sendSuccess(res, { ...result, unreadCount }, 'Notifications synchronized');
};

/**
 * POST /api/v1/notifications/cron/run
 * Protected scheduled execution endpoint for cron workers / Vercel Cron.
 * Authorizes either matching CRON_SECRET header/Bearer token OR authenticated Admin user.
 */
export const runCronScheduler = async (req: Request, res: Response): Promise<void> => {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  const headerSecret =
    (typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '') ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  const isCronAuthorized = Boolean(configuredSecret && headerSecret && headerSecret === configuredSecret);
  const isAdminUser = Boolean(req.user && req.user.role === UserRole.ADMIN);

  if (!isCronAuthorized && !isAdminUser) {
    sendError(res, 'Forbidden: Valid scheduler secret or admin authorization required.', 403, 'FORBIDDEN');
    return;
  }

  const refDateStr = typeof req.body?.referenceDate === 'string' ? req.body.referenceDate : undefined;
  const referenceDate = refDateStr && !isNaN(Date.parse(refDateStr)) ? new Date(refDateStr) : new Date();

  const summary = await runGlobalNotificationScheduler(referenceDate);
  sendSuccess(res, summary, 'Notification scheduler completed');
};
