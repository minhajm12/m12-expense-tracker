import mongoose from 'mongoose';
import {
  ImportCandidateRow,
  ImportDuplicateMatchInfo,
  ImportDuplicateStatus,
  compactImportKey,
  formatDateToInput,
  normalizeImportDescription,
  toCents,
} from '@finora/shared';
import { Transaction } from '../models/Transaction';
import { BankAccount } from '../models/BankAccount';
import { CreditCard } from '../models/CreditCard';
import { computeTransactionFingerprint } from './import-parser';

/**
 * Computes normalized similarity between 0 and 1 using compact equality, substring containment,
 * token Jaccard overlap, and bounded Levenshtein ratio.
 */
export function computeDescriptionSimilarity(a: string, b: string): number {
  const normA = normalizeImportDescription(a);
  const normB = normalizeImportDescription(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const compactA = compactImportKey(a);
  const compactB = compactImportKey(b);
  if (compactA && compactB && compactA === compactB) return 0.99;

  // Token Jaccard similarity
  const tokensA = new Set(normA.split(' ').filter((t) => t.length > 1));
  const tokensB = new Set(normB.split(' ').filter((t) => t.length > 1));
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;

  // Bounded Levenshtein similarity for short/medium strings (handles minor typos safely)
  let levRatio = 0;
  if (compactA.length <= 64 && compactB.length <= 64 && Math.max(compactA.length, compactB.length) > 0) {
    const dist = boundedLevenshtein(compactA, compactB, Math.ceil(Math.max(compactA.length, compactB.length) * 0.45));
    const maxLen = Math.max(compactA.length, compactB.length);
    levRatio = dist >= 0 ? 1 - dist / maxLen : 0;
  }

  // Substring bonus when one descriptive label clearly contains the other (length >= 6)
  let subBonus = 0;
  const shorter = compactA.length <= compactB.length ? compactA : compactB;
  const longer = compactA.length <= compactB.length ? compactB : compactA;
  if (shorter.length >= 6 && longer.includes(shorter)) {
    subBonus = Math.min(0.88, 0.65 + (shorter.length / longer.length) * 0.25);
  }

  return Math.max(jaccard, levRatio, subBonus);
}

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return -1;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return -1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] <= maxDist ? prev[n] : -1;
}

function daysBetweenYmd(a: string, b: string): number {
  const msA = new Date(`${a}T12:00:00Z`).getTime();
  const msB = new Date(`${b}T12:00:00Z`).getTime();
  return Math.round(Math.abs(msA - msB) / 86400000);
}

export interface DuplicateCheckInputRow {
  rowKey: string;
  type: 'income' | 'expense';
  date: string | null; // YYYY-MM-DD
  title: string;
  amount: number | null;
  category?: string;
  accountId?: string | null;
  isMonthlySalaryEntry?: boolean;
}

export interface DuplicateCheckResult {
  rowKey: string;
  duplicateStatus: ImportDuplicateStatus;
  duplicateMatch: ImportDuplicateMatchInfo | null;
  fingerprint: string;
}

interface ExistingTxLite {
  id: string;
  type: 'income' | 'expense';
  title: string;
  amount: number;
  amountCents: number;
  dateYmd: string;
  monthKey: string;
  category: string;
  paymentMethod?: string;
  accountId?: string;
  accountName?: string;
  creditCardId?: string;
  creditCardName?: string;
  isPastRecorded?: boolean;
  importBatchId?: string;
  importFingerprint?: string;
  compactTitle: string;
}

/**
 * Batch duplicate detector comparing candidate rows against existing user-owned M12 transactions
 * AND detecting intra-file duplicates. Uses ONE bounded MongoDB query (no N+1 per row).
 */
