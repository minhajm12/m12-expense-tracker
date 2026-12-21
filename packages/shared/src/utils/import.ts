/**
 * Shared Spreadsheet Import Normalization, Validation & Date Parsing Utilities
 * Pure TypeScript (no Node or browser-only APIs).
 */

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_SHEETS = 20;
export const MAX_IMPORT_ROWS_PER_SHEET = 10000;
export const MAX_IMPORT_COLS_PER_SHEET = 100;
export const MAX_IMPORT_TRANSACTIONS_PER_BATCH = 2000;

export const ALLOWED_IMPORT_EXTENSIONS = ['.xlsx', '.xls', '.csv'] as const;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

export interface ParsedSpreadsheetDate {
  isoDate: string | null; // YYYY-MM-DD
  year?: number;
  month?: number; // 1..12
  day?: number; // 1..31
  isAmbiguous?: boolean;
  confidence: 'exact' | 'month_only' | 'invalid';
  raw?: string;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1990 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= maxDay;
}

function expandTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Converts an Excel serial date number (1900 date system, accounting for Lotus 1-2-3 leap-year bug)
 * to a calendar YYYY-MM-DD string with zero timezone drift.
 */
export function excelSerialToYmd(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 80000) return null;
  let days = Math.floor(serial);
  if (days === 60) return null; // Non-existent 1900-02-29
  if (days > 60) days -= 1;
  const epochMs = Date.UTC(1899, 11, 31) + days * 86400000;
  const d = new Date(epochMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  if (!isValidYmd(year, month, day)) return null;
  return formatYmd(year, month, day);
}

/**
 * Extracts a month (1-12) and optional year from a section header or cell text
 * such as "JANUARY", "Jan 2026", "FEBRUARY - 2025", "March'26", "2026 January".
 */
export function parseMonthHeading(text: string): { month: number; year?: number } | null {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/[–—_\-/,.'’()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned.length > 40) return null;

  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length === 0 || tokens.length > 4) return null;

  // Reject summary headings containing "total", "summary", "income", etc., unless strictly e.g. "january income"
  const rejectWords = new Set(['total', 'totals', 'grand', 'annual', 'yearly', 'average', 'sum', 'balance', 'overview']);
  if (tokens.some((t) => rejectWords.has(t))) return null;

  let month: number | undefined;
  let year: number | undefined;

  for (const tok of tokens) {
    if (MONTH_NAME_MAP[tok] !== undefined) {
      if (month !== undefined) return null; // Multiple month names -> not a single month heading
      month = MONTH_NAME_MAP[tok];
    } else if (/^(19|20)\d{2}$/.test(tok)) {
      year = parseInt(tok, 10);
    } else if (/^\d{2}$/.test(tok) && month !== undefined && year === undefined) {
      const yy = parseInt(tok, 10);
      if (yy >= 0 && yy <= 50) year = 2000 + yy;
    } else if (!['month', 'income', 'expense', 'expenses', 'sheet', 'report', 'entries', 'transactions'].includes(tok)) {
      return null;
    }
  }

  if (month === undefined) return null;
  return { month, year };
}

/**
 * Parses a spreadsheet cell value into a calendar YYYY-MM-DD date without timezone drift.
 * Never invents a date when one cannot be reliably determined.
 */
