# M12 Expense Tracker — Authentication, Security & Session Architecture

## 1. Authentication Architecture Audit

The authentication system is implemented in `@finora/api/src/controllers/auth.ts` and `@finora/api/src/middleware/auth.ts`.

### Cryptographic Token Mechanics
- **Token Type**: JSON Web Token (JWT), HS256 algorithm.
- **Payload Claims**:
  ```json
  {
    "userId": "6724a1b8c2e9...",
    "role": "user",
    "tokenVersion": 0,
    "iat": 1730761200,
    "exp": 1731366000
  }
  ```
- **Token Lifespan**: 7 days (`7d`).
- **Token Invalidation Pattern**: The `User` model stores a numeric `tokenVersion`. When a user logs out (`POST /api/v1/auth/logout`) or rotates their password, the server increments `tokenVersion += 1`. Any token issued with an older version is immediately rejected on subsequent requests, enabling instantaneous server-side session revocation.

---

## 2. Flutter Native Mobile Compatibility Assessment

A critical objective of this audit was to determine whether the existing authentication system can support native Flutter mobile clients without requiring backend changes.

### Verified Findings: **100% Natively Compatible**

1. **Dual Token Delivery**:
   Upon successful authentication (`/api/v1/auth/login`, `/api/v1/auth/register`, `/api/v1/auth/verify-otp`), the backend:
   - Sets an HTTP-only cookie (`finora_auth` or `finora_token`) for web browsers.
   - **Crucially returns the raw token in the JSON response body**:
     ```json
     {
       "success": true,
       "data": {
         "user": { ... },
         "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
       },
       "message": "Login successful"
     }
     ```
2. **Bearer Header Parsing Priority**:
   In `apps/api/src/middleware/auth.ts`:
   ```typescript
   if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
     token = req.headers.authorization.slice(7).trim();
   } else if (req.cookies?.[AUTH_COOKIE_NAME]) {
     token = req.cookies[AUTH_COOKIE_NAME];
   }
   ```
   The backend **checks the `Authorization: Bearer <token>` header first** before looking for browser cookies.
3. **CORS Mobile Exemption**:
   In `apps/api/src/app.ts`:
   ```typescript
   cors({
     origin: (origin, callback) => {
       // Allow requests with no origin (like mobile apps, curl, postman)
       if (!origin || origin === env.CORS_ORIGIN || origin.includes('localhost')) {
         callback(null, true);
       }
     },
     allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Idempotency-Key']
   })
   ```
   Mobile HTTP requests (which do not emit browser `Origin` headers) are explicitly permitted.

---

## 3. Flutter Secure Storage Blueprint

Flutter clients must store the received JWT securely using hardware-backed keystores:

```
[ Flutter App Login ] ──► POST /api/v1/auth/login
                           │
                           ▼
               Receives { token, user }
                           │
                           ▼
          [ FlutterSecureStorage ]
          ├── Android: Android Keystore + EncryptedSharedPreferences (AES-256)
          └── iOS: Keychain Services (kSecAttrAccessibleAfterFirstUnlock)
```

### Interceptor Flow (Dio)
On every outgoing HTTP request, a Dio interceptor retrieves the stored token from `FlutterSecureStorage` and injects:
```
Authorization: Bearer <token>
```
If an HTTP `401 Unauthorized` response is received, the interceptor wipes the local token and dispatches a navigation event redirecting the user to the `/login` screen.

---

## 4. Multi-Tenant Isolation & Attack Surface Defenses

1. **Brute Force Defense**:
   - `authRateLimiter`: Limits login and registration attempts to 10 requests per 15-minute window per IP.
   - `apiRateLimiter`: Governs general API endpoints with a generous limit of 100 requests per minute per IP.
2. **Password Hashing**:
   - Implemented via `bcryptjs` with 12 salt rounds.
   - Password fields are defined with `select: false` in the Mongoose schema, preventing accidental password exposure in JSON serialization or logs.
3. **OTP Security**:
   - Registration and password reset OTPs are 6-digit numeric codes generated via `crypto.randomInt(100000, 1000000)`.
   - Stored in the database as SHA-256 hashes (`emailVerificationOtpHash`).
   - Expire after exactly 10 minutes.
   - Hard lockout after 5 incorrect validation attempts.
4. **Tenant Isolation**:
   - All Mongoose queries strictly enforce `{ userId: req.user._id }`.
   - Route parameters (e.g. `/accounts/:id`) are queried using `findOne({ _id: req.params.id, userId: req.user._id })`. Even if an attacker knows another user's valid document ID, the database returns `404 Not Found`.
