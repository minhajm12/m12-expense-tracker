import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { Category, ensureUserCategories, SYSTEM_PROTECTED_CATEGORIES } from '../models/Category';
import { Transaction } from '../models/Transaction';
import { User } from '../models/User';
import { sendSuccess, sendError, AppError } from '../utils/api-response';
import {
  TransactionType,
  TransactionStatus,
  NON_PERSONAL_INCOME_CLASSIFICATIONS,
  fromCents,
  toCents,
  safeSubtract,
  getStartOfDay,
  getEndOfDay,
  getLocalDateParts,
  CategoryMonthlyComparison,
} from '@finora/shared';

/**
 * Safely parse a month query parameter (e.g. '2026-11' or undefined/'all')
 * into start/end of day timestamps in Asia/Kolkata timezone.
 */
function parseMonthQuery(monthParam: any): {
  startDate?: Date;
  endDate?: Date;
  monthKey?: string;
  monthLabel?: string;
} {
  if (typeof monthParam !== 'string' || !/^\d{4}-\d{2}$/.test(monthParam)) {
    return {};
  }
  const [yStr, mStr] = monthParam.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    return {};
  }

  const firstDay = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
  const lastDay = new Date(Date.UTC(year, month, 0, 12, 0, 0));
  const startDate = getStartOfDay(firstDay, 'Asia/Kolkata');
  const endDate = getEndOfDay(lastDay, 'Asia/Kolkata');
  const monthLabel = firstDay.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  return { startDate, endDate, monthKey: monthParam, monthLabel };
}

/**
 * GET /api/v1/categories
 * List categories for the authenticated user with optional type and enabledOnly filters.
 */
export const listCategories = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { type, enabledOnly } = req.query;

  // Guarantee user-isolated categories exist
  await ensureUserCategories(userId);

  const filter: Record<string, unknown> = { userId };

  if (type === 'income' || type === 'expense' || type === 'investment') {
    filter.type = type;
  }

  if (enabledOnly === 'true') {
    filter.isEnabled = { $ne: false };
  }

  const categories = await Category.find(filter).sort({ isProtected: -1, isCustom: 1, name: 1 });
  sendSuccess(res, categories.map((c) => c.toJSON()));
};

/**
 * POST /api/v1/categories
 * Create a new custom category for the user.
 */
export const createCategory = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { name, type, icon, color, subcategories, isEnabled } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    sendError(res, 'Category name is required', 400, 'INVALID_NAME');
    return;
  }

  const trimmedName = name.trim();
  if (trimmedName.toLowerCase() === 'uncategorized') {
    sendError(res, 'Cannot create a category named "Uncategorized"', 400, 'RESERVED_NAME');
    return;
  }

  if (!type || !['income', 'expense', 'investment'].includes(type)) {
    sendError(res, 'Valid type (income, expense, or investment) is required', 400, 'INVALID_TYPE');
    return;
  }

  // Ensure default categories exist first
  await ensureUserCategories(userId);

  // Check for duplicate category name within this user and category type (case-insensitive)
  const existing = await Category.findOne({
    userId,
    type,
    name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
  });

  if (existing) {
    sendError(res, `A ${type} category named "${trimmedName}" already exists`, 409, 'CATEGORY_EXISTS');
    return;
  }

  const category = await Category.create({
    userId,
    name: trimmedName,
    type,
    icon: icon || (type === 'income' ? 'TrendingUp' : 'ShoppingBag'),
    color: color || (type === 'income' ? '#10b981' : '#f97316'),
    subcategories: Array.isArray(subcategories) ? subcategories : [],
    isCustom: true,
    isEnabled: isEnabled !== false,
    isProtected: false,
  });

  sendSuccess(res, category.toJSON(), 'Category created successfully', 201);
};

/**
 * PATCH /api/v1/categories/:id
 * Update category details, toggle enabled/disabled status.
 */
