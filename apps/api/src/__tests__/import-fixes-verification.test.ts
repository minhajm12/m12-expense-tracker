import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { app } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { BankAccount } from '../models/BankAccount';
import { CashAccount } from '../models/CashAccount';
import { Transaction } from '../models/Transaction';
import { AccountType, PaymentChannel, PaymentMethod } from '@finora/shared';

function buildScreenshot2WorkbookBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];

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

  const addMerge = (sR: number, sC: number, eR: number, eC: number) => {
    merges.push({ s: { r: sR, c: sC }, e: { r: eR, c: eC } });
  };

  // Left side (Cols A:F, indices 0..5) — exact Screenshot 2 structure
  setCell(0, 0, '2026');
  addMerge(0, 0, 0, 5); // A1:F1

  // JANUARY
  setCell(1, 0, 'JANUARY');
  addMerge(1, 0, 1, 5); // A2:F2
  setCell(2, 0, 'HEALTH PRO WEBSITE');
  addMerge(2, 0, 2, 2); // A3:C3
  setCell(2, 3, '12-Jan-2026');
  setCell(2, 4, 18000);
  setCell(2, 5, 'Received');

  setCell(3, 0, 'Studiare Website');
  addMerge(3, 0, 3, 2); // A4:C4
  setCell(3, 3, '2-Feb-2026');
  // E4 intentionally blank
  setCell(3, 5, 'Pending');

  // Label-less bold subtotal row E5
  setCell(4, 4, 18000);

  // FEBRUARY
  setCell(6, 0, 'FEBRUARY');
  addMerge(6, 0, 6, 5);
  setCell(7, 0, 'KDG MOTION x2');
  addMerge(7, 0, 7, 2);
  setCell(7, 3, '23-Feb-2026');
  setCell(7, 4, 4000);
  setCell(7, 5, 'Received');
  setCell(8, 4, 4000);

  // MARCH
  setCell(10, 0, 'MARCH');
  addMerge(10, 0, 10, 5);
  setCell(11, 0, 'PERA BRANDING');
  addMerge(11, 0, 11, 2);
  setCell(11, 3, '26-Mar-2026');
  setCell(11, 4, 14000);
  setCell(11, 5, 'Received');
  setCell(12, 4, 14000);

  // AUGUST
  setCell(14, 0, 'AUGUST');
  addMerge(14, 0, 14, 5);
  setCell(15, 0, 'BATTALION LOGO');
  addMerge(15, 0, 15, 2);
  setCell(15, 3, '11-Aug-2026');
  setCell(15, 4, 3000);
  setCell(15, 5, 'Received');
  setCell(16, 4, 3000);

  // OCTOBER
  setCell(18, 0, 'OCTOBER');
  addMerge(18, 0, 18, 5);
  setCell(19, 0, 'X-FOUNDRY WEB (adv)');
  addMerge(19, 0, 19, 2);
  setCell(19, 3, '12-Oct-2026');
  setCell(19, 4, 10000);
  setCell(19, 5, 'Received');
  setCell(20, 0, 'OSPERO WEB UI');
  addMerge(20, 0, 20, 2);
  setCell(20, 3, '20-Oct-2026');
  setCell(20, 4, 5000);
  setCell(20, 5, 'Received');
  setCell(21, 4, 15000);

  // NOVEMBER
  setCell(23, 0, 'NOVEMBER');
  addMerge(23, 0, 23, 5);
  setCell(24, 0, 'CHAI & CO SCREEN MENU DESIGN');
  addMerge(24, 0, 24, 2);
  setCell(24, 3, '3-Nov-2026');
  setCell(24, 4, 2800);
  setCell(24, 5, 'Received');
  setCell(25, 4, 2800);

  // Blank separator column G (index 6)

  // Right side (Cols H:K, indices 7..10) — blank H2 header!
  setCell(0, 7, '2026');
  addMerge(0, 7, 0, 10); // H1:K1
  // H2 intentionally blank!
  setCell(1, 8, 'Freelance');
  setCell(1, 9, 'Salary');
  setCell(1, 10, 'Total');

  const summaryRows: Array<[string, number | null, number | null, number]> = [
    ['JAN', 18000, 35000, 53000],
    ['FEB', 4000, 35000, 39000],
    ['MAR', 14000, 35000, 49000],
    ['APR', null, 35000, 35000],
    ['MAY', null, 35000, 35000],
    ['JUN', null, 35000, 35000],
    ['JUL', null, 50000, 50000],
    ['AUG', 3000, 40000, 43000],
    ['SEP', null, 40000, 40000],
    ['OCT', 15000, 40000, 55000],
    ['NOV', 2800, 40000, 42800],
    ['DEC', null, null, 0],
  ];

  summaryRows.forEach(([m, fl, sal, tot], idx) => {
    const r = 2 + idx;
    setCell(r, 7, m);
    if (fl !== null) setCell(r, 8, fl);
    if (sal !== null) setCell(r, 9, sal);
    setCell(r, 10, tot, `SUM(I${r + 1}:J${r + 1})`);
  });

  setCell(14, 7, 'ANNUAL TOTAL');
  setCell(14, 8, 56800, 'SUM(I3:I14)');
  setCell(14, 9, 420000, 'SUM(J3:J14)');
  setCell(14, 10, 476800, 'SUM(K3:K14)');

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 26, c: 10 } });
  ws['!merges'] = merges;

  XLSX.utils.book_append_sheet(wb, ws, '2026');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function buildMergedRangeVariantBuffer(params: {
  sheetName: string;
  descStartCol: number;
  descEndCol: number;
  includeHeaders: boolean;
}): Buffer {
  const { sheetName, descStartCol, descEndCol, includeHeaders } = params;
  const wb = XLSX.utils.book_new();
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  const setCell = (r: number, c: number, v: string | number) => {
    ws[XLSX.utils.encode_cell({ r, c })] = { t: typeof v === 'number' ? 'n' : 's', v };
  };

  let rowIdx = 0;
  const dateCol = descEndCol + 1;
  const amtCol = descEndCol + 2;
  const statusCol = descEndCol + 3;

  if (includeHeaders) {
    setCell(rowIdx, descStartCol, 'Project');
    merges.push({ s: { r: rowIdx, c: descStartCol }, e: { r: rowIdx, c: descEndCol } });
    setCell(rowIdx, dateCol, 'Date');
    setCell(rowIdx, amtCol, 'Amount');
    setCell(rowIdx, statusCol, 'Status');
    rowIdx++;
  }

  const samples: Array<[string, string, number, string]> = [
    ['Alpha Design', '05-Jan-2026', 12000, 'Received'],
    ['Beta Portal', '14-Feb-2026', 8500, 'Received'],
  ];

  for (const [desc, date, amt, status] of samples) {
    setCell(rowIdx, descStartCol, desc);
    merges.push({ s: { r: rowIdx, c: descStartCol }, e: { r: rowIdx, c: descEndCol } });
    setCell(rowIdx, dateCol, date);
    setCell(rowIdx, amtCol, amt);
    setCell(rowIdx, statusCol, status);
    rowIdx++;
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rowIdx, c: statusCol } });
  ws['!merges'] = merges;
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Financial Data Import Fixes Verification (Merged Cells, Salary, Account Sync, Past Txn)', () => {
  let mongoServer: MongoMemoryServer;
  let tokenA = '';
  let tokenB = '';
  let sbiAccountId = '';
  let otherUserAccountId = '';

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());

    const resA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'User A',
      email: 'import-fixes-a@example.com',
      password: 'Password@123',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resA.status).toBe(201);
    tokenA = resA.body.data.token;
    const userAId = resA.body.data.user.id || resA.body.data.user._id;

    const resB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'User B',
      email: 'import-fixes-b@example.com',
      password: 'Password@123',
      currency: 'INR',
      requireVerification: false,
    });
    expect(resB.status).toBe(201);
    tokenB = resB.body.data.token;

    const accA = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        accountName: 'SBI Primary',
        bankName: 'State Bank of India',
        accountType: AccountType.SAVINGS,
        openingBalance: 100000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    expect(accA.status).toBe(201);
    sbiAccountId = accA.body.data.id || accA.body.data._id;

    const accB = await request(app)
      .post('/api/v1/accounts')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        accountName: 'HDFC User B',
        bankName: 'HDFC',
        accountType: AccountType.SAVINGS,
        openingBalance: 50000,
        openingBalanceDate: '2026-01-01',
        currency: 'INR',
      });
    expect(accB.status).toBe(201);
    otherUserAccountId = accB.body.data.id || accB.body.data._id;

    await CashAccount.create({
      userId: userAId,
      openingBalance: 5000,
      openingBalanceDate: new Date('2026-01-01T12:00:00Z'),
      currentBalance: 5000,
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongoServer) await mongoServer.stop();
  });

  it('parses Screenshot 2 workbook: detects A:C merged description, status col F, blank H2 matrix, excludes subtotals/totals/Dec, infers 1st-of-month salary dates', async () => {
    const buf = buildScreenshot2WorkbookBuffer();
    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('defaultType', 'income')
      .attach('file', buf, 'Freelance_2026.xlsx');

    expect(parseRes.status).toBe(200);
    const sheet = parseRes.body.data.sheets[0];
    expect(sheet.name).toBe('2026');
    expect(sheet.tables.length).toBe(2);

    const txTbl = sheet.tables.find((t: any) => t.classification === 'transactions');
    const matrixTbl = sheet.tables.find((t: any) => t.classification === 'summary_matrix');
    expect(txTbl).toBeDefined();
    expect(matrixTbl).toBeDefined();

    // Left table: merged A:C exposed as logical title column, F mapped to status (NOT title!)
    const descHeader = txTbl.headers.find((h: any) => h.isMerged && h.mergeRange === 'A:C');
    expect(descHeader).toBeDefined();
    expect(txTbl.detectedMapping[String(descHeader.index)]).toBe('title');
    expect(descHeader.sampleValues).toContain('HEALTH PRO WEBSITE');

    const dateHeader = txTbl.headers.find((h: any) => h.index === 3);
    const amtHeader = txTbl.headers.find((h: any) => h.index === 4);
    const statusHeader = txTbl.headers.find((h: any) => h.index === 5);
    expect(txTbl.detectedMapping[String(dateHeader.index)]).toBe('date');
    expect(txTbl.detectedMapping[String(amtHeader.index)]).toBe('amount');
    expect(txTbl.detectedMapping[String(statusHeader.index)]).toBe('status');

    // Right matrix: blank H2 restored as Month, Freelance excluded, Salary extracted, Total excluded
    const monthCol = matrixTbl.summaryColumns.find((c: any) => c.header === 'Month');
    const flCol = matrixTbl.summaryColumns.find((c: any) => c.header === 'Freelance');
    const salCol = matrixTbl.summaryColumns.find((c: any) => c.header === 'Salary');
    const totCol = matrixTbl.summaryColumns.find((c: any) => c.header === 'Total');
    expect(monthCol.action).toBe('month_label');
    expect(flCol.action).toBe('exclude_duplicate_stream');
    expect(salCol.action).toBe('extract_monthly_entry');
    expect(totCol.action).toBe('exclude_total');

    // Analyze with default settings (salaryDay omitted -> defaults to 1st of month)
    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
        defaultPaymentMethod: PaymentMethod.BANK_TRANSFER,
        defaultPaymentChannel: PaymentChannel.ONLINE,
        defaultAccountId: sbiAccountId,
      });

    expect(analyzeRes.status).toBe(200);
    const rows: any[] = analyzeRes.body.data.rows;
    const excluded: any[] = analyzeRes.body.data.excludedSummaryRows;

    const validFreelance = rows.filter((r) => !r.isMonthlySalaryEntry && r.validationStatus === 'valid');
    expect(validFreelance.length).toBe(7);
    expect(validFreelance.map((r) => [r.title, r.amount])).toEqual([
      ['HEALTH PRO WEBSITE', 18000],
      ['KDG MOTION x2', 4000],
      ['PERA BRANDING', 14000],
      ['BATTALION LOGO', 3000],
      ['X-FOUNDRY WEB (adv)', 10000],
      ['OSPERO WEB UI', 5000],
      ['CHAI & CO SCREEN MENU DESIGN', 2800],
    ]);
    expect(validFreelance.every((r) => r.selected && r.category.toLowerCase() === 'freelance income')).toBe(true);
    expect(validFreelance.every((r) => r.accountId === sbiAccountId && r.paymentMethod === 'bank_transfer')).toBe(true);

    // Pending Studiare Website (blank amount) must be in pending tab, unselected
    const pendingRows = rows.filter((r) => r.validationStatus === 'pending');
    expect(pendingRows.length).toBe(1);
    expect(pendingRows[0].title).toBe('Studiare Website');
    expect(pendingRows[0].amount).toBeNull();
    expect(pendingRows[0].selected).toBe(false);

    // Monthly Salary entries: 11 positive months (Jan-Nov), Dec empty skipped, 1st of month inferred
    const salaries = rows.filter((r) => r.isMonthlySalaryEntry);
    expect(salaries.length).toBe(11);
    expect(salaries[0]).toMatchObject({
      title: 'Salary — January 2026',
      date: '2026-01-01',
      amount: 35000,
      category: 'Salary',
      isSuggestedDate: true,
      validationStatus: 'valid',
      selected: true,
    });
    expect(salaries[6]).toMatchObject({
      title: 'Salary — July 2026',
      date: '2026-07-01',
      amount: 50000,
    });
    expect(salaries[10]).toMatchObject({
      title: 'Salary — November 2026',
      date: '2026-11-01',
      amount: 40000,
    });
    expect(rows.some((r) => r.title.includes('December'))).toBe(false);
    expect(rows.some((r) => r.title.toLowerCase().includes('annual total'))).toBe(false);
    expect(rows.some((r) => r.amount === 56800 || r.amount === 420000 || r.amount === 476800)).toBe(false);
    expect(rows.some((r) => r.validationStatus === 'invalid')).toBe(false);

    // Label-less subtotals (6) + ANNUAL TOTAL + Freelance monthly sums + Total column all excluded
    expect(excluded.some((e) => e.rawSummary.includes('ANNUAL TOTAL'))).toBe(true);
    expect(excluded.filter((e) => e.reason.includes('Monthly subtotal')).length).toBe(6);

    // Configurable salaryDay works (e.g. 5th of month) and remains marked inferred
    const analyzeDay5 = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
        salaryDay: 5,
      });
    const salDay5 = analyzeDay5.body.data.rows.filter((r: any) => r.isMonthlySalaryEntry);
    expect(salDay5[0].date).toBe('2026-01-05');
    expect(salDay5[10].date).toBe('2026-11-05');
    expect(salDay5[0].isSuggestedDate).toBe(true);

    // Normal mode with bank_transfer and NO defaultAccountId flags rows invalid (not silently None!)
    const analyzeNormalNoAcct = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: false,
        defaultPaymentMethod: PaymentMethod.BANK_TRANSFER,
        defaultPaymentChannel: PaymentChannel.ONLINE,
      });
    expect(analyzeNormalNoAcct.body.data.rows.every((r: any) => !r.selected)).toBe(true);
    expect(
      analyzeNormalNoAcct.body.data.rows
        .filter((r: any) => r.paymentStatusClass !== 'pending')
        .every((r: any) =>
          r.validationStatus === 'invalid' &&
          r.validationErrors.some((e: string) => /bank account/i.test(e))
        )
    ).toBe(true);

    // Commit valid rows as Past Transactions — verify SBI balance & Cash in Hand stay untouched!
    const selectedRows = rows.filter((r) => r.selected);
    expect(selectedRows.length).toBe(18); // 7 freelance + 11 salary

    const commitRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        clientRequestId: 'req-screenshot2-past-1',
        defaultType: 'income',
        rows: selectedRows.map((r) => ({
          rowKey: r.rowKey,
          sheetName: r.sheetName,
          rowNumber: r.rowNumber,
          type: r.type,
          date: r.date,
          title: r.title,
          amount: r.amount,
          category: r.category,
          paymentMethod: r.paymentMethod,
          paymentChannel: r.paymentChannel,
          accountId: r.accountId,
          isPastTransaction: true,
          paymentStatusRaw: r.paymentStatusRaw,
          paymentStatusConfirmedReceived: r.paymentStatusClass === 'received',
          isMonthlySalaryEntry: r.isMonthlySalaryEntry,
        })),
      });

    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.importedCount).toBe(18);
    expect(commitRes.body.data.pastTransactionCount).toBe(18);

    const accAfter = await BankAccount.findById(sbiAccountId).lean();
    expect(accAfter!.currentBalance).toBe(100000);

    // Reports include historical income (56800 + 420000 = 476800)
    const repRes = await request(app)
      .get('/api/v1/reports?startDate=2026-01-01&endDate=2026-12-31')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.summary.totalIncome).toBe(476800);

    // Re-uploading detects all 18 previously imported rows as duplicates!
    const reParse = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('defaultType', 'income')
      .attach('file', buf, 'Freelance_2026_reupload.xlsx');
    const reAnalyze = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: reParse.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
        salaryDay: 1,
      });
    const reValidSelected = reAnalyze.body.data.rows.filter((r: any) => r.selected);
    expect(reValidSelected.length).toBe(0);
    expect(
      reAnalyze.body.data.rows.filter((r: any) => r.duplicateStatus === 'exact_duplicate').length
    ).toBe(18);
  });

  it('dynamically detects B:C, A:B, and headered B:D merged description ranges without hardcoding', async () => {
    const cases = [
      { descStartCol: 1, descEndCol: 2, includeHeaders: false, expectedRange: 'B:C', sheetName: 'BC_NoHdr' },
      { descStartCol: 0, descEndCol: 1, includeHeaders: false, expectedRange: 'A:B', sheetName: 'AB_NoHdr' },
      { descStartCol: 1, descEndCol: 3, includeHeaders: true, expectedRange: 'B:D', sheetName: 'BD_Hdr' },
    ];

    for (const tc of cases) {
      const buf = buildMergedRangeVariantBuffer(tc);
      const parseRes = await request(app)
        .post('/api/v1/imports/parse')
        .set('Authorization', `Bearer ${tokenA}`)
        .field('defaultType', 'income')
        .attach('file', buf, `${tc.sheetName}.xlsx`);

      expect(parseRes.status).toBe(200);
      const tbl = parseRes.body.data.sheets[0].tables.find((t: any) => t.classification === 'transactions');
      expect(tbl).toBeDefined();

      const mergedHdr = tbl.headers.find((h: any) => h.isMerged && h.mergeRange === tc.expectedRange);
      expect(mergedHdr).toBeDefined();
      expect(tbl.detectedMapping[String(mergedHdr.index)]).toBe('title');

      const analyzeRes = await request(app)
        .post('/api/v1/imports/analyze')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          sessionId: parseRes.body.data.sessionId,
          defaultType: 'income',
          defaultPastTransaction: true,
        });
      expect(analyzeRes.status).toBe(200);
      expect(analyzeRes.body.data.rows.map((r: any) => r.title)).toEqual(['Alpha Design', 'Beta Portal']);
    }
  });

  it('keeps ordinary unmerged CSV and Excel imports working', async () => {
    const csv = 'Date,Description,Amount,Category\n2025-05-10,Coffee Shop,450,Food & Dining\n2025-05-12,Metro Pass,1200,Transportation\n';
    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('defaultType', 'expense')
      .attach('file', Buffer.from(csv, 'utf8'), 'expenses.csv');

    expect(parseRes.status).toBe(200);
    const tbl = parseRes.body.data.sheets[0].tables[0];
    expect(tbl.headers.every((h: any) => !h.isMerged)).toBe(true);

    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'expense',
        defaultPastTransaction: true,
      });
    expect(analyzeRes.status).toBe(200);
    expect(analyzeRes.body.data.rows.length).toBe(2);
    expect(analyzeRes.body.data.rows[0].title).toBe('Coffee Shop');
  });

  it('preserves paymentMethod/accountId on past txns, enforces account validation for normal txns, and reconciles Past <-> Normal transitions once', async () => {
    // 1. Past tx WITHOUT accountId preserves paymentMethod (bank_transfer)
    const pastNoAcct = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        clientRequestId: 'req-past-preserve-method',
        defaultType: 'income',
        rows: [
          {
            rowKey: 'r1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'income',
            date: '2024-06-15',
            title: 'Historical Bank Transfer',
            amount: 12000,
            category: 'Uncategorized',
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: null,
            isPastTransaction: true,
          },
        ],
      });
    expect(pastNoAcct.status).toBe(201);
    const txNoAcct = await Transaction.findOne({ importBatchId: pastNoAcct.body.data.batch.id }).lean();
    expect(txNoAcct!.paymentMethod).toBe(PaymentMethod.BANK_TRANSFER);
    expect(txNoAcct!.isPastRecorded).toBe(true);
    expect(txNoAcct!.importBalanceEffectApplied).toBe(false);

    // 2. Normal bank-funded tx missing accountId is REJECTED
    const normalNoAcct = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        clientRequestId: 'req-normal-no-acct',
        defaultType: 'income',
        rows: [
          {
            rowKey: 'r1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'income',
            date: '2026-12-01',
            title: 'Missing Account Tx',
            amount: 5000,
            category: 'Uncategorized',
            paymentMethod: PaymentMethod.UPI,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: null,
            isPastTransaction: false,
          },
        ],
      });
    expect(normalNoAcct.status).toBe(400);
    expect(normalNoAcct.body.error.code).toBe('IMPORT_VALIDATION_FAILED');

    // 3. Using another user's bank account is REJECTED even when marked Past
    const foreignAcct = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        clientRequestId: 'req-foreign-acct',
        defaultType: 'income',
        rows: [
          {
            rowKey: 'r1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'income',
            date: '2026-12-01',
            title: 'Foreign Account Tx',
            amount: 5000,
            category: 'Uncategorized',
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: otherUserAccountId,
            isPastTransaction: true,
          },
        ],
      });
    expect(foreignAcct.status).toBe(400);
    expect(foreignAcct.body.error.code).toBe('IMPORT_VALIDATION_FAILED');

    // 4. Transition matrix: Past -> Past -> Normal -> Normal -> Past
    const initBal = (await BankAccount.findById(sbiAccountId).lean())!.currentBalance;

    const batchRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        clientRequestId: 'req-transition-matrix',
        defaultType: 'income',
        rows: [
          {
            rowKey: 'r1',
            sheetName: 'Sheet1',
            rowNumber: 2,
            type: 'income',
            date: '2025-09-10',
            title: 'Transition Income',
            amount: 15000,
            category: 'Uncategorized',
            paymentMethod: PaymentMethod.BANK_TRANSFER,
            paymentChannel: PaymentChannel.ONLINE,
            accountId: sbiAccountId,
            isPastTransaction: true,
          },
        ],
      });
    expect(batchRes.status).toBe(201);
    const txDoc = await Transaction.findOne({ importBatchId: batchRes.body.data.batch.id }).lean();
    const txId = txDoc!._id.toString();
    expect(txDoc!.accountId?.toString()).toBe(sbiAccountId);
    expect((await BankAccount.findById(sbiAccountId).lean())!.currentBalance).toBe(initBal);

    // Past -> Past (title edit)
    const p2p = await request(app)
      .patch(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Transition Income Edited', isPastRecorded: true });
    expect(p2p.status).toBe(200);
    expect((await BankAccount.findById(sbiAccountId).lean())!.currentBalance).toBe(initBal);

    // Past -> Normal (applies +15000 EXACTLY once)
    const p2n = await request(app)
      .patch(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ isPastRecorded: false });
    expect(p2n.status).toBe(200);
    expect((await BankAccount.findById(sbiAccountId).lean())!.currentBalance).toBe(initBal + 15000);
    expect((await Transaction.findById(txId).lean())!.importBalanceEffectApplied).toBe(true);

    // Normal -> Normal (title edit, no duplicate adjustment)
    const n2n = await request(app)
      .patch(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Transition Income Normal', isPastRecorded: false });
    expect(n2n.status).toBe(200);
    expect((await BankAccount.findById(sbiAccountId).lean())!.currentBalance).toBe(initBal + 15000);

    // Normal -> Past (reverses -15000 EXACTLY once, preserves accountId)
    const n2p = await request(app)
      .patch(`/api/v1/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ isPastRecorded: true });
    expect(n2p.status).toBe(200);
    expect((await BankAccount.findById(sbiAccountId).lean())!.currentBalance).toBe(initBal);
    const finalTx = await Transaction.findById(txId).lean();
    expect(finalTx!.accountId?.toString()).toBe(sbiAccountId);
    expect(finalTx!.importBalanceEffectApplied).toBe(false);

    // 5. Cash in Hand stays untouched when a Cash expense is marked Past
    const cashBefore = (await CashAccount.findOne({ userId: txDoc!.userId }).lean())!.currentBalance;
    const cashPastRes = await request(app)
      .post('/api/v1/imports/commit')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        clientRequestId: 'req-cash-past-verify',
        defaultType: 'expense',
        rows: [
          {
            rowKey: 'c1',
            sheetName: 'Sheet1',
            rowNumber: 3,
            type: 'expense',
            date: '2025-07-04',
            title: 'Old Cash Grocery',
            amount: 1200,
            category: 'Uncategorized',
            paymentMethod: PaymentMethod.CASH,
            paymentChannel: PaymentChannel.OFFLINE,
            isPastTransaction: true,
          },
        ],
      });
    expect(cashPastRes.status).toBe(201);
    const cashAfter = (await CashAccount.findOne({ userId: txDoc!.userId }).lean())!.currentBalance;
    expect(cashAfter).toBe(cashBefore);
  });

  it('defaults missing row dates inside a month section to the 1st of that month and marks them inferred', async () => {
    const wb = XLSX.utils.book_new();
    const ws: XLSX.WorkSheet = {};
    const setCell = (r: number, c: number, v: string | number) => {
      ws[XLSX.utils.encode_cell({ r, c })] = { t: typeof v === 'number' ? 'n' : 's', v };
    };

    // Row outside any month section (should remain invalid with null date)
    setCell(0, 0, 'Project');
    setCell(0, 1, 'Date');
    setCell(0, 2, 'Amount');
    setCell(0, 3, 'Status');
    setCell(1, 0, 'Orphan Row');
    setCell(1, 2, 100);
    setCell(1, 3, 'paid');

    // SEPTEMBER 2022 section (matching user screenshot)
    setCell(2, 0, 'SEPTEMBER');
    setCell(3, 0, 'Ajsal Brothers');
    setCell(3, 2, 450);
    setCell(3, 3, 'paid');
    setCell(4, 0, 'chillies onam');
    setCell(4, 1, '');
    setCell(4, 2, 250);
    setCell(4, 3, 'paid');
    setCell(5, 0, 'chillies offer');
    setCell(5, 1, '-');
    setCell(5, 2, 300);
    setCell(5, 3, 'paid');
    setCell(6, 0, 'chillies offer 2');
    setCell(6, 2, 300);
    setCell(6, 3, 'paid');
    setCell(7, 0, 'Exact Sep Row');
    setCell(7, 1, '18-Sep-2022');
    setCell(7, 2, 900);
    setCell(7, 3, 'paid');

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 7, c: 3 } });
    ws['!merges'] = [{ s: { r: 2, c: 0 }, e: { r: 2, c: 3 } }];
    XLSX.utils.book_append_sheet(wb, ws, '2022');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const parseRes = await request(app)
      .post('/api/v1/imports/parse')
      .set('Authorization', `Bearer ${tokenA}`)
      .field('defaultType', 'income')
      .attach('file', buf, '2022_missing_dates.xlsx');
    expect(parseRes.status).toBe(200);

    const analyzeRes = await request(app)
      .post('/api/v1/imports/analyze')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sessionId: parseRes.body.data.sessionId,
        defaultType: 'income',
        defaultPastTransaction: true,
      });
    expect(analyzeRes.status).toBe(200);

    const rows: any[] = analyzeRes.body.data.rows;
    const orphan = rows.find((r) => r.title === 'Orphan Row');
    expect(orphan.date).toBeNull();
    expect(orphan.validationStatus).toBe('invalid');

    const sepMissing = rows.filter((r) =>
      ['Ajsal Brothers', 'chillies onam', 'chillies offer', 'chillies offer 2'].includes(r.title)
    );
    expect(sepMissing.length).toBe(4);
    for (const r of sepMissing) {
      expect(r.date).toBe('2022-09-01');
      expect(r.isSuggestedDate).toBe(true);
      expect(r.suggestedDateReason).toMatch(/1st of September 2022/i);
      expect(r.validationStatus).toBe('valid');
      expect(r.selected).toBe(true);
    }

    const exact = rows.find((r) => r.title === 'Exact Sep Row');
    expect(exact.date).toBe('2022-09-18');
    expect(exact.isSuggestedDate).toBe(false);
  });
});
