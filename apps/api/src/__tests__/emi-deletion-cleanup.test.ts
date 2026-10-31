import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { app } from '../app.js';
import { User } from '../models/User.js';
import { BankAccount } from '../models/BankAccount.js';
import { EmiRule } from '../models/EmiRule.js';
import { EmiOccurrence } from '../models/EmiOccurrence.js';
import { Transaction } from '../models/Transaction.js';
import {
  AccountType,
  PaymentMethod,
  PaymentChannel,
  EmiStatus,
  TransactionType,
} from '@finora/shared';
import { cleanupOrphanedEmiTransactions } from '../services/emi-schedule.js';

describe('EMI Deletion & Historical Expense Cleanup Suite', () => {
  let mongoServer: MongoMemoryServer;
  let userCookie: string;
  let userId: string;
  let bankAccountId: string;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await connectDatabase(uri);

    // Register test user
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'emidelete@example.com',
        password: 'Password123!',
        fullName: 'EMI Delete Tester',
      });

    expect(res.status).toBe(201);
    const cookies = res.headers['set-cookie'];
    userCookie = Array.isArray(cookies) ? cookies[0] : cookies;
    userId = res.body.data.user.id;

    // Create Bank Account with 100,000 balance
    const accRes = await request(app)
      .post('/api/v1/accounts')
      .set('Cookie', userCookie)
      .send({
        accountName: 'HDFC Savings',
        bankName: 'HDFC Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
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

  describe('Scenario 1: Active Ongoing EMI with Historical Installments Deletion', () => {
    let emiId: string;
    let manualTxId: string;

    it('creates an ongoing EMI with historical installments and an independent manual expense', async () => {
      // Create independent manual expense
      const manualRes = await request(app)
        .post('/api/v1/transactions')
        .set('Cookie', userCookie)
        .send({
          type: TransactionType.EXPENSE,
          title: 'Independent groceries purchase',
          amount: 1500,
          date: '2026-10-10',
          category: 'Groceries',
          accountId: bankAccountId,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
        });

      expect(manualRes.status).toBe(201);
      manualTxId = manualRes.body.data.id;

      // Create ongoing EMI: 6 months (2026-08 to 2027-01), starts in Aug 2026, next due Nov 2026
      // Historical: Aug, Sep, Oct (3 historical installments)
      const emiRes = await request(app)
        .post('/api/v1/emi')
        .set('Cookie', userCookie)
        .send({
          name: 'MacBook Pro EMI',
          lender: 'Apple Store',
          monthlyAmount: 10000,
          startDate: '2026-08-01',
          firstDueDate: '2026-08-15',
          nextEmiDate: '2026-11-15',
          dueDay: 15,
          endDate: '2027-01-15',
          totalInstallments: 6,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
          downPayment: 20000,
          downPaymentDate: '2026-08-01',
          markHistoricalPaid: true,
        });

      expect(emiRes.status).toBe(201);
      emiId = emiRes.body.data.id;

      // Verify historical transactions were generated with isPastRecorded: true
      const historicalTxs = await Transaction.find({ userId, emiRuleId: emiId });
      expect(historicalTxs.length).toBeGreaterThanOrEqual(3);
      for (const tx of historicalTxs) {
        expect(tx.isPastRecorded).toBe(true);
      }

      // Check occurrences generated
      const occs = await EmiOccurrence.find({ emiRuleId: emiId });
      expect(occs.length).toBe(6);

      // Verify bank account balance:
      // Opening: 100,000 - 1,500 (manual expense) = 98,500.
      // Historical EMI transactions (isPastRecorded: true) must NOT have deducted bank balance!
      const account = await BankAccount.findById(bankAccountId);
      expect(account!.currentBalance).toBe(98500);
    });

    it('deletes active EMI and verifies all linked historical transactions are deleted, bank balance preserved, manual expense untouched', async () => {
      const delRes = await request(app)
        .delete(`/api/v1/emi/${emiId}`)
        .set('Cookie', userCookie);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.data.isCompleted).toBe(false);

      // EmiRule must be deleted
      const rule = await EmiRule.findById(emiId);
      expect(rule).toBeNull();

      // Occurrences must be deleted
      const occs = await EmiOccurrence.find({ emiRuleId: emiId });
      expect(occs).toHaveLength(0);

      // All linked transactions (installments & down payment) must be deleted
      const linkedTxs = await Transaction.find({ userId, emiRuleId: emiId });
      expect(linkedTxs).toHaveLength(0);

      // Independent manual expense must remain completely intact
      const manualTx = await Transaction.findById(manualTxId);
      expect(manualTx).not.toBeNull();
      expect(manualTx!.amount).toBe(1500);

      // Bank account balance must remain unchanged (still 98,500)
      const account = await BankAccount.findById(bankAccountId);
      expect(account!.currentBalance).toBe(98500);
    });
  });

  describe('Scenario 2: Completed EMI Preservation & Archival', () => {
    let completedEmiId: string;
    let paidTxIds: string[] = [];

    it('creates an EMI and marks all installments as paid (COMPLETED)', async () => {
      // Create 2-month EMI
      const emiRes = await request(app)
        .post('/api/v1/emi')
        .set('Cookie', userCookie)
        .send({
          name: 'Mobile Phone EMI',
          lender: 'Amazon Pay',
          monthlyAmount: 4000,
          startDate: '2026-09-01',
          firstDueDate: '2026-09-10',
          nextEmiDate: '2026-09-10',
          dueDay: 10,
          endDate: '2026-10-10',
          totalInstallments: 2,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
        });

      expect(emiRes.status).toBe(201);
      completedEmiId = emiRes.body.data.id;

      // Pay installment 1 (September)
      const pay1 = await request(app)
        .post(`/api/v1/emi/${completedEmiId}/pay`)
        .set('Cookie', userCookie)
        .send({
          occurrenceKey: '2026-09',
          actualAmount: 4000,
          paymentMethod: PaymentMethod.UPI,
          accountId: bankAccountId,
        });
      expect(pay1.status).toBe(200);

      // Pay installment 2 (October) -> completes EMI
      const pay2 = await request(app)
        .post(`/api/v1/emi/${completedEmiId}/pay`)
        .set('Cookie', userCookie)
        .send({
          occurrenceKey: '2026-10',
          actualAmount: 4000,
          paymentMethod: PaymentMethod.UPI,
          accountId: bankAccountId,
        });
      expect(pay2.status).toBe(200);

      // Verify EMI status is COMPLETED
      const emi = await EmiRule.findById(completedEmiId);
      expect(emi!.status).toBe(EmiStatus.COMPLETED);

      const txs = await Transaction.find({ userId, emiRuleId: completedEmiId });
      expect(txs).toHaveLength(2);
      paidTxIds = txs.map(t => t._id.toString());
    });

    it('deleting a completed EMI archives it and preserves all transactions and bank balances', async () => {
      const delRes = await request(app)
        .delete(`/api/v1/emi/${completedEmiId}`)
        .set('Cookie', userCookie);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.data.isCompleted).toBe(true);
      expect(delRes.body.data.status).toBe(EmiStatus.ARCHIVED);

      // EmiRule must now be ARCHIVED, not physically deleted
      const emi = await EmiRule.findById(completedEmiId);
      expect(emi).not.toBeNull();
      expect(emi!.status).toBe(EmiStatus.ARCHIVED);

      // All transactions for this completed EMI must be preserved intact
      const preservedTxs = await Transaction.find({ userId, emiRuleId: completedEmiId });
      expect(preservedTxs).toHaveLength(2);
      for (const txId of paidTxIds) {
        expect(preservedTxs.some(t => t._id.toString() === txId)).toBe(true);
      }
    });
  });

  describe('Scenario 3: Partially Completed EMI Deletion (Live Payments Reversal)', () => {
    let partialEmiId: string;
    let initialBalance: number;

    it('creates an ongoing EMI, pays one installment live, then deletes the EMI', async () => {
      const accBefore = await BankAccount.findById(bankAccountId);
      initialBalance = accBefore!.currentBalance;

      // Create ongoing EMI: 3 months
      const emiRes = await request(app)
        .post('/api/v1/emi')
        .set('Cookie', userCookie)
        .send({
          name: 'Gym Equipment EMI',
          lender: 'Decathlon',
          monthlyAmount: 5000,
          startDate: '2026-10-01',
          firstDueDate: '2026-10-15',
          nextEmiDate: '2026-10-15',
          dueDay: 15,
          endDate: '2026-12-15',
          totalInstallments: 3,
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: bankAccountId,
        });

      expect(emiRes.status).toBe(201);
      partialEmiId = emiRes.body.data.id;

      // Pay October installment live (5,000 debit from bank)
      const payRes = await request(app)
        .post(`/api/v1/emi/${partialEmiId}/pay`)
        .set('Cookie', userCookie)
        .send({
          occurrenceKey: '2026-10',
          actualAmount: 5000,
          paymentMethod: PaymentMethod.UPI,
          accountId: bankAccountId,
        });
      expect(payRes.status).toBe(200);

      // Check balance deducted
      const accDuring = await BankAccount.findById(bankAccountId);
      expect(accDuring!.currentBalance).toBe(initialBalance - 5000);

      // Delete the partially completed EMI
      const delRes = await request(app)
        .delete(`/api/v1/emi/${partialEmiId}`)
        .set('Cookie', userCookie);

      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.data.isCompleted).toBe(false);

      // Linked live transaction deleted and bank balance restored
      const linkedTxs = await Transaction.find({ userId, emiRuleId: partialEmiId });
      expect(linkedTxs).toHaveLength(0);

      const accAfter = await BankAccount.findById(bankAccountId);
      expect(accAfter!.currentBalance).toBe(initialBalance);
    });
  });

  describe('Scenario 4: Idempotent Orphaned EMI Reconciliation', () => {
    let orphanTxId: string;

    it('creates an orphaned transaction with a non-existent emiRuleId and cleans it up safely', async () => {
      const dummyEmiId = '672000000000000000000999';

      // Create an orphaned historical EMI transaction
      const orphan = await Transaction.create({
        userId,
        type: TransactionType.EXPENSE,
        title: 'EMI: Deleted Old Loan',
        category: 'Loan / EMI',
        amount: 3500,
        currency: 'INR',
        date: new Date('2026-07-15'),
        accountId: bankAccountId,
        paymentMethod: PaymentMethod.UPI,
        paymentChannel: PaymentChannel.ONLINE,
        emiRuleId: dummyEmiId,
        isPastRecorded: true,
      });

      orphanTxId = orphan._id.toString();

      // Run reconciliation service directly
      const stats = await cleanupOrphanedEmiTransactions(userId);
      expect(stats.totalChecked).toBeGreaterThan(0);
      expect(stats.orphansDeleted).toBeGreaterThanOrEqual(1);

      // Verify the orphan is removed
      const checkOrphan = await Transaction.findById(orphanTxId);
      expect(checkOrphan).toBeNull();

      // Running reconciliation again should delete 0 records (idempotent)
      const stats2 = await cleanupOrphanedEmiTransactions(userId);
      expect(stats2.orphansDeleted).toBe(0);

      // Test the POST endpoint
      const endpointRes = await request(app)
        .post('/api/v1/emi/cleanup-orphaned')
        .set('Cookie', userCookie);

      expect(endpointRes.status).toBe(200);
      expect(endpointRes.body.success).toBe(true);
      expect(endpointRes.body.data.orphansDeleted).toBe(0);
    });
  });
});