export const updateCategory = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { id } = req.params;
  const { name, icon, color, subcategories, isEnabled } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    sendError(res, 'Invalid category ID', 400, 'INVALID_ID');
    return;
  }

  const category = await Category.findOne({ _id: id, userId });
  if (!category) {
    sendError(res, 'Category not found', 404, 'CATEGORY_NOT_FOUND');
    return;
  }

  // Check if trying to disable a protected category
  if (isEnabled === false) {
    if (category.name.trim().toLowerCase() === 'refunds received') {
      sendError(res, 'The "Refunds received" category is required for refund tracking and cannot be disabled', 400, 'CANNOT_DISABLE_REFUNDS');
      return;
    }
  }

  if (isEnabled !== undefined) {
    category.isEnabled = Boolean(isEnabled);
  }

  if (name && typeof name === 'string' && name.trim()) {
    const trimmedName = name.trim();
    if (trimmedName.toLowerCase() === 'uncategorized') {
      sendError(res, 'Cannot rename a category to "Uncategorized"', 400, 'RESERVED_NAME');
      return;
    }

    if (trimmedName.toLowerCase() !== category.name.toLowerCase()) {
      const duplicate = await Category.findOne({
        userId,
        type: category.type,
        _id: { $ne: category._id },
        name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      });
      if (duplicate) {
        sendError(res, `Another ${category.type} category with this name already exists`, 409, 'CATEGORY_EXISTS');
        return;
      }

      // Rename category and update historical transaction references to maintain consistency
      const oldName = category.name;
      category.name = trimmedName;

      await Transaction.updateMany(
        { userId, $or: [{ categoryId: category._id }, { category: oldName }] },
        { $set: { category: trimmedName } }
      );
    }
  }

  if (icon && typeof icon === 'string') category.icon = icon;
  if (color && typeof color === 'string') category.color = color;
  if (Array.isArray(subcategories)) category.subcategories = subcategories;

  await category.save();
  sendSuccess(res, category.toJSON(), 'Category updated successfully');
};

/**
 * DELETE /api/v1/categories/:id
 * Permanently delete a category. Transitions linked transactions to Uncategorized.
 */
export const deleteCategory = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    sendError(res, 'Invalid category ID', 400, 'INVALID_ID');
    return;
  }

  const category = await Category.findOne({ _id: id, userId });
  if (!category) {
    sendError(res, 'Category not found', 404, 'CATEGORY_NOT_FOUND');
    return;
  }

  // Prevent deleting protected system categories
  const normalizedName = category.name.trim().toLowerCase();
  if (category.isProtected || SYSTEM_PROTECTED_CATEGORIES.has(normalizedName)) {
    sendError(res, `Protected system category "${category.name}" cannot be deleted`, 400, 'PROTECTED_CATEGORY');
    return;
  }

  // Check if user has active income categories configured with this category
  const user = await User.findById(userId);
  if (user?.preferences?.incomeCategories?.includes(category.name)) {
    user.preferences.incomeCategories = user.preferences.incomeCategories.filter((c) => c !== category.name);
    await user.save();
  }

  // 1. Transition all historical transactions referencing this category to "Uncategorized"
  const updateRes = await Transaction.updateMany(
    {
      userId,
      $or: [
        { categoryId: category._id },
        { category: category.name },
      ],
    },
    {
      $set: {
        category: 'Uncategorized',
        categoryId: null,
      },
    }
  );

  // 2. Permanently delete the category document
  await Category.deleteOne({ _id: category._id });

  sendSuccess(
    res,
    {
      id: category._id.toString(),
      name: category.name,
      affectedTransactionsCount: updateRes.modifiedCount,
    },
    `Category "${category.name}" permanently deleted. ${updateRes.modifiedCount} transaction(s) transitioned to Uncategorized.`
  );
};

/**
 * GET /api/v1/categories/analytics
 * Returns category-wise totals, transaction counts, and percentages.
 * Supports optional `month=YYYY-MM` filtering (defaults to all-time if omitted or invalid).
 */
