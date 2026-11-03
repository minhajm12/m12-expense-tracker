import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { app } from '../app.js';
import { User } from '../models/User.js';
import { BankAccount } from '../models/BankAccount.js';
import { Category } from '../models/Category.js';
import { Transaction } from '../models/Transaction.js';
import {
  AccountType,
  PaymentMethod,
  PaymentChannel,
  TransactionType,
  RefundClassification,
} from '@finora/shared';

describe('Category Wise Analytics & Paginated Details Suite', () => {
  let mongoServer: MongoMemoryServer;
  let userCookie: string;
  let userId: string;
  let bankAccountId: string;
  let groceryCatId: string;
  let shoppingCatId: string;
  let salaryCatId: string;
  let shoppingTxId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register user
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'catanalytics@example.com',
        password: 'Password123!',
        fullName: 'Category Analytics Tester',
      });

    expect(regRes.status).toBe(201);
    const cookies = regRes.headers['set-cookie'];
    userCookie = Array.isArray(cookies) ? cookies[0] : cookies;
    userId = regRes.body.data.user.id;

    // Create Bank Account
    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', userCookie)
      .send({
        accountName: 'Analytics Bank',
        bankName: 'HDFC Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
        openingBalanceDate: new Date().toISOString(),
      });
    expect(accRes.status).toBe(201);
    bankAccountId = accRes.body.data.id;

    // Fetch user categories
    const catRes = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);
    expect(catRes.status).toBe(200);

    const categories = catRes.body.data;
    const grocery = categories.find((c: any) => c.name.toLowerCase() === 'groceries');
    const shopping = categories.find((c: any) => c.name.toLowerCase() === 'shopping');
    const salary = categories.find((c: any) => c.name.toLowerCase() === 'salary');

    expect(grocery).toBeDefined();
    expect(shopping).toBeDefined();
    expect(salary).toBeDefined();

    groceryCatId = grocery.id;
    shoppingCatId = shopping.id;
    salaryCatId = salary.id;

    // 1. Record Groceries expense ₹2,000
    await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Weekly Groceries',
        amount: 2000,
        currency: 'INR',
        date: new Date('2026-10-01').toISOString(),
        category: 'Groceries',
        categoryId: groceryCatId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });

    // 2. Record Shopping expense ₹1,500
    const shopTxRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Amazon Shoes',
        amount: 1500,
        currency: 'INR',
        date: new Date('2026-10-05').toISOString(),
        category: 'Shopping',
        categoryId: shoppingCatId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(shopTxRes.status).toBe(201);
    shoppingTxId = shopTxRes.body.data.id;

    // 3. Record Linked Refund against Amazon Shoes: ₹500
    const refundRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Shoe partial return refund',
        amount: 500,
        currency: 'INR',
        date: new Date('2026-10-07').toISOString(),
        category: 'Refunds received',
        refundClassification: RefundClassification.LINKED_REFUND,
        originalExpenseId: shoppingTxId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(refundRes.status).toBe(201);

    // 4. Record Uncategorized expense: ₹300
    await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Random street vendor',
        amount: 300,
        currency: 'INR',
        date: new Date('2026-10-10').toISOString(),
        category: 'Uncategorized',
        paymentMethod: PaymentMethod.CASH,
        paymentChannel: PaymentChannel.OFFLINE,
        accountId: bankAccountId,
      });

    // 5. Record Salary income: ₹50,000
    await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Monthly Salary',
        amount: 50000,
        currency: 'INR',
        date: new Date('2026-10-01').toISOString(),
        category: 'Salary',
        categoryId: salaryCatId,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('aggregates all-time expense categories with linked refund deductions', async () => {
    const res = await request(app)
      .get('/api/v1/categories/analytics?type=expense')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { categories, uncategorized, totalAmount, totalTransactions } = res.body.data;

    // Only categories with transaction count > 0 are returned
    expect(categories.length).toBe(2); // Groceries and Shopping
    expect(categories.every((c: any) => c.transactionCount > 0)).toBe(true);

    const grocery = categories.find((c: any) => c.name.toLowerCase() === 'groceries');
    expect(grocery).toBeDefined();
    expect(grocery.grossAmount).toBe(2000);
    expect(grocery.refundAmount).toBe(0);
    expect(grocery.totalAmount).toBe(2000);
    expect(grocery.transactionCount).toBe(1);

    const shopping = categories.find((c: any) => c.name.toLowerCase() === 'shopping');
    expect(shopping).toBeDefined();
    expect(shopping.grossAmount).toBe(1500);
    expect(shopping.refundAmount).toBe(500);
    expect(shopping.totalAmount).toBe(1000); // 1500 - 500
    expect(shopping.transactionCount).toBe(1);

    // Uncategorized should hold the ₹300 expense
    expect(uncategorized).toBeDefined();
    expect(uncategorized.totalAmount).toBe(300);
    expect(uncategorized.transactionCount).toBe(1);

    // Total should equal Net Groceries (2000) + Net Shopping (1000) + Uncategorized (300) = 3300
    expect(totalAmount).toBe(3300);
    expect(totalTransactions).toBe(3);

    // Verify percentages sum accurately
    const totalPercentage = categories.reduce((sum: number, c: any) => sum + c.percentage, 0) + uncategorized.percentage;
    expect(Math.round(totalPercentage)).toBe(100);
  });

  it('aggregates income categories and excludes refunds received from personal income', async () => {
    const res = await request(app)
      .get('/api/v1/categories/analytics?type=income')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { categories, totalAmount, totalTransactions } = res.body.data;

    expect(categories.length).toBe(1);
    expect(categories[0].name).toBe('Salary');
    expect(categories[0].totalAmount).toBe(50000);
    expect(categories[0].percentage).toBe(100);
    expect(totalAmount).toBe(50000);
    expect(totalTransactions).toBe(1);
  });

  it('retrieves category details and metadata', async () => {
    const res = await request(app)
      .get(`/api/v1/categories/${shoppingCatId}/details?type=expense`)
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { category, stats } = res.body.data;

    expect(category.name).toBe('Shopping');
    expect(stats.grossAmount).toBe(1500);
    expect(stats.refundAmount).toBe(500);
    expect(stats.totalAmount).toBe(1000);
    expect(stats.transactionCount).toBe(1);
  });

  it('retrieves category details for uncategorized transactions', async () => {
    const res = await request(app)
      .get('/api/v1/categories/uncategorized/details?type=expense')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { category, stats } = res.body.data;

    expect(category.name).toBe('Uncategorized');
    expect(stats.totalAmount).toBe(300);
    expect(stats.transactionCount).toBe(1);
  });

  it('paginates transactions newest-first for a category with refund context', async () => {
    const res = await request(app)
      .get(`/api/v1/categories/${shoppingCatId}/transactions?page=1&limit=20&type=expense`)
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { transactions, pagination } = res.body.data;

    expect(pagination.total).toBe(1);
    expect(pagination.page).toBe(1);
    expect(transactions.length).toBe(1);
    expect(transactions[0].title).toBe('Amazon Shoes');
    expect(transactions[0].amount).toBe(1500);
    expect(transactions[0].hasLinkedRefund).toBe(true);
    expect(transactions[0].refundAmount).toBe(500);
    expect(transactions[0].netExpense).toBe(1000);
  });

  it('paginates uncategorized transactions', async () => {
    const res = await request(app)
      .get('/api/v1/categories/uncategorized/transactions?page=1&limit=20&type=expense')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const { transactions, pagination } = res.body.data;

    expect(pagination.total).toBe(1);
    expect(transactions.length).toBe(1);
    expect(transactions[0].title).toBe('Random street vendor');
  });
});
