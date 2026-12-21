import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { ChitFundCollection } from '../models/ChitFundCollection';
import { AccountType } from '@finora/shared';

describe('Chit Fund Reconciliation Audit & 12-Scenario Verification Suite', () => {
  let mongoServer: MongoMemoryServer;
  let cookieA: string;
  let cookieB: string;
  let fundAId: string;
  let bankAId: string;

  let mPendingId: string;
  let mPartialCashId: string;
  let mPartialUpiId: string;
  let mMultiMethodId: string;
  let mFullPaidId: string;
  let mCustom10kId: string;
  let mHistoricalId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // Register User A
    const regA = await request(app).post('/api/v1/auth/register').send({
      email: 'recon.a@finora.test',
      password: 'Password123!',
      fullName: 'Recon User A',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regA.status).toBe(201);
    cookieA = Array.isArray(regA.headers['set-cookie']) ? regA.headers['set-cookie'][0] : regA.headers['set-cookie'];

    // Register User B (Multi-user isolation)
    const regB = await request(app).post('/api/v1/auth/register').send({
      email: 'recon.b@finora.test',
      password: 'Password123!',
      fullName: 'Recon User B',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regB.status).toBe(201);
    cookieB = Array.isArray(regB.headers['set-cookie']) ? regB.headers['set-cookie'][0] : regB.headers['set-cookie'];

    // Create Designated Bank Account for User A (Opening ₹10,000)
    const bankRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', cookieA)
      .send({
        accountName: 'SBI Chit Designated',
        bankName: 'SBI',
        accountType: AccountType.SAVINGS,
        openingBalance: 10000,
        openingBalanceDate: '2026-11-01',
        currency: 'INR',
        isChitFundAccount: true,
      });
    expect(bankRes.status).toBe(201);
    bankAId = bankRes.body.data.id;

    // Initialize Fund A & B
    const fundRes = await request(app).get('/api/v1/chit-funds').set('Cookie', cookieA);
    expect(fundRes.status).toBe(200);
    fundAId = fundRes.body.data.id;
    await request(app).get('/api/v1/chit-funds').set('Cookie', cookieB);

    // Create members with both standard ₹5,000 and custom ₹10,000 contributions
    const createMember = async (name: string, monthlyContribution: number) => {
      const res = await request(app)
        .post(`/api/v1/chit-funds/${fundAId}/members`)
        .set('Cookie', cookieA)
        .send({ name, monthlyContribution });
      expect(res.status).toBe(201);
      return res.body.data.id as string;
    };

    mPendingId = await createMember('NoPay Member', 5000);
    mPartialCashId = await createMember('Partial Cash Member', 5000);
    mPartialUpiId = await createMember('Partial UPI Member', 5000);
    mMultiMethodId = await createMember('Multi Method Member', 5000);
    mFullPaidId = await createMember('Full Paid Member', 5000);
    mCustom10kId = await createMember('Double Chit 10k Member', 10000);
    mHistoricalId = await createMember('Historical Already Paid Member', 5000);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('Tests 1–5, 8–11: Reconciles Pending, Partial Cash/UPI, Multi-method, Full Paid, Custom Amounts, Historical, Cycle Separation & Bank Isolation for 2026-12', async () => {
    const cycle = '2026-12';

    // Test 2: Partial Cash Payment ₹2,500
    const cashPartialRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mPartialCashId,
        collectionPeriod: cycle,
        actualAmountReceived: 2500,
        expectedAmount: 5000,
        paymentMethod: 'cash_in_hand',
        collectionDate: '2026-12-15',
      });
    expect(cashPartialRes.status).toBe(201);
    // Cash in hand must NOT attach receivingBankAccountId
    expect(cashPartialRes.body.data.receivingBankAccountId).toBeUndefined();

    // Bank balance must NOT increase from Cash in Hand
    const bankAfterCash = await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA);
    expect(bankAfterCash.body.data.currentBalance).toBe(10000);

    // Test 3: Partial UPI Payment ₹2,500 -> bank balance updates exactly once (+2500 = 12500)
    const upiPartialRes = await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mPartialUpiId,
        collectionPeriod: cycle,
        actualAmountReceived: 2500,
        expectedAmount: 5000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
        collectionDate: '2026-12-16',
      });
    expect(upiPartialRes.status).toBe(201);
    const bankAfterUpi = await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA);
    expect(bankAfterUpi.body.data.currentBalance).toBe(12500);

    // Test 4: Multiple Payment Methods (2,000 UPI + 1,500 Cash + 1,500 UPI = 5,000)
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mMultiMethodId,
        collectionPeriod: cycle,
        actualAmountReceived: 2000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
        collectionDate: '2026-12-14',
      });
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mMultiMethodId,
        collectionPeriod: cycle,
        actualAmountReceived: 1500,
        paymentMethod: 'cash_in_hand',
        collectionDate: '2026-12-15',
      });
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mMultiMethodId,
        collectionPeriod: cycle,
        actualAmountReceived: 1500,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
        collectionDate: '2026-12-16',
      });

    // Test 5: Full Payment ₹5,000
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mFullPaidId,
        collectionPeriod: cycle,
        actualAmountReceived: 5000,
        paymentMethod: 'cash_in_hand',
        collectionDate: '2026-12-17',
      });

    // Test 10: Custom member ₹10,000 expected pays ₹6,000 partial
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mCustom10kId,
        collectionPeriod: cycle,
        actualAmountReceived: 6000,
        expectedAmount: 10000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
        collectionDate: '2026-12-18',
      });

    // Test 9: Historical Already Paid contribution (₹5,000) for mHistoricalId in 2026-12 (no bank balance change)
    // plus an older 2026-11 collection on mPendingId that MUST NOT leak into 2026-12!
    const bankBeforeHist = (await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA)).body.data.currentBalance;
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mHistoricalId,
        collectionPeriod: cycle,
        actualAmountReceived: 5000,
        paymentMethod: 'cash_in_hand',
        isAlreadyPaid: true,
        collectionDate: '2026-12-18',
      });
    const bankAfterHist = (await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA)).body.data.currentBalance;
    expect(bankAfterHist).toBe(bankBeforeHist);

    // Cycle separation (Test 8): mPendingId paid full ₹5,000 in 2026-11 -> MUST still owe ₹5,000 in 2026-12
    await request(app)
      .post(`/api/v1/chit-funds/${fundAId}/collections`)
      .set('Cookie', cookieA)
      .send({
        memberId: mPendingId,
        collectionPeriod: '2026-11',
        actualAmountReceived: 5000,
        paymentMethod: 'upi',
        receivingBankAccountId: bankAId,
        collectionDate: '2026-11-18',
      });

    // Simulate legacy collection with trailing whitespace in collectionPeriod on mPartialCashId?
    // Already tested via normalization helper; verify Reconciliation API response for 2026-12
    const reconRes = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=2026-12`)
      .set('Cookie', cookieA);
    expect(reconRes.status).toBe(200);
    const recon = reconRes.body.data;

    // Bank Balance: 10,000 + 2,500 + 2,000 + 1,500 + 6,000 + 5,000 (Nov UPI) = 27,000
    // Cash in Hand collections NEVER trigger false Bank Reserve discrepancies!
    expect(recon.recordedBankBalance).toBe(27000);
    expect(recon.chitFundLedgerBalance).toBe(17000); // Only bank collections (all Cash in Hand excluded from bank liability)
    expect(recon.hasDiscrepancy).toBe(false);
    expect(recon.expectedPersonalAvailableBalance).toBe(10000);

    // Authoritative Cycle Summary for 2026-12 (7 members: 6x5000 + 1x10000 = 40,000 expected)
    // Collected in 2026-12: 2500 + 2500 + 5000 + 5000 + 6000 + 5000 = 26,000 (Nov 5,000 excluded!)
    expect(recon.reconciliationSummary.totalExpected).toBe(40000);
    expect(recon.reconciliationSummary.totalCollected).toBe(26000);
    expect(recon.reconciliationSummary.totalOutstanding).toBe(14000);
    expect(recon.reconciliationSummary.fullyPaidCount).toBe(3); // MultiMethod, FullPaid, Historical
    expect(recon.reconciliationSummary.partialCount).toBe(3); // PartialCash, PartialUPI, Custom10k
    expect(recon.reconciliationSummary.pendingCount).toBe(1); // NoPay (paid 2026-11 only)

    // Verify Outstanding Dues excludes Fully Paid members (MultiMethod, FullPaid, Historical)
    const outstandingIds = recon.outstandingMemberDues.map((r: any) => r.memberId);
    expect(outstandingIds).not.toContain(mMultiMethodId);
    expect(outstandingIds).not.toContain(mFullPaidId);
    expect(outstandingIds).not.toContain(mHistoricalId);
    expect(outstandingIds.length).toBe(4);

    // Check individual member rows
    const rowPending = recon.outstandingMemberDues.find((r: any) => r.memberId === mPendingId);
    expect(rowPending).toMatchObject({ expected: 5000, received: 0, outstanding: 5000, status: 'pending' });

    const rowPartialCash = recon.outstandingMemberDues.find((r: any) => r.memberId === mPartialCashId);
    expect(rowPartialCash).toMatchObject({ expected: 5000, received: 2500, outstanding: 2500, status: 'partial', cashPaid: 2500, upiPaid: 0 });

    const rowPartialUpi = recon.outstandingMemberDues.find((r: any) => r.memberId === mPartialUpiId);
    expect(rowPartialUpi).toMatchObject({ expected: 5000, received: 2500, outstanding: 2500, status: 'partial', cashPaid: 0, upiPaid: 2500 });

    const rowCustom10k = recon.outstandingMemberDues.find((r: any) => r.memberId === mCustom10kId);
    expect(rowCustom10k).toMatchObject({ expected: 10000, received: 6000, outstanding: 4000, status: 'partial' });

    const rowMulti = recon.memberReconciliation.find((r: any) => r.memberId === mMultiMethodId);
    expect(rowMulti).toMatchObject({ expected: 5000, received: 5000, outstanding: 0, status: 'completed', cashPaid: 1500, upiPaid: 3500, paymentsCount: 3 });

    // Check parity with GET /summary?period=2026-12 (Test 12)
    const sumRes = await request(app).get(`/api/v1/chit-funds/${fundAId}/summary?period=2026-12`).set('Cookie', cookieA);
    expect(sumRes.body.data.cyclePaymentBreakdown.totalCollected).toBe(26000);
    expect(sumRes.body.data.cyclePaymentBreakdown.remainingDue).toBe(14000);
    expect(sumRes.body.data.cyclePaymentBreakdown.fullyPaidCount).toBe(3);

    // Check 2026-11 reconciliation isolates 2026-11 payment cleanly
    const novRecon = await request(app).get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=2026-11`).set('Cookie', cookieA);
    expect(novRecon.body.data.reconciliationSummary.totalCollected).toBe(5000);
    const novPendingRow = novRecon.body.data.memberReconciliation.find((r: any) => r.memberId === mPendingId);
    expect(novPendingRow).toMatchObject({ expected: 5000, received: 5000, outstanding: 0, status: 'completed' });

    // Test 11: Multi-user isolation — User B sees zero of User A's fund/collections & gets 404
    const crossRecon = await request(app).get(`/api/v1/chit-funds/${fundAId}/reconciliation`).set('Cookie', cookieB);
    expect(crossRecon.status).toBe(404);
  });

  it('Tests 6–7 & Edge Case: Edit Payment, Delete Payment, Overpayment handling & Whitespace period matching', async () => {
    const cycle = '2026-12';

    // Get Partial Cash collection ID
    const colsBefore = await ChitFundCollection.find({ chitFundId: fundAId, memberId: mPartialCashId, collectionPeriod: cycle });
    expect(colsBefore.length).toBe(1);
    const colId = colsBefore[0]._id.toString();

    // Test 6: Edit payment from ₹2,500 Cash -> ₹3,000 Cash
    const editRes = await request(app)
      .patch(`/api/v1/chit-funds/${fundAId}/collections/${colId}`)
      .set('Cookie', cookieA)
      .send({ actualAmountReceived: 3000 });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.actualAmountReceived).toBe(3000);

    const reconAfterEdit = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=2026-12`)
      .set('Cookie', cookieA);
    const rowAfterEdit = reconAfterEdit.body.data.outstandingMemberDues.find((r: any) => r.memberId === mPartialCashId);
    expect(rowAfterEdit).toMatchObject({ expected: 5000, received: 3000, outstanding: 2000, status: 'partial' });

    // Test 7: Delete payment on mPartialUpiId (₹2,500 UPI) -> Due restores to ₹5,000 & Bank decreases by ₹2,500
    const upiCols = await ChitFundCollection.find({ chitFundId: fundAId, memberId: mPartialUpiId, collectionPeriod: cycle });
    const upiColId = upiCols[0]._id.toString();
    const bankBeforeDel = (await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA)).body.data.currentBalance;

    const delRes = await request(app)
      .delete(`/api/v1/chit-funds/${fundAId}/collections/${upiColId}`)
      .set('Cookie', cookieA);
    expect(delRes.status).toBe(200);

    const bankAfterDel = (await request(app).get(`/api/v1/accounts/${bankAId}`).set('Cookie', cookieA)).body.data.currentBalance;
    expect(bankAfterDel).toBe(bankBeforeDel - 2500);

    const reconAfterDel = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=2026-12`)
      .set('Cookie', cookieA);
    const rowAfterDel = reconAfterDel.body.data.outstandingMemberDues.find((r: any) => r.memberId === mPartialUpiId);
    expect(rowAfterDel).toMatchObject({ expected: 5000, received: 0, outstanding: 5000, status: 'pending' });

    // Overpayment + whitespace legacy record resilience check:
    // Edit mFullPaidId from ₹5,000 -> ₹6,000 (overpaid) and confirm Due = 0, overpaidAmount = 1,000, excluded from Outstanding Dues
    const fullCol = await ChitFundCollection.findOne({ chitFundId: fundAId, memberId: mFullPaidId, collectionPeriod: cycle });
    const overpayEdit = await request(app)
      .patch(`/api/v1/chit-funds/${fundAId}/collections/${fullCol!._id.toString()}`)
      .set('Cookie', cookieA)
      .send({ actualAmountReceived: 6000 });
    expect(overpayEdit.status).toBe(200);

    // Simulate legacy whitespace period on mPartialCashId directly in DB
    await ChitFundCollection.updateOne({ _id: colId }, { $set: { collectionPeriod: ' 2026-12 ' } });

    const reconFinal = await request(app)
      .get(`/api/v1/chit-funds/${fundAId}/reconciliation?period=2026-12`)
      .set('Cookie', cookieA);
    expect(reconFinal.status).toBe(200);
    // Whitespace period collection STILL matches mPartialCashId!
    const cashRowFinal = reconFinal.body.data.outstandingMemberDues.find((r: any) => r.memberId === mPartialCashId);
    expect(cashRowFinal).toMatchObject({ received: 3000, outstanding: 2000 });

    // Overpaid member excluded from Outstanding Dues and preserves full 6,000 + 1,000 overpaidAmount in memberReconciliation
    expect(reconFinal.body.data.outstandingMemberDues.some((r: any) => r.memberId === mFullPaidId)).toBe(false);
    const overpaidRow = reconFinal.body.data.memberReconciliation.find((r: any) => r.memberId === mFullPaidId);
    expect(overpaidRow).toMatchObject({ expected: 5000, received: 6000, outstanding: 0, overpaidAmount: 1000, status: 'overpaid' });
  });
});
