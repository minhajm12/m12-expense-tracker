import crypto from 'crypto';
import path from 'path';
import * as XLSX from 'xlsx';
import {
  ALLOWED_IMPORT_EXTENSIONS,
  MAX_IMPORT_COLS_PER_SHEET,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS_PER_SHEET,
  MAX_IMPORT_SHEETS,
  PaymentChannel,
  PaymentMethod,
  ImportAnalyzeResponse,
  ImportCandidateRow,
  ImportColumnMapping,
  ImportDefaultType,
  ImportDetectedTable,
  ImportExcludedRow,
  ImportFileFormat,
  ImportMappableField,
  ImportSummaryColumnInfo,
  classifyPaymentStatus,
  formatYmd,
  getLastDayOfMonth,
  normalizeImportDescription,
  compactImportKey,
  parseMonthHeading,
  parseSpreadsheetAmount,
  parseSpreadsheetDate,
  sanitizeSpreadsheetText,
} from '@finora/shared';
import {
  IImportPreviewSession,
  IStoredMergedRange,
  IStoredParsedRow,
  IStoredParsedSheet,
  IStoredParsedTable,
} from '../models/ImportPreviewSession';
import { AppError } from '../utils/api-response';

/**
 * Extensible adapter interface so direct Google Sheets integration can be plugged in later
 * without rewriting the import engine.
 */
export interface SpreadsheetSourceAdapter {
  readonly sourceType: 'file_upload' | 'google_sheets';
  loadWorkbook(input: { buffer: Buffer; filename: string; mimeType?: string }): Promise<{
    format: ImportFileFormat;
    fileHash: string;
    sheets: IStoredParsedSheet[];
    totalRowsDetected: number;
    warnings: string[];
  }>;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroenabled.12',
  'text/csv',
  'text/plain',
  'application/csv',
  'application/x-csv',
  'text/comma-separated-values',
  'text/x-comma-separated-values',
  'application/octet-stream', // Browsers occasionally send this for .xls / .csv
  '',
]);

const SUMMARY_TOTAL_ROW_RE =
  /^(grand\s*total|annual\s*total|yearly\s*total|monthly\s*total|sub\s*-?\s*total|overall\s*total|total(\s+(amount|income|expense|expenses|earnings|received|paid|spend|spending|salary|freelance))?|net\s*total|net\s*income|net\s*profit|sum|average|avg|summary|total\s*\(.*\)|balance\s*(b\/f|c\/f)|carried\s*forward|brought\s*forward)$/i;

const SUMMARY_COLUMN_HEADER_RE =
  /\b(total|grand\s*total|monthly\s*total|annual\s*total|yearly\s*total|sub\s*-?\s*total|sum|net|balance|average|avg|ytd|cumulative|difference|diff|savings|profit|count|projects?\s*count|pending|unpaid|remaining|due|percentage|percent|ratio|share|growth|change|margin)\b/i;

const AGGREGATE_FORMULA_RE = /\b(SUM|SUMIF|SUMIFS|SUBTOTAL|AVERAGE|AVERAGEIF|AVERAGEIFS|COUNT|COUNTA|SUMPRODUCT)\s*\(/i;

const MONTH_NAMES_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const STREAM_INCOME_HINTS = [
  'salary', 'stipend', 'retainer', 'payroll', 'wage', 'wages',
  'pension', 'allowance', 'bonus', 'rent income', 'rental income',
  'dividend', 'interest', 'fixed income',
];

const STREAM_EXPENSE_HINTS = [
  'rent', 'electricity', 'internet', 'broadband', 'utilities',
  'groceries', 'food', 'fuel', 'salary paid', 'subscriptions', 'emi',
];

/**
 * Validates file extension, MIME type, file size, and magic bytes.
 * Never trusts client-provided MIME type alone.
 */
export function validateSpreadsheetFile(
  buffer: Buffer,
  originalFilename: string,
  mimeType?: string
): ImportFileFormat {
  if (!buffer || buffer.length === 0) {
    throw new AppError('The uploaded file is empty.', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    throw new AppError(
      `File exceeds the maximum allowed size of ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB.`,
      400,
      'FILE_TOO_LARGE'
    );
  }

  const ext = path.extname(originalFilename || '').toLowerCase();
  if (!ALLOWED_IMPORT_EXTENSIONS.includes(ext as any)) {
    throw new AppError(
      'Unsupported file format. Please upload a .xlsx, .xls, or .csv file. For Google Sheets, export/download as Excel (.xlsx) or CSV first.',
      400,
      'UNSUPPORTED_FILE_FORMAT'
    );
  }

  const normalizedMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (normalizedMime && !ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new AppError(
      `Unsupported MIME type (${normalizedMime}). Please upload a valid Excel or CSV file.`,
      400,
      'INVALID_MIME_TYPE'
    );
  }

  // Reject macro-enabled workbooks explicitly
  if (ext === '.xlsm' || ext === '.xlsb') {
    throw new AppError('Macro-enabled Excel files are not allowed for security reasons.', 400, 'MACROS_NOT_ALLOWED');
  }

  // Magic-byte verification
  if (ext === '.xlsx') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    if (!isZip) {
      throw new AppError(
        'Invalid or corrupted .xlsx file. The file signature does not match an Excel workbook.',
        400,
        'CORRUPTED_FILE'
      );
    }
    return 'xlsx';
  }

  if (ext === '.xls') {
    const isOle =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0 &&
      buffer[4] === 0xa1 &&
      buffer[5] === 0xb1 &&
      buffer[6] === 0x1a &&
      buffer[7] === 0xe1;
    // Some older exports save HTML/XML/CSV with a .xls extension — reject disguised binaries cleanly
    const headAscii = buffer.subarray(0, Math.min(64, buffer.length)).toString('utf8').trimStart();
    const isXmlSheet = headAscii.startsWith('<?xml');
    if (!isOle && !isXmlSheet) {
      throw new AppError(
        'Invalid or corrupted .xls file. Please re-save as .xlsx or .csv and try again.',
        400,
        'CORRUPTED_FILE'
      );
    }
    return 'xls';
  }

  // CSV: reject binary files containing NUL bytes (except valid UTF-16 BOM)
  const hasUtf16Bom =
    buffer.length >= 2 &&
    ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff));
  if (!hasUtf16Bom) {
    const sampleLen = Math.min(buffer.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (buffer[i] === 0x00) {
        throw new AppError(
          'Invalid CSV file: binary content detected.',
          400,
          'CORRUPTED_FILE'
        );
      }
    }
  }
  return 'csv';
}

/**
 * Computes a deterministic transaction fingerprint for duplicate detection.
 */
export function computeTransactionFingerprint(params: {
  userId: string;
  type: 'income' | 'expense';
  date: string; // YYYY-MM-DD
  amount: number;
  title: string;
}): string {
  const amountCents = Math.round(params.amount * 100);
  const compactDesc = compactImportKey(params.title);
  const payload = `${params.userId}|${params.type}|${params.date}|${amountCents}|${compactDesc}`;
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 32);
}

/**
 * Infers a field mapping from a column header label.
 */
