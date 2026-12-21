import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { ChitFundCollection } from '../models/ChitFundCollection';
import * as financialService from '../services/financial';
import { AccountType } from '@finora/shared';

describe('Chit Fund Bulk Multiple Member Collection Suite', () => {
  let mongoServer: MongoMemoryServer;
  let cookieA: string;
  let cookieB: string;
  let fundAId: string;
  let fundBId: string;
  let bankAId: string;
  let bankBId: string;

  let mFullUpiId: string;
  let mPartialUpiId: string;
  let mFullCashId: string;
  let mPrePartialId: string;
  let mCompletedId: string;
  let mHistoricalId: string;
  let mInactiveId: string;
  let mUserBId: string;

  const CYCLE = '2026-12';
  const HIST_CYCLE = '2026-09';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // User A
    const regA = await request(app).post('/api/v1/auth/register').send({
      email: 'bulk.a@finora.test',
      password: 'Password123!',
      fullName: 'Bulk Collector A',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regA.status).toBe(201);
    cookieA = Array.isArray(regA.headers['set-cookie']) ? regA.headers['set-cookie'][0] : regA.headers['set-cookie'];

    // User B
    const regB = await request(app).post('/api/v1/auth/register').send({
      email: 'bulk.b@finora.test',
      password: 'Password123!',
      fullName: 'Bulk Collector B',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regB.status).toBe(201);
    cookieB = Array.isArray(regB.headers['set-cookie']) ? regB.headers['set-cookie'][0] : regB.headers['set-cookie'];

    // Bank Account A1 (Opening 10,000, designated Chit account)
    const bankRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookieA)
      .send({
        accountName: 'HDFC Chit Account',
        bankName: 'HDFC',
        accountType: AccountType.SAVINGS,
        openingBalance: 10000,
        openingBalanceDate: '2026-11-01',
        currency: 'INR',
        isChitFundAccount: true,
      });
    expect(bankRes.status).toBe(201);
    bankAId = bankRes.body.data.id;

    // Bank Account B for User B
    const bankBRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookieB)
      .send({
        accountName: 'User B Account',
        bankName: 'ICICI',
        accountType: AccountType.SAVINGS,
        openingBalance: 5000,
        openingBalanceDate: '2026-11-01',
        currency: 'INR',
      });
    expect(bankBRes.status).toBe(201);
    bankBId = bankBRes.body.data.id;

    // Initialize Funds
    const fundARes = await request(app).get('/api/v1/chit-funds').set('Cookie', cookieA);
    expect(fundARes.status).toBe(200);
    fundAId = fundARes.body.data.id;

    const fundBRes = await request(app).get('/api/v1/chit-funds').set('Cookie', cookieB);
    expect(fundBRes.status).toBe(200);
    fundBId = fundBRes.body.data.id;

    const createMember = async (cookie: string, fId: string, name: string, monthlyContribution = 5000) => {
      const res = await request(app)
        .post(`/api/v1/chit-funds/${fId}/members`)
        .set('Cookie', cookie)
        .send({ name, monthlyContribution });
      expect(res.status).toBe(201);
      return res.body.data.id as string;
    };

    mFullUpiId = await createMember(cookieA, fundAId, 'Member Full UPI', 5000);
    mPartialUpiId = await createMember(cookieA, fundAId, 'Member Partial UPI', 5000);
    mFullCashId = await createMember(cookieA, fundAId, 'Member Full Cash', 5000);
    mPrePartialId = await createMember(cookieA, fundAId, 'Member Pre-Partial', 5000);
    mCompletedId = await createMember(cookieA, fundAId, 'Member Already Done', 5000);
    mHistoricalId = await createMember(cookieA, fundAId, 'Member Historical Batch', 5000);
    mInactiveId = await createMember(cookieA, fundAId, 'Member Inactive', 5000);
    mUserBId = await createMember(cookieB, fundBId, 'User B Member', 5000);

    // Pre-record partial payment (₹2,000 Cash) for mPrePartialId in CYCLE
    const partialRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mPrePartialId,
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-02',
        expectedAmount: 5000,
        actualAmountReceived: 2000,
        paymentMethod: 'cash_in_hand',
      });
    expect(partialRes.status).toBe(201);

    // Pre-record full payment (₹5,000 UPI) for mCompletedId in CYCLE
    const completedRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mCompletedId,
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-02',
        expectedAmount: 5000,
        actualAmountReceived: 5000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
      });
    expect(completedRes.status).toBe(201);

    // Deactivate mInactiveId
    const inactPatch = await request(app)
      .patch(`/api/v1/chit-funds/${fundAId}/members/${mInactiveId}`)
      .set('Cookie', cookieA)
      .send({ status: 'inactive' });
    expect(inactPatch.status).toBe(200);
    expect(inactPatch.body.data.status).toBe('inactive');
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('1. Rejects all-or-nothing when batch includes duplicate memberId, inactive member, other user member, self_pay, or already completed member (0 partial DB inserts)', async () => {
    const countBefore = await ChitFundCollection.countDocuments();

    // Duplicate member in batch
    const dupRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankAId,
        idempotencyKey: 'bulk-reject-dup-1',
        items: [
          { memberId: mFullUpiId, actualAmountReceived: 5000 },
          { memberId: mFullUpiId, actualAmountReceived: 1000 },
        ],
      });
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.error.code).toBe('DUPLICATE_MEMBER_IN_BATCH');

    // Already completed member mixed with valid pending member -> must reject entire batch
    const doneRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankAId,
        idempotencyKey: 'bulk-reject-completed-1',
        items: [
          { memberId: mFullUpiId, actualAmountReceived: 5000 },
          { memberId: mCompletedId, actualAmountReceived: 5000 },
        ],
      });
    expect(doneRes.status).toBe(400);
    expect(doneRes.body.error.code).toBe('CONTRIBUTION_ALREADY_COMPLETED');

    // Inactive member mixed with valid member -> must reject entire batch
    const inactiveRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankAId,
        idempotencyKey: 'bulk-reject-inactive-1',
        items: [
          { memberId: mFullUpiId, actualAmountReceived: 5000 },
          { memberId: mInactiveId, actualAmountReceived: 5000 },
        ],
      });
    expect(inactiveRes.status).toBe(400);
    expect(inactiveRes.body.error.code).toBe('MEMBER_INACTIVE');

    // Other user's member ID -> must reject entire batch (multi-user isolation)
    const crossUserRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'cash_in_hand',
        idempotencyKey: 'bulk-reject-crossuser-1',
        items: [
          { memberId: mFullUpiId, actualAmountReceived: 5000 },
          { memberId: mUserBId, actualAmountReceived: 5000 },
        ],
      });
    expect(crossUserRes.status).toBe(404);
    expect(crossUserRes.body.error.code).toBe('MEMBER_NOT_FOUND');

    // Other user's bank account ID -> must reject entire batch
    const crossBankRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankBId,
        idempotencyKey: 'bulk-reject-crossbank-1',
        items: [{ memberId: mFullUpiId, actualAmountReceived: 5000 }],
      });
    expect(crossBankRes.status).toBe(404);
    expect(crossBankRes.body.error.code).toBe('ACCOUNT_NOT_FOUND');

    // Self pay rejected
    const selfPayRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-05',
        defaultPaymentMethod: 'self_pay' as any,
        idempotencyKey: 'bulk-reject-selfpay-1',
        items: [{ memberId: mFullUpiId, actualAmountReceived: 5000 }],
      });
    expect(selfPayRes.status).toBe(400);

    const countAfter = await ChitFundCollection.countDocuments();
    expect(countAfter).toBe(countBefore);
  });

  it('2. Records mixed UPI + Cash in Hand + Full + Partial bulk batch cleanly, keeps Cash out of bank balance, and calls recalculateAccountBalance ONLY ONCE', async () => {
    const recalcSpy = vi.spyOn(financialService, 'recalculateAccountBalance');

    const bulkRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: CYCLE,
        collectionDate: '2026-12-10',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankAId,
        idempotencyKey: 'bulk-mixed-success-001',
        items: [
          // 1) Full ₹5,000 via UPI
          { memberId: mFullUpiId, actualAmountReceived: 5000, paymentMethod: 'upi', receivingBankAccountId: bankAId },
          // 2) Partial ₹2,500 via UPI
          { memberId: mPartialUpiId, actualAmountReceived: 2500, paymentMethod: 'upi', receivingBankAccountId: bankAId },
          // 3) Full ₹5,000 via Cash in Hand (must NOT go to bank balance or store receivingBankAccountId)
          { memberId: mFullCashId, actualAmountReceived: 5000, paymentMethod: 'cash_in_hand' },
          // 4) Remaining ₹3,000 via UPI for pre-partial member (had ₹2,000 -> becomes 5,000 completed!)
          { memberId: mPrePartialId, actualAmountReceived: 3000, paymentMethod: 'upi', receivingBankAccountId: bankAId },
        ],
      });

    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.success).toBe(true);
    expect(bulkRes.body.data.alreadyProcessed).toBe(false);
    expect(bulkRes.body.data.recordedCount).toBe(4);
    expect(bulkRes.body.data.totalUpiCollected).toBe(10500); // 5000 + 2500 + 3000
    expect(bulkRes.body.data.totalCashCollected).toBe(5000);
    expect(bulkRes.body.data.totalAmountCollected).toBe(15500);

    // Crucial optimization check: recalculateAccountBalance called ONCE for bankAId across all 4 records!
    const bankACalls = recalcSpy.mock.calls.filter((call) => call[0].toString() === bankAId);
    expect(bankACalls.length).toBe(1);
    recalcSpy.mockRestore();

    // Verify bank account balance:
    // Opening 10,000 + earlier single UPI 5,000 (mCompletedId) + bulk UPI 10,500 = 25,500
    // Cash payments (2,000 + 5,000 = 7,000) MUST NOT be inside bank account balance!
    const accRes = await request(app).get('/api/v1/accounts').set('Cookie', cookieA);
    const acc = accRes.body.data.find((a: any) => a.id === bankAId);
    expect(acc.currentBalance).toBe(25500);

    // Verify Cash in Hand collection record did NOT store receivingBankAccountId
    const collectionsRes = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA);
    const cashRow = collectionsRes.body.data.find(
      (c: any) => c.memberName === 'Member Full Cash' && c.collectionPeriod === CYCLE
    );
    expect(cashRow).toBeDefined();
    expect(cashRow.paymentMethod).toBe('cash_in_hand');
    expect(cashRow.receivingBankAccountId).toBeUndefined();
    expect(cashRow.batchId).toBe('bulk-mixed-success-001');

    // Verify sibling sync made BOTH mPrePartialId collections `completed`
    const prePartialRows = collectionsRes.body.data.filter(
      (c: any) => c.memberName === 'Member Pre-Partial' && c.collectionPeriod === CYCLE
    );
    expect(prePartialRows).toHaveLength(2);
    expect(prePartialRows.every((r: any) => r.status === 'completed')).toBe(true);

    // Verify reconciliation reflects every single payment accurately (UPI + Cash + Partial + Full)
    const reconRes = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=${CYCLE}`)
      .set('Cookie', cookieA);
    expect(reconRes.status).toBe(200);

    const rows = reconRes.body.data.memberReconciliation as any[];
    const byId = new Map(rows.map((r) => [r.memberId, r]));
    expect(byId.get(mFullUpiId)).toMatchObject({ received: 5000, outstanding: 0, status: 'completed', upiPaid: 5000, cashPaid: 0 });
    expect(byId.get(mPartialUpiId)).toMatchObject({ received: 2500, outstanding: 2500, status: 'partial', upiPaid: 2500, cashPaid: 0 });
    expect(byId.get(mFullCashId)).toMatchObject({ received: 5000, outstanding: 0, status: 'completed', upiPaid: 0, cashPaid: 5000 });
    expect(byId.get(mPrePartialId)).toMatchObject({ received: 5000, outstanding: 0, status: 'completed', upiPaid: 3000, cashPaid: 2000 });
    expect(byId.get(mCompletedId)).toMatchObject({ received: 5000, outstanding: 0, status: 'completed' });
    expect(byId.get(mHistoricalId)).toMatchObject({ received: 0, outstanding: 5000, status: 'pending' });
  });

  it('3. Guarantees idempotency on duplicate sequential & concurrent retries using same idempotencyKey', async () => {
    const payload = {
      collectionPeriod: CYCLE,
      collectionDate: '2026-12-10',
      defaultPaymentMethod: 'upi',
      defaultReceivingBankAccountId: bankAId,
      idempotencyKey: 'bulk-mixed-success-001', // Exact same key as Test 2!
      items: [{ memberId: mFullUpiId, actualAmountReceived: 5000 }],
    };

    const [retry1, retry2] = await Promise.all([
      request(app).post(`/api/v1/chit-funds/${fundAId}/collections/bulk`).set('Cookie', cookieA).send(payload),
      request(app).post(`/api/v1/chit-funds/${fundAId}/collections/bulk`).set('Cookie', cookieA).send(payload),
    ]);

    expect(retry1.status).toBe(200);
    expect(retry1.body.data.alreadyProcessed).toBe(true);
    expect(retry1.body.data.recordedCount).toBe(4);

    expect(retry2.status).toBe(200);
    expect(retry2.body.data.alreadyProcessed).toBe(true);

    // Total docs for that batch must still be 4, bank balance unchanged at 25,500
    const batchDocsCount = await ChitFundCollection.countDocuments({ batchId: 'bulk-mixed-success-001' });
    expect(batchDocsCount).toBe(4);

    const accRes = await request(app).get('/api/v1/accounts').set('Cookie', cookieA);
    const acc = accRes.body.data.find((a: any) => a.id === bankAId);
    expect(acc.currentBalance).toBe(25500);
  });

  it('4. Concurrent brand-new duplicate bulk submissions with same idempotencyKey create only one batch', async () => {
    const payload = {
      collectionPeriod: HIST_CYCLE,
      collectionDate: '2026-09-10',
      defaultPaymentMethod: 'upi',
      defaultReceivingBankAccountId: bankAId,
      idempotencyKey: 'concurrent-new-key-999',
      items: [{ memberId: mHistoricalId, actualAmountReceived: 5000 }],
    };

    const [res1, res2] = await Promise.all([
      request(app).post(`/api/v1/chit-funds/${fundAId}/collections/bulk`).set('Cookie', cookieA).send(payload),
      request(app).post(`/api/v1/chit-funds/${fundAId}/collections/bulk`).set('Cookie', cookieA).send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 201]);

    const docs = await ChitFundCollection.find({ batchId: 'concurrent-new-key-999' });
    expect(docs).toHaveLength(1);

    // Bank balance: 25,500 + 5,000 = 30,500 (not 35,500!)
    const accRes = await request(app).get('/api/v1/accounts').set('Cookie', cookieA);
    const acc = accRes.body.data.find((a: any) => a.id === bankAId);
    expect(acc.currentBalance).toBe(30500);
  });

  it('5. Supports historical isAlreadyPaid bulk entries without inflating bank balance, while preserving ledger and reconciliation', async () => {
    const recalcSpy = vi.spyOn(financialService, 'recalculateAccountBalance');

    const histRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections/bulk`)
      .set('Cookie', cookieA)
      .send({
        collectionPeriod: '2026-08',
        collectionDate: '2026-08-10',
        defaultPaymentMethod: 'upi',
        defaultReceivingBankAccountId: bankAId,
        isAlreadyPaid: true,
        idempotencyKey: 'bulk-hist-already-paid-001',
        items: [
          { memberId: mHistoricalId, actualAmountReceived: 5000, isAlreadyPaid: true },
          { memberId: mFullUpiId, actualAmountReceived: 5000, isAlreadyPaid: true },
        ],
      });

    expect(histRes.status).toBe(201);
    expect(recalcSpy).not.toHaveBeenCalled();
    recalcSpy.mockRestore();

    // Bank balance stays 30,500
    const accRes = await request(app).get('/api/v1/accounts').set('Cookie', cookieA);
    const acc = accRes.body.data.find((a: any) => a.id === bankAId);
    expect(acc.currentBalance).toBe(30500);
  });
});
