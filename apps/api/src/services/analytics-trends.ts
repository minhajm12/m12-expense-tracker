import mongoose from 'mongoose';
import { Transaction } from '../models/Transaction';
import { Category, ensureUserCategories } from '../models/Category';
import { User } from '../models/User';
import { AppError } from '../utils/api-response';
import {
  AnalyticsGranularity,
  AnalyticsSeriesPoint,
  AnalyticsTimeMode,
  AnalyticsCategoryMeta,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  RefundClassification,
  TransactionStatus,
  TransactionType,
  TrendAnalyticsResponse,
  formatDateToInput,
  fromCents,
  getEndOfDay,
  getLocalDateParts,
  getStartOfDay,
  parseDateInput,
  toCents,
} from '@finora/shared';

const TZ = 'Asia/Kolkata';
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FALLBACK_COLORS = [
  '#8B5CF6',
  '#10B981',
  '#F59E0B',
  '#3B82F6',
  '#EC4899',
  '#06B6D4',
  '#A78BFA',
  '#EF4444',
  '#14B8A6',
  '#84CC16',
];

export interface TrendAnalyticsParams {
  userId: mongoose.Types.ObjectId;
  type: 'income' | 'expense';
  mode?: AnalyticsTimeMode;
  year?: number;
  month?: string; // YYYY-MM
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  category?: string; // 'all' | categoryId | 'uncategorized' | categoryName (legacy single or comma-separated)
  categories?: string[]; // [] = All Categories; non-empty = filter strictly to these category IDs/names
  compareYear?: number;
  topLimit?: number;
}

interface BucketDef {
  key: string;
  label: string;
}

function getDaysBetweenInclusive(startStr: string, endStr: string): number {
  const s = new Date(`${startStr}T12:00:00Z`).getTime();
  const e = new Date(`${endStr}T12:00:00Z`).getTime();
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function getMonthsBetweenInclusive(startStr: string, endStr: string): number {
  const [sy, sm] = startStr.split('-').map(Number);
  const [ey, em] = endStr.split('-').map(Number);
  return Math.max(1, (ey - sy) * 12 + (em - sm) + 1);
}

function addDaysUtc(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function getWeekStartDateStr(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow; // Monday start
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

function formatShortDay(dateStr: string, includeYear: boolean): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return includeYear ? `${d} ${MONTH_SHORT[m - 1]} ${String(y).slice(2)}` : `${d} ${MONTH_SHORT[m - 1]}`;
}

function buildBuckets(
  granularity: AnalyticsGranularity,
  startStr: string,
  endStr: string,
  mode: AnalyticsTimeMode
): BucketDef[] {
  const buckets: BucketDef[] = [];
  const [sy, sm] = startStr.split('-').map(Number);
  const [ey, em] = endStr.split('-').map(Number);
  const multiYear = sy !== ey;

  if (granularity === 'day') {
    let cur = startStr;
    while (cur <= endStr) {
      const dayNum = parseInt(cur.slice(8, 10), 10);
      buckets.push({
        key: cur,
        label: mode === 'month' ? String(dayNum) : formatShortDay(cur, multiYear),
      });
      cur = addDaysUtc(cur, 1);
    }
    return buckets;
  }

  if (granularity === 'week') {
    let cur = getWeekStartDateStr(startStr);
    const lastWeek = getWeekStartDateStr(endStr);
    while (cur <= lastWeek) {
      buckets.push({
        key: cur,
        label: formatShortDay(cur, multiYear),
      });
      cur = addDaysUtc(cur, 7);
    }
    return buckets;
  }

  if (granularity === 'month') {
    let y = sy;
    let m = sm;
    while (y < ey || (y === ey && m <= em)) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      buckets.push({
        key,
        label: mode === 'year' ? MONTH_SHORT[m - 1] : `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}`,
      });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return buckets;
  }

  // year
  for (let y = sy; y <= ey; y += 1) {
    buckets.push({ key: String(y), label: String(y) });
  }
  return buckets;
}

function getBucketKeyForDateStr(dateStr: string, granularity: AnalyticsGranularity): string {
  if (granularity === 'day') return dateStr;
  if (granularity === 'week') return getWeekStartDateStr(dateStr);
  if (granularity === 'month') return dateStr.slice(0, 7);
  return dateStr.slice(0, 4);
}

function formatMonthLabel(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 1, 12, 0, 0)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: TZ,
  });
}