export async function detectDuplicatesForRows(
  userId: mongoose.Types.ObjectId,
  rows: DuplicateCheckInputRow[]
): Promise<Map<string, DuplicateCheckResult>> {
  const results = new Map<string, DuplicateCheckResult>();
  const userIdStr = userId.toString();

  // Only inspect valid candidate rows with date + amount + title
  const eligible = rows.filter(
    (r) =>
      r.date &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
      typeof r.amount === 'number' &&
      r.amount > 0 &&
      r.title &&
      r.title.trim().length > 0
  );

  if (eligible.length === 0) {
    return results;
  }

  // Compute date bounding window (+- 31 days to catch salary recorded on different day of same month!)
  let minYmd = eligible[0].date!;
  let maxYmd = eligible[0].date!;
  const typeSet = new Set<'income' | 'expense'>();
  for (const r of eligible) {
    if (r.date! < minYmd) minYmd = r.date!;
    if (r.date! > maxYmd) maxYmd = r.date!;
    typeSet.add(r.type);
  }

  const windowStart = new Date(`${minYmd}T00:00:00.000Z`);
  windowStart.setUTCDate(windowStart.getUTCDate() - 32);
  const windowEnd = new Date(`${maxYmd}T23:59:59.999Z`);
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 32);

  // Batch fetch existing user transactions + account/card names for display
  const [existingDocs, accounts, cards] = await Promise.all([
    Transaction.find({
      userId,
      type: { $in: Array.from(typeSet) },
      status: { $ne: 'cancelled' },
      date: { $gte: windowStart, $lte: windowEnd },
    })
      .select(
        '_id type title amount date category paymentMethod accountId creditCardId isPastRecorded importBatchId importFingerprint'
      )
      .lean(),
    BankAccount.find({ userId }).select('_id accountName').lean(),
    CreditCard.find({ userId }).select('_id cardNickname').lean(),
  ]);

  const accountNameMap = new Map(accounts.map((a) => [a._id.toString(), a.accountName]));
  const cardNameMap = new Map(cards.map((c) => [c._id.toString(), c.cardNickname]));

  const existingByFingerprint = new Map<string, ExistingTxLite[]>();
  const existingByTypeAmount = new Map<string, ExistingTxLite[]>();
  const existingByTypeDate = new Map<string, ExistingTxLite[]>();

  const existingLiteList: ExistingTxLite[] = existingDocs.map((doc: any) => {
    const dateYmd = formatDateToInput(doc.date, 'Asia/Kolkata');
    const amountCents = toCents(doc.amount);
    const lite: ExistingTxLite = {
      id: doc._id.toString(),
      type: doc.type,
      title: doc.title,
      amount: doc.amount,
      amountCents,
      dateYmd,
      monthKey: dateYmd.slice(0, 7),
      category: doc.category || 'Uncategorized',
      paymentMethod: doc.paymentMethod,
      accountId: doc.accountId ? doc.accountId.toString() : undefined,
      accountName: doc.accountId ? accountNameMap.get(doc.accountId.toString()) : undefined,
      creditCardId: doc.creditCardId ? doc.creditCardId.toString() : undefined,
      creditCardName: doc.creditCardId ? cardNameMap.get(doc.creditCardId.toString()) : undefined,
      isPastRecorded: Boolean(doc.isPastRecorded),
      importBatchId: doc.importBatchId ? doc.importBatchId.toString() : undefined,
      importFingerprint: doc.importFingerprint,
      compactTitle: compactImportKey(doc.title),
    };

    const fp =
      lite.importFingerprint ||
      computeTransactionFingerprint({
        userId: userIdStr,
        type: lite.type,
        date: lite.dateYmd,
        amount: lite.amount,
        title: lite.title,
      });

    if (!existingByFingerprint.has(fp)) existingByFingerprint.set(fp, []);
    existingByFingerprint.get(fp)!.push(lite);

    const taKey = `${lite.type}:${lite.amountCents}`;
    if (!existingByTypeAmount.has(taKey)) existingByTypeAmount.set(taKey, []);
    existingByTypeAmount.get(taKey)!.push(lite);

    const tdKey = `${lite.type}:${lite.dateYmd}`;
    if (!existingByTypeDate.has(tdKey)) existingByTypeDate.set(tdKey, []);
    existingByTypeDate.get(tdKey)!.push(lite);

    return lite;
  });

  // Track seen intra-file fingerprints to catch duplicate rows inside the same uploaded spreadsheet
  const seenInFile = new Map<string, DuplicateCheckInputRow>();

  for (const row of eligible) {
    const amountCents = toCents(row.amount!);
    const dateYmd = row.date!;
    const monthKey = dateYmd.slice(0, 7);
    const fp = computeTransactionFingerprint({
      userId: userIdStr,
      type: row.type,
      date: dateYmd,
      amount: row.amount!,
      title: row.title,
    });

    let bestStatus: ImportDuplicateStatus = 'new';
    let bestMatch: ImportDuplicateMatchInfo | null = null;
    let bestScore = 0;

    // 1. Fingerprint exact match (fastest path!)
    const fpMatches = existingByFingerprint.get(fp);
    if (fpMatches && fpMatches.length > 0) {
      const m = fpMatches[0];
      bestStatus = 'exact_duplicate';
      bestScore = 100;
      bestMatch = {
        existingId: m.id,
        source: 'database',
        title: m.title,
        amount: m.amount,
        date: m.dateYmd,
        type: m.type,
        category: m.category,
        paymentMethod: m.paymentMethod,
        accountId: m.accountId,
        accountName: m.accountName,
        creditCardId: m.creditCardId,
        creditCardName: m.creditCardName,
        isPastRecorded: m.isPastRecorded,
        importBatchId: m.importBatchId,
        matchReason: 'Exact match on date, amount, type, and description',
        similarityScore: 100,
      };
    }

    // 2. Check same type + same amount bucket
    if (bestStatus !== 'exact_duplicate') {
      const taCandidates = existingByTypeAmount.get(`${row.type}:${amountCents}`) || [];
      for (const m of taCandidates) {
        const dayDiff = daysBetweenYmd(dateYmd, m.dateYmd);
        const sim = computeDescriptionSimilarity(row.title, m.title);
        const simPct = Math.round(sim * 100);

        // Exact: same date + same amount + very similar description
        if (dayDiff === 0 && sim >= 0.88) {
          bestStatus = 'exact_duplicate';
          bestScore = Math.max(92, simPct);
          bestMatch = {
            existingId: m.id,
            source: 'database',
            title: m.title,
            amount: m.amount,
            date: m.dateYmd,
            type: m.type,
            category: m.category,
            paymentMethod: m.paymentMethod,
            accountId: m.accountId,
            accountName: m.accountName,
            creditCardId: m.creditCardId,
            creditCardName: m.creditCardName,
            isPastRecorded: m.isPastRecorded,
            importBatchId: m.importBatchId,
            matchReason:
              sim >= 0.98
                ? 'Exact match on date, amount, type, and normalized description'
                : `Same date and amount with ${simPct}% similar description`,
            similarityScore: bestScore,
          };
          break;
        }

        // Possible: same date + same amount (even different description formatting)
        if (dayDiff === 0) {
          const score = Math.max(72, simPct);
          if (score > bestScore) {
            bestStatus = 'possible_duplicate';
            bestScore = score;
            bestMatch = {
              existingId: m.id,
              source: 'database',
              title: m.title,
              amount: m.amount,
              date: m.dateYmd,
              type: m.type,
              category: m.category,
              paymentMethod: m.paymentMethod,
              accountId: m.accountId,
              accountName: m.accountName,
              creditCardId: m.creditCardId,
              creditCardName: m.creditCardName,
              isPastRecorded: m.isPastRecorded,
              importBatchId: m.importBatchId,
              matchReason: 'Same date and exact amount (description differs)',
              similarityScore: score,
            };
          }
          continue;
        }

        // Possible: same amount + within 7 days + similar description
        if (dayDiff <= 7 && sim >= 0.65) {
          const score = Math.min(88, Math.round(simPct * 0.9));
          if (score > bestScore) {
            bestStatus = 'possible_duplicate';
            bestScore = score;
            bestMatch = {
              existingId: m.id,
              source: 'database',
              title: m.title,
              amount: m.amount,
              date: m.dateYmd,
              type: m.type,
              category: m.category,
              paymentMethod: m.paymentMethod,
              accountId: m.accountId,
              accountName: m.accountName,
              creditCardId: m.creditCardId,
              creditCardName: m.creditCardName,
              isPastRecorded: m.isPastRecorded,
              importBatchId: m.importBatchId,
              matchReason: `Same amount within ${dayDiff} day(s) and similar description (${simPct}%)`,
              similarityScore: score,
            };
          }
          continue;
        }

        // Possible: Salary entry in the same month & year with exact same amount
        const rowIsSalary =
          row.isMonthlySalaryEntry ||
          (row.category || '').trim().toLowerCase() === 'salary' ||
          /\bsalary\b/i.test(row.title);
        const existingIsSalary =
          m.category.trim().toLowerCase() === 'salary' || /\bsalary\b/i.test(m.title);

        if (row.type === 'income' && rowIsSalary && existingIsSalary && monthKey === m.monthKey) {
          const score = 85;
          if (score > bestScore) {
            bestStatus = 'possible_duplicate';
            bestScore = score;
            bestMatch = {
              existingId: m.id,
              source: 'database',
              title: m.title,
              amount: m.amount,
              date: m.dateYmd,
              type: m.type,
              category: m.category,
              paymentMethod: m.paymentMethod,
              accountId: m.accountId,
              accountName: m.accountName,
              creditCardId: m.creditCardId,
              creditCardName: m.creditCardName,
              isPastRecorded: m.isPastRecorded,
              importBatchId: m.importBatchId,
              matchReason: `Salary income with the same amount already exists in ${monthKey}`,
              similarityScore: score,
            };
          }
        }
      }
    }

    // 3. Check same type + same date with very similar description & close amount (within 15%, e.g. TDS difference)
    if (bestStatus === 'new') {
      const tdCandidates = existingByTypeDate.get(`${row.type}:${dateYmd}`) || [];
      for (const m of tdCandidates) {
        const sim = computeDescriptionSimilarity(row.title, m.title);
        const amtDiffRatio = Math.abs(amountCents - m.amountCents) / Math.max(amountCents, m.amountCents, 1);
        if (sim >= 0.85 && amtDiffRatio <= 0.15 && amtDiffRatio > 0) {
          const score = 70;
          if (score > bestScore) {
            bestStatus = 'possible_duplicate';
            bestScore = score;
            bestMatch = {
              existingId: m.id,
              source: 'database',
              title: m.title,
              amount: m.amount,
              date: m.dateYmd,
              type: m.type,
              category: m.category,
              paymentMethod: m.paymentMethod,
              accountId: m.accountId,
              accountName: m.accountName,
              creditCardId: m.creditCardId,
              creditCardName: m.creditCardName,
              isPastRecorded: m.isPastRecorded,
              importBatchId: m.importBatchId,
              matchReason: `Same date and similar description with slightly different amount (₹${m.amount.toLocaleString('en-IN')})`,
              similarityScore: score,
            };
          }
        }
      }
    }

    // 4. Intra-file duplicate detection
    if (bestStatus === 'new' && seenInFile.has(fp)) {
      const dupRow = seenInFile.get(fp)!;
      bestStatus = 'possible_duplicate';
      bestScore = 95;
      bestMatch = {
        existingId: dupRow.rowKey,
        source: 'intra_file',
        title: dupRow.title,
        amount: dupRow.amount || 0,
        date: dupRow.date || dateYmd,
        type: dupRow.type,
        category: dupRow.category || 'Uncategorized',
        matchReason: 'Duplicate of another row inside this same uploaded file',
        similarityScore: 95,
      };
    }

    if (!seenInFile.has(fp)) {
      seenInFile.set(fp, row);
    }

    // Suppress unused variable warning for existingLiteList while keeping clean reference
    void existingLiteList;

    results.set(row.rowKey, {
      rowKey: row.rowKey,
      duplicateStatus: bestStatus,
      duplicateMatch: bestMatch,
      fingerprint: fp,
    });
  }

  return results;
}

