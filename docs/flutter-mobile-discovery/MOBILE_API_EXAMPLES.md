# M12 Expense Tracker — Mobile API Examples & Dart Models

This document provides concrete, copy-pasteable Dart models and Dio repository services modeled directly on verified M12 backend contracts.

---

## 1. Standard API Response Envelope (`api_response.dart`)

```dart
class ApiResponse<T> {
  final bool success;
  final T? data;
  final String? message;
  final String? error;
  final String? code;

  ApiResponse({
    required this.success,
    this.data,
    this.message,
    this.error,
    this.code,
  });

  factory ApiResponse.fromJson(
    Map<String, dynamic> json,
    T Function(dynamic json)? fromJsonT,
  ) {
    return ApiResponse<T>(
      success: json['success'] as bool? ?? false,
      data: json['data'] != null && fromJsonT != null
          ? fromJsonT(json['data'])
          : json['data'] as T?,
      message: json['message'] as String?,
      error: json['error'] as String?,
      code: json['code'] as String?,
    );
  }
}
```

---

## 2. Dio Client with Auth Interceptor (`api_client.dart`)

```dart
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiClient {
  final Dio dio;
  final FlutterSecureStorage secureStorage;

  ApiClient({
    required String baseUrl,
    required this.secureStorage,
  }) : dio = Dio(BaseOptions(
          baseUrl: baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 15),
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
        )) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await secureStorage.read(key: 'jwt_token');
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          return handler.next(options);
        },
        onError: (DioException error, handler) async {
          if (error.response?.statusCode == 401) {
            // Invalidate local session on 401 Unauthorized
            await secureStorage.delete(key: 'jwt_token');
            // Trigger app-level auth state change to route to /login
          }
          return handler.next(error);
        },
      ),
    );
  }
}
```

---

## 3. Authentication Models & Repository (`auth_repository.dart`)

```dart
class UserModel {
  final String id;
  final String fullName;
  final String email;
  final String role;
  final Map<String, dynamic> modulePreferences;
  final String? designatedChitFundBankAccountId;

  UserModel({
    required this.id,
    required this.fullName,
    required this.email,
    required this.role,
    required this.modulePreferences,
    this.designatedChitFundBankAccountId,
  });

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: json['_id'] as String,
      fullName: json['fullName'] as String,
      email: json['email'] as String,
      role: json['role'] as String? ?? 'user',
      modulePreferences: json['modulePreferences'] as Map<String, dynamic>? ?? {},
      designatedChitFundBankAccountId: json['designatedChitFundBankAccountId'] as String?,
    );
  }
}

class AuthRepository {
  final Dio _dio;
  final FlutterSecureStorage _storage;

  AuthRepository(this._dio, this._storage);

  Future<UserModel> login(String email, String password) async {
    final response = await _dio.post('/api/v1/auth/login', data: {
      'email': email.trim().toLowerCase(),
      'password': password,
    });

    final envelope = ApiResponse.fromJson(response.data, (data) => data as Map<String, dynamic>);
    if (!envelope.success || envelope.data == null) {
      throw Exception(envelope.error ?? 'Authentication failed');
    }

    final token = envelope.data!['token'] as String;
    final userJson = envelope.data!['user'] as Map<String, dynamic>;

    await _storage.write(key: 'jwt_token', value: token);
    return UserModel.fromJson(userJson);
  }

  Future<void> logout() async {
    try {
      await _dio.post('/api/v1/auth/logout');
    } finally {
      await _storage.delete(key: 'jwt_token');
    }
  }
}
```

---

## 4. Dashboard KPIs Model & Repository (`analytics_repository.dart`)

