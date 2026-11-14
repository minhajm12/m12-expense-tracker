# M12 Expense Tracker — Module-by-Module Feature Specification

## 1. Dashboard Module

### Overview
The Dashboard (`/`) serves as the executive financial control center, rendering high-level KPIs, multi-month trends, liquid assets, revolving liabilities, and daily task previews.

### Data Points & KPIs Displayed
1. **Personal Available Balance**: Real-time spendable liquidity across all personal accounts and physical cash (excluding funds held on behalf of chit fund members).
2. **Total Liquid Bank Balance**: Sum of all active bank account balances.
3. **Personal Cash In Hand**: Actual physical cash held for personal expenditures.
4. **Monthly Income**: Net income received within the selected calendar month.
5. **Monthly Expenses**: Net expenses incurred within the selected calendar month (gross expenses minus linked refunds).
6. **Total Outstanding Credit Card Debt**: Cumulative unpaid balance across all credit cards.
7. **Total Outstanding Borrowing Debt**: Cumulative liability owed to external lenders.
8. **Six-Month Cash Flow Trend**: Dual-axis bar and line visualization comparing monthly income vs. net expenses.
9. **Recent Activity Stream**: The 10 most recent transactions with status indicators, categories, and account tags.
10. **To-Do Summary Widget**: Counter showing pending tasks due today or overdue.

### Critical Calculations
$$\text{Available Balance} = \sum \text{Bank Balances} + \text{Personal Cash In Hand} - \text{Chit Funds Held in Bank}$$
$$\text{Net Monthly Expense} = \sum \text{Expenses} - \sum \text{Linked Refunds}$$

---

## 2. Bank Accounts Module

### Overview
Located at `/accounts`, this module tracks multiple checking, savings, and salary bank accounts, as well as peer-to-peer transfers.

### Core Capabilities
- **Account Management**: Create, edit, and delete bank accounts with name, account number (masked to last 4 digits), IFSC, bank code, and opening balance.
- **Account-to-Account Transfers**: Atomic balance transfers between two bank accounts with an optional transfer fee. Creates paired debit and credit transaction records.
- **Designated Chit Fund Bank Account**: A user can mark one bank account as the official repository for chit fund member collections. Collections deposited into this account increase the raw bank balance but are tagged as held funds, keeping personal net worth accurate.
- **Opening Balance Integrity**: Modifying an account's opening balance triggers an automatic balance recalculation:
  $$\text{Current Balance} = \text{Opening Balance} + \sum \text{Inflows} - \sum \text{Outflows}$$

---

## 3. Cash in Hand Module

### Overview
Tracks physical fiat currency held by the user, providing complete separation between cash and bank balances.

### Functional Rules
- **Triple-Categorized Cash**:
  - `personalCash`: Physical cash available for personal spending.
  - `chitCash`: Cash collected from chit fund members awaiting deposit or payout.
  - `totalCash`: The mathematical sum of `personalCash + chitCash`.
- **Manual Balance Adjustment**: If physical cash does not match ledger cash, the user can execute an adjustment. The system records an adjustment delta transaction without distorting historical income or expense categories.
- **Payment Method Integration**: Any transaction, repayment, or collection executed with `paymentMethod: 'cash'` directly increments or decrements physical cash.

---

## 4. Transactions Module

### Overview
The core unified double-entry ledger located at `/transactions`. Displays all monetary flows with comprehensive filtering, sorting, pagination, and search.

### Supported Transaction Types
1. `income`: Salary, dividends, interest, gifts, side business.
2. `expense`: Merchant purchases, utilities, food, fuel, bills.
3. `transfer`: Moving money between bank accounts or between bank and cash.
4. `debt_repayment`: Credit card bill payments and loan repayments.
5. `refund`: Customer refunds linked to prior expenses or unlinked credits.

### Transaction Attributes
- Amount (positive decimal, converted to integer cents internally).
- Date (defaults to current date, stored as UTC midday).
- Type (`income`, `expense`, `transfer`, etc.).
- Category & Subcategory references.
- Bank Account ID (optional, if payment method is bank/UPI).
- Credit Card ID (optional, if payment method is credit card).
- Payment Method (`cash`, `upi`, `net_banking`, `debit_card`, `credit_card`).
- Description & Notes.
- Linked Refund Metadata (`isRefund`, `originalExpenseId`, `refundedAmount`).

---

## 5. Income & Expenses Modules

### Income (`/income`)
- Dedicated view of all positive cash inflows.
- Visual breakdown of income streams (e.g., Salary vs Freelancing).
- Refund exclusions: True expense refunds are never counted as income.

