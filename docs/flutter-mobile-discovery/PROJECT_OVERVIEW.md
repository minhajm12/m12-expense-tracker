# M12 Expense Tracker — Project Overview & Technology Stack

## 1. Executive Mission & System Purpose

**M12 Expense Tracker** (internally branded as **Finora**) is an enterprise-grade personal and communal financial accounting system designed for high-precision ledger management, credit lifecycle tracking, chit fund governance, loan amortization, and personal productivity.

The application addresses complex real-world financial scenarios that typical personal finance tools fail to handle:
- **Segregated Liquidity**: Distinguishing strictly between personal bank balances, designated chit fund money held in bank accounts, and personal physical cash in hand.
- **Credit Card Billing Cycles**: Managing rolling billing cycles, statement snapshots, dynamic 15-day due date calculations, reward point redemption credits, and previous-cycle versus ongoing-cycle liabilities.
- **Chit Fund Management**: Administering community chit funds with multi-lot member shares, cash/UPI contribution logs, commission cuts, visual wheel-spinner prize draws, and prize payout settlements.
- **Amortized EMI Loans**: Tracking fixed and amortized loans with historical pre-tracked installment records, occurrence scheduling, and automated transaction cascade cleanups upon deletion.
- **Pass-Through Money**: Recording money received temporarily from friends or organizations to be forwarded elsewhere, completely excluding it from personal profit and loss metrics.
- **Linked Expense Refunds**: Attaching merchant refunds to original expense transactions to reduce category net expense totals rather than skewing gross income.
- **Integrated Daily Productivity**: An integrated To-Do and Grocery checklist system with recurring tasks and priority filtering.

---

## 2. Verified Technology Stack

The project is structured as a TypeScript monorepo using **npm workspaces**:

```
m12_expense_tracker/
├── packages/
│   └── shared/          (@finora/shared)
└── apps/
    ├── api/             (@finora/api)
    └── web/             (@finora/web)
```

### Production Dependency Inventory

#### Backend Services (`@finora/api`)
- **Runtime**: Node.js `v20+` / `v22+` (Node 22 LTS verified)
- **Framework**: Express `^4.21.2`
- **Database Driver & ODM**: Mongoose `^8.10.1` (MongoDB Atlas)
- **Authentication**: JSON Web Tokens (`jsonwebtoken` `^9.0.2`) with cryptographic signing
- **Password Security**: `bcryptjs` `^2.4.3` (12 salt rounds)
- **Security Middleware**: `helmet` `^8.0.0`, `cors` `^2.8.5`, `express-rate-limit` `^7.5.0`
- **Request Parsing**: `cookie-parser` `^1.4.7`, `express.json` (10MB limit), `express.urlencoded`
- **Logging & Diagnostics**: `morgan` `^1.10.0`
- **Email Service**: `nodemailer` `^6.10.0` (SMTP / Nodemailer with verification OTP templates)
- **Data Validation**: `zod` `^3.24.2`
- **Testing & Tooling**: `vitest` `^3.0.5`, `supertest` `^7.0.0`, `mongodb-memory-server` `^10.1.4`, `tsx` `^4.19.2`, TypeScript `^5.7.3`

#### Web Frontend (`@finora/web`)
- **Framework**: Next.js `^14.2.24` (App Router)
- **UI Library**: React `^18.3.1`, React DOM `^18.3.1`
- **Language**: TypeScript `^5.7.3`
- **Styling**: Tailwind CSS `^3.4.17`, `autoprefixer` `^10.4.20`, `postcss` `^8.5.1`
- **Component Primitives**: Radix UI (`@radix-ui/react-dialog`, `@radix-ui/react-alert-dialog`, `@radix-ui/react-select`, `@radix-ui/react-tabs`, `@radix-ui/react-popover`, `@radix-ui/react-checkbox`, `@radix-ui/react-slot`)
- **Icons**: Lucide React (`lucide-react` `^0.474.0`)
- **Animations**: Framer Motion (`framer-motion` `^12.0.5`)
- **Toasts & Feedback**: Sonner (`sonner` `^1.7.4`)
- **Form Handling**: React Hook Form (`react-hook-form` `^7.54.2`), `@hookform/resolvers` `^3.10.0`
- **Charts & Visualization**: Recharts (`recharts` `^2.15.1`)
- **Date Utilities**: `date-fns` `^4.1.0`
- **Themes**: `next-themes` `^0.4.4` (Dark / Light / System modes)

#### Shared Domain Package (`@finora/shared`)
- **Validation**: Zod `^3.24.2`
- **Types**: Canonical TypeScript definitions for all 26 entities, API response envelopes, and financial enums
- **Utilities**: Decimal-safe math functions (`toCents`, `fromCents`, `safeAdd`, `safeSubtract`, `safeMultiply`), formatting, and timezone-aware date calculators (`APP_TIMEZONE = 'Asia/Kolkata'`)

---

## 3. Financial Operating Environment

1. **Standard Financial Currency**: Indian Rupee (`INR`, `₹`). The system supports localization formatting via `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
2. **Standard Financial Timezone**: `Asia/Kolkata` (IST, UTC+5:30).
   - Date inputs are stored as UTC timestamps normalized to midday (`12:00:00Z`) or exact transaction moments.
   - Month boundaries for reporting are calculated strictly in `Asia/Kolkata` time to prevent international date drift.
3. **Decimal-Safe Paise Math**: Amounts are converted to integer cents (paise) during addition, subtraction, and multiplication:
   $$\text{cents} = \text{round}(\text{amount} \times 100)$$
   $$\text{result} = \frac{\text{cents}_1 \pm \text{cents}_2}{100}$$

---

## 4. Multi-Tenant Isolation & Ownership Model

Every financial record (Transaction, BankAccount, CreditCard, EmiRule, ChitFund, LendingBorrowing, TodoList) carries an indexed `userId: mongoose.Types.ObjectId` referencing the authenticated user.
- No cross-tenant access is permitted.
- Backend controllers enforce `{ userId: req.user._id }` on every query, aggregation pipeline, update, and deletion.
- Admin users (`role: 'admin'`) have access to system bootstrapping and platform metrics, but personal financial records remain user-scoped.

---

## 5. Dual-Client Architecture Boundaries

The Flutter mobile application will join the ecosystem as a first-class native client. Both Web and Mobile will communicate with the same backend:

```
[ Next.js Web App ]  ──(HTTP / Bearer or Cookie)──┐
                                                  ├──► [ Express API Gateway /api/v1 ] ──► [ MongoDB Atlas ]
[ Flutter Mobile ]   ──(HTTP / Bearer Token)──────┘
```

### Architectural Guardrails:
- **No Duplicate Backend**: Flutter must not require an isolated API service or serverless functions.
- **No Direct Database Access**: Flutter communicates strictly via RESTful HTTPS endpoints.
- **Consistent Business Logic**: Balances, billing statements, and occurrence statuses are computed and returned by the server.
- **Shared Authentication**: Existing user credentials (`email` + `password` or OTP) work identically on both clients.
