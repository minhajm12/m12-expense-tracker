# M12 Expense Tracker — Complete API Endpoint Inventory & Contracts

## 1. Overview & Response Envelope Standard

Every backend endpoint in M12 Expense Tracker follows a uniform RESTful envelope structure defined in `@finora/api/src/utils/api-response.ts`.

### Success Response Format (`sendSuccess`)
```json
{
  "success": true,
  "data": { ... },
  "message": "Operation completed successfully"
}
```

### Error Response Format (`sendError`)
```json
{
  "success": false,
  "error": "Detailed error explanation",
  "code": "ERROR_CODE_STRING",
  "data": null
}
```

### Common HTTP Status Codes
- `200 OK`: Request succeeded with returned payload.
- `201 Created`: Resource successfully created.
- `400 Bad Request`: Validation failure or malformed payload.
- `401 Unauthorized`: Missing or invalid Bearer token / expired session.
- `403 Forbidden`: Insufficient role or access to requested resource.
- `404 Not Found`: Entity not found for authenticated user.
- `500 Internal Server Error`: Unhandled server exception.

---

## 2. Authentication & User Profile (`/api/v1/auth`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | Create new user account | `{ fullName, email, password }` | `{ user, token }` | Direct Use |
| `POST` | `/api/v1/auth/login` | Public | Authenticate user credentials | `{ email, password }` | `{ user, token }` | Direct Use |
| `POST` | `/api/v1/auth/verify-otp` | Public | Verify registration OTP | `{ email, otp }` | `{ user, token, isEmailVerified }` | Direct Use |
| `POST` | `/api/v1/auth/resend-otp` | Public | Resend email OTP | `{ email }` | `{ success: true }` | Direct Use |
| `POST` | `/api/v1/auth/forgot-password` | Public | Request password reset OTP | `{ email }` | `{ email, expiresAt }` | Direct Use |
| `POST` | `/api/v1/auth/verify-reset-otp` | Public | Validate reset OTP | `{ email, otp }` | `{ resetToken, email }` | Direct Use |
| `POST` | `/api/v1/auth/reset-password` | Public | Finalize new password | `{ email, otp, newPassword }` | `{ success: true }` | Direct Use |
| `POST` | `/api/v1/auth/logout` | Bearer | Invalidate session | None | `null` | Direct Use |
| `GET` | `/api/v1/auth/me` | Bearer | Fetch profile & preferences | None | `{ user }` | Direct Use |
| `PATCH`| `/api/v1/auth/me` | Bearer | Update profile info | `{ fullName, avatarUrl }` | `{ user }` | Direct Use |
| `POST` | `/api/v1/auth/change-password` | Bearer | Rotate user password | `{ currentPassword, newPassword }`| `null` | Direct Use |
| `POST` | `/api/v1/auth/deactivate` | Bearer | Deactivate user account | `{ password, reason }` | `null` | Direct Use |
| `DELETE`| `/api/v1/auth/delete-account`| Bearer | Permanently purge account | `{ password }` | `null` | Direct Use |
| `DELETE`| `/api/v1/auth/me` | Bearer | Alias for account purge | `{ password }` | `null` | Direct Use |
| `POST` | `/api/v1/auth/onboarding-finish` | Bearer | Complete initial setup | `{ preferences }` | `{ user }` | Direct Use |

---

