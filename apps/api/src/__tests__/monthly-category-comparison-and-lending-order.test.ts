import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { Category } from '../models/Category';
import { Transaction } from '../models/Transaction';
import { User } from '../models/User';
import { LendingBorrowing } from '../models/LendingBorrowing';
import {
  AccountType,
  TransactionType,
  TransactionStatus,
  PaymentMethod,
  PaymentChannel,
  LendingBorrowingType,
  LendingBorrowingStatus,
} from '@finora/shared';

describe('Monthly Category Comparison & Lending/Borrowing Order', () => {
  let mongoServer: MongoMemoryServer;
  let userCookie: string;
  let userId: string;
  let bankAccountId: string;
  let foodCategoryDoc: any;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register User
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'comparison.test@finora.test',
        password: 'Password123!',
        fullName: 'Comparison Test User',
        currency: 'INR',
      });
    userCookie = Array.isArray(res.headers['set-cookie'])
      ? res.headers['set-cookie'][0]
      : res.headers['set-cookie'];
    userId = res.body.data.user.id;

    // Create Bank Account
    const acc = await BankAccount.create({
      userId,
      accountName: 'Primary Savings',
      bankName: 'HDFC Bank',
      accountType: AccountType.SAVINGS,
      openingBalance: 500000,
      openingBalanceDate: new Date('2026-01-01'),
      currentBalance: 500000,
    });
    bankAccountId = acc._id.toString();

    // Create custom Food & Dining category for user
    foodCategoryDoc = await Category.create({
      userId,
      name: 'Food & Dining',
      type: 'expense',
      color: '#f97316',
      icon: 'Utensils',
      isEnabled: true,
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Expense summary includes previous month category comparison and handles new spending', async () => {
    // Configure user active expense categories
    await User.findByIdAndUpdate(userId, {
      'preferences.expenseCategories': ['Food & Dining', 'Groceries', 'Utilities'],
    });

    // Oct 2026 (Previous month): Food & Dining = ₹2,000, Groceries = ₹3,000
    await Transaction.create([
      {
        userId,
        type: TransactionType.EXPENSE,
        amount: 2000,
        category: 'Food & Dining',
        categoryId: foodCategoryDoc._id,
        date: new Date('2026-10-15T12:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'Dinner at Taj',
      },
      {
        userId,
        type: TransactionType.EXPENSE,
        amount: 3000,
        category: 'Groceries',
        date: new Date('2026-10-20T12:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'Monthly Supermarket',
      },
    ]);

    // Nov 2026 (Current month): Food & Dining = ₹3,000 (increase), Utilities = ₹1,500 (new spending), Groceries = ₹0
    await Transaction.create([
      {
        userId,
        type: TransactionType.EXPENSE,
        amount: 3000,
        category: 'Food & Dining',
        categoryId: foodCategoryDoc._id,
        date: new Date('2026-11-10T12:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'Team Lunch',
      },
      {
        userId,
        type: TransactionType.EXPENSE,
        amount: 1500,
        category: 'Utilities',
        date: new Date('2026-11-05T12:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'Electricity Bill',
      },
    ]);

    const res = await request(app)
      .get('/api/v1/reports/monthly-expenses?month=2026-11')
      .set('Cookie', userCookie)
      .expect(200);

    const actualCats = res.body.data.actualExpenseCategories;
    expect(actualCats).toBeDefined();

    // Food & Dining: current ₹3000, prev ₹2000, diff +₹1000, +50%, trend: increase
    const foodCat = actualCats.find((c: any) => c.category === 'Food & Dining');
    expect(foodCat).toBeDefined();
    expect(foodCat.amount).toBe(3000);
    expect(foodCat.previousAmount).toBe(2000);
    expect(foodCat.difference).toBe(1000);
    expect(foodCat.percentageChange).toBe(50);
    expect(foodCat.trend).toBe('increase');
    expect(foodCat.isNewSpending).toBe(false);

    // Utilities: current ₹1500, prev ₹0, isNewSpending: true
    const utilCat = actualCats.find((c: any) => c.category === 'Utilities');
    expect(utilCat).toBeDefined();
    expect(utilCat.amount).toBe(1500);
    expect(utilCat.previousAmount).toBe(0);
    expect(utilCat.isNewSpending).toBe(true);
    expect(utilCat.trend).toBe('new');

    // Groceries: current ₹0, prev ₹3000, diff -₹3000, -100%, trend: decrease
    // Should appear because previousAmount > 0
    const grocCat = actualCats.find((c: any) => c.category === 'Groceries');
    expect(grocCat).toBeDefined();
    expect(grocCat.amount).toBe(0);
    expect(grocCat.previousAmount).toBe(3000);
    expect(grocCat.difference).toBe(-3000);
    expect(grocCat.percentageChange).toBe(-100);
    expect(grocCat.trend).toBe('decrease');
  });

  it('2. Category details endpoint returns independent monthly comparison', async () => {
    const res = await request(app)
      .get(`/api/v1/categories/${foodCategoryDoc._id}/details?type=expense&month=2026-11`)
      .set('Cookie', userCookie)
      .expect(200);

    expect(res.body.data.monthlyComparison).toBeDefined();
    expect(res.body.data.monthlyComparison.previousMonthKey).toBeDefined();
    expect(res.body.data.monthlyComparison.currentMonthKey).toBeDefined();
    expect(res.body.data.monthlyComparison.trend).toBeDefined();
  });

  it('3. Income report includes category-wise comparison', async () => {
    // Add income in Oct and Nov
    await Transaction.create([
      {
        userId,
        type: TransactionType.INCOME,
        amount: 50000,
        category: 'Salary',
        date: new Date('2026-10-01T10:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'October Salary',
      },
      {
        userId,
        type: TransactionType.INCOME,
        amount: 55000,
        category: 'Salary',
        date: new Date('2026-11-01T10:00:00.000Z'),
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        status: TransactionStatus.COMPLETED,
        title: 'November Salary',
      },
    ]);

    const res = await request(app)
      .get('/api/v1/reports/monthly-income?month=2026-11')
      .set('Cookie', userCookie)
      .expect(200);

    const salary = res.body.data.categoryBreakdown.find((c: any) => c.category === 'Salary');
    expect(salary).toBeDefined();
    expect(salary.amount).toBe(55000);
    expect(salary.previousAmount).toBe(50000);
    expect(salary.difference).toBe(5000);
    expect(salary.percentageChange).toBe(10);
    expect(salary.trend).toBe('increase');
  });

  it('4. Lending & Borrowing list strictly places settled records at the bottom', async () => {
    // Create 3 records:
    // 1. Settled loan
    // 2. Active loan
    // 3. Partially settled loan
    await LendingBorrowing.create([
      {
        userId,
        type: LendingBorrowingType.LENDING,
        personName: 'Ramesh (Settled)',
        amount: 5000,
        settledAmount: 5000,
        outstandingAmount: 0,
        status: LendingBorrowingStatus.SETTLED,
        date: new Date('2026-10-01'),
        paymentMethod: 'upi',
      },
      {
        userId,
        type: LendingBorrowingType.LENDING,
        personName: 'Suresh (Active)',
        amount: 8000,
        settledAmount: 0,
        outstandingAmount: 8000,
        status: LendingBorrowingStatus.OUTSTANDING,
        date: new Date('2026-10-05'),
        paymentMethod: 'upi',
      },
      {
        userId,
        type: LendingBorrowingType.LENDING,
        personName: 'Mahesh (Partial)',
        amount: 10000,
        settledAmount: 4000,
        outstandingAmount: 6000,
        status: LendingBorrowingStatus.PARTIALLY_SETTLED,
        date: new Date('2026-10-03'),
        paymentMethod: 'upi',
      },
    ]);

    const res = await request(app)
      .get('/api/v1/lending-borrowing')
      .set('Cookie', userCookie)
      .expect(200);

    const records = res.body.data;
    expect(records.length).toBeGreaterThanOrEqual(3);

    // Find the positions of these 3 records
    const rameshIdx = records.findIndex((r: any) => r.personName === 'Ramesh (Settled)');
    const sureshIdx = records.findIndex((r: any) => r.personName === 'Suresh (Active)');
    const maheshIdx = records.findIndex((r: any) => r.personName === 'Mahesh (Partial)');

    // Active (Suresh) and Partial (Mahesh) must be BEFORE Settled (Ramesh)
    expect(sureshIdx).toBeLessThan(rameshIdx);
    expect(maheshIdx).toBeLessThan(rameshIdx);

    // The settled record must be at the very bottom of the group
    expect(records[records.length - 1].status).toBe(LendingBorrowingStatus.SETTLED);
  });
});