export function inferFieldFromHeader(headerLabel: string): ImportMappableField {
  const h = String(headerLabel || '')
    .toLowerCase()
    .replace(/[_\-/.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!h) return 'ignore';

  // Exact/high-confidence matches first
  if (/^(date|txn date|transaction date|payment date|paid date|received date|work date|entry date|posting date|value date|bill date|invoice date|dated)$/.test(h)) {
    return 'date';
  }
  if (/^(income|inflow|credit|deposit|received amount|earning|earnings|cr)$/.test(h)) {
    return 'incomeAmount';
  }
  if (/^(expense|expenses|outflow|debit|withdrawal|paid amount|spent|spending|dr)$/.test(h)) {
    return 'expenseAmount';
  }
  if (/^(amount|amt|value|price|cost|fee|payment|payment amount|total amount|inr|rs|amount inr|amount rs|rupees)$/.test(h)) {
    return 'amount';
  }
  if (/^(project|project name|description|desc|particulars|narration|title|item|name|work|work name|task|client work|details|summary|memo|reference|ref|purpose)$/.test(h)) {
    return 'title';
  }
  if (/^(category|cat|group|head|expense type|income type|income source|source|stream|tag|classification)$/.test(h)) {
    return 'category';
  }
  if (/^(status|payment status|pay status|state|paid|received|cleared)$/.test(h)) {
    return 'status';
  }
  if (/^(type|txn type|transaction type|dr\/cr|dr cr|credit\/debit|flow|direction|kind)$/.test(h)) {
    return 'type';
  }
  if (/^(payment method|method|mode|pay mode|payment mode|paid via|via|channel|medium)$/.test(h)) {
    return 'paymentMethod';
  }
  if (/^(account|bank|bank account|wallet|card|credit card|account name|paid from|received in|deposit to)$/.test(h)) {
    return 'account';
  }
  if (/^(merchant|vendor|payee|recipient|client|customer|party|person|from|to|company|store|shop)$/.test(h)) {
    return 'merchant';
  }
  if (/^(notes|note|remarks|remark|comment|comments|extra)$/.test(h)) {
    return 'notes';
  }

  // Broader substring matches
  if (h.includes('date') && !h.includes('update')) return 'date';
  if (h.includes('project') || h.includes('particular') || h.includes('narration') || h.includes('description')) return 'title';
  if (h.includes('status')) return 'status';
  if (h.includes('category')) return 'category';
  if (h.includes('remark') || h.includes('note') || h.includes('comment')) return 'notes';
  if (h.includes('method') || h.includes('mode')) return 'paymentMethod';
  if (h.includes('bank') || h.includes('account')) return 'account';
  if (h.includes('client') || h.includes('merchant') || h.includes('vendor') || h.includes('recipient')) return 'merchant';
  if (h.includes('amount') || h.includes('price') || h.includes('cost') || h.includes('(₹)') || h.includes('(rs)')) return 'amount';
  if (h.includes('credit') || h.includes('deposit') || h.includes('income')) return 'incomeAmount';
  if (h.includes('debit') || h.includes('withdraw') || h.includes('expense')) return 'expenseAmount';
  if (h.includes('type')) return 'type';

  return 'ignore';
}

function isHeaderKeywordMatch(label: string): boolean {
  const h = String(label || '').toLowerCase().trim();
  if (!h || h.length > 45) return false;
  if (/^(month|period|months|freelance|salary|total|grand total|monthly total|annual total|yearly total|income|expense|expenses|savings|profit|net)$/i.test(h)) {
    return true;
  }
  return inferFieldFromHeader(h) !== 'ignore';
}

function isDateLikeText(str: string): boolean {
  const parsed = parseSpreadsheetDate(str, str);
  return parsed.confidence === 'exact';
}

function isHeaderRow(cells: Array<{ c: number; v: string | number | boolean | null; w?: string; f?: string }>): boolean {
  if (cells.length < 2) return false;
  // A header row shouldn't contain formula cells or numeric/date data values
  let keywordHits = 0;
  let numericDataHits = 0;
  let dateDataHits = 0;
  let formulaHits = 0;

  for (const cell of cells) {
    if (cell.f) formulaHits++;
    const text = (cell.w ?? String(cell.v ?? '')).trim();
    if (!text) continue;
    if (typeof cell.v === 'number') {
      numericDataHits++;
      continue;
    }
    if (isDateLikeText(text)) {
      dateDataHits++;
      continue;
    }
    if (parseSpreadsheetAmount(null, text) !== null && /[0-9]/.test(text) && !/[a-zA-Z]{2,}/.test(text)) {
      numericDataHits++;
      continue;
    }
    if (isHeaderKeywordMatch(text)) {
      keywordHits++;
    }
  }

  if (formulaHits > 0 || numericDataHits > 0 || dateDataHits > 0) {
    return false;
  }
  return keywordHits >= 2;
}

function extractYearFromText(text: string): number | null {
  const m = /\b(20\d{2}|199\d)\b/.exec(text || '');
  return m ? parseInt(m[1], 10) : null;
}

function getRowCellMap(row: IStoredParsedRow): Map<number, IStoredParsedRow['cells'][number]> {
  const map = new Map<number, IStoredParsedRow['cells'][number]>();
  for (const cell of row.cells) {
    map.set(cell.c, cell);
  }
  return map;
}

function getCellText(cell?: IStoredParsedRow['cells'][number]): string {
  if (!cell) return '';
  if (cell.w !== undefined && cell.w !== null && String(cell.w).trim() !== '') {
    return sanitizeSpreadsheetText(cell.w);
  }
  if (cell.v !== undefined && cell.v !== null) {
    return sanitizeSpreadsheetText(cell.v);
  }
  return '';
}

function getCellAmount(cell?: IStoredParsedRow['cells'][number]): number | null {
  if (!cell) return null;
  if (cell.t === 'e') return null; // Excel error cell (#REF!, #DIV/0!, etc.)
  return parseSpreadsheetAmount(cell.v, cell.w);
}

function getCellDate(cell?: IStoredParsedRow['cells'][number]) {
  if (!cell) return parseSpreadsheetDate(null);
  return parseSpreadsheetDate(cell.v, cell.w, cell.t, cell.nf);
}

function isSummaryTotalRowLabel(label: string): boolean {
  const cleaned = String(label || '').trim().replace(/:$/, '').trim();
  if (!cleaned) return false;
  return SUMMARY_TOTAL_ROW_RE.test(cleaned);
}

function isAggregateFormula(formula?: string): boolean {
  if (!formula) return false;
  return AGGREGATE_FORMULA_RE.test(formula);
}

function formatColRangeLabel(colStart: number, colEnd: number): string {
  const s = XLSX.utils.encode_col(colStart);
  if (colEnd <= colStart) return s;
  return `${s}:${XLSX.utils.encode_col(colEnd)}`;
}

/**
 * Reads the effective cell for a logical column (merged range or ordinary single column).
 * For merged cells, prioritizes the top-left origin cell (colStart), falling back to any
 * non-empty cell inside [colStart, colEnd] if a row is partially unmerged.
 */
function getLogicalCell(
  cmap: Map<number, IStoredParsedRow['cells'][number]>,
  header: ImportDetectedTable['headers'][number]
): IStoredParsedRow['cells'][number] | undefined {
  const start = header.colStart ?? header.index;
  const end = header.colEnd ?? header.index;
  const origin = cmap.get(start);
  if (origin) return origin;
  if (end > start) {
    for (let c = start + 1; c <= end; c++) {
      const candidate = cmap.get(c);
      if (candidate) return candidate;
    }
  }
  return undefined;
}

/**
 * Returns true if a single cell holds a pure numeric amount (and not a 4-digit year like 2026).
 */
function isStandaloneSubtotalNumber(cell: IStoredParsedRow['cells'][number]): boolean {
  const text = getCellText(cell);
  if (!text) return false;
  if (/[a-zA-Z]{2,}/.test(text.replace(/^(rs|inr|usd|eur|gbp|aed|sgd)\.?/i, '').trim())) {
    return false;
  }
  const amt = getCellAmount(cell);
  if (amt === null) return false;
  if (Number.isInteger(amt) && amt >= 1990 && amt <= 2100 && !/[₹$€£¥.,]/.test(text) && !cell.f) {
    return false;
  }
  return true;
}

function isYearBannerOnly(text: string): number | null {
  const cleaned = String(text || '').trim();
  if (/^(19|20)\d{2}$/.test(cleaned)) {
    return parseInt(cleaned, 10);
  }
  return null;
}

function buildColumnRegions(
  nonEmptyCols: number[],
  rows: Array<{ rowNumber: number; cells: IStoredParsedRow['cells'] }>,
  mergedRanges: IStoredMergedRange[]
): Array<{ colStart: number; colEnd: number }> {
  if (nonEmptyCols.length === 0) return [];

  // Bridge columns covered by horizontal DATA merges (merges on a row that has an adjacent non-empty cell).
  // Full-width banners separated by blank spacer column(s) do NOT bridge across the spacer.
  const rowCellsByZeroIdx = new Map<number, IStoredParsedRow['cells']>();
  for (const r of rows) {
    rowCellsByZeroIdx.set(r.rowNumber - 1, r.cells);
  }

  const bridgedColSet = new Set<number>(nonEmptyCols);
  const dataMergeSpans = new Set<string>();

  for (const m of mergedRanges) {
    if (m.eC <= m.sC || m.eC - m.sC > 6) continue;
    const rowCells = rowCellsByZeroIdx.get(m.sR);
    if (!rowCells || rowCells.length < 2) continue;
    const hasAdjacentCell = rowCells.some(
      (cell) => (cell.c === m.eC + 1 || cell.c === m.sC - 1) && getCellText(cell) !== ''
    );
    if (hasAdjacentCell) {
      dataMergeSpans.add(`${m.sC}:${m.eC}`);
      for (let c = m.sC; c <= m.eC; c++) {
        bridgedColSet.add(c);
      }
    }
  }

  for (const spanKey of dataMergeSpans) {
    const [s, e] = spanKey.split(':').map(Number);
    for (let c = s; c <= e; c++) bridgedColSet.add(c);
  }

  const sortedCols = Array.from(bridgedColSet).sort((a, b) => a - b);

  // Split on completely empty unbridged separator columns
  const rawGroups: Array<{ colStart: number; colEnd: number }> = [];
  let start = sortedCols[0];
  let prev = sortedCols[0];
  for (let i = 1; i < sortedCols.length; i++) {
    const col = sortedCols[i];
    if (col > prev + 1) {
      rawGroups.push({ colStart: start, colEnd: prev });
      start = col;
    }
    prev = col;
  }
  rawGroups.push({ colStart: start, colEnd: prev });

  const refinedGroups: Array<{ colStart: number; colEnd: number }> = [];
  const colCounts = new Map<number, number>();
  for (const c of bridgedColSet) colCounts.set(c, 0);
  for (const r of rows) {
    for (const c of r.cells) {
      const txt = getCellText(c);
      if (txt) colCounts.set(c.c, (colCounts.get(c.c) || 0) + 1);
    }
  }
  for (const spanKey of dataMergeSpans) {
    const [s, e] = spanKey.split(':').map(Number);
    for (let c = s; c <= e; c++) {
      colCounts.set(c, (colCounts.get(c) || 0) + 1);
    }
  }

  for (const g of rawGroups) {
    if (g.colEnd - g.colStart < 4) {
      refinedGroups.push(g);
      continue;
    }
    let splitCol: number | null = null;
    for (let c = g.colStart + 2; c <= g.colEnd - 2; c++) {
      if ((colCounts.get(c) || 0) === 0) {
        splitCol = c;
        break;
      }
    }
    if (splitCol !== null) {
      refinedGroups.push({ colStart: g.colStart, colEnd: splitCol - 1 });
      refinedGroups.push({ colStart: splitCol + 1, colEnd: g.colEnd });
    } else {
      refinedGroups.push(g);
    }
  }

  return refinedGroups;
}

/**
 * Discovers recurring horizontal merge spans within a table region (excluding full-width banners)
 * so merged description ranges like A:C, B:C, A:B, B:D are exposed as single logical columns.
 */
function detectLogicalMergedSpans(
  region: { colStart: number; colEnd: number },
  mergedRanges: IStoredMergedRange[],
  rowNumbers: Set<number>,
  headerRowZeroIdx?: number
): Array<{ colStart: number; colEnd: number }> {
  const regionWidth = region.colEnd - region.colStart + 1;
  const spanCounts = new Map<string, { colStart: number; colEnd: number; count: number }>();

  for (const m of mergedRanges) {
    if (m.eC <= m.sC) continue;
    if (m.sC < region.colStart || m.eC > region.colEnd) continue;
    const width = m.eC - m.sC + 1;
    if (width >= regionWidth) continue;
    const rowNum = m.sR + 1;
    const matchesTable = rowNumbers.has(rowNum) || (headerRowZeroIdx !== undefined && m.sR === headerRowZeroIdx);
    if (!matchesTable) continue;

    const key = `${m.sC}:${m.eC}`;
    const existing = spanCounts.get(key) || { colStart: m.sC, colEnd: m.eC, count: 0 };
    existing.count += 1;
    spanCounts.set(key, existing);
  }

  const sorted = Array.from(spanCounts.values()).sort(
    (a, b) => b.count - a.count || a.colStart - b.colStart
  );
  const chosen: Array<{ colStart: number; colEnd: number }> = [];
  for (const sp of sorted) {
    const overlaps = chosen.some(
      (c) => !(sp.colEnd < c.colStart || sp.colStart > c.colEnd)
    );
    if (!overlaps) {
      chosen.push({ colStart: sp.colStart, colEnd: sp.colEnd });
    }
  }
  return chosen.sort((a, b) => a.colStart - b.colStart);
}

interface RawRowBundle {
  rowNumber: number;
  cells: IStoredParsedRow['cells'];
  mergedRowBanner?: string | null;
}

function parseWorksheetToStoredSheet(
  ws: XLSX.WorkSheet,
  sheetName: string,
  defaultType: ImportDefaultType,
  warnings: string[]
): IStoredParsedSheet {
  const ref = ws['!ref'];
  if (!ref) {
    return { name: sheetName, rowCount: 0, colCount: 0, detectedYear: null, isEmpty: true, tables: [] };
  }

  const range = XLSX.utils.decode_range(ref);
  const totalRows = range.e.r - range.s.r + 1;
  const totalCols = range.e.c - range.s.c + 1;

  if (totalRows > MAX_IMPORT_ROWS_PER_SHEET) {
    throw new AppError(
      `Worksheet "${sheetName}" has ${totalRows} rows, exceeding the limit of ${MAX_IMPORT_ROWS_PER_SHEET} rows. Please split the file by year or sheet.`,
      400,
      'TOO_MANY_ROWS'
    );
  }
  if (totalCols > MAX_IMPORT_COLS_PER_SHEET) {
    warnings.push(`Worksheet "${sheetName}" has ${totalCols} columns; only the first ${MAX_IMPORT_COLS_PER_SHEET} columns were inspected.`);
  }

  const maxColIdx = Math.min(range.e.c, range.s.c + MAX_IMPORT_COLS_PER_SHEET - 1);
  const merges = ws['!merges'] || [];
  const mergedRanges: IStoredMergedRange[] = merges.map((m) => ({
    sR: m.s.r,
    eR: m.e.r,
    sC: m.s.c,
    eC: m.e.c,
  }));

  // Extract non-empty rows & track non-empty columns
  const rawRows: RawRowBundle[] = [];
  const nonEmptyColSet = new Set<number>();
  let yearCandidates: number[] = [];

  const sheetNameYear = extractYearFromText(sheetName);
  if (sheetNameYear) yearCandidates.push(sheetNameYear);

  for (let r = range.s.r; r <= range.e.r; r++) {
    const cells: IStoredParsedRow['cells'] = [];
    for (let c = range.s.c; c <= maxColIdx; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      if (cell.v === undefined || cell.v === null) {
        if (!cell.f && !cell.w) continue;
      }

      // Safe primitive extraction (never keep objects/functions)
      let rawVal: string | number | boolean | null = null;
      if (typeof cell.v === 'string' || typeof cell.v === 'number' || typeof cell.v === 'boolean') {
        rawVal = cell.v;
      } else if (cell.v instanceof Date && !isNaN(cell.v.getTime())) {
        rawVal = formatYmd(cell.v.getUTCFullYear(), cell.v.getUTCMonth() + 1, cell.v.getUTCDate());
      }

      const displayW = cell.w !== undefined ? String(cell.w).trim() : rawVal !== null ? String(rawVal).trim() : '';
      const formula = typeof cell.f === 'string' ? cell.f : undefined;

      // Skip completely blank whitespace strings unless it has a formula
      if (displayW === '' && !formula) continue;

      cells.push({
        c,
        v: rawVal,
        t: cell.t,
        w: displayW || undefined,
        f: formula,
        nf: typeof cell.z === 'string' ? cell.z : undefined,
      });
      nonEmptyColSet.add(c);

      // Collect year hints from dates or title cells
      if (cells.length <= 2 && r <= 5) {
        const y = extractYearFromText(displayW);
        if (y) yearCandidates.push(y);
      }
      if (cell.t === 'n' && typeof rawVal === 'number' && rawVal > 35000 && rawVal < 70000 && typeof cell.z === 'string' && /[dmy]/i.test(cell.z)) {
        const pd = parseSpreadsheetDate(rawVal, displayW, cell.t, cell.z);
        if (pd.year) yearCandidates.push(pd.year);
      } else if (displayW.length >= 8 && displayW.length <= 20) {
        const pd = parseSpreadsheetDate(rawVal, displayW, cell.t, cell.z);
        if (pd.confidence === 'exact' && pd.year) yearCandidates.push(pd.year);
      }
    }

    if (cells.length > 0) {
      rawRows.push({ rowNumber: r + 1, cells });
    }
  }

  if (rawRows.length === 0) {
    return { name: sheetName, rowCount: 0, colCount: 0, detectedYear: sheetNameYear, isEmpty: true, tables: [] };
  }

  // Pick most frequent year hint (prioritizing sheetName year if present)
  let detectedYear: number | null = sheetNameYear;
  if (!detectedYear && yearCandidates.length > 0) {
    const freq = new Map<number, number>();
    for (const y of yearCandidates) freq.set(y, (freq.get(y) || 0) + 1);
    detectedYear = Array.from(freq.entries()).sort((a, b) => b[1] - a[1])[0][0];
  }

  // Split into horizontal column regions using merge-aware bridging so merged description ranges
  // (e.g. A:C, B:C, A:B, B:D) stay glued to their transaction table while blank separator columns
  // still split side-by-side tables cleanly!
  const regions = buildColumnRegions(Array.from(nonEmptyColSet), rawRows, mergedRanges);
  const allTables: IStoredParsedTable[] = [];

  for (let regIdx = 0; regIdx < regions.length; regIdx++) {
    const reg = regions[regIdx];
    const regionRows = rawRows
      .map((r) => ({
        rowNumber: r.rowNumber,
        cells: r.cells.filter((c) => c.c >= reg.colStart && c.c <= reg.colEnd),
      }))
      .filter((r) => r.cells.length > 0);

    if (regionRows.length === 0) continue;

    let currentBannerTitle: string | null = null;
    let currentMonthHint: number | null = null;
    let currentYearHint: number | null = detectedYear;
    let currentSectionLabel: string | null = null;
    let activeTable: IStoredParsedTable | null = null;
    let monthSectionsSeen = new Set<number>();
    const regionTables: IStoredParsedTable[] = [];

    for (let i = 0; i < regionRows.length; i++) {
      const rr = regionRows[i];

      // Single-cell row inside this region: year banner, month section heading, label-less subtotal, or title banner
      if (rr.cells.length === 1) {
        const singleCell = rr.cells[0];
        const singleText = getCellText(singleCell);
        const yearOnly = isYearBannerOnly(singleText);
        if (yearOnly) {
          currentYearHint = yearOnly;
          continue;
        }
        const mh = parseMonthHeading(singleText);
        if (mh) {
          currentMonthHint = mh.month;
          if (mh.year) currentYearHint = mh.year;
          currentSectionLabel = singleText;
          monthSectionsSeen.add(mh.month);
          if (activeTable) {
            activeTable.monthSectionCount = monthSectionsSeen.size;
          }
          continue;
        }
        if (activeTable && (isStandaloneSubtotalNumber(singleCell) || isAggregateFormula(singleCell.f))) {
          activeTable.rows.push({
            rowNumber: rr.rowNumber,
            cells: rr.cells,
            monthHint: currentMonthHint,
            yearHint: currentYearHint,
            sectionLabel: currentSectionLabel,
            isSubtotalRow: true,
          });
          if (singleCell.f) activeTable.formulaCellCount += 1;
          continue;
        }
        const bannerYear = extractYearFromText(singleText);
        if (bannerYear) currentYearHint = bannerYear;
        if (!isSummaryTotalRowLabel(singleText)) {
          if (activeTable && /\bsummary\b/i.test(singleText) && activeTable.rows.length > 0) {
            regionTables.push(activeTable);
            activeTable = null;
            monthSectionsSeen = new Set<number>();
          }
          currentBannerTitle = singleText;
        }
        continue;
      }

      // Check if row is a column header row
      if (isHeaderRow(rr.cells)) {
        const headerLabels = rr.cells.map((c) => getCellText(c).toLowerCase().trim());
        const headerKey = rr.cells.map((c) => `${c.c}:${getCellText(c).toLowerCase().trim()}`).join('|');

        if (
          activeTable &&
          activeTable.headers
            .filter((h) => h.label !== 'Month' || rr.cells.some((c) => c.c === h.index))
            .map((h) => `${h.index}:${h.label.toLowerCase().trim()}`)
            .join('|') === headerKey
        ) {
          continue;
        }
        const activeHeaderLabels = activeTable ? activeTable.headers.map((h) => h.label.toLowerCase().trim()) : [];
        if (
          activeTable &&
          activeHeaderLabels.length === headerLabels.length &&
          activeHeaderLabels.every((lbl, idx) => lbl === headerLabels[idx])
        ) {
          continue;
        }

        if (activeTable) {
          regionTables.push(activeTable);
        }

        const previewRowNums = new Set(regionRows.slice(i + 1, i + 40).map((r) => r.rowNumber));
        const logicalMerges = detectLogicalMergedSpans(reg, mergedRanges, previewRowNums, rr.rowNumber - 1);

        const coveredByMerge = new Set<number>();
        const headers: ImportDetectedTable['headers'] = [];
        for (const c of rr.cells) {
          if (coveredByMerge.has(c.c)) continue;
          const mergeMatch = logicalMerges.find((m) => c.c >= m.colStart && c.c <= m.colEnd);
          const colStart = mergeMatch ? mergeMatch.colStart : c.c;
          const colEnd = mergeMatch ? mergeMatch.colEnd : c.c;
          if (mergeMatch) {
            for (let mc = colStart; mc <= colEnd; mc++) coveredByMerge.add(mc);
          }
          const rawLabel = getCellText(c);
          const rangeLabel = formatColRangeLabel(colStart, colEnd);
          headers.push({
            index: colStart,
            label: rawLabel || (mergeMatch ? `Merged ${rangeLabel}` : `Column ${rangeLabel}`),
            suggestedField: inferFieldFromHeader(rawLabel),
            sampleValues: [],
            isMerged: Boolean(mergeMatch),
            mergeRange: mergeMatch ? rangeLabel : undefined,
            colStart,
            colEnd,
          });
        }

        // Detect blank-header left row-label column (e.g. H2 empty above JAN..DEC, ANNUAL TOTAL)
        const minHeaderCol = Math.min(...headers.map((h) => h.colStart ?? h.index));
        if (minHeaderCol > reg.colStart) {
          const followingRows = regionRows.slice(i + 1, i + 25);
          for (let lc = reg.colStart; lc < minHeaderCol; lc++) {
            const leftVals = followingRows
              .map((fr) => fr.cells.find((fc) => fc.c === lc))
              .filter((fc): fc is IStoredParsedRow['cells'][number] => Boolean(fc))
              .map((fc) => getCellText(fc))
              .filter(Boolean);
            if (leftVals.length >= 2) {
              const monthHits = leftVals.filter((v) => parseMonthHeading(v) !== null || isSummaryTotalRowLabel(v)).length;
              const isMonthLabelCol = monthHits >= Math.max(2, Math.floor(leftVals.length * 0.5));
              headers.unshift({
                index: lc,
                label: isMonthLabelCol ? 'Month' : `Column ${XLSX.utils.encode_col(lc)}`,
                suggestedField: 'ignore',
                sampleValues: leftVals.slice(0, 4),
                isMerged: false,
                colStart: lc,
                colEnd: lc,
              });
            }
          }
          headers.sort((a, b) => (a.colStart ?? a.index) - (b.colStart ?? b.index));
        }

        const mapping: ImportColumnMapping = {};
        for (const h of headers) {
          mapping[String(h.index)] = h.suggestedField;
        }

        const tableTitle =
          currentBannerTitle ||
          (currentSectionLabel && !parseMonthHeading(currentSectionLabel) ? currentSectionLabel : null) ||
          `${sheetName} — Table ${regionTables.length + allTables.length + 1}`;

        monthSectionsSeen = new Set<number>();
        if (currentMonthHint) monthSectionsSeen.add(currentMonthHint);

        activeTable = {
          id: `${sheetName}__r${regIdx}__t${regionTables.length + 1}`.replace(/\s+/g, '_'),
          sheetName,
          title: tableTitle,
          classification: 'transactions',
          classificationReason: 'Detected individual transaction header row',
          defaultInclude: true,
          colStart: reg.colStart,
          colEnd: reg.colEnd,
          headerRow: rr.rowNumber,
          dataRowCount: 0,
          headers,
          sampleRows: [],
          detectedMapping: mapping,
          detectedType: defaultType,
          monthSectionCount: monthSectionsSeen.size,
          formulaCellCount: 0,
          detectedYear: currentYearHint,
          rows: [],
        };
        currentBannerTitle = null;
        continue;
      }

      // Data row
      if (!activeTable) {
        const candidateDataRows = regionRows
          .slice(i)
          .filter((cand) => cand.cells.length >= 2 && !isHeaderRow(cand.cells));
        if (candidateDataRows.length >= 1 && rr.cells.length >= 2) {
          const sampleRowNums = new Set(candidateDataRows.slice(0, 40).map((r) => r.rowNumber));
          const logicalMerges = detectLogicalMergedSpans(reg, mergedRanges, sampleRowNums);
          const inferredHeaders = inferHeadersFromDataRows(
            candidateDataRows.slice(0, 25),
            reg,
            logicalMerges
          );
          if (inferredHeaders) {
            activeTable = {
              id: `${sheetName}__r${regIdx}__t${regionTables.length + 1}`.replace(/\s+/g, '_'),
              sheetName,
              title: currentBannerTitle || `${sheetName} — Table ${regionTables.length + allTables.length + 1}`,
              classification: 'transactions',
              classificationReason: 'Detected table columns from consistent data patterns (no header row)',
              defaultInclude: true,
              colStart: reg.colStart,
              colEnd: reg.colEnd,
              headerRow: rr.rowNumber,
              dataRowCount: 0,
              headers: inferredHeaders,
              sampleRows: [],
              detectedMapping: Object.fromEntries(inferredHeaders.map((h) => [String(h.index), h.suggestedField])),
              detectedType: defaultType,
              monthSectionCount: monthSectionsSeen.size,
              formulaCellCount: 0,
              detectedYear: currentYearHint,
              rows: [],
            };
          } else {
            continue;
          }
        } else {
          continue;
        }
      }

      const formulaCountInRow = rr.cells.filter((c) => Boolean(c.f)).length;
      activeTable.formulaCellCount += formulaCountInRow;

      activeTable.rows.push({
        rowNumber: rr.rowNumber,
        cells: rr.cells,
        monthHint: currentMonthHint,
        yearHint: currentYearHint,
        sectionLabel: currentSectionLabel,
      });
    }

    if (activeTable) {
      regionTables.push(activeTable);
    }

    for (const tbl of regionTables) {
      const dataRowsOnly = tbl.rows.filter((r) => !r.isSubtotalRow);
      tbl.dataRowCount = dataRowsOnly.length;
      tbl.sampleRows = dataRowsOnly.slice(0, 5).map((r) => {
        const cellMap = getRowCellMap(r);
        return tbl.headers.map((h) => getCellText(getLogicalCell(cellMap, h)));
      });
      for (const h of tbl.headers) {
        h.sampleValues = dataRowsOnly
          .slice(0, 6)
          .map((r) => getCellText(getLogicalCell(getRowCellMap(r), h)))
          .filter(Boolean)
          .slice(0, 3);
      }

      refineColumnMappingByData(tbl);
      classifyTable(tbl, defaultType);
      allTables.push(tbl);
    }
  }

  reconcileSummaryMatrixTables(allTables, detectedYear, defaultType);

  return {
    name: sheetName,
    rowCount: totalRows,
    colCount: totalCols,
    detectedYear,
    isEmpty: false,
    mergedRanges,
    tables: allTables,
  };
}

function inferHeadersFromDataRows(
  sampleRows: RawRowBundle[],
  region: { colStart: number; colEnd: number },
  logicalMerges: Array<{ colStart: number; colEnd: number }> = []
): ImportDetectedTable['headers'] | null {
  const colIndices = new Set<number>();
  for (const r of sampleRows) {
    for (const c of r.cells) {
      const mergeMatch = logicalMerges.find((m) => c.c >= m.colStart && c.c <= m.colEnd);
      colIndices.add(mergeMatch ? mergeMatch.colStart : c.c);
    }
  }
  const cols = Array.from(colIndices).sort((a, b) => a - b);
  if (cols.length < 2) return null;

  let hasDateCol = false;
  let hasAmountCol = false;
  let hasTextCol = false;

  const colStats = cols.map((colIdx) => {
    const mergeMatch = logicalMerges.find((m) => m.colStart === colIdx);
    const colStart = mergeMatch ? mergeMatch.colStart : colIdx;
    const colEnd = mergeMatch ? mergeMatch.colEnd : colIdx;

    const vals: IStoredParsedRow['cells'] = [];
    for (const r of sampleRows) {
      const hit =
        r.cells.find((c) => c.c === colStart) ||
        (mergeMatch ? r.cells.find((c) => c.c >= colStart && c.c <= colEnd) : undefined);
      if (hit) vals.push(hit);
    }

    let dateScore = 0;
    let amountScore = 0;
    let statusScore = 0;
    let textScore = 0;
    for (const v of vals) {
      const txt = getCellText(v);
      if (!txt) continue;
      if (getCellDate(v).confidence === 'exact') dateScore++;
      else if (classifyPaymentStatus(txt) !== 'unknown') statusScore++;
      else if (getCellAmount(v) !== null) amountScore++;
      else if (txt.length > 0) textScore++;
    }

    return { colStart, colEnd, mergeMatch, vals, dateScore, amountScore, statusScore, textScore };
  });

  const assignments = new Map<number, ImportMappableField>();
  for (const st of colStats) {
    if (st.vals.length === 0) continue;
    if (!hasDateCol && st.dateScore > 0 && st.dateScore >= st.vals.length * 0.5) {
      assignments.set(st.colStart, 'date');
      hasDateCol = true;
    } else if (st.statusScore > 0 && st.statusScore >= st.vals.length * 0.5) {
      assignments.set(st.colStart, 'status');
    } else if (!hasAmountCol && st.amountScore > 0 && st.amountScore >= st.vals.length * 0.5) {
      assignments.set(st.colStart, 'amount');
      hasAmountCol = true;
    }
  }

  const textCandidates = colStats
    .filter((st) => !assignments.has(st.colStart) && st.textScore > 0 && st.textScore >= st.vals.length * 0.5)
    .sort((a, b) => (b.mergeMatch ? 1 : 0) - (a.mergeMatch ? 1 : 0) || b.textScore - a.textScore);

  if (textCandidates.length > 0) {
    assignments.set(textCandidates[0].colStart, 'title');
    hasTextCol = true;
  }

  const headers: ImportDetectedTable['headers'] = colStats.map((st) => {
    const rangeLabel = formatColRangeLabel(st.colStart, st.colEnd);
    const suggestedField = assignments.get(st.colStart) || 'ignore';
    const baseLabel = st.mergeMatch
      ? suggestedField === 'title'
        ? `Merged Description (${rangeLabel})`
        : `Merged ${rangeLabel}`
      : `Column ${rangeLabel}`;

    return {
      index: st.colStart,
      label: baseLabel,
      suggestedField,
      sampleValues: st.vals.slice(0, 3).map((v) => getCellText(v)).filter(Boolean),
      isMerged: Boolean(st.mergeMatch),
      mergeRange: st.mergeMatch ? rangeLabel : undefined,
      colStart: st.colStart,
      colEnd: st.colEnd,
    };
  });

  return (hasDateCol || hasTextCol) && hasAmountCol ? headers : null;
}

function refineColumnMappingByData(tbl: IStoredParsedTable): void {
  const mapping = tbl.detectedMapping;
  const usedFields = new Set(Object.values(mapping).filter((f) => f !== 'ignore'));

  // Refine date / amount / status / title using actual cell values when header didn't match
  for (const h of tbl.headers) {
    if (mapping[String(h.index)] !== 'ignore') continue;
    const vals = tbl.rows
      .map((r) => getRowCellMap(r).get(h.index))
      .filter((c): c is IStoredParsedRow['cells'][number] => Boolean(c));
    if (vals.length === 0) continue;

    let dateHits = 0;
    let amountHits = 0;
    let statusHits = 0;
    let textHits = 0;

    for (const v of vals.slice(0, 30)) {
      const txt = getCellText(v);
      if (getCellDate(v).confidence === 'exact') dateHits++;
      else if (classifyPaymentStatus(txt) !== 'unknown') statusHits++;
      else if (getCellAmount(v) !== null) amountHits++;
      else if (txt.length >= 2) textHits++;
    }

    const denom = Math.min(vals.length, 30);
    if (!usedFields.has('date') && dateHits / denom >= 0.6) {
      mapping[String(h.index)] = 'date';
      h.suggestedField = 'date';
      usedFields.add('date');
    } else if (!usedFields.has('status') && statusHits / denom >= 0.6) {
      mapping[String(h.index)] = 'status';
      h.suggestedField = 'status';
      usedFields.add('status');
    } else if (!usedFields.has('amount') && !usedFields.has('incomeAmount') && !usedFields.has('expenseAmount') && amountHits / denom >= 0.6) {
      mapping[String(h.index)] = 'amount';
      h.suggestedField = 'amount';
      usedFields.add('amount');
    } else if (!usedFields.has('title') && textHits / denom >= 0.6 && !/^(month|period)$/i.test(h.label.trim())) {
      mapping[String(h.index)] = 'title';
      h.suggestedField = 'title';
      usedFields.add('title');
    }
  }

  // Detect mixed income/expense table if both incomeAmount and expenseAmount columns exist or type column exists
  const mappedValues = Object.values(mapping);
  if ((mappedValues.includes('incomeAmount') && mappedValues.includes('expenseAmount')) || mappedValues.includes('type')) {
    tbl.detectedType = 'mixed';
  }
}

function classifyTable(tbl: IStoredParsedTable, defaultType: ImportDefaultType): void {
  const headerLower = tbl.headers.map((h) => h.label.toLowerCase().trim());
  const titleLower = tbl.title.toLowerCase();

  // Check if one column is a Month/Period column
  const monthCol = tbl.headers.find((h) => /^(month|months|period|month\s*\/\s*year)$/i.test(h.label.trim()));
  let monthValueHits = 0;
  let totalRowHits = 0;

  if (monthCol) {
    for (const r of tbl.rows) {
      const txt = getCellText(getRowCellMap(r).get(monthCol.index));
      if (!txt) continue;
      if (isSummaryTotalRowLabel(txt)) {
        totalRowHits++;
      } else if (parseMonthHeading(txt)) {
        monthValueHits++;
      }
    }
  }

  // Count non-month columns that are numeric or formula
  const nonMonthCols = tbl.headers.filter((h) => h.index !== monthCol?.index);
  const hasExplicitDescription = tbl.headers.some((h) => {
    const f = tbl.detectedMapping[String(h.index)];
    return f === 'title' && !/^(month|months|period|freelance|salary|total)$/i.test(h.label.trim());
  });
  const hasExactDateCol = tbl.headers.some((h) => tbl.detectedMapping[String(h.index)] === 'date');

  // Detect Summary Matrix (e.g. Month | Freelance | Salary | Total)
  if (monthCol && monthValueHits >= 1 && nonMonthCols.length >= 2 && !hasExplicitDescription && !hasExactDateCol) {
    tbl.classification = 'summary_matrix';
    tbl.classificationReason =
      'Detected monthly summary matrix table (Month column with summarized stream/total columns). Totals and duplicated streams will be excluded automatically.';
    tbl.defaultInclude = false; // Handled via summaryColumns extraction rules, NOT naive row import!
    return;
  }

  // Also detect month-label rows even if column header wasn't literally "Month"
  if (!hasExplicitDescription && !hasExactDateCol && tbl.headers.length >= 2) {
    const firstCol = tbl.headers[0];
    let firstColMonths = 0;
    for (const r of tbl.rows) {
      const txt = getCellText(getRowCellMap(r).get(firstCol.index));
      if (parseMonthHeading(txt)) firstColMonths++;
    }
    if (firstColMonths >= 2 && firstColMonths >= Math.floor(tbl.rows.length * 0.4)) {
      tbl.classification = 'summary_matrix';
      tbl.classificationReason =
        'Detected monthly summary matrix based on monthly row labels without individual transaction descriptions/dates.';
      tbl.defaultInclude = false;
      return;
    }
  }

  // Detect pure summary table (e.g. Annual Totals / Overview / mostly formulas)
  const totalCells = tbl.rows.reduce((acc, r) => acc + r.cells.length, 0);
  const formulaRatio = totalCells > 0 ? tbl.formulaCellCount / totalCells : 0;
  const hasSummaryTitle = /\b(annual\s*summary|yearly\s*summary|income\s*summary|expense\s*summary|grand\s*total|monthly\s*summary|overview|totals)\b/i.test(titleLower);
  const allRowsAreTotals = tbl.rows.length > 0 && tbl.rows.every((r) => {
    const firstTxt = getCellText(r.cells[0]);
    return isSummaryTotalRowLabel(firstTxt) || r.cells.some((c) => isAggregateFormula(c.f));
  });

  if (
    (hasSummaryTitle && !hasExplicitDescription && !hasExactDateCol) ||
    allRowsAreTotals ||
    (formulaRatio >= 0.65 && !hasExplicitDescription) ||
    (tbl.headers.length === 2 && headerLower.some((h) => SUMMARY_COLUMN_HEADER_RE.test(h)) && !hasExactDateCol && tbl.rows.length <= 5)
  ) {
    tbl.classification = 'summary';
    tbl.classificationReason = allRowsAreTotals
      ? 'Detected summary/totals rows (aggregate labels or formulas).'
      : formulaRatio >= 0.65
      ? 'Detected calculated summary table (majority formula cells).'
      : 'Detected summary overview table.';
    tbl.defaultInclude = false;
    return;
  }

  // Otherwise individual transactions table
  tbl.classification = 'transactions';
  tbl.classificationReason =
    tbl.monthSectionCount > 0
      ? `Detected individual transaction table across ${tbl.monthSectionCount} monthly section(s).`
      : 'Detected individual transaction records.';
  tbl.defaultInclude = true;
  tbl.detectedType = tbl.detectedType || defaultType;
}

/**
 * Reconciles summary_matrix tables against individual transaction tables in the same sheet.
 * - Always excludes Total / Grand Total / Monthly Total / Annual Total columns and rows.
 * - Excludes columns matching individual transaction streams (e.g. Freelance column when left-side
 *   freelance project rows already exist) by header name OR monthly sum match!
 * - Marks standalone monthly entry columns (e.g. Salary column) as 'extract_monthly_entry' so each
 *   month's salary is imported ONCE as an individual income transaction!
 */
function reconcileSummaryMatrixTables(
  tables: IStoredParsedTable[],
  sheetYear: number | null,
  defaultType: ImportDefaultType
): void {
  const txTables = tables.filter((t) => t.classification === 'transactions');
  const matrixTables = tables.filter((t) => t.classification === 'summary_matrix');
  if (matrixTables.length === 0) return;

  // Build monthly sum index from all individual transaction tables (excluding total rows & pending? check both total & received!)
  const txAllMonthlySums = new Map<number, number>();
  const txReceivedMonthlySums = new Map<number, number>();
  const txStreamKeywords = new Set<string>();

  for (const txTbl of txTables) {
    const titleLower = `${txTbl.title} ${txTbl.sheetName}`.toLowerCase();
    for (const kw of ['freelance', 'project', 'client', 'consulting', 'gig', 'design', 'web']) {
      if (titleLower.includes(kw)) txStreamKeywords.add(kw);
    }
    // Check header labels too (e.g. "Project" strongly indicates freelance projects!)
    if (txTbl.headers.some((h) => /\b(project|client)\b/i.test(h.label))) {
      txStreamKeywords.add('freelance');
      txStreamKeywords.add('project');
    }

    const dateCol = txTbl.headers.find((h) => txTbl.detectedMapping[String(h.index)] === 'date');
    const titleCol = txTbl.headers.find((h) => txTbl.detectedMapping[String(h.index)] === 'title');
    const amtCol = txTbl.headers.find((h) =>
      ['amount', 'incomeAmount', 'expenseAmount'].includes(txTbl.detectedMapping[String(h.index)])
    );
    const catCol = txTbl.headers.find((h) => txTbl.detectedMapping[String(h.index)] === 'category');
    const statusCol = txTbl.headers.find((h) => txTbl.detectedMapping[String(h.index)] === 'status');

    for (const r of txTbl.rows) {
      if (r.isSubtotalRow) continue;
      const cmap = getRowCellMap(r);
      const tTxt = titleCol ? getCellText(getLogicalCell(cmap, titleCol)) : getCellText(r.cells[0]);
      if (isSummaryTotalRowLabel(tTxt)) continue;

      if (catCol) {
        const cTxt = getCellText(getLogicalCell(cmap, catCol)).toLowerCase();
        if (cTxt) txStreamKeywords.add(cTxt);
      }

      const amt = amtCol ? getCellAmount(getLogicalCell(cmap, amtCol)) : null;
      if (amt === null || amt <= 0) continue;

      let month = r.monthHint || null;
      if (dateCol) {
        const pd = getCellDate(getLogicalCell(cmap, dateCol));
        if (pd.month) month = pd.month;
      }
      if (!month) continue;

      txAllMonthlySums.set(month, Math.round(((txAllMonthlySums.get(month) || 0) + amt) * 100) / 100);
      const st = statusCol ? classifyPaymentStatus(getCellText(getLogicalCell(cmap, statusCol))) : 'received';
      if (st !== 'pending') {
        txReceivedMonthlySums.set(month, Math.round(((txReceivedMonthlySums.get(month) || 0) + amt) * 100) / 100);
      }
    }
  }

  for (const mTbl of matrixTables) {
    const monthCol =
      mTbl.headers.find((h) => /^(month|months|period|month\s*\/\s*year)$/i.test(h.label.trim())) ||
      mTbl.headers[0];
    const summaryColumns: ImportSummaryColumnInfo[] = [];

    for (const h of mTbl.headers) {
      if (h.index === monthCol.index) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'month_label',
          reason: 'Identifies the month for each summary row.',
          nonEmptyCount: mTbl.rows.length,
          formulaCount: 0,
        });
        continue;
      }

      const colLabelLower = h.label.toLowerCase().trim();
      let nonEmptyCount = 0;
      let formulaCount = 0;
      let sumMatchCount = 0;
      let comparedMonths = 0;

      for (const r of mTbl.rows) {
        const cmap = getRowCellMap(r);
        const monthText = getCellText(cmap.get(monthCol.index));
        if (!monthText || isSummaryTotalRowLabel(monthText)) continue;
        const mh = parseMonthHeading(monthText);
        if (!mh) continue;

        const cell = cmap.get(h.index);
        if (!cell) continue;
        const amt = getCellAmount(cell);
        if (amt !== null) nonEmptyCount++;
        if (cell.f && isAggregateFormula(cell.f)) formulaCount++;

        if (amt !== null && amt > 0) {
          const allSum = txAllMonthlySums.get(mh.month) || 0;
          const recSum = txReceivedMonthlySums.get(mh.month) || 0;
          if (allSum > 0 || recSum > 0) {
            comparedMonths++;
            if (Math.abs(amt - allSum) <= 1 || Math.abs(amt - recSum) <= 1) {
              sumMatchCount++;
            }
          }
        }
      }

      // 1. Always exclude Total / Grand Total / Net / Sum / Balance columns
      if (SUMMARY_COLUMN_HEADER_RE.test(colLabelLower)) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'exclude_total',
          reason: `"${h.label}" is a calculated total column (computed automatically by M12).`,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      // 2. Exclude columns whose non-empty cells are majority aggregate formulas (=SUM, =SUMIF, etc.)
      if (nonEmptyCount > 0 && formulaCount >= Math.ceil(nonEmptyCount * 0.5)) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'exclude_formula',
          reason: `"${h.label}" contains formula-aggregated totals and is excluded to avoid duplicating individual transactions.`,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      // 3. Exclude columns that match an individual transaction table by stream keyword OR monthly sum equality!
      const keywordMatched =
        txTables.length > 0 &&
        (Array.from(txStreamKeywords).some((kw) => colLabelLower.includes(kw)) ||
          (colLabelLower.includes('freelance') && txTables.length > 0));
      const sumsMatched = comparedMonths >= 2 && sumMatchCount / comparedMonths >= 0.6;

      if (keywordMatched || sumsMatched) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'exclude_duplicate_stream',
          reason: keywordMatched
            ? `Monthly "${h.label}" totals excluded — individual ${h.label} transactions are already detected in the transaction table.`
            : `Monthly "${h.label}" values match the sums of individual transaction rows and are excluded to prevent double-counting.`,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      // 4. Standalone monthly recurring entry (e.g. Salary column during Income import!)
      const isIncomeStream = STREAM_INCOME_HINTS.some((s) => colLabelLower.includes(s));
      const isExpenseStream = STREAM_EXPENSE_HINTS.some((s) => colLabelLower.includes(s));
      const isNonEntryMetaCol = /\b(received|paid|status|notes?|remarks?|comment|tax|tds|deduction)\b/i.test(colLabelLower);

      if (isNonEntryMetaCol) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'exclude_formula',
          reason: `Summary metadata column "${h.label}" excluded to avoid importing aggregated or non-transaction figures.`,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      if (defaultType === 'income' && isIncomeStream) {
        const inferredCategory = colLabelLower.includes('salary')
          ? 'Salary'
          : colLabelLower.includes('freelance')
          ? 'Freelance income'
          : colLabelLower.includes('interest')
          ? 'Interest'
          : colLabelLower.includes('dividend')
          ? 'Investments'
          : h.label;

        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'extract_monthly_entry',
          reason: `Each non-zero month's "${h.label}" amount is extracted once as an individual ${defaultType} transaction (annual totals excluded).`,
          inferredCategory,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      if (defaultType === 'expense' && isExpenseStream) {
        summaryColumns.push({
          colIndex: h.index,
          header: h.label,
          action: 'extract_monthly_entry',
          reason: `Each non-zero month's "${h.label}" amount is extracted once as an individual expense transaction (annual totals excluded).`,
          inferredCategory: h.label,
          nonEmptyCount,
          formulaCount,
        });
        continue;
      }

      // Otherwise treat cautiously as excluded unless user explicitly enables
      summaryColumns.push({
        colIndex: h.index,
        header: h.label,
        action: 'exclude_formula',
        reason: `Summary column "${h.label}" excluded by default. Enable it only if each month represents a separate standalone transaction.`,
        nonEmptyCount,
        formulaCount,
      });
    }

    mTbl.summaryColumns = summaryColumns;
    mTbl.detectedYear = mTbl.detectedYear || sheetYear;
  }
}

