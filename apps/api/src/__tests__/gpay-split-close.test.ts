import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { app } from '../app';
import {
  AccountType,
  PaymentChannel,
  PaymentMethod,
  RefundClassification,
  TransactionType,
} from '@finora/shared';
import { BankAccount } from '../models/BankAccount';
import { Transaction } from '../models/Transaction';

describe('GPay Split Close Linked Expense Offset & Transaction Editing', () => {
  let mongoServer: MongoMemoryServer;
  let userCookie: string[];
  let bankAccountId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Split Close Tester',
      email: 'splitclose@example.com',
      password: 'Password123!',
      currency: 'INR',
    });
    expect(regRes.status).toBe(201);
    userCookie = regRes.headers['set-cookie'] as unknown as string[];

    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', userCookie)
      .send({
        accountName: 'HDFC UPI',
        bankName: 'HDFC Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 50000,
        openingBalanceDate: '2026-01-01T00:00:00.000Z',
        currency: 'INR',
      });
    expect(accRes.status).toBe(201);
    bankAccountId = accRes.body.data.id;

    // Configure active expense & income categories
    await request(app)
      .put('/api/v1/reports/expense-categories')
      .set('Cookie', userCookie)
      .send({ categories: ['Subscriptions', 'Food'] });

    await request(app)
      .put('/api/v1/reports/income-categories')
      .set('Cookie', userCookie)
      .send({ categories: ['Salary'] });
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('tracks Spotify ₹229 with five ₹38 GPay Split Close offsets -> ₹190 offset, ₹39 net expense, zero personal income leak', async () => {
    // 0. Record ordinary salary ₹10,000 so income assertions are crystal clear
    const salaryRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Monthly Salary',
        amount: 10000,
        date: '2026-12-01',
        category: 'Salary',
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(salaryRes.status).toBe(201);

    // 1. Record Spotify Family expense ₹229
    const spotifyRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Spotify Family',
        amount: 229,
        date: '2026-12-05',
        category: 'Subscriptions',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(spotifyRes.status).toBe(201);
    const spotifyId = spotifyRes.body.data.id;

    // Reject linking without originalExpenseId when classification is GPAY_SPLIT_CLOSE
    const missingExpRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Missing Link Split',
        amount: 38,
        date: '2026-12-06',
        category: 'GPay Split Close',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        refundClassification: RefundClassification.GPAY_SPLIT_CLOSE,
      });
    expect(missingExpRes.status).toBe(400);

    // 2. Record 5 friend reimbursements of ₹38 each (₹190 total)
    const splitIds: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post('/api/v1/transactions')
        .set('Cookie', userCookie)
        .send({
          type: TransactionType.INCOME,
          title: `Friend ${i} Spotify Split`,
          amount: 38,
          date: `2026-12-0${5 + i}`,
          category: 'GPay Split Close',
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
          originalExpenseId: spotifyId,
          refundClassification: RefundClassification.GPAY_SPLIT_CLOSE,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.refundClassification).toBe(RefundClassification.GPAY_SPLIT_CLOSE);
      expect(res.body.data.originalExpenseId).toBe(spotifyId);
      splitIds.push(res.body.data.id);
    }

    // 3. Reject ₹40 offset when only ₹39 remains eligible
    const overRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Too Large Split',
        amount: 40,
        date: '2026-12-12',
        category: 'GPay Split Close',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        originalExpenseId: spotifyId,
        refundClassification: RefundClassification.GPAY_SPLIT_CLOSE,
      });
    expect(overRes.status).toBe(400);
    expect(overRes.body.error?.code).toBe('REFUND_EXCEEDS_REMAINING_AMOUNT');

    // 4. Verify Bank Balance credited ONCE per ₹38: 50000 + 10000 - 229 + 190 = 59961
    const acc = await BankAccount.findById(bankAccountId);
    expect(acc?.currentBalance).toBe(59961);

    // 5. Verify Refund Context
    const ctxRes = await request(app)
      .get(`/api/v1/transactions/${spotifyId}/refund-context`)
      .set('Cookie', userCookie);
    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.data.originalAmount).toBe(229);
    expect(ctxRes.body.data.totalRefunded).toBe(190);
    expect(ctxRes.body.data.remainingRefundable).toBe(39);
    expect(ctxRes.body.data.netAmount).toBe(39);
    expect(ctxRes.body.data.refunds).toHaveLength(5);

    // 6. Verify Expenses Summary (net expense = ₹39)
    const expSumRes = await request(app)
      .get('/api/v1/reports/expenses-summary?month=2026-12')
      .set('Cookie', userCookie);
    expect(expSumRes.status).toBe(200);
    expect(expSumRes.body.data.grossExpenses).toBe(229);
    expect(expSumRes.body.data.linkedRefunds).toBe(190);
    expect(expSumRes.body.data.netExpenses).toBe(39);
    expect(expSumRes.body.data.totalActualExpense).toBe(39);

    // 7. Verify Income Summary excludes GPay Split Close from personal income
    const incSumRes = await request(app)
      .get('/api/v1/reports/income-summary?month=2026-12')
      .set('Cookie', userCookie);
    expect(incSumRes.status).toBe(200);
    expect(incSumRes.body.data.totalMonthlyIncome).toBe(10000);
    expect(incSumRes.body.data.totalRefundsReceived).toBe(190);

    // 8. Verify Category Wise Analytics (both expense & income)
    const catExpRes = await request(app)
      .get('/api/v1/categories/analytics?type=expense&month=2026-12')
      .set('Cookie', userCookie);
    expect(catExpRes.status).toBe(200);
    expect(catExpRes.body.data.totalAmount).toBe(39);
    expect(catExpRes.body.data.totalRefundAmount).toBe(190);

    const catIncRes = await request(app)
      .get('/api/v1/categories/analytics?type=income&month=2026-12')
      .set('Cookie', userCookie);
    expect(catIncRes.status).toBe(200);
    expect(catIncRes.body.data.totalAmount).toBe(10000);

    // 9. Verify Main Financial Report & Dashboard
    const reportRes = await request(app)
      .get('/api/v1/reports?startDate=2026-12-01&endDate=2026-12-31')
      .set('Cookie', userCookie);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.summary.totalIncome).toBe(10000);
    expect(reportRes.body.data.summary.totalExpenses).toBe(39);

    const dashRes = await request(app)
      .get('/api/v1/analytics/dashboard?period=custom&startDate=2026-12-01&endDate=2026-12-31')
      .set('Cookie', userCookie);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.kpis.periodIncome).toBe(10000);
    expect(dashRes.body.data.kpis.periodExpense).toBe(39);

    // 10. Edit one ₹38 -> ₹40 (net expense drops ₹39 -> ₹37, balance 59961 -> 59963)
    const editRes = await request(app)
      .patch(`/api/v1/transactions/${splitIds[0]}`)
      .set('Cookie', userCookie)
      .send({ amount: 40 });
    expect(editRes.status).toBe(200);

    const afterEditAcc = await BankAccount.findById(bankAccountId);
    expect(afterEditAcc?.currentBalance).toBe(59963);

    const afterEditCtx = await request(app)
      .get(`/api/v1/transactions/${spotifyId}/refund-context`)
      .set('Cookie', userCookie);
    expect(afterEditCtx.body.data.netAmount).toBe(37);

    // 11. Delete one ₹38 split (net expense rises ₹37 -> ₹75, balance 59963 -> 59925)
    const delRes = await request(app)
      .delete(`/api/v1/transactions/${splitIds[1]}`)
      .set('Cookie', userCookie);
    expect(delRes.status).toBe(200);

    const afterDelAcc = await BankAccount.findById(bankAccountId);
    expect(afterDelAcc?.currentBalance).toBe(59925);

    const afterDelCtx = await request(app)
      .get(`/api/v1/transactions/${spotifyId}/refund-context`)
      .set('Cookie', userCookie);
    expect(afterDelCtx.body.data.netAmount).toBe(75);

    // 12. Deleting original Spotify expense safely unlinks remaining 4 splits without deleting them
    const delOrigRes = await request(app)
      .delete(`/api/v1/transactions/${spotifyId}`)
      .set('Cookie', userCookie);
    expect(delOrigRes.status).toBe(200);

    const remainingSplit = await Transaction.findById(splitIds[0]);
    expect(remainingSplit).not.toBeNull();
    expect(remainingSplit?.originalExpenseId).toBeUndefined();
    expect(remainingSplit?.refundClassification).toBe(RefundClassification.UNLINKED_REFUND);
  });

  it('supports combined purchase cashback and GPay Split Close on the same expense, plus trend analytics', async () => {
    const dinnerRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Team Dinner',
        amount: 1000,
        date: '2026-12-18',
        category: 'Food',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(dinnerRes.status).toBe(201);
    const dinnerId = dinnerRes.body.data.id;

    // ₹100 purchase cashback
    const cbRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Dinner Cashback',
        amount: 100,
        date: '2026-12-19',
        category: 'Refunds received',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        originalExpenseId: dinnerId,
        refundClassification: RefundClassification.PURCHASE_CASHBACK,
      });
    expect(cbRes.status).toBe(201);

    // ₹400 GPay Split Close (remaining eligible = ₹900)
    const scRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Friend Dinner Share',
        amount: 400,
        date: '2026-12-20',
        category: 'GPay Split Close',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        originalExpenseId: dinnerId,
        refundClassification: RefundClassification.GPAY_SPLIT_CLOSE,
      });
    expect(scRes.status).toBe(201);

    // Expense trend analytics reflects net ₹500 for Food in Dec 2026
    const trendExpRes = await request(app)
      .get('/api/v1/reports/expense-trends?mode=year&year=2026')
      .set('Cookie', userCookie);
    expect(trendExpRes.status).toBe(200);
    expect(trendExpRes.body.data.summary.total).toBe(500);
    expect(trendExpRes.body.data.summary.gross).toBe(1000);
    expect(trendExpRes.body.data.summary.refunds).toBe(500);

    // Income trend analytics excludes both cashback and GPay Split Close (still strictly ₹10,000 Salary)
    const trendIncRes = await request(app)
      .get('/api/v1/reports/income-trends?mode=year&year=2026')
      .set('Cookie', userCookie);
    expect(trendIncRes.status).toBe(200);
    expect(trendIncRes.body.data.summary.total).toBe(10000);
  });

  it('supports Past-Recorded transaction editing toggle cleanly', async () => {
    const beforeAcc = await BankAccount.findById(bankAccountId);
    const startBal = beforeAcc!.currentBalance;

    const pastRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Old Expense',
        amount: 250,
        date: '2025-11-10',
        category: 'Food',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        isPastRecorded: true,
      });
    expect(pastRes.status).toBe(201);
    const midAcc = await BankAccount.findById(bankAccountId);
    expect(midAcc?.currentBalance).toBe(startBal);

    // Editing amount of Past-Recorded transaction must NOT affect bank balance
    const editPast = await request(app)
      .patch(`/api/v1/transactions/${pastRes.body.data.id}`)
      .set('Cookie', userCookie)
      .send({ amount: 500 });
    expect(editPast.status).toBe(200);
    const afterAcc = await BankAccount.findById(bankAccountId);
    expect(afterAcc?.currentBalance).toBe(startBal);
  });
});