/**
 * Applies duplicate detection results directly onto candidate rows,
 * automatically unselecting exact duplicates and flagging possible duplicates for manual review.
 */
export async function applyDuplicateDetection(
  userId: mongoose.Types.ObjectId,
  rows: ImportCandidateRow[]
): Promise<ImportCandidateRow[]> {
  const dupMap = await detectDuplicatesForRows(
    userId,
    rows.map((r) => ({
      rowKey: r.rowKey,
      type: r.type,
      date: r.date,
      title: r.title,
      amount: r.amount,
      category: r.category,
      accountId: r.accountId,
      isMonthlySalaryEntry: r.isMonthlySalaryEntry,
    }))
  );

  return rows.map((row) => {
    const dup = dupMap.get(row.rowKey);
    if (!dup) return row;

    const updated: ImportCandidateRow = {
      ...row,
      fingerprint: dup.fingerprint || row.fingerprint,
      duplicateStatus: dup.duplicateStatus,
      duplicateMatch: dup.duplicateMatch,
    };

    if (row.duplicateOverride !== 'import_anyway' && row.duplicateOverride !== 'not_duplicate') {
      if (dup.duplicateStatus === 'exact_duplicate' || dup.duplicateStatus === 'possible_duplicate') {
        updated.selected = false;
      }
    }

    return updated;
  });
}
