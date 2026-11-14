import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { Transaction } from '../models/Transaction';
import { Investment } from '../models/Investment';
import { InvestmentContribution } from '../models/InvestmentContribution';
import { TodoList } from '../models/TodoList';
import { TodoTask } from '../models/TodoTask';
import { User } from '../models/User';
import {
  AccountType,
  TransactionType,
  TransactionStatus,
  PaymentMethod,
  InvestmentType,
  InvestmentStatus,
  InvestmentContributionStatus,
} from '@finora/shared';

describe('M12 Expense Tracker: Grocery List, Active Expense Categories & Investment Fixes', () => {
  let mongoServer: MongoMemoryServer;
  let user1Cookie: string;
  let user1Id: string;
  let user2Cookie: string;
  let user2Id: string;
  let bankAccount1Id: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register User 1
    const res1 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'user1.grocery@finora.test',
        password: 'Password123!',
        fullName: 'User One',
        currency: 'INR',
      });
    user1Cookie = Array.isArray(res1.headers['set-cookie'])
      ? res1.headers['set-cookie'][0]
      : res1.headers['set-cookie'];
    user1Id = res1.body.data.user.id;

    // Register User 2
    const res2 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'user2.grocery@finora.test',
        password: 'Password123!',
        fullName: 'User Two',
        currency: 'INR',
      });
    user2Cookie = Array.isArray(res2.headers['set-cookie'])
      ? res2.headers['set-cookie'][0]
      : res2.headers['set-cookie'];
    user2Id = res2.body.data.user.id;

    // Create Bank Account for User 1
    const acc1 = await BankAccount.create({
      userId: user1Id,
      accountName: 'Primary Savings',
      bankName: 'HDFC Bank',
      accountType: AccountType.SAVINGS,
      openingBalance: 100000,
      openingBalanceDate: new Date(),
      currentBalance: 100000,
    });
    bankAccount1Id = acc1._id.toString();
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  // ========================================================
  // 1. GROCERY LIST TESTS
  // ========================================================
  describe('Task 1: Standalone Grocery List Module', () => {
    let milkItemId: string;
    let breadItemId: string;

    it('1.1 GET /grocery returns initial empty list and creates user grocery list', async () => {
      const res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.totalCount).toBe(0);
      expect(res.body.data.list.name).toBe('Grocery List');
    });

    it('1.2 POST /grocery/items creates grocery items with name and optional quantity', async () => {
      const res1 = await request(app)
        .post('/api/v1/todo/grocery/items')
        .set('Cookie', user1Cookie)
        .send({ name: 'Milk', quantity: '2 Litres' });

      expect(res1.status).toBe(201);
      expect(res1.body.success).toBe(true);
      expect(res1.body.data.name).toBe('Milk');
      expect(res1.body.data.quantity).toBe('2 Litres');
      expect(res1.body.data.isPurchased).toBe(false);
      milkItemId = res1.body.data.id;

      const res2 = await request(app)
        .post('/api/v1/todo/grocery/items')
        .set('Cookie', user1Cookie)
        .send({ name: 'Bread' });

      expect(res2.status).toBe(201);
      expect(res2.body.data.name).toBe('Bread');
      expect(res2.body.data.quantity).toBeUndefined();
      breadItemId = res2.body.data.id;
    });

    it('1.3 GET /grocery retrieves added items with pending/purchased counts', async () => {
      const res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(2);
      expect(res.body.data.totalCount).toBe(2);
      expect(res.body.data.pendingCount).toBe(2);
      expect(res.body.data.purchasedCount).toBe(0);
    });

    it('1.4 PATCH /grocery/items/:id/toggle marks item as purchased (remains in list)', async () => {
      const res = await request(app)
        .patch(`/api/v1/todo/grocery/items/${milkItemId}/toggle`)
        .set('Cookie', user1Cookie)
        .send({ isPurchased: true });

      expect(res.status).toBe(200);
      expect(res.body.data.isPurchased).toBe(true);
      expect(res.body.data.purchasedAt).not.toBeNull();

      // Check list again - item must still exist in list
      const listRes = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);

      expect(listRes.body.data.totalCount).toBe(2);
      expect(listRes.body.data.purchasedCount).toBe(1);
      expect(listRes.body.data.pendingCount).toBe(1);
      const milk = listRes.body.data.items.find((i: any) => i.id === milkItemId);
      expect(milk.isPurchased).toBe(true);
    });

    it('1.5 PATCH /grocery/items/:id/toggle can uncheck item back to pending', async () => {
      const res = await request(app)
        .patch(`/api/v1/todo/grocery/items/${milkItemId}/toggle`)
        .set('Cookie', user1Cookie)
        .send({ isPurchased: false });

      expect(res.status).toBe(200);
      expect(res.body.data.isPurchased).toBe(false);

      const listRes = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);

      expect(listRes.body.data.pendingCount).toBe(2);
      expect(listRes.body.data.purchasedCount).toBe(0);
    });

    it('1.6 User isolation: User 2 grocery list is completely isolated', async () => {
      // User 2 adds an item
      await request(app)
        .post('/api/v1/todo/grocery/items')
        .set('Cookie', user2Cookie)
        .send({ name: 'Apples', quantity: '1 kg' });

      // User 1 sees only their 2 items
      const user1Res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);
      expect(user1Res.body.data.totalCount).toBe(2);
      expect(user1Res.body.data.items.some((i: any) => i.name === 'Apples')).toBe(false);

      // User 2 sees only their 1 item
      const user2Res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user2Cookie);
      expect(user2Res.body.data.totalCount).toBe(1);
      expect(user2Res.body.data.items[0].name).toBe('Apples');
    });

    it('1.7 DELETE /grocery/clear clears all grocery items for user 1 without affecting user 2', async () => {
      const clearRes = await request(app)
        .delete('/api/v1/todo/grocery/clear')
        .set('Cookie', user1Cookie);

      expect(clearRes.status).toBe(200);

      const user1Res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user1Cookie);
      expect(user1Res.body.data.items).toEqual([]);
      expect(user1Res.body.data.totalCount).toBe(0);

      // User 2 still has Apples
      const user2Res = await request(app)
        .get('/api/v1/todo/grocery')
        .set('Cookie', user2Cookie);
      expect(user2Res.body.data.totalCount).toBe(1);
    });
  });

  // ========================================================
  // 2. EXPENSE ACTIVE CATEGORIES & ACTUAL EXPENSE
  // ========================================================
  describe('Task 2: Active Expense Categories & Actual Expense Reporting', () => {
    it('2.1 GET /api/v1/reports/expense-categories returns available categories', async () => {
      const res = await request(app)
        .get('/api/v1/reports/expense-categories')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.categories)).toBe(true);
      expect(res.body.data.categories.length).toBeGreaterThan(0);
    });

    it('2.2 PUT /api/v1/reports/expense-categories saves active categories in preferences', async () => {
      const chosenCategories = ['Food & Dining', 'Groceries', 'Fuel / Transport'];
      const res = await request(app)
        .put('/api/v1/reports/expense-categories')
        .set('Cookie', user1Cookie)
        .send({ categories: chosenCategories });

      expect(res.status).toBe(200);
      expect(res.body.data.configuredCategories).toEqual(chosenCategories);

      // Verify persisted in database
      const user = await User.findById(user1Id);
      expect(user?.preferences?.expenseCategories).toEqual(chosenCategories);
    });

    it('2.3 GET /api/v1/reports/expenses-summary calculates totalActualExpense and actualExpenseCategories', async () => {
      const targetMonth = '2026-11';

      // Expense in active category: Food & Dining ₹4,500
      await Transaction.create({
        userId: user1Id,
        title: 'Dinner with Team',
        amount: 4500,
        type: TransactionType.EXPENSE,
        category: 'Food & Dining',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: 'online',
        accountId: bankAccount1Id,
        date: new Date('2026-11-05T12:00:00.000Z'),
        status: TransactionStatus.COMPLETED,
      });

      // Expense in active category: Fuel / Transport ₹2,000
      await Transaction.create({
        userId: user1Id,
        title: 'Petrol Refill',
        amount: 2000,
        type: TransactionType.EXPENSE,
        category: 'Fuel / Transport',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: 'online',
        accountId: bankAccount1Id,
        date: new Date('2026-11-10T12:00:00.000Z'),
        status: TransactionStatus.COMPLETED,
      });

      // Expense in INACTIVE category: Entertainment ₹1,500
      await Transaction.create({
        userId: user1Id,
        title: 'Movie Tickets',
        amount: 1500,
        type: TransactionType.EXPENSE,
        category: 'Entertainment',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: 'online',
        accountId: bankAccount1Id,
        date: new Date('2026-11-12T12:00:00.000Z'),
        status: TransactionStatus.COMPLETED,
      });

      const res = await request(app)
        .get(`/api/v1/reports/expenses-summary?month=${targetMonth}`)
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const data = res.body.data;
      // Total expenses includes Entertainment: 4500 + 2000 + 1500 = 8000
      expect(data.totalExpenses).toBe(8000);

      // totalActualExpense includes ONLY active categories: Food (4500) + Fuel (2000) = 6500
      expect(data.totalActualExpense).toBe(6500);

      // With Task 10 improvements, zero-spend categories are hidden from actualExpenseCategories
      expect(data.actualExpenseCategories.length).toBe(2);

      const groceriesCat = data.actualExpenseCategories.find((c: any) => c.category === 'Groceries');
      expect(groceriesCat).toBeUndefined(); // Groceries had no spend this month, hidden from actualExpenseCategories

      const foodCat = data.actualExpenseCategories.find((c: any) => c.category === 'Food & Dining');
      expect(foodCat.amount).toBe(4500);
      expect(foodCat.transactionCount).toBe(1);
    });

    it('2.4 Linked refund properly offsets category and actual expense total', async () => {
      const targetMonth = '2026-11';

      // Original expense: Food & Dining ₹1,000
      const expTx = await Transaction.create({
        userId: user1Id,
        title: 'Food Delivery Order',
        amount: 1000,
        type: TransactionType.EXPENSE,
        category: 'Food & Dining',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: 'online',
        accountId: bankAccount1Id,
        date: new Date('2026-11-15T12:00:00.000Z'),
        status: TransactionStatus.COMPLETED,
      });

      // Linked refund: ₹300 on that expense
      await Transaction.create({
        userId: user1Id,
        title: 'Food Delivery Partial Refund',
        amount: 300,
        type: TransactionType.INCOME,
        category: 'Refunds Received',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: 'online',
        accountId: bankAccount1Id,
        date: new Date('2026-11-16T12:00:00.000Z'),
        status: TransactionStatus.COMPLETED,
        originalExpenseId: expTx._id,
        refundClassification: 'linked_refund',
      });

      const res = await request(app)
        .get(`/api/v1/reports/expenses-summary?month=${targetMonth}`)
        .set('Cookie', user1Cookie);

      const data = res.body.data;
      // Net added: 1000 - 300 = 700. Previous totalActualExpense: 6500 + 700 = 7200
      expect(data.totalActualExpense).toBe(7200);

      const foodCat = data.actualExpenseCategories.find((c: any) => c.category === 'Food & Dining');
      // Previous 4500 + 1000 gross = 5500 gross; 300 refund; net = 5200
      expect(foodCat.amount).toBe(5200);
      expect(foodCat.refundAmount).toBe(300);
    });
  });

  // ========================================================
  // 3. INVESTMENT CONTRIBUTION BUG FIX
  // ========================================================
  describe('Task 3: Investment Total Contributed Consistency Fix', () => {
    it('3.1 Both historical and actual paid contributions are summed in getInvestmentDashboard', async () => {
      // Create an investment like "Farsana KURI" with historical installments
      const inv = await Investment.create({
        userId: user1Id,
        name: 'Farsana KURI',
        investmentType: InvestmentType.CHIT,
        category: 'Chits',
        initialAmount: 0,
        targetAmount: 50000,
        expectedReturnAmount: 50000,
        startDate: new Date('2026-01-01'),
        durationMonths: 20,
        monthlyContribution: 2500,
        status: InvestmentStatus.ACTIVE,
        // 0 historical installments, 0 historical contributed
        historicalInstallmentsCount: 0,
        totalHistoricalContributed: 0,
      });

      // Record an actual in-app payment of ₹2,500 marked as PAID
      await InvestmentContribution.create({
        userId: user1Id,
        investmentId: inv._id,
        installmentNumber: 1,
        cycleKey: '2026-10',
        scheduledDate: new Date('2026-10-10'),
        expectedAmount: 2500,
        actualAmount: 2500,
        status: InvestmentContributionStatus.PAID,
        paidAt: new Date('2026-10-10'),
        isHistorical: false,
        paymentMethod: PaymentMethod.UPI,
      });

      // Scheduled due installment for next month
      await InvestmentContribution.create({
        userId: user1Id,
        investmentId: inv._id,
        installmentNumber: 2,
        cycleKey: '2026-11',
        scheduledDate: new Date('2026-11-10'),
        expectedAmount: 2500,
        status: InvestmentContributionStatus.DUE,
        isHistorical: false,
      });

      // Fetch dashboard
      const res = await request(app)
        .get('/api/v1/investments/dashboard')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const item = res.body.data.investments.find((i: any) => i.id === inv._id.toString());
      expect(item).toBeDefined();

      // Total contributed must be 2500, NOT 0!
      expect(item.totalContributionsInvested).toBe(2500);
      expect(item.totalInvested).toBe(2500);

      // Remaining scheduled commitment for installment 2 must be 2500
      expect(item.remainingContributionCommitment).toBe(2500);
    });
  });
});
