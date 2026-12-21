import mongoose from 'mongoose';
import {
  ChitMemberCyclePaymentStatus,
  ChitMemberReconciliationRow,
  ChitReconciliationCycleSummary,
  ChitReconciliationPaymentDetail,
  safeAdd,
  safeSubtract,
  toCents,
  fromCents,
} from '@finora/shared';
import { IChitFundMember } from '../models/ChitFundMember';
import { ChitFundCollection, IChitFundCollection } from '../models/ChitFundCollection';

export function normalizeCyclePeriod(period?: string | null): string {
  return typeof period === 'string' ? period.trim() : '';
}

/**
 * Extracts a normalized string ID whether the field is an ObjectId,
 * populated Mongoose document, plain JSON object, or raw string.
 */
export function extractRefId(ref: any): string | null {
  if (!ref) return null;
  if (typeof ref === 'string') return ref;
  if (ref instanceof mongoose.Types.ObjectId) return ref.toString();
  if (typeof ref === 'object') {
    if (ref._id) return ref._id.toString();
    if (ref.id) return ref.id.toString();
  }
  return typeof ref.toString === 'function' ? ref.toString() : null;
}

export function isChitCashPayment(c: { paymentMethod?: string; receivingBankAccountId?: any }): boolean {
  return (
    c.paymentMethod === 'cash_in_hand' ||
    (c.paymentMethod === 'cash' && !extractRefId(c.receivingBankAccountId))
  );
}

export interface ChitCycleReconciliationResult {
  period: string;
  memberReconciliation: ChitMemberReconciliationRow[];
  outstandingMemberDues: ChitMemberReconciliationRow[];
  summary: ChitReconciliationCycleSummary;
}

/**
 * Single authoritative backend calculation for Chit Fund member contribution reconciliation
 * scoped strictly to active members and valid payment records matching the target monthly cycle.
 */
