# M12 Expense Tracker — Flutter Mobile UI/UX Design Blueprint

## 1. Design System & Visual Identity

The Flutter application must preserve the sophisticated **M12 monochrome identity** while embracing native **Material 3** touch ergonomics.

### Color Palette Tokens
- **Background (Dark Mode)**: `#09090b` (Deep Obsidian)
- **Surface / Card Background**: `#18181b` (Muted Zinc)
- **Elevated / Modal Surface**: `#27272a` (Elevated Zinc)
- **Primary Text**: `#fafafa` (Bright White)
- **Secondary / Subdued Text**: `#a1a1aa` (Cool Gray)
- **Borders & Dividers**: `#27272a` (Subtle 1px borders)
- **Financial Inflow / Available Credit**: `#22c55e` (Emerald Green)
- **Financial Outflow / Outstanding Debt**: `#ef4444` (Vibrant Red)
- **Warnings & Pending Occurrences**: `#f59e0b` (Warm Amber)
- **Accent Brand Primary**: `#ffffff` (Pure White button fills with `#000000` text)

### Typography
- Primary Font: **Inter** or **SF Pro** (iOS) / **Roboto** (Android).
- Numbers & Monetary Figures: Tabular figures enabled (`fontFeatures: [FontFeature.tabularFigures()]`) to ensure decimal columns align perfectly.

---

## 2. Mobile Navigation Architecture

Because the web sidebar contains 14+ modules, attempting to place everything in a bottom navigation bar would create unusable clutter. We recommend a **4-Tab Bottom Navigation + Hub** pattern:

```
┌────────────────────────────────────────────────────────┐
│                        App Bar                         │
├────────────────────────────────────────────────────────┤
│                                                        │
│                    Active Screen                       │
│                                                        │
│                     (Scrollable)                       │
│                                                        │
│                                           ┌──────────┐ │
│                                           │  (+) FAB │ │
│                                           └──────────┘ │
├────────────┬─────────────┬─────────────┬───────────────┤
│ Dashboard  │  Accounts   │ Ledger (Tx) │   More (Hub)  │
│   (Home)   │  (Wallets)  │ (Activity)  │  (All Modules)│
└────────────┴─────────────┴─────────────┴───────────────┘
```

### Bottom Navigation Tabs:
1. **Dashboard (`/`)**: High-level balance cards, quick liquidity overview, 6-month chart, recent 5 transactions.
2. **Accounts (`/accounts`)**: Bank cards, personal cash in hand, quick transfer between accounts.
3. **Transactions (`/transactions`)**: Full paginated ledger with date filters, search bar, and category filter chips.
4. **Hub (`/more`)**: Elegant grid of cards providing direct access to all remaining modules:
   - Credit Cards
   - EMI Management
   - Chit Fund
   - Lending & Borrowing
   - Category Wise Analytics
   - Pass-Through Money
   - Budgets & Recurring
   - Reports & CSV Export
   - Grocery List (Standalone)
   - Settings & Resets

---

## 3. Screen-by-Screen Flutter Implementation Inventory

