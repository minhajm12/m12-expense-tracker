# M12 Expense Tracker — Complete Page, Route & Navigation Inventory

## 1. Complete Web Route Inventory (32 Routes)

The web frontend implements exactly **32 distinct page routes** inside `apps/web/src/app`. Every route is audited below:

| Route URL | Page Name | Parent Navigation | Purpose | Important Features | Primary APIs Used |
|---|---|---|---|---|---|
| `/` | Dashboard | Main Navigation | Financial overview & executive cockpit | Net worth, liquid bank, cash-in-hand, credit debt, borrowing debt, 6-month trend chart, recent activity, quick To-Do preview | `GET /api/v1/analytics/dashboard`<br/>`GET /api/v1/accounts/total-cash`<br/>`GET /api/v1/todo/summary` |
| `/login` | Sign In | Public Auth | User authentication | Email/password login, redirect to target route, password toggle | `POST /api/v1/auth/login` |
| `/register` | Registration | Public Auth | Account creation | Name, email, password, initial tenant setup, verification notice | `POST /api/v1/auth/register` |
| `/forgot-password` | Forgot Password | Public Auth | Password recovery initiation | Email entry, 6-digit OTP dispatch | `POST /api/v1/auth/forgot-password` |
| `/reset-password` | Reset Password | Public Auth | OTP verification & new password | OTP entry, new password confirmation, token exchange | `POST /api/v1/auth/verify-reset-otp`<br/>`POST /api/v1/auth/reset-password` |
| `/accounts` | Accounts & Cash | Main Navigation | Liquidity management | Bank cards list, cash-in-hand card, manual cash balance adjust, bank transfer modal | `GET /api/v1/accounts`<br/>`GET /api/v1/accounts/total-cash`<br/>`POST /api/v1/accounts/cash-in-hand/adjust`<br/>`POST /api/v1/transactions/transfer` |
| `/transactions` | Transactions Ledger | Income & Expense | Full unified ledger | Paginated transactions table, date filters, search, add/edit/delete, category filter, linked refund viewer | `GET /api/v1/transactions`<br/>`POST /api/v1/transactions`<br/>`PATCH /api/v1/transactions/:id`<br/>`DELETE /api/v1/transactions/:id` |
| `/expenses` | Expenses Analysis | Income & Expense | Expense-focused tracking | Net expense breakdown, linked refund offsets, category aggregations | `GET /api/v1/reports/expenses-summary`<br/>`GET /api/v1/transactions?type=expense` |
| `/income` | Income Analysis | Income & Expense | Income-focused tracking | Source breakdown, monthly aggregates, salary/business logs | `GET /api/v1/reports/income-summary`<br/>`GET /api/v1/transactions?type=income` |
| `/category-wise` | Category Wise | Income & Expense | Category aggregate statistics | All-time totals, transaction counts per category, expense/income tabs | `GET /api/v1/categories/analytics` |
| `/category-wise/[id]` | Category Detail | Category Wise | Deep drilldown for single category | Category all-time transactions, refund reconciliation, average spend | `GET /api/v1/categories/:id/details`<br/>`GET /api/v1/categories/:id/transactions` |
| `/pass-through` | Pass-Through Money | Income & Expense | Neutral funds management | Incoming/outgoing tabs, sender/receiver tracking, exclusion from P&L | `GET /api/v1/pass-through`<br/>`POST /api/v1/pass-through`<br/>`POST /api/v1/pass-through/:id/send` |
| `/credit-cards` | Credit Cards Overview | Main Navigation | Revolving debt management | Total credit limit, total debt, card summary cards, cycle dates, quick repayment modal | `GET /api/v1/credit-cards`<br/>`POST /api/v1/credit-cards`<br/>`POST /api/v1/credit-cards/repayment` |
| `/credit-cards/[id]` | Credit Card Details | Credit Cards | Single card cycle & statements | Ongoing cycle spend, closed cycle statement, statement snapshots tab, repayment history | `GET /api/v1/credit-cards/:id/details`<br/>`GET /api/v1/credit-cards/:id/statements`<br/>`DELETE /api/v1/credit-cards/:id` |
| `/emi` | EMI Management | Main Navigation | Fixed installment loan tracking | Active vs completed loans, upcoming installment forecast, historical backfill trigger | `GET /api/v1/emi`<br/>`POST /api/v1/emi`<br/>`POST /api/v1/emi/:id/pay`<br/>`DELETE /api/v1/emi/:id` |
| `/emi/[id]` | EMI Details | EMI Management | Single loan amortization & history | Installment schedule, historical pre-tracked indicators, occurrence status toggles | `GET /api/v1/emi/:id`<br/>`GET /api/v1/emi/:id/installments` |
| `/chit-fund` | Chit Fund | Main Navigation | Community chit administration | Member shares, monthly collection tracker, wheel spinner lot drawer, prize payouts | `GET /api/v1/chit-funds`<br/>`GET /api/v1/chit-funds/:id/summary`<br/>`POST /api/v1/chit-funds/:id/collections`<br/>`POST /api/v1/chit-funds/:id/payouts` |
| `/lending-borrowing` | Lending & Borrowing | Main Navigation | Person-to-person debt | Net lending vs borrowing balance, person cards, partial repayment modal | `GET /api/v1/lending-borrowing/summary`<br/>`GET /api/v1/lending-borrowing`<br/>`POST /api/v1/lending-borrowing/:id/repayments` |
| `/budgets` | Budgets | Main Navigation | Monthly category spending caps | Category budget limits, actual progress bars, overspend alerts | `GET /api/v1/budgets`<br/>`POST /api/v1/budgets`<br/>`PUT /api/v1/budgets/:id` |
| `/recurring` | Recurring Rules | Main Navigation | Automated scheduling | Daily/weekly/monthly transaction templates, skip/execute occurrence | `GET /api/v1/recurring`<br/>`POST /api/v1/recurring`<br/>`POST /api/v1/recurring/:id/execute` |
| `/investments` | Investments | Main Navigation | Asset investment pools | Investment dashboard, asset value, dividends, contribution logs | `GET /api/v1/investments/dashboard`<br/>`GET /api/v1/investments`<br/>`POST /api/v1/investments` |
| `/investments/[id]` | Investment Details | Investments | Single asset performance | Payout records, contribution history, winner settlement | `GET /api/v1/investments/:id`<br/>`POST /api/v1/investments/:id/pay` |
| `/reports` | Reports & Export | Main Navigation | Formal statements & CSV export | Monthly Income/Expense statement, CSV export, tax summaries | `GET /api/v1/reports`<br/>`GET /api/v1/reports/export-csv` |
| `/todo` | To-Do Lists | Main Navigation | Task & grocery management | All lists grid, grocery checklist badges, list creation dialog | `GET /api/v1/todo/lists`<br/>`POST /api/v1/todo/lists`<br/>`GET /api/v1/todo/summary` |
| `/todo/[id]` | To-Do List Detail | To-Do Lists | Task execution inside list | Inline task creator, task completion checkbox, drag-and-drop reorder | `GET /api/v1/todo/lists/:id`<br/>`POST /api/v1/todo/tasks`<br/>`PATCH /api/v1/todo/tasks/:id/toggle` |
| `/todo/my-day` | My Day | To-Do Lists | Tasks focused on current day | Aggregated tasks scheduled or completed today | `GET /api/v1/todo/my-day`<br/>`PATCH /api/v1/todo/tasks/:id/toggle` |
| `/todo/upcoming` | Upcoming Tasks | To-Do Lists | Future scheduled tasks | Tasks due in future days grouped by date | `GET /api/v1/todo/upcoming` |
| `/todo/completed` | Completed Tasks | To-Do Lists | Task archive | Historical completed tasks across all lists | `GET /api/v1/todo/completed` |
| `/settings` | Settings Home | Main Navigation | Profile & system preferences | User profile name, email, password change | `GET /api/v1/auth/me`<br/>`PATCH /api/v1/auth/me`<br/>`POST /api/v1/auth/change-password` |
| `/settings/application`| Application Settings | Settings | Feature configuration | Module toggles, designated chit fund bank, category enable/disable/delete | `GET /api/v1/settings`<br/>`PATCH /api/v1/settings/modules`<br/>`GET /api/v1/categories` |
| `/settings/reset-delete`| Reset & Delete | Settings | Critical data management | Selective module resets (EMI, Chit, Lending), full financial wipe, delete account | `POST /api/v1/settings/reset-transactions`<br/>`POST /api/v1/settings/reset-all-financial-data`<br/>`POST /api/v1/settings/delete-account` |
| `/admin` | Administration | Admin Menu | System administration | Bootstrap status, user management, audit log viewer | `GET /api/v1/admin/bootstrap-status`<br/>`POST /api/v1/admin/bootstrap` |