export function computeChitCycleReconciliation(params: {
  members: IChitFundMember[];
  collections: IChitFundCollection[];
  cyclePeriod: string;
  defaultExpectedPerPeriod?: number;
}): ChitCycleReconciliationResult {
  const period = normalizeCyclePeriod(params.cyclePeriod);
  const fallbackExpected = params.defaultExpectedPerPeriod ?? 5000;

  // Match all collections belonging to the selected cycle with positive actual amount
  const periodCollections = params.collections.filter(
    (c) => normalizeCyclePeriod(c.collectionPeriod) === period && (c.actualAmountReceived || 0) > 0
  );

  // Group period collections by normalized memberId string for O(n) exact lookup
  const collectionsByMemberId = new Map<string, IChitFundCollection[]>();
  for (const col of periodCollections) {
    const memberIdStr = extractRefId(col.memberId);
    if (!memberIdStr) continue;
    const list = collectionsByMemberId.get(memberIdStr);
    if (list) {
      list.push(col);
    } else {
      collectionsByMemberId.set(memberIdStr, [col]);
    }
  }

  let totalExpectedCents = 0;
  let totalMemberCollectedCents = 0;
  let totalOutstandingCents = 0;
  let totalCashCents = 0;
  let totalUpiCents = 0;
  let fullyPaidCount = 0;
  let partialCount = 0;
  let pendingCount = 0;
  let overpaidCount = 0;

  const memberReconciliation: ChitMemberReconciliationRow[] = params.members.map((m) => {
    const memberId = m._id.toString();
    const memberCols = collectionsByMemberId.get(memberId) || [];

    const expected = m.totalExpectedPerPeriod > 0
      ? m.totalExpectedPerPeriod
      : m.contributionPerChit > 0
      ? m.contributionPerChit
      : fallbackExpected;

    let paidCents = 0;
    let cashCents = 0;
    let upiCents = 0;

    const payments: ChitReconciliationPaymentDetail[] = memberCols.map((c) => {
      const amt = c.actualAmountReceived || 0;
      const amtCents = toCents(amt);
      paidCents += amtCents;

      const isCash = isChitCashPayment(c);
      if (isCash) {
        cashCents += amtCents;
      } else {
        upiCents += amtCents;
      }

      const recvAccObj = c.receivingBankAccountId as any;
      const recvAccId = extractRefId(recvAccObj) || undefined;
      const recvAccName =
        recvAccObj && typeof recvAccObj === 'object' && recvAccObj.accountName
          ? recvAccObj.accountName
          : undefined;

      return {
        id: c._id.toString(),
        amount: amt,
        paymentMethod: c.paymentMethod || 'upi',
        collectionDate: c.collectionDate ? new Date(c.collectionDate).toISOString() : new Date().toISOString(),
        collectionPeriod: normalizeCyclePeriod(c.collectionPeriod),
        receivingBankAccountId: isCash ? undefined : recvAccId,
        receivingAccountName: isCash ? 'Cash in Hand' : recvAccName,
        isAlreadyPaid: Boolean(c.isAlreadyPaid),
        isSeparation: Boolean(c.isSeparation),
        reference: c.reference || undefined,
        notes: c.notes || undefined,
        status: c.status,
      };
    });

    const expectedCents = toCents(expected);
    const outstandingCents = Math.max(0, expectedCents - paidCents);
    const overpaidCents = Math.max(0, paidCents - expectedCents);

    let status: ChitMemberCyclePaymentStatus = 'pending';
    if (paidCents <= 0) {
      status = 'pending';
      pendingCount++;
    } else if (paidCents < expectedCents) {
      status = 'partial';
      partialCount++;
    } else if (paidCents > expectedCents) {
      status = 'overpaid';
      overpaidCount++;
      fullyPaidCount++;
    } else {
      status = 'completed';
      fullyPaidCount++;
    }

    totalExpectedCents += expectedCents;
    totalMemberCollectedCents += paidCents;
    totalOutstandingCents += outstandingCents;
    totalCashCents += cashCents;
    totalUpiCents += upiCents;

    return {
      memberId,
      memberName: m.name,
      phone: m.phone || undefined,
      numberOfChits: m.numberOfChits || 1,
      expected,
      received: fromCents(paidCents),
      outstanding: fromCents(outstandingCents),
      overpaidAmount: fromCents(overpaidCents),
      status,
      cashPaid: fromCents(cashCents),
      upiPaid: fromCents(upiCents),
      paymentsCount: payments.length,
      payments,
    };
  });

  // Also include any collections in this cycle whose member was archived/deactivated in totalCollected/cash/upi pool totals
  const activeMemberIdSet = new Set(params.members.map((m) => m._id.toString()));
  let extraCollectedCents = 0;
  let extraCashCents = 0;
  let extraUpiCents = 0;
  for (const col of periodCollections) {
    const mId = extractRefId(col.memberId);
    if (!mId || !activeMemberIdSet.has(mId)) {
      const amtCents = toCents(col.actualAmountReceived || 0);
      extraCollectedCents += amtCents;
      if (isChitCashPayment(col)) extraCashCents += amtCents;
      else extraUpiCents += amtCents;
    }
  }

  const outstandingMemberDues = memberReconciliation.filter((row) => row.outstanding > 0);

  return {
    period,
    memberReconciliation,
    outstandingMemberDues,
    summary: {
      period,
      totalMembers: params.members.length,
      totalExpected: fromCents(totalExpectedCents),
      totalCollected: fromCents(totalMemberCollectedCents + extraCollectedCents),
      totalOutstanding: fromCents(totalOutstandingCents),
      totalCash: fromCents(totalCashCents + extraCashCents),
      totalUpi: fromCents(totalUpiCents + extraUpiCents),
      fullyPaidCount,
      partialCount,
      pendingCount,
      overpaidCount,
    },
  };
}

/**
 * Re-synchronizes stored collection status ('completed' | 'partial' | 'pending')
 * across all entries for a given member and cycle period after edits or deletions.
 */
export async function syncMemberCycleCollectionStatuses(params: {
  userId: mongoose.Types.ObjectId;
  chitFundId: mongoose.Types.ObjectId;
  memberId: mongoose.Types.ObjectId;
  collectionPeriod: string;
  expectedAmount: number;
}): Promise<void> {
  const period = normalizeCyclePeriod(params.collectionPeriod);
  const cols = await ChitFundCollection.find({
    userId: params.userId,
    chitFundId: params.chitFundId,
    memberId: params.memberId,
    collectionPeriod: period,
  });

  if (cols.length === 0) return;

  const totalPaid = cols.reduce((sum, c) => safeAdd(sum, c.actualAmountReceived || 0), 0);
  const newStatus: 'completed' | 'partial' | 'pending' =
    totalPaid >= params.expectedAmount ? 'completed' : totalPaid > 0 ? 'partial' : 'pending';

  await ChitFundCollection.updateMany(
    { _id: { $in: cols.map((c) => c._id) } },
    { $set: { status: newStatus } }
  );
}
