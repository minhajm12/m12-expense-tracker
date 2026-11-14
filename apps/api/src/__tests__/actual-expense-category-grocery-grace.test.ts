import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { Category, ensureUserCategories } from '../models/Category';
import { CreditCard } from '../models/CreditCard';
import { Transaction } from '../models/Transaction';
import { User } from '../models/User';
import {
  AccountType,
  TransactionType,
  TransactionStatus,
  PaymentMethod,
  PaymentChannel,
  CreditCardNetwork,
} from '@finora/shared';
import { calculateDueDateFromClosingDate } from '../services/credit-card-cycle';

describe('Actual Expense, Category Wise Filters, Grocery Settings & Grace Period', () => {
  let mongoServer: MongoMemoryServer;
  let user1Cookie: string;
  let user1Id: string;
  let bankAccount1Id: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register User 1
    const res1 = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'test.user@finora.test',
        password: 'Password123!',
        fullName: 'Test User',
        currency: 'INR',
      });
    user1Cookie = Array.isArray(res1.headers['set-cookie'])
      ? res1.headers['set-cookie'][0]
      : res1.headers['set-cookie'];
    user1Id = res1.body.data.user.id;

    // Create Bank Account for User 1
    const acc1 = await BankAccount.create({
      userId: user1Id,
      accountName: 'Primary Savings',
      bankName: 'HDFC Bank',
      accountType: AccountType.SAVINGS,
      openingBalance: 100000,
      openingBalanceDate: new Date('2026-01-01'),
      currentBalance: 100000,
    });
    bankAccount1Id = acc1._id.toString();

    // Ensure default categories exist for User 1
    await ensureUserCategories(new (require('mongoose').Types.ObjectId)(user1Id));
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  // ========================================================
  // TASK 1: ACTUAL EXPENSE GRID
  // ========================================================
  describe('Task 1: Actual Expense Grid Filtering & Sorting', () => {
    it('1.1 Only categories with actual spending > 0 appear in actualExpenseCategories, sorted descending', async () => {
      // Configure user active expense categories
      await User.findByIdAndUpdate(user1Id, {
        'preferences.expenseCategories': ['Food & Dining', 'Groceries', 'Fuel / Transport', 'Healthcare', 'Travel & Vacation'],
      });

      // Create transactions for month 2026-11
      // Food & Dining: 4500
      await Transaction.create({
        userId: user1Id,
        title: 'Team Dinner',
        type: TransactionType.EXPENSE,
        amount: 4500,
        category: 'Food & Dining',
        date: new Date('2026-11-05T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        description: 'Groceries and dining',
      });

      // Groceries: 8500
      await Transaction.create({
        userId: user1Id,
        title: 'Supermarket Groceries',
        type: TransactionType.EXPENSE,
        amount: 8500,
        category: 'Groceries',
        date: new Date('2026-11-08T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        description: 'Supplies',
      });

      // Healthcare: 1.00 (minimum eligible threshold)
      await Transaction.create({
        userId: user1Id,
        title: 'Medicines',
        type: TransactionType.EXPENSE,
        amount: 1.00,
        category: 'Healthcare',
        date: new Date('2026-11-12T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        description: 'Pharmacy',
      });

      // Fuel / Transport and Travel & Vacation have 0 expenses in Nov 2026

      const res = await request(app)
        .get('/api/v1/reports/expenses-summary?month=2026-11')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const actualCats = res.body.data.actualExpenseCategories;

      // Only categories with spending > 0 must appear
      const catNames = actualCats.map((c: any) => c.category);
      expect(catNames).toContain('Groceries');
      expect(catNames).toContain('Food & Dining');
      expect(catNames).toContain('Healthcare');
      expect(catNames).not.toContain('Fuel / Transport');
      expect(catNames).not.toContain('Travel & Vacation');

      // Descending order: Groceries (8500) > Food & Dining (4500) > Healthcare (1.00)
      expect(actualCats[0].category).toBe('Groceries');
      expect(actualCats[0].amount).toBe(8500);
      expect(actualCats[1].category).toBe('Food & Dining');
      expect(actualCats[1].amount).toBe(4500);
      expect(actualCats[2].category).toBe('Healthcare');
      expect(actualCats[2].amount).toBe(1.00);
    });

    it('1.2 Linked refund reduces category spend; net zero spend category is hidden', async () => {
      // Add expense for Fuel / Transport: 500
      const fuelExpense = await Transaction.create({
        userId: user1Id,
        title: 'Petrol',
        type: TransactionType.EXPENSE,
        amount: 500,
        category: 'Fuel / Transport',
        date: new Date('2026-11-15T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        description: 'Fuel test',
      });

      // Add linked refund for Fuel / Transport: 500
      await Transaction.create({
        userId: user1Id,
        title: 'Fuel Cash Refund',
        type: TransactionType.INCOME,
        amount: 500,
        category: 'Refunds received',
        date: new Date('2026-11-16T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        originalExpenseId: fuelExpense._id,
        description: 'Fuel refund',
      });

      const res = await request(app)
        .get('/api/v1/reports/expenses-summary?month=2026-11')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      const actualCats = res.body.data.actualExpenseCategories;
      const catNames = actualCats.map((c: any) => c.category);
      // Net spend is 0, so Fuel / Transport must be hidden
      expect(catNames).not.toContain('Fuel / Transport');
    });
  });

  // ========================================================
  // TASK 2 & 3: CATEGORY WISE OVERVIEW AND DETAIL FILTERS
  // ========================================================
  describe('Task 2 & 3: Category Wise Month & Year Filters', () => {
    let foodCategoryDoc: any;

    beforeAll(async () => {
      foodCategoryDoc = await Category.findOne({ userId: user1Id, name: 'Food & Dining', type: 'expense' });
      if (!foodCategoryDoc) {
        foodCategoryDoc = await Category.create({
          userId: user1Id,
          name: 'Food & Dining',
          type: 'expense',
          color: '#f97316',
          icon: 'Utensils',
          isEnabled: true,
        });
      }
    });

    it('2.1 GET /api/v1/categories/analytics filters overview by month', async () => {
      // Add an October 2026 expense under Food & Dining
      await Transaction.create({
        userId: user1Id,
        title: 'October Dinner',
        type: TransactionType.EXPENSE,
        amount: 2000,
        category: 'Food & Dining',
        categoryId: foodCategoryDoc._id,
        date: new Date('2026-10-15T10:00:00Z'),
        status: TransactionStatus.COMPLETED,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccount1Id,
        description: 'October food',
      });

      // 1. Without month filter (All time)
      const resAll = await request(app)
        .get('/api/v1/categories/analytics?type=expense')
        .set('Cookie', user1Cookie);

      expect(resAll.status).toBe(200);
      expect(resAll.body.data.month).toBe('all');
      const foodAll = resAll.body.data.categories.find((c: any) => c.name === 'Food & Dining');
      expect(foodAll).toBeDefined();
      expect(foodAll.totalAmount).toBe(6500); // 4500 (Nov) + 2000 (Oct)

      // 2. With month=2026-11
      const resNov = await request(app)
        .get('/api/v1/categories/analytics?type=expense&month=2026-11')
        .set('Cookie', user1Cookie);

      expect(resNov.status).toBe(200);
      expect(resNov.body.data.month).toBe('2026-11');
      const foodNov = resNov.body.data.categories.find((c: any) => c.name === 'Food & Dining');
      expect(foodNov).toBeDefined();
      expect(foodNov.totalAmount).toBe(4500); // Only Nov
      expect(foodNov.transactionCount).toBe(1);

      // 3. With month=2026-10
      const resOct = await request(app)
        .get('/api/v1/categories/analytics?type=expense&month=2026-10')
        .set('Cookie', user1Cookie);

      expect(resOct.status).toBe(200);
      expect(resOct.body.data.month).toBe('2026-10');
      const foodOct = resOct.body.data.categories.find((c: any) => c.name === 'Food & Dining');
      expect(foodOct).toBeDefined();
      expect(foodOct.totalAmount).toBe(2000); // Only Oct
      expect(foodOct.transactionCount).toBe(1);
    });

    it('3.1 GET /api/v1/categories/:id/details and transactions filter by month', async () => {
      const catId = foodCategoryDoc._id.toString();

      // Category details for Food & Dining in Nov 2026
      const resDetailNov = await request(app)
        .get(`/api/v1/categories/${catId}/details?month=2026-11`)
        .set('Cookie', user1Cookie);

      expect(resDetailNov.status).toBe(200);
      expect(resDetailNov.body.data.stats.totalAmount).toBe(4500);
      expect(resDetailNov.body.data.stats.transactionCount).toBe(1);
      expect(resDetailNov.body.data.month).toBe('2026-11');

      // Category transactions for Food in Nov 2026
      const resTxNov = await request(app)
        .get(`/api/v1/categories/${catId}/transactions?month=2026-11`)
        .set('Cookie', user1Cookie);

      expect(resTxNov.status).toBe(200);
      expect(resTxNov.body.data.transactions.length).toBe(1);
      expect(resTxNov.body.data.transactions[0].amount).toBe(4500);
      expect(resTxNov.body.data.pagination.total).toBe(1);

      // Category transactions for Food all time
      const resTxAll = await request(app)
        .get(`/api/v1/categories/${catId}/transactions`)
        .set('Cookie', user1Cookie);

      expect(resTxAll.status).toBe(200);
      expect(resTxAll.body.data.transactions.length).toBe(2);
      expect(resTxAll.body.data.pagination.total).toBe(2);
    });
  });

  // ========================================================
  // TASK 4 & 5: GROCERY LIST MODULE SETTINGS
  // ========================================================
  describe('Task 4 & 5: Grocery List Feature Settings & Onboarding', () => {
    it('4.1 Defaults groceryList to true for new users and getModulePreferences', async () => {
      const res = await request(app)
        .get('/api/v1/settings/module-preferences')
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.groceryList).toBe(true);
      expect(res.body.data.modulePreferences.groceryList).toBe(true);
    });

    it('4.2 Updates groceryList preference to false and back to true', async () => {
      // Disable groceryList
      const resDisable = await request(app)
        .put('/api/v1/settings/module-preferences')
        .set('Cookie', user1Cookie)
        .send({
          groceryList: false,
        });

      expect(resDisable.status).toBe(200);
      expect(resDisable.body.data.groceryList).toBe(false);

      // Verify persistence via GET
      const resCheck = await request(app)
        .get('/api/v1/settings/module-preferences')
        .set('Cookie', user1Cookie);

      expect(resCheck.body.data.groceryList).toBe(false);

      // Re-enable groceryList
      const resEnable = await request(app)
        .put('/api/v1/settings/module-preferences')
        .set('Cookie', user1Cookie)
        .send({
          groceryList: true,
        });

      expect(resEnable.status).toBe(200);
      expect(resEnable.body.data.groceryList).toBe(true);
    });

    it('5.1 Onboarding finish saves modulePreferences including groceryList', async () => {
      // Register a fresh user
      const resReg = await request(app)
        .post('/api/v1/auth/register')
        .send({
          email: 'onboard.grocery@finora.test',
          password: 'Password123!',
          fullName: 'Onboarding User',
          currency: 'INR',
        });

      expect(resReg.status).toBe(201);
      const cookie = Array.isArray(resReg.headers['set-cookie'])
        ? resReg.headers['set-cookie'][0]
        : resReg.headers['set-cookie'];

      // Call onboarding-finish with groceryList: false
      const resFinish = await request(app)
        .post('/api/v1/auth/onboarding-finish')
        .set('Cookie', cookie)
        .send({
          modulePreferences: {
            groceryList: false,
            creditCards: true,
            investment: true,
          },
        });

      expect(resFinish.status).toBe(200);

      // Check module preferences
      const resPrefs = await request(app)
        .get('/api/v1/settings/module-preferences')
        .set('Cookie', cookie);

      expect(resPrefs.status).toBe(200);
      expect(resPrefs.body.data.groceryList).toBe(false);
    });
  });

  // ========================================================
  // TASK 6: CREDIT CARD GRACE PERIOD CONFIGURATION
  // ========================================================
  describe('Task 6: Credit Card Grace Period', () => {
    it('6.1 calculateDueDateFromClosingDate handles calendar arithmetic and edge cases', () => {
      // Case 1: Standard month addition: Nov 10, 2026 + 20 days -> Nov 30, 2026
      const d1 = calculateDueDateFromClosingDate(new Date('2026-11-10T12:00:00Z'), 20);
      expect(d1.getUTCDate()).toBe(30);
      expect(d1.getUTCMonth()).toBe(10); // 10 is Nov (0-indexed)

      // Case 2: Month rollover: Nov 20, 2026 + 15 days -> Dec 5, 2026
      const d2 = calculateDueDateFromClosingDate(new Date('2026-11-20T12:00:00Z'), 15);
      expect(d2.getUTCDate()).toBe(5);
      expect(d2.getUTCMonth()).toBe(11); // 11 is Dec

      // Case 3: Leap year: Feb 10, 2024 (leap year, Feb has 29 days) + 20 days -> March 1, 2024
      const d3 = calculateDueDateFromClosingDate(new Date('2024-02-10T12:00:00Z'), 20);
      expect(d3.getUTCDate()).toBe(1);
      expect(d3.getUTCMonth()).toBe(2); // 2 is March

      // Case 4: Non-leap year: Feb 10, 2023 (non-leap year, Feb has 28 days) + 20 days -> March 2, 2023
      const d4 = calculateDueDateFromClosingDate(new Date('2023-02-10T12:00:00Z'), 20);
      expect(d4.getUTCDate()).toBe(2);
      expect(d4.getUTCMonth()).toBe(2);

      // Case 5: Year transition: Dec 25, 2026 + 15 days -> Jan 9, 2027
      const d5 = calculateDueDateFromClosingDate(new Date('2026-12-25T12:00:00Z'), 15);
      expect(d5.getUTCDate()).toBe(9);
      expect(d5.getUTCMonth()).toBe(0); // 0 is Jan
      expect(d5.getUTCFullYear()).toBe(2027);
    });

    it('6.2 Create card with custom gracePeriodDays and default fallback', async () => {
      // 1. Create card with custom gracePeriodDays = 20
      const resCreateCustom = await request(app)
        .post('/api/v1/credit-cards')
        .set('Cookie', user1Cookie)
        .send({
          cardNickname: 'Custom Grace Card',
          issuingBank: 'HDFC Bank',
          network: CreditCardNetwork.VISA,
          lastFourDigits: '1234',
          creditLimit: 100000,
          billingCycleClosingDay: 15,
          gracePeriodDays: 20,
        });

      expect(resCreateCustom.status).toBe(201);
      expect(resCreateCustom.body.data.gracePeriodDays).toBe(20);
      const cardId = resCreateCustom.body.data.id;

      // 2. Fetch card details and verify gracePeriodDays
      const resGet = await request(app)
        .get(`/api/v1/credit-cards/${cardId}`)
        .set('Cookie', user1Cookie);

      expect(resGet.status).toBe(200);
      expect(resGet.body.data.gracePeriodDays).toBe(20);

      // 3. Update gracePeriodDays to 25
      const resUpdate = await request(app)
        .patch(`/api/v1/credit-cards/${cardId}`)
        .set('Cookie', user1Cookie)
        .send({
          gracePeriodDays: 25,
        });

      expect(resUpdate.status).toBe(200);
      expect(resUpdate.body.data.gracePeriodDays).toBe(25);

      // 4. Create card without gracePeriodDays (should default to 15)
      const resCreateDefault = await request(app)
        .post('/api/v1/credit-cards')
        .set('Cookie', user1Cookie)
        .send({
          cardNickname: 'Default Grace Card',
          issuingBank: 'ICICI Bank',
          network: CreditCardNetwork.VISA,
          lastFourDigits: '5678',
          creditLimit: 50000,
          billingCycleClosingDay: 10,
        });

      expect(resCreateDefault.status).toBe(201);
      expect(resCreateDefault.body.data.gracePeriodDays).toBe(15);
    });

    it('6.3 Backward compatibility: existing card document without gracePeriodDays defaults to 15 in cycle calculations', async () => {
      // Create raw credit card in mongo without gracePeriodDays
      const rawCard = await CreditCard.create({
        userId: user1Id,
        cardNickname: 'Legacy Raw Card',
        issuingBank: 'SBI Card',
        network: CreditCardNetwork.VISA,
        creditLimit: 50000,
        availableCredit: 50000,
        currentOutstanding: 0,
        billingCycleClosingDay: 20,
      });

      const res = await request(app)
        .get(`/api/v1/credit-cards/${rawCard._id}/details`)
        .set('Cookie', user1Cookie);

      expect(res.status).toBe(200);
      // Fallback in getCreditCardFullDetails should be 15
      expect(res.body.data.card.gracePeriodDays ?? 15).toBe(15);
      expect(res.body.data.cycles).toBeDefined();
      expect(res.body.data.card.nextPaymentDueDate).toBeDefined();
    });
  });
});