---

## 2. Navigation Architecture Diagram

```mermaid
graph TD
    Root["App Navigation"]

    subgraph TopPrimary["Primary Navigation"]
        Dash["Dashboard (/)"]
        Accounts["Accounts & Cash (/accounts)"]
    end

    subgraph IncomeExpenseGroup["Income & Expense (Collapsible)"]
        Tx["Transactions (/transactions)"]
        Exp["Expenses (/expenses)"]
        Inc["Income (/income)"]
        CatWise["Category Wise (/category-wise)"]
        Pass["Pass-Through Money (/pass-through)"]
    end

    subgraph SecondaryModules["Feature-Gated Modules"]
        Lend["Lending & Borrowing (/lending-borrowing)"]
        EMI["EMI Management (/emi)"]
        Chit["Chit Fund (/chit-fund)"]
        Inv["Investments (/investments)"]
        CC["Credit Cards (/credit-cards)"]
        Budget["Budgets (/budgets)"]
        Recur["Recurring (/recurring)"]
        Reports["Reports (/reports)"]
        Todo["To-Do & Grocery (/todo)"]
    end

    subgraph SettingsGroup["Settings (Collapsible)"]
        AppSettings["Application Settings (/settings/application)"]
        ResetDelete["Reset & Delete (/settings/reset-delete)"]
    end

    subgraph AdminGroup["Role-Gated (isAdmin)"]
        AdminPanel["Admin Panel (/admin)"]
    end

    Root --> TopPrimary
    Root --> IncomeExpenseGroup
    Root --> SecondaryModules
    Root --> SettingsGroup
    Root --> AdminGroup

    CatWise --> CatDetail["Category Drilldown (/category-wise/:id)"]
    CC --> CCDetail["Card Detail & Cycles (/credit-cards/:id)"]
    EMI --> EMIDetail["Amortization & Schedule (/emi/:id)"]
    Inv --> InvDetail["Investment Detail (/investments/:id)"]
    Todo --> TodoDetail["List Tasks (/todo/:id)"]
    Todo --> MyDay["My Day (/todo/my-day)"]
    Todo --> Upcoming["Upcoming (/todo/upcoming)"]
    Todo --> Completed["Completed (/todo/completed)"]
```

