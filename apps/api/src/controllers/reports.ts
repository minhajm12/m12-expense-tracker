import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Transaction } from '../models/Transaction';
import {
  getFinancialReport,
  generateTransactionsCsv,
  getMonthlyIncomeSummary,
  getMonthlyExpensesSummary,
  getAvailableIncomeCategories,
  updateConfiguredIncomeCategories,
  getAvailableExpenseCategories,
  updateConfiguredExpenseCategories,
} from '../services/reports';
import { getTrendAnalytics } from '../services/analytics-trends';
import { AnalyticsTimeMode, TransactionStatus, TransactionType, getStartOfDay, getEndOfDay } from '@finora/shared';
import { getCycleKey } from './recurring';

export const getReports = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const { startDate, endDate, accountId, category, paymentMethod, includeForecast } = req.query;

    const start = startDate
      ? getStartOfDay(startDate as string)
      : getStartOfDay(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    const end = endDate ? getEndOfDay(endDate as string) : getEndOfDay(new Date());

    const reportData = await getFinancialReport(userId, start, end, {
      accountId: accountId ? (accountId as string) : undefined,
      category: category ? (category as string) : undefined,
      paymentMethod: paymentMethod ? (paymentMethod as string) : undefined,
      includeForecast: includeForecast === 'true',
    });

    res.status(200).json({
      success: true,
      data: reportData,
    });
  } catch (err) {
    next(err);
  }
};

export const exportTransactionsCsv = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);

    const { startDate, endDate, type, category, accountId, paymentMethod } = req.query;

    const query: Record<string, any> = {
      userId,
      status: TransactionStatus.COMPLETED,
      // Strictly exclude CHIT_SEPARATION and TRANSFER by default
      type: type || { $nin: [TransactionType.CHIT_SEPARATION, TransactionType.TRANSFER] },
    };

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = getStartOfDay(startDate as string);
      if (endDate) query.date.$lte = getEndOfDay(endDate as string);
    }

    if (category) query.category = category;
    if (paymentMethod) query.paymentMethod = paymentMethod;
    if (accountId && mongoose.Types.ObjectId.isValid(accountId as string)) {
      query.$or = [
        { accountId: new mongoose.Types.ObjectId(accountId as string) },
        { destinationAccountId: new mongoose.Types.ObjectId(accountId as string) },
      ];
    }

    const transactions = await Transaction.find(query).sort({ date: -1 });
    const csvContent = generateTransactionsCsv(transactions);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="m12-expense-tracker-transactions-export.csv"');
    res.status(200).send(csvContent);
  } catch (err) {
    next(err);
  }
};

export const getMonthlyIncomeReport = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const targetMonth =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : getCycleKey(new Date(), 'Asia/Kolkata');

    const data = await getMonthlyIncomeSummary(userId, targetMonth);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getMonthlyExpensesReport = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const targetMonth =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : getCycleKey(new Date(), 'Asia/Kolkata');

    const data = await getMonthlyExpensesSummary(userId, targetMonth);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getIncomeCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const data = await getAvailableIncomeCategories(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateIncomeCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const categories = Array.isArray(req.body.categories) ? req.body.categories : [];
    const updated = await updateConfiguredIncomeCategories(userId, categories);
    res.status(200).json({ success: true, data: { configuredCategories: updated } });
  } catch (err) {
    next(err);
  }
};

export const getExpenseCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const data = await getAvailableExpenseCategories(userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const updateExpenseCategories = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const categories = Array.isArray(req.body.categories) ? req.body.categories : [];
    const updated = await updateConfiguredExpenseCategories(userId, categories);
    res.status(200).json({ success: true, data: { configuredCategories: updated } });
  } catch (err) {
    next(err);
  }
};

function parseCategoryListParam(raw: unknown): string[] {
  const values: string[] = [];
  if (typeof raw === 'string') {
    values.push(raw);
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') values.push(item);
    }
  }
  const unique = new Set<string>();
  for (const val of values) {
    for (const part of val.split(',')) {
      const trimmed = part.trim();
      if (trimmed && trimmed.toLowerCase() !== 'all') {
        unique.add(trimmed);
      }
    }
  }
  return Array.from(unique).slice(0, 100);
}

function parseTrendQuery(query: Request['query']) {
  const rawMode = typeof query.mode === 'string' ? query.mode.toLowerCase() : 'year';
  const mode: AnalyticsTimeMode =
    rawMode === 'month' || rawMode === 'all' || rawMode === 'custom' ? rawMode : 'year';
  const year = typeof query.year === 'string' && /^\d{4}$/.test(query.year) ? parseInt(query.year, 10) : undefined;
  const compareYear =
    typeof query.compareYear === 'string' && /^\d{4}$/.test(query.compareYear)
      ? parseInt(query.compareYear, 10)
      : undefined;
  const month = typeof query.month === 'string' ? query.month : undefined;
  const startDate = typeof query.startDate === 'string' ? query.startDate : undefined;
  const endDate = typeof query.endDate === 'string' ? query.endDate : undefined;
  const category = typeof query.category === 'string' ? query.category : undefined;
  const categories = parseCategoryListParam(
    query.categories ?? query.categoryIds ?? query.category
  );
  const topLimit =
    typeof query.limit === 'string' && /^\d+$/.test(query.limit) ? parseInt(query.limit, 10) : undefined;

  return { mode, year, compareYear, month, startDate, endDate, category, categories, topLimit };
}

export const getIncomeTrends = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const parsed = parseTrendQuery(req.query);
    const data = await getTrendAnalytics({ userId, type: 'income', ...parsed });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getExpenseTrends = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const parsed = parseTrendQuery(req.query);
    const data = await getTrendAnalytics({ userId, type: 'expense', ...parsed });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

export const getCategoryTrends = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!._id);
    const type = req.query.type === 'income' ? 'income' : 'expense';
    const parsed = parseTrendQuery(req.query);
    const data = await getTrendAnalytics({ userId, type, ...parsed });
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