/**
 * Default file-upload spreadsheet adapter backed by SheetJS (xlsx 0.20.3).
 * Never executes macros or formulas; reads cached values safely.
 */
export const fileUploadSpreadsheetAdapter: SpreadsheetSourceAdapter = {
  sourceType: 'file_upload',
  async loadWorkbook({ buffer, filename, mimeType }) {
    const format = validateSpreadsheetFile(buffer, filename, mimeType);
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const warnings: string[] = [];

    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, {
        type: 'buffer',
        cellFormula: true, // Read-only formula text for summary detection (NEVER evaluated)
        cellDates: false, // Keep Excel serial numbers to avoid timezone shifting
        cellNF: true, // Preserve number formats for date detection
        bookVBA: false, // Do NOT load VBA macros
        sheetStubs: false,
      });
    } catch {
      throw new AppError(
        'Unable to read spreadsheet. The file may be corrupted, password-protected, or in an unsupported format.',
        400,
        'CORRUPTED_FILE'
      );
    }

    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new AppError('The uploaded workbook contains no worksheets.', 400, 'EMPTY_WORKBOOK');
    }

    if (workbook.SheetNames.length > MAX_IMPORT_SHEETS) {
      throw new AppError(
        `Workbook contains ${workbook.SheetNames.length} worksheets, exceeding the maximum of ${MAX_IMPORT_SHEETS}.`,
        400,
        'TOO_MANY_SHEETS'
      );
    }

    const sheets: IStoredParsedSheet[] = [];
    let totalRowsDetected = 0;

    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      if (!ws) continue;
      // Note: defaultType is refined during analyze; we pass 'income' initially and re-reconcile in analyze
      const parsedSheet = parseWorksheetToStoredSheet(ws, sheetName, 'income', warnings);
      sheets.push(parsedSheet);
      totalRowsDetected += parsedSheet.rowCount;
    }

    if (sheets.every((s) => s.isEmpty || s.tables.length === 0)) {
      warnings.push('No structured financial tables were automatically detected. Please verify the spreadsheet has rows and columns.');
    }

    return {
      format,
      fileHash,
      sheets,
      totalRowsDetected,
      warnings,
    };
  },
};

