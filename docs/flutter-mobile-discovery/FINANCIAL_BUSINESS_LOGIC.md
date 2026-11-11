# M12 Expense Tracker — Financial Business Logic & Calculation Audit

## 1. Decimal-Safe Arithmetic Invariant (Paise Math)

To eradicate IEEE-754 floating-point inaccuracies (such as `0.1 + 0.2 = 0.30000000000000004`), all financial arithmetic is converted to integer cents (paise in INR) during processing:

*Source: `packages/shared/src/utils/financial.ts`*

```typescript
export const toCents = (amount: number): number => Math.round((Number(amount) || 0) * 100);
export const fromCents = (cents: number): number => Math.round(cents) / 100;
export const safeAdd = (a: number, b: number): number => fromCents(toCents(a) + toCents(b));
export const safeSubtract = (a: number, b: number): number => fromCents(toCents(a) - toCents(b));
export const safeMultiply = (a: number, multiplier: number): number => fromCents(Math.round(toCents(a) * multiplier));
```

---

## 2. Core Liquidity & Balance Formulas

### A. Personal Available Balance
The single most critical balance metric in the application. It represents actual personal spendable liquidity:

*Source: `apps/api/src/services/financial.ts` (`calculatePersonalCashInHand`, `calculateChitFundsHeldInBank`)*

$$\text{Personal Available Balance} = \sum_{i} \text{BankBalance}_i + \text{Personal Cash In Hand} - \text{Chit Funds Held in Bank}$$

Where:
- $\sum \text{BankBalance}_i$: Sum of all active bank account ledger balances.
- $\text{Personal Cash In Hand}$: Total physical fiat cash minus un-deposited cash collected from chit members.
- $\text{Chit Funds Held in Bank}$: Total UPI/bank chit collections deposited into the designated chit bank account that have not yet been distributed as payouts to cycle winners.

### B. Bank Account Current Balance Recalculation
*Source: `apps/api/src/services/financial.ts` (`recalculateAccountBalance`)*

$$\text{BankBalance} = \text{OpeningBalance} + \sum \text{Inflows} - \sum \text{Outflows}$$

Where Inflows include:
- `income` transactions credited to this bank account.
- `transfer` transactions where `toAccountId == thisAccount`.
- Borrowing receipts deposited into this account.
- Repayments received from borrowers into this account.
- Pass-through funds received into this account.
- Chit collections received via UPI into this account.

Where Outflows include:
- `expense` transactions debited from this bank account.
- `transfer` transactions where `fromAccountId == thisAccount` (including transfer fees).
- Credit card debt repayments paid from this bank account.
- EMI installment payments debited from this account.
- Lending disbursements issued from this account.
- Repayments paid to lenders from this account.
- Pass-through forwarded payments debited from this account.
- Chit prize payouts paid from this account.

---

## 3. Credit Card Cycle & Outstanding Logic

*Source: `apps/api/src/services/credit-card-cycle.ts`*

### A. Dynamic 15-Day Due Date Calculation
The user only configures the card's `statementClosingDay` (e.g., the 20th of the month). The payment due date is mathematically derived as exactly 15 calendar days later:

$$\text{DueDate} = \text{ClosingDate} + 15\text{ calendar days}$$

*Handling Calendar Edge Cases*:
- If statement closes on `Oct 20`, due date is `Nov 04` (or `Nov 05` accounting for 31-day October).
- If statement closes on `Jan 28`, due date is in February, handling leap years automatically via JavaScript `Date.UTC`.

### B. Outstanding Debt Segmentation
At any point in time, a credit card's debt is partitioned into two distinct categories:

$$\text{Total Outstanding Debt} = \text{Previous Cycle Outstanding} + \text{Ongoing Cycle Spend}$$

1. **Ongoing Cycle Spend**: Sum of all credit card expense transactions dated strictly after the last closed statement date up to the current moment.
2. **Previous Cycle Outstanding**: Unpaid balance from previously closed statements:
   $$\text{Previous Cycle Outstanding} = \text{Closed Statement Balance} - \text{Repayments Applied to Statement}$$

### C. Repayment with Reward Point Redemption
When a user executes a card repayment, they can combine cash/bank funds with credit card reward point redemptions:

$$\Delta \text{BankBalance} = -\text{PaidFromBank}$$
$$\Delta \text{CardOutstanding} = -(\text{PaidFromBank} + \text{RedeemedPointsValue})$$

*Crucial Accounting Rule*: A credit card repayment is a **debt settlement transfer**, NOT a new expense! It must never appear in monthly expense reports or category breakdowns because the individual purchases were already recorded as expenses at the moment of swipe.

---

## 4. Linked Refunds Accounting Rule

*Source: `apps/api/src/services/refund.ts`*

When a user receives a merchant refund (e.g. returning an item bought on Amazon):
- **Never count as Income**: Adding a refund to income would artificially inflate gross income metrics.
- **Net Expense Deduction**: The refund is attached to the original expense transaction:
  $$\text{Net Category Expense} = \sum \text{Gross Category Expenses} - \sum \text{Linked Refunds}$$
- **Refund Cap Guard**: The system strictly prevents over-refunding:
  $$\sum \text{Refunds Linked to Expense } X \le \text{Original Amount of } X$$

---

## 5. EMI Historical Installments & Cascade Cleanup

*Source: `apps/api/src/services/emi-schedule.ts`*

### A. Historical Pre-Tracked Installments
When a user sets up an EMI that began prior to using M12 (e.g. Month 6 of a 24-month loan):
1. The 5 prior occurrences are created with `isHistorical: true` and `status: 'paid'`.
2. **No Bank Deduction**: Because these installments were paid in past months outside M12, no debit is applied to the bank account's current balance.
3. **Historical Expense Synchronization**: Background worker generates historical ledger entries dated to past installment due dates so past monthly expense reports reflect real spending.

### B. EMI Deletion Lifecycle
When an active EMI is deleted:
- All generated historical transactions (`emiDetails.emiId == emi._id`) are automatically cleaned up from the ledger.
- Orphaned future scheduled occurrences are removed.
- If an EMI is in `completed` status, deletion preserves historical transactions to protect closed tax year records.

---

## 6. Chit Fund Payout & Balance Segregation

*Source: `apps/api/src/services/financial.ts`*

### A. Prize Pool Calculation
$$\text{Total Chit Value} = \text{Monthly Contribution} \times \text{Total Members}$$
$$\text{Foreman Commission} = \text{Total Chit Value} \times \left(\frac{\text{Commission Rate}}{100}\right)$$
$$\text{Prize Amount Distributed} = \text{Total Chit Value} - \text{Foreman Commission} - \text{Auction Dividend}$$

### B. Held Money Accounting Impact
- When member $M$ pays via UPI:
  $$\text{Designated Bank Balance} \uparrow \text{Contribution}$$
  $$\text{Chit Funds Held in Bank} \uparrow \text{Contribution}$$
  $$\text{Personal Available Balance} \to \text{Unchanged}$$
- When winner receives prize payout from the designated bank account:
  $$\text{Designated Bank Balance} \downarrow \text{Prize Amount}$$
  $$\text{Chit Funds Held in Bank} \downarrow \text{Prize Amount}$$
  $$\text{Personal Available Balance} \to \text{Unchanged}$$

This prevents the user from mistaking other members' pooled chit funds for their own spendable personal savings.
