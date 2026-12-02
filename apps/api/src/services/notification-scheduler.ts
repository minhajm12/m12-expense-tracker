import mongoose from 'mongoose';
import {
  APP_TIMEZONE,
  getLocalDateParts,
  StatementStatus,
  EmiStatus,
  EmiOccurrenceStatus,
  InvestmentStatus,
  InvestmentContributionStatus,
  LendingBorrowingStatus,
  LendingBorrowingType,
  formatCurrency,
} from '@finora/shared';
import { User, IUser } from '../models/User';
import { CreditCard } from '../models/CreditCard';
import { CreditCardStatement } from '../models/CreditCardStatement';
import { EmiRule } from '../models/EmiRule';
import { EmiOccurrence } from '../models/EmiOccurrence';
import { Investment } from '../models/Investment';
import { InvestmentContribution } from '../models/InvestmentContribution';
import { ChitFund } from '../models/ChitFund';
import { ChitFundCycle } from '../models/ChitFundCycle';
import { LendingBorrowing } from '../models/LendingBorrowing';
import { RecurringTransaction } from '../models/RecurringTransaction';
import { getUserBudgetsWithProgress } from './budget';
import {
  createOrUpdateNotification,
  resolveNotificationsBySource,
  resolveNotificationsByDeduplicationKeys,
  resolveNotificationPreferences,
} from './notification';

/**
 * Converts a Date into an integer calendar day index in Asia/Kolkata (IST)
 * so midnight boundaries never drift between UTC and local Indian calendar days.
 */
export function getIstDayIndex(date: Date): number {
  const { year, month, day } = getLocalDateParts(date, APP_TIMEZONE);
  return Math.floor(Date.UTC(year, month - 1, day) / (1000 * 60 * 60 * 24));
}

export function getCalendarDaysUntilIst(targetDate: Date, referenceDate: Date = new Date()): number {
  return getIstDayIndex(targetDate) - getIstDayIndex(referenceDate);
}

function formatDueText(daysUntil: number): string {
  if (daysUntil === 0) return 'today';
  if (daysUntil === 1) return 'tomorrow';
  if (daysUntil > 1) return `in ${daysUntil} days`;
  const overdueDays = Math.abs(daysUntil);
  return overdueDays === 1 ? '1 day ago' : `${overdueDays} days ago`;
}

/**
 * Evaluates all genuinely meaningful upcoming, overdue, and auto-resolvable
 * notifications for a single authenticated user, respecting module toggles & user preferences.
 */
