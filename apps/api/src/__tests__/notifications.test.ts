import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { User } from '../models/User';
import { CreditCard } from '../models/CreditCard';
import { CreditCardStatement } from '../models/CreditCardStatement';
import { EmiRule } from '../models/EmiRule';
import { EmiOccurrence } from '../models/EmiOccurrence';
import { Investment } from '../models/Investment';
import { InvestmentContribution } from '../models/InvestmentContribution';
import { LendingBorrowing } from '../models/LendingBorrowing';
import { Notification } from '../models/Notification';
import { BankAccount } from '../models/BankAccount';
import {
  StatementStatus,
  EmiStatus,
  EmiOccurrenceStatus,
  InvestmentType,
  InvestmentStatus,
  InvestmentContributionStatus,
  LendingBorrowingType,
  LendingBorrowingStatus,
  PaymentMethod,
  PaymentChannel,
  UserRole,
  CreditCardNetwork,
} from '@finora/shared';
import { syncScheduledNotificationsForUser } from '../services/notification-scheduler';
import {
  recordInvestmentPayment,
  deleteInvestmentPayment,
  markExternalChitAsWon,
} from '../services/investment-service';

describe('Notification Center & Application-Wide Smart Notifications', () => {
  let mongoServer: MongoMemoryServer;
  let userACookie: string;
  let userAId: string;
  let userBCookie: string;
  let userBId: string;
  let bankAccountId: string;

  // Deterministic reference timestamp well within current/future range for IST math
  const refNow = new Date('2026-06-10T10:00:00.000+05:30');
  const addDays = (days: number) => new Date(refNow.getTime() + days * 24 * 60 * 60 * 1000);

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const resA = await request(app).post('/api/v1/auth/register').send({
      email: 'notif.a@finora.test',
      password: 'Password123!',
      fullName: 'Alice Notif',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resA.status).toBe(201);
    userACookie = Array.isArray(resA.headers['set-cookie'])
      ? resA.headers['set-cookie'][0]
      : resA.headers['set-cookie'];
    userAId = resA.body.data.user.id;

    const resB = await request(app).post('/api/v1/auth/register').send({
      email: 'notif.b@finora.test',
      password: 'Password123!',
      fullName: 'Bob Notif',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resB.status).toBe(201);
    userBCookie = Array.isArray(resB.headers['set-cookie'])
      ? resB.headers['set-cookie'][0]
      : resB.headers['set-cookie'];
    userBId = resB.body.data.user.id;

    const acc = await BankAccount.create({
      userId: userAId,
      accountName: 'Primary Savings',
      bankName: 'HDFC',
      accountType: 'savings',
      openingBalance: 100000,
      currentBalance: 100000,
    });
    bankAccountId = acc._id.toString();
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Generates upcoming, overdue, milestone & security notifications and avoids routine transaction noise', async () => {
    // Routine grocery/expense transaction must NOT trigger notification on its own
    const routineTx = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userACookie)
      .send({
        type: 'expense',
        title: 'Morning Coffee',
        amount: 120,
        date: '2026-06-10',
        category: 'Food',
        paymentMethod: 'upi',
        paymentChannel: 'online',
        accountId: bankAccountId,
      });
    expect(routineTx.status).toBe(201);
    expect(await Notification.countDocuments({ userId: userAId })).toBe(0);

    // Budget creation + expense crossing 80% threshold (for current month)
    const nowDate = new Date();
    const budgetStart = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1));
    const budgetEnd = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + 1, 0, 23, 59, 59));
    const todayStr = nowDate.toISOString().slice(0, 10);

    const budgetRes = await request(app)
      .post('/api/v1/budgets')
      .set('Cookie', userACookie)
      .send({
        category: 'Shopping',
        limitAmount: 1000,
        period: 'custom',
        startDate: budgetStart.toISOString(),
        endDate: budgetEnd.toISOString(),
        alertThresholdPercent: 80,
      });
    expect(budgetRes.status).toBe(201);

    const shopTx = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userACookie)
      .send({
        type: 'expense',
        title: 'Shoes',
        amount: 850,
        date: todayStr,
        category: 'Shopping',
        paymentMethod: 'upi',
        paymentChannel: 'online',
        accountId: bankAccountId,
      });
    expect(shopTx.status).toBe(201);

    const budgetWarnNotifs = await Notification.find({ userId: userAId, category: 'budget_threshold' });
    expect(budgetWarnNotifs.length).toBe(1);

    // Exceeding budget resolves threshold warning and raises budget_exceeded
    const shopTx2 = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userACookie)
      .send({
        type: 'expense',
        title: 'Jacket',
        amount: 300,
        date: todayStr,
        category: 'Shopping',
        paymentMethod: 'upi',
        paymentChannel: 'online',
        accountId: bankAccountId,
      });
    expect(shopTx2.status).toBe(201);

    const resolvedWarn = await Notification.findOne({ userId: userAId, category: 'budget_threshold' });
    const exceededNotif = await Notification.findOne({ userId: userAId, category: 'budget_exceeded' });
    expect(resolvedWarn?.status).toBe('resolved');
    expect(exceededNotif?.status).toBe('active');

    // Security event (password change) — must never expose raw password or token
    const newPwd = 'NewSuperSecret123!';
    const pwdRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Cookie', userACookie)
      .send({
        currentPassword: 'Password123!',
        newPassword: newPwd,
      });
    expect(pwdRes.status).toBe(200);
    userACookie = Array.isArray(pwdRes.headers['set-cookie'])
      ? pwdRes.headers['set-cookie'][0]
      : pwdRes.headers['set-cookie'];

    const secNotif = await Notification.findOne({ userId: userAId, category: 'security_password_changed' });
    expect(secNotif).toBeTruthy();
    expect(secNotif!.message).not.toContain(newPwd);
    expect(secNotif!.actionUrl).toBe('/profile');
  });

  it('2. Evaluates Credit Cards, EMIs, Investments, and Lending with exact deduplication and overdue transitions', async () => {
    // Clear previous test user A notifications for clean assertions
    await Notification.deleteMany({ userId: userAId });

    // Credit Card: upcoming due statement (+3 days) vs already PAID statement
    const cardCreateRes = await request(app)
      .post('/api/v1/credit-cards')
      .set('Cookie', userACookie)
      .send({
        cardNickname: 'HDFC Regalia',
        issuingBank: 'HDFC',
        network: CreditCardNetwork.VISA,
        lastFourDigits: '4242',
        creditLimit: 200000,
        billingCycleClosingDay: 15,
        paymentDueDay: 5,
        openingOutstanding: 12000,
        openingOutstandingDate: addDays(-35).toISOString(),
      });
    expect(cardCreateRes.status).toBe(201);
    const cardId = cardCreateRes.body.data.id;

    const unpaidStmt = await CreditCardStatement.create({
      userId: userAId,
      creditCardId: cardId,
      periodStart: addDays(-30),
      periodEnd: addDays(-5),
      closingDate: addDays(-5),
      dueDate: addDays(3),
      openingBalance: 0,
      newPurchases: 12000,
      feesAndCharges: 0,
      paymentsReceived: 0,
      refundsAndCredits: 0,
      statementBalance: 12000,
      minimumAmountDue: 600,
      amountPaid: 0,
      remainingBalance: 12000,
      status: StatementStatus.DUE,
    });

    await CreditCardStatement.create({
      userId: userAId,
      creditCardId: cardId,
      periodStart: addDays(-60),
      periodEnd: addDays(-31),
      closingDate: addDays(-31),
      dueDate: addDays(-10),
      openingBalance: 0,
      newPurchases: 5000,
      feesAndCharges: 0,
      paymentsReceived: 5000,
      refundsAndCredits: 0,
      statementBalance: 5000,
      minimumAmountDue: 250,
      amountPaid: 5000,
      remainingBalance: 0,
      status: StatementStatus.PAID,
    });

    // EMI: 1 single active non-historical DUE installment (+2 days) & 1 historical paid installment
    const emi = await EmiRule.create({
      userId: userAId,
      name: 'MacBook Pro EMI',
      lender: 'HDFC',
      monthlyAmount: 8000,
      startDate: addDays(-30),
      firstDueDate: addDays(2),
      dueDay: 12,
      endDate: addDays(2),
      totalInstallments: 2,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAccountId,
      status: EmiStatus.ACTIVE,
    });

    await EmiOccurrence.create({
      userId: userAId,
      emiRuleId: emi._id,
      occurrenceKey: '2026-05',
      installmentNumber: 1,
      dueDate: addDays(-28),
      expectedAmount: 8000,
      status: EmiOccurrenceStatus.PAID_HISTORICAL,
      isHistorical: true,
    });

    const dueEmiOcc = await EmiOccurrence.create({
      userId: userAId,
      emiRuleId: emi._id,
      occurrenceKey: '2026-06',
      installmentNumber: 2,
      dueDate: addDays(2),
      expectedAmount: 8000,
      status: EmiOccurrenceStatus.DUE,
      isHistorical: false,
    });

    // Investment: 1 DUE contribution (+1 day)
    const inv = await Investment.create({
      userId: userAId,
      name: 'Nifty Index SIP',
      category: 'Mutual Fund',
      investmentType: InvestmentType.RECURRING,
      amount: 5000,
      monthlyAmount: 5000,
      isMonthlyPaymentEnabled: true,
      startDate: addDays(-10),
      status: InvestmentStatus.ACTIVE,
      paymentMethod: PaymentMethod.UPI,
    });

    const dueContrib = await InvestmentContribution.create({
      userId: userAId,
      investmentId: inv._id,
      cycleKey: '2026-06',
      scheduledDate: addDays(1),
      expectedAmount: 5000,
      status: InvestmentContributionStatus.DUE,
      isHistorical: false,
    });

    // Lending: 1 with dueDate (+1 day), 1 WITHOUT dueDate (must NEVER notify)
    const loanWithDue = await LendingBorrowing.create({
      userId: userAId,
      type: LendingBorrowingType.BORROWING,
      personName: 'Rahul',
      amount: 4000,
      settledAmount: 0,
      outstandingAmount: 4000,
      date: addDays(-10),
      dueDate: addDays(1),
      paymentMethod: 'cash',
      status: LendingBorrowingStatus.OUTSTANDING,
    });

    await LendingBorrowing.create({
      userId: userAId,
      type: LendingBorrowingType.LENDING,
      personName: 'No Due Date Friend',
      amount: 2000,
      settledAmount: 0,
      outstandingAmount: 2000,
      date: addDays(-10),
      dueDate: null,
      paymentMethod: 'cash',
      status: LendingBorrowingStatus.OUTSTANDING,
    });

    // Run scheduler twice + concurrently -> strict deduplication
    const [r1, r2] = await Promise.all([
      syncScheduledNotificationsForUser(userAId, refNow),
      syncScheduledNotificationsForUser(userAId, refNow),
    ]);
    await syncScheduledNotificationsForUser(userAId, refNow);

    expect(r1.created + r2.created).toBeGreaterThanOrEqual(4);

    const activeNotifs = await Notification.find({ userId: userAId, status: 'active' });
    const categories = activeNotifs.map((n) => n.category);
    expect(categories).toContain('credit_card_due');
    expect(categories).toContain('emi_due');
    expect(categories).toContain('investment_due');
    expect(categories).toContain('borrowing_due');
    expect(activeNotifs.some((n) => n.message.includes('No Due Date Friend'))).toBe(false);
    // Deduplication: exactly 1 notification per obligation
    expect(activeNotifs.filter((n) => n.category === 'credit_card_due').length).toBe(1);
    expect(activeNotifs.filter((n) => n.category === 'emi_due').length).toBe(1);

    // Mark credit_card_due as read and re-sync same period -> stays read
    const ccNotif = activeNotifs.find((n) => n.category === 'credit_card_due')!;
    const readRes = await request(app)
      .patch(`/api/v1/notifications/${ccNotif._id.toString()}/read`)
      .set('Cookie', userACookie);
    expect(readRes.status).toBe(200);
    await syncScheduledNotificationsForUser(userAId, refNow);
    const refreshedCcNotif = await Notification.findById(ccNotif._id);
    expect(refreshedCcNotif?.isRead).toBe(true);

    // Advance reference date +5 days past due -> credit_card_due resolves and credit_card_overdue becomes active!
    await syncScheduledNotificationsForUser(userAId, addDays(5));
    const afterDueCheck = await Notification.findById(ccNotif._id);
    const overdueCc = await Notification.findOne({ userId: userAId, category: 'credit_card_overdue', status: 'active' });
    expect(afterDueCheck?.status).toBe('resolved');
    expect(overdueCc).toBeTruthy();

    // Pay credit card statement -> credit_card_overdue auto-resolves!
    const repayRes = await request(app)
      .post('/api/v1/credit-cards/repayment')
      .set('Cookie', userACookie)
      .send({
        creditCardId: cardId,
        sourceAccountId: bankAccountId,
        amount: 12000,
        statementId: unpaidStmt._id.toString(),
        date: new Date().toISOString().slice(0, 10),
        idempotencyKey: 'cc-repay-test-1',
      });
    expect(repayRes.status).toBe(201);
    const resolvedOverdueCc = await Notification.findById(overdueCc!._id);
    expect(resolvedOverdueCc?.status).toBe('resolved');

    // Pay final EMI installment -> occurrence notification resolves & emi_completed milestone created!
    const payEmiRes = await request(app)
      .post(`/api/v1/emi/${emi._id.toString()}/pay`)
      .set('Cookie', userACookie)
      .send({
        occurrenceKey: '2026-06',
        actualAmount: 8000,
        date: '2026-06-11',
        paymentMethod: 'upi',
        paymentChannel: 'online',
        accountId: bankAccountId,
      });
    expect(payEmiRes.status).toBe(200);
    const resolvedEmiDue = await Notification.findOne({ userId: userAId, sourceRecordId: dueEmiOcc._id.toString() });
    const emiCompleted = await Notification.findOne({ userId: userAId, category: 'emi_completed' });
    expect(resolvedEmiDue?.status).toBe('resolved');
    expect(emiCompleted?.status).toBe('active');

    // Record investment contribution -> auto-resolves; reverse payment -> reopens on sync!
    await recordInvestmentPayment({
      userId: userAId,
      investmentId: inv._id,
      cycleKey: '2026-06',
      amount: 5000,
      paymentDate: new Date('2026-06-11'),
      paymentMethod: PaymentMethod.UPI,
      accountId: bankAccountId,
    });
    const resolvedInvNotif = await Notification.findOne({
      userId: userAId,
      sourceModule: 'investments',
      sourceRecordId: dueContrib._id.toString(),
    });
    expect(resolvedInvNotif?.status).toBe('resolved');

    // Settle loan -> loan notification resolves!
    const settleLoanRes = await request(app)
      .post(`/api/v1/lending-borrowing/${loanWithDue._id.toString()}/repayments`)
      .set('Cookie', userACookie)
      .send({
        amount: 4000,
        date: '2026-06-11',
        paymentMethod: 'cash',
      });
    expect(settleLoanRes.status).toBe(200);
    const resolvedLoanNotif = await Notification.findOne({
      userId: userAId,
      sourceModule: 'lending_borrowing',
      sourceRecordId: loanWithDue._id.toString(),
    });
    expect(resolvedLoanNotif?.status).toBe('resolved');

    // External Chit Won milestone
    const chitInv = await Investment.create({
      userId: userAId,
      name: 'Family 2L Chit',
      category: 'CHIT',
      isExternalChit: true,
      investmentType: InvestmentType.CHIT,
      amount: 10000,
      monthlyAmount: 10000,
      isMonthlyPaymentEnabled: true,
      startDate: addDays(-30),
      status: InvestmentStatus.ACTIVE,
      paymentMethod: PaymentMethod.UPI,
    });
    await markExternalChitAsWon({
      userId: userAId,
      investmentId: chitInv._id,
      payoutAmount: 190000,
      winningDate: new Date('2026-06-11'),
      payoutDestinationType: 'bank',
      payoutAccountId: bankAccountId,
    });
    const wonNotif = await Notification.findOne({ userId: userAId, category: 'investment_won' });
    expect(wonNotif).toBeTruthy();

    // Reversal test: deleteInvestmentPayment + resync on refNow reopens investment due notification cleanly without E11000
    await deleteInvestmentPayment({ userId: userAId, investmentId: inv._id, cycleKey: '2026-06' });
    await syncScheduledNotificationsForUser(userAId, refNow);
    const reopenedInv = await Notification.findById(resolvedInvNotif!._id);
    expect(reopenedInv?.status).toBe('active');
    expect(reopenedInv?.isRead).toBe(false);

    // And advancing past scheduled date transitions the reopened due notice cleanly to investment_overdue
    await syncScheduledNotificationsForUser(userAId, addDays(5));
    const afterReopenDue = await Notification.findById(resolvedInvNotif!._id);
    const reopenedOverdueInv = await Notification.findOne({
      userId: userAId,
      sourceModule: 'investments',
      sourceRecordId: dueContrib._id.toString(),
      category: 'investment_overdue',
      status: 'active',
    });
    expect(afterReopenDue?.status).toBe('resolved');
    expect(reopenedOverdueInv).toBeTruthy();
  });

  it('3. Enforces multi-user isolation, read/archive/delete workflows, preferences, and cron protection', async () => {
    // User B cannot see or mutate User A notifications
    const listA = await request(app).get('/api/v1/notifications?filter=all').set('Cookie', userACookie);
    expect(listA.status).toBe(200);
    expect(listA.body.data.notifications.length).toBeGreaterThan(0);

    const listB = await request(app).get('/api/v1/notifications?filter=all').set('Cookie', userBCookie);
    expect(listB.status).toBe(200);
    expect(listB.body.data.notifications.length).toBe(0);

    const firstAId = listA.body.data.notifications[0].id;
    const crossRead = await request(app).patch(`/api/v1/notifications/${firstAId}/read`).set('Cookie', userBCookie);
    expect(crossRead.status).toBe(404);
    const crossArchive = await request(app).patch(`/api/v1/notifications/${firstAId}/archive`).set('Cookie', userBCookie);
    expect(crossArchive.status).toBe(404);
    const crossDel = await request(app).delete(`/api/v1/notifications/${firstAId}`).set('Cookie', userBCookie);
    expect(crossDel.status).toBe(404);

    // Clear Read keeps active unread notifications intact while removing read/resolved ones
    const unreadBefore = await Notification.countDocuments({ userId: userAId, status: 'active', isRead: false });
    expect(unreadBefore).toBeGreaterThan(0);
    const clearRes = await request(app).delete('/api/v1/notifications').set('Cookie', userACookie);
    expect(clearRes.status).toBe(200);
    const unreadAfter = await Notification.countDocuments({ userId: userAId, status: 'active', isRead: false });
    expect(unreadAfter).toBe(unreadBefore);

    // Notification Preferences persistence & suppression
    const prefUpdate = await request(app)
      .put('/api/v1/notifications/preferences')
      .set('Cookie', userACookie)
      .send({
        upcomingReminders: false,
        overdueAlerts: false,
        creditCardReminderDays: 7,
        obligationReminderDays: 5,
      });
    expect(prefUpdate.status).toBe(200);
    expect(prefUpdate.body.data.notifications.upcomingReminders).toBe(false);
    expect(prefUpdate.body.data.notifications.creditCardReminderDays).toBe(7);

    // Cron endpoint must reject non-admin without secret
    const unauthCron = await request(app).post('/api/v1/notifications/cron/run').set('Cookie', userACookie);
    expect([401, 403]).toContain(unauthCron.status);

    // Promote User B to Admin & verify authorized cron trigger works cleanly
    await User.updateOne({ _id: userBId }, { $set: { role: UserRole.ADMIN } });
    const adminCron = await request(app).post('/api/v1/notifications/cron/run').set('Cookie', userBCookie);
    expect(adminCron.status).toBe(200);
    expect(adminCron.body.data.processedUsers).toBeGreaterThanOrEqual(2);

    // Account deletion removes User A's notifications completely
    const delUserRes = await request(app)
      .delete('/api/v1/settings/delete-account')
      .set('Cookie', userACookie)
      .send({ confirmationPhrase: 'DELETE', password: 'NewSuperSecret123!' });
    expect(delUserRes.status).toBe(200);
    expect(await Notification.countDocuments({ userId: userAId })).toBe(0);
  });
});
