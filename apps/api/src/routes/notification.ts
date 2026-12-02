import { Router } from 'express';
import {
  listNotifications,
  getUnreadCount,
  markRead,
  markAllRead,
  archiveOne,
  deleteOne,
  clearRead,
  getPreferences,
  updatePreferences,
  syncForCurrentUser,
  runCronScheduler,
} from '../controllers/notification';
import { authenticate, optionalAuthenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/async-handler';

export const notificationRouter = Router();

// Protected cron scheduler endpoint (supports x-cron-secret header or Admin session)
notificationRouter.post('/cron/run', optionalAuthenticate, asyncHandler(runCronScheduler));

// Authenticated User Routes
notificationRouter.use(authenticate);

notificationRouter.get('/', asyncHandler(listNotifications));
notificationRouter.get('/unread-count', asyncHandler(getUnreadCount));
notificationRouter.get('/preferences', asyncHandler(getPreferences));
notificationRouter.put('/preferences', asyncHandler(updatePreferences));
notificationRouter.post('/sync', asyncHandler(syncForCurrentUser));
notificationRouter.patch('/read-all', asyncHandler(markAllRead));
notificationRouter.patch('/:id/read', asyncHandler(markRead));
notificationRouter.patch('/:id/archive', asyncHandler(archiveOne));
notificationRouter.delete('/', asyncHandler(clearRead));
notificationRouter.delete('/:id', asyncHandler(deleteOne));
