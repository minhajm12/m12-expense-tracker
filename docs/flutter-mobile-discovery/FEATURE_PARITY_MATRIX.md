# M12 Expense Tracker — Web-to-Mobile Feature Parity Matrix

This document provides the definitive implementation status for every feature in M12 Expense Tracker, mapping web components to their exact backend APIs, database models, and future Flutter screens.

---

## Master Parity Checklist

| Module | Web Feature | Web Status | Existing API | Database Model | Target Flutter Screen | Flutter Work Required |
|---|---|---|---|---|---|---|
| **Auth** | User Registration | Fully Implemented | `POST /api/v1/auth/register` | `User` | `RegisterScreen` | Ready for direct integration |
| **Auth** | User Login | Fully Implemented | `POST /api/v1/auth/login` | `User` | `LoginScreen` | Ready for direct integration |
| **Auth** | Email OTP Verification | Fully Implemented | `POST /api/v1/auth/verify-otp` | `User` | `OtpVerificationScreen` | Ready for direct integration |
| **Auth** | Forgot Password OTP | Fully Implemented | `POST /api/v1/auth/forgot-password` | `User` | `ForgotPasswordScreen` | Ready for direct integration |
| **Auth** | Reset Password | Fully Implemented | `POST /api/v1/auth/reset-password` | `User` | `ResetPasswordScreen` | Ready for direct integration |
| **Auth** | Logout Session Revocation | Fully Implemented | `POST /api/v1/auth/logout` | `User` | Header Logout / Dialog | Ready for direct integration |
| **Dashboard** | KPI Cards (Balance, Income, Spend) | Fully Implemented | `GET /api/v1/analytics/dashboard` | `Transaction`, `BankAccount` | `DashboardScreen` | Ready for direct integration |
| **Dashboard** | Triple Cash Summary | Fully Implemented | `GET /api/v1/accounts/total-cash` | `CashAccount`, `ChitFund` | `DashboardScreen` | Ready for direct integration |
| **Dashboard** | 6-Month Cash Flow Trend | Fully Implemented | `GET /api/v1/analytics/dashboard` | Aggregated Transactions | `DashboardScreen` (fl_chart) | Ready for direct integration |
| **Dashboard** | Recent 10 Transactions | Fully Implemented | `GET /api/v1/transactions?limit=10`| `Transaction` | `DashboardScreen` | Ready for direct integration |
| **Accounts** | Bank Accounts List & Balances | Fully Implemented | `GET /api/v1/accounts` | `BankAccount` | `AccountsScreen` | Ready for direct integration |
| **Accounts** | Create / Edit Bank Account | Fully Implemented | `POST/PATCH /api/v1/accounts` | `BankAccount` | `BankFormBottomSheet` | Ready for direct integration |
| **Accounts** | Bank-to-Bank Transfer | Fully Implemented | `POST /api/v1/transactions/transfer`| `Transaction` | `TransferBottomSheet` | Ready for direct integration |
| **Accounts** | Personal Cash Adjustment | Fully Implemented | `POST /api/v1/accounts/cash-in-hand/adjust` | `CashAccount` | `CashAdjustBottomSheet` | Ready for direct integration |
| **Ledger** | Unified Transactions Table | Fully Implemented | `GET /api/v1/transactions` | `Transaction` | `TransactionsScreen` | Ready for direct integration |
| **Ledger** | Add / Edit Transaction | Fully Implemented | `POST/PATCH /api/v1/transactions` | `Transaction` | `TransactionFormSheet` | Ready for direct integration |
| **Ledger** | Delete Transaction | Fully Implemented | `DELETE /api/v1/transactions/:id` | `Transaction` | Swipe-to-delete + Confirm | Ready for direct integration |
| **Ledger** | Linked Expense Refund | Fully Implemented | `POST /api/v1/transactions/:id/link-refund`| `Transaction` | `RefundAttachmentSheet` | Ready for direct integration |
| **Expenses** | Net Expense Analysis | Fully Implemented | `GET /api/v1/reports/expenses-summary` | `Transaction` | `ExpensesScreen` | Ready for direct integration |
| **Expenses** | Active Category Tracking & Actual Expense | Fully Implemented | `GET/PUT /api/v1/reports/expense-categories` | `User`, `Category` | `ExpensesScreen` (Actual Expense Card) | Ready for direct integration |
| **Income** | Income Breakdown | Fully Implemented | `GET /api/v1/reports/income-summary` | `Transaction` | `IncomeScreen` | Ready for direct integration |
| **Investments** | Portfolio & Unified Contributed Calculation | Fully Implemented | `GET /api/v1/investments/dashboard` | `Investment`, `InvestmentContribution` | `InvestmentsScreen` | Ready for direct integration |
| **Categories**| Category List & Toggles | Fully Implemented | `GET /api/v1/categories` | `Category` | `CategorySettingsScreen` | Ready for direct integration |
| **Categories**| Category Wise Aggregates | Fully Implemented | `GET /api/v1/categories/analytics` | `Category`, `Transaction` | `CategoryWiseScreen` | Ready for direct integration |
| **Categories**| Category Detail Drilldown | Fully Implemented | `GET /api/v1/categories/:id/details` | `Category`, `Transaction` | `CategoryDetailScreen` | Ready for direct integration |
| **Credit Cards**| Card Summary Cards & Limits | Fully Implemented | `GET /api/v1/credit-cards` | `CreditCard` | `CreditCardsScreen` | Ready for direct integration |
| **Credit Cards**| Dynamic 15-Day Due Date Calc | Fully Implemented | `POST /api/v1/credit-cards` | `CreditCard` | `CreditCardFormSheet` | Ready for direct integration |
| **Credit Cards**| Cycle Ongoing vs Closed Split | Fully Implemented | `GET /api/v1/credit-cards/:id/details` | `CreditCard`, `Transaction` | `CreditCardDetailScreen` | Ready for direct integration |
| **Credit Cards**| Card Repayment with Points | Fully Implemented | `POST /api/v1/credit-cards/repayment` | `CreditCard`, `Transaction` | `CardRepayBottomSheet` | Ready for direct integration |
| **Credit Cards**| Statement Snapshots History | Fully Implemented | `GET /api/v1/credit-cards/:id/statements` | `CreditCardStatement` | `CreditCardDetailScreen` | Ready for direct integration |
| **Credit Cards**| Card Deletion Action | Fully Implemented | `DELETE /api/v1/credit-cards/:id` | `CreditCard` | `CreditCardDetailScreen` | Ready for direct integration |
| **EMI** | Active vs Closed EMI List | Fully Implemented | `GET /api/v1/emi` | `EmiRule` | `EmiListScreen` | Ready for direct integration |
| **EMI** | Create EMI with Historical | Fully Implemented | `POST /api/v1/emi` | `EmiRule`, `EmiOccurrence` | `EmiFormSheet` | Ready for direct integration |
| **EMI** | Installment Amortization List | Fully Implemented | `GET /api/v1/emi/:id/installments` | `EmiOccurrence` | `EmiDetailScreen` | Ready for direct integration |
| **EMI** | Cascade Clean on Delete | Fully Implemented | `DELETE /api/v1/emi/:id` | `EmiRule`, `Transaction` | `EmiDetailScreen` | Ready for direct integration |
| **Chit Fund** | Member Lot Roster | Fully Implemented | `GET /api/v1/chit-funds/:id/members` | `ChitFundMember` | `ChitFundScreen` (Tab) | Ready for direct integration |
| **Chit Fund** | Monthly Collection Logger | Fully Implemented | `POST /api/v1/chit-funds/:id/collections` | `ChitFundCollection` | `ChitFundScreen` (Tab) | Ready for direct integration |
| **Chit Fund** | Wheel Spinner Draw Canvas | Fully Implemented | `POST /api/v1/chit-funds/:id/cycles/...` | `ChitFundCycle` | `WheelSpinnerView` | Implement custom Flutter Painter |
| **Chit Fund** | Prize Payout Distribution | Fully Implemented | `POST /api/v1/chit-funds/:id/payouts` | `ChitFundPayout` | `ChitPayoutSheet` | Ready for direct integration |
| **Lending** | Person Loans & Net Balances | Fully Implemented | `GET /api/v1/lending-borrowing` | `LendingBorrowing` | `LendingBorrowingScreen`| Ready for direct integration |
| **Lending** | Record Partial Repayment | Fully Implemented | `POST /api/v1/lending-borrowing/:id/repayments` | `LendingBorrowing` | `LoanRepaySheet` | Ready for direct integration |
| **Pass-Through**| Neutral Funds Tracker | Fully Implemented | `GET /api/v1/pass-through` | `PassThroughMoney` | `PassThroughScreen` | Ready for direct integration |
| **Pass-Through**| Forward & Settle Transfer | Fully Implemented | `POST /api/v1/pass-through/:id/send` | `PassThroughMoney` | `PassThroughSendSheet` | Ready for direct integration |
| **Budgets** | Monthly Category Spending Caps| Fully Implemented | `GET /api/v1/budgets` | `Budget` | `BudgetsScreen` | Ready for direct integration |
| **Recurring** | Automated Transaction Rules | Fully Implemented | `GET /api/v1/recurring` | `RecurringTransaction` | `RecurringScreen` | Ready for direct integration |
| **Reports** | Monthly P&L Statement | Fully Implemented | `GET /api/v1/reports` | `Transaction` | `ReportsScreen` | Ready for direct integration |
| **Reports** | CSV Export Download | Fully Implemented | `GET /api/v1/reports/export-csv` | `Transaction` | `ReportsScreen` | Native file share intent |
| **Grocery List** | Persistent Shopping List | Fully Implemented | `GET /api/v1/todo/grocery` | `TodoList`, `TodoTask` | `GroceryListScreen` | Ready for direct integration |
| **Grocery List** | Add Item (Name & Quantity) | Fully Implemented | `POST /api/v1/todo/grocery/items` | `TodoTask` | `GroceryListScreen` (Inline/Modal) | Ready for direct integration |
| **Grocery List** | Purchased Toggle & Strikethrough | Fully Implemented | `PATCH /api/v1/todo/grocery/items/:id/toggle` | `TodoTask` | `GroceryListScreen` (Checkbox) | Ready for direct integration |
| **Grocery List** | Clear All with Confirmation Dialog | Fully Implemented | `DELETE /api/v1/todo/grocery/clear` | `TodoTask` | `ClearAllConfirmDialog` | Ready for direct integration |
| **Settings** | Application Module Toggles | Fully Implemented | `PATCH /api/v1/settings/modules` | `User` | `AppSettingsScreen` | Ready for direct integration |
| **Settings** | Category Items Manager | Fully Implemented | `GET/PATCH/DELETE /api/v1/categories`| `Category` | `CategoryManagerSheet` | Ready for direct integration |
| **Settings** | Feature-Aware Selective Reset | Fully Implemented | `POST /api/v1/settings/reset-...` | Multiple Models | `ResetDeleteScreen` | Ready for direct integration |
| **Settings** | Permanent Account Deletion | Fully Implemented | `DELETE /api/v1/settings/delete-account`| All Models | `ResetDeleteScreen` | Ready for direct integration |
