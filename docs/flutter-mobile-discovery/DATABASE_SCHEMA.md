# M12 Expense Tracker — Database Schema & Entity Relationship Documentation

## 1. Overview & Multi-Tenant Model Isolation

The system persists data in MongoDB Atlas (`finora` database) utilizing Mongoose ODM `^8.10.1`.

### Data Ownership Invariant
Every document in every collection (except `AuditLog` when logging unauthenticated security events) contains a mandatory, indexed `userId: mongoose.Types.ObjectId` referencing the owning user. Compound indexes universally begin with `{ userId: 1, ... }` to enforce index-driven query execution and strict isolation.

---

## 2. Comprehensive Model & Schema Reference (26 Models)

### 1. `User` (`users`)
- `_id`: `ObjectId`
- `fullName`: `string`, required, trimmed
- `email`: `string`, required, lowercase, unique, trimmed
- `password`: `string`, select: false, bcrypt hashed (12 rounds)
- `role`: `enum: ['user', 'admin']`, default: `'user'`
- `isEmailVerified`: `boolean`, default: `false`
- `isOnboardingCompleted`: `boolean`, default: `false`
- `tokenVersion`: `number`, default: `0` (used for instant cryptographic session revocation)
- `emailVerificationOtpHash`: `string`, select: false
- `emailVerificationOtpExpires`: `Date`, select: false
- `emailVerificationAttempts`: `number`, default: `0`, select: false
- `modulePreferences`: Object containing feature toggles (`expenseTracker`, `emi`, `lendingBorrowing`, `budget`, `recurringTransactions`, `creditCards`, `chitFund`, `investment`)
- `designatedChitFundBankAccountId`: `ObjectId`, ref: `'BankAccount'`, optional
- `createdAt`, `updatedAt`: `Date`

### 2. `BankAccount` (`bankaccounts`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required, indexed
- `accountName`: `string`, required (e.g., 'HDFC Salary')
- `accountNumber`: `string`, masked/stored
- `ifsc`: `string`, uppercase
- `bankCode`: `string`
- `openingBalance`: `number`, default: `0`
- `currentBalance`: `number`, default: `0`
- `isDefault`: `boolean`, default: `false`
- `isActive`: `boolean`, default: `true`
- Indexes: `{ userId: 1, isActive: 1 }`

### 3. `CashAccount` (`cashaccounts`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required, unique index
- `balance`: `number`, default: `0` (physical personal cash in hand)
- `currency`: `string`, default: `'INR'`

### 4. `Transaction` (`transactions`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required, indexed
- `type`: `enum: ['income', 'expense', 'transfer', 'debt_repayment', 'refund']`, required
- `amount`: `number`, required (positive value)
- `date`: `Date`, required, indexed
- `description`: `string`, required
- `categoryId`: `ObjectId`, ref: `'Category'`, optional
- `bankAccountId`: `ObjectId`, ref: `'BankAccount'`, optional
- `creditCardId`: `ObjectId`, ref: `'CreditCard'`, optional
- `paymentMethod`: `enum: ['cash', 'upi', 'net_banking', 'debit_card', 'credit_card']`, required
- `paymentChannel`: `enum: ['online', 'offline']`, default: `'online'`
- `isRefund`: `boolean`, default: `false`
- `originalExpenseId`: `ObjectId`, ref: `'Transaction'`, optional (for linked refunds)
- `refundedAmount`: `number`, default: `0` (for expenses tracking attached refunds)
- `linkedRefundIds`: `[ObjectId]`, ref: `'Transaction'`
- `transferDetails`: Embedded object `{ toAccountId, transferFee, counterpartyTransactionId }`
- `emiDetails`: Embedded object `{ emiId: ObjectId, installmentNumber: number, isHistorical: boolean }`
- Indexes: `{ userId: 1, date: -1 }`, `{ userId: 1, type: 1, date: -1 }`, `{ originalExpenseId: 1 }`

### 5. `Category` (`categories`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `name`: `string`, required
- `type`: `enum: ['income', 'expense']`, required
- `icon`: `string`, default: `'tag'`
- `color`: `string`, default: `'#6b7280'`
- `isSystem`: `boolean`, default: `false`
- `isActive`: `boolean`, default: `true`
- Indexes: `{ userId: 1, name: 1, type: 1 }` (unique)