```dart
class DashboardKpisModel {
  final double personalAvailableBalance;
  final double totalLiquidBankBalance;
  final double personalCashInHand;
  final double monthlyIncome;
  final double monthlyExpense;
  final double creditCardDebt;
  final double borrowingDebt;
  final List<CashFlowTrendPoint> trends;

  DashboardKpisModel({
    required this.personalAvailableBalance,
    required this.totalLiquidBankBalance,
    required this.personalCashInHand,
    required this.monthlyIncome,
    required this.monthlyExpense,
    required this.creditCardDebt,
    required this.borrowingDebt,
    required this.trends,
  });

  factory DashboardKpisModel.fromJson(Map<String, dynamic> json) {
    return DashboardKpisModel(
      personalAvailableBalance: (json['personalAvailableBalance'] as num?)?.toDouble() ?? 0.0,
      totalLiquidBankBalance: (json['totalLiquidBankBalance'] as num?)?.toDouble() ?? 0.0,
      personalCashInHand: (json['personalCashInHand'] as num?)?.toDouble() ?? 0.0,
      monthlyIncome: (json['monthlyIncome'] as num?)?.toDouble() ?? 0.0,
      monthlyExpense: (json['monthlyExpense'] as num?)?.toDouble() ?? 0.0,
      creditCardDebt: (json['creditCardDebt'] as num?)?.toDouble() ?? 0.0,
      borrowingDebt: (json['borrowingDebt'] as num?)?.toDouble() ?? 0.0,
      trends: (json['trends'] as List<dynamic>? ?? [])
          .map((e) => CashFlowTrendPoint.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class CashFlowTrendPoint {
  final String month;
  final double income;
  final double expense;

  CashFlowTrendPoint({required this.month, required this.income, required this.expense});

  factory CashFlowTrendPoint.fromJson(Map<String, dynamic> json) {
    return CashFlowTrendPoint(
      month: json['month'] as String? ?? '',
      income: (json['income'] as num?)?.toDouble() ?? 0.0,
      expense: (json['expense'] as num?)?.toDouble() ?? 0.0,
    );
  }
}
```

---

## 5. Credit Card Repayment Contract (`credit_card_repository.dart`)

```dart
class CreditCardRepaymentRequest {
  final String creditCardId;
  final String bankAccountId;
  final double amount;
  final String paymentDate; // 'YYYY-MM-DD'
  final bool redeemPoints;
  final double pointsValue;

  CreditCardRepaymentRequest({
    required this.creditCardId,
    required this.bankAccountId,
    required this.amount,
    required this.paymentDate,
    this.redeemPoints = false,
    this.pointsValue = 0.0,
  });

  Map<String, dynamic> toJson() => {
        'creditCardId': creditCardId,
        'bankAccountId': bankAccountId,
        'amount': amount,
        'paymentDate': paymentDate,
        'redeemPoints': redeemPoints,
        'pointsValue': pointsValue,
      };
}

class CreditCardRepository {
  final Dio _dio;
  CreditCardRepository(this._dio);

  Future<void> executeRepayment(CreditCardRepaymentRequest request) async {
    final response = await _dio.post(
      '/api/v1/credit-cards/repayment',
      data: request.toJson(),
    );

    final envelope = ApiResponse.fromJson(response.data, null);
    if (!envelope.success) {
      throw Exception(envelope.error ?? 'Failed to execute credit card repayment');
    }
  }
}
```

---

## 6. To-Do & Grocery Immediate Synchronization (`todo_repository.dart`)

```dart
class TodoTaskModel {
  final String id;
  final String listId;
  final String title;
  final bool isCompleted;
  final String priority;
  final DateTime? dueDate;
  final String recurrence;

  TodoTaskModel({
    required this.id,
    required this.listId,
    required this.title,
    required this.isCompleted,
    required this.priority,
    this.dueDate,
    required this.recurrence,
  });

  factory TodoTaskModel.fromJson(Map<String, dynamic> json) {
    return TodoTaskModel(
      id: json['_id'] as String,
      listId: json['listId'] as String,
      title: json['title'] as String,
      isCompleted: json['isCompleted'] as bool? ?? false,
      priority: json['priority'] as String? ?? 'medium',
      dueDate: json['dueDate'] != null ? DateTime.parse(json['dueDate'] as String) : null,
      recurrence: json['recurrence'] as String? ?? 'none',
    );
  }
}

class TodoRepository {
  final Dio _dio;
  TodoRepository(this._dio);

  Future<TodoTaskModel> createTask({
    required String listId,
    required String title,
    String priority = 'medium',
    String? dueDate,
  }) async {
    final response = await _dio.post('/api/v1/todo/tasks', data: {
      'listId': listId,
      'title': title.trim(),
      'priority': priority,
      if (dueDate != null) 'dueDate': dueDate,
    });

    final envelope = ApiResponse.fromJson(
      response.data,
      (data) => TodoTaskModel.fromJson(data as Map<String, dynamic>),
    );

    if (!envelope.success || envelope.data == null) {
      throw Exception(envelope.error ?? 'Failed to create task');
    }

    return envelope.data!;
  }

  Future<bool> toggleTaskCompletion(String taskId) async {
    final response = await _dio.patch('/api/v1/todo/tasks/$taskId/toggle');
    final envelope = ApiResponse.fromJson(
      response.data,
      (data) => data['isCompleted'] as bool,
    );
    return envelope.data ?? false;
  }
}
```