### Expenses (`/expenses`)
- Dedicated view of all personal spending.
- **Net Expense Computation**: When an expense transaction has linked refunds attached to it, the expense view displays:
  $$\text{Net Expense} = \text{Original Amount} - \text{Total Linked Refunds}$$
- **Active Expense Categories Tracking**: Users can choose active core living expense categories (stored in `user.preferences.expenseCategories`).
- **Actual Expense Section & KPI**: Prominent card and summary section at the top of the Expenses page calculating total monthly spending across active categories.
- **Zero-Spend Visibility**: Active categories with ₹0 recorded spending in the selected month remain visible showing ₹0.00 (not hidden).
- **Authoritative Exclusions**: Credit card debt repayments, transfers, pass-through disbursements, and non-expense allocations are excluded.
- Category-level aggregations and monthly comparisons.

---

## 6. Category Wise Module

### Overview
Located at `/category-wise` and `/category-wise/[id]`, providing all-time, multi-year category analytics without artificial month-boundary clipping.

### Features
- **Dual Tab Architecture**: Separate Expense and Income views.
- **All-Time Aggregates**: Displays total transaction count and cumulative spent/earned amount for every active category.
- **Deep Drilldown (`/category-wise/[id]`)**:
  - Lists every individual transaction recorded under the category since account inception.
  - Displays average transaction size, highest spend, and recent frequency.
  - Visual indicators for transactions with linked refunds.

---

## 7. Credit Cards Module

### Overview
Located at `/credit-cards` and `/credit-cards/[id]`, offering comprehensive credit card lifecycle tracking.

### Core Features & Business Logic
1. **Card Configuration**:
   - Card Name, Issuer, Credit Limit, Masked Last 4 Digits.
   - **Statement Closing Day**: Day of the month when billing cycle closes (1 to 31).
   - **Automated Due Date**: Always calculated as exactly **15 calendar days** after statement closing date:
     $$\text{DueDate} = \text{ClosingDate} + 15\text{ days}$$
   - **Opening Outstanding & Date**: Custom opening balance with user-specified outstanding date (preventing false overdue warnings).
2. **Cycle Separation**:
   - **Ongoing Cycle Spend**: Transactions dated between previous statement closing day and next statement closing day.
   - **Previous Cycle Outstanding**: Closed statement balance remaining unpaid.
3. **Repayment System**:
   - Source bank account balance deduction.
   - Reduction of card outstanding liability.
   - **Reward Point Redemption**: User can check "Redeem Points" and specify cash equivalent credit (e.g., ₹500 bank payment + ₹100 points credit = ₹600 liability reduction).
4. **Statement Snapshots**: Idempotently generates frozen statement records upon cycle close.
5. **Card Deletion**: Complete deletion capability from the card details page with confirmation dialog.

---

## 8. EMI Management Module

### Overview
Located at `/emi` and `/emi/[id]`, managing fixed-term amortized loans (e.g., Vehicle loans, Home loans, Consumer appliances).

### Core Features & Business Logic
1. **Loan Setup**:
   - Loan Title, Total Loan Amount, Monthly Installment Amount, Total Tenor (Months).
   - Start Date, Due Day of the Month, Deduction Bank Account.
2. **Historical Pre-Tracked Installments**:
   - When creating an EMI with prior payments (e.g., month 5 of 24), the system records historical installment occurrences without double-deducting past bank balances.
   - Automatically backfills historical expense transactions for historical reporting accuracy.
3. **Automated Deletion Cascade Cleanup**:
   - When an active EMI is deleted, all historical transactions and scheduled occurrences generated and owned by that EMI are cleanly purged from the ledger.
   - Completed EMIs preserve historical transactions upon deletion to maintain closed accounting integrity.

---

## 9. Chit Fund Module

### Overview
Located at `/chit-fund`, governing communal savings and credit associations (chits).

### Core Features & Business Logic
1. **Fund Configuration**:
   - Total Chit Value, Monthly Subscription Amount, Total Duration (Months), Commission %.
   - **Designated Chit Bank**: Selected bank account holding pooled member collections.
2. **Member Roster & Lots**:
   - Members can hold single or multiple lots (shares).
   - Unique phone number, name, and join date.
3. **Monthly Collection Engine**:
   - Tracks each member's monthly contribution status (Paid / Pending).
   - Supports Cash and UPI payments.
   - Cash collections increase `chitCash`; UPI collections increase the designated bank account balance while tagging funds as held for the chit.
4. **Visual Lot Selection / Wheel Spinner**:
   - Interactive HTML5 canvas wheel spinner for selecting monthly prize winners.
   - Excludes previous winners from current cycle draws.
   - Allows trial spins and official winner confirmation.