export const getCategoryWiseAnalytics = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const typeParam = typeof req.query.type === 'string' ? req.query.type.toLowerCase() : 'expense';
  const type = typeParam === 'income' ? 'income' : 'expense';
  const { startDate, endDate, monthKey, monthLabel } = parseMonthQuery(req.query.month);
  const dateFilter = startDate && endDate ? { date: { $gte: startDate, $lte: endDate } } : {};

  // Ensure user categories exist
  await ensureUserCategories(userId);

  // Fetch all user categories for this type (lean)
  const userCategories = await Category.find({ userId, type }).lean();
  const categoryMap = new Map<string, {
    categoryDoc: typeof userCategories[0];
    count: number;
    grossCents: number;
    refundCents: number;
    netCents: number;
  }>();

  for (const cat of userCategories) {
    categoryMap.set(cat._id.toString(), {
      categoryDoc: cat,
      count: 0,
      grossCents: 0,
      refundCents: 0,
      netCents: 0,
    });
  }

  // Fallback map by normalized name
  const nameToIdMap = new Map<string, string>();
  for (const cat of userCategories) {
    nameToIdMap.set(cat.name.trim().toLowerCase(), cat._id.toString());
  }

  let uncategorizedCount = 0;
  let uncategorizedGrossCents = 0;
  let uncategorizedRefundCents = 0;

  if (type === 'expense') {
    // 1. Find completed expense transactions for this user (with optional month range)
    const expenseTxs = await Transaction.find({
      userId,
      type: TransactionType.EXPENSE,
      status: TransactionStatus.COMPLETED,
      ...dateFilter,
    })
      .select('_id amount category categoryId')
      .lean();

    // 2. Find all eligible linked offsets (refunds, purchase cashback, GPay Split Close) for these expenses
    const expenseIds = expenseTxs.map((t) => t._id);
    const linkedRefunds = expenseIds.length > 0
      ? await Transaction.find({
          userId,
          originalExpenseId: { $in: expenseIds },
          status: { $ne: TransactionStatus.CANCELLED },
        }).select('amount originalExpenseId').lean()
      : [];

    const refundByExpenseId = new Map<string, number>();
    for (const r of linkedRefunds) {
      if (r.originalExpenseId) {
        const key = r.originalExpenseId.toString();
        refundByExpenseId.set(key, (refundByExpenseId.get(key) || 0) + toCents(r.amount));
      }
    }

    // 3. Aggregate each expense transaction into its category
    for (const tx of expenseTxs) {
      const amountCents = toCents(tx.amount);
      const refCents = refundByExpenseId.get(tx._id.toString()) || 0;
      const netCents = Math.max(0, amountCents - refCents);

      // Determine matching category ID
      let catId = tx.categoryId ? tx.categoryId.toString() : undefined;
      if (!catId && tx.category) {
        catId = nameToIdMap.get(tx.category.trim().toLowerCase());
      }

      if (catId && categoryMap.has(catId)) {
        const entry = categoryMap.get(catId)!;
        entry.count += 1;
        entry.grossCents += amountCents;
        entry.refundCents += refCents;
        entry.netCents += netCents;
      } else {
        // Uncategorized
        uncategorizedCount += 1;
        uncategorizedGrossCents += amountCents;
        uncategorizedRefundCents += refCents;
      }
    }

    // Calculate total net expense across all categories
    let grandTotalNetCents = 0;
    let grandTotalGrossCents = 0;
    let grandTotalRefundCents = 0;
    let grandTotalCount = 0;

    const cards: any[] = [];
    for (const entry of categoryMap.values()) {
      if (entry.count > 0) {
        grandTotalNetCents += entry.netCents;
        grandTotalGrossCents += entry.grossCents;
        grandTotalRefundCents += entry.refundCents;
        grandTotalCount += entry.count;
      }
    }

    const uncategorizedNetCents = Math.max(0, uncategorizedGrossCents - uncategorizedRefundCents);
    grandTotalNetCents += uncategorizedNetCents;
    grandTotalGrossCents += uncategorizedGrossCents;
    grandTotalRefundCents += uncategorizedRefundCents;
    grandTotalCount += uncategorizedCount;

    // Build category items with percentages
    for (const entry of categoryMap.values()) {
      if (entry.count > 0) {
        const netAmount = fromCents(entry.netCents);
        const grossAmount = fromCents(entry.grossCents);
        const refundAmount = fromCents(entry.refundCents);
        const percentage =
          grandTotalNetCents > 0
            ? Math.round((entry.netCents / grandTotalNetCents) * 1000) / 10
            : 0;

        cards.push({
          id: entry.categoryDoc._id.toString(),
          name: entry.categoryDoc.name,
          icon: entry.categoryDoc.icon,
          color: entry.categoryDoc.color,
          type: 'expense',
          isEnabled: entry.categoryDoc.isEnabled !== false,
          isProtected: Boolean(entry.categoryDoc.isProtected),
          totalAmount: netAmount,
          grossAmount,
          refundAmount,
          transactionCount: entry.count,
          percentage,
        });
      }
    }

    // Default sorting: highest net spending first, then alphabetical
    cards.sort((a, b) => b.totalAmount - a.totalAmount || a.name.localeCompare(b.name));

    let uncategorizedData = null;
    if (uncategorizedCount > 0) {
      const netAmount = fromCents(uncategorizedNetCents);
      const grossAmount = fromCents(uncategorizedGrossCents);
      const refundAmount = fromCents(uncategorizedRefundCents);
      const percentage =
        grandTotalNetCents > 0
          ? Math.round((uncategorizedNetCents / grandTotalNetCents) * 1000) / 10
          : 0;

      uncategorizedData = {
        id: 'uncategorized',
        name: 'Uncategorized',
        icon: 'HelpCircle',
        color: '#64748b',
        type: 'expense',
        totalAmount: netAmount,
        grossAmount,
        refundAmount,
        transactionCount: uncategorizedCount,
        percentage,
      };
    }

    sendSuccess(res, {
      type: 'expense',
      month: monthKey || 'all',
      monthLabel: monthLabel || 'All Time',
      categories: cards,
      uncategorized: uncategorizedData,
      totalAmount: fromCents(grandTotalNetCents),
      totalGrossAmount: fromCents(grandTotalGrossCents),
      totalRefundAmount: fromCents(grandTotalRefundCents),
      totalTransactions: grandTotalCount,
    });
  } else {
    // Income type
    // 1. Find completed income transactions (strictly exclude refunds & GPay Split Close recoveries)
    const incomeTxs = await Transaction.find({
      userId,
      type: TransactionType.INCOME,
      category: { $nin: [/^refunds received$/i, /^gpay split close$/i] },
      refundClassification: { $nin: [...NON_PERSONAL_INCOME_CLASSIFICATIONS] },
      status: TransactionStatus.COMPLETED,
      ...dateFilter,
    }).lean();

    for (const tx of incomeTxs) {
      const amountCents = toCents(tx.amount);

      let catId = tx.categoryId ? tx.categoryId.toString() : undefined;
      if (!catId && tx.category) {
        catId = nameToIdMap.get(tx.category.trim().toLowerCase());
      }

      if (catId && categoryMap.has(catId)) {
        const entry = categoryMap.get(catId)!;
        entry.count += 1;
        entry.netCents += amountCents;
      } else {
        uncategorizedCount += 1;
        uncategorizedGrossCents += amountCents;
      }
    }

    let grandTotalCents = 0;
    let grandTotalCount = 0;

    const cards: any[] = [];
    for (const entry of categoryMap.values()) {
      if (entry.count > 0) {
        grandTotalCents += entry.netCents;
        grandTotalCount += entry.count;
      }
    }
    grandTotalCents += uncategorizedGrossCents;
    grandTotalCount += uncategorizedCount;

    for (const entry of categoryMap.values()) {
      if (entry.count > 0) {
        const totalAmount = fromCents(entry.netCents);
        const percentage =
          grandTotalCents > 0
            ? Math.round((entry.netCents / grandTotalCents) * 1000) / 10
            : 0;

        cards.push({
          id: entry.categoryDoc._id.toString(),
          name: entry.categoryDoc.name,
          icon: entry.categoryDoc.icon,
          color: entry.categoryDoc.color,
          type: 'income',
          isEnabled: entry.categoryDoc.isEnabled !== false,
          isProtected: Boolean(entry.categoryDoc.isProtected),
          totalAmount,
          transactionCount: entry.count,
          percentage,
        });
      }
    }

    // Default sort: highest received amount first, then alphabetical
    cards.sort((a, b) => b.totalAmount - a.totalAmount || a.name.localeCompare(b.name));

    let uncategorizedData = null;
    if (uncategorizedCount > 0) {
      const totalAmount = fromCents(uncategorizedGrossCents);
      const percentage =
        grandTotalCents > 0
          ? Math.round((uncategorizedGrossCents / grandTotalCents) * 1000) / 10
          : 0;

      uncategorizedData = {
        id: 'uncategorized',
        name: 'Uncategorized',
        icon: 'HelpCircle',
        color: '#64748b',
        type: 'income',
        totalAmount,
        transactionCount: uncategorizedCount,
        percentage,
      };
    }

    sendSuccess(res, {
      type: 'income',
      month: monthKey || 'all',
      monthLabel: monthLabel || 'All Time',
      categories: cards,
      uncategorized: uncategorizedData,
      totalAmount: fromCents(grandTotalCents),
      totalTransactions: grandTotalCount,
    });
  }
};