| Web Route | Flutter Screen Widget | Layout & Key Components |
|---|---|---|
| `/login` | `LoginScreen` | Monochrome card, email/password inputs, biometric auth trigger (FaceID/Fingerprint), forgot password link. |
| `/register` | `RegisterScreen` | Account form, terms acknowledgement, verification banner. |
| `/forgot-password` | `ForgotPasswordScreen` | Email input, 6-digit OTP dispatch button. |
| `/reset-password` | `ResetPasswordScreen` | 6-box numeric PIN input widget, new password entry. |
| `/` | `DashboardScreen` | Staggered sliver list: Balance Carousel, 6-month Bar/Line chart, Liquidity pills, Recent Transactions sliver, FAB. |
| `/accounts` | `AccountsScreen` | Horizontal Bank Card carousel, Cash In Hand Card with live adjust button, Bank Transfer bottom sheet. |
| `/transactions` | `TransactionsScreen` | Sticky search header, filter chips (Type, Account, Category), paginated transaction list with dismissible swipe actions. |
| `/expenses` | `ExpensesScreen` | Category breakdown pie chart, net expense summary card, Active Categories configuration sheet, dedicated Actual Expense section displaying monthly active category spend, and linked refund disclosure pills. |
| `/income` | `IncomeScreen` | Income source cards, monthly aggregate breakdown, Active Categories configuration sheet. |
| `/investments` | `InvestmentsScreen` | Portfolio summary, asset value cards, unified Total Contributed (historical + actual), commitment progress bar. |
| `/investments/[id]` | `InvestmentDetailScreen` | Single asset amortization, contribution payment timeline, winner settlement. |
| `/category-wise` | `CategoryWiseScreen` | Segmented tab control (`Expense` vs `Income`), all-time spend cards with transaction counts. |
| `/category-wise/[id]` | `CategoryDetailScreen` | Category stats header, infinite scroll transaction ledger filtered to category. |
| `/credit-cards` | `CreditCardsScreen` | Card visual representations (showing limit progress bar, ongoing spend, previous due date). |
| `/credit-cards/[id]` | `CreditCardDetailScreen` | Tabbed view: `Cycles` (Ongoing vs Closed), `Statements` (Snapshots table), `Repayments`. Top-right Delete Card action. |
| `/emi` | `EmiListScreen` | Loan cards showing tenure progress (e.g. 8/24 paid), upcoming payment forecast badge. |
| `/emi/[id]` | `EmiDetailScreen` | Loan amortization summary, timeline list of installments with `Historical` and `Paid` pill indicators. |
| `/chit-fund` | `ChitFundScreen` | Tabbed view: `Overview & Summary`, `Members & Lots`, `Collections`, `Wheel Spinner`, `Payouts`. |
| `/lending-borrowing` | `LendingBorrowingScreen` | Net debt metric header, segmented toggle (`Lent` vs `Borrowed`), person cards with partial repayment triggers. |
| `/pass-through` | `PassThroughScreen` | Dual tabs (`Incoming` vs `Outgoing`), settlement status badges (`Pending` vs `Settled`). |
| `/budgets` | `BudgetsScreen` | Category progress bars showing spent vs limit with warning color transitions (green $\to$ amber $\to$ red). |
| `/recurring` | `RecurringScreen` | Active templates, next execution dates, skip/execute buttons. |
| `/reports` | `ReportsScreen` | Monthly statement generator, category pie chart, native CSV export share sheet. |
| `/grocery-list` | `GroceryListScreen` | Dedicated shopping checklist with immediate state sync, item name & optional quantity inputs, purchased checkbox with strikethrough styling, and Clear All confirmation dialog. |
| `/todo` | Redirect | Legacy route backward-compatibility redirecting to `GroceryListScreen`. |
| `/settings` | `SettingsScreen` | Profile avatar, full name, email, password change modal. |
| `/settings/application` | `ApplicationSettingsScreen`| Switch list tiles for each module toggle, designated chit bank dropdown, category manager. |
| `/settings/reset-delete`| `ResetDeleteScreen` | Critical red-bordered cards for selective resets and account deletion dialog. |

---

## 4. Mobile Interaction Adaptation Guide

| Web Interaction Pattern | Flutter Native Mobile Counterpart |
|---|---|
| Desktop Dialog Modals (`<Dialog>`) | **Modal Bottom Sheets (`showModalBottomSheet`)** with smooth drag handles, backdrop blur, and scrollable form content. |
| Hover States & Tooltips | Long-press tooltips and tactile `HapticFeedback.lightImpact()` feedback on touch down. |
| Table Layouts (e.g. Transactions) | **Structured List Tiles (`ListTile`)** with leading icon/category badge, bold title, subtitle date/account, and trailing colored amount. |
| Desktop Date Pickers | Native `showDatePicker` configured with `'Asia/Kolkata'` midday dates. |
| Click to Delete | **Dismissible List Items (`Dismissible`)** with red swipe-to-delete background and confirmation vibration. |
| Recharts Visualizations | Mobile-optimized **`fl_chart`** widgets with touch tooltips and smooth entrance animations. |
| Full-Page Reloads / Refetch | **`RefreshIndicator` (Pull-to-refresh)** on all list screens. |
