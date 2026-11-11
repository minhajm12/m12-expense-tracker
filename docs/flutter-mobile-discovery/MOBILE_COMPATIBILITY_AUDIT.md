# M12 Expense Tracker — Mobile Compatibility Audit & Gap Analysis

## 1. Executive Compatibility Verdict

**Readiness Status: GREEN (Ready for Direct Integration)**

The M12 Expense Tracker backend is remarkably well-architected for multi-client consumption. Key native requirements (Bearer authentication, permissive CORS, uniform JSON envelopes, and decimal-safe domain calculations) are already implemented in the production codebase.

---

## 2. Detailed Technical Gap & Compatibility Matrix

| Category | Finding & Web Behavior | Flutter Mobile Consideration | Severity | Recommended Solution / Action | Backend Change Required? |
|---|---|---|---|---|---|
| **Auth & Sessions** | Web relies on HTTP-only cookie `finora_auth`, but login endpoint also returns `{ token }`. | Flutter stores JWT in `FlutterSecureStorage` and sends `Authorization: Bearer <token>`. | **None (Compatible)** | Use Dio interceptor to attach Bearer header on every outgoing call. | **No** |
| **CORS Policy** | Backend allows configured web origin or origins with no Origin header. | Native Android/iOS apps emit no `Origin` header. | **None (Compatible)** | Backend already permits non-origin requests in `apps/api/src/app.ts`. | **No** |
| **Date & Timezone** | Web dates standardized to `Asia/Kolkata` (IST, UTC+5:30). Date-only inputs use midday `12:00:00Z`. | Mobile devices may reside in different device timezones while tracking Indian accounts. | **Medium** | Ensure Flutter client parses date inputs using timezone-aware utilities matching `packages/shared/src/utils/date.ts`. | **No** |
| **CSV Export** | `GET /api/v1/reports/export-csv` streams raw text with `Content-Disposition: attachment`. | Mobile browsers don't have a desktop "Downloads" folder. | **Low** | Flutter uses Dio to save the string into application cache via `path_provider`, then opens native share sheet using `share_plus`. | **No** |
| **Wheel Spinner** | Chit fund lottery wheel uses HTML5 Canvas `<canvas>` on the web. | Canvas code cannot be copied directly to Flutter. | **Medium** | Build a native Flutter `CustomPainter` widget driven by an `AnimationController` for smooth 60fps/120fps hardware rendering. | **No** |
| **Biometric Auth** | Web uses standard email and password input. | Mobile users expect FaceID or Fingerprint quick-unlock. | **Low (Enhancement)**| Integrate `local_auth` package to protect stored JWT tokens with biometric prompt before launching app. | **No** |
| **Push Notifications**| Alerts currently dispatched via email (`nodemailer`). | Mobile users expect push alerts for upcoming card due dates and EMI payments. | **Low (Future)** | Firebase Cloud Messaging (FCM) can be added in a future enhancement phase without breaking existing APIs. | **No (Optional)** |

---

## 3. Recommended Backward-Compatible Client Patterns

### A. CSV Share Sheet Pattern (Flutter)
```dart
Future<void> exportAndShareFinancialCsv(String monthYear) async {
  final dio = ref.read(apiClientProvider);
  final response = await dio.get<String>(
    '/api/v1/reports/export-csv',
    queryParameters: {'period': monthYear},
  );

  final tempDir = await getTemporaryDirectory();
  final file = File('${tempDir.path}/Finora_Statement_$monthYear.csv');
  await file.writeAsString(response.data ?? '');

  await Share.shareXFiles([XFile(file.path)], text: 'M12 Expense Tracker Financial Report - $monthYear');
}
```

### B. Network Connectivity & Error Handling
Mobile apps must handle network drops gracefully:
1. Wrap Dio requests in an interceptor checking for `DioExceptionType.connectionError` and `connectionTimeout`.
2. Display a non-intrusive floating `SnackBar` ("You are currently offline. Check your internet connection.") rather than crashing or showing raw stack traces.
3. Keep the last-fetched Riverpod state active in memory so users can view previously loaded accounts while offline.