/**
 * Authoritatively computes previous calendar month vs current calendar month metrics for a category.
 * Always compares previous calendar month vs current calendar month in Asia/Kolkata timezone,
 * completely independent of any user-selected transaction filter period.
 */
async function computeCategoryComparison(
  userId: mongoose.Types.ObjectId,
  categoryId: mongoose.Types.ObjectId | null,
  categoryName: string,
  type: 'expense' | 'income'
): Promise<CategoryMonthlyComparison> {
  const now = new Date();
  const curLocalDate = getLocalDateParts(now, 'Asia/Kolkata');
  const curYear = curLocalDate.year;
  const curMonth = curLocalDate.month;

  const curFirstDay = new Date(Date.UTC(curYear, curMonth - 1, 1, 12, 0, 0));
  const curLastDay = new Date(Date.UTC(curYear, curMonth, 0, 12, 0, 0));
  const curStart = getStartOfDay(curFirstDay, 'Asia/Kolkata');
  const curEnd = getEndOfDay(curLastDay, 'Asia/Kolkata');
  const curMonthKey = `${curYear}-${String(curMonth).padStart(2, '0')}`;
  const curMonthLabel = curFirstDay.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const prevYear = curMonth === 1 ? curYear - 1 : curYear;
  const prevMonth = curMonth === 1 ? 12 : curMonth - 1;
  const prevFirstDay = new Date(Date.UTC(prevYear, prevMonth - 1, 1, 12, 0, 0));
  const prevLastDay = new Date(Date.UTC(prevYear, prevMonth, 0, 12, 0, 0));
  const prevStart = getStartOfDay(prevFirstDay, 'Asia/Kolkata');
  const prevEnd = getEndOfDay(prevLastDay, 'Asia/Kolkata');
  const prevMonthKey = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  const prevMonthLabel = prevFirstDay.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const baseMatcher: any = {
    userId,
    status: TransactionStatus.COMPLETED,
    type: type === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
  };

  if (categoryId) {
    baseMatcher.$or = [{ categoryId }, { category: categoryName }];
  } else {
    baseMatcher.$or = [
      { category: 'Uncategorized' },
      { category: null },
      { category: '' },
      { categoryId: null },
    ];
  }

  if (type === 'income') {
    if (!categoryId) {
      baseMatcher.category = { $in: ['Uncategorized', null, ''] };
    } else {
      baseMatcher.category = { $nin: [/^refunds received$/i, /^gpay split close$/i] };
    }
    baseMatcher.refundClassification = { $nin: [...NON_PERSONAL_INCOME_CLASSIFICATIONS] };
  }

  // Fetch current month and previous month transactions in parallel
  const [curTxs, prevTxs] = await Promise.all([
    Transaction.find({ ...baseMatcher, date: { $gte: curStart, $lte: curEnd } }),
    Transaction.find({ ...baseMatcher, date: { $gte: prevStart, $lte: prevEnd } }),
  ]);

  let curNetCents = 0;
  let prevNetCents = 0;

  if (type === 'expense') {
    const curTxIds = curTxs.map((t) => t._id);
    const prevTxIds = prevTxs.map((t) => t._id);

    const [curRefunds, prevRefunds] = await Promise.all([
      curTxIds.length > 0
        ? Transaction.find({
            userId,
            originalExpenseId: { $in: curTxIds },
            status: { $ne: TransactionStatus.CANCELLED },
          }).select('amount originalExpenseId').lean()
        : Promise.resolve([]),
      prevTxIds.length > 0
        ? Transaction.find({
            userId,
            originalExpenseId: { $in: prevTxIds },
            status: { $ne: TransactionStatus.CANCELLED },
          }).select('amount originalExpenseId').lean()
        : Promise.resolve([]),
    ]);

    const curRefundMap = new Map<string, number>();
    for (const r of curRefunds) {
      if (r.originalExpenseId) {
        const k = r.originalExpenseId.toString();
        curRefundMap.set(k, (curRefundMap.get(k) || 0) + toCents(r.amount));
      }
    }

    const prevRefundMap = new Map<string, number>();
    for (const r of prevRefunds) {
      if (r.originalExpenseId) {
        const k = r.originalExpenseId.toString();
        prevRefundMap.set(k, (prevRefundMap.get(k) || 0) + toCents(r.amount));
      }
    }

    for (const t of curTxs) {
      const amt = toCents(t.amount);
      const ref = curRefundMap.get(t._id.toString()) || 0;
      curNetCents += Math.max(0, amt - ref);
    }

    for (const t of prevTxs) {
      const amt = toCents(t.amount);
      const ref = prevRefundMap.get(t._id.toString()) || 0;
      prevNetCents += Math.max(0, amt - ref);
    }
  } else {
    for (const t of curTxs) curNetCents += toCents(t.amount);
    for (const t of prevTxs) prevNetCents += toCents(t.amount);
  }

  const currentMonthAmount = fromCents(curNetCents);
  const previousMonthAmount = fromCents(prevNetCents);
  const difference = safeSubtract(currentMonthAmount, previousMonthAmount);
  const percentageChange =
    previousMonthAmount > 0
      ? Math.round(((currentMonthAmount - previousMonthAmount) / previousMonthAmount) * 1000) / 10
      : null;
  const isNew = previousMonthAmount === 0 && currentMonthAmount > 0;
  let trend: 'increase' | 'decrease' | 'neutral' | 'new' = 'neutral';
  if (isNew) {
    trend = 'new';
  } else if (currentMonthAmount > previousMonthAmount) {
    trend = 'increase';
  } else if (currentMonthAmount < previousMonthAmount) {
    trend = 'decrease';
  }

  return {
    previousMonthKey: prevMonthKey,
    previousMonthLabel: prevMonthLabel,
    previousMonthAmount,
    currentMonthKey: curMonthKey,
    currentMonthLabel: curMonthLabel,
    currentMonthAmount,
    difference,
    percentageChange,
    isNew,
    trend,
  };
}