## 3. Bank Accounts & Cash (`/api/v1/accounts`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/accounts` | Bearer | List all bank accounts | None | `[ { _id, accountName, balance, ... } ]` | Direct Use |
| `POST` | `/api/v1/accounts` | Bearer | Create a new bank account | `{ accountName, accountNumber, ifsc, openingBalance }` | `{ account }` | Direct Use |
| `GET` | `/api/v1/accounts/total-cash` | Bearer | Get triple-cash breakdown | None | `{ personalCash, chitCash, totalCash }` | Direct Use |
| `GET` | `/api/v1/accounts/cash-in-hand` | Bearer | Get personal cash balance | None | `{ cashInHand }` | Direct Use |
| `PUT` | `/api/v1/accounts/cash-in-hand` | Bearer | Set direct cash balance | `{ amount }` | `{ cashAccount }` | Direct Use |
| `POST` | `/api/v1/accounts/cash-in-hand/adjust` | Bearer | Adjust cash with reason | `{ newBalance, reason }` | `{ cashAccount, transaction }` | Direct Use |
| `GET` | `/api/v1/accounts/:id` | Bearer | Get single bank account | URL param: `id` | `{ account }` | Direct Use |
| `PATCH`| `/api/v1/accounts/:id` | Bearer | Update account metadata | `{ accountName, isDefault, ... }` | `{ account }` | Direct Use |
| `DELETE`| `/api/v1/accounts/:id`| Bearer | Delete bank account | URL param: `id` | `null` | Direct Use |
| `GET` | `/api/v1/accounts/:id/transactions` | Bearer | Account transaction history | Query: `page, limit` | `{ transactions, pagination }` | Direct Use |
| `POST` | `/api/v1/accounts/:id/recalculate` | Bearer | Recompute account balance | None | `{ balance, recomputed: true }` | Direct Use |

---

## 4. Categories & Category-Wise Analytics (`/api/v1/categories`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/categories` | Bearer | Get all categories | Query: `type, isActive` | `[ { _id, name, type, icon, color } ]` | Direct Use |
| `POST` | `/api/v1/categories` | Bearer | Add custom category | `{ name, type, icon, color }` | `{ category }` | Direct Use |
| `PATCH`| `/api/v1/categories/:id` | Bearer | Update category / status | `{ name, isActive, icon, color }` | `{ category }` | Direct Use |
| `DELETE`| `/api/v1/categories/:id`| Bearer | Delete custom category | URL param: `id` | `null` | Direct Use |
| `GET` | `/api/v1/categories/analytics` | Bearer | Category-wise totals | Query: `type` (`expense`/`income`) | `[ { _id, name, totalAmount, count } ]` | Direct Use |
| `GET` | `/api/v1/categories/:id/details` | Bearer | Category detail KPIs | URL param: `id` | `{ category, totalSpent, count }` | Direct Use |
| `GET` | `/api/v1/categories/:id/transactions` | Bearer | Category transactions | Query: `page, limit` | `{ transactions, pagination }` | Direct Use |

---

## 5. Transactions Ledger (`/api/v1/transactions`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/transactions` | Bearer | Paginated ledger search | Query: `page, limit, startDate, endDate, type, categoryId, accountId, search` | `{ transactions, total, page, totalPages }` | Direct Use |
| `POST` | `/api/v1/transactions` | Bearer | Create new transaction | `{ amount, type, categoryId, date, paymentMethod, bankAccountId, description }` | `{ transaction }` | Direct Use |
| `POST` | `/api/v1/transactions/transfer` | Bearer | Bank transfer | `{ fromAccountId, toAccountId, amount, fee, date }` | `{ debitTx, creditTx }` | Direct Use |
| `GET` | `/api/v1/transactions/refundable-candidates` | Bearer | Get eligible refund expenses | Query: `search, limit` | `[ { _id, description, amount, refundableRemaining } ]` | Direct Use |
| `GET` | `/api/v1/transactions/:id` | Bearer | Single transaction details | URL param: `id` | `{ transaction }` | Direct Use |
| `GET` | `/api/v1/transactions/:id/refund-context` | Bearer | Get linked refund status | URL param: `id` | `{ originalExpense, refunds, remainingRefundable }` | Direct Use |
| `POST` | `/api/v1/transactions/:id/link-refund` | Bearer | Attach refund to expense | `{ refundTransactionId }` | `{ transaction }` | Direct Use |
| `POST` | `/api/v1/transactions/:id/unlink-refund` | Bearer | Detach linked refund | `{ refundTransactionId }` | `{ transaction }` | Direct Use |
| `PATCH`| `/api/v1/transactions/:id` | Bearer | Edit existing transaction | Partial transaction fields | `{ transaction }` | Direct Use |
| `DELETE`| `/api/v1/transactions/:id` | Bearer | Delete transaction | URL param: `id` | `null` | Direct Use |

---

