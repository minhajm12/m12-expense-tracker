import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { CreditCard } from '../models/CreditCard';
import { Transaction } from '../models/Transaction';
import { ImportBatch } from '../models/ImportBatch';
import { ImportPreviewSession } from '../models/ImportPreviewSession';
import {
  AccountType,
  CreditCardNetwork,
  PaymentChannel,
  PaymentMethod,
} from '@finora/shared';

function buildXlsBiff8Buffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const aoa = [
    ['Date', 'Particulars', 'Amount', 'Category', 'Status'],
    ['10-Jan-2026', 'Legacy Client Retainer', 12000, 'Freelance income', 'Received'],
    ['25-Jan-2026', 'Old Invoice Pending', 5000, 'Freelance income', 'Unpaid'],
    ['Total', '', 17000, '', ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xls' }) as Buffer;
}

function buildLiteralSummaryWorkbookBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};
  const set = (r: number, c: number, v: string | number) => {
    ws[XLSX.utils.encode_cell({ r, c })] = { t: typeof v === 'number' ? 'n' : 's', v };
  };
  // Left table: individual projects (no formula links!)
  set(0, 0, 'Project');
  set(0, 1, 'Date');
  set(0, 2, 'Amount');
  set(1, 0, 'Site One');
  set(1, 1, '05-Jan-2026');
  set(1, 2, 10000);
  set(2, 0, 'Site Two');
  set(2, 1, '18-Jan-2026');
  set(2, 2, 8000);
  set(3, 0, 'App Logo');
  set(3, 1, '10-Feb-2026');
  set(3, 2, 6000);

  // Right table: plain LITERAL numbers (no formulas at all!)
  set(0, 4, 'Month');
  set(0, 5, 'Freelance');
  set(0, 6, 'Salary');
  set(0, 7, 'Total');
  set(1, 4, 'January');
  set(1, 5, 18000);
  set(1, 6, 40000);
  set(1, 7, 58000);
  set(2, 4, 'February');
  set(2, 5, 6000);
  set(2, 6, 40000);
  set(2, 7, 46000);
  set(3, 4, 'Grand Total');
  set(3, 5, 24000);
  set(3, 6, 80000);
  set(3, 7, 104000);

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 4, c: 7 } });
  XLSX.utils.book_append_sheet(wb, ws, '2026');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function buildMissingDateSectionBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['JANUARY 2026'],
    ['Project', 'Amount', 'Status'],
    ['No Date Project', 9500, 'Received'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Projects');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Financial Data Import — Edge Cases & Failure Recovery', () => {
  let mongoServer: MongoMemoryServer;
  let token = '';
  let userId = '';
  let bankId = '';
  let cardId = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Edge Case Tester',
      email: 'import-edge@m12.test',
      password: 'Password123!',
      currency: 'INR',
      requireVerification: false,
    });
    token = reg.body.data.token;
    userId = reg.body.data.user.id || reg.body.data.user._id;

    const acc = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        accountName: 'Axis Bank',
        bankName: 'Axis',
        accountType: AccountType.SAVINGS,
        openingBalance: 10000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    bankId = acc.body.data.id || acc.body.data._id;

    const card = await request(app)
      .post('/api/v1/credit-cards')
      .set('Authorization', `Bearer ${token}`)
      .send({
        cardNickname: 'HDFC Regalia',
        issuingBank: 'HDFC',
        network: CreditCardNetwork.VISA,
        lastFourDigits: '9999',
        creditLimit: 100000,
        billingCycleClosingDay: 15,
        paymentDueDay: 5,
        openingOutstanding: 0,
        openingOutstandingDate: '2026-01-01',
      });
    cardId = card.body.data.id || card.body.data._id;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('parses legacy binary .xls (BIFF8) files, excludes Total row, isolates Unpaid', async () => {
    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${token}`)
      .field('defaultType', 'income')
      .attach('file', buildXlsBiff8Buffer(), {
        filename: 'legacy-2026.xls',
        contentType: 'application/vnd.ms-excel',
      });
    expect(parseRes.status).toBe(200);
    expect(parseRes.body.data.fileInfo.format).toBe('xls');

    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
      });
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.data.rows.length).toBe(2);
    expect(analyzeRes.body.data.excludedSummaryRows.length).toBe(1);
    expect(analyzeRes.body.data.rows.filter((r: any) => r.validationStatus === 'pending').length).toBe(1);
  });

  it('excludes Freelance literal summary totals even WITHOUT Excel formulas', async () => {
    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${token}`)
      .field('defaultType', 'income')
      .attach('file', buildLiteralSummaryWorkbookBuffer(), {
        filename: 'literal-summary.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(parseRes.status).toBe(200);

    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
        salaryDay: 1,
      });
    expect(analyzeRes.status).toBe(200);
    const rows = analyzeRes.body.data.rows;
    // 3 individual projects + 2 literal monthly salaries = 5 (NO Freelance summary, NO Total, NO Grand Total!)
    expect(rows.length).toBe(5);
    expect(rows.filter((r: any) => r.isMonthlySalaryEntry).length).toBe(2);
    expect(rows.some((r: any) => /total/i.test(r.title))).toBe(false);
    expect(rows.some((r: any) => /freelance/i.test(r.title))).toBe(false);
  });

  it('defaults missing row dates inside a month section to the 1st of that month and flags them inferred', async () => {
    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${token}`)
      .field('defaultType', 'income')
      .attach('file', buildMissingDateSectionBuffer(), {
        filename: 'missing-dates.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    expect(parseRes.status).toBe(200);

    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
      });
    expect(analyzeRes.status).toBe(200);
    const row = analyzeRes.body.data.rows[0];
    expect(row.date).toBe('2026-01-01');
    expect(row.isSuggestedDate).toBe(true);
    expect(row.validationStatus).toBe('valid');
    expect(row.selected).toBe(true);
    expect(row.suggestedDateReason).toMatch(/1st of January 2026/i);
  });

  it('handles normal & past Credit Card expenses, Category Wise & Financial Reports accurately', async () => {
    const commitRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        clientRequestId: 'req-cc-edge-001',
        defaultType: 'expense',
        filename: 'cc-expenses.csv',
        fileFormat: 'csv',
        rows: [
          {
            rowKey: 'c1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'expense',
            date: '2026-04-10',
            title: 'Card Past Dinner',
            amount: 3000,
            category: 'Food',
            paymentMethod: PaymentMethod.CREDIT_CARD,
            paymentChannel: PaymentChannel.OFFLINE,
            creditCardId: cardId,
            isPastTransaction: true,
          },
          {
            rowKey: 'c2',
            sheetName: 'Sheet1',
            rowNumber: 3,
            type: 'expense',
            date: '2026-04-12',
            title: 'Card Live Laptop',
            amount: 12000,
            category: 'Shopping',
            paymentMethod: PaymentMethod.CREDIT_CARD,
            paymentChannel: PaymentChannel.ONLINE,
            creditCardId: cardId,
            isPastTransaction: false,
          },
        ],
      });
    expect(commitRes.status).toBe(201);
    const batchId = commitRes.body.data.batch.id;

    // Outstanding increases by ONLY ₹12,000 (past ₹3,000 does NOT touch card balance!)
    const cardAfter = await CreditCard.findById(cardId);
    expect(cardAfter?.currentOutstanding).toBe(12000);
    expect(cardAfter?.availableCredit).toBe(88000);

    // Category Wise analytics for April 2026 MUST include BOTH past Food (3,000) and live Shopping (12,000)!
    const catRes = await request(app)
      .get('/api/v1/categories/analytics?type=expense&month=2026-04')
      .set('Authorization', `Bearer ${token}`);
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.totalAmount).toBe(15000);

    // Financial Report for April 2026 MUST include ₹15,000 total expenses!
    const repRes = await request(app)
      .get('/api/v1/reports?startDate=2026-04-01&endDate=2026-04-30')
      .set('Authorization', `Bearer ${token}`);
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.summary.totalExpenses).toBe(15000);

    // Delete batch -> Card outstanding MUST return to ₹0 and available credit to ₹100,000!
    const delRes = await request(app)
      .delete(`/api/v1/imports/batches/${batchId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(delRes.status).toBe(200);
    const cardRestored = await CreditCard.findById(cardId);
    expect(cardRestored?.currentOutstanding).toBe(0);
    expect(cardRestored?.availableCredit).toBe(100000);
  });

  it('prevents concurrent double-delete from reversing balances twice', async () => {
    const commitRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        clientRequestId: 'req-concurrent-del-001',
        defaultType: 'income',
        filename: 'concurrent-test.csv',
        fileFormat: 'csv',
        rows: [
          {
            rowKey: 'cd1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'income',
            date: '2026-05-01',
            title: 'Live Bonus',
            amount: 4000,
            category: 'Salary',
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: bankId,
            isPastTransaction: false,
          },
        ],
      });
    expect(commitRes.status).toBe(201);
    const batchId = commitRes.body.data.batch.id;
    expect((await BankAccount.findById(bankId))?.currentBalance).toBe(14000);

    // Fire two concurrent DELETE requests simultaneously!
    const [r1, r2] = await Promise.all([
      request(app).delete(`/api/v1/imports/batches/${batchId}`).set('Authorization', `Bearer ${token}`).send({}),
      request(app).delete(`/api/v1/imports/batches/${batchId}`).set('Authorization', `Bearer ${token}`).send({}),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    // Balance MUST be reversed EXACTLY ONCE back to 10,000!
    expect((await BankAccount.findById(bankId))?.currentBalance).toBe(10000);
  });

  it('recovers batch status cleanly when a deletion error occurs and allows safe retry', async () => {
    const commitRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${token}`)
      .send({
        clientRequestId: 'req-fail-recovery-001',
        defaultType: 'expense',
        filename: 'fail-recovery.csv',
        fileFormat: 'csv',
        rows: [
          {
            rowKey: 'fr1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'expense',
            date: '2026-05-05',
            title: 'Live Office Rent',
            amount: 2500,
            category: 'Rent',
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: bankId,
            isPastTransaction: false,
          },
        ],
      });
    expect(commitRes.status).toBe(201);
    const batchId = commitRes.body.data.batch.id;
    expect((await BankAccount.findById(bankId))?.currentBalance).toBe(7500);

    // Simulate a database failure during Transaction.deleteMany
    const spy = vi.spyOn(Transaction, 'deleteMany').mockRejectedValueOnce(new Error('Simulated DB outage'));

    const failedDel = await request(app)
      .delete(`/api/v1/imports/batches/${batchId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(failedDel.status).toBe(500);
    spy.mockRestore();

    // Batch status MUST have recovered to 'completed', transaction still exists, balance unchanged (7,500)!
    const afterFailBatch = await ImportBatch.findById(batchId);
    expect(afterFailBatch?.status).toBe('completed');
    expect(await Transaction.countDocuments({ userId, importBatchId: batchId })).toBe(1);
    expect((await BankAccount.findById(bankId))?.currentBalance).toBe(7500);

    // Now retry succeeds cleanly and restores balance to 10,000 ONCE!
    const retryDel = await request(app)
      .delete(`/api/v1/imports/batches/${batchId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(retryDel.status).toBe(200);
    expect((await BankAccount.findById(bankId))?.currentBalance).toBe(10000);
  });

  it('cleans up ImportBatch and ImportPreviewSession on Reset All Financial Data', async () => {
    const resetRes = await request(app)
      .post('/api/v1/settings/reset-all-financial-data')
      .set('Authorization', `Bearer ${token}`)
      .send({
        confirmationPhrase: 'RESET MY DATA',
        password: 'Password123!',
      });
    expect(resetRes.status).toBe(200);
    expect(await ImportBatch.countDocuments({ userId })).toBe(0);
    expect(await ImportPreviewSession.countDocuments({ userId })).toBe(0);
  });
});
