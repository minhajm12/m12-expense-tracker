import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { app } from '../app';
import { RecurringTransaction } from '../models/RecurringTransaction';
import { RecurringOccurrence } from '../models/RecurringOccurrence';
import { Transaction } from '../models/Transaction';
import {
  CustomFrequencyUnit,
  PaymentChannel,
  PaymentMethod,
  RecurringFrequency,
  TransactionType,
  computeNextRecurringDate,
  formatRecurringFrequency,
  getRecurringOccurrenceKey,
} from '@finora/shared';

describe('Recurring Editing & Custom Frequency', () => {
  let mongoServer: MongoMemoryServer;
  let userACookie: string[];
  let userBCookie: string[];
  let bankAccountId: string;
  let creditCardId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // Register User A
    const resA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Recurring Tester A',
      email: 'recurring.a@example.com',
      password: 'Password123!',
    });
    expect(resA.status).toBe(201);
    userACookie = resA.headers['set-cookie'] as unknown as string[];

    // Register User B (isolation check)
    const resB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Recurring Tester B',
      email: 'recurring.b@example.com',
      password: 'Password123!',
    });
    expect(resB.status).toBe(201);
    userBCookie = resB.headers['set-cookie'] as unknown as string[];

    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', userACookie)
      .send({
        accountName: 'HDFC Primary',
        bankName: 'HDFC',
        accountType: 'savings',
        openingBalance: 50000,
        openingBalanceDate: '2026-01-01T00:00:00.000Z',
        currency: 'INR',
      });
    expect(accRes.status).toBe(201);
    bankAccountId = accRes.body.data.id;

    const cardRes = await request(app)
      .post('/api/v1/credit-cards')
      .set('Cookie', userACookie)
      .send({
        cardNickname: 'Axis Ace',
        issuingBank: 'Axis Bank',
        network: 'visa',
        lastFourDigits: '1234',
        creditLimit: 100000,
        billingCycleClosingDay: 20,
        paymentDueDay: 5,
        openingOutstanding: 0,
        openingOutstandingDate: '2026-01-01T00:00:00.000Z',
        annualFee: 0,
      });
    expect(cardRes.status).toBe(201);
    creditCardId = cardRes.body.data.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  describe('Calendar-safe shared recurring date calculations', () => {
    it('clamps month-end and leap years accurately in Asia/Kolkata', () => {
      const jan31NonLeap = computeNextRecurringDate(
        '2026-01-31T06:30:00.000Z', // 2026-01-31 12:00 IST
        RecurringFrequency.MONTHLY
      );
      expect(jan31NonLeap.toISOString().slice(0, 10)).toBe('2026-02-28');

      const jan31Leap = computeNextRecurringDate(
        '2024-01-31T06:30:00.000Z',
        RecurringFrequency.MONTHLY
      );
      expect(jan31Leap.toISOString().slice(0, 10)).toBe('2024-02-29');

      const leapDayYearly = computeNextRecurringDate(
        '2024-02-29T06:30:00.000Z',
        RecurringFrequency.YEARLY
      );
      expect(leapDayYearly.toISOString().slice(0, 10)).toBe('2025-02-28');

      const yearRollover = computeNextRecurringDate(
        '2026-12-20T06:30:00.000Z',
        RecurringFrequency.CUSTOM,
        20,
        CustomFrequencyUnit.DAYS
      );
      expect(yearRollover.toISOString().slice(0, 10)).toBe('2027-01-09');

      const twoWeeks = computeNextRecurringDate(
        '2026-12-01T06:30:00.000Z',
        RecurringFrequency.CUSTOM,
        2,
        CustomFrequencyUnit.WEEKS
      );
      expect(twoWeeks.toISOString().slice(0, 10)).toBe('2026-12-15');

      const threeMonthsClamped = computeNextRecurringDate(
        '2026-01-31T06:30:00.000Z',
        RecurringFrequency.CUSTOM,
        3,
        CustomFrequencyUnit.MONTHS
      );
      expect(threeMonthsClamped.toISOString().slice(0, 10)).toBe('2026-04-30');
    });

    it('generates YYYY-MM-DD keys for sub-monthly frequencies and YYYY-MM for monthly+', () => {
      expect(getRecurringOccurrenceKey('2026-12-05T06:30:00.000Z', RecurringFrequency.DAILY)).toBe(
        '2026-12-05'
      );
      expect(
        getRecurringOccurrenceKey(
          '2026-12-05T06:30:00.000Z',
          RecurringFrequency.CUSTOM,
          CustomFrequencyUnit.DAYS
        )
      ).toBe('2026-12-05');
      expect(
        getRecurringOccurrenceKey(
          '2026-12-05T06:30:00.000Z',
          RecurringFrequency.CUSTOM,
          CustomFrequencyUnit.WEEKS
        )
      ).toBe('2026-12-05');
      expect(
        getRecurringOccurrenceKey(
          '2026-12-05T06:30:00.000Z',
          RecurringFrequency.CUSTOM,
          CustomFrequencyUnit.MONTHS
        )
      ).toBe('2026-12');
      expect(getRecurringOccurrenceKey('2026-12-05T06:30:00.000Z', RecurringFrequency.MONTHLY)).toBe(
        '2026-12'
      );
      expect(
        formatRecurringFrequency(RecurringFrequency.CUSTOM, 2, CustomFrequencyUnit.WEEKS)
      ).toBe('Every 2 weeks');
      expect(
        formatRecurringFrequency(RecurringFrequency.CUSTOM, 1, CustomFrequencyUnit.DAYS)
      ).toBe('Every day');
    });
  });

  describe('Template editing preserving historical transactions', () => {
    it('edits Spotify rule ₹229 -> ₹249 without modifying previously generated ₹229 transaction', async () => {
      const createRes = await request(app)
        .post('/api/v1/recurring')
        .set('Cookie', userACookie)
        .send({
          title: 'Spotify Family',
          amount: 229,
          type: TransactionType.EXPENSE,
          category: 'Subscriptions',
          frequency: RecurringFrequency.MONTHLY,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
          nextExecutionDate: '2026-11-15',
          isActive: true,
        });

      expect(createRes.status).toBe(201);
      const ruleId = createRes.body.data.id;

      // Execute November occurrence at ₹229
      const execRes = await request(app)
        .post(`/api/v1/recurring/${ruleId}/execute`)
        .set('Cookie', userACookie)
        .send({});
      expect(execRes.status).toBe(200);
      const novTxId = execRes.body.data.transaction.id;
      expect(execRes.body.data.transaction.amount).toBe(229);

      // Next execution advanced to 2026-12-15
      expect(execRes.body.data.recurringRule.nextExecutionDate.slice(0, 10)).toBe('2026-12-15');

      // User B cannot edit User A's rule
      const unauthEdit = await request(app)
        .put(`/api/v1/recurring/${ruleId}`)
        .set('Cookie', userBCookie)
        .send({ amount: 999 });
      expect(unauthEdit.status).toBe(404);

      // User A edits amount to ₹249 and switches to credit card
      const editRes = await request(app)
        .put(`/api/v1/recurring/${ruleId}`)
        .set('Cookie', userACookie)
        .send({
          title: 'Spotify Family Plan',
          amount: 249,
          paymentMethod: PaymentMethod.CREDIT_CARD,
          creditCardId,
          notes: 'Auto-debit updated',
        });

      expect(editRes.status).toBe(200);
      expect(editRes.body.data.id).toBe(ruleId);
      expect(editRes.body.data.title).toBe('Spotify Family Plan');
      expect(editRes.body.data.amount).toBe(249);
      expect(editRes.body.data.creditCardId).toBe(creditCardId);
      expect(editRes.body.data.accountId).toBeUndefined();

      // Historical November transaction & LOGGED occurrence remain strictly ₹229
      const historicalTx = await Transaction.findById(novTxId);
      expect(historicalTx?.amount).toBe(229);
      const novOcc = await RecurringOccurrence.findOne({
        recurringRuleId: ruleId,
        occurrenceKey: '2026-11',
      });
      expect(novOcc?.status).toBe('LOGGED');
      expect(novOcc?.actualAmount).toBe(229);

      // Upcoming DUE occurrence for December updated to ₹249
      const decOcc = await RecurringOccurrence.findOne({
        recurringRuleId: ruleId,
        occurrenceKey: '2026-12',
      });
      expect(decOcc?.status).toBe('DUE');
      expect(decOcc?.originalAmount).toBe(249);

      // Pause rule -> excluded from upcoming forecast obligations
      const pauseRes = await request(app)
        .put(`/api/v1/recurring/${ruleId}`)
        .set('Cookie', userACookie)
        .send({ isActive: false });
      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.data.isActive).toBe(false);

      const forecastRes = await request(app)
        .get('/api/v1/analytics/upcoming-forecast?month=2026-12')
        .set('Cookie', userACookie);
      expect(forecastRes.status).toBe(200);
      const pausedItem = forecastRes.body.data.items.find((i: any) => i.ruleId === ruleId);
      expect(pausedItem).toBeUndefined();

      // Total rules unchanged (no duplicate created)
      const count = await RecurringTransaction.countDocuments({ _id: ruleId });
      expect(count).toBe(1);
    });
  });

  describe('Custom frequency validation & sub-monthly execution', () => {
    it('rejects invalid custom frequency payloads', async () => {
      const missingUnit = await request(app)
        .post('/api/v1/recurring')
        .set('Cookie', userACookie)
        .send({
          title: 'Bad Custom',
          amount: 100,
          type: TransactionType.EXPENSE,
          category: 'Other expenses',
          frequency: RecurringFrequency.CUSTOM,
          customIntervalValue: 3,
          paymentMethod: PaymentMethod.CASH,
          paymentChannel: PaymentChannel.OFFLINE,
          nextExecutionDate: '2026-12-01',
        });
      expect(missingUnit.status).toBe(400);

      const decimalVal = await request(app)
        .post('/api/v1/recurring')
        .set('Cookie', userACookie)
        .send({
          title: 'Bad Custom Decimal',
          amount: 100,
          type: TransactionType.EXPENSE,
          category: 'Other expenses',
          frequency: RecurringFrequency.CUSTOM,
          customIntervalValue: 2.5,
          customIntervalUnit: CustomFrequencyUnit.DAYS,
          paymentMethod: PaymentMethod.CASH,
          paymentChannel: PaymentChannel.OFFLINE,
          nextExecutionDate: '2026-12-01',
        });
      expect(decimalVal.status).toBe(400);

      const outOfBounds = await request(app)
        .post('/api/v1/recurring')
        .set('Cookie', userACookie)
        .send({
          title: 'Bad Custom Huge',
          amount: 100,
          type: TransactionType.EXPENSE,
          category: 'Other expenses',
          frequency: RecurringFrequency.CUSTOM,
          customIntervalValue: 400,
          customIntervalUnit: CustomFrequencyUnit.DAYS,
          paymentMethod: PaymentMethod.CASH,
          paymentChannel: PaymentChannel.OFFLINE,
          nextExecutionDate: '2026-12-01',
        });
      expect(outOfBounds.status).toBe(400);
    });

    it('supports multiple executions in the same month for Every 5 Days without collision and honors endDate', async () => {
      const createRes = await request(app)
        .post('/api/v1/recurring')
        .set('Cookie', userACookie)
        .send({
          title: 'Milk Delivery',
          amount: 150,
          type: TransactionType.EXPENSE,
          category: 'Groceries',
          frequency: RecurringFrequency.CUSTOM,
          customIntervalValue: 5,
          customIntervalUnit: CustomFrequencyUnit.DAYS,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
          nextExecutionDate: '2026-12-01',
          endDate: '2026-12-12',
          isActive: true,
        });

      expect(createRes.status).toBe(201);
      const ruleId = createRes.body.data.id;

      // Execution 1: 2026-12-01 -> advances to 2026-12-06
      const exec1 = await request(app)
        .post(`/api/v1/recurring/${ruleId}/execute`)
        .set('Cookie', userACookie)
        .send({});
      expect(exec1.status).toBe(200);
      expect(exec1.body.data.recurringRule.nextExecutionDate.slice(0, 10)).toBe('2026-12-06');

      // Execution 2 in SAME month: 2026-12-06 -> advances to 2026-12-11
      const exec2 = await request(app)
        .post(`/api/v1/recurring/${ruleId}/execute`)
        .set('Cookie', userACookie)
        .send({});
      expect(exec2.status).toBe(200);
      expect(exec2.body.data.recurringRule.nextExecutionDate.slice(0, 10)).toBe('2026-12-11');

      // Edit interval from 5 days -> 3 days before 3rd execution (still <= endDate 2026-12-12 -> 2026-12-14 completes!)
      const editRes = await request(app)
        .patch(`/api/v1/recurring/${ruleId}`)
        .set('Cookie', userACookie)
        .send({ customIntervalValue: 3 });
      expect(editRes.status).toBe(200);
      expect(editRes.body.data.customIntervalValue).toBe(3);

      // Execution 3: 2026-12-11 -> advances to 2026-12-14 (> endDate 2026-12-12) -> auto-completes!
      const exec3 = await request(app)
        .post(`/api/v1/recurring/${ruleId}/execute`)
        .set('Cookie', userACookie)
        .send({});
      expect(exec3.status).toBe(200);
      expect(exec3.body.data.recurringRule.status).toBe('completed');
      expect(exec3.body.data.recurringRule.isActive).toBe(false);
    });
  });
});