export function parseSpreadsheetDate(
  rawValue: unknown,
  displayText?: string,
  cellType?: string,
  numberFormat?: string
): ParsedSpreadsheetDate {
  const rawStr = displayText !== undefined ? String(displayText).trim() : rawValue !== undefined && rawValue !== null ? String(rawValue).trim() : '';

  if (rawValue === null || rawValue === undefined || rawStr === '') {
    return { isoDate: null, confidence: 'invalid', raw: rawStr };
  }

  // Excel Date instance (defensive)
  if (rawValue instanceof Date && !isNaN(rawValue.getTime())) {
    const y = rawValue.getUTCFullYear();
    const m = rawValue.getUTCMonth() + 1;
    const d = rawValue.getUTCDate();
    if (isValidYmd(y, m, d)) {
      return { isoDate: formatYmd(y, m, d), year: y, month: m, day: d, confidence: 'exact', raw: rawStr };
    }
  }

  // Excel numeric serial date
  if (
    typeof rawValue === 'number' &&
    Number.isFinite(rawValue) &&
    rawValue > 30000 &&
    rawValue < 75000 &&
    (cellType === 'n' || !cellType)
  ) {
    const hasDateFmt =
      !numberFormat ||
      (/[dmy]/i.test(numberFormat) && !/^[$₹€£¥#,0.%\s-]+$/.test(numberFormat));
    if (hasDateFmt || displayText === undefined || /[/-]|[a-zA-Z]{3}/.test(rawStr)) {
      const iso = excelSerialToYmd(rawValue);
      if (iso) {
        const [y, m, d] = iso.split('-').map(Number);
        return { isoDate: iso, year: y, month: m, day: d, confidence: 'exact', raw: rawStr };
      }
    }
  }

  const candidate = rawStr.replace(/(\d)(st|nd|rd|th)\b/gi, '$1').trim();

  // 1. YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (optional time part ignored for calendar day)
  const ymdMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(candidate);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10);
    const d = parseInt(ymdMatch[3], 10);
    if (isValidYmd(y, m, d)) {
      return { isoDate: formatYmd(y, m, d), year: y, month: m, day: d, confidence: 'exact', raw: rawStr };
    }
  }

  // 2. DD-MMM-YYYY / D MMM YYYY / DD-MMM-YY / D/MMM/YYYY
  const dMonYMatch = /^(\d{1,2})[\s\-/.,]+([A-Za-z]{3,9})[\s\-/.,]+(\d{2,4})$/.exec(candidate);
  if (dMonYMatch) {
    const d = parseInt(dMonYMatch[1], 10);
    const mon = MONTH_NAME_MAP[dMonYMatch[2].toLowerCase()];
    const rawY = parseInt(dMonYMatch[3], 10);
    const y = dMonYMatch[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;
    if (mon && isValidYmd(y, mon, d)) {
      return { isoDate: formatYmd(y, mon, d), year: y, month: mon, day: d, confidence: 'exact', raw: rawStr };
    }
  }

  // 3. MMM DD, YYYY / MMMM D YYYY
  const monDYMatch = /^([A-Za-z]{3,9})[\s\-/.,]+(\d{1,2})[\s\-/.,]+(\d{2,4})$/.exec(candidate);
  if (monDYMatch) {
    const mon = MONTH_NAME_MAP[monDYMatch[1].toLowerCase()];
    const d = parseInt(monDYMatch[2], 10);
    const rawY = parseInt(monDYMatch[3], 10);
    const y = monDYMatch[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;
    if (mon && isValidYmd(y, mon, d)) {
      return { isoDate: formatYmd(y, mon, d), year: y, month: mon, day: d, confidence: 'exact', raw: rawStr };
    }
  }

  // 4. DD-MM-YYYY / DD/MM/YYYY / DD.MM.YYYY / DD-MM-YY (defaults to DD/MM for INR/India locale)
  const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(candidate);
  if (dmyMatch) {
    const first = parseInt(dmyMatch[1], 10);
    const second = parseInt(dmyMatch[2], 10);
    const rawY = parseInt(dmyMatch[3], 10);
    const y = dmyMatch[3].length === 2 ? expandTwoDigitYear(rawY) : rawY;

    if (first > 12 && second >= 1 && second <= 12) {
      if (isValidYmd(y, second, first)) {
        return { isoDate: formatYmd(y, second, first), year: y, month: second, day: first, confidence: 'exact', raw: rawStr };
      }
    } else if (second > 12 && first >= 1 && first <= 12) {
      // Unambiguously MM/DD/YYYY
      if (isValidYmd(y, first, second)) {
        return { isoDate: formatYmd(y, first, second), year: y, month: first, day: second, confidence: 'exact', raw: rawStr };
      }
    } else if (isValidYmd(y, second, first)) {
      // Both <= 12: interpret as DD/MM/YYYY (Asia/Kolkata convention), flag slight ambiguity if slash formatted
      return {
        isoDate: formatYmd(y, second, first),
        year: y,
        month: second,
        day: first,
        isAmbiguous: first !== second,
        confidence: 'exact',
        raw: rawStr,
      };
    }
  }

  // 5. D-MMM or D MMM (day and month without year — do NOT invent year!)
  const dMonOnly = /^(\d{1,2})[\s\-/.,]+([A-Za-z]{3,9})$/.exec(candidate);
  if (dMonOnly) {
    const d = parseInt(dMonOnly[1], 10);
    const mon = MONTH_NAME_MAP[dMonOnly[2].toLowerCase()];
    if (mon && d >= 1 && d <= 31) {
      return { isoDate: null, month: mon, day: d, confidence: 'month_only', raw: rawStr };
    }
  }

  // 6. Month name + Year (no day — e.g. "January 2026" or "Jan-26")
  const monthHeading = parseMonthHeading(candidate);
  if (monthHeading) {
    return {
      isoDate: null,
      year: monthHeading.year,
      month: monthHeading.month,
      confidence: 'month_only',
      raw: rawStr,
    };
  }

  return { isoDate: null, confidence: 'invalid', raw: rawStr };
}

/**
 * Parses currency strings like "₹18,000", "Rs. 4,500.50", "1,00,000", "(500)", "CR 1000", "18000/-".
 * Returns null if the value is not a valid positive/negative numeric amount.
 */
export function parseSpreadsheetAmount(rawValue: unknown, displayText?: string): number | null {
  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) return null;
    return Math.round(rawValue * 100) / 100;
  }

  const text = (displayText ?? (rawValue !== null && rawValue !== undefined ? String(rawValue) : '')).trim();
  if (!text) return null;

  // Reject formula strings that leaked as text without cached values
  if (text.startsWith('=')) return null;

  // Reject obvious date strings like "12-Jan-2026" or "2026-01-12"
  if (/^\d{1,4}[-/][A-Za-z0-9]{1,3}[-/]\d{2,4}$/.test(text)) return null;

  let negative = false;
  let cleaned = text;

  // Accounting negative format: (1,200.00)
  if (/^\(.*\)$/.test(cleaned)) {
    negative = true;
    cleaned = cleaned.slice(1, -1);
  }

  // Remove currency prefixes/symbols, trailing "/-", DR/CR indicators, spaces, commas
  cleaned = cleaned
    .replace(/^(rs\.?|inr|usd|eur|gbp|aed|sgd)\s*/gi, '')
    .replace(/[₹$€£¥,\s]/g, '')
    .replace(/\/-$/g, '')
    .replace(/^(dr|cr)\.?/gi, '')
    .replace(/(dr|cr)\.?$/gi, '');

  if (/^-/.test(cleaned)) {
    negative = true;
    cleaned = cleaned.slice(1);
  } else if (/^\+/.test(cleaned)) {
    cleaned = cleaned.slice(1);
  }

  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;

  const num = parseFloat(cleaned);
  if (!Number.isFinite(num)) return null;
  const signed = negative ? -num : num;
  return Math.round(signed * 100) / 100;
}

