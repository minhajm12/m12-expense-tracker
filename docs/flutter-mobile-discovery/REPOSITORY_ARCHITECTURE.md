# M12 Expense Tracker — Repository Architecture & Codebase Map

## 1. Monorepo Organization

The project is structured as a modular TypeScript monorepo governed by **npm workspaces**.

```
Expense Tracker/
├── package.json              # Root scripts, workspace definitions, concurrently
├── packages/
│   └── shared/               # Shared types, Zod schemas, financial & date utils
└── apps/
    ├── api/                  # Express REST API, Mongoose models, financial domain services
    └── web/                  # Next.js 14 App Router, Tailwind CSS, shadcn/ui components
```

### Root Package Scripts
- `npm run dev`: Runs `@finora/api` (via `tsx watch`) and `@finora/web` (via `next dev`) concurrently.
- `npm run build`: Compiles `@finora/shared` (via `tsc`), `@finora/api` (via `tsc`), and `@finora/web` (via `next build`).
- `npm run typecheck`: Validates TypeScript strict typing across all three workspaces.
- `npm test`: Runs Vitest test suites in `@finora/api`.

---

## 2. Shared Domain Package (`packages/shared`)

The shared library ensures zero divergence in domain definitions, validation rules, and mathematical rounding between backend and frontend.

```
packages/shared/
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts              # Master re-export of all constants, schemas, types, utils
    ├── constants/
    │   └── financial.ts      # Financial transaction types, account categories, statuses
    ├── schemas/
    │   └── index.ts          # Zod validation schemas for all requests and forms
    ├── types/
    │   └── index.ts          # Canonical TypeScript interfaces for all 26 entities
    └── utils/
        ├── date.ts           # Timezone-aware date parsing (Asia/Kolkata), cycle boundaries
        └── financial.ts      # Decimal-safe paise arithmetic (safeAdd, safeSubtract, toCents)
```

### Key Shared Utilities
- **`date.ts`**: Provides `parseDateInput`, `formatDateToInput`, `getLocalDateParts`, and month boundary calculators strictly pinned to `'Asia/Kolkata'`.
- **`financial.ts`**: Implements `safeAdd`, `safeSubtract`, `safeMultiply`, `toCents`, `fromCents`, `formatCurrency`, and `maskIdentifier`.

---

## 3. Backend Architecture (`apps/api`)

The backend is built as a modular Express application following the **Controller-Service-Repository (Mongoose Model)** architectural pattern.

```
apps/api/
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── src/
    ├── app.ts                # Express application factory, middleware, route mounting
    ├── index.ts              # Server startup, MongoDB Atlas connection, graceful shutdown
    ├── config/
    │   ├── db.ts             # Mongoose connection pooling and error listeners
    │   └── env.ts            # Validated environment variables (Zod-parsed)
    ├── middleware/
    │   ├── async-handler.ts  # Promise wrapper catching unhandled exceptions
    │   ├── auth.ts           # Authenticate middleware (Bearer token & Cookie)
    │   ├── db-connection.ts  # Guard ensuring active database state before queries
    │   ├── error-handler.ts  # Global error format normalizer
    │   ├── not-found.ts      # 404 handler for unmatched routes
    │   ├── performance.ts    # Request latency tracking & diagnostics
    │   └── rate-limiter.ts   # IP-based brute-force & API protection
    ├── models/               # 26 Mongoose Models (Schemas, indexes, virtuals)
    ├── routes/               # 19 Route files mounting REST endpoints
    ├── controllers/          # 18 Controllers handling request validation & responses
    ├── services/             # Core business logic & financial calculation engines
    │   ├── analytics.ts      # KPI aggregation, rolling trends, method breakdowns
    │   ├── budget.ts         # Budget spending calculations & alerts
    │   ├── credit-card-cycle.ts # Statement snapshots, 15-day due date, cycle dates
    │   ├── email.ts          # Verification OTP & password reset email delivery
    │   ├── emi-schedule.ts   # Installment forecasting, cascade cleanup, backfill
    │   ├── financial.ts      # Cash summaries, transfers, repayments, chit balances
    │   ├── investment-service.ts # Investment pools & dividend allocations
    │   ├── refund.ts         # Linked refund limits, context checks, reconciliation
    │   └── reports.ts        # Monthly reports, CSV exports, category breakdowns
    ├── utils/
    │   ├── api-response.ts   # Standardized JSON response helpers (sendSuccess, sendError)
    │   └── token.ts          # JWT signing, verification, and cookie serialization
    └── __tests__/            # Automated Vitest integration test suites
```

---

## 4. Frontend Web Architecture (`apps/web`)

The web client is built with Next.js 14 App Router, employing server-side rendering, client-side interactivity, and optimistic state updates.

```
apps/web/
├── package.json
├── next.config.mjs           # Next.js configuration, rewrites, headers
├── tailwind.config.ts        # Custom M12 design system tokens (black/white/gray/red/green)
└── src/
    ├── app/                  # 32 Next.js App Router Page directories
    ├── components/
    │   ├── ui/               # shadcn/ui primitives (button, dialog, card, tabs, input)
    │   ├── layout/           # Sidebar, Header, Breadcrumbs, UserNav, LogoutDialog
    │   ├── dashboard/        # KPI summary cards, balance charts, recent activity
    │   ├── transactions/     # Transaction table, add/edit dialog, filters, refund modal
    │   ├── accounts/         # Bank account cards, cash-in-hand adjuster, transfer dialog
    │   ├── credit-cards/     # Card cards, cycle groups, statement table, repayment modal
    │   ├── emi/              # Loan cards, installment schedule, historical indicators
    │   ├── chit-fund/        # Member table, collection logger, wheel spinner canvas
    │   ├── lending-borrowing/# Person cards, repayment modal, balance trackers
    │   ├── pass-through/     # Incoming/outgoing tabs, sender/receiver dialogs
    │   ├── todo/             # List drawer, task cards, inline task creator, reordering
    │   └── settings/         # Profile form, module toggles, category manager, resets
    └── lib/
        ├── api/              # Frontend API client and resource fetchers
        ├── auth-context.tsx  # React context managing authentication session & user state
        ├── cached-fetch.ts   # In-memory deduplicating data fetcher with SWR semantics
        └── utils.ts          # Classname merger (cn), formatting, and client helpers
```

---

## 5. Architectural Communication Flow

```mermaid
sequenceDiagram
    participant Client as Web / Flutter Client
    participant Gateway as Express Gateway (app.ts)
    participant Auth as Authenticate Middleware
    participant Controller as Domain Controller
    participant Service as Financial Service Engine
    participant DB as MongoDB Atlas

    Client->>Gateway: POST /api/v1/credit-cards/repayment [Bearer Token]
    Gateway->>Auth: Verify JWT & fetch User session
    Auth-->>Gateway: req.user attached
    Gateway->>Controller: executeRepayment(req, res)
    Controller->>Service: executeCreditCardRepayment(params)
    Service->>DB: Fetch Card & BankAccount
    Service->>Service: safeSubtract(BankBalance, RepayAmount)
    Service->>Service: safeSubtract(CardOutstanding, RepayAmount)
    Service->>DB: Atomic Update (Bank balance, Card outstanding)
    Service->>DB: Create Transaction (type: 'transfer' / debt payment)
    Service-->>Controller: Updated entities & ledger record
    Controller-->>Client: HTTP 200 { success: true, data: {...} }
```
