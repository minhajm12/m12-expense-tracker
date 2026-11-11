# M12 Expense Tracker — Flutter Technical Architecture Recommendation

## 1. Architectural Philosophy: Feature-First Clean Architecture

For a maintainable, enterprise-ready mobile app that mirrors the existing backend, we recommend **Feature-First Clean Architecture** with **Riverpod 2.x**.

```
┌────────────────────────────────────────────────────────┐
│                   Presentation Layer                   │
│         (Screens, Widgets, Bottom Sheets)              │
└───────────────────────────▲────────────────────────────┘
                            │ (watches / reads)
┌───────────────────────────┴────────────────────────────┐
│                    Controller Layer                    │
│     (Riverpod AsyncNotifier / StateNotifierProvider)   │
└───────────────────────────▲────────────────────────────┘
                            │ (invokes)
┌───────────────────────────┴────────────────────────────┐
│                    Repository Layer                    │
│          (TransactionRepository, AuthRepository)       │
└───────────────────────────▲────────────────────────────┘
                            │ (executes HTTP)
┌───────────────────────────┴────────────────────────────┐
│                   Data / Network Layer                 │
│         (Dio Client, Interceptors, SecureStorage)      │
└────────────────────────────────────────────────────────┘
```

---

## 2. Recommended Package Dependencies (`pubspec.yaml`)

| Package | Version | Purpose & Rationale |
|---|---|---|
| `flutter_riverpod` | `^2.6.1` | Compile-time safe, reactive state management without BuildContext dependency. |
| `riverpod_annotation`| `^2.6.1` | Clean code-generation syntax for providers and family queries. |
| `dio` | `^5.7.0` | Feature-rich HTTP client supporting interceptors, global headers, and timeout handling. |
| `flutter_secure_storage` | `^9.2.2` | Encrypted hardware-backed storage for JWT token persistence. |
| `go_router` | `^14.6.2` | Declarative routing with deep linking support and route guard authentication redirects. |
| `freezed_annotation` | `^2.4.4` | Data model immutability, `copyWith`, and pattern matching. |
| `json_annotation` | `^4.9.0` | Automatic JSON serialization mapping directly to backend contracts. |
| `fl_chart` | `^0.70.1` | Highly customizable, hardware-accelerated charting for cash flow trends and spend breakdowns. |
| `intl` | `^0.20.1` | Currency (`INR`), number, and timezone-aware date formatting. |
| `google_fonts` | `^6.2.1` | Standardized typography matching web design (`Inter`). |

---

## 3. Recommended Project Folder Organization

```
finora_mobile/
├── pubspec.yaml
├── analysis_options.yaml
└── lib/
    ├── main.dart             # App entry point, ProviderScope initialization
    ├── app/
    │   ├── app.dart          # MaterialApp.router configuration & theme bindings
    │   └── theme/
    │       ├── app_colors.dart    # Monochrome palette & semantic tokens
    │       ├── app_theme.dart     # Material 3 light and dark theme data
    │       └── app_typography.dart
    ├── core/
    │   ├── constants/        # API endpoints, storage keys, timezones
    │   ├── errors/           # AppFailure, NetworkException, ServerException
    │   ├── network/
    │   │   ├── api_client.dart    # Configured Dio singleton
    │   │   ├── auth_interceptor.dart # Bearer token injection & 401 handling
    │   │   └── error_interceptor.dart
    │   ├── routing/
    │   │   ├── app_router.dart    # GoRouter configuration & route definitions
    │   │   └── route_guards.dart  # Unauthenticated redirect to /login
    │   ├── storage/
    │   │   └── secure_storage_service.dart # Token read/write/clear methods
    │   └── utils/
    │       ├── date_formatter.dart # Asia/Kolkata date handling
    │       ├── currency_formatter.dart # ₹ paise-safe conversions
    │       └── validators.dart     # Input validation rules
    ├── features/             # Feature-first domain modules
    │   ├── auth/
    │   │   ├── data/repositories/auth_repository.dart
    │   │   ├── domain/models/user_model.dart
    │   │   └── presentation/controllers/auth_controller.dart
    │   ├── dashboard/
    │   ├── accounts/
    │   ├── transactions/
    │   ├── categories/
    │   ├── credit_cards/
    │   ├── emi/
    │   ├── chit_fund/
    │   ├── lending_borrowing/
    │   ├── pass_through/
    │   ├── todo/
    │   └── settings/
    └── shared/               # Reusable presentation widgets
        ├── widgets/
        │   ├── app_button.dart
        │   ├── app_text_field.dart
        │   ├── card_container.dart
        │   ├── empty_state_view.dart
        │   ├── error_view.dart
        │   ├── loading_skeleton.dart
        │   └── confirmation_dialog.dart
        └── layouts/
            └── main_scaffold.dart # 4-tab bottom navigation shell
```

---

## 4. State Management & Cache Synchronization Pattern

### The Problem
When a user adds a transaction in mobile, multiple views become stale:
- The Transactions ledger list.
- The Bank Account balance.
- The Dashboard KPIs (Available Balance, Net Expense).
- Category Wise analytics.

### Riverpod Invalidation Solution
Instead of manually mutating nested cache objects, Riverpod allows granular, declarative invalidation:

```dart
class TransactionController extends AsyncNotifier<void> {
  @override
  FutureOr<void> build() {}

  Future<void> createTransaction(TransactionCreateRequest request) async {
    state = const AsyncValue.loading();
    state = await AsyncValue.guard(() async {
      final repository = ref.read(transactionRepositoryProvider);
      await repository.createTransaction(request);

      // Declaratively invalidate all dependent financial providers:
      ref.invalidate(dashboardKpisProvider);
      ref.invalidate(bankAccountsListProvider);
      ref.invalidate(cashSummaryProvider);
      ref.invalidate(transactionsListProvider);
      ref.invalidate(categoryAnalyticsProvider);
    });
  }
}
```
This guarantees 100% data consistency across all views immediately upon returning to any screen.
