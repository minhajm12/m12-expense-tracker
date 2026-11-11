# M12 Expense Tracker — Testing & Quality Assurance Strategy

## 1. Testing Hierarchy & Philosophy

To guarantee that the Flutter mobile application maintains the same high degree of financial precision and data integrity as the web client, a four-tiered quality assurance strategy is mandated:

```
        ┌───────────────────────────────────┐
        │   Cross-Platform Dual-Client QA   │  (Web ◄──► Mobile Synchronization)
        ├───────────────────────────────────┤
        │    Financial Regression Tests     │  (Paise Math & Balance Invariants)
        ├───────────────────────────────────┤
        │      Integration & Widget Tests   │  (Screens, Bottom Sheets, Dio)
        ├───────────────────────────────────┤
        │        Dart Unit Tests            │  (Models, Parsers, Formatters)
        └───────────────────────────────────┘
```

---

## 2. Authentication Test Matrix

| Test Case | Procedure | Expected Outcome |
|---|---|---|
| **Existing User Sign-In** | Enter verified credentials of existing web user. | Login succeeds, JWT stored securely in `FlutterSecureStorage`, redirected to `/`. |
| **Invalid Password Attempt** | Submit incorrect password 3 times. | Returns HTTP 400/401 with standard error message: "Invalid email or password". |
| **Session Invalidation** | Log out from Web application (which increments `tokenVersion`). Send request from Mobile. | Mobile receives `401 Unauthorized`, clears local token, and redirects to `/login`. |
| **Cold App Restart** | Log in, terminate app process, relaunch app. | GoRouter reads valid token from `FlutterSecureStorage` and immediately opens Dashboard without flashing login screen. |
| **Brute Force Defense** | Trigger 11 rapid login attempts within 1 minute. | Backend responds with HTTP 429 Too Many Requests ("Too many authentication attempts"). |

---

## 3. Cross-Platform Data Synchronization Matrix

| Scenario | Action on Client A | Verification on Client B |
|---|---|---|
| **Live Ledger Sync** | Create an expense transaction for ₹450 on Flutter mobile. | Open `/transactions` on Next.js Web: new ₹450 expense appears immediately. Dashboard balance decreases by exactly ₹450. |
| **Credit Card Repayment** | Execute ₹5,000 card repayment with ₹200 reward points on Web. | Pull to refresh Credit Cards on Mobile: Outstanding decreases by ₹5,200; source Bank account balance decreases by ₹5,000. |
| **EMI Cascade Cleanup** | Delete an ongoing EMI loan from Mobile. | Open Web Transactions: All historical pre-tracked installment records owned by that EMI are vanished from the ledger. |
| **Chit Fund Wheel Draw** | Execute monthly lot spinner draw on Mobile and confirm winner. | Refresh Chit Fund on Web: Cycle winner is locked, prize payout record is created, and remaining eligible member count decrements by 1. |
| **To-Do Grocery Item Check**| Check off 3 items in a grocery checklist on Mobile. | Web checklist immediately displays items as completed; progress bar updates. |

---

## 4. Financial Calculation & Accounting Invariant Tests

Automated tests must assert that mobile computations yield exact parity with backend services:

1. **Paise Decimal Safety**:
   - Assert: Adding `₹0.10` and `₹0.20` yields `₹0.30`, never `₹0.30000000000000004`.
   - Implement unit test validating `safeAdd` and `safeSubtract` matching `@finora/shared`.
2. **Linked Refund Cap Guard**:
   - Assert: If original expense was ₹1,000 and ₹600 was previously refunded, an attempt to attach a ₹500 refund is rejected with HTTP 400.
3. **Credit Card 15-Day Derivation**:
   - Assert: Card closing day `20` in October (31 days) results in due date `Nov 04` / `Nov 05`.
   - Assert: Card closing day `28` in February results in due date `Mar 15`.
4. **Chit Fund Isolation**:
   - Assert: Depositing ₹20,000 of chit collections into the designated bank increases the bank balance by ₹20,000, increases `heldInBank` by ₹20,000, and leaves `personalAvailableBalance` unchanged.
5. **Pass-Through Neutrality**:
   - Assert: Receiving ₹10,000 pass-through money and forwarding ₹10,000 pass-through money leaves Monthly Net Income and Monthly Net Expense unchanged at ₹0.00.

---

## 5. Mobile-Specific Quality & Ergonomics Checklist

- [ ] **Keyboard Avoidance**: Forms inside modal bottom sheets must adjust padding dynamically when the on-screen keyboard appears (`MediaQuery.of(context).viewInsets.bottom`).
- [ ] **Tabular Numerical Figures**: All monetary amounts in lists and cards must render with monospace numbers to eliminate visual jitter.
- [ ] **Offline Handling**: Switching device to Airplane Mode triggers friendly banner notification without unhandled Dio crashes.
- [ ] **Haptic Feedback**: Meaningful tactile feedback on task checkbox toggles, wheel spinner stops, and transaction deletions.
- [ ] **Safe Area Compliance**: Proper insets around iPhone notch / Dynamic Island and Android system gesture navigation bars.