## 6. Credit Cards (`/api/v1/credit-cards`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/credit-cards` | Bearer | List all credit cards | None | `[ { _id, cardName, limit, currentOutstanding, ... } ]` | Direct Use |
| `POST` | `/api/v1/credit-cards` | Bearer | Create new credit card | `{ cardName, issuer, limit, statementClosingDay, openingOutstanding, openingDate }` | `{ card }` | Direct Use |
| `POST` | `/api/v1/credit-cards/repayment` | Bearer | Execute card repayment | `{ creditCardId, bankAccountId, amount, paymentDate, redeemPoints, pointsValue }` | `{ repayment, card }` | Direct Use |
| `GET` | `/api/v1/credit-cards/:id` | Bearer | Get credit card info | URL param: `id` | `{ card }` | Direct Use |
| `GET` | `/api/v1/credit-cards/:id/details` | Bearer | Cycle breakdown & spend | URL param: `id` | `{ card, ongoingCycleSpend, previousCycleOutstanding, cycles }` | Direct Use |
| `PATCH`| `/api/v1/credit-cards/:id` | Bearer | Update card config | `{ cardName, limit, statementClosingDay }` | `{ card }` | Direct Use |
| `DELETE`| `/api/v1/credit-cards/:id` | Bearer | Delete credit card | URL param: `id` | `null` | Direct Use |
| `POST` | `/api/v1/credit-cards/:id/refund` | Bearer | Process card refund | `{ amount, date, description }` | `{ card, refundTransaction }` | Direct Use |
| `GET` | `/api/v1/credit-cards/:id/transactions` | Bearer | Card purchase ledger | Query: `page, limit, cycle` | `{ transactions, pagination }` | Direct Use |
| `POST` | `/api/v1/credit-cards/:id/statements/generate` | Bearer | Snapshot statement | None | `{ statement }` | Direct Use |
| `GET` | `/api/v1/credit-cards/:id/statements` | Bearer | List historical statements | None | `[ { _id, period, closingDate, dueDate, statementBalance, status } ]` | Direct Use |

---

## 7. EMI Management (`/api/v1/emi`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/emi` | Bearer | List all active & closed EMIs | None | `[ { _id, loanName, totalAmount, monthlyInstallment, status, ... } ]` | Direct Use |
| `POST` | `/api/v1/emi` | Bearer | Create new EMI loan | `{ loanName, totalAmount, monthlyInstallment, totalTenorMonths, startDate, dueDay, bankAccountId, historicalInstallments }` | `{ emi }` | Direct Use |
| `POST` | `/api/v1/emi/backfill-historical` | Bearer | Reconcile past expenses | None | `{ backfilledCount }` | Direct Use |
| `POST` | `/api/v1/emi/cleanup-orphaned` | Bearer | Purge deleted EMI relics | None | `{ cleanedCount }` | Direct Use |
| `GET` | `/api/v1/emi/:id` | Bearer | Get EMI loan summary | URL param: `id` | `{ emi }` | Direct Use |
| `GET` | `/api/v1/emi/:id/installments` | Bearer | Full installment schedule | URL param: `id` | `[ { occurrenceKey, installmentNumber, dueDate, status, isHistorical } ]` | Direct Use |
| `PUT` | `/api/v1/emi/:id` | Bearer | Update EMI parameters | Partial EMI fields | `{ emi }` | Direct Use |
| `DELETE`| `/api/v1/emi/:id` | Bearer | Cascade delete EMI | URL param: `id` | `null` | Direct Use |
| `POST` | `/api/v1/emi/:id/pay` | Bearer | Record installment payment | `{ occurrenceKey, paymentDate, paymentMethod, bankAccountId }` | `{ emi, occurrence }` | Direct Use |
| `PUT` | `/api/v1/emi/:id/installments/:occurrenceKey/historical` | Bearer | Update historical mark | `{ isHistorical }` | `{ occurrence }` | Direct Use |

---