/**
 * GET /api/v1/categories/:id/details
 * Retrieve category header statistics and metadata, optionally filtered by month=YYYY-MM.
 */
export const getCategoryDetails = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { id } = req.params;
  const typeParam = typeof req.query.type === 'string' ? req.query.type.toLowerCase() : undefined;
  const { startDate, endDate, monthKey, monthLabel } = parseMonthQuery(req.query.month);
  const dateFilter = startDate && endDate ? { date: { $gte: startDate, $lte: endDate } } : {};

  if (id === 'uncategorized') {
    const type = typeParam === 'income' ? 'income' : 'expense';

    const filter: Record<string, any> = {
      userId,
      type: type === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
      status: TransactionStatus.COMPLETED,
      ...dateFilter,
      $or: [
        { category: 'Uncategorized' },
        { category: null },
        { category: '' },
        { categoryId: null },
      ],
    };

    if (type === 'income') {
      filter.category = { $in: ['Uncategorized', null, ''] };
      filter.refundClassification = { $nin: [...NON_PERSONAL_INCOME_CLASSIFICATIONS] };
    }

    const txs = await Transaction.find(filter).lean();
    let totalCents = 0;
    let grossCents = 0;
    let refundCents = 0;

    if (type === 'expense') {
      const linkedRefunds = txs.length > 0
        ? await Transaction.find({
            userId,
            originalExpenseId: { $in: txs.map((t) => t._id) },
            status: { $ne: TransactionStatus.CANCELLED },
          }).select('amount originalExpenseId').lean()
        : [];

      const refundMap = new Map<string, number>();
      for (const r of linkedRefunds) {
        if (r.originalExpenseId) {
          const k = r.originalExpenseId.toString();
          refundMap.set(k, (refundMap.get(k) || 0) + toCents(r.amount));
        }
      }

      for (const t of txs) {
        const amt = toCents(t.amount);
        const ref = refundMap.get(t._id.toString()) || 0;
        grossCents += amt;
        refundCents += ref;
        totalCents += Math.max(0, amt - ref);
      }
    } else {
      for (const t of txs) {
        totalCents += toCents(t.amount);
      }
    }

    const monthlyComparison = await computeCategoryComparison(
      userId,
      null,
      'Uncategorized',
      type
    );

    sendSuccess(res, {
      category: {
        id: 'uncategorized',
        name: 'Uncategorized',
        type,
        icon: 'HelpCircle',
        color: '#64748b',
        isCustom: false,
        isEnabled: true,
        isProtected: true,
      },
      month: monthKey || 'all',
      monthLabel: monthLabel || 'All Time',
      stats: {
        totalAmount: fromCents(totalCents),
        grossAmount: fromCents(grossCents),
        refundAmount: fromCents(refundCents),
        transactionCount: txs.length,
      },
      monthlyComparison,
    });
    return;
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    sendError(res, 'Invalid category ID', 400, 'INVALID_ID');
    return;
  }

  const category = await Category.findOne({ _id: id, userId });
  if (!category) {
    sendError(res, 'Category not found', 404, 'CATEGORY_NOT_FOUND');
    return;
  }

  const txFilter: Record<string, any> = {
    userId,
    type: category.type === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
    status: TransactionStatus.COMPLETED,
    ...dateFilter,
    $or: [{ categoryId: category._id }, { category: category.name }],
  };

  const txs = await Transaction.find(txFilter);
  let totalCents = 0;
  let grossCents = 0;
  let refundCents = 0;

  if (category.type === 'expense') {
    const linkedRefunds = txs.length > 0
      ? await Transaction.find({
          userId,
          originalExpenseId: { $in: txs.map((t) => t._id) },
          status: { $ne: TransactionStatus.CANCELLED },
        }).select('amount originalExpenseId').lean()
      : [];

    const refundMap = new Map<string, number>();
    for (const r of linkedRefunds) {
      if (r.originalExpenseId) {
        const k = r.originalExpenseId.toString();
        refundMap.set(k, (refundMap.get(k) || 0) + toCents(r.amount));
      }
    }

    for (const t of txs) {
      const amt = toCents(t.amount);
      const ref = refundMap.get(t._id.toString()) || 0;
      grossCents += amt;
      refundCents += ref;
      totalCents += Math.max(0, amt - ref);
    }
  } else {
    for (const t of txs) {
      totalCents += toCents(t.amount);
    }
  }

  const monthlyComparison = await computeCategoryComparison(
    userId,
    category._id,
    category.name,
    category.type as 'expense' | 'income'
  );

  sendSuccess(res, {
    category: category.toJSON(),
    month: monthKey || 'all',
    monthLabel: monthLabel || 'All Time',
    stats: {
      totalAmount: fromCents(totalCents),
      grossAmount: fromCents(grossCents),
      refundAmount: fromCents(refundCents),
      transactionCount: txs.length,
    },
    monthlyComparison,
  });
};

