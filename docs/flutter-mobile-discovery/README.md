# M12 Expense Tracker — Flutter Mobile Application Discovery & Technical Blueprint

Welcome to the comprehensive technical discovery, functional audit, and mobile architecture blueprint for **M12 Expense Tracker** (Finora).

This documentation suite serves as the single source of truth for engineering a native cross-platform mobile application using **Flutter** (targeting Android & iOS) that seamlessly coexists with the existing Next.js web application, sharing the existing Node.js/Express backend and MongoDB Atlas database.

---

## Executive Summary & System Metrics

An exhaustive, non-destructive audit of the entire `m12_expense_tracker` monorepo was executed. Below are the verified metrics:

| Metric | Verified Count | Notes |
|---|---|---|
| **Frontend Web Routes** | **32 Pages** | Next.js 14 App Router (`apps/web/src/app`) |
| **Backend API Endpoints** | **183 Endpoints** | Across 19 Express router files (`apps/api/src/routes`) |
| **Database Models** | **26 Models** | Mongoose schemas with strict tenant isolation (`apps/api/src/models`) |
| **Functional Modules** | **14 Modules** | Dashboard, Accounts, Cash, Transactions, Income, Expenses, Category-Wise, Credit Cards, EMI, Chit Funds, Lending/Borrowing, Pass-Through, Grocery List, Settings |
| **Financial Accounting Invariants** | **13 Core Rules** | Integer cent math, linked refund deductions, non-expense card repayments, chit fund bank segregation, unified investment contribution aggregation, active expense core calculations |
| **Mobile Auth Compatibility** | **100% Native Ready** | Backend accepts `Authorization: Bearer <token>` in headers & returns JWT in JSON response body |

---

## Master Documentation Index

Click any document below to navigate to its exhaustive specification:

1. [**Project Overview & Technology Stack**](./PROJECT_OVERVIEW.md)
   *Mission, dual-client system philosophy, monorepo workspaces, production runtime environments, and core engineering principles.*

2. [**Repository Architecture & Codebase Map**](./REPOSITORY_ARCHITECTURE.md)
   *Complete directory tree breakdown for `apps/web`, `apps/api`, and `packages/shared`. Explains build workflows, shared schemas, and services.*

3. [**Complete Page, Route & Navigation Inventory**](./ROUTES_AND_NAVIGATION.md)
   *Audit of all 32 Next.js web routes, sidebar navigation trees, header actions, dynamic routes, submenus, and dialog-driven workflows.*

4. [**Module-by-Module Feature Specification**](./FEATURE_SPECIFICATION.md)
   *Deep functional specifications for all 14 modules: Dashboard, Accounts, Cash, Transactions, Income, Expenses, Categories, Credit Cards, EMI, Chit Funds, Lending/Borrowing, Pass-Through, To-Do, and Application Settings.*

5. [**Complete API Endpoint Inventory & Contracts**](./API_REFERENCE.md)
   *Exhaustive catalog of all 183 API endpoints with HTTP methods, route files, controller handlers, parameters, request bodies, and response structures.*

6. [**Database Schema & Entity Relationship Documentation**](./DATABASE_SCHEMA.md)
   *All 26 Mongoose models, schemas, field types, default values, compound indexes, cascades, tenant ownership, and complete Mermaid ER Diagram.*

7. [**Financial Business Logic & Calculation Audit**](./FINANCIAL_BUSINESS_LOGIC.md)
   *Traceable mathematical formulas, IEEE-754 decimal safety via integer cents, double-entry ledger impacts, linked refund reconciliations, and chit fund hold calculations.*

8. [**Authentication, Security & Session Architecture**](./AUTHENTICATION_AND_SECURITY.md)
   *JWT token lifecycle, Bearer header authentication, password hashing, multi-factor OTP flows, CORS policy, and zero-modification mobile compatibility.*

9. [**Flutter Mobile UI/UX Design Blueprint**](./FLUTTER_UI_BLUEPRINT.md)
   *Material 3 design adaptation, M12 monochrome aesthetics, touch interactions, bottom sheets, mobile-first dashboards, and screen-by-screen layouts.*

10. [**Flutter Technical Architecture Recommendation**](./FLUTTER_ARCHITECTURE.md)
    *Feature-first Clean Architecture, StateNotifier / Riverpod state management, Dio HTTP networking with interceptors, FlutterSecureStorage, and GoRouter.*

11. [**Web-to-Mobile Feature Parity Matrix**](./FEATURE_PARITY_MATRIX.md)
    *Master checklist mapping every web feature to its Flutter implementation status, underlying API, and mobile development complexity.*