5. **Prize Payouts**:
   - Calculates prize pool: $\text{Prize Amount} = \text{Total Chit Value} - \text{Organizer Commission} - \text{Dividend}$.
   - Records payout settlement to the winner via bank transfer or cash.

---

## 10. Lending & Borrowing Module

### Overview
Located at `/lending-borrowing`, tracking personal loans given to or received from individuals.

### Core Features
- **Dual Flow**:
  - `lending`: Money given to others (Asset / Receivable).
  - `borrowing`: Money taken from others (Liability / Payable).
- **Person Profiles**: Aggregates total lent, total borrowed, and net outstanding per person.
- **Partial Repayments**: Supports incremental repayments over time with date, payment method, and notes.
- **Ledger Impact**:
  - Lending money debits personal bank/cash.
  - Borrowing money credits personal bank/cash.
  - Repaying borrowed money debits bank/cash; receiving lent money credits bank/cash.

---

## 11. Pass-Through Money Module

### Overview
Located at `/pass-through`, managing intermediary funds (money received on behalf of someone else to be transferred to a third party).

### Core Accounting Rule
**Absolute P&L Neutrality**: Pass-through receipts and transfers alter cash/bank balances in real-time but are **100% excluded from personal Income, Expense, and Net Worth reports**.

---

## 11A. Investments Module

### Overview
Located at `/investments` and `/investments/[id]`, managing long-term asset commitments, external chits, fixed deposits, and recurring capital pools.

### Core Features
1. **Investment Portfolio Cockpit**: Displays active assets, completed investments, total contributed capital, and payout returns.
2. **Unified Total Contributed Formula**:
   $$\text{Total Contributed} = \text{totalHistoricalContributed} + \text{totalActualContributed}$$
   - Sums all historical pre-tracked installments and all recorded in-app paid contributions (`status: 'paid'`).
   - Ensures identical values across the main listing cards, summary metrics, and detail amortization schedules.
3. **Commitment Progress Tracking**:
   - `remainingContributionCommitment`: Calculates total remaining scheduled due installments until term completion.
   - Progress bar visually indicates percentage of target capital fulfilled.
4. **Payout & Settlement Handling**:
   - Supports payout recording when an investment or external chit matures or is won.
   - Accurately tracks net cash flow (`payoutAmount - totalInvested`).

---

## 12. Standalone Grocery List Module

### Overview
Located at `/grocery-list` (replaces general to-do / habit tracking). Dedicated shopping list for groceries with immediate database persistence.

### Core Features
1. **Dedicated Shopping List**: Focused solely on items to purchase. No priorities, recurrence, or due dates.
2. **Item Attributes**:
   - `name`: Required item name (e.g. Milk, Eggs, Bread, Rice).
   - `quantity`: Optional quantity or packaging unit (e.g. 2 Litres, 1 dozen, 5 kg).
3. **Purchased State & Strikethrough**:
   - Unchecked = Pending purchase.
   - Checked = Purchased (displays strikethrough with subtle muted card styling).
   - Checked items stay visible in the list until explicitly cleared.
4. **Immediate UI Synchronization**: Newly added or toggled items update instantly on the screen without manual refresh.
5. **Clear All Confirmation Dialog**:
   - `Clear All` button triggers a native confirmation dialog: *"Are you sure you want to clear all grocery items? This action cannot be undone."*
   - Safely deletes only the authenticated user's grocery items; financial records and other collections are completely unaffected.
6. **Backward-Compatible Navigation**:
   - Legacy routes (`/todo`, `/todo/[id]`, `/todo/my-day`, etc.) automatically redirect to `/grocery-list`.
   - Sidebar navigation renamed from `To-Do` to `Grocery List` with `ShoppingBasket` icon.

---

## 13. Application Settings & Governance

### Overview
Located at `/settings/application` and `/settings/reset-delete`.

### Features
1. **Module Toggles**: Dynamically enable or disable functional modules (`lendingBorrowing`, `emi`, `chitFund`, `investment`, `creditCards`, `budget`, `recurringTransactions`).
2. **Category Management**:
   - Add new custom income and expense categories.
   - Enable or disable existing categories.
   - Permanently delete custom categories with safe reassignment of orphaned transactions.
3. **Reset & Delete Engine**:
   - Reset Transactions only (leaves bank accounts and cards intact).
   - Reset Chit Fund / EMI / Lending data independently.
   - Complete Financial Wipe (clears all accounts, cards, and transactions).
   - Permanent Account Deletion with token revocation and user document removal.