export interface CategoryLookupItem {
  id: string;
  name: string;
  type: 'income' | 'expense' | 'investment';
  isEnabled: boolean;
}

export interface ExtractCandidatesOptions {
  userId: string;
  session: IImportPreviewSession;
  selectedSheets?: string[];
  selectedTableIds?: string[];
  includeSalaryColumns?: Record<string, boolean>; // key: `${tableId}:${colIndex}`
  tableMappings?: Record<string, ImportColumnMapping>;
  tableTypes?: Record<string, 'income' | 'expense' | 'mixed'>;
  defaultType: ImportDefaultType;
  defaultCategory?: string;
  categoryMappings?: Record<string, string>;
  salaryDay?: number | 'last';
  yearOverride?: number | null;
  defaultPastTransaction?: boolean;
  defaultPaymentMethod?: PaymentMethod;
  defaultPaymentChannel?: PaymentChannel;
  defaultAccountId?: string;
  defaultCreditCardId?: string;
  userCategories: CategoryLookupItem[];
}

function resolveCategoryForRow(params: {
  rawCategory: string | undefined;
  defaultCategory: string | undefined;
  categoryMappings: Record<string, string>;
  type: 'income' | 'expense';
  userCategories: CategoryLookupItem[];
}): { category: string; categoryId?: string; valid: boolean; warning?: string } {
  const { rawCategory, defaultCategory, categoryMappings, type, userCategories } = params;
  const typedCats = userCategories.filter((c) => c.type === type);
  const byLower = new Map(typedCats.map((c) => [c.name.trim().toLowerCase(), c]));

  // 1. Explicit spreadsheet category mapping
  const rawTrimmed = (rawCategory || '').trim();
  const mappedName =
    (rawTrimmed && (categoryMappings[rawTrimmed] || categoryMappings[rawTrimmed.toLowerCase()])) ||
    undefined;

  const candidateName = (mappedName || rawTrimmed || defaultCategory || '').trim();

  if (!candidateName || candidateName.toLowerCase() === 'uncategorized') {
    return { category: 'Uncategorized', valid: true };
  }

  // Exact case-insensitive match to existing M12 category for this type
  const matched = byLower.get(candidateName.toLowerCase());
  if (matched) {
    return {
      category: matched.name,
      categoryId: matched.id,
      valid: true,
      warning: !matched.isEnabled ? `Category "${matched.name}" is currently disabled (preserved for historical import).` : undefined,
    };
  }

  // Safe synonym match only for obvious standard defaults (never creates a new category!)
  const lower = candidateName.toLowerCase();
  if (type === 'income') {
    if (lower.includes('freelance')) {
      const f = byLower.get('freelance income');
      if (f) return { category: f.name, categoryId: f.id, valid: true };
    }
    if (lower.includes('salary')) {
      const s = byLower.get('salary');
      if (s) return { category: s.name, categoryId: s.id, valid: true };
    }
  } else {
    if (lower.includes('transport') || lower.includes('cab') || lower.includes('uber') || lower.includes('ola')) {
      const t = byLower.get('transportation');
      if (t) return { category: t.name, categoryId: t.id, valid: true };
    }
    if (lower.includes('grocery') || lower.includes('groceries')) {
      const g = byLower.get('groceries');
      if (g) return { category: g.name, categoryId: g.id, valid: true };
    }
  }

  // Do NOT silently create categories or import invalid references!
  return {
    category: candidateName,
    valid: false,
    warning: `Category "${candidateName}" does not match an existing M12 ${type} category. Map it to an existing category or Uncategorized.`,
  };
}