12. [**Mobile Compatibility Audit & Gap Analysis**](./MOBILE_COMPATIBILITY_AUDIT.md)
    *Evaluation of API contracts, network resilience, offline caching, push notifications, and recommended backward-compatible backend enhancements.*

13. [**Comprehensive Testing & Quality Assurance Strategy**](./TESTING_STRATEGY.md)
    *Cross-client synchronization verification, financial regression testing, unit/widget/integration test matrices, and edge-case validations.*

14. [**Phased Flutter Implementation Roadmap**](./FLUTTER_IMPLEMENTATION_ROADMAP.md)
    *7-stage development plan: Foundation, Authentication, Core Shell, Basic Finance, Advanced Modules, Productivity, and Release QA.*

15. [**Mobile API Examples & Dart Models**](./MOBILE_API_EXAMPLES.md)
    *Ready-to-use Dart data models, Dio client setup, and concrete API service repository implementations based on verified backend contracts.*

---

## Architectural Philosophy: The Dual-Client Model

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        Web["Next.js 14 Web Client<br/>(Tailwind CSS + shadcn/ui)"]
        Flutter["Flutter Cross-Platform App<br/>(Android & iOS)"]
    end

    subgraph API["Backend Services Layer (@finora/api)"]
        Express["Express.js 4.21 API Gateway<br/>(Port 5000 /api/v1)"]
        AuthMiddleware["JWT Auth Middleware<br/>(Bearer Token & Cookie fallback)"]
        Services["Domain Services Engine<br/>(financial, credit-card-cycle, emi, chit-fund, reports)"]
    end

    subgraph Shared["Shared Domain (@finora/shared)"]
        Schemas["Zod Validation Schemas"]
        Types["TypeScript Interfaces"]
        FinancialUtils["Integer-Cent Paise Math & Dates"]
    end

    subgraph Storage["Persistence Layer"]
        Mongo[("MongoDB Atlas Database<br/>(26 Collections)")]
    end

    Web -->|HTTP / Cookies / Bearer| Express
    Flutter -->|HTTP / Bearer Token| Express
    Express --> AuthMiddleware
    AuthMiddleware --> Services
    Express -.-> Schemas
    Express -.-> FinancialUtils
    Web -.-> Schemas
    Services --> Mongo
```

### Core Architecture Invariants:
1. **Single Source of Truth**: The existing MongoDB Atlas database (`finora`) remains the sole database. No secondary database or isolated mobile collections shall be created.
2. **Unified API Gateway**: Both Web and Mobile consume the exact same `/api/v1/*` endpoints.
3. **Identical Financial Logic**: All balances, interest schedules, statement snapshots, and ledger mutations are computed on the backend using decimal-safe integer cent arithmetic.
4. **Independent Client Lifecycles**: Web users can update a ledger transaction while a mobile user simultaneously creates an EMI payment; MongoDB atomic operators (`$inc`, `$set`, `$pull`) guarantee ledger consistency.

---

## Recent Application Upgrades & Mobile Parity Directives

1. **Standalone Grocery List Conversion (`/grocery-list`)**:
   - Replaced general to-do / habit tracking with a clean, dedicated Grocery List.
   - Dedicated endpoints: `GET /api/v1/todo/grocery`, `POST /api/v1/todo/grocery/items`, `PATCH /api/v1/todo/grocery/items/:id/toggle`, `DELETE /api/v1/todo/grocery/items/:id`, `DELETE /api/v1/todo/grocery/clear`.
   - Items persist across sessions; purchased items receive strikethrough styling and remain in the list until cleared via Clear All confirmation dialog.
   - Web route `/todo` permanently redirects to `/grocery-list`.

2. **Active Expense Category Tracking & Actual Expense Reporting**:
   - Mirrors the Income active category configuration pattern (`user.preferences.expenseCategories`).
   - Configured via `GET/PUT /api/v1/reports/expense-categories`.
   - Main Expenses page features an "Actual Expense" KPI card and dedicated summary section aggregating monthly spending across configured active categories.
   - Active categories with ₹0 spend in the selected month remain visible showing ₹0.00.
   - Linked refunds are deducted; non-expense transfers, credit card debt repayments, and pass-through funds are strictly excluded.

3. **Unified Investment Total Contributed Calculation**:
   - Both historical installments (`totalHistoricalContributed`) and in-app paid contributions (`totalActualContributed`) are summed consistently (`totalContributionsInvested`).
   - Guarantees 100% parity between the main Investments listing cards and individual investment details pages.