/**
 * GET /api/v1/categories/:id/transactions
 * Retrieve transactions belonging to a category (newest first, paginated).
 * Supports optional `month=YYYY-MM`, `search`, and `sort=asc|desc` query parameters.
 */
export const getCategoryTransactions = async (req: Request, res: Response): Promise<void> => {
  const userId = new mongoose.Types.ObjectId(req.user!._id);
  const { id } = req.params;
  const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
  const skip = (page - 1) * limit;
  const searchQuery = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
  const sortDirection = req.query.sort === 'asc' ? 1 : -1;

  const { startDate, endDate, monthKey, monthLabel } = parseMonthQuery(req.query.month);
  const dateFilter = startDate && endDate ? { date: { $gte: startDate, $lte: endDate } } : {};

  let txFilter: Record<string, any>;
  let categoryType = 'expense';

  if (id === 'uncategorized') {
    const typeParam = typeof req.query.type === 'string' ? req.query.type.toLowerCase() : 'expense';
    categoryType = typeParam === 'income' ? 'income' : 'expense';

    txFilter = {
      userId,
      type: categoryType === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
      status: TransactionStatus.COMPLETED,
      ...dateFilter,
      $or: [
        { category: 'Uncategorized' },
        { category: null },
        { category: '' },
        { categoryId: null },
      ],
    };
  } else {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      sendError(res, 'Invalid category ID', 400, 'INVALID_ID');
      return;
    }

    const category = await Category.findOne({ _id: id, userId });
    if (!category) {
      sendError(res, 'Category not found', 404, 'CATEGORY_NOT_FOUND');
      return;
    }

    categoryType = category.type;
    txFilter = {
      userId,
      type: category.type === 'income' ? TransactionType.INCOME : TransactionType.EXPENSE,
      status: TransactionStatus.COMPLETED,
      ...dateFilter,
      $or: [{ categoryId: category._id }, { category: category.name }],
    };
  }

  if (searchQuery) {
    txFilter.description = { $regex: searchQuery, $options: 'i' };
  }

  const [total, transactions] = await Promise.all([
    Transaction.countDocuments(txFilter),
    Transaction.find(txFilter)
      .populate('accountId', 'accountName bankName')
      .populate('creditCardId', 'cardName bankName last4Digits')
      .sort({ date: sortDirection, createdAt: sortDirection })
      .skip(skip)
      .limit(limit),
  ]);

  // For expense transactions, fetch any linked refunds to calculate net amounts and indicators
  let txList: any[] = transactions.map((t) => t.toJSON());

  if (categoryType === 'expense' && txList.length > 0) {
    const txIds = txList.map((t) => t.id);
    const linkedRefunds = await Transaction.find({
      userId,
      originalExpenseId: { $in: txIds },
      status: { $ne: TransactionStatus.CANCELLED },
    }).select('amount originalExpenseId').lean();

    const refundByExpense = new Map<string, number>();
    for (const r of linkedRefunds) {
      if (r.originalExpenseId) {
        const k = r.originalExpenseId.toString();
        refundByExpense.set(k, (refundByExpense.get(k) || 0) + r.amount);
      }
    }

    txList = txList.map((t) => {
      const refAmt = refundByExpense.get(t.id) || 0;
      return {
        ...t,
        refundAmount: refAmt,
        netExpense: Math.max(0, safeSubtract(t.amount, refAmt)),
        hasLinkedRefund: refAmt > 0,
      };
    });
  }

  sendSuccess(res, {
    transactions: txList,
    month: monthKey || 'all',
    monthLabel: monthLabel || 'All Time',
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    },
  });
};
