import mongoose from 'mongoose';
import { Transaction } from '../models/Transaction';
import { BankAccount } from '../models/BankAccount';
import { CreditCard } from '../models/CreditCard';
import {
  TransactionType,
  TransactionStatus,
  RefundClassification,
  fromCents,
  toCents,
  safeAdd,
  safeSubtract,
  resolveDashboardDateRange,
  getStartOfDay,
  getEndOfDay,
  DashboardDateRange,
} from '@finora/shared';

export type DateRange = DashboardDateRange;

export const resolveDateRange = (
  period: string = 'this-month',
  customStart?: string,
  customEnd?: string
): DateRange => {
  return resolveDashboardDateRange(period, customStart, customEnd);
};

export const getDashboardAnalytics = async (
  userId: string | mongoose.Types.ObjectId,
  period: string = 'this-month',
  customStart?: string,
  customEnd?: string
) => {
  const dateRange = resolveDateRange(period, customStart, customEnd);

  // Calculate 6-month historical boundary
  const currentMonthDate = new Date();
  const sixMonthsAgoDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() - 5, 1);
  const sixMonthsStart = getStartOfDay(new Date(Date.UTC(sixMonthsAgoDate.getFullYear(), sixMonthsAgoDate.getMonth(), 1, 0, 0, 0)));
  const sixMonthsEnd = getEndOfDay(new Date(Date.UTC(currentMonthDate.getFullYear(), currentMonthDate.getMonth() + 1, 0, 23, 59, 59)));

  // 1. Concurrently fetch all independent dashboard datasets using lean queries
  const [
    bankAccounts,
    creditCards,
    periodTransactions,
    sixMonthsTransactions,
    recentTransactions,
  ] = await Promise.all([
    BankAccount.find({ userId, isArchived: false }).lean(),
    CreditCard.find({ userId, isArchived: false }).lean(),
    Transaction.find({
      userId,
      status: TransactionStatus.COMPLETED,
      date: { $gte: dateRange.startDate, $lte: dateRange.endDate },
    })
      .select('_id amount type category paymentMethod paymentChannel refundClassification originalExpenseId date')
      .lean(),
    Transaction.find({
      userId,
      status: TransactionStatus.COMPLETED,
      date: { $gte: sixMonthsStart, $lte: sixMonthsEnd },
    })
      .select('_id amount type category refundClassification originalExpenseId date')
      .lean(),
    Transaction.find({ userId })
      .sort({ date: -1, createdAt: -1 })
      .limit(8)
      .lean(),
  ]);

  const totalBankBalances = bankAccounts.reduce((sum, a: any) => safeAdd(sum, a.currentBalance || 0), 0);
  const totalCreditCardOutstanding = creditCards.reduce((sum, c: any) => safeAdd(sum, c.currentOutstanding || 0), 0);
  const totalAvailableCredit = creditCards.reduce((sum, c: any) => safeAdd(sum, c.availableCredit || 0), 0);

  // 2. Batch-collect linked refunds across both the period and 6-month window in a single query
  const expenseIdsSet = new Set<string>();
  for (const tx of periodTransactions) {
    if (tx.type === TransactionType.EXPENSE) {
      expenseIdsSet.add(tx._id.toString());
    }
  }
  for (const tx of sixMonthsTransactions) {
    if (tx.type === TransactionType.EXPENSE) {
      expenseIdsSet.add(tx._id.toString());
    }
  }

  const allExpenseIds = Array.from(expenseIdsSet).map((id) => new mongoose.Types.ObjectId(id));

  const linkedRefunds =
    allExpenseIds.length > 0
      ? await Transaction.find({
          userId,
          originalExpenseId: { $in: allExpenseIds },
          status: { $ne: TransactionStatus.CANCELLED },
        })
          .select('_id amount originalExpenseId')
          .lean()
      : [];

  const expenseRefundCentsMap = new Map<string, number>();
  for (const r of linkedRefunds) {
    if (r.originalExpenseId) {
      const key = r.originalExpenseId.toString();
      expenseRefundCentsMap.set(key, (expenseRefundCentsMap.get(key) || 0) + toCents(r.amount));
    }
  }

  // 3. Calculate Period Income and Net Expense
  let periodIncomeCents = 0;
  let periodExpenseCents = 0;
  const categoryTotals: Record<string, number> = {};
  const paymentMethodTotals: Record<string, { value: number; count: number }> = {};
  let onlineExpenseCents = 0;
  let offlineExpenseCents = 0;

  for (const tx of periodTransactions) {
    const amountCents = toCents(tx.amount);

    if (tx.type === TransactionType.INCOME) {
      const isRefundTx =
        tx.category === 'Refunds received' ||
        tx.refundClassification === RefundClassification.LINKED_REFUND ||
        tx.refundClassification === RefundClassification.UNLINKED_REFUND ||
        tx.refundClassification === RefundClassification.PURCHASE_CASHBACK;
      if (!isRefundTx) {
        periodIncomeCents += amountCents;
      }
    } else if (tx.type === TransactionType.EXPENSE) {
      const refCents = expenseRefundCentsMap.get(tx._id.toString()) || 0;
      const netCents = Math.max(0, amountCents - refCents);
      const netAmount = fromCents(netCents);

      periodExpenseCents += netCents;

      // Category aggregation (net)
      categoryTotals[tx.category] = safeAdd(categoryTotals[tx.category] || 0, netAmount);

      // Payment method aggregation (net)
      const method = tx.paymentMethod;
      if (!paymentMethodTotals[method]) {
        paymentMethodTotals[method] = { value: 0, count: 0 };
      }
      paymentMethodTotals[method].value = safeAdd(paymentMethodTotals[method].value, netAmount);
      paymentMethodTotals[method].count += 1;

      // Channel breakdown (net)
      if (tx.paymentChannel === 'online') {
        onlineExpenseCents += netCents;
      } else {
        offlineExpenseCents += netCents;
      }
    } else if (tx.type === TransactionType.CREDIT_CARD_REFUND) {
      if (!tx.originalExpenseId) {
        periodExpenseCents = Math.max(0, periodExpenseCents - amountCents);
      }
    }
  }

  const periodIncome = fromCents(periodIncomeCents);
  const periodExpense = fromCents(periodExpenseCents);
  const netCashFlow = safeSubtract(periodIncome, periodExpense);
  const savings = Math.max(0, netCashFlow);
  const savingsRate = periodIncome > 0 ? Math.max(0, Math.round((netCashFlow / periodIncome) * 100)) : 0;

  // 4. Category spending breakdown formatted for Pie / Bar charts
  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([name, value]) => ({
      name,
      value: fromCents(toCents(value)),
    }))
    .sort((a, b) => b.value - a.value);

  // 5. Online vs Offline Channel Breakdown
  const totalChannelExpense = fromCents(onlineExpenseCents + offlineExpenseCents);
  const channelBreakdown = [
    {
      channel: 'Online',
      value: fromCents(onlineExpenseCents),
      percentage: totalChannelExpense > 0 ? Math.round((onlineExpenseCents / (onlineExpenseCents + offlineExpenseCents)) * 100) : 0,
    },
    {
      channel: 'Offline / In-person',
      value: fromCents(offlineExpenseCents),
      percentage: totalChannelExpense > 0 ? Math.round((offlineExpenseCents / (onlineExpenseCents + offlineExpenseCents)) * 100) : 0,
    },
  ];

  // 6. Payment method breakdown
  const paymentMethodBreakdown = Object.entries(paymentMethodTotals).map(([method, data]) => ({
    method,
    name: method.replace('_', ' ').toUpperCase(),
    value: data.value,
    count: data.count,
  }));

  // 7. Monthly Spending & Income Trend computed entirely in-memory from sixMonthsTransactions
  const monthlyTrend: Array<{ month: string; income: number; expense: number; net: number }> = [];

  for (let i = 5; i >= 0; i--) {
    const d = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() - i, 1);
    const monthStart = getStartOfDay(new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1, 12, 0, 0)));
    const monthEnd = getEndOfDay(new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 0, 12, 0, 0)));
    const monthLabel = d.toLocaleString('default', { month: 'short' });

    let mIncomeCents = 0;
    let mExpenseCents = 0;

    for (const t of sixMonthsTransactions) {
      const tDate = new Date(t.date);
      if (tDate < monthStart || tDate > monthEnd) continue;

      const amtCents = toCents(t.amount);
      if (t.type === TransactionType.INCOME) {
        const isRef =
          t.category === 'Refunds received' ||
          t.refundClassification === RefundClassification.LINKED_REFUND ||
          t.refundClassification === RefundClassification.UNLINKED_REFUND ||
          t.refundClassification === RefundClassification.PURCHASE_CASHBACK;
        if (!isRef) mIncomeCents += amtCents;
      } else if (t.type === TransactionType.EXPENSE) {
        const rCents = expenseRefundCentsMap.get(t._id.toString()) || 0;
        mExpenseCents += Math.max(0, amtCents - rCents);
      } else if (t.type === TransactionType.CREDIT_CARD_REFUND && !t.originalExpenseId) {
        mExpenseCents = Math.max(0, mExpenseCents - amtCents);
      }
    }

    const mIncome = fromCents(mIncomeCents);
    const mExpense = fromCents(mExpenseCents);

    monthlyTrend.push({
      month: monthLabel,
      income: mIncome,
      expense: mExpense,
      net: safeSubtract(mIncome, mExpense),
    });
  }

  // 8. Upcoming Credit Card Due Dates
  const upcomingPayments = creditCards
    .filter((c: any) => c.currentOutstanding > 0)
    .map((c: any) => ({
      cardId: c._id.toString(),
      cardNickname: c.cardNickname,
      issuingBank: c.issuingBank,
      outstanding: c.currentOutstanding,
      dueDay: c.paymentDueDay,
    }));

  const formatDoc = (doc: any) => ({
    ...doc,
    id: doc._id.toString(),
    _id: doc._id.toString(),
  });

  return {
    kpis: {
      periodIncome,
      periodExpense,
      netCashFlow,
      totalBankBalances,
      totalCreditCardOutstanding,
      totalAvailableCredit,
      savings,
      savingsRate,
      upcomingDueDatesCount: upcomingPayments.length,
      period: dateRange.label,
    },
    charts: {
      monthlyTrend,
      categoryBreakdown,
      channelBreakdown,
      paymentMethodBreakdown,
    },
    recentTransactions: recentTransactions.map(formatDoc),
    upcomingPayments,
    bankAccounts: bankAccounts.map(formatDoc),
    creditCards: creditCards.map(formatDoc),
  };
};