export async function syncScheduledNotificationsForUser(
  userInput: IUser | string | mongoose.Types.ObjectId,
  referenceDate: Date = new Date()
): Promise<{ created: number; resolved: number }> {
  const user =
    typeof userInput === 'string' || userInput instanceof mongoose.Types.ObjectId
      ? await User.findById(userInput)
      : userInput;

  if (!user || !user.isActive) {
    return { created: 0, resolved: 0 };
  }

  const userId = user._id;
  const currency = user.currency || 'INR';
  const prefs = resolveNotificationPreferences(user);
  const mp = user.modulePreferences || ({} as any);

  let created = 0;
  let resolved = 0;

  // ---------------------------------------------------
  // 1. CREDIT CARDS (Upcoming & Overdue Unpaid Statements)
  // ---------------------------------------------------
  if (mp.creditCards !== false) {
    const [cards, statements] = await Promise.all([
      CreditCard.find({ userId, isArchived: false }),
      CreditCardStatement.find({
        userId,
        status: { $in: [StatementStatus.DUE, StatementStatus.GENERATED, StatementStatus.PARTIALLY_PAID, StatementStatus.OVERDUE] },
      }),
    ]);

    const cardMap = new Map(cards.map((c) => [c._id.toString(), c]));
    const activeCardIds = new Set(cards.map((c) => c._id.toString()));

    for (const stmt of statements) {
      const cardIdStr = stmt.creditCardId.toString();
      const card = cardMap.get(cardIdStr);
      const stmtIdStr = stmt._id.toString();

      // If card is archived or statement has 0 remaining due, auto-resolve
      if (!activeCardIds.has(cardIdStr) || (stmt.remainingBalance ?? 0) <= 0) {
        resolved += await resolveNotificationsBySource(userId, 'credit_cards', stmtIdStr);
        continue;
      }

      const remaining = stmt.remainingBalance ?? stmt.statementBalance;
      const daysUntil = getCalendarDaysUntilIst(stmt.dueDate, referenceDate);
      const closingTag = stmt.closingDate.toISOString().slice(0, 10);
      const dueKey = `cc:${stmtIdStr}:due:${closingTag}`;
      const overdueKey = `cc:${stmtIdStr}:overdue:${closingTag}`;

      if (daysUntil < 0) {
        resolved += await resolveNotificationsByDeduplicationKeys(userId, [dueKey]);
        if (prefs.overdueAlerts) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'overdue',
            category: 'credit_card_overdue',
            title: `Overdue Credit Card Bill: ${card?.cardNickname || 'Credit Card'}`,
            message: `${formatCurrency(remaining, currency)} statement balance was due ${formatDueText(daysUntil)}. Please pay promptly to avoid late fees.`,
            priority: 'critical',
            sourceModule: 'credit_cards',
            sourceRecordId: stmtIdStr,
            actionUrl: `/credit-cards/${cardIdStr}`,
            scheduledFor: stmt.dueDate,
            deduplicationKey: overdueKey,
            reopenIfResolved: true,
            metadata: { cardId: cardIdStr, remaining, dueDate: stmt.dueDate.toISOString() },
          });
          if (res.created) created++;
        }
      } else if (daysUntil <= prefs.creditCardReminderDays && prefs.upcomingReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: 'credit_card_due',
          title: `Credit Card Payment Due: ${card?.cardNickname || 'Credit Card'}`,
          message: `Statement balance of ${formatCurrency(remaining, currency)} is due ${formatDueText(daysUntil)}.`,
          priority: daysUntil <= 1 ? 'high' : 'medium',
          sourceModule: 'credit_cards',
          sourceRecordId: stmtIdStr,
          actionUrl: `/credit-cards/${cardIdStr}`,
          scheduledFor: stmt.dueDate,
          deduplicationKey: dueKey,
          reopenIfResolved: true,
          metadata: { cardId: cardIdStr, remaining, dueDate: stmt.dueDate.toISOString() },
        });
        if (res.created) created++;
      }
    }

    // Resolve notifications for statements that are already PAID
    const paidStatements = await CreditCardStatement.find({
      userId,
      status: StatementStatus.PAID,
    }).select('_id');
    for (const ps of paidStatements) {
      resolved += await resolveNotificationsBySource(userId, 'credit_cards', ps._id.toString());
    }
  }

  // ---------------------------------------------------
  // 2. EMI MANAGEMENT (Upcoming & Overdue Installments)
  // ---------------------------------------------------
  if (mp.emi !== false) {
    const [activeEmis, pendingOccs] = await Promise.all([
      EmiRule.find({ userId, status: EmiStatus.ACTIVE }),
      EmiOccurrence.find({
        userId,
        isHistorical: { $ne: true },
        status: { $in: [EmiOccurrenceStatus.DUE, EmiOccurrenceStatus.OVERDUE] },
      }),
    ]);

    const emiMap = new Map(activeEmis.map((e) => [e._id.toString(), e]));

    for (const occ of pendingOccs) {
      const ruleIdStr = occ.emiRuleId.toString();
      const occIdStr = occ._id.toString();
      const rule = emiMap.get(ruleIdStr);

      if (!rule) {
        resolved += await resolveNotificationsBySource(userId, 'emi', occIdStr);
        continue;
      }

      const daysUntil = getCalendarDaysUntilIst(occ.dueDate, referenceDate);
      const dueKey = `emi:${occIdStr}:due:${occ.occurrenceKey}`;
      const overdueKey = `emi:${occIdStr}:overdue:${occ.occurrenceKey}`;

      if (daysUntil < 0) {
        resolved += await resolveNotificationsByDeduplicationKeys(userId, [dueKey]);
        if (prefs.overdueAlerts) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'overdue',
            category: 'emi_overdue',
            title: `Overdue EMI Installment: ${rule.name}`,
            message: `Installment #${occ.installmentNumber} (${formatCurrency(occ.expectedAmount, currency)} to ${rule.lender}) was due ${formatDueText(daysUntil)}.`,
            priority: 'critical',
            sourceModule: 'emi',
            sourceRecordId: occIdStr,
            actionUrl: `/emi/${ruleIdStr}`,
            scheduledFor: occ.dueDate,
            deduplicationKey: overdueKey,
            reopenIfResolved: true,
            metadata: { emiRuleId: ruleIdStr, installmentNumber: occ.installmentNumber, expectedAmount: occ.expectedAmount },
          });
          if (res.created) created++;
        }
      } else if (daysUntil <= prefs.obligationReminderDays && prefs.upcomingReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: 'emi_due',
          title: `EMI Installment Due: ${rule.name}`,
          message: `Installment #${occ.installmentNumber} of ${formatCurrency(occ.expectedAmount, currency)} (${rule.lender}) is due ${formatDueText(daysUntil)}.`,
          priority: daysUntil <= 1 ? 'high' : 'medium',
          sourceModule: 'emi',
          sourceRecordId: occIdStr,
          actionUrl: `/emi/${ruleIdStr}`,
          scheduledFor: occ.dueDate,
          deduplicationKey: dueKey,
          reopenIfResolved: true,
          metadata: { emiRuleId: ruleIdStr, installmentNumber: occ.installmentNumber, expectedAmount: occ.expectedAmount },
        });
        if (res.created) created++;
      }
    }

    // Resolve paid EMI occurrences
    const paidOccs = await EmiOccurrence.find({
      userId,
      status: { $in: [EmiOccurrenceStatus.PAID, EmiOccurrenceStatus.PAID_HISTORICAL] },
    }).select('_id');
    for (const po of paidOccs) {
      resolved += await resolveNotificationsBySource(userId, 'emi', po._id.toString());
    }
  }

  // ---------------------------------------------------
  // 3. INVESTMENTS (Pending Monthly Contributions)
  // ---------------------------------------------------
  if (mp.investment !== false) {
    const [activeInvestments, dueContributions] = await Promise.all([
      Investment.find({ userId, status: InvestmentStatus.ACTIVE, isMonthlyPaymentEnabled: true }),
      InvestmentContribution.find({
        userId,
        isHistorical: { $ne: true },
        status: InvestmentContributionStatus.DUE,
      }),
    ]);

    const invMap = new Map(activeInvestments.map((i) => [i._id.toString(), i]));

    for (const contrib of dueContributions) {
      const invIdStr = contrib.investmentId.toString();
      const contribIdStr = contrib._id.toString();
      const inv = invMap.get(invIdStr);

      if (!inv) {
        resolved += await resolveNotificationsBySource(userId, 'investments', contribIdStr);
        continue;
      }

      const daysUntil = getCalendarDaysUntilIst(contrib.scheduledDate, referenceDate);
      const dueKey = `inv:${contribIdStr}:due:${contrib.cycleKey}`;
      const overdueKey = `inv:${contribIdStr}:overdue:${contrib.cycleKey}`;

      if (daysUntil < 0) {
        resolved += await resolveNotificationsByDeduplicationKeys(userId, [dueKey]);
        if (prefs.overdueAlerts && prefs.investmentChitReminders) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'overdue',
            category: 'investment_overdue',
            title: `Overdue Investment Contribution: ${inv.name}`,
            message: `${formatCurrency(contrib.expectedAmount, currency)} scheduled for ${contrib.cycleKey} was due ${formatDueText(daysUntil)}.`,
            priority: 'high',
            sourceModule: 'investments',
            sourceRecordId: contribIdStr,
            actionUrl: `/investments/${invIdStr}`,
            scheduledFor: contrib.scheduledDate,
            deduplicationKey: overdueKey,
            reopenIfResolved: true,
            metadata: { investmentId: invIdStr, cycleKey: contrib.cycleKey },
          });
          if (res.created) created++;
        }
      } else if (daysUntil <= prefs.obligationReminderDays && prefs.investmentChitReminders && prefs.upcomingReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: 'investment_due',
          title: `Investment Contribution Due: ${inv.name}`,
          message: `${formatCurrency(contrib.expectedAmount, currency)} (${inv.category}) contribution is scheduled ${formatDueText(daysUntil)}.`,
          priority: 'medium',
          sourceModule: 'investments',
          sourceRecordId: contribIdStr,
          actionUrl: `/investments/${invIdStr}`,
          scheduledFor: contrib.scheduledDate,
          deduplicationKey: dueKey,
          reopenIfResolved: true,
          metadata: { investmentId: invIdStr, cycleKey: contrib.cycleKey },
        });
        if (res.created) created++;
      }
    }

    const doneContribs = await InvestmentContribution.find({
      userId,
      status: { $in: [InvestmentContributionStatus.PAID, InvestmentContributionStatus.PAID_HISTORICAL, InvestmentContributionStatus.SKIPPED] },
    }).select('_id');
    for (const dc of doneContribs) {
      resolved += await resolveNotificationsBySource(userId, 'investments', dc._id.toString());
    }
  }

  // ---------------------------------------------------
  // 4. CHIT FUND (Pending Payouts / Upcoming Cycle Prize Dates)
  // ---------------------------------------------------
  if (mp.chitFund !== false) {
    const [activeChits, pendingPayoutCycles] = await Promise.all([
      ChitFund.find({ userId, isActive: true }),
      ChitFundCycle.find({
        userId,
        $or: [{ payoutStatus: 'pending' }, { status: { $in: ['collecting', 'upcoming'] } }],
      }),
    ]);

    const chitMap = new Map(activeChits.map((c) => [c._id.toString(), c]));

    for (const cycle of pendingPayoutCycles) {
      const chitIdStr = cycle.chitFundId.toString();
      const cycleIdStr = cycle._id.toString();
      const chit = chitMap.get(chitIdStr);
      if (!chit) {
        resolved += await resolveNotificationsBySource(userId, 'chit_fund', cycleIdStr);
        continue;
      }

      if (cycle.payoutStatus === 'pending' && cycle.winnerMemberName && prefs.investmentChitReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: 'chit_payout_pending',
          title: `Chit Payout Pending: ${chit.name}`,
          message: `Winner ${cycle.winnerMemberName} confirmed for ${cycle.cyclePeriod}; payout disbursement is still pending.`,
          priority: 'high',
          sourceModule: 'chit_fund',
          sourceRecordId: cycleIdStr,
          actionUrl: '/chit-fund',
          deduplicationKey: `chit:${cycleIdStr}:payout:${cycle.cyclePeriod}`,
          reopenIfResolved: true,
        });
        if (res.created) created++;
      } else if (cycle.status === 'collecting' && cycle.prizeTakingDate && prefs.investmentChitReminders && prefs.upcomingReminders) {
        const daysUntil = getCalendarDaysUntilIst(cycle.prizeTakingDate, referenceDate);
        if (daysUntil >= 0 && daysUntil <= prefs.obligationReminderDays) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'reminder',
            category: 'chit_cycle_draw',
            title: `Chit Draw Approaching: ${chit.name}`,
            message: `Cycle ${cycle.cyclePeriod} collection & winner draw is scheduled ${formatDueText(daysUntil)}.`,
            priority: 'medium',
            sourceModule: 'chit_fund',
            sourceRecordId: cycleIdStr,
            actionUrl: '/chit-fund',
            scheduledFor: cycle.prizeTakingDate,
            deduplicationKey: `chit:${cycleIdStr}:draw:${cycle.cyclePeriod}`,
          });
          if (res.created) created++;
        }
      }
    }

    const completedCycles = await ChitFundCycle.find({
      userId,
      payoutStatus: 'completed',
    }).select('_id');
    for (const cc of completedCycles) {
      resolved += await resolveNotificationsBySource(userId, 'chit_fund', cc._id.toString(), ['chit_payout_pending']);
    }
  }

  // ---------------------------------------------------
  // 5. LENDING & BORROWING (Records WITH Explicit Due Dates)
  // ---------------------------------------------------
  if (mp.lendingBorrowing !== false) {
    const activeLoans = await LendingBorrowing.find({
      userId,
      status: { $ne: LendingBorrowingStatus.SETTLED },
      outstandingAmount: { $gt: 0 },
      dueDate: { $exists: true, $ne: null },
    });

    for (const loan of activeLoans) {
      if (!loan.dueDate) continue;
      const loanIdStr = loan._id.toString();
      const isLend = loan.type === LendingBorrowingType.LENDING;
      const daysUntil = getCalendarDaysUntilIst(loan.dueDate, referenceDate);
      const dueDateTag = loan.dueDate.toISOString().slice(0, 10);
      const dueKey = `loan:${loanIdStr}:due:${dueDateTag}`;
      const overdueKey = `loan:${loanIdStr}:overdue:${dueDateTag}`;

      if (daysUntil < 0) {
        resolved += await resolveNotificationsByDeduplicationKeys(userId, [dueKey]);
        if (prefs.overdueAlerts && prefs.lendingBorrowingReminders) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'overdue',
            category: isLend ? 'lending_overdue' : 'borrowing_overdue',
            title: isLend
              ? `Overdue Receivable: ${loan.personName}`
              : `Overdue Borrowing Repayment: ${loan.personName}`,
            message: isLend
              ? `${formatCurrency(loan.outstandingAmount, currency)} lent to ${loan.personName} was due ${formatDueText(daysUntil)}.`
              : `${formatCurrency(loan.outstandingAmount, currency)} owed to ${loan.personName} was due ${formatDueText(daysUntil)}.`,
            priority: isLend ? 'high' : 'critical',
            sourceModule: 'lending_borrowing',
            sourceRecordId: loanIdStr,
            actionUrl: '/lending-borrowing',
            scheduledFor: loan.dueDate,
            deduplicationKey: overdueKey,
            reopenIfResolved: true,
          });
          if (res.created) created++;
        }
      } else if (daysUntil <= prefs.obligationReminderDays && prefs.lendingBorrowingReminders && prefs.upcomingReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: isLend ? 'lending_due' : 'borrowing_due',
          title: isLend
            ? `Receivable Due Soon: ${loan.personName}`
            : `Repayment Due Soon: ${loan.personName}`,
          message: isLend
            ? `${formatCurrency(loan.outstandingAmount, currency)} from ${loan.personName} is expected ${formatDueText(daysUntil)}.`
            : `${formatCurrency(loan.outstandingAmount, currency)} payable to ${loan.personName} is due ${formatDueText(daysUntil)}.`,
          priority: isLend ? 'medium' : 'high',
          sourceModule: 'lending_borrowing',
          sourceRecordId: loanIdStr,
          actionUrl: '/lending-borrowing',
          scheduledFor: loan.dueDate,
          deduplicationKey: dueKey,
          reopenIfResolved: true,
        });
        if (res.created) created++;
      }
    }

    const settledLoans = await LendingBorrowing.find({
      userId,
      status: LendingBorrowingStatus.SETTLED,
    }).select('_id');
    for (const sl of settledLoans) {
      resolved += await resolveNotificationsBySource(userId, 'lending_borrowing', sl._id.toString());
    }
  }

  // ---------------------------------------------------
  // 6. RECURRING TRANSACTIONS (Upcoming & Overdue Rules)
  // ---------------------------------------------------
  if (mp.recurringTransactions !== false) {
    const activeRules = await RecurringTransaction.find({
      userId,
      isActive: true,
      $or: [{ status: 'active' }, { status: { $exists: false } }],
    });

    for (const rule of activeRules) {
      const ruleIdStr = rule._id.toString();
      const daysUntil = getCalendarDaysUntilIst(rule.nextExecutionDate, referenceDate);
      const execDateTag = rule.nextExecutionDate.toISOString().slice(0, 10);
      const dueKey = `rec:${ruleIdStr}:due:${execDateTag}`;
      const overdueKey = `rec:${ruleIdStr}:overdue:${execDateTag}`;

      if (daysUntil < 0) {
        resolved += await resolveNotificationsByDeduplicationKeys(userId, [dueKey]);
        if (prefs.overdueAlerts) {
          const res = await createOrUpdateNotification({
            userId,
            type: 'overdue',
            category: 'recurring_overdue',
            title: `Overdue Recurring Payment: ${rule.title}`,
            message: `${formatCurrency(rule.amount, currency)} (${rule.category}) was scheduled ${formatDueText(daysUntil)}.`,
            priority: 'high',
            sourceModule: 'recurring',
            sourceRecordId: ruleIdStr,
            actionUrl: '/recurring',
            scheduledFor: rule.nextExecutionDate,
            deduplicationKey: overdueKey,
          });
          if (res.created) created++;
        }
      } else if (daysUntil <= prefs.obligationReminderDays && prefs.upcomingReminders) {
        const res = await createOrUpdateNotification({
          userId,
          type: 'reminder',
          category: 'recurring_due',
          title: `Upcoming Recurring Bill: ${rule.title}`,
          message: `${formatCurrency(rule.amount, currency)} (${rule.category}) is scheduled ${formatDueText(daysUntil)}.`,
          priority: 'medium',
          sourceModule: 'recurring',
          sourceRecordId: ruleIdStr,
          actionUrl: '/recurring',
          scheduledFor: rule.nextExecutionDate,
          deduplicationKey: dueKey,
        });
        if (res.created) created++;
      }
    }
  }

  // ---------------------------------------------------
  // 7. BUDGETS (Threshold Reached & Exceeded Alerts)
  // ---------------------------------------------------
  if (mp.budget !== false && prefs.systemNotifications) {
    const budgetRes = await evaluateUserBudgetsForNotifications(userId, currency);
    created += budgetRes.created;
    resolved += budgetRes.resolved;
  }

  return { created, resolved };
}