/**
 * Normalizes a description for duplicate matching (preserves meaning, strips punctuation/spacing/case).
 */
export function normalizeImportDescription(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compact alphanumeric key for matching e.g. "Health Pro Website" with "HealthPro Website".
 */
export function compactImportKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Classifies payment status strings from spreadsheets.
 */
export function classifyPaymentStatus(rawStatus: string | undefined | null): 'received' | 'pending' | 'unknown' {
  if (!rawStatus) return 'unknown';
  const s = String(rawStatus).trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!s) return 'unknown';

  const pendingPatterns = [
    'pending', 'unpaid', 'awaiting', 'not received', 'not paid', 'due',
    'overdue', 'in progress', 'expected', 'draft', 'on hold', 'hold',
    'partial', 'partially paid', 'unsettled', 'to receive', 'yet to',
    'cancelled', 'canceled', 'failed', 'bounced', 'rejected',
  ];
  if (pendingPatterns.some((p) => s === p || s.includes(p))) {
    return 'pending';
  }

  const receivedPatterns = [
    'received', 'paid', 'completed', 'complete', 'settled', 'credited',
    'cleared', 'done', 'success', 'successful', 'confirmed', 'yes', 'ok',
    'transferred', 'deposited', 'received full', 'full paid',
  ];
  if (receivedPatterns.some((p) => s === p || s.includes(p))) {
    return 'received';
  }

  return 'unknown';
}

/**
 * Neutralizes potentially dangerous spreadsheet formula strings before display or storage.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/\u0000/g, '').trim();
  // Strip leading spreadsheet control prefixes only if it looks like an actual formula expression
  if (/^=[A-Za-z_]+\(/.test(str)) {
    return '';
  }
  if (str.length > 500) {
    str = str.slice(0, 500);
  }
  return str;
}
