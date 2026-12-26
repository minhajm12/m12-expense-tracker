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

describe('Multi-Category Trend Analytics (Category Wise, Income & Expense Trends)', () => {
  let mongoServer: MongoMemoryServer;
  let tokenA = '';
  let tokenB = '';
  let bankAId = '';
  let cardAId = '';
  let salaryId = '';
  let freelanceId = '';
  let otherIncId = '';
  let investmentsIncId = '';
  let disabledIncId = '';
  let foodId = '';
  let transportId = '';
  let shoppingId = '';
  let userBFoodId = '';
  let extraExpenseIds: string[] = [];

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const regA = await request(app).post('/api/v1/auth/register').send({
      email: 'multicat.a@m12.test',
      password: 'Password123!',
      fullName: 'MultiCat User A',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regA.status).toBe(201);
    tokenA = regA.body.data.token;

    const regB = await request(app).post('/api/v1/auth/register').send({
      email: 'multicat.b@m12.test',
      password: 'Password123!',
      fullName: 'MultiCat User B',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regB.status).toBe(201);
    tokenB = regB.body.data.token;

    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountName: 'SBI Primary',
        bankName: 'SBI',
        accountType: AccountType.SAVINGS,
        openingBalance: 500000,
        openingBalanceDate: '2025-01-01',
        currency: 'INR',
      });
    bankAId = accRes.body.data.id || accRes.body.data._id;

    const cardRes = await request(app)
      .post('/api/v1/credit-cards')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        cardNickname: 'HDFC Regalia',
        issuingBank: 'HDFC',
        network: 'visa',
        creditLimit: 200000,
        billingCycleClosingDay: 10,
        gracePeriodDays: 18,
      });
    expect(cardRes.status).toBe(201);
    cardAId = cardRes.body.data.id || cardRes.body.data._id;

    const catResA = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${tokenA}`);
    const catsA: any[] = catResA.body.data;
    const findCat = (type: string, name: string) =>
      catsA.find((c) => c.type === type && c.name.toLowerCase() === name.toLowerCase());

    salaryId = findCat('income', 'Salary')?.id;
    freelanceId = findCat('income', 'Freelance income')?.id;
    otherIncId = findCat('income', 'Other income')?.id;
    investmentsIncId = findCat('income', 'Investments')?.id;
    foodId = findCat('expense', 'Food')?.id || findCat('expense', 'Food & Dining')?.id;
    transportId = findCat('expense', 'Travel')?.id || findCat('expense', 'Transportation')?.id;
    shoppingId = findCat('expense', 'Shopping')?.id;
    expect(salaryId).toBeTruthy();
    expect(freelanceId).toBeTruthy();
    expect(otherIncId).toBeTruthy();
    expect(foodId).toBeTruthy();
    expect(transportId).toBeTruthy();
    expect(shoppingId).toBeTruthy();

    // Create a custom disabled historical income category
    const disRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Legacy Bonus', type: 'income', icon: 'Gift', color: '#a855f7' });
    disabledIncId = disRes.body.data.id || disRes.body.data._id;

    // Create User B's category for isolation testing
    const catResB = await request(app)
      .get('/api/v1/categories')
      .set('Authorization', `Bearer ${tokenB}`);
    userBFoodId = catResB.body.data.find((c: any) => c.type === 'expense')?.id;

    // Seed 2026 + 2025 Income transactions
    const createTx = (body: any) =>
      request(app)
        .post('/api/v1/transactions')
        .set('Authorization', `Bearer ${tokenA}`)
        .send(body);

    const incData = [
      { title: 'Jan Salary', amount: 50000, date: '2026-01-05', category: 'Salary', categoryId: salaryId },
      { title: 'Feb Salary', amount: 50000, date: '2026-02-05', category: 'Salary', categoryId: salaryId },
      { title: 'Jan Freelance', amount: 18000, date: '2026-01-12', category: 'Freelance income', categoryId: freelanceId },
      { title: 'Other Bonus', amount: 7000, date: '2026-01-22', category: 'Other income', categoryId: otherIncId },
      { title: 'Legacy 2026', amount: 4000, date: '2026-03-10', category: 'Legacy Bonus', categoryId: disabledIncId },
      // Previous year (2025)
      { title: '2025 Salary', amount: 40000, date: '2025-01-05', category: 'Salary', categoryId: salaryId },
      { title: '2025 Freelance', amount: 12000, date: '2025-02-10', category: 'Freelance income', categoryId: freelanceId },
      { title: '2025 Other', amount: 9000, date: '2025-02-15', category: 'Other income', categoryId: otherIncId },
    ];
    for (const row of incData) {
      const r = await createTx({
        type: TransactionType.INCOME,
        ...row,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAId,
      });
      expect(r.status).toBe(201);
    }

    // Disable Legacy Bonus AFTER recording its historical transaction
    const toggleRes = await request(app)
      .patch(`/api/v1/categories/${disabledIncId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ isEnabled: false });
    expect(toggleRes.status).toBe(200);

    // Seed Expense transactions including linked refund & unlinked refund & CC repayment
    const foodCatName = findCat('expense', 'Food')?.name || 'Food';
    const transportCatName = findCat('expense', 'Travel')?.name || 'Transportation';
    const foodExp = await createTx({
      type: TransactionType.EXPENSE,
      title: 'Team Dinner',
      amount: 5000,
      date: '2026-01-14',
      category: foodCatName,
      categoryId: foodId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    expect(foodExp.status).toBe(201);

    // Linked refund (-1500) reducing Food net to 3500
    const linkedRef = await createTx({
      type: TransactionType.INCOME,
      title: 'Dinner Refund',
      amount: 1500,
      date: '2026-01-16',
      category: 'Refunds received',
      refundClassification: RefundClassification.LINKED_REFUND,
      originalExpenseId: foodExp.body.data.id || foodExp.body.data._id,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    expect(linkedRef.status).toBe(201);

    // Unlinked refund (should appear only on All Categories, NOT attributed to filtered categories)
    const unlinkedRef = await createTx({
      type: TransactionType.INCOME,
      title: 'Unlinked Cashback',
      amount: 600,
      date: '2026-01-18',
      category: 'Refunds received',
      refundClassification: RefundClassification.UNLINKED_REFUND,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    expect(unlinkedRef.status).toBe(201);

    const transExp = await createTx({
      type: TransactionType.EXPENSE,
      title: 'Cab Pass',
      amount: 2000,
      date: '2026-01-20',
      category: transportCatName,
      categoryId: transportId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    expect(transExp.status).toBe(201);

    const shopExp = await createTx({
      type: TransactionType.EXPENSE,
      title: 'Shoes',
      amount: 8000,
      date: '2026-02-01',
      category: 'Shopping',
      categoryId: shoppingId,
      paymentMethod: PaymentMethod.CREDIT_CARD,
      paymentChannel: PaymentChannel.ONLINE,
      creditCardId: cardAId,
    });
    expect(shopExp.status).toBe(201);

    // Previous year expenses for compareYear
    await createTx({
      type: TransactionType.EXPENSE,
      title: '2025 Lunch',
      amount: 3000,
      date: '2025-01-10',
      category: foodCatName,
      categoryId: foodId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });
    await createTx({
      type: TransactionType.EXPENSE,
      title: '2025 Shopping',
      amount: 9000,
      date: '2025-01-15',
      category: 'Shopping',
      categoryId: shoppingId,
      paymentMethod: PaymentMethod.UPI,
      paymentChannel: PaymentChannel.ONLINE,
      accountId: bankAId,
    });

    // Seed 7 custom expense categories to verify limit=6 doesn't truncate explicit selections
    for (let i = 1; i <= 7; i++) {
      const c = await request(app)
        .post('/api/v1/categories')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: `MultiSeries ${i}`, type: 'expense', icon: 'Tag', color: '#3b82f6' });
      const cid = c.body.data.id || c.body.data._id;
      extraExpenseIds.push(cid);
      await createTx({
        type: TransactionType.EXPENSE,
        title: `MS Tx ${i}`,
        amount: 100 * i,
        date: '2026-04-01',
        category: `MultiSeries ${i}`,
        categoryId: cid,
        paymentMethod: PaymentMethod.CASH,
        paymentChannel: PaymentChannel.OFFLINE,
      });
    }
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  it('filters Income Trends by multiple categories, preserves compareYear parity, and is order-invariant', async () => {
    // 2026: Salary (100000) + Freelance (18000) = 118000 (excludes Other 7000, Legacy 4000, refunds!)
    // 2025: Salary (40000) + Freelance (12000) = 52000 (excludes Other 9000!)
    const resAB = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&compareYear=2025&categories=${salaryId},${freelanceId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resAB.status).toBe(200);
    const dAB = resAB.body.data;
    expect(dAB.summary.total).toBe(118000);
    expect(dAB.summary.transactionCount).toBe(3);
    expect(dAB.summary.comparisonTotal).toBe(52000);
    expect(dAB.selectedCategory).toBeNull();
    expect(dAB.selectedCategories.length).toBe(2);
    expect(dAB.series[0].total).toBe(68000); // Jan: 50k + 18k
    expect(dAB.series[1].total).toBe(50000); // Feb: 50k
    expect(dAB.series[2].total).toBe(0); // Mar: Legacy Bonus excluded!
    expect(dAB.series[0].comparisonTotal).toBe(40000);
    expect(dAB.series[1].comparisonTotal).toBe(12000);

    // Order invariance: B,A yields identical results and sorted selectedCategories
    const resBA = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&compareYear=2025&categories=${freelanceId},${salaryId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resBA.status).toBe(200);
    expect(resBA.body.data.summary).toEqual(dAB.summary);
    expect(resBA.body.data.selectedCategories).toEqual(dAB.selectedCategories);

    // Repeated query param + legacy categoryIds alias both work
    const resRep = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&categories=${salaryId}&categories=${freelanceId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resRep.status).toBe(200);
    expect(resRep.body.data.summary.total).toBe(118000);

    const resAlias = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&categoryIds=${salaryId},${freelanceId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resAlias.status).toBe(200);
    expect(resAlias.body.data.summary.total).toBe(118000);

    // Single category preserves backward-compatible selectedCategory field
    const resSingle = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&categories=${freelanceId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resSingle.body.data.selectedCategory).toEqual({ id: freelanceId, name: 'Freelance income' });
    expect(resSingle.body.data.summary.total).toBe(18000);

    // Empty / Clear Filter returns ALL categories (100k + 18k + 7k + 4k = 129k)
    const resAll = await request(app)
      .get('/api/v1/reports/income-trends?mode=year&year=2026')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(resAll.body.data.summary.total).toBe(129000);
    expect(resAll.body.data.selectedCategories).toEqual([]);
  });

  it('filters Expense Trends by multiple categories preserving linked refunds and excluding unlinked refunds & unselected categories', async () => {
    // Food (5000 gross - 1500 linked refund = 3500 net) + Transport (2000 net) = 5500 net (excludes Shopping 8000 & unlinked 600!)
    // 2025 compare: Food (3000) + Transport (0) = 3000 (excludes 2025 Shopping 9000!)
    const res = await request(app)
      .get(`/api/v1/reports/expense-trends?mode=year&year=2026&compareYear=2025&categories=${foodId},${transportId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.summary.gross).toBe(7000);
    expect(d.summary.refunds).toBe(1500);
    expect(d.summary.unlinkedRefunds).toBe(0);
    expect(d.summary.total).toBe(5500);
    expect(d.summary.transactionCount).toBe(2);
    expect(d.summary.comparisonTotal).toBe(3000);
    expect(d.series[0]).toMatchObject({ total: 5500, gross: 7000, refunds: 1500, comparisonTotal: 3000 });
    expect(d.series[1].total).toBe(0); // Shopping excluded
  });

  it('supports Category Wise multi-category across all time modes, disabled categories, zero-data categories, and >6 explicit selections', async () => {
    // All Time: Salary (140k) + Legacy Bonus disabled (4k) = 144k
    const allRes = await request(app)
      .get(`/api/v1/reports/category-trends?type=income&mode=all&categories=${salaryId},${disabledIncId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.summary.total).toBe(144000);
    const disabledOpt = allRes.body.data.allCategoryOptions.find((o: any) => o.id === disabledIncId);
    expect(disabledOpt).toMatchObject({ isEnabled: false, hasData: true });

    // Month mode: 2026-01 Salary (50k) + Freelance (18k) = 68k
    const monthRes = await request(app)
      .get(`/api/v1/reports/category-trends?type=income&mode=month&month=2026-01&categories=${salaryId},${freelanceId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(monthRes.status).toBe(200);
    expect(monthRes.body.data.granularity).toBe('day');
    expect(monthRes.body.data.summary.total).toBe(68000);

    // Zero-transaction category (Investments) returns 0, NOT All Categories!
    const zeroRes = await request(app)
      .get(`/api/v1/reports/category-trends?type=income&mode=year&year=2026&categories=${investmentsIncId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(zeroRes.status).toBe(200);
    expect(zeroRes.body.data.summary.total).toBe(0);
    expect(zeroRes.body.data.summary.transactionCount).toBe(0);
    expect(zeroRes.body.data.selectedCategories).toEqual([{ id: investmentsIncId, name: 'Investments' }]);

    // >6 explicitly selected categories are NOT truncated by limit=6
    const sevenRes = await request(app)
      .get(`/api/v1/reports/category-trends?type=expense&mode=year&year=2026&limit=6&categories=${extraExpenseIds.join(',')}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(sevenRes.status).toBe(200);
    expect(sevenRes.body.data.categories.length).toBe(7);
    expect(sevenRes.body.data.summary.total).toBe(2800); // 100+200+...+700
  });

  it('rejects cross-user and opposite-type category IDs and safely handles unknown legacy names', async () => {
    // Foreign user category ID -> 400
    const foreignRes = await request(app)
      .get(`/api/v1/reports/expense-trends?mode=year&year=2026&categories=${userBFoodId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(foreignRes.status).toBe(400);
    expect(foreignRes.body.error.code).toBe('INVALID_CATEGORY_FILTER');

    // Opposite transaction type (expense category ID on income endpoint) -> 400
    const wrongTypeRes = await request(app)
      .get(`/api/v1/reports/income-trends?mode=year&year=2026&categories=${foodId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(wrongTypeRes.status).toBe(400);
    expect(wrongTypeRes.body.error.code).toBe('INVALID_CATEGORY_FILTER');

    // Unknown legacy category name -> safe 200 with zero total
    const unknownRes = await request(app)
      .get('/api/v1/reports/income-trends?mode=year&year=2026&categories=DeletedLegacyCategory')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.summary.total).toBe(0);
  });
});