async function evaluateUserBudgetsForNotifications(
  userId: mongoose.Types.ObjectId,
  currency: string
): Promise<{ created: number; resolved: number }> {
  let created = 0;
  let resolved = 0;
  const budgets = await getUserBudgetsWithProgress(userId);

  for (const b of budgets) {
    if (!b.isActive) {
      resolved += await resolveNotificationsBySource(userId, 'budgets', b.id);
      continue;
    }

    const endTag = b.endDate.slice(0, 10);
    const warnKey = `budget:${b.id}:warn:${endTag}`;
    const exceededKey = `budget:${b.id}:exceeded:${endTag}`;

    if (b.isExceeded) {
      resolved += await resolveNotificationsByDeduplicationKeys(userId, [warnKey]);
      const res = await createOrUpdateNotification({
        userId,
        type: 'account',
        category: 'budget_exceeded',
        title: `Budget Exceeded: ${b.category === 'ALL' ? 'Overall' : b.category}`,
        message: `You spent ${formatCurrency(b.spentAmount, currency)} (${b.percentUsed}%), exceeding your ${formatCurrency(b.limitAmount, currency)} limit.`,
        priority: 'high',
        sourceModule: 'budgets',
        sourceRecordId: b.id,
        actionUrl: '/budgets',
        deduplicationKey: exceededKey,
        reopenIfResolved: true,
      });
      if (res.created) created++;
    } else if (b.isAlertTriggered) {
      resolved += await resolveNotificationsByDeduplicationKeys(userId, [exceededKey]);
      const res = await createOrUpdateNotification({
        userId,
        type: 'account',
        category: 'budget_threshold',
        title: `Budget Alert: ${b.category === 'ALL' ? 'Overall' : b.category}`,
        message: `You have reached ${b.percentUsed}% of your ${formatCurrency(b.limitAmount, currency)} budget limit.`,
        priority: 'medium',
        sourceModule: 'budgets',
        sourceRecordId: b.id,
        actionUrl: '/budgets',
        deduplicationKey: warnKey,
        reopenIfResolved: true,
      });
      if (res.created) created++;
    } else {
      resolved += await resolveNotificationsBySource(userId, 'budgets', b.id);
    }
  }

  return { created, resolved };
}

