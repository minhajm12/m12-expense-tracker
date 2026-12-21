import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { CashAccount } from '../models/CashAccount';
import { Transaction } from '../models/Transaction';
import { ImportBatch } from '../models/ImportBatch';
import {
  AccountType,
  PaymentChannel,
  PaymentMethod,
  TransactionType,
  formatDateToInput,
  parseSpreadsheetAmount,
  parseSpreadsheetDate,
} from '@finora/shared';

function buildPhase34WorkbookBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};

  const setCell = (r: number, c: number, v: string | number, f?: string, z?: string) => {
    const addr = XLSX.utils.encode_cell({ r, c });
    const cell: XLSX.CellObject = {
      t: typeof v === 'number' ? 'n' : 's',
      v,
    };
    if (f) cell.f = f;
    if (z) cell.z = z;
    ws[addr] = cell;
  };

  // Left-side monthly freelance project tables (Cols A-D, 0..3)
  setCell(0, 0, 'Freelance Projects 2026');
  const sections: Array<{ month: string; rows: Array<[string, string, number, string]> }> = [
    {
      month: 'JANUARY',
      rows: [['Health Pro Website', '12-Jan-2026', 18000, 'Received']],
    },
    {
      month: 'FEBRUARY',
      rows: [['KDG Motion x2', '23-Feb-2026', 4000, 'Received']],
    },
    {
      month: 'MARCH',
      rows: [
        ['Pera Branding', '26-Mar-2026', 14000, 'Received'],
        ['Pending App UI', '28-Mar-2026', 7500, 'Pending'],
      ],
    },
    {
      month: 'AUGUST',
      rows: [['Battalion Logo', '11-Aug-2026', 3000, 'Received']],
    },
    {
      month: 'OCTOBER',
      rows: [
        ['X-Foundry Web', '12-Oct-2026', 10000, 'Received'],
        ['Ospero Web UI', '20-Oct-2026', 5000, 'Received'],
      ],
    },
    {
      month: 'NOVEMBER',
      rows: [['Chai & Co Design', '3-Nov-2026', 2800, 'Received']],
    },
  ];

  let curRow = 1;
  for (const sec of sections) {
    setCell(curRow, 0, sec.month);
    curRow++;
    setCell(curRow, 0, 'Project');
    setCell(curRow, 1, 'Date');
    setCell(curRow, 2, 'Amount');
    setCell(curRow, 3, 'Status');
    curRow++;
    for (const [proj, dateStr, amt, status] of sec.rows) {
      setCell(curRow, 0, proj);
      setCell(curRow, 1, dateStr);
      setCell(curRow, 2, amt);
      setCell(curRow, 3, status);
      curRow++;
    }
    curRow++; // blank spacer row
  }

  // Right-side Monthly Income Summary (Cols F-I, 5..8) — blank column E (index 4)
  setCell(0, 5, 'Monthly Income Summary');
  setCell(1, 5, 'Month');
  setCell(1, 6, 'Freelance');
  setCell(1, 7, 'Salary');
  setCell(1, 8, 'Total');

  const summaryData: Array<[string, number, number]> = [
    ['January', 18000, 35000],
    ['February', 4000, 35000],
    ['March', 14000, 35000],
    ['April', 0, 35000],
    ['August', 3000, 35000],
    ['October', 15000, 35000],
    ['November', 2800, 35000],
  ];

  for (let i = 0; i < summaryData.length; i++) {
    const r = 2 + i;
    const [mon, fl, sal] = summaryData[i];
    setCell(r, 5, mon);
    setCell(r, 6, fl, `SUMIF(A1:A30,"${mon}",C1:C30)`);
    setCell(r, 7, sal); // Literal individual monthly salary entry!
    setCell(r, 8, fl + sal, `SUM(G${r + 1}:H${r + 1})`);
  }

  // Annual Total row — MUST NEVER be imported!
  const totRow = 2 + summaryData.length;
  setCell(totRow, 5, 'Annual Total');
  setCell(totRow, 6, 56800, 'SUM(G3:G9)');
  setCell(totRow, 7, 245000, 'SUM(H3:H9)');
  setCell(totRow, 8, 301800, 'SUM(I3:I9)');

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(curRow, totRow + 1), c: 8 } });
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 0, c: 5 }, e: { r: 0, c: 8 } },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Income 2026');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function buildCsvBuffer(rows: string[][]): Buffer {
  const csv = rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
  return Buffer.from(csv, 'utf8');
}