### 6. `CreditCard` (`creditcards`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `cardName`: `string`, required (e.g., 'ICICI Amazon Pay')
- `issuer`: `string`
- `cardLast4`: `string`
- `creditLimit`: `number`, required
- `currentOutstanding`: `number`, default: `0`
- `openingOutstanding`: `number`, default: `0`
- `openingOutstandingDate`: `Date`, default: `Date.now`
- `statementClosingDay`: `number`, min: 1, max: 31, required
- `gracePeriodDays`: `number`, default: 15
- `rewardPointsBalance`: `number`, default: 0
- Indexes: `{ userId: 1, cardName: 1 }`

### 7. `CreditCardStatement` (`creditcardstatements`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `creditCardId`: `ObjectId`, ref: `'CreditCard'`, required
- `period`: `string`, required (e.g., '21 Sept - 20 Oct 2026')
- `closingDate`: `Date`, required
- `dueDate`: `Date`, required
- `statementBalance`: `number`, default: `0`
- `amountPaid`: `number`, default: `0`
- `remainingDue`: `number`, default: `0`
- `status`: `enum: ['paid', 'due', 'overdue', 'partial']`, default: `'due'`
- Indexes: `{ creditCardId: 1, closingDate: -1 }`

### 8. `EmiRule` (`emirules`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `loanName`: `string`, required
- `totalAmount`: `number`, required
- `monthlyInstallment`: `number`, required
- `totalTenorMonths`: `number`, required
- `startDate`: `Date`, required
- `dueDay`: `number`, min: 1, max: 31, required
- `bankAccountId`: `ObjectId`, ref: `'BankAccount'`, required
- `status`: `enum: ['active', 'completed', 'cancelled']`, default: `'active'`
- `historicalInstallmentsCount`: `number`, default: 0

### 9. `EmiOccurrence` (`emioccurrences`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `emiId`: `ObjectId`, ref: `'EmiRule'`, required
- `occurrenceKey`: `string`, required (e.g., 'loan_123_inst_5')
- `installmentNumber`: `number`, required
- `dueDate`: `Date`, required
- `amount`: `number`, required
- `status`: `enum: ['pending', 'paid', 'skipped']`, default: `'pending'`
- `isHistorical`: `boolean`, default: `false`
- `paidDate`: `Date`, optional
- `transactionId`: `ObjectId`, ref: `'Transaction'`, optional
- Indexes: `{ emiId: 1, occurrenceKey: 1 }` (unique)

### 10. `ChitFund` (`chitfunds`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `chitName`: `string`, required
- `totalValue`: `number`, required
- `monthlyContribution`: `number`, required
- `totalMonths`: `number`, required
- `commissionRate`: `number`, default: 5
- `bankAccountId`: `ObjectId`, ref: `'BankAccount'`, required (designated bank account)
- `startDate`: `Date`, required
- `currentMonth`: `number`, default: 1
- `status`: `enum: ['active', 'completed']`, default: `'active'`

### 11. `ChitFundMember` (`chitfundmembers`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `chitFundId`: `ObjectId`, ref: `'ChitFund'`, required
- `memberName`: `string`, required
- `phone`: `string`, required
- `lotCount`: `number`, default: 1
- `hasWon`: `boolean`, default: false
- `winningCyclePeriod`: `string`, optional
- Indexes: `{ chitFundId: 1, phone: 1 }` (unique)

### 12. `ChitFundCollection` (`chitfundcollections`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `chitFundId`: `ObjectId`, ref: `'ChitFund'`, required
- `memberId`: `ObjectId`, ref: `'ChitFundMember'`, required
- `cyclePeriod`: `string`, required (e.g., '2026-10')
- `amount`: `number`, required
- `paymentMethod`: `enum: ['cash', 'upi']`, required
- `paymentDate`: `Date`, required

### 13. `ChitFundCycle` (`chitfundcycles`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `chitFundId`: `ObjectId`, ref: `'ChitFund'`, required
- `cyclePeriod`: `string`, required
- `winnerMemberId`: `ObjectId`, ref: `'ChitFundMember'`, optional
- `prizeAmount`: `number`, default: 0
- `isDrawn`: `boolean`, default: false