function isRefundIncomeMatch() {
  return {
    $or: [
      { category: { $regex: /^refunds received$/i } },
      {
        refundClassification: {
          $in: [
            RefundClassification.LINKED_REFUND,
            RefundClassification.UNLINKED_REFUND,
            RefundClassification.PURCHASE_CASHBACK,
          ],
        },
      },
    ],
  };
}

interface AggRow {
  dateStr: string;
  txType: string;
  categoryIdStr: string | null;
  categoryName: string;
  isRefundTx: boolean;
  isUnlinkedCardRefund: boolean;
  grossCents: number;
  refundCents: number;
  netCents: number;
  count: number;
}

async function runFlowAggregation(
  userId: mongoose.Types.ObjectId,
  type: 'income' | 'expense',
  startDate: Date,
  endDate: Date
): Promise<AggRow[]> {
  if (type === 'income') {
    const pipeline: mongoose.PipelineStage[] = [
      {
        $match: {
          userId,
          status: TransactionStatus.COMPLETED,
          type: TransactionType.INCOME,
          date: { $gte: startDate, $lte: endDate },
        },
      },
      {
        $project: {
          amount: 1,
          category: { $ifNull: ['$category', 'Other income'] },
          categoryId: 1,
          refundClassification: 1,
          dateStr: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: TZ } },
        },
      },
      {
        $addFields: {
          isRefundTx: {
            $or: [
              { $eq: [{ $toLower: { $trim: { input: '$category' } } }, 'refunds received'] },
              {
                $in: [
                  '$refundClassification',
                  [
                    RefundClassification.LINKED_REFUND,
                    RefundClassification.UNLINKED_REFUND,
                    RefundClassification.PURCHASE_CASHBACK,
                  ],
                ],
              },
            ],
          },
          amountCents: { $round: [{ $multiply: ['$amount', 100] }, 0] },
        },
      },
      {
        $group: {
          _id: {
            dateStr: '$dateStr',
            categoryId: '$categoryId',
            categoryName: '$category',
            isRefundTx: '$isRefundTx',
          },
          grossCents: { $sum: '$amountCents' },
          count: { $sum: 1 },
        },
      },
    ];

    const docs = await Transaction.aggregate(pipeline);
    return docs.map((d: any) => ({
      dateStr: d._id.dateStr,
      txType: TransactionType.INCOME,
      categoryIdStr: d._id.categoryId ? d._id.categoryId.toString() : null,
      categoryName: d._id.categoryName || 'Other income',
      isRefundTx: Boolean(d._id.isRefundTx),
      isUnlinkedCardRefund: false,
      grossCents: Number(d.grossCents || 0),
      refundCents: 0,
      netCents: Number(d.grossCents || 0),
      count: Number(d.count || 0),
    }));
  }

  // Expense: match completed expenses & credit_card_refunds, attach linked refunds per originalExpenseId
  const pipeline: mongoose.PipelineStage[] = [
    {
      $match: {
        userId,
        status: TransactionStatus.COMPLETED,
        type: { $in: [TransactionType.EXPENSE, TransactionType.CREDIT_CARD_REFUND] },
        date: { $gte: startDate, $lte: endDate },
      },
    },
    {
      $lookup: {
        from: 'transactions',
        let: { expId: '$_id', txType: '$type' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$$txType', TransactionType.EXPENSE] },
                  { $eq: ['$userId', userId] },
                  { $eq: ['$originalExpenseId', '$$expId'] },
                  { $ne: ['$status', TransactionStatus.CANCELLED] },
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              refundCents: { $sum: { $round: [{ $multiply: ['$amount', 100] }, 0] } },
            },
          },
        ],
        as: 'linkedRefundAgg',
      },
    },
    {
      $project: {
        type: 1,
        originalExpenseId: 1,
        category: { $ifNull: ['$category', 'Uncategorized'] },
        categoryId: 1,
        dateStr: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: TZ } },
        grossCents: { $round: [{ $multiply: ['$amount', 100] }, 0] },
        refundCents: {
          $ifNull: [{ $arrayElemAt: ['$linkedRefundAgg.refundCents', 0] }, 0],
        },
      },
    },
    {
      $addFields: {
        isUnlinkedCardRefund: {
          $and: [
            { $eq: ['$type', TransactionType.CREDIT_CARD_REFUND] },
            { $eq: [{ $ifNull: ['$originalExpenseId', null] }, null] },
          ],
        },
        netCents: {
          $cond: [
            { $eq: ['$type', TransactionType.EXPENSE] },
            { $max: [0, { $subtract: ['$grossCents', '$refundCents'] }] },
            0,
          ],
        },
        txCount: {
          $cond: [{ $eq: ['$type', TransactionType.EXPENSE] }, 1, 0],
        },
      },
    },
    {
      $match: {
        $or: [{ type: TransactionType.EXPENSE }, { isUnlinkedCardRefund: true }],
      },
    },
    {
      $group: {
        _id: {
          dateStr: '$dateStr',
          txType: '$type',
          categoryId: '$categoryId',
          categoryName: '$category',
          isUnlinkedCardRefund: '$isUnlinkedCardRefund',
        },
        grossCents: {
          $sum: {
            $cond: [{ $eq: ['$type', TransactionType.EXPENSE] }, '$grossCents', 0],
          },
        },
        refundCents: {
          $sum: {
            $cond: [
              { $eq: ['$type', TransactionType.EXPENSE] },
              '$refundCents',
              '$grossCents',
            ],
          },
        },
        netCents: { $sum: '$netCents' },
        count: { $sum: '$txCount' },
      },
    },
  ];

  const docs = await Transaction.aggregate(pipeline);
  return docs.map((d: any) => ({
    dateStr: d._id.dateStr,
    txType: d._id.txType,
    categoryIdStr: d._id.categoryId ? d._id.categoryId.toString() : null,
    categoryName: d._id.categoryName || 'Uncategorized',
    isRefundTx: false,
    isUnlinkedCardRefund: Boolean(d._id.isUnlinkedCardRefund),
    grossCents: Number(d.grossCents || 0),
    refundCents: Number(d.refundCents || 0),
    netCents: Number(d.netCents || 0),
    count: Number(d.count || 0),
  }));
}