function resolvePaymentMethod(rawMethod: string | undefined, fallback: PaymentMethod): PaymentMethod {
  if (!rawMethod) return fallback;
  const s = rawMethod.toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (s.includes('upi') || s.includes('gpay') || s.includes('phonepe') || s.includes('paytm')) return PaymentMethod.UPI;
  if (s.includes('credit')) return PaymentMethod.CREDIT_CARD;
  if (s.includes('debit')) return PaymentMethod.DEBIT_CARD;
  if (s.includes('net bank') || s.includes('netbank') || s.includes('online bank')) return PaymentMethod.NET_BANKING;
  if (s.includes('neft') || s.includes('rtgs') || s.includes('imps') || s.includes('bank transfer') || s.includes('transfer')) return PaymentMethod.BANK_TRANSFER;
  if (s.includes('cash')) return PaymentMethod.CASH;
  if (s.includes('wallet')) return PaymentMethod.WALLET;
  if (s.includes('cheque') || s.includes('check')) return PaymentMethod.CHEQUE;
  return fallback;
}

/**
 * Extracts individual transaction candidates & excluded summary rows from a stored preview session.
 * Always excludes summary totals BEFORE duplicate detection.
 */
export function extractImportCandidates(options: ExtractCandidatesOptions): {
  rows: ImportCandidateRow[];
  excludedSummaryRows: ImportExcludedRow[];
  detectedSpreadsheetCategories: string[];
  warnings: string[];
} {
  const {
    userId,
    session,
    selectedSheets,
    selectedTableIds,
    includeSalaryColumns = {},
    tableMappings = {},
    tableTypes = {},
    defaultType,
    defaultCategory,
    categoryMappings = {},
    salaryDay,
    yearOverride,
    defaultPastTransaction = true,
    defaultPaymentMethod,
    defaultPaymentChannel,
    defaultAccountId,
    defaultCreditCardId,
    userCategories,
  } = options;

  const warnings: string[] = [];
  const rows: ImportCandidateRow[] = [];
  const excludedSummaryRows: ImportExcludedRow[] = [];
  const detectedCatSet = new Set<string>();

  const sheetFilter = selectedSheets && selectedSheets.length > 0 ? new Set(selectedSheets) : null;
  const tableFilter = selectedTableIds && selectedTableIds.length > 0 ? new Set(selectedTableIds) : null;

  const fallbackMethod: PaymentMethod =
    defaultPaymentMethod ||
    (defaultCreditCardId ? PaymentMethod.CREDIT_CARD : defaultAccountId ? PaymentMethod.BANK_TRANSFER : PaymentMethod.OTHER);
  const fallbackChannel: PaymentChannel =
    defaultPaymentChannel ||
    (fallbackMethod === PaymentMethod.CASH || fallbackMethod === PaymentMethod.OTHER
      ? PaymentChannel.OFFLINE
      : PaymentChannel.ONLINE);

  for (const sheet of session.sheets) {
    if (sheet.isEmpty) continue;
    if (sheetFilter && !sheetFilter.has(sheet.name)) continue;

    // Re-run reconciliation for the requested defaultType so switching Income/Expense behaves accurately
    reconcileSummaryMatrixTables(sheet.tables, yearOverride || sheet.detectedYear, defaultType);

    for (const tbl of sheet.tables) {
      // Handle Summary Matrix tables (e.g. Monthly Income Summary with Freelance | Salary | Total)
      if (tbl.classification === 'summary_matrix') {
        const monthCol =
          tbl.headers.find((h) => /^(month|months|period|month\s*\/\s*year)$/i.test(h.label.trim())) ||
          tbl.headers[0];
        const summaryCols = tbl.summaryColumns || [];
        const effectiveYear = yearOverride || tbl.detectedYear || sheet.detectedYear || null;

        for (const r of tbl.rows) {
          const cmap = getRowCellMap(r);
          const monthText = getCellText(cmap.get(monthCol.index));
          if (!monthText) continue;

          // Annual Total / Grand Total / Monthly Total row — NEVER import any column from it!
          if (isSummaryTotalRowLabel(monthText)) {
            const firstTotalCol = summaryCols.find((sc) => sc.action === 'exclude_total');
            const totalAmt = firstTotalCol ? getCellAmount(cmap.get(firstTotalCol.colIndex)) : null;
            excludedSummaryRows.push({
              rowKey: `${tbl.id}__sumrow__${r.rowNumber}`,
              sheetName: sheet.name,
              rowNumber: r.rowNumber,
              tableId: tbl.id,
              reason: `Summary total row ("${monthText}") excluded — M12 computes totals automatically.`,
              rawSummary: `${monthText}${totalAmt !== null ? ` — ${totalAmt}` : ''}`,
              amount: totalAmt,
            });
            continue;
          }

          const mh = parseMonthHeading(monthText);
          if (!mh) continue;
          const rowYear = mh.year || effectiveYear;

          for (const sc of summaryCols) {
            if (sc.action === 'month_label') continue;
            const cell = cmap.get(sc.colIndex);
            const amt = getCellAmount(cell);
            if (amt === null || amt === 0) continue;

            const overrideKey = `${tbl.id}:${sc.colIndex}`;
            const explicitToggle = includeSalaryColumns[overrideKey];
            const shouldExtract =
              explicitToggle !== undefined ? explicitToggle : sc.action === 'extract_monthly_entry';

            // Never allow Total columns or aggregate formulas to be extracted even if toggled accidentally
            if (sc.action === 'exclude_total' || (cell?.f && isAggregateFormula(cell.f))) {
              excludedSummaryRows.push({
                rowKey: `${tbl.id}__c${sc.colIndex}__r${r.rowNumber}`,
                sheetName: sheet.name,
                rowNumber: r.rowNumber,
                tableId: tbl.id,
                reason:
                  cell?.f && isAggregateFormula(cell.f)
                    ? `Formula cell (${cell.f}) excluded — calculated summary value.`
                    : sc.reason,
                rawSummary: `${monthText} ${sc.header}`,
                amount: amt,
                category: sc.header,
              });
              continue;
            }

            if (!shouldExtract) {
              excludedSummaryRows.push({
                rowKey: `${tbl.id}__c${sc.colIndex}__r${r.rowNumber}`,
                sheetName: sheet.name,
                rowNumber: r.rowNumber,
                tableId: tbl.id,
                reason: sc.reason,
                rawSummary: `${monthText} — ${sc.header}`,
                amount: amt,
                category: sc.header,
              });
              continue;
            }

            // Extract individual monthly Salary (or standalone monthly entry)!
            const rawCat = sc.inferredCategory || sc.header;
            detectedCatSet.add(rawCat);
            const catRes = resolveCategoryForRow({
              rawCategory: rawCat,
              defaultCategory,
              categoryMappings,
              type: defaultType,
              userCategories,
            });

            let isoDate: string | null = null;
            let isSuggestedDate = false;
            let suggestedDateReason: string | undefined;

            if (rowYear) {
              const lastDay = getLastDayOfMonth(rowYear, mh.month);
              const chosenDay =
                salaryDay === 'last'
                  ? lastDay
                  : Math.min(Math.max(1, salaryDay ?? 1), lastDay);
              isoDate = formatYmd(rowYear, mh.month, chosenDay);
              isSuggestedDate = true;
              suggestedDateReason =
                salaryDay === undefined
                  ? `Inferred from month summary "${monthText}" (${rowYear}) — defaulted to 1st of month (${isoDate}). Please confirm or edit exact payment date.`
                  : salaryDay === 'last'
                  ? `Inferred from month summary "${monthText}" (${rowYear}) using month-end (${isoDate}). Please confirm exact payment date.`
                  : `Inferred from month summary "${monthText}" (${rowYear}) using day ${chosenDay} (${isoDate}).`;
            } else {
              warnings.push(`Year could not be determined for "${monthText} ${sc.header}" on sheet "${sheet.name}". Please specify a year or edit the date.`);
            }

            const title = `${sc.header} — ${MONTH_NAMES_FULL[mh.month - 1]}${rowYear ? ` ${rowYear}` : ''}`;
            const validationErrors: string[] = [];
            if (!isoDate) validationErrors.push('Date is required (year could not be determined automatically)');
            if (amt <= 0) validationErrors.push('Amount must be greater than zero');
            if (!catRes.valid) validationErrors.push(catRes.warning || 'Invalid category');
            if (!defaultPastTransaction && [PaymentMethod.UPI, PaymentMethod.DEBIT_CARD, PaymentMethod.NET_BANKING, PaymentMethod.BANK_TRANSFER].includes(fallbackMethod) && !defaultAccountId) {
              validationErrors.push('Bank account is required for normal bank-funded transaction');
            }

            const isInvalid = validationErrors.length > 0;
            rows.push({
              rowKey: `${tbl.id}__c${sc.colIndex}__r${r.rowNumber}`,
              sheetName: sheet.name,
              rowNumber: r.rowNumber,
              tableId: tbl.id,
              tableTitle: `${tbl.title} (${sc.header})`,
              type: defaultType,
              date: isoDate,
              rawDate: monthText,
              isSuggestedDate,
              suggestedDateReason,
              title,
              amount: Math.abs(amt),
              rawAmount: getCellText(cell),
              category: catRes.category,
              categoryId: catRes.categoryId,
              rawCategory: rawCat,
              categoryValid: catRes.valid,
              paymentStatusRaw: 'Received',
              paymentStatusClass: 'received',
              paymentMethod: fallbackMethod,
              paymentChannel: fallbackChannel,
              accountId: fallbackMethod === PaymentMethod.CREDIT_CARD ? undefined : defaultAccountId || undefined,
              creditCardId: fallbackMethod === PaymentMethod.CREDIT_CARD ? defaultCreditCardId || undefined : undefined,
              notes: `Imported from ${sheet.name} (${sc.header} monthly entry, row ${r.rowNumber})`,
              isPastTransaction: defaultPastTransaction,
              selected: !isInvalid,
              excludedByUser: false,
              duplicateStatus: 'new',
              duplicateOverride: 'none',
              duplicateMatch: null,
              validationStatus: isInvalid ? 'invalid' : 'valid',
              validationErrors,
              fingerprint: isoDate
                ? computeTransactionFingerprint({ userId, type: defaultType, date: isoDate, amount: Math.abs(amt), title })
                : '',
              isMonthlySalaryEntry: colIsSalary(sc.header),
            });
          }
        }
        continue;
      }

      // Skip excluded summary tables entirely (record excluded rows for transparency)
      const isSelectedTable = tableFilter ? tableFilter.has(tbl.id) : tbl.defaultInclude;
      if (!isSelectedTable) {
        if (tbl.classification === 'summary') {
          for (const r of tbl.rows) {
            const firstTxt = getCellText(r.cells[0]);
            const amtCell = r.cells.find((c, idx) => idx > 0 && getCellAmount(c) !== null);
            excludedSummaryRows.push({
              rowKey: `${tbl.id}__r${r.rowNumber}`,
              sheetName: sheet.name,
              rowNumber: r.rowNumber,
              tableId: tbl.id,
              reason: tbl.classificationReason,
              rawSummary: firstTxt || tbl.title,
              amount: amtCell ? getCellAmount(amtCell) : null,
            });
          }
        }
        continue;
      }

      // Process individual transaction table
      const mapping: ImportColumnMapping = tableMappings[tbl.id] || tbl.detectedMapping;
      const tblTypeMode = tableTypes[tbl.id] || tbl.detectedType || defaultType;

      const headerByIndex = new Map(tbl.headers.map((h) => [h.index, h]));
      const findHeader = (field: ImportMappableField) => {
        const entry = Object.entries(mapping).find(([, f]) => f === field);
        if (!entry) return undefined;
        const idx = parseInt(entry[0], 10);
        return (
          headerByIndex.get(idx) || {
            index: idx,
            colStart: idx,
            colEnd: idx,
            label: '',
            suggestedField: field,
            sampleValues: [],
          }
        );
      };

      const dateColHdr = findHeader('date');
      const titleColHdr = findHeader('title');
      const amountColHdr = findHeader('amount');
      const incomeColHdr = findHeader('incomeAmount');
      const expenseColHdr = findHeader('expenseAmount');
      const typeColHdr = findHeader('type');
      const catColHdr = findHeader('category');
      const statusColHdr = findHeader('status');
      const methodColHdr = findHeader('paymentMethod');
      const merchantColHdr = findHeader('merchant');
      const notesColHdr = findHeader('notes');

      const effectiveYear = yearOverride || tbl.detectedYear || sheet.detectedYear || null;

      for (const r of tbl.rows) {
        const cmap = getRowCellMap(r);

        if (r.isSubtotalRow) {
          const subCell = r.cells[0];
          const subAmt = subCell ? getCellAmount(subCell) : null;
          excludedSummaryRows.push({
            rowKey: `${tbl.id}__subtotal__r${r.rowNumber}`,
            sheetName: sheet.name,
            rowNumber: r.rowNumber,
            tableId: tbl.id,
            reason: 'Monthly subtotal row excluded — M12 computes totals automatically.',
            rawSummary: r.sectionLabel ? `${r.sectionLabel} Subtotal` : `Subtotal (Row ${r.rowNumber})`,
            amount: subAmt,
          });
          continue;
        }

        const rawTitle = titleColHdr ? getCellText(getLogicalCell(cmap, titleColHdr)) : '';
        const firstText = rawTitle || getCellText(r.cells[0]);

        // 1. Check row-level summary / total labels
        const hasTotalLabel = isSummaryTotalRowLabel(firstText) || isSummaryTotalRowLabel(rawTitle);
        const amountCell = amountColHdr ? getLogicalCell(cmap, amountColHdr) : undefined;
        const incCell = incomeColHdr ? getLogicalCell(cmap, incomeColHdr) : undefined;
        const expCell = expenseColHdr ? getLogicalCell(cmap, expenseColHdr) : undefined;
        const hasAggFormula =
          isAggregateFormula(amountCell?.f) || isAggregateFormula(incCell?.f) || isAggregateFormula(expCell?.f);

        if (hasTotalLabel || hasAggFormula) {
          const sumAmt =
            (amountCell ? getCellAmount(amountCell) : null) ??
            (incCell ? getCellAmount(incCell) : null) ??
            (expCell ? getCellAmount(expCell) : null);
          excludedSummaryRows.push({
            rowKey: `${tbl.id}__r${r.rowNumber}`,
            sheetName: sheet.name,
            rowNumber: r.rowNumber,
            tableId: tbl.id,
            reason: hasAggFormula
              ? `Formula total row excluded (${amountCell?.f || incCell?.f || expCell?.f}).`
              : `Summary total row ("${firstText}") excluded.`,
            rawSummary: firstText || `Row ${r.rowNumber}`,
            amount: sumAmt,
          });
          continue;
        }

        const rawDateCell = dateColHdr ? getLogicalCell(cmap, dateColHdr) : undefined;
        const rawAmt = amountColHdr ? getCellAmount(amountCell) : null;
        const rawIncAmt = incomeColHdr ? getCellAmount(incCell) : null;
        const rawExpAmt = expenseColHdr ? getCellAmount(expCell) : null;

        if (!rawTitle && rawAmt === null && rawIncAmt === null && rawExpAmt === null && !rawDateCell) {
          continue;
        }

        let rowType: 'income' | 'expense' = tblTypeMode === 'mixed' ? defaultType : tblTypeMode;
        let finalAmount: number | null = rawAmt;
        let rawAmountText = amountCell ? getCellText(amountCell) : '';

        if (incomeColHdr && expenseColHdr) {
          if (rawIncAmt !== null && rawIncAmt > 0 && (rawExpAmt === null || rawExpAmt === 0)) {
            rowType = 'income';
            finalAmount = rawIncAmt;
            rawAmountText = getCellText(incCell);
          } else if (rawExpAmt !== null && rawExpAmt > 0 && (rawIncAmt === null || rawIncAmt === 0)) {
            rowType = 'expense';
            finalAmount = rawExpAmt;
            rawAmountText = getCellText(expCell);
          } else if (rawIncAmt !== null && rawExpAmt !== null && rawIncAmt > 0 && rawExpAmt > 0) {
            finalAmount = rawAmt;
          }
        } else if (incomeColHdr && !amountColHdr) {
          rowType = 'income';
          finalAmount = rawIncAmt;
          rawAmountText = getCellText(incCell);
        } else if (expenseColHdr && !amountColHdr) {
          rowType = 'expense';
          finalAmount = rawExpAmt;
          rawAmountText = getCellText(expCell);
        }

        if (typeColHdr && tblTypeMode === 'mixed') {
          const tVal = getCellText(getLogicalCell(cmap, typeColHdr)).toLowerCase();
          if (tVal.includes('inc') || tVal === 'cr' || tVal === 'credit') rowType = 'income';
          else if (tVal.includes('exp') || tVal === 'dr' || tVal === 'debit') rowType = 'expense';
        }

        // Negative amount in single-column signed ledger for mixed tables
        if (finalAmount !== null && finalAmount < 0 && tblTypeMode === 'mixed') {
          rowType = 'expense';
          finalAmount = Math.abs(finalAmount);
        }

        // Parse date: use exact date when present; when missing inside an identifiable month/year section,
        // default to the 1st day of that month and clearly mark it inferred & editable.
        let isoDate: string | null = null;
        let isSuggestedDate = false;
        let suggestedDateReason: string | undefined;
        const rawDateText = rawDateCell ? getCellText(rawDateCell).trim() : '';
        const isBlankDatePlaceholder = !rawDateText || /^[-–—]+$|^n\/?a$/i.test(rawDateText);
        const parsedDate = isBlankDatePlaceholder
          ? { confidence: 'none' as const, raw: '', isoDate: null, isAmbiguous: false }
          : getCellDate(rawDateCell);

        if (parsedDate.confidence === 'exact' && parsedDate.isoDate) {
          isoDate = parsedDate.isoDate;
          if (parsedDate.isAmbiguous) {
            suggestedDateReason = `Interpreted "${parsedDate.raw}" as DD/MM/YYYY (${isoDate}). Please verify.`;
          }
        } else if (parsedDate.confidence === 'month_only' && parsedDate.month && (parsedDate.year || r.yearHint || effectiveYear)) {
          const y = parsedDate.year || r.yearHint || effectiveYear!;
          const d = parsedDate.day || 1;
          isoDate = formatYmd(y, parsedDate.month, d);
          isSuggestedDate = true;
          suggestedDateReason = parsedDate.day
            ? `Year ${y} inferred from worksheet/section context for "${parsedDate.raw}".`
            : `No exact day for "${parsedDate.raw}"; defaulted to 1st of ${MONTH_NAMES_FULL[parsedDate.month - 1]} ${y} (${isoDate}). Please confirm or edit exact transaction date.`;
        } else if (isBlankDatePlaceholder && r.monthHint && (r.yearHint || effectiveYear)) {
          const y = r.yearHint || effectiveYear!;
          isoDate = formatYmd(y, r.monthHint, 1);
          isSuggestedDate = true;
          suggestedDateReason = `No date in row; defaulted to 1st of ${MONTH_NAMES_FULL[r.monthHint - 1]} ${y} (${isoDate}). Please confirm or edit exact transaction date.`;
        }

        // Parse status
        const rawStatus = statusColHdr ? getCellText(getLogicalCell(cmap, statusColHdr)) : '';
        const statusClass = classifyPaymentStatus(rawStatus);

        // Parse category
        const rawCat = catColHdr ? getCellText(getLogicalCell(cmap, catColHdr)) : '';
        if (rawCat) detectedCatSet.add(rawCat);
        const catRes = resolveCategoryForRow({
          rawCategory: rawCat || undefined,
          defaultCategory:
            defaultCategory && defaultCategory.toLowerCase() !== 'uncategorized'
              ? defaultCategory
              : rowType === 'income' &&
                /\b(project|freelance|client|web|website|logo|design|branding|motion)\b/i.test(
                  `${tbl.title} ${rawTitle}`
                )
              ? 'Freelance income'
              : defaultCategory,
          categoryMappings,
          type: rowType,
          userCategories,
        });

        // Parse payment method
        const rawMethod = methodColHdr ? getCellText(getLogicalCell(cmap, methodColHdr)) : '';
        const rowPaymentMethod = resolvePaymentMethod(rawMethod, fallbackMethod);
        const rowPaymentChannel: PaymentChannel =
          rowPaymentMethod === PaymentMethod.CASH || rowPaymentMethod === PaymentMethod.OTHER
            ? PaymentChannel.OFFLINE
            : fallbackChannel;

        const merchant = merchantColHdr ? getCellText(getLogicalCell(cmap, merchantColHdr)) : undefined;
        const notes = notesColHdr ? getCellText(getLogicalCell(cmap, notesColHdr)) : undefined;

        const cleanTitle = rawTitle || (merchant ? `${rowType === 'income' ? 'Income' : 'Expense'} — ${merchant}` : '');

        // Validation
        const isPendingIncome = rowType === 'income' && statusClass === 'pending';
        const validationErrors: string[] = [];
        if (!cleanTitle) validationErrors.push('Description / Title is missing');
        if (!isoDate) validationErrors.push(suggestedDateReason || 'Transaction date is missing or invalid');
        if (finalAmount === null || finalAmount <= 0) {
          validationErrors.push(
            isPendingIncome && !rawAmountText
              ? 'Pending income — amount not entered yet (not counted as received income)'
              : rawAmountText
              ? `Invalid amount "${rawAmountText}" (must be > 0)`
              : 'Amount is missing'
          );
        }
        if (!catRes.valid) validationErrors.push(catRes.warning || 'Invalid category');
        if (
          !defaultPastTransaction &&
          [PaymentMethod.UPI, PaymentMethod.DEBIT_CARD, PaymentMethod.NET_BANKING, PaymentMethod.BANK_TRANSFER].includes(rowPaymentMethod) &&
          !defaultAccountId
        ) {
          validationErrors.push('Select a bank account for normal bank-funded transaction');
        }
        if (!defaultPastTransaction && rowPaymentMethod === PaymentMethod.CREDIT_CARD && !defaultCreditCardId) {
          validationErrors.push('Select a credit card for normal credit card transaction');
        }

        const isInvalid = validationErrors.length > 0;
        const validationStatus = isPendingIncome ? 'pending' : isInvalid ? 'invalid' : 'valid';

        rows.push({
          rowKey: `${tbl.id}__r${r.rowNumber}`,
          sheetName: sheet.name,
          rowNumber: r.rowNumber,
          tableId: tbl.id,
          tableTitle: tbl.title,
          type: rowType,
          date: isoDate,
          rawDate: rawDateCell ? getCellText(rawDateCell) : undefined,
          isSuggestedDate,
          suggestedDateReason,
          title: cleanTitle.slice(0, 200),
          amount: finalAmount !== null && finalAmount > 0 ? Math.round(finalAmount * 100) / 100 : null,
          rawAmount: rawAmountText || undefined,
          category: catRes.category,
          categoryId: catRes.categoryId,
          rawCategory: rawCat || undefined,
          categoryValid: catRes.valid,
          paymentStatusRaw: rawStatus || undefined,
          paymentStatusClass: statusClass,
          paymentMethod: rowPaymentMethod,
          paymentChannel: rowPaymentChannel,
          accountId: rowPaymentMethod === PaymentMethod.CREDIT_CARD ? undefined : defaultAccountId || undefined,
          creditCardId: rowPaymentMethod === PaymentMethod.CREDIT_CARD ? defaultCreditCardId || undefined : undefined,
          merchantOrRecipient: merchant || undefined,
          notes: notes || undefined,
          isPastTransaction: defaultPastTransaction,
          selected: !isInvalid && !isPendingIncome,
          excludedByUser: false,
          duplicateStatus: 'new',
          duplicateOverride: 'none',
          duplicateMatch: null,
          validationStatus,
          validationErrors,
          fingerprint:
            isoDate && finalAmount !== null && finalAmount > 0 && cleanTitle
              ? computeTransactionFingerprint({ userId, type: rowType, date: isoDate, amount: finalAmount, title: cleanTitle })
              : '',
          isMonthlySalaryEntry: false,
        });
      }
    }
  }

  return {
    rows,
    excludedSummaryRows,
    detectedSpreadsheetCategories: Array.from(detectedCatSet).sort(),
    warnings,
  };
}