### 14. `ChitFundPayout` (`chitfundpayouts`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `chitFundId`: `ObjectId`, ref: `'ChitFund'`, required
- `cyclePeriod`: `string`, required
- `winnerMemberId`: `ObjectId`, ref: `'ChitFundMember'`, required
- `prizeAmount`: `number`, required
- `paymentMethod`: `enum: ['bank_transfer', 'cash']`, required
- `paymentDate`: `Date`, required
- `status`: `enum: ['settled', 'pending']`, default: `'settled'`

### 15. `ChitFundAdjustment` (`chitfundadjustments`)
- Ledger adjustments for reconciliation between held money and personal pool.

### 16. `LendingBorrowing` (`lendingborrowings`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `type`: `enum: ['lending', 'borrowing']`, required
- `personName`: `string`, required
- `amount`: `number`, required
- `balance`: `number`, required
- `date`: `Date`, required
- `dueDate`: `Date`, optional
- `status`: `enum: ['active', 'settled']`, default: `'active'`
- `repayments`: Array of embedded subdocuments `{ _id, amount, paymentDate, paymentMethod, notes }`

### 17. `PassThroughMoney` (`passthroughmonies`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `senderName`: `string`, required
- `receiverName`: `string`, required
- `amount`: `number`, required
- `receivedDate`: `Date`, required
- `receivedPaymentMethod`: `string`, required
- `sentDate`: `Date`, optional
- `sentPaymentMethod`: `string`, optional
- `status`: `enum: ['received', 'sent']`, default: `'received'`

### 18. `RecurringTransaction` (`recurringtransactions`)
- Rules governing automated template executions (frequency, amount, account).

### 19. `RecurringOccurrence` (`recurringoccurrences`)
- Individual instances spawned by recurring templates with skip/execute states.

### 20. `Budget` (`budgets`)
- Category monthly spending caps with threshold notification markers.

### 21. `AuditLog` (`auditlogs`)
- Security and critical mutation audits with IP, userAgent, and action payload.

### 22. `TodoList` (`todolists`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `name`: `string`, required
- `type`: `enum: ['standard', 'grocery']`, default: `'standard'`
- `color`: `string`, default: `'#3b82f6'`
- `icon`: `string`, default: `'list'`
- `isArchived`: `boolean`, default: `false`

### 23. `TodoTask` (`todotasks`)
- `_id`: `ObjectId`
- `userId`: `ObjectId`, ref: `'User'`, required
- `listId`: `ObjectId`, ref: `'TodoList'`, required
- `title`: `string`, required
- `notes`: `string`, optional
- `isCompleted`: `boolean`, default: `false`
- `priority`: `enum: ['low', 'medium', 'high', 'urgent']`, default: `'medium'`
- `dueDate`: `Date`, optional
- `order`: `number`, default: `0`
- `recurrence`: `enum: ['none', 'daily', 'weekly', 'monthly']`, default: `'none'`
- Indexes: `{ listId: 1, order: 1 }`, `{ userId: 1, dueDate: 1 }`

### 24. `TodoTaskCompletion` (`todotaskcompletions`)
- Historical audit records when recurring tasks are completed across cycles.

### 25. `Investment` (`investments`)
- Assets, pool funds, or business equity values.

### 26. `InvestmentContribution` (`investmentcontributions`)
- Monthly or periodic capital contributions towards investment assets.

---

## 3. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    User ||--o{ BankAccount : owns
    User ||--|| CashAccount : owns
    User ||--o{ Transaction : logs
    User ||--o{ Category : defines
    User ||--o{ CreditCard : holds
    CreditCard ||--o{ CreditCardStatement : generates
    User ||--o{ EmiRule : configures
    EmiRule ||--o{ EmiOccurrence : schedules
    User ||--o{ ChitFund : administers
    ChitFund ||--o{ ChitFundMember : includes
    ChitFund ||--o{ ChitFundCollection : collects
    ChitFund ||--o{ ChitFundCycle : tracks
    ChitFund ||--o{ ChitFundPayout : distributes
    User ||--o{ LendingBorrowing : tracks
    User ||--o{ PassThroughMoney : manages
    User ||--o{ TodoList : creates
    TodoList ||--o{ TodoTask : contains
    TodoTask ||--o{ TodoTaskCompletion : records
    Transaction ||--o{ Transaction : "linked refund"
```