async function getUnlinkedRefundsTotalCents(
  userId: mongoose.Types.ObjectId,
  startDate: Date,
  endDate: Date
): Promise<number> {
  const res = await Transaction.aggregate([
    {
      $match: {
        userId,
        status: TransactionStatus.COMPLETED,
        type: TransactionType.INCOME,
        refundClassification: RefundClassification.UNLINKED_REFUND,
        date: { $gte: startDate, $lte: endDate },
      },
    },
    {
      $group: {
        _id: null,
        totalCents: { $sum: { $round: [{ $multiply: ['$amount', 100] }, 0] } },
      },
    },
  ]);
  return Number(res[0]?.totalCents || 0);
}

async function getAvailableYearsAndBounds(
  userId: mongoose.Types.ObjectId,
  type: 'income' | 'expense'
): Promise<{ availableYears: number[]; minDateStr: string | null; maxDateStr: string | null }> {
  const currentYear = getLocalDateParts(new Date(), TZ).year;
  const typeFilter =
    type === 'income'
      ? { type: TransactionType.INCOME }
      : { type: { $in: [TransactionType.EXPENSE, TransactionType.CREDIT_CARD_REFUND] } };

  const res = await Transaction.aggregate([
    {
      $match: {
        userId,
        status: TransactionStatus.COMPLETED,
        ...typeFilter,
      },
    },
    {
      $group: {
        _id: { $year: { date: '$date', timezone: TZ } },
        minDate: { $min: '$date' },
        maxDate: { $max: '$date' },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const yearSet = new Set<number>([currentYear, currentYear - 1]);
  let minDate: Date | null = null;
  let maxDate: Date | null = null;

  for (const row of res) {
    if (typeof row._id === 'number' && row._id >= 2000 && row._id <= 2100) {
      yearSet.add(row._id);
    }
    if (row.minDate && (!minDate || row.minDate < minDate)) minDate = row.minDate;
    if (row.maxDate && (!maxDate || row.maxDate > maxDate)) maxDate = row.maxDate;
  }

  return {
    availableYears: Array.from(yearSet).sort((a, b) => b - a),
    minDateStr: minDate ? formatDateToInput(minDate, TZ) : null,
    maxDateStr: maxDate ? formatDateToInput(maxDate, TZ) : null,
  };
}

export async function getTrendAnalytics(params: TrendAnalyticsParams): Promise<TrendAnalyticsResponse> {
  const { userId, type } = params;
  const topLimit = Math.max(1, Math.min(20, params.topLimit ?? 6));
  const nowParts = getLocalDateParts(new Date(), TZ);
  const mode: AnalyticsTimeMode = params.mode || 'year';

  // Fetch metadata in parallel
  await ensureUserCategories(userId);
  const [userCategories, userDoc, bounds] = await Promise.all([
    Category.find({ userId, type }).sort({ isEnabled: -1, name: 1 }).lean(),
    User.findById(userId)
      .select(type === 'income' ? 'preferences.incomeCategories' : 'preferences.expenseCategories')
      .lean(),
    getAvailableYearsAndBounds(userId, type),
  ]);

  // Build authoritative category registry (exact match to Category Wise controller rules)
  const defaultPalette = new Map<string, { color: string; icon?: string }>();
  const defaultList = type === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
  for (const def of defaultList) {
    defaultPalette.set(def.name.trim().toLowerCase(), { color: def.color, icon: def.icon });
  }

  const catById = new Map<string, { id: string; name: string; color: string; icon?: string; isEnabled: boolean }>();
  const catIdByLowerName = new Map<string, string>();
  userCategories.forEach((c: any, idx: number) => {
    const id = c._id.toString();
    const def = defaultPalette.get((c.name || '').trim().toLowerCase());
    const meta = {
      id,
      name: c.name,
      color: c.color || def?.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      icon: c.icon || def?.icon,
      isEnabled: c.isEnabled !== false,
    };
    catById.set(id, meta);
    catIdByLowerName.set((c.name || '').trim().toLowerCase(), id);
  });

  const configuredNames =
    type === 'income'
      ? userDoc?.preferences?.incomeCategories && userDoc.preferences.incomeCategories.length > 0
        ? userDoc.preferences.incomeCategories
        : ['Salary', 'Freelance income']
      : userDoc?.preferences?.expenseCategories && Array.isArray(userDoc.preferences.expenseCategories)
      ? userDoc.preferences.expenseCategories
      : [];
  const configuredSet = new Set(configuredNames.map((n: string) => n.trim().toLowerCase()));

  // Resolve selected category filter (supports empty/'all', single category, or multi-category IDs/names)
  const rawCategoryTokens: string[] = [];
  if (Array.isArray(params.categories) && params.categories.length > 0) {
    rawCategoryTokens.push(...params.categories);
  } else if (params.category && params.category.trim()) {
    rawCategoryTokens.push(...params.category.split(','));
  }

  const normalizedTokens = Array.from(
    new Set(
      rawCategoryTokens
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.toLowerCase() !== 'all')
    )
  ).slice(0, 100);

  const resolvedSelectedMap = new Map<string, { id: string; name: string }>();
  const unmatchedObjectIds: mongoose.Types.ObjectId[] = [];

  for (const rawCat of normalizedTokens) {
    if (rawCat.toLowerCase() === 'uncategorized') {
      resolvedSelectedMap.set('uncategorized', { id: 'uncategorized', name: 'Uncategorized' });
    } else if (catById.has(rawCat)) {
      const m = catById.get(rawCat)!;
      resolvedSelectedMap.set(m.id, { id: m.id, name: m.name });
    } else {
      const byNameId = catIdByLowerName.get(rawCat.toLowerCase());
      if (byNameId && catById.has(byNameId)) {
        const m = catById.get(byNameId)!;
        resolvedSelectedMap.set(m.id, { id: m.id, name: m.name });
      } else if (mongoose.Types.ObjectId.isValid(rawCat) && rawCat.length === 24) {
        unmatchedObjectIds.push(new mongoose.Types.ObjectId(rawCat));
        resolvedSelectedMap.set(rawCat, { id: rawCat, name: rawCat });
      } else {
        // Unknown or deleted legacy category name: return clean empty match instead of crashing
        resolvedSelectedMap.set(rawCat, { id: rawCat, name: rawCat });
      }
    }
  }

  // Enforce ownership & transaction-type isolation for any unmatched ObjectIds
  if (unmatchedObjectIds.length > 0) {
    const forbiddenCat = await Category.findOne({
      _id: { $in: unmatchedObjectIds },
      $or: [{ userId: { $ne: userId } }, { type: { $ne: type } }],
    })
      .select('_id')
      .lean();
    if (forbiddenCat) {
      throw new AppError(
        `One or more selected categories do not belong to your account's ${type} categories.`,
        400,
        'INVALID_CATEGORY_FILTER'
      );
    }
  }

  const selectedCategories = Array.from(resolvedSelectedMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const selectedCategoryIdSet =
    selectedCategories.length > 0 ? new Set(selectedCategories.map((c) => c.id)) : null;
  // Backward-compatible single category field (populated only when exactly one category is selected)
  const selectedCategory: { id: string; name: string } | null =
    selectedCategories.length === 1 ? selectedCategories[0] : null;

  // Resolve date range and granularity
  let startStr: string;
  let endStr: string;
  let granularity: AnalyticsGranularity;
  let resolvedYear: number | undefined;
  let resolvedMonth: string | undefined;
  let rangeLabel: string;

  if (mode === 'month') {
    const monthStr =
      params.month && /^\d{4}-\d{2}$/.test(params.month)
        ? params.month
        : `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}`;
    const [y, m] = monthStr.split('-').map(Number);
    if (m < 1 || m > 12) throw new AppError('Invalid month parameter', 400, 'INVALID_MONTH');
    const lastDay = new Date(Date.UTC(y, m, 0, 12, 0, 0)).getUTCDate();
    startStr = `${y}-${String(m).padStart(2, '0')}-01`;
    endStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    granularity = 'day';
    resolvedYear = y;
    resolvedMonth = monthStr;
    rangeLabel = formatMonthLabel(y, m);
  } else if (mode === 'custom') {
    if (!params.startDate || !params.endDate) {
      throw new AppError('Both startDate and endDate are required for custom range', 400, 'MISSING_DATE_RANGE');
    }
    const parsedStart = parseDateInput(params.startDate, TZ);
    const parsedEnd = parseDateInput(params.endDate, TZ);
    if (isNaN(parsedStart.getTime()) || isNaN(parsedEnd.getTime())) {
      throw new AppError('Invalid custom date range', 400, 'INVALID_DATE_RANGE');
    }
    startStr = formatDateToInput(parsedStart, TZ);
    endStr = formatDateToInput(parsedEnd, TZ);
    if (startStr > endStr) {
      throw new AppError('Start date cannot be after end date', 400, 'INVALID_DATE_RANGE');
    }
    const spanDays = getDaysBetweenInclusive(startStr, endStr);
    granularity = spanDays <= 45 ? 'day' : spanDays <= 180 ? 'week' : spanDays <= 1095 ? 'month' : 'year';
    rangeLabel = `${formatShortDay(startStr, true)} – ${formatShortDay(endStr, true)}`;
  } else if (mode === 'all') {
    const todayStr = `${nowParts.year}-${String(nowParts.month).padStart(2, '0')}-${String(nowParts.day).padStart(2, '0')}`;
    if (bounds.minDateStr && bounds.maxDateStr) {
      const [minY, minM] = bounds.minDateStr.split('-').map(Number);
      const [maxY, maxM] = bounds.maxDateStr.split('-').map(Number);
      const lastMaxDay = new Date(Date.UTC(maxY, maxM, 0, 12, 0, 0)).getUTCDate();
      startStr = `${minY}-${String(minM).padStart(2, '0')}-01`;
      endStr = `${maxY}-${String(maxM).padStart(2, '0')}-${String(lastMaxDay).padStart(2, '0')}`;
      const monthsSpan = getMonthsBetweenInclusive(startStr, endStr);
      granularity = monthsSpan <= 36 ? 'month' : 'year';
      rangeLabel = minY === maxY ? `All Time (${minY})` : `All Time (${minY}–${maxY})`;
    } else {
      startStr = `${nowParts.year}-01-01`;
      endStr = `${nowParts.year}-12-31`;
      granularity = 'month';
      rangeLabel = `All Time (${todayStr.slice(0, 4)})`;
    }
  } else {
    // 'year'
    const y = params.year && params.year >= 2000 && params.year <= 2100 ? params.year : nowParts.year;
    resolvedYear = y;
    startStr = `${y}-01-01`;
    endStr = `${y}-12-31`;
    granularity = 'month';
    rangeLabel = `${y}`;
  }

  const startDate = getStartOfDay(startStr, TZ);
  const endDate = getEndOfDay(endStr, TZ);
  const buckets = buildBuckets(granularity, startStr, endStr, mode);

  const compareYear =
    mode === 'year' && params.compareYear && params.compareYear >= 2000 && params.compareYear <= 2100
      ? params.compareYear
      : null;

  const [rows, unlinkedRefundCents, compareRows] = await Promise.all([
    runFlowAggregation(userId, type, startDate, endDate),
    type === 'expense' ? getUnlinkedRefundsTotalCents(userId, startDate, endDate) : Promise.resolve(0),
    compareYear
      ? runFlowAggregation(
          userId,
          type,
          getStartOfDay(`${compareYear}-01-01`, TZ),
          getEndOfDay(`${compareYear}-12-31`, TZ)
        )
      : Promise.resolve([] as AggRow[]),
  ]);

  // Resolve row -> canonical categoryId & metadata
  const resolveCategoryId = (row: AggRow): { id: string; name: string; color: string; icon?: string; isEnabled: boolean } => {
    if (row.categoryIdStr && catById.has(row.categoryIdStr)) {
      return catById.get(row.categoryIdStr)!;
    }
    const lower = (row.categoryName || '').trim().toLowerCase();
    const mappedId = catIdByLowerName.get(lower);
    if (mappedId && catById.has(mappedId)) {
      return catById.get(mappedId)!;
    }
    return {
      id: 'uncategorized',
      name: 'Uncategorized',
      color: '#64748B',
      icon: 'HelpCircle',
      isEnabled: true,
    };
  };

  // Initialize bucket accumulators
  const bucketMap = new Map<
    string,
    {
      grossCents: number;
      refundCents: number;
      unlinkedCardRefundCents: number;
      netCents: number;
      activeCents: number;
      allIncomingCents: number;
      count: number;
      catCents: Map<string, number>;
    }
  >();

  for (const b of buckets) {
    bucketMap.set(b.key, {
      grossCents: 0,
      refundCents: 0,
      unlinkedCardRefundCents: 0,
      netCents: 0,
      activeCents: 0,
      allIncomingCents: 0,
      count: 0,
      catCents: new Map(),
    });
  }

  // Category totals across period (regardless of selectedCategory for dropdown metadata `hasData`)
  const allCatStats = new Map<
    string,
    { id: string; name: string; color: string; icon?: string; isEnabled: boolean; grossCents: number; refundCents: number; netCents: number; count: number }
  >();

  let totalGrossCents = 0;
  let totalLinkedRefundCents = 0;
  let totalUnlinkedCardRefundCents = 0;
  let totalActiveCents = 0;
  let totalAllIncomingCents = 0;
  let totalIncomeRefundsCents = 0;
  let totalTxCount = 0;

  for (const row of rows) {
    if (row.isUnlinkedCardRefund) {
      // Unlinked credit card refund reduces overall expense total, never arbitrarily assigned to a category
      if (!selectedCategoryIdSet) {
        totalUnlinkedCardRefundCents += row.refundCents;
        const bKey = getBucketKeyForDateStr(row.dateStr, granularity);
        const bucket = bucketMap.get(bKey);
        if (bucket) {
          bucket.unlinkedCardRefundCents += row.refundCents;
          bucket.refundCents += row.refundCents;
        }
      }
      continue;
    }

    const catMeta = resolveCategoryId(row);

    // Track all category metadata (for dropdown options)
    if (type === 'income' && row.isRefundTx) {
      if (!selectedCategoryIdSet) {
        totalAllIncomingCents += row.grossCents;
        totalIncomeRefundsCents += row.grossCents;
        const bKey = getBucketKeyForDateStr(row.dateStr, granularity);
        const bucket = bucketMap.get(bKey);
        if (bucket) {
          bucket.allIncomingCents += row.grossCents;
        }
      }
      continue;
    }

    let cStat = allCatStats.get(catMeta.id);
    if (!cStat) {
      cStat = {
        ...catMeta,
        grossCents: 0,
        refundCents: 0,
        netCents: 0,
        count: 0,
      };
      allCatStats.set(catMeta.id, cStat);
    }
    cStat.grossCents += row.grossCents;
    cStat.refundCents += row.refundCents;
    cStat.netCents += row.netCents;
    cStat.count += row.count;

    // Filter series & summary by selectedCategories if specified
    if (selectedCategoryIdSet && !selectedCategoryIdSet.has(catMeta.id)) {
      continue;
    }

    totalGrossCents += row.grossCents;
    totalLinkedRefundCents += row.refundCents;
    totalTxCount += row.count;

    const bKey = getBucketKeyForDateStr(row.dateStr, granularity);
    const bucket = bucketMap.get(bKey);
    if (bucket) {
      bucket.grossCents += row.grossCents;
      bucket.refundCents += row.refundCents;
      bucket.netCents += row.netCents;
      bucket.count += row.count;
      bucket.catCents.set(catMeta.id, (bucket.catCents.get(catMeta.id) || 0) + row.netCents);
    }

    if (type === 'income') {
      totalAllIncomingCents += row.grossCents;
      if (bucket) bucket.allIncomingCents += row.grossCents;
      if (configuredSet.has((row.categoryName || '').trim().toLowerCase())) {
        totalActiveCents += row.grossCents;
        if (bucket) bucket.activeCents += row.grossCents;
      }
    }
  }

  // Process optional comparison year (monthly Jan..Dec matched by month index 01..12)
  const compareMonthCents = new Map<string, number>();
  let compareGrossCents = 0;
  let compareRefundCents = 0;
  let compareUnlinkedCardRefundCents = 0;

  if (compareYear) {
    for (const row of compareRows) {
      if (row.isUnlinkedCardRefund) {
        if (!selectedCategoryIdSet) {
          compareUnlinkedCardRefundCents += row.refundCents;
          const m = row.dateStr.slice(5, 7);
          compareMonthCents.set(m, (compareMonthCents.get(m) || 0) - row.refundCents);
        }
        continue;
      }
      if (type === 'income' && row.isRefundTx) continue;
      const catMeta = resolveCategoryId(row);
      if (selectedCategoryIdSet && !selectedCategoryIdSet.has(catMeta.id)) continue;

      const m = row.dateStr.slice(5, 7);
      compareMonthCents.set(m, (compareMonthCents.get(m) || 0) + row.netCents);
      compareGrossCents += row.grossCents;
      compareRefundCents += row.refundCents;
    }
  }

  // Sort categories by net total descending
  const sortedCats: AnalyticsCategoryMeta[] = Array.from(allCatStats.values())
    .filter((c) => c.count > 0 || c.grossCents > 0)
    .sort((a, b) => b.netCents - a.netCents || a.name.localeCompare(b.name))
    .map((c, idx) => ({
      id: c.id,
      name: c.name,
      color: c.id === 'uncategorized' ? '#64748B' : FALLBACK_COLORS[idx % FALLBACK_COLORS.length],
      icon: c.icon,
      isEnabled: c.isEnabled,
      total: fromCents(c.netCents),
      gross: fromCents(c.grossCents),
      refunds: fromCents(c.refundCents),
      transactionCount: c.count,
      percentage: 0,
    }));

  const categoriesTotalNetCents = Array.from(allCatStats.values()).reduce((s, c) => s + c.netCents, 0);
  for (const c of sortedCats) {
    c.percentage =
      categoriesTotalNetCents > 0
        ? Math.round((toCents(c.total) / categoriesTotalNetCents) * 1000) / 10
        : 0;
  }

  // Determine which categories appear as multi-line series
  const displayedCats = selectedCategoryIdSet
    ? sortedCats.filter((c) => selectedCategoryIdSet.has(c.id))
    : sortedCats.slice(0, topLimit);

  const topCategoryIds = displayedCats.map((c) => c.id);

  // Build final series array
  let highestBucket: { key: string; label: string; amount: number } | null = null;
  const series: AnalyticsSeriesPoint[] = buckets.map((b) => {
    const acc = bucketMap.get(b.key)!;
    const netCents =
      type === 'expense'
        ? Math.max(0, acc.netCents - acc.unlinkedCardRefundCents)
        : acc.netCents;
    const total = fromCents(netCents);
    const categoriesObj: Record<string, number> = {};
    for (const cId of topCategoryIds) {
      categoriesObj[cId] = fromCents(acc.catCents.get(cId) || 0);
    }

    if (total > 0 && (!highestBucket || total > highestBucket.amount)) {
      highestBucket = { key: b.key, label: b.label, amount: total };
    }

    const pt: AnalyticsSeriesPoint = {
      key: b.key,
      label: b.label,
      total,
      gross: fromCents(acc.grossCents),
      refunds: fromCents(acc.refundCents),
      transactionCount: acc.count,
      categories: categoriesObj,
    };
    if (type === 'income') {
      pt.activeTotal = fromCents(acc.activeCents);
      pt.allIncoming = fromCents(acc.allIncomingCents);
    }
    if (compareYear && granularity === 'month') {
      const m = b.key.slice(5, 7);
      pt.comparisonTotal = fromCents(Math.max(0, compareMonthCents.get(m) || 0));
    }
    return pt;
  });

  const totalRefundCents =
    type === 'expense'
      ? totalLinkedRefundCents + totalUnlinkedCardRefundCents
      : totalIncomeRefundsCents;
  const grandTotalCents =
    type === 'expense'
      ? Math.max(0, totalGrossCents - totalRefundCents)
      : totalGrossCents;
  const grandTotal = fromCents(grandTotalCents);

  const monthCount = getMonthsBetweenInclusive(startStr, endStr);
  const averagePerMonth =
    mode === 'month' ? null : Math.round((grandTotal / monthCount) * 100) / 100;
  const averagePerBucket =
    series.length > 0 ? Math.round((grandTotal / series.length) * 100) / 100 : 0;

  const activeCategoryMeta = displayedCats[0] || null;

  const comparisonGrandTotalCents = compareYear
    ? type === 'expense'
      ? Math.max(0, compareGrossCents - compareRefundCents - compareUnlinkedCardRefundCents)
      : compareGrossCents
    : undefined;
  const comparisonTotal =
    comparisonGrandTotalCents !== undefined ? fromCents(comparisonGrandTotalCents) : undefined;
  const comparisonDifference =
    comparisonTotal !== undefined ? fromCents(grandTotalCents - comparisonGrandTotalCents!) : undefined;
  const comparisonPercentage =
    comparisonTotal !== undefined && comparisonTotal > 0
      ? Math.round(((grandTotal - comparisonTotal) / comparisonTotal) * 1000) / 10
      : null;

  // Build dropdown options (all categories with data + enabled categories for visibility)
  const hasDataMap = new Map(sortedCats.map((c) => [c.id, true]));
  const allCategoryOptions: TrendAnalyticsResponse['allCategoryOptions'] = sortedCats.map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    icon: c.icon,
    isEnabled: c.isEnabled,
    hasData: true,
  }));

  for (const c of userCategories as any[]) {
    const id = c._id.toString();
    if (!hasDataMap.has(id) && c.isEnabled !== false && c.name.trim().toLowerCase() !== 'refunds received') {
      allCategoryOptions.push({
        id,
        name: c.name,
        color: c.color || '#71717A',
        icon: c.icon,
        isEnabled: true,
        hasData: false,
      });
    }
  }

  return {
    type,
    mode,
    granularity,
    year: resolvedYear,
    month: resolvedMonth,
    compareYear,
    startDate: startStr,
    endDate: endStr,
    rangeLabel,
    selectedCategory,
    selectedCategories,
    availableYears: bounds.availableYears,
    categories: displayedCats,
    allCategoryOptions,
    topCategoryIds,
    totalCategoriesWithData: sortedCats.length,
    shownCategoriesCount: displayedCats.length,
    series,
    summary: {
      total: grandTotal,
      gross: fromCents(totalGrossCents),
      refunds: fromCents(totalRefundCents),
      unlinkedRefunds: selectedCategoryIdSet ? 0 : fromCents(unlinkedRefundCents),
      activeTotal: type === 'income' ? fromCents(totalActiveCents) : undefined,
      allIncoming: type === 'income' ? fromCents(totalAllIncomingCents) : undefined,
      averagePerMonth,
      averagePerBucket,
      highestBucket,
      highestCategory: activeCategoryMeta
        ? { id: activeCategoryMeta.id, name: activeCategoryMeta.name, amount: activeCategoryMeta.total }
        : null,
      transactionCount: totalTxCount,
      monthCount,
      comparisonTotal,
      comparisonDifference,
      comparisonPercentage,
    },
  };
}
