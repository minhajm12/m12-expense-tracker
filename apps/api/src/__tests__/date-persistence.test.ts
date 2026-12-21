import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import {
  AccountType,
  LendingBorrowingType,
  PaymentChannel,
  PaymentMethod,
  RecurringFrequency,
  TransactionType,
  formatDateToInput,
  parseDateInput,
} from '@finora/shared';

describe('Application-Wide Historical Date Persistence & Timezone Stability Suite', () => {
  let mongoServer: MongoMemoryServer;
  let cookie: string;
  let bankAccountId: string;
  let fundId: string;
  let memberId1: string;
  let memberId2: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'datefix@finora.test',
      password: 'Password123!',
      fullName: 'Date Tester',
      currency: 'INR',
      requireVerification: false,
    });
    expect(reg.status).toBe(201);
    cookie = Array.isArray(reg.headers['set-cookie']) ? reg.headers['set-cookie'][0] : reg.headers['set-cookie'];

    const acc = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookie)
      .send({
        accountName: 'HDFC Date Test',
        bankName: 'HDFC',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
        openingBalanceDate: '2024-02-29',
        currency: 'INR',
        isChitFundAccount: true,
      });
    expect(acc.status).toBe(201);
    expect(formatDateToInput(acc.body.data.openingBalanceDate)).toBe('2024-02-29');
    bankAccountId = acc.body.data.id;

    const fundRes = await request(app).get('/api/v1/chit-funds').set('Cookie', cookie);
    expect(fundRes.status).toBe(200);
    fundId = fundRes.body.data.id;

    const m1 = await request(app)
      .post(`/api/v1/chit-funds/${fundId}/members`)
      .set('Cookie', cookie)
      .send({ name: 'Date Member One', monthlyContribution: 5000, startDate: '2025-01-01' });
    expect(m1.status).toBe(201);
    expect(formatDateToInput(m1.body.data.startDate)).toBe('2025-01-01');
    memberId1 = m1.body.data.id;

    const m2 = await request(app)
      .post(`/api/v1/chit-funds/${fundId}/members`)
      .set('Cookie', cookie)
      .send({ name: 'Date Member Two', monthlyContribution: 5000, startDate: '2025-01-01' });
    expect(m2.status).toBe(201);
    memberId2 = m2.body.data.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Utility boundary tests: UTC midday anchoring, leap year, year boundaries & IST midnight decoding', () => {
    expect(formatDateToInput(parseDateInput('2024-02-29'))).toBe('2024-02-29');
    expect(formatDateToInput(parseDateInput('2025-12-31'))).toBe('2025-12-31');
    expect(formatDateToInput(parseDateInput('2026-01-01'))).toBe('2026-01-01');
    expect(formatDateToInput(parseDateInput('15/11/2025'))).toBe('2025-11-15');
    // IST local midnight stored in UTC (18:30Z previous day) MUST decode back to 1st of month in Asia/Kolkata!
    expect(formatDateToInput('2026-11-30T18:30:00.000Z')).toBe('2026-12-01');
    // Date-only input anchors to 12:00:00.000Z so zero international TZ shift occurs
    expect(parseDateInput('2025-11-15').toISOString()).toBe('2025-11-15T12:00:00.000Z');
  });

  it('2. Persists & edits non-today historical dates on Expense, Income & Investment transactions', async () => {
    const exp = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', cookie)
      .send({
        type: TransactionType.EXPENSE,
        title: 'Past Fuel Expense',
        amount: 1500,
        currency: 'INR',
        date: parseDateInput('2025-11-15').toISOString(),
        category: 'Fuel',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(exp.status).toBe(201);
    expect(formatDateToInput(exp.body.data.date)).toBe('2025-11-15');

    const expId = exp.body.data.id;
    const upd = await request(app)
      .patch(`/api/v1/transactions/${expId}`)
      .set('Cookie', cookie)
      .send({ date: parseDateInput('2024-02-29').toISOString() });
    expect(upd.status).toBe(200);
    expect(formatDateToInput(upd.body.data.date)).toBe('2024-02-29');

    const inc = await request(app)
      .post('/api/v1/transactions')
      .set('Cookie', cookie)
      .send({
        type: TransactionType.INCOME,
        title: 'Past Freelance Income',
        amount: 12000,
        currency: 'INR',
        date: '2025-12-31',
        category: 'Freelance',
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
      });
    expect(inc.status).toBe(201);
    expect(formatDateToInput(inc.body.data.date)).toBe('2025-12-31');
  });

  it('3. Persists Lending, Borrowing, Edit, and Repayments with selected historical dates', async () => {
    const lend = await request(app)
      .post('/api/v1/lending-borrowing')
      .set('Cookie', cookie)
      .send({
        type: LendingBorrowingType.LENDING,
        personName: 'Arjun',
        amount: 4000,
        date: '2025-08-19',
        dueDate: '2025-09-30',
        paymentMethod: 'upi',
        bankAccountId,
      });
    expect(lend.status).toBe(201);
    expect(formatDateToInput(lend.body.data.date)).toBe('2025-08-19');
    expect(formatDateToInput(lend.body.data.dueDate)).toBe('2025-09-30');

    const recId = lend.body.data.id;
    const repay = await request(app)
      .post(`/api/v1/lending-borrowing/${recId}/repayments`)
      .set('Cookie', cookie)
      .send({
        amount: 1500,
        date: '2025-08-25',
        paymentMethod: 'upi',
        paymentChannel: 'online',
        bankAccountId,
      });
    expect(repay.status).toBe(200);
    expect(formatDateToInput(repay.body.data.repayments[0].date)).toBe('2025-08-25');
  });

  it('4. Persists EMI start, firstDue, end, nextEmiDate & edited dates without reverting to today', async () => {
    const emi = await request(app)
      .post('/api/v1/emi')
      .set('Cookie', cookie)
      .send({
        name: 'Laptop EMI',
        lender: 'HDFC',
        monthlyAmount: 3000,
        startDate: '2025-06-01',
        firstDueDate: '2025-07-05',
        endDate: '2026-06-05',
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        markHistoricalPaid: false,
      });
    expect(emi.status).toBe(201);
    const emiId = emi.body.data.id;
    expect(formatDateToInput(emi.body.data.startDate)).toBe('2025-06-01');
    expect(formatDateToInput(emi.body.data.firstDueDate)).toBe('2025-07-05');
    expect(formatDateToInput(emi.body.data.endDate)).toBe('2026-06-05');

    const upd = await request(app)
      .put(`/api/v1/emi/${emiId}`)
      .set('Cookie', cookie)
      .send({
        monthlyAmount: 3000,
        endDate: '2026-08-05',
        nextEmiDate: '2025-08-05',
      });
    expect(upd.status).toBe(200);
    expect(formatDateToInput(upd.body.data.endDate)).toBe('2026-08-05');
    expect(formatDateToInput(upd.body.data.nextEmiDate)).toBe('2025-08-05');
  });

  it('5. Persists Investments startDate, contribution paymentDate, and chit winningDate', async () => {
    const inv = await request(app)
      .post('/api/v1/investments')
      .set('Cookie', cookie)
      .send({
        name: 'External Chit 2025',
        category: 'CHIT',
        investmentType: 'chit',
        initialAmount: 0,
        startDate: '2025-03-10',
        durationMonths: 12,
        monthlyContribution: 2000,
        paymentMethod: PaymentMethod.UPI,
        accountId: bankAccountId,
      });
    expect(inv.status).toBe(201);
    const invId = inv.body.data.id;
    expect(formatDateToInput(inv.body.data.startDate)).toBe('2025-03-10');

    const pay = await request(app)
      .post(`/api/v1/investments/${invId}/pay`)
      .set('Cookie', cookie)
      .send({
        cycleKey: '2025-03',
        amount: 2000,
        paymentDate: '2025-04-12',
        paymentMethod: PaymentMethod.UPI,
        accountId: bankAccountId,
      });
    expect(pay.status).toBe(200);
    expect(formatDateToInput(pay.body.data.contribution.paidAt)).toBe('2025-04-12');

    const won = await request(app)
      .post(`/api/v1/investments/${invId}/won`)
      .set('Cookie', cookie)
      .send({
        winningDate: '2025-05-18',
        payoutAmount: 22000,
        payoutDestinationType: 'bank',
        payoutAccountId: bankAccountId,
      });
    expect(won.status).toBe(200);
    expect(formatDateToInput(won.body.data.investment.winningDate)).toBe('2025-05-18');
  });

  it('6. Persists Chit Fund Single, Bulk, Edited, Payout & Adjustment historical dates', async () => {
    const single = await request(app)
      .post(`/api/v1/chit-funds/${fundId}/collections`)
      .set('Cookie', cookie)
      .send({
        memberId: memberId1,
        collectionPeriod: '2025-11',
        collectionDate: '2025-11-05',
        expectedAmount: 5000,
        actualAmountReceived: 5000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAccountId,
      });
    expect(single.status).toBe(201);
    expect(formatDateToInput(single.body.data.collectionDate)).toBe('2025-11-05');

    const editCol = await request(app)
      .patch(`/api/v1/chit-funds/${fundId}/collections/${single.body.data.id}`)
      .set('Cookie', cookie)
      .send({ collectionDate: '2025-11-08' });
    expect(editCol.status).toBe(200);
    expect(formatDateToInput(editCol.body.data.collectionDate)).toBe('2025-11-08');

    const bulk = await request(app)
      .post(`/api/v1/chit-funds/${fundId}/collections/bulk`)
      .set('Cookie', cookie)
      .send({
        collectionPeriod: '2025-10',
        collectionDate: '2025-10-12',
        defaultPaymentMethod: 'cash_in_hand',
        idempotencyKey: 'date-test-bulk-1',
        items: [{ memberId: memberId2, actualAmountReceived: 5000 }],
      });
    expect(bulk.status).toBe(201);
    expect(formatDateToInput(bulk.body.data.collections[0].collectionDate)).toBe('2025-10-12');

    const adj = await request(app)
      .post(`/api/v1/chit-funds/${fundId}/adjustments`)
      .set('Cookie', cookie)
      .send({
        amount: 500,
        reason: 'Historical test adj',
        date: '2025-11-25',
      });
    expect(adj.status).toBe(201);
    expect(formatDateToInput(adj.body.data.date)).toBe('2025-11-25');
  });

  it('7. Persists Pass-Through, Budget & Recurring historical/custom dates accurately', async () => {
    const pt = await request(app)
      .post('/api/v1/pass-through')
      .set('Cookie', cookie)
      .send({
        senderName: 'Friend A',
        receivedAmount: 3000,
        receivedDate: '2025-07-04',
        receivingBankAccountId: bankAccountId,
      });
    expect(pt.status).toBe(201);
    expect(formatDateToInput(pt.body.data.record.receivedDate)).toBe('2025-07-04');

    const ptId = pt.body.data.record.id || pt.body.data.record._id;
    const ptSend = await request(app)
      .post(`/api/v1/pass-through/${ptId}/send`)
      .set('Cookie', cookie)
      .send({
        recipientName: 'Vendor B',
        amount: 1000,
        date: '2025-07-09',
        bankAccountId,
      });
    expect(ptSend.status).toBe(200);
    expect(formatDateToInput(ptSend.body.data.record.sends[0].date)).toBe('2025-07-09');

    const budget = await request(app)
      .post('/api/v1/budgets')
      .set('Cookie', cookie)
      .send({
        category: 'Food',
        limitAmount: 8000,
        period: 'custom',
        startDate: '2026-02-01',
        endDate: '2026-02-28',
        alertThresholdPercent: 80,
      });
    expect(budget.status).toBe(201);
    expect(formatDateToInput(budget.body.data.startDate)).toBe('2026-02-01');
    expect(formatDateToInput(budget.body.data.endDate)).toBe('2026-02-28');

    const rec = await request(app)
      .post('/api/v1/recurring')
      .set('Cookie', cookie)
      .send({
        title: 'Internet Bill',
        amount: 999,
        type: TransactionType.EXPENSE,
        category: 'Utilities',
        frequency: RecurringFrequency.MONTHLY,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        accountId: bankAccountId,
        nextExecutionDate: '2026-03-15',
      });
    expect(rec.status).toBe(201);
    expect(formatDateToInput(rec.body.data.nextExecutionDate)).toBe('2026-03-15');
  });
});