---

## 3. Sidebar Visibility & Feature Settings Dependencies

The sidebar conditionally renders items based on the user's `modulePreferences` stored in their user profile:

- `expenseTrackerEnabled`: Controls the entire `Income & Expense` group (Transactions, Expenses, Income, Category Wise, Pass-Through). Defaults to `true`.
- `lendingEnabled`: Controls `/lending-borrowing`. Defaults to `true`.
- `emiEnabled`: Controls `/emi`. Defaults to `true`.
- `chitFundEnabled`: Controls `/chit-fund`. Defaults to `true`.
- `investmentEnabled`: Controls `/investments`. Defaults to `false` (optional module).
- `creditCardsEnabled`: Controls `/credit-cards`. Defaults to `true`.
- `budgetEnabled`: Controls `/budgets`. Defaults to `true`.
- `recurringEnabled`: Controls `/recurring`. Defaults to `true`.
- **Always Visible**: Dashboard (`/`), Accounts (`/accounts`), Reports (`/reports`), To-Do (`/todo`), and Settings (`/settings/*`).

---

## 4. Header Actions & Global Controls

The application header persists across all authenticated pages:
1. **Global Time-Range Selector**: Standardized Month/Year selector (e.g., `October 2026`) that updates dashboard and report view contexts.
2. **Personal Cash-in-Hand Pill**: Displays immediate physical cash in hand with live synchronization.
3. **User Profile Popover**: Shows user avatar, full name, email, and link to profile settings.
4. **Header Logout Action**: Direct action button triggering the standardized `LogoutDialog` confirmation modal.
