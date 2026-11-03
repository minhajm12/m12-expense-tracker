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
} from '@finora/shared';

describe('Category Items Management Suite', () => {
  let mongoServer: MongoMemoryServer;
  let userCookie: string;
  let userId: string;
  let bankAccountId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register test user
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'catmgmt@example.com',
        password: 'Password123!',
        fullName: 'Category Management Tester',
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
        accountName: 'Category Management Bank',
        bankName: 'Axis Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 50000,
        openingBalanceDate: new Date().toISOString(),
      });
    expect(accRes.status).toBe(201);
    bankAccountId = accRes.body.data.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('auto-seeds default categories for a new user with proper flags', async () => {
    const res = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const categories = res.body.data;
    expect(categories.length).toBeGreaterThan(15);

    // Verify all seeded categories belong to this user and are enabled
    expect(categories.every((c: any) => c.isEnabled === true)).toBe(true);

    // Check protected categories
    const refundCat = categories.find((c: any) => c.name.toLowerCase() === 'refunds received');
    const emiCat = categories.find((c: any) => c.name.toLowerCase() === 'emi');
    const chitsCat = categories.find((c: any) => c.name.toLowerCase() === 'chits');

    expect(refundCat?.isProtected).toBe(true);
    expect(emiCat?.isProtected).toBe(true);
    expect(chitsCat?.isProtected).toBe(true);
  });

  it('creates a custom category and prevents case-insensitive duplicates of the same type', async () => {
    // Create new custom expense category
    const createRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', userCookie)
      .send({
        name: 'Pet Care',
        type: 'expense',
        icon: 'Heart',
        color: '#E11D48',
        isEnabled: true,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data.name).toBe('Pet Care');
    expect(createRes.body.data.isCustom).toBe(true);
    expect(createRes.body.data.isEnabled).toBe(true);
    expect(createRes.body.data.isProtected).toBe(false);

    // Attempt to create duplicate (case-insensitive)
    const dupRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', userCookie)
      .send({
        name: 'pet care',
        type: 'expense',
      });

    expect([400, 409]).toContain(dupRes.status);
    const dupErr = typeof dupRes.body.error === 'string' ? dupRes.body.error : dupRes.body.error?.message;
    expect(dupErr).toContain('already exists');
  });

  it('toggles isEnabled and filters via enabledOnly query parameter', async () => {
    // 1. Fetch categories to get an unprotected category
    const listRes = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);
    const entertainment = listRes.body.data.find((c: any) => c.name.toLowerCase() === 'entertainment');
    expect(entertainment).toBeDefined();

    // 2. Disable Entertainment
    const disableRes = await request(app)
      .patch(`/api/v1/categories/${entertainment.id}`)
      .set('Cookie', userCookie)
      .send({ isEnabled: false });

    expect(disableRes.status).toBe(200);
    expect(disableRes.body.data.isEnabled).toBe(false);

    // 3. GET /categories with enabledOnly=true should NOT return Entertainment
    const enabledRes = await request(app)
      .get('/api/v1/categories?enabledOnly=true')
      .set('Cookie', userCookie);
    expect(enabledRes.status).toBe(200);
    const enabledCats = enabledRes.body.data;
    expect(enabledCats.some((c: any) => c.id === entertainment.id)).toBe(false);

    // 4. GET /categories without enabledOnly should still return Entertainment with isEnabled=false
    const allRes = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);
    const found = allRes.body.data.find((c: any) => c.id === entertainment.id);
    expect(found).toBeDefined();
    expect(found.isEnabled).toBe(false);
  });

  it('prevents disabling Refunds received category', async () => {
    const listRes = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);
    const refundCat = listRes.body.data.find((c: any) => c.name.toLowerCase() === 'refunds received');

    const patchRes = await request(app)
      .patch(`/api/v1/categories/${refundCat.id}`)
      .set('Cookie', userCookie)
      .send({ isEnabled: false });

    expect(patchRes.status).toBe(400);
    const patchErr = typeof patchRes.body.error === 'string' ? patchRes.body.error : patchRes.body.error?.message;
    expect(patchErr).toContain('cannot be disabled');
  });

  it('renames a category and updates existing transaction strings', async () => {
    // Create category
    const createRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', userCookie)
      .send({
        name: 'Gym & Fitness',
        type: 'expense',
        icon: 'Dumbbell',
      });
    const catId = createRes.body.data.id;

    // Create transaction under Gym & Fitness
    const txRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Monthly Gym Membership',
        amount: 1500,
        currency: 'INR',
        date: new Date().toISOString(),
        category: 'Gym & Fitness',
        categoryId: catId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    const txId = txRes.body.data.id;

    // Rename category to "Fitness & Health"
    const patchRes = await request(app)
      .patch(`/api/v1/categories/${catId}`)
      .set('Cookie', userCookie)
      .send({ name: 'Fitness & Health' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.name).toBe('Fitness & Health');

    // Verify transaction category string updated
    const fetchedTx = await Transaction.findById(txId);
    expect(fetchedTx?.category).toBe('Fitness & Health');
    expect(fetchedTx?.categoryId?.toString()).toBe(catId);
  });

  it('prevents deleting protected system categories', async () => {
    const listRes = await request(app)
      .get('/api/v1/categories')
      .set('Cookie', userCookie);
    const emiCat = listRes.body.data.find((c: any) => c.name.toLowerCase() === 'emi');
    const chitsCat = listRes.body.data.find((c: any) => c.name.toLowerCase() === 'chits');
    const refundCat = listRes.body.data.find((c: any) => c.name.toLowerCase() === 'refunds received');

    for (const cat of [emiCat, chitsCat, refundCat]) {
      const delRes = await request(app)
        .delete(`/api/v1/categories/${cat.id}`)
        .set('Cookie', userCookie);

      expect(delRes.status).toBe(400);
      const delErr = typeof delRes.body.error === 'string' ? delRes.body.error : delRes.body.error?.message;
      expect(delErr).toContain('cannot be deleted');
    }
  });

  it('deletes custom category and cleanly transitions linked transactions to Uncategorized', async () => {
    // 1. Create a custom category
    const createRes = await request(app)
      .post('/api/v1/categories')
      .set('Cookie', userCookie)
      .send({
        name: 'Temporary Subscription',
        type: 'expense',
      });
    const catId = createRes.body.data.id;

    // 2. Create transaction linked to it
    const txRes = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', userCookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Streaming Service',
        amount: 499,
        currency: 'INR',
        date: new Date().toISOString(),
        category: 'Temporary Subscription',
        categoryId: catId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    const txId = txRes.body.data.id;

    // 3. Delete the category
    const delRes = await request(app)
      .delete(`/api/v1/categories/${catId}`)
      .set('Cookie', userCookie);

    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);

    // 4. Verify category document is removed
    const foundCat = await Category.findById(catId);
    expect(foundCat).toBeNull();

    // 5. Verify transaction transitioned to Uncategorized with null categoryId
    const updatedTx = await Transaction.findById(txId);
    expect(updatedTx?.category).toBe('Uncategorized');
    expect(updatedTx?.categoryId).toBeNull();
  });
});
