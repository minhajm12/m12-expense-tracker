# M12 Expense Tracker — Phased Flutter Implementation Roadmap

## Overview & Development Philosophy

This roadmap outlines a sequential, risk-mitigated development plan to construct the native Flutter mobile application. The sequence is structured by **dependency prerequisites**, ensuring core networking, authentication, and liquidity primitives are established before building complex revolving credit and communal lot features.

---

## Phase 1: Foundation & Infrastructure

### Objectives
Establish the Flutter repository, base dependencies, monochrome design tokens, networking client, secure storage, and routing shell.

### Deliverables
1. Initialize Flutter project (`flutter create --org com.finora finora_mobile`).
2. Configure `pubspec.yaml` with Riverpod, Dio, FlutterSecureStorage, GoRouter, Freezed, fl_chart.
3. Implement `AppTheme` with M12 dark/light monochrome palette and Inter typography.
4. Build `ApiClient` (Dio singleton) with `AuthInterceptor` (Bearer token injection).
5. Build `SecureStorageService` wrapping `FlutterSecureStorage`.
6. Implement `AppRouter` (GoRouter) with auth redirect guards and 4-tab bottom navigation scaffold.

- **Complexity**: Medium
- **Prerequisites**: None
- **Key Risks**: Platform-specific storage configuration on Android (minSdkVersion 21+).

---

## Phase 2: Authentication & Session Lifecycle

### Objectives
Enable existing M12 users to log in with their current credentials, persist sessions securely, and handle password recovery.

### Deliverables
1. `LoginScreen`: Email and password inputs, form validation, error banners.
2. `RegisterScreen` & `OtpVerificationScreen`: 6-digit numeric input with countdown timer.
3. `ForgotPasswordScreen` & `ResetPasswordScreen`: Password reset via email OTP.
4. Session Persistence: Verify app auto-resumes to Dashboard when a valid token exists.
5. Logout Flow: Revoke session on backend (`tokenVersion += 1`), clear local storage, redirect to `/login`.

- **Complexity**: Medium
- **Prerequisites**: Phase 1
- **Key Risks**: Session desynchronization if token version is incremented externally from the web app.

---

## Phase 3: Core Shell & Liquidity Modules

### Objectives
Deliver the primary executive dashboard, bank accounts management, and cash in hand tracking.

### Deliverables
1. `DashboardScreen`:
   - Personal Available Balance card.
   - Bank Balance vs. Personal Cash split pills.
   - 6-month cash flow chart using `fl_chart`.
   - Recent activity list with status badges.
2. `AccountsScreen`:
   - Horizontal bank card carousel showing masked account numbers.
   - Cash in Hand card with live adjustment modal bottom sheet.
   - Bank-to-Bank Transfer modal sheet with instant balance recalculation.

- **Complexity**: High
- **Prerequisites**: Phase 2
- **Key Risks**: Accidental inclusion of chit fund held money in personal spendable balance.

---

## 4. Phase 4: Core Ledger & Category Analytics

### Objectives
Implement the complete double-entry transaction ledger and multi-year category analytics.

### Deliverables
1. `TransactionsScreen`:
   - Paginated transaction list with pull-to-refresh and infinite scroll.
   - Search bar and filter chips (Type, Account, Category, Date range).
   - Dismissible swipe-to-delete with confirmation vibration.
2. `TransactionFormSheet`:
   - Add/Edit transaction with type selector (`Income`, `Expense`, `Transfer`).
   - Category picker with colored icons.
   - Date picker pinned to UTC midday.
3. `RefundAttachmentSheet`:
   - Select candidate expense and attach linked refund to reduce net spend.
4. `CategoryWiseScreen` & `CategoryDetailScreen`:
   - Dual-tab view (`Expense` vs `Income`) with all-time transaction counts and spend totals.
   - Category drilldown displaying all historical transactions.

- **Complexity**: High
- **Prerequisites**: Phase 3
- **Key Risks**: Floating-point drift during summation; must use integer cent arithmetic.

---

## 5. Phase 5: Advanced Debt & Community Finance

### Objectives
Deliver revolving credit card management, amortized EMI loans, and community chit funds.

### Deliverables
1. `CreditCardsScreen` & `CreditCardDetailScreen`:
   - Card cards showing limit progress bar and current outstanding.
   - Dynamic 15-day due date auto-calculation from statement closing day.
   - Cycle separation: Ongoing cycle spend vs. previous cycle closed statement balance.
   - Card Repayment modal sheet with Reward Point redemption credit calculation.
   - Statement snapshots table and card deletion action.
2. `EmiListScreen` & `EmiDetailScreen`:
   - Amortization schedule with historical pre-tracked indicators.
   - Cascade cleanup on deletion of active EMIs.
3. `ChitFundScreen`:
   - Member roster and lot allocations.
   - Monthly contribution tracker (Cash vs. UPI).
   - Custom Flutter `CustomPainter` wheel spinner for monthly prize draws.
   - Prize payout settlement bottom sheet.

- **Complexity**: Very High
- **Prerequisites**: Phase 4
- **Key Risks**: Complex cycle date calculations across varying month lengths and year boundaries.

---

## 6. Phase 6: Personal Loans, Budgets & Productivity

### Objectives
Implement peer-to-peer lending, pass-through neutral funds, budgets, reports, and the To-Do module.

### Deliverables
1. `LendingBorrowingScreen`: Person-based loan cards with partial repayments.
2. `PassThroughScreen`: Incoming/outgoing funds tracking with zero P&L impact.
3. `BudgetsScreen`: Category spending caps with threshold alert progress bars.
4. `RecurringScreen`: Automated recurring transaction rules and occurrence skip/execute actions.
5. `ReportsScreen`: Monthly P&L statements with native CSV export share intent.
6. `TodoListScreen` & `TodoDetailScreen`:
   - Standard lists and Grocery checklists.
   - Immediate UI update on item creation (no screen reload required).
   - Task reordering, priority tags, and completion checkboxes.
   - Smart views: My Day, Upcoming, Completed.
7. `ApplicationSettingsScreen`: Feature module toggles and category items management.

- **Complexity**: High
- **Prerequisites**: Phase 5
- **Key Risks**: Grocery checklist item synchronization lag if local state isn't updated immediately.

---

## 7. Phase 7: Testing, Hardening & Production Release

### Objectives
Conduct dual-client cross-synchronization audits, financial regression testing, performance profiling, and production app store deployments.

### Deliverables
1. Execute the full testing matrix defined in `TESTING_STRATEGY.md`.
2. Cross-client verification: Perform operations on Web and verify instant accuracy on Mobile, and vice versa.
3. Profile app memory, CPU, and frame rates (targeting constant 60fps/120fps on ProMotion displays).
4. Configure Android ProGuard rules and iOS App Store signing certificates.
5. Deploy to Google Play Internal Testing and Apple TestFlight.

- **Complexity**: Medium
- **Prerequisites**: Phases 1–6
- **Key Risks**: Platform submission reviews (financial app regulatory disclaimers).