## 8. Chit Funds (`/api/v1/chit-funds`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/chit-funds` | Bearer | List user chit funds | None | `[ { _id, chitName, totalValue, monthlyContribution, ... } ]` | Direct Use |
| `PATCH`| `/api/v1/chit-funds/:id` | Bearer | Update chit configuration | `{ chitName, bankAccountId, commissionRate }` | `{ chitFund }` | Direct Use |
| `GET` | `/api/v1/chit-funds/:id/summary` | Bearer | Executive chit statistics | URL param: `id` | `{ chitFund, totalCollected, heldInBank, cashHeld, currentCycle }` | Direct Use |
| `GET` | `/api/v1/chit-funds/:id/members` | Bearer | List members & lot shares | URL param: `id` | `[ { _id, memberName, phone, lotCount, hasWon } ]` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/members` | Bearer | Add member to chit | `{ memberName, phone, lotCount, joinDate }` | `{ member }` | Direct Use |
| `PATCH`| `/api/v1/chit-funds/:id/members/:memberId` | Bearer | Edit member details | `{ memberName, phone, lotCount }` | `{ member }` | Direct Use |
| `DELETE`| `/api/v1/chit-funds/:id/members/:memberId` | Bearer | Remove member | None | `null` | Direct Use |
| `GET` | `/api/v1/chit-funds/:id/collections` | Bearer | List contribution entries | Query: `cyclePeriod` | `[ { _id, memberId, amount, paymentMethod, status } ]` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/collections` | Bearer | Record member payment | `{ memberId, cyclePeriod, amount, paymentMethod, paymentDate }` | `{ collection }` | Direct Use |
| `DELETE`| `/api/v1/chit-funds/:id/collections/:collectionId` | Bearer | Revoke payment | None | `null` | Direct Use |
| `GET` | `/api/v1/chit-funds/:id/payouts` | Bearer | List prize payouts | URL param: `id` | `[ { _id, cyclePeriod, winnerMemberId, prizeAmount, status } ]` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/payouts` | Bearer | Create prize payout | `{ cyclePeriod, memberId, prizeAmount, paymentMethod, paymentDate }` | `{ payout }` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/cycles/:cyclePeriod/spin-preview` | Bearer | Pre-calculate draw pool | None | `{ eligibleMembers, wheelSlices }` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/cycles/:cyclePeriod/confirm-winner` | Bearer | Lock wheel draw winner | `{ winnerMemberId, prizeAmount, notes }` | `{ cycle, winner }` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/cycles/:cyclePeriod/reset-winner` | Bearer | Clear cycle winner | None | `null` | Direct Use |
| `POST` | `/api/v1/chit-funds/:id/reset-all-winners` | Bearer | Reset all cycle draws | None | `null` | Direct Use |

---

## 9. Lending & Borrowing (`/api/v1/lending-borrowing`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/lending-borrowing/summary` | Bearer | Net debt & loan totals | None | `{ totalLent, totalBorrowed, netReceivable }` | Direct Use |
| `GET` | `/api/v1/lending-borrowing` | Bearer | List all loan records | Query: `type, status, personName` | `[ { _id, type, personName, amount, balance, ... } ]` | Direct Use |
| `POST` | `/api/v1/lending-borrowing` | Bearer | Create lending/borrowing | `{ type, personName, amount, date, paymentMethod, bankAccountId, notes }` | `{ record }` | Direct Use |
| `GET` | `/api/v1/lending-borrowing/:id` | Bearer | Get single record & logs | URL param: `id` | `{ record, repayments }` | Direct Use |
| `PATCH`| `/api/v1/lending-borrowing/:id` | Bearer | Update loan metadata | `{ personName, notes, dueDate }` | `{ record }` | Direct Use |
| `DELETE`| `/api/v1/lending-borrowing/:id` | Bearer | Delete loan record | URL param: `id` | `null` | Direct Use |
| `POST` | `/api/v1/lending-borrowing/:id/repayments` | Bearer | Add partial repayment | `{ amount, paymentDate, paymentMethod, bankAccountId, notes }` | `{ repayment, record }` | Direct Use |
| `DELETE`| `/api/v1/lending-borrowing/:id/repayments/:repaymentId` | Bearer | Revert repayment | URL params: `id, repaymentId` | `null` | Direct Use |

---

## 10. Pass-Through Money (`/api/v1/pass-through`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/pass-through` | Bearer | List pass-through records | Query: `status, type` | `[ { _id, senderName, receiverName, amount, status } ]` | Direct Use |
| `POST` | `/api/v1/pass-through` | Bearer | Record incoming pass-through | `{ senderName, receiverName, amount, date, paymentMethod, bankAccountId }` | `{ passThrough }` | Direct Use |
| `GET` | `/api/v1/pass-through/:id` | Bearer | Get single record | URL param: `id` | `{ passThrough }` | Direct Use |
| `POST` | `/api/v1/pass-through/:id/send`| Bearer | Forward money to receiver | `{ date, paymentMethod, bankAccountId, notes }` | `{ passThrough, settlementTx }` | Direct Use |

