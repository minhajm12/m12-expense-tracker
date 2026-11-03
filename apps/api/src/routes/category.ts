import { Router } from 'express';
import {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getCategoryWiseAnalytics,
  getCategoryDetails,
  getCategoryTransactions,
} from '../controllers/category';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../middleware/async-handler';

export const categoryRouter = Router();

categoryRouter.use(authenticate);

// Analytics & category-wise all-time aggregations (must precede :id)
categoryRouter.get('/analytics', asyncHandler(getCategoryWiseAnalytics));
categoryRouter.get('/:id/details', asyncHandler(getCategoryDetails));
categoryRouter.get('/:id/transactions', asyncHandler(getCategoryTransactions));

// Category CRUD
categoryRouter.get('/', asyncHandler(listCategories));
categoryRouter.post('/', asyncHandler(createCategory));
categoryRouter.patch('/:id', asyncHandler(updateCategory));
categoryRouter.delete('/:id', asyncHandler(deleteCategory));