describe('Financial Data Import Module — Comprehensive Suite', () => {
  let mongoServer: MongoMemoryServer;
  let tokenA = '';
  let userAId = '';
  let tokenB = '';
  let sbiAccountId = '';
  let hdfcAccountId = '';
  let userBAccountId = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    // Register User A
    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Import Tester A',
      email: 'import-a@m12.test',
      password: 'Password123!',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regA.status).toBe(201);
    tokenA = regA.body.data.token;
    userAId = regA.body.data.user.id || regA.body.data.user._id;

    // Register User B (for multi-user isolation tests)
    const regB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Import Tester B',
      email: 'import-b@m12.test',
      password: 'Password123!',
      currency: 'INR',
      requireVerification: false,
    });
    expect(regB.status).toBe(201);
    tokenB = regB.body.data.token;

    // Create Bank Accounts for User A
    const acc1 = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountName: 'SBI Main',
        bankName: 'State Bank of India',
        accountType: AccountType.SAVINGS,
        openingBalance: 50000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    sbiAccountId = acc1.body.data.id || acc1.body.data._id;

    const acc2 = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountName: 'HDFC Secondary',
        bankName: 'HDFC Bank',
        accountType: AccountType.SAVINGS,
        openingBalance: 20000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    hdfcAccountId = acc2.body.data.id || acc2.body.data._id;

    // Create Bank Account for User B
    const accB = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        accountName: 'User B Vault',
        bankName: 'ICICI',
        accountType: AccountType.SAVINGS,
        openingBalance: 10000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    userBAccountId = accB.body.data.id || accB.body.data._id;

    // Seed Personal Cash account at ₹5,000
    await CashAccount.create({
      userId: userAId,
      openingBalance: 5000,
      openingBalanceDate: new Date('2026-01-01T12:00:00Z'),
      currentBalance: 5000,
      currency: 'INR',
      adjustments: [],
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  describe('0. Pure Parser Helpers & Security Validation', () => {
    it('parses diverse dates and amounts safely without timezone drift', () => {
      expect(parseSpreadsheetDate('12-Jan-2026').isoDate).toBe('2026-01-12');
      expect(parseSpreadsheetDate('3-Nov-2026').isoDate).toBe('2026-11-03');
      expect(parseSpreadsheetDate('23-Feb-2026').isoDate).toBe('2026-02-23');
      expect(parseSpreadsheetDate('2025-12-31').isoDate).toBe('2025-12-31');
      expect(parseSpreadsheetDate('15/08/2026').isoDate).toBe('2026-08-15');
      // Excel serial for 2026-01-12 = 46034
      expect(parseSpreadsheetDate(46034, '12-Jan-2026', 'n', 'dd-mmm-yyyy').isoDate).toBe('2026-01-12');

      expect(parseSpreadsheetAmount('₹18,000')).toBe(18000);
      expect(parseSpreadsheetAmount('Rs. 1,25,450.75')).toBe(125450.75);
      expect(parseSpreadsheetAmount('(500.50)')).toBe(-500.5);
      expect(parseSpreadsheetAmount('=SUM(A1:A5)')).toBeNull();
    });

    it('rejects unsupported extensions, corrupted xlsx, and binary csv uploads', async () => {
      const badExt = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('file', Buffer.from('hello'), { filename: 'malware.exe', contentType: 'application/octet-stream' });
      expect(badExt.status).toBe(400);
      expect(badExt.body.error.code).toBe('UNSUPPORTED_FILE_FORMAT');

      const fakeXlsx = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('file', Buffer.from('not-a-real-zip'), { filename: 'fake.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      expect(fakeXlsx.status).toBe(400);
      expect(fakeXlsx.body.error.code).toBe('CORRUPTED_FILE');

      const binaryCsv = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .attach('file', Buffer.from([0x00, 0x01, 0x02, 0x03]), { filename: 'bin.csv', contentType: 'text/csv' });
      expect(binaryCsv.status).toBe(400);
      expect(binaryCsv.body.error.code).toBe('CORRUPTED_FILE');
    });
  });

  describe('1. Phase 3.4 Spreadsheet: Summary Exclusion, Salary Extraction & Pending Projects', () => {
    let phase34SessionId = '';
    let analyzedRows: any[] = [];
    let phase34BatchId = '';
    const clientReqId = 'req-phase34-batch-001';

    it('parses left freelance tables + right monthly income summary cleanly', async () => {
      const buf = buildPhase34WorkbookBuffer();
      const parseRes = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .field('defaultType', 'income')
        .attach('file', buf, {
          filename: 'freelance-income-2026.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(parseRes.status).toBe(200);
      expect(parseRes.body.data.sheets.length).toBe(1);
      phase34SessionId = parseRes.body.data.sessionId;

      const tables = parseRes.body.data.sheets[0].tables;
      const txTable = tables.find((t: any) => t.classification === 'transactions');
      const matrixTable = tables.find((t: any) => t.classification === 'summary_matrix');

      expect(txTable).toBeDefined();
      expect(matrixTable).toBeDefined();
      expect(matrixTable.defaultInclude).toBe(false);

      const flCol = matrixTable.summaryColumns.find((c: any) => c.header.toLowerCase() === 'freelance');
      const salCol = matrixTable.summaryColumns.find((c: any) => c.header.toLowerCase() === 'salary');
      const totCol = matrixTable.summaryColumns.find((c: any) => c.header.toLowerCase() === 'total');

      expect(flCol.action).toMatch(/exclude_/);
      expect(salCol.action).toBe('extract_monthly_entry');
      expect(totCol.action).toBe('exclude_total');
    });

    it('excludes freelance summaries, grand totals, annual totals; isolates pending; imports individual projects & monthly salaries', async () => {
      const analyzeRes = await request(app)
        .post('/api/v1/imports/analyze')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sessionId: phase34SessionId,
          defaultType: 'income',
          defaultPastTransaction: true,
          salaryDay: 28,
        });

      expect(analyzeRes.status).toBe(200);
      analyzedRows = analyzeRes.body.data.rows;
      const excluded = analyzeRes.body.data.excludedSummaryRows;

      // 7 received freelance projects + 1 pending project + 7 monthly salaries = 15 individual candidate rows
      expect(analyzedRows.length).toBe(15);

      const receivedProjects = analyzedRows.filter((r) => !r.isMonthlySalaryEntry && r.validationStatus === 'valid');
      const pendingProjects = analyzedRows.filter((r) => r.validationStatus === 'pending');
      const salaryRows = analyzedRows.filter((r) => r.isMonthlySalaryEntry);

      expect(receivedProjects.length).toBe(7);
      expect(pendingProjects.length).toBe(1);
      expect(pendingProjects[0].title).toBe('Pending App UI');
      expect(pendingProjects[0].selected).toBe(false);
      expect(salaryRows.length).toBe(7);

      // Verify specific freelance project dates & amounts
      const healthPro = receivedProjects.find((r) => r.title === 'Health Pro Website');
      expect(healthPro.date).toBe('2026-01-12');
      expect(healthPro.amount).toBe(18000);
      expect(healthPro.category).toBe('Freelance income');

      const chai = receivedProjects.find((r) => r.title === 'Chai & Co Design');
      expect(chai.date).toBe('2026-11-03');
      expect(chai.amount).toBe(2800);

      // Verify salary dates use confirmed salaryDay=28
      const janSal = salaryRows.find((r) => r.date === '2026-01-28');
      expect(janSal).toBeDefined();
      expect(janSal.amount).toBe(35000);
      expect(janSal.category).toBe('Salary');

      // Verify Annual Total & Freelance totals & Grand totals are ALL in excludedSummaryRows
      expect(excluded.some((e: any) => /annual total/i.test(e.rawSummary))).toBe(true);
      expect(excluded.some((e: any) => /freelance/i.test(e.rawSummary))).toBe(true);
      expect(excluded.some((e: any) => /total/i.test(e.rawSummary))).toBe(true);
      expect(analyzedRows.some((r) => /total/i.test(r.title))).toBe(false);
    });

    it('blocks importing pending income as received income server-side', async () => {
      const pending = analyzedRows.find((r) => r.validationStatus === 'pending');
      const badCommit = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sessionId: phase34SessionId,
          clientRequestId: 'req-pending-block-test',
          defaultType: 'income',
          rows: [
            {
              rowKey: pending.rowKey,
              sheetName: pending.sheetName,
              rowNumber: pending.rowNumber,
              type: 'income',
              date: pending.date,
              title: pending.title,
              amount: pending.amount,
              category: pending.category,
              paymentMethod: PaymentMethod.OTHER,
              paymentChannel: PaymentChannel.OFFLINE,
              isPastTransaction: true,
              paymentStatusRaw: 'Pending',
              paymentStatusConfirmedReceived: false,
            },
          ],
        });

      expect(badCommit.status).toBe(400);
      expect(badCommit.body.error.code).toBe('IMPORT_VALIDATION_FAILED');
    });

    it('commits approved 14 past income transactions WITHOUT modifying bank or cash balances', async () => {
      const approved = analyzedRows.filter((r) => r.selected && r.validationStatus === 'valid');
      expect(approved.length).toBe(14); // 7 projects + 7 monthly salaries

      const commitRes = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sessionId: phase34SessionId,
          clientRequestId: clientReqId,
          defaultType: 'income',
          summaryRowsExcluded: 14,
          pendingRowsSkipped: 1,
          rows: approved.map((r) => ({
            rowKey: r.rowKey,
            sheetName: r.sheetName,
            rowNumber: r.rowNumber,
            type: r.type,
            date: r.date,
            title: r.title,
            amount: r.amount,
            category: r.category,
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: sbiAccountId,
            isPastTransaction: true, // Mark as Past!
            paymentStatusRaw: r.paymentStatusRaw,
            paymentStatusConfirmedReceived: true,
            fingerprint: r.fingerprint,
            isMonthlySalaryEntry: r.isMonthlySalaryEntry,
          })),
        });

      expect(commitRes.status).toBe(201);
      expect(commitRes.body.data.importedCount).toBe(14);
      expect(commitRes.body.data.pastTransactionCount).toBe(14);
      expect(commitRes.body.data.normalTransactionCount).toBe(0);
      phase34BatchId = commitRes.body.data.batch.id;

      // SBI bank balance MUST remain ₹50,000 and Cash MUST remain ₹5,000!
      const sbi = await BankAccount.findById(sbiAccountId);
      const cash = await CashAccount.findOne({ userId: userAId });
      expect(sbi?.currentBalance).toBe(50000);
      expect(cash?.currentBalance).toBe(5000);

      // Reports MUST include past income for Jan 2026 (18,000 freelance + 35,000 salary = 53,000)!
      const janReport = await request(app)
        .get('/api/v1/reports/income-summary?month=2026-01')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(janReport.status).toBe(200);
      expect(janReport.body.data.totalMonthlyIncome).toBe(53000);

      // Re-submitting with same clientRequestId must be strictly idempotent!
      const retryRes = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          clientRequestId: clientReqId,
          defaultType: 'income',
          rows: approved.slice(0, 1).map((r) => ({
            rowKey: r.rowKey,
            sheetName: r.sheetName,
            rowNumber: r.rowNumber,
            type: r.type,
            date: r.date,
            title: r.title,
            amount: r.amount,
            category: r.category,
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: sbiAccountId,
            isPastTransaction: true,
          })),
        });
      expect(retryRes.status).toBe(200);
      expect(retryRes.body.data.alreadyProcessed).toBe(true);
      expect(await Transaction.countDocuments({ userId: userAId, importBatchId: phase34BatchId })).toBe(14);
    });

    it('detects exact & fuzzy duplicates when re-uploading the same file with new rows added', async () => {
      // Re-upload identical Phase 3.4 workbook — all 14 already-imported records must be detected as exact duplicates!
      const parse2 = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .field('defaultType', 'income')
        .attach('file', buildPhase34WorkbookBuffer(), {
          filename: 'freelance-income-2026.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
      expect(parse2.body.data.previousBatchMatch).toBeTruthy();

      const analyze2 = await request(app)
        .post('/api/v1/imports/analyze')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sessionId: parse2.body.data.sessionId,
          defaultType: 'income',
          defaultPastTransaction: true,
          salaryDay: 28,
        });
      const dupRows = analyze2.body.data.rows.filter((r: any) => r.duplicateStatus === 'exact_duplicate');
      expect(dupRows.length).toBe(14);
      expect(dupRows.every((r: any) => r.selected === false)).toBe(true);

      // Fuzzy match check ("HEALTHPRO WEBSITE" vs existing "Health Pro Website")
      const fuzzyRes = await request(app)
        .post('/api/v1/imports/check-duplicates')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          rows: [
            { rowKey: 'f1', type: 'income', date: '2026-01-12', title: 'HEALTHPRO WEBSITE', amount: 18000 },
            { rowKey: 'f2', type: 'income', date: '2026-01-14', title: 'Health Pro Website', amount: 18000 },
            { rowKey: 'f3', type: 'income', date: '2026-12-01', title: 'Brand New Client', amount: 9999 },
          ],
        });
      const resMap = new Map(fuzzyRes.body.data.results.map((x: any) => [x.rowKey, x]));
      expect((resMap.get('f1') as any).duplicateStatus).toBe('exact_duplicate');
      expect((resMap.get('f2') as any).duplicateStatus).toBe('possible_duplicate');
      expect((resMap.get('f3') as any).duplicateStatus).toBe('new');
    });
  });

  describe('2. Normal vs Past Expense, Mixed Batch, Balance Reconciliation & Safe Batch Deletion', () => {
    let manualTxId = '';
    let mixedBatchId = '';
    let expenseBatchId = '';

    it('creates manual transaction, imports mixed past/normal batch, verifies exact balance effects', async () => {
      // Manual expense of ₹1,000 on HDFC (20,000 - 1,000 = 19,000)
      const manual = await request(app)
        .post('/api/v1/transactions')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          type: TransactionType.EXPENSE,
          title: 'Manual Grocery Run',
          amount: 1000,
          date: '2026-06-05',
          category: 'Groceries',
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: hdfcAccountId,
          isPastRecorded: false,
        });
      expect(manual.status).toBe(201);
      manualTxId = manual.body.data.id;

      // Mixed Batch: 1 Past Expense (₹5,000 SBI), 1 Normal Expense (₹2,000 HDFC), 1 Normal Cash Expense (₹500)
      const mixedCommit = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          clientRequestId: 'req-mixed-batch-002',
          defaultType: 'expense',
          filename: 'mixed-expenses.csv',
          fileFormat: 'csv',
          rows: [
            {
              rowKey: 'm1',
              sheetName: 'Sheet1',
              rowNumber: 2,
              type: 'expense',
              date: '2026-02-15',
              title: 'Historical Laptop Repair',
              amount: 5000,
              category: 'Other expenses',
              paymentMethod: PaymentMethod.BANK_TRANSFER,
              paymentChannel: PaymentChannel.ONLINE,
              accountId: sbiAccountId,
              isPastTransaction: true,
            },
            {
              rowKey: 'm2',
              sheetName: 'Sheet1',
              rowNumber: 3,
              type: 'expense',
              date: '2026-06-10',
              title: 'Cloud Hosting June',
              amount: 2000,
              category: 'Subscriptions',
              paymentMethod: PaymentMethod.UPI,
              paymentChannel: PaymentChannel.ONLINE,
              accountId: hdfcAccountId,
              isPastTransaction: false,
            },
            {
              rowKey: 'm3',
              sheetName: 'Sheet1',
              rowNumber: 4,
              type: 'expense',
              date: '2026-06-11',
              title: 'Local Taxi Cash',
              amount: 500,
              category: 'Transportation',
              paymentMethod: PaymentMethod.CASH,
              paymentChannel: PaymentChannel.OFFLINE,
              isPastTransaction: false,
            },
          ],
        });

      expect(mixedCommit.status).toBe(201);
      mixedBatchId = mixedCommit.body.data.batch.id;

      // SBI MUST still be 50,000 (past expense ignored!)
      // HDFC MUST be 20,000 - 1,000 (manual) - 2,000 (normal import) = 17,000!
      // Cash MUST be 5,000 - 500 = 4,500!
      expect((await BankAccount.findById(sbiAccountId))?.currentBalance).toBe(50000);
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(17000);
      expect((await CashAccount.findOne({ userId: userAId }))?.currentBalance).toBe(4500);

      // Historical Expense report MUST include ₹5,000 for Feb 2026!
      const febExpReport = await request(app)
        .get('/api/v1/reports/expenses-summary?month=2026-02')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(febExpReport.status).toBe(200);
      expect(febExpReport.body.data.totalExpenses).toBe(5000);

      // Second independent normal batch on HDFC (-₹1,500 -> HDFC 15,500)
      const batchB = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          clientRequestId: 'req-batch-b-003',
          defaultType: 'expense',
          filename: 'batch-b.csv',
          fileFormat: 'csv',
          rows: [
            {
              rowKey: 'b1',
              sheetName: 'Sheet1',
              rowNumber: 2,
              type: 'expense',
              date: '2026-06-15',
              title: 'Batch B Coffee',
              amount: 1500,
              category: 'Food',
              paymentMethod: PaymentMethod.UPI,
              paymentChannel: PaymentChannel.ONLINE,
              accountId: hdfcAccountId,
              isPastTransaction: false,
            },
          ],
        });
      expect(batchB.status).toBe(201);
      expenseBatchId = batchB.body.data.batch.id;
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(15500);
    });

    it('blocks deleting batch when external refund depends on it, and flags edited transactions', async () => {
      const hostingTx = await Transaction.findOne({ userId: userAId, importBatchId: mixedBatchId, title: 'Cloud Hosting June' });
      expect(hostingTx).toBeTruthy();

      // Create an external linked refund against the imported expense
      const refund = await request(app)
        .post('/api/v1/transactions')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          type: TransactionType.INCOME,
          title: 'Hosting Refund',
          amount: 500,
          date: '2026-06-12',
          category: 'Refunds received',
          paymentMethod: PaymentMethod.UPI,
          paymentChannel: PaymentChannel.ONLINE,
          accountId: hdfcAccountId,
          originalExpenseId: hostingTx!._id.toString(),
          refundClassification: 'linked_refund',
        });
      expect(refund.status).toBe(201);
      const refundId = refund.body.data.id;

      // Deletion must be blocked!
      const blockedDel = await request(app)
        .delete(`/api/v1/imports/batches/${mixedBatchId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({});
      expect(blockedDel.status).toBe(409);
      expect(blockedDel.body.error.code).toBe('BATCH_HAS_DEPENDENCIES');

      // Delete the external refund so we can proceed cleanly
      await request(app).delete(`/api/v1/transactions/${refundId}`).set('Authorization', `Bearer ${tokenA}`);

      // Edit the imported transaction (change amount 2000 -> 2500 => HDFC 15,000)
      const editRes = await request(app)
        .patch(`/api/v1/transactions/${hostingTx!._id.toString()}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ amount: 2500 });
      expect(editRes.status).toBe(200);
      expect(editRes.body.data.importEditedAfterImport).toBe(true);
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(15000);

      // Deleting without acknowledging edited tx returns 409
      const unackDel = await request(app)
        .delete(`/api/v1/imports/batches/${mixedBatchId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ acknowledgeEditedTransactions: false });
      expect(unackDel.status).toBe(409);
      expect(unackDel.body.error.code).toBe('EDITED_TRANSACTIONS_CONFIRM_REQUIRED');

      // Now delete WITH acknowledgment!
      const okDel = await request(app)
        .delete(`/api/v1/imports/batches/${mixedBatchId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ acknowledgeEditedTransactions: true });
      expect(okDel.status).toBe(200);
      expect(okDel.body.data.deletedTransactionCount).toBe(3);

      // Verify:
      // - Manual tx still exists!
      // - Batch B tx still exists!
      // - Mixed batch txs are GONE!
      // - SBI balance still 50,000 (past expense deletion didn't change it!)
      // - HDFC balance restored to 20,000 - 1,000 (manual) - 1,500 (batch B) = 17,500!
      // - Cash restored to 5,000!
      expect(await Transaction.findById(manualTxId)).toBeTruthy();
      expect(await Transaction.countDocuments({ userId: userAId, importBatchId: expenseBatchId })).toBe(1);
      expect(await Transaction.countDocuments({ userId: userAId, importBatchId: mixedBatchId })).toBe(0);
      expect((await BankAccount.findById(sbiAccountId))?.currentBalance).toBe(50000);
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(17500);
      expect((await CashAccount.findOne({ userId: userAId }))?.currentBalance).toBe(5000);

      // Audit history preserved with deleted status
      const deletedBatch = await ImportBatch.findById(mixedBatchId);
      expect(deletedBatch?.status).toBe('deleted');
      expect(deletedBatch?.deletedAt).toBeDefined();

      // Repeated deletion MUST be rejected with NO extra balance reversal!
      const secondDel = await request(app)
        .delete(`/api/v1/imports/batches/${mixedBatchId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ acknowledgeEditedTransactions: true });
      expect(secondDel.status).toBe(409);
      expect(secondDel.body.error.code).toBe('BATCH_ALREADY_DELETED');
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(17500);
    });

    it('reconciles balance cleanly when toggling isPastRecorded on an imported transaction', async () => {
      const batchBTx = await Transaction.findOne({ userId: userAId, importBatchId: expenseBatchId });
      expect(batchBTx).toBeTruthy();
      // Currently normal ₹1,500 on HDFC => HDFC is 17,500.
      // Mark as past -> HDFC should increase by 1,500 to 19,000!
      const toPast = await request(app)
        .patch(`/api/v1/transactions/${batchBTx!._id.toString()}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ isPastRecorded: true });
      expect(toPast.status).toBe(200);
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(19000);

      // Toggle back to normal -> HDFC returns to 17,500 exactly once!
      const toNormal = await request(app)
        .patch(`/api/v1/transactions/${batchBTx!._id.toString()}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ isPastRecorded: false });
      expect(toNormal.status).toBe(200);
      expect((await BankAccount.findById(hdfcAccountId))?.currentBalance).toBe(17500);
    });

    it('rejects unknown categories instead of auto-creating them', async () => {
      const badCat = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          clientRequestId: 'req-bad-cat-test',
          defaultType: 'expense',
          rows: [
            {
              rowKey: 'bc1',
              sheetName: 'Sheet1',
              rowNumber: 2,
              type: 'expense',
              date: '2026-06-20',
              title: 'Mystery Item',
              amount: 100,
              category: 'TotallyInventedCategoryXYZ',
              paymentMethod: PaymentMethod.OTHER,
              paymentChannel: PaymentChannel.OFFLINE,
              isPastTransaction: true,
            },
          ],
        });
      expect(badCat.status).toBe(400);
      expect(badCat.body.error.code).toBe('IMPORT_VALIDATION_FAILED');
    });
  });

  describe('3. User Isolation, CSV Import & Performance', () => {
    it('prevents cross-user access to batches, sessions, and bank accounts', async () => {
      const userABatches = await request(app)
        .get('/api/v1/imports/batches')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(userABatches.body.data.length).toBeGreaterThanOrEqual(2);
      const targetBatchId = userABatches.body.data[0].id;

      // User B sees 0 batches
      const userBBatches = await request(app)
        .get('/api/v1/imports/batches')
        .set('Authorization', `Bearer ${tokenB}`);
      expect(userBBatches.body.data.length).toBe(0);

      // User B cannot inspect or delete User A's batch
      const detailB = await request(app)
        .get(`/api/v1/imports/batches/${targetBatchId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(detailB.status).toBe(404);

      const previewB = await request(app)
        .get(`/api/v1/imports/batches/${targetBatchId}/deletion-preview`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(previewB.status).toBe(404);

      const delB = await request(app)
        .delete(`/api/v1/imports/batches/${targetBatchId}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({});
      expect(delB.status).toBe(404);

      // User A cannot import into User B's bank account
      const stealAcc = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          clientRequestId: 'req-cross-user-account',
          defaultType: 'expense',
          rows: [
            {
              rowKey: 's1',
              sheetName: 'Sheet1',
              rowNumber: 2,
              type: 'expense',
              date: '2026-06-22',
              title: 'Cross Account Attempt',
              amount: 100,
              category: 'Food',
              paymentMethod: PaymentMethod.UPI,
              paymentChannel: PaymentChannel.ONLINE,
              accountId: userBAccountId,
              isPastTransaction: false,
            },
          ],
        });
      expect(stealAcc.status).toBe(400);
      expect(stealAcc.body.error.code).toBe('IMPORT_VALIDATION_FAILED');
    });

    it('parses, analyzes, commits, and deletes a 250-row CSV cleanly', async () => {
      const csvRows: string[][] = [['Date', 'Description', 'Amount', 'Category']];
      for (let i = 1; i <= 250; i++) {
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        const month = String(((Math.floor((i - 1) / 28)) % 12) + 1).padStart(2, '0');
        csvRows.push([`${day}/${month}/2025`, `Historical Meal #${i}`, String(100 + i), 'Food']);
      }

      const parseRes = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenB}`)
        .field('defaultType', 'expense')
        .attach('file', buildCsvBuffer(csvRows), { filename: 'bulk-250.csv', contentType: 'text/csv' });
      expect(parseRes.status).toBe(200);

      const analyzeRes = await request(app)
        .post('/api/v1/imports/analyze')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          sessionId: parseRes.body.data.sessionId,
          defaultType: 'expense',
          defaultPastTransaction: true,
        });
      expect(analyzeRes.status).toBe(200);
      expect(analyzeRes.body.data.rows.length).toBe(250);

      const commitRes = await request(app)
        .post('/api/v1/imports/commit')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          sessionId: parseRes.body.data.sessionId,
          clientRequestId: 'req-bulk-250-csv',
          defaultType: 'expense',
          rows: analyzeRes.body.data.rows.map((r: any) => ({
            rowKey: r.rowKey,
            sheetName: r.sheetName,
            rowNumber: r.rowNumber,
            type: 'expense',
            date: r.date,
            title: r.title,
            amount: r.amount,
            category: r.category,
            paymentMethod: PaymentMethod.OTHER,
            paymentChannel: PaymentChannel.OFFLINE,
            isPastTransaction: true,
          })),
        });
      expect(commitRes.status).toBe(201);
      expect(commitRes.body.data.importedCount).toBe(250);

      // Verify date integrity (no timezone shift on 01/01/2025)
      const jan1 = await Transaction.findOne({ userId: commitRes.body.data.batch.userId, title: 'Historical Meal #1' });
      expect(formatDateToInput(jan1!.date, 'Asia/Kolkata')).toBe('2025-01-01');

      // Delete the 250-row batch cleanly
      const delRes = await request(app)
        .delete(`/api/v1/imports/batches/${commitRes.body.data.batch.id}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({});
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.deletedTransactionCount).toBe(250);
    });
  });
});