function colIsSalary(label: string): boolean {
  return /\b(salary|payroll|wage|wages|stipend)\b/i.test(label || '');
}

/**
 * Computes summary counts and totals for an analyze response (always excludes excluded/summary rows).
 */
export function buildImportAnalyzeSummary(
  totalSpreadsheetRows: number,
  rows: ImportCandidateRow[],
  excludedSummaryRows: ImportExcludedRow[]
): ImportAnalyzeResponse['summary'] {
  let newCount = 0;
  let possibleDuplicateCount = 0;
  let exactDuplicateCount = 0;
  let pendingCount = 0;
  let invalidCount = 0;
  let selectedCount = 0;
  let selectedPastCount = 0;
  let selectedNormalCount = 0;
  let totalSelectedCents = 0;

  for (const r of rows) {
    if (r.validationStatus === 'invalid') invalidCount++;
    else if (r.validationStatus === 'pending') pendingCount++;

    if (r.duplicateStatus === 'exact_duplicate') exactDuplicateCount++;
    else if (r.duplicateStatus === 'possible_duplicate') possibleDuplicateCount++;
    else if (r.validationStatus === 'valid') newCount++;

    if (r.selected && !r.excludedByUser && r.validationStatus === 'valid') {
      selectedCount++;
      if (r.isPastTransaction) selectedPastCount++;
      else selectedNormalCount++;
      totalSelectedCents += Math.round((r.amount || 0) * 100);
    }
  }

  const excludedSummaryCents = excludedSummaryRows.reduce(
    (sum, s) => sum + Math.round(Math.abs(s.amount || 0) * 100),
    0
  );

  return {
    totalSpreadsheetRows,
    individualTransactionsDetected: rows.length,
    summaryRowsExcluded: excludedSummaryRows.length,
    newCount,
    possibleDuplicateCount,
    exactDuplicateCount,
    pendingCount,
    invalidCount,
    selectedCount,
    selectedPastCount,
    selectedNormalCount,
    totalSelectedAmount: Math.round(totalSelectedCents) / 100,
    excludedSummaryTotal: Math.round(excludedSummaryCents) / 100,
  };
}

/**
 * Strips sensitive fields so stored rows are never leaked raw to client during parse step.
 */
export function sanitizeSheetsForParseResponse(sheets: IStoredParsedSheet[]) {
  return sheets.map((s) => ({
    name: s.name,
    rowCount: s.rowCount,
    colCount: s.colCount,
    detectedYear: s.detectedYear,
    isEmpty: s.isEmpty,
    tables: s.tables.map(({ rows: _rows, isHeaderlessContinuation: _hc, ...rest }) => rest),
  }));
}
