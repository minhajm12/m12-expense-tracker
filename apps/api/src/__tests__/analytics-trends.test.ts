import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import {
  AccountType,
  PaymentChannel,
  PaymentMethod,
  RefundClassification,
  TransactionType,
} from '@finora/shared';

describe('Advanced Income, Expense & Category Wise Trend Analytics Suite', () => {
  let mongoServer: MongoMemoryServer;
  let cookieA: string;
  let cookieB: string;
  let bankAId: string;
  let cardAId: string;
  let foodCatId: string;
  let travelCatId: string;
  let customDisabledCatId: string;
  let salaryCatId: string;
  let freelanceCatId: string;
  let refundExpId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // Register User A & User B (multi-user isolation)
    const regA = await request(app).post('/api/v1/auth/register').send({
      email: 'trends.a@finora.test',
      password: 'Password123!',
      fullName: 'Trends User A',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regA.status).toBe(201);
    cookieA = Array.isArray(regA.headers['set-cookie']) ? regA.headers['set-cookie'][0] : regA.headers['set-cookie'];

    const regB = await request(app).post('/api/v1/auth/register').send({
      email: 'trends.b@finora.test',
      password: 'Password123!',
      fullName: 'Trends User B',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regB.status).toBe(201);
    cookieB = Array.isArray(regB.headers['set-cookie']) ? regB.headers['set-cookie'][0] : regB.headers['set-cookie'];

    // Create Bank & Credit Card for User A
    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookieA)
      .send({
        accountName: 'HDFC Main',
        bankName: 'HDFC',
        accountType: AccountType.SAVINGS,
        openingBalance: 200000,
        openingBalanceDate: '2024-01-01',
        currency: 'INR',
      });
    expect(accRes.status).toBe(201);
    bankAId = accRes.body.data.id;

    const cardRes = await request(app)
      .post('/api/v1/credit-cards')
      .set('Cookie', cookieA)
      .send({
        cardNickname: 'Axis Ace',
        issuingBank: 'Axis',
        network: 'visa',
        creditLimit: 100000,
        billingCycleClosingDay: 15,
        gracePeriodDays: 15,
      });
    expect(cardRes.status).toBe(201);
    cardAId = cardRes.body.data.id;

    // Fetch categories & create a custom category that we will later disable
    const catsRes = await request(app).get('/api/v1/categories').set('Cookie', cookieA);
    expect(catsRes.status).toBe(200);
    const allCats = catsRes.body.data as any[];
    foodCatId = allCats.find((c) => c.type === 'expense' && c.name === 'Food').id;
    travelCatId = allCats.find((c) => c.type === 'expense' && c.name === 'Travel').id;
    salaryCatId = allCats.find((c) => c.type === 'income' && c.name === 'Salary').id;
    freelanceCatId = allCats.find((c) => c.type === 'income' && c.name === 'Freelance income').id;

    const customCatRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', cookieA)
      .send({ name: 'Legacy Hobby', type: 'expense' });
    expect(customCatRes.status).toBe(201);
    customDisabledCatId = customCatRes.body.data.id;

    // User A Income (2025 & 2026)
    const postTx = async (cookie: string, body: Record<string, any>) => {
      const r = await request(app).post('/api/v1/transactions').set('Cookie', cookie).send(body);
      expect(r.status).toBe(201);
      return r.body.data;
    };

    // 2025 Income
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Dec 2025 Salary',
      amount: 40000,
      currency: 'INR',
      date: '2025-12-01',
      category: 'Salary',
      categoryId: salaryCatId,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });

    // 2026 Income: Jan Salary 50,000, Jan Freelance 10,000, Mar Salary 55,000
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Jan 2026 Salary',
      amount: 50000,
      currency: 'INR',
      date: '2026-01-05',
      category: 'Salary',
      categoryId: salaryCatId,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Jan 2026 Freelance',
      amount: 10000,
      currency: 'INR',
      date: '2026-01-20',
      category: 'Freelance income',
      categoryId: freelanceCatId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Mar 2026 Salary',
      amount: 55000,
      currency: 'INR',
      date: '2026-03-01',
      category: 'Salary',
      categoryId: salaryCatId,
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });

    // User A Expenses (2025 & 2026) + Credit card purchase + Linked refund + Credit card repayment (must NOT double count!)
    await postTx(cookieA, {
      type: TransactionType.EXPENSE,
      title: 'Dec 2025 Travel',
      amount: 6000,
      currency: 'INR',
      date: '2025-12-15',
      category: 'Travel',
      categoryId: travelCatId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });

    const foodExpJan = await postTx(cookieA, {
      type: TransactionType.EXPENSE,
      title: 'Jan Food Purchase',
      amount: 5000,
      currency: 'INR',
      date: '2026-01-10',
      category: 'Food',
      categoryId: foodCatId,
      paymentMethod: PaymentMethod.CREDIT_CARD,
      paymentChannel: PaymentChannel.ONLINE,
      creditCardId: cardAId,
    });
    refundExpId = foodExpJan.id;

    // Linked refund of ₹1,500 against Jan Food Purchase -> Net Food = ₹3,500!
    // Must reduce Food net spending AND NOT inflate personal income!
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Refund for Jan Food',
      amount: 1500,
      currency: 'INR',
      date: '2026-01-14',
      category: 'Refunds received',
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
      originalExpenseId: refundExpId,
      refundClassification: RefundClassification.LINKED_REFUND,
    });

    // Unlinked refund of ₹400 -> must NOT be counted as personal income or deducted from a random category
    await postTx(cookieA, {
      type: TransactionType.INCOME,
      title: 'Misc Unlinked Cashback Refund',
      amount: 400,
      currency: 'INR',
      date: '2026-01-18',
      category: 'Refunds received',
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
      refundClassification: RefundClassification.UNLINKED_REFUND,
    });

    // Credit card repayment of ₹5,000 -> must NEVER be counted as an expense!
    const repayRes = await request(app)
      .post('/api/v1/credit-cards/repayment')
      .set('Cookie', cookieA)
      .send({
        creditCardId: cardAId,
        sourceAccountId: bankAId,
        amount: 3500,
        date: '2026-01-25',
        idempotencyKey: 'repay-trends-001',
      });
    expect(repayRes.status).toBe(201);

    // Custom hobby expense, then disable category -> history must stay under Legacy Hobby (isEnabled: false)
    await postTx(cookieA, {
      type: TransactionType.EXPENSE,
      title: 'Painting supplies',
      amount: 2000,
      currency: 'INR',
      date: '2026-02-12',
      category: 'Legacy Hobby',
      categoryId: customDisabledCatId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    const disableRes = await request(app)
      .patch(`/api/v1/categories/${customDisabledCatId}`)
      .set('Cookie', cookieA)
      .send({ isEnabled: false });
    expect(disableRes.status).toBe(200);

    // Leap day / boundary expense in 2024
    await postTx(cookieA, {
      type: TransactionType.EXPENSE,
      title: 'Leap Day Travel',
      amount: 1200,
      currency: 'INR',
      date: '2024-02-29',
      category: 'Travel',
      categoryId: travelCatId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });

    // Deleted category test -> transactions must roll over to Uncategorized
    const delCatRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', cookieA)
      .send({ name: 'Temp Deleted Cat', type: 'expense' });
    expect(delCatRes.status).toBe(201);
    const tempCatId = delCatRes.body.data.id;
    await postTx(cookieA, {
      type: TransactionType.EXPENSE,
      title: 'Deleted Cat Expense',
      amount: 800,
      currency: 'INR',
      date: '2026-03-08',
      category: 'Temp Deleted Cat',
      categoryId: tempCatId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    const deleteCat = await request(app)
      .delete(`/api/v1/categories/${tempCatId}`)
      .set('Cookie', cookieA);
    expect(deleteCat.status).toBe(200);

    // User B data (must NEVER leak into User A charts!)
    const accB = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookieB)
      .send({
        accountName: 'User B Bank',
        bankName: 'SBI',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
        openingBalanceDate: '2024-01-01',
        currency: 'INR',
      });
    await postTx(cookieB, {
      type: TransactionType.EXPENSE,
      title: 'User B Huge Spend',
      amount: 99999,
      currency: 'INR',
      date: '2026-01-15',
      category: 'Food',
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: accB.body.data.id,
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Income Trends (Year mode): returns 12 zero-filled monthly points, excludes refunds, compares previous year, reconciles with Main Reports', async () => {
    const res = await request(app)
      .get('/api/v1/reports/income-trends?mode=year&year=2026&compareYear=2025')
      .set('Cookie', cookieA);
    expect(res.status).toBe(200);

    const data = res.body.data;
    expect(data.series).toHaveLength(12);
    expect(data.series[0]).toMatchObject({ key: '2026-01', label: 'Jan', total: 60000 }); // 50k + 10k, excludes 1500+400 refunds!
    expect(data.series[1]).toMatchObject({ key: '2026-02', label: 'Feb', total: 0 });
    expect(data.series[2]).toMatchObject({ key: '2026-03', label: 'Mar', total: 55000 });
    expect(data.series[11]).toMatchObject({ key: '2026-12', label: 'Dec', total: 0, comparisonTotal: 40000 });

    expect(data.summary.total).toBe(115000);
    expect(data.summary.refunds).toBe(1900); // 1500 + 400 tracked separately
    expect(data.summary.comparisonTotal).toBe(40000);
    expect(data.summary.averagePerMonth).toBeCloseTo(115000 / 12, 1);

    // Reconcile with existing income-summary for 2026-01
    const sumJan = await request(app)
      .get('/api/v1/reports/income-summary?month=2026-01')
      .set('Cookie', cookieA);
    expect(sumJan.status).toBe(200);
    expect(sumJan.body.data.allIncomeTotal - (sumJan.body.data.totalRefundsReceived || 0)).toBe(60000);
  });

  it('2. Income Trends (Month & Custom & Category Isolation): daily breakdown & rejects startDate > endDate', async () => {
    const monthRes = await request(app)
      .get('/api/v1/reports/income-trends?mode=month&month=2026-01')
      .set('Cookie', cookieA);
    expect(monthRes.status).toBe(200);
    expect(monthRes.body.data.granularity).toBe('day');
    expect(monthRes.body.data.series).toHaveLength(31);
    expect(monthRes.body.data.series.find((p: any) => p.key === '2026-01-05').total).toBe(50000);
    expect(monthRes.body.data.series.find((p: any) => p.key === '2026-01-20').total).toBe(10000);

    // Filter single category (Freelance)
    const catRes = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&category=${freelanceCatId}`)
      .set('Cookie', cookieA);
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.summary.total).toBe(10000);
    expect(catRes.body.data.summary.transactionCount).toBe(1);

    // Custom date range excludes out-of-range
    const customRes = await request(app)
      .get('/api/v1/reports/income-trends?mode=custom&startDate=2026-01-10&endDate=2026-01-31')
      .set('Cookie', cookieA);
    expect(customRes.status).toBe(200);
    expect(customRes.body.data.summary.total).toBe(10000);

    // Invalid date range rejected
    const badRes = await request(app)
      .get('/api/v1/reports/income-trends?mode=custom&startDate=2026-05-01&endDate=2026-01-01')
      .set('Cookie', cookieA);
    expect(badRes.status).toBe(400);
  });

  it('3. Expense Trends: preserves linked refunds (gross vs net), excludes credit card repayments, enforces multi-user isolation, reconciles with expenses-summary', async () => {
    const res = await request(app)
      .get('/api/v1/reports/expense-trends?mode=year&year=2026&compareYear=2025')
      .set('Cookie', cookieA);
    expect(res.status).toBe(200);

    const data = res.body.data;
    expect(data.series).toHaveLength(12);
    // Jan: 5000 gross Food - 1500 linked refund = 3500 net; CC repayment 5000 excluded; User B 99999 excluded!
    expect(data.series[0]).toMatchObject({ key: '2026-01', total: 3500, gross: 5000, refunds: 1500 });
    expect(data.series[1]).toMatchObject({ key: '2026-02', total: 2000, gross: 2000, refunds: 0 });
    expect(data.series[2]).toMatchObject({ key: '2026-03', total: 800, gross: 800, refunds: 0 });
    expect(data.series[11].comparisonTotal).toBe(6000);

    expect(data.summary.gross).toBe(7800);
    expect(data.summary.refunds).toBe(1500);
    expect(data.summary.total).toBe(6300);
    expect(data.summary.unlinkedRefunds).toBe(400);

    // Exact reconciliation with existing /api/v1/reports/expenses-summary
    const expSumJan = await request(app)
      .get('/api/v1/reports/expenses-summary?month=2026-01')
      .set('Cookie', cookieA);
    expect(expSumJan.status).toBe(200);
    expect(expSumJan.body.data.grossExpenses).toBe(5000);
    expect(expSumJan.body.data.linkedRefunds).toBe(1500);
    expect(expSumJan.body.data.totalExpenses).toBe(3500);
  });

  it('4. Category Wise Trends: handles disabled categories, deleted -> Uncategorized, All Time spanning multiple years, and leap day 2024-02-29', async () => {
    // Disabled category history remains intact
    const disabledRes = await request(app)
      .get(`/api/v1/reports/category-trends?type=expense&mode=year&year=2026&category=${customDisabledCatId}`)
      .set('Cookie', cookieA);
    expect(disabledRes.status).toBe(200);
    expect(disabledRes.body.data.summary.total).toBe(2000);
    expect(disabledRes.body.data.categories[0].isEnabled).toBe(false);

    // Deleted category rolled over to Uncategorized
    const uncatRes = await request(app)
      .get('/api/v1/reports/category-trends?type=expense&mode=year&year=2026&category=uncategorized')
      .set('Cookie', cookieA);
    expect(uncatRes.status).toBe(200);
    expect(uncatRes.body.data.summary.total).toBe(800);
    expect(uncatRes.body.data.selectedCategory.name).toBe('Uncategorized');

    // All Time spans 2024-02 through 2026-03 (<= 36 months -> monthly granularity)
    const allRes = await request(app)
      .get('/api/v1/reports/category-trends?type=expense&mode=all')
      .set('Cookie', cookieA);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.granularity).toBe('month');
    // 2024 (1200) + 2025 (6000) + 2026 (6300) = 13,500
    expect(allRes.body.data.summary.total).toBe(13500);

    // Reconcile with /api/v1/categories/analytics?type=expense (all-time)
    const catAnalytics = await request(app)
      .get('/api/v1/categories/analytics?type=expense')
      .set('Cookie', cookieA);
    expect(catAnalytics.status).toBe(200);
    expect(catAnalytics.body.data.totalAmount).toBe(13500);

    // Leap day custom range
    const leapRes = await request(app)
      .get('/api/v1/reports/category-trends?type=expense&mode=custom&startDate=2024-02-28&endDate=2024-03-01')
      .set('Cookie', cookieA);
    expect(leapRes.status).toBe(200);
    expect(leapRes.body.data.series.find((p: any) => p.key === '2024-02-29').total).toBe(1200);
  });

  it('5. Reflects add -> edit -> delete mutations immediately in Income, Expense & Category Wise trend analytics', async () => {
    // Add Income
    const addInc = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', cookieA)
      .send({
        type: TransactionType.INCOME,
        title: 'Bonus Check',
        amount: 7500,
        currency: 'INR',
        date: '2026-04-10',
        category: 'Salary',
        categoryId: salaryCatId,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAId,
      });
    expect(addInc.status).toBe(201);
    const incId = addInc.body.data.id;

    let incTrend = await request(app).get('/api/v1/reports/income-trends?mode=year&year=2026').set('Cookie', cookieA);
    expect(incTrend.body.data.series[3].total).toBe(7500);

    // Edit Income
    await request(app).patch(`/api/v1/transactions/${incId}`).set('Cookie', cookieA).send({ amount: 9000 });
    incTrend = await request(app).get('/api/v1/reports/income-trends?mode=year&year=2026').set('Cookie', cookieA);
    expect(incTrend.body.data.series[3].total).toBe(9000);

    // Delete Income
    await request(app).delete(`/api/v1/transactions/${incId}`).set('Cookie', cookieA);
    incTrend = await request(app).get('/api/v1/reports/income-trends?mode=year&year=2026').set('Cookie', cookieA);
    expect(incTrend.body.data.series[3].total).toBe(0);

    // Add -> Edit -> Delete Expense
    const addExp = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', cookieA)
      .send({
        type: TransactionType.EXPENSE,
        title: 'April Dinner',
        amount: 1200,
        currency: 'INR',
        date: '2026-04-12',
        category: 'Food',
        categoryId: foodCatId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAId,
      });
    expect(addExp.status).toBe(201);
    const expId = addExp.body.data.id;

    let catTrend = await request(app)
      .get(`/api/v1/reports/category-trends?type=expense&mode=year&year=2026&category=${foodCatId}`)
      .set('Cookie', cookieA);
    expect(catTrend.body.data.series[3].total).toBe(1200);

    await request(app).patch(`/api/v1/transactions/${expId}`).set('Cookie', cookieA).send({ amount: 1800 });
    catTrend = await request(app)
      .get(`/api/v1/reports/category-trends?type=expense&mode=year&year=2026&category=${foodCatId}`)
      .set('Cookie', cookieA);
    expect(catTrend.body.data.series[3].total).toBe(1800);

    await request(app).delete(`/api/v1/transactions/${expId}`).set('Cookie', cookieA);
    catTrend = await request(app)
      .get(`/api/v1/reports/category-trends?type=expense&mode=year&year=2026&category=${foodCatId}`)
      .set('Cookie', cookieA);
    expect(catTrend.body.data.series[3].total).toBe(0);
  });

  it('6. Server-side aggregation performance & compact payload check (300 historical docs across 24 months)', async () => {
    const { Transaction } = await import('../models/Transaction');
    const mongoose = await import('mongoose');
    const userDoc = await (await import('../models/User')).User.findOne({ email: 'trends.a@finora.test' });
    const bulkDocs = [];
    for (let i = 0; i < 300; i++) {
      const m = (i % 12) + 1;
      const y = i % 2 === 0 ? 2022 : 2023;
      const d = (i % 27) + 1;
      bulkDocs.push({
        userId: userDoc!._id,
        type: i % 5 === 0 ? TransactionType.INCOME : TransactionType.EXPENSE,
        title: `Perf Tx ${i}`,
        amount: 250 + (i % 50) * 10,
        currency: 'INR',
        date: new Date(Date.UTC(y, m - 1, d, 12, 0, 0)),
        category: i % 5 === 0 ? 'Salary' : i % 2 === 0 ? 'Food' : 'Travel',
        categoryId: new mongoose.Types.ObjectId(i % 5 === 0 ? salaryCatId : i % 2 === 0 ? foodCatId : travelCatId),
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        status: 'completed',
      });
    }
    await Transaction.insertMany(bulkDocs);

    const t0 = performance.now();
    const incRes = await request(app).get('/api/v1/reports/income-trends?mode=all').set('Cookie', cookieA);
    const t1 = performance.now();
    const expRes = await request(app).get('/api/v1/reports/expense-trends?mode=year&year=2023').set('Cookie', cookieA);
    const t2 = performance.now();
    const cwRes = await request(app).get('/api/v1/reports/category-trends?type=expense&mode=all').set('Cookie', cookieA);
    const t3 = performance.now();

    expect(incRes.status).toBe(200);
    expect(expRes.status).toBe(200);
    expect(cwRes.status).toBe(200);

    const incBytes = Buffer.byteLength(JSON.stringify(incRes.body), 'utf8');
    const expBytes = Buffer.byteLength(JSON.stringify(expRes.body), 'utf8');
    const cwBytes = Buffer.byteLength(JSON.stringify(cwRes.body), 'utf8');

    console.log(
      `[Perf] income-trends(all): ${(t1 - t0).toFixed(1)}ms, ${(incBytes / 1024).toFixed(2)}KB | ` +
        `expense-trends(2023): ${(t2 - t1).toFixed(1)}ms, ${(expBytes / 1024).toFixed(2)}KB | ` +
        `category-trends(all): ${(t3 - t2).toFixed(1)}ms, ${(cwBytes / 1024).toFixed(2)}KB`
    );

    // Compact aggregated payload — zero raw transactions returned
    expect(incRes.body.data.allTransactions).toBeUndefined();
    expect(expBytes).toBeLessThan(20 * 1024);
    expect(cwBytes).toBeLessThan(40 * 1024);
  });
});