---

## 11. Grocery List & To-Do (`/api/v1/todo`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/todo/grocery` | Bearer | Retrieve standalone grocery list | None | `{ list, items, totalCount, pendingCount, purchasedCount }` | Direct Use |
| `POST` | `/api/v1/todo/grocery/items` | Bearer | Add grocery item | `{ name: string, quantity?: string }` | `{ id, name, quantity, isPurchased, createdAt }` | Direct Use |
| `PATCH`| `/api/v1/todo/grocery/items/:id/toggle` | Bearer | Toggle purchased state | `{ isPurchased?: boolean }` | `{ id, name, isPurchased, purchasedAt }` | Direct Use |
| `DELETE`| `/api/v1/todo/grocery/items/:id` | Bearer | Delete grocery item | URL param: `id` | `{ success: true, message }` | Direct Use |
| `DELETE`| `/api/v1/todo/grocery/clear` | Bearer | Clear all grocery items | None | `{ success: true, message }` | Direct Use |
| `POST` | `/api/v1/todo/grocery/clear-all` | Bearer | Clear all grocery items | None | `{ success: true, message }` | Direct Use |
| `GET` | `/api/v1/todo/summary` | Bearer | Legacy summary counters | None | `{ pendingTasks, myDayCount, upcomingCount }` | Backward-Compatible |
| `GET` | `/api/v1/todo/lists` | Bearer | List all to-do lists | None | `[ { _id, name, type, color, icon, taskCount } ]` | Backward-Compatible |

---

## 12. Reports & Category Tracking (`/api/v1/reports`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/reports/expenses-summary` | Bearer | Monthly expense breakdown | Query: `month=YYYY-MM` | `{ totalExpenses, totalActualExpense, configuredCategories, actualExpenseCategories, categoryBreakdown, ... }` | Direct Use |
| `GET` | `/api/v1/reports/expense-categories` | Bearer | Get active expense categories | None | `{ configuredCategories: string[], categories: CategoryOption[] }` | Direct Use |
| `PUT` | `/api/v1/reports/expense-categories` | Bearer | Update active expense categories | `{ categories: string[] }` | `{ configuredCategories: string[], categories: CategoryOption[] }` | Direct Use |
| `GET` | `/api/v1/reports/income-summary` | Bearer | Monthly income breakdown | Query: `month=YYYY-MM` | `{ totalIncome, totalMonthlyIncome, configuredCategories, categoryBreakdown, ... }` | Direct Use |
| `GET` | `/api/v1/reports/income-categories` | Bearer | Get active income categories | None | `{ configuredCategories: string[], categories: CategoryOption[] }` | Direct Use |
| `PUT` | `/api/v1/reports/income-categories` | Bearer | Update active income categories | `{ categories: string[] }` | `{ configuredCategories: string[], categories: CategoryOption[] }` | Direct Use |
| `GET` | `/api/v1/reports/export-csv` | Bearer | Export transactions to CSV | Query: `from, to, type` | CSV File Stream | Direct Use |

---

## 13. Settings & Feature Preferences (`/api/v1/settings`)

| Method | Endpoint | Auth | Purpose | Request Body / Query | Success Response Data | Flutter Suitability |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/settings` | Bearer | Get app configuration | None | `{ modulePreferences, designatedChitBankId }` | Direct Use |
| `PATCH`| `/api/v1/settings/modules` | Bearer | Toggle feature modules | `{ emi: true, chitFund: false, ... }` | `{ modulePreferences }` | Direct Use |
| `POST` | `/api/v1/settings/reset-transactions` | Bearer | Clear all transactions | `{ password }` | `{ deletedCount }` | Direct Use |
| `POST` | `/api/v1/settings/reset-all-financial-data` | Bearer | Wipe all financial models | `{ password }` | `{ success: true }` | Direct Use |
| `POST` | `/api/v1/settings/delete-account` | Bearer | Permanently erase user | `{ password }` | `null` | Direct Use |