/**
 * Evaluates only budget threshold/exceeded notifications for a user (used after expense creation).
 */
export async function syncBudgetNotificationsForUser(
  user: IUser
): Promise<{ created: number; resolved: number }> {
  const prefs = resolveNotificationPreferences(user);
  const mp = user.modulePreferences || ({} as any);
  if (mp.budget === false || !prefs.systemNotifications) {
    return { created: 0, resolved: 0 };
  }
  return evaluateUserBudgetsForNotifications(user._id, user.currency || 'INR');
}

let isSchedulerRunning = false;

/**
 * Global background scheduler across all active users with an overlap guard.
 */
export async function runGlobalNotificationScheduler(referenceDate: Date = new Date()): Promise<{
  processedUsers: number;
  created: number;
  resolved: number;
  skippedOverlap?: boolean;
}> {
  if (isSchedulerRunning) {
    return { processedUsers: 0, created: 0, resolved: 0, skippedOverlap: true };
  }

  isSchedulerRunning = true;
  let processedUsers = 0;
  let totalCreated = 0;
  let totalResolved = 0;

  try {
    const activeUsers = await User.find({ isActive: true });
    for (const u of activeUsers) {
      try {
        const res = await syncScheduledNotificationsForUser(u, referenceDate);
        processedUsers++;
        totalCreated += res.created;
        totalResolved += res.resolved;
      } catch (err) {
        console.error(`[NotificationScheduler] Error syncing user ${u._id}:`, err);
      }
    }
    return { processedUsers, created: totalCreated, resolved: totalResolved };
  } finally {
    isSchedulerRunning = false;
  }
}
