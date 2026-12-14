# PayShield 🛡️
> **Double-Entry Financial Ledger & Idempotent Payment Service**

PayShield is a backend financial transaction engine built with **Node.js, Express, and MySQL 8.0**. It is engineered to enforce strict mathematical accounting invariants, eliminate race conditions, and guarantee idempotent payment execution.

---

## 📌 Current Project Status: Day 11 Milestone

This repository is built and maintained daily. Here is what has been architected and implemented so far:

### ✅ Day 1: Architecture, Double-Entry Design & Schema
- **Mathematical Invariant:** Implemented the fundamental double-entry equation where money cannot be created or destroyed:
  $$\sum \text{Debits} \equiv \sum \text{Credits}$$
- **Relational Data Model:** Created the 5 foundational MySQL tables:
  1. `users` — Customer identity and role access (`CUSTOMER`, `ADMIN`, `AUDITOR`).
  2. `wallets` — Currency-specific account balance containers.
  3. `accounts` — Chart of accounts (`Asset`, `Liability`, `Equity`, `Revenue`, `Expense`).
  4. `transactions` — Atomic financial events with audit timestamps.
  5. `ledger_entries` — Immutable, insert-only records tracking debit and credit legs.
- **Server Foundation:** Express.js application scaffold with security middlewares (`helmet`, `cors`, `morgan`).

### ✅ Day 2: Git Version Control & Engineering Workflow
- **Repository Architecture:** Initialized local Git tracking with `main` branch configuration.
- **Secret & Dependency Isolation:** Configured `.gitignore` rules to protect environment secrets (`.env`) and prevent committing vendor libraries (`node_modules/`).
- **Remote Linking & Upstream Tracking:** Connected local repository to GitHub (`origin`) with permanent branch tracking (`git push -u origin main`).
- **Schema Validation:** Verified and corrected foreign key integrity in migration scripts.

### ✅ Day 3: Data Access Layer (Repository Pattern) & System Seeding
- **Repository Pattern Architecture:** Decoupled raw SQL queries from business logic by introducing dedicated repositories:
  - `user.repository.js` — User creation, ID lookup, email lookup, and paginated listing.
  - `account.repository.js` — Chart of accounts queries for platform reserves and customer wallets.
- **Transaction-Ready Data Layer:** Configured repositories with optional `connection = pool` parameter passing to seamlessly support atomic multi-statement MySQL transactions (`BEGIN ... COMMIT`).
- **Idempotent Database Seeding:** Created `seed.js` with `"seed": "node src/config/seed.js"` to bootstrap foundational platform system accounts (`PLATFORM_CASH_ASSET`, `PLATFORM_FEE_REVENUE`) without duplicating on repeated runs.
- **Data Layer Verification:** Validated end-to-end CRUD operations, parameter binding, and connection pool behavior with live MySQL tests.

### ✅ Day 4: Authentication, Refresh Token Rotation & RBAC Security
- **Password Security:** Implemented salted password hashing with `bcrypt` (12 salt rounds), generic login error messages (anti-enumeration), and forced `CUSTOMER` role assignment on signup (anti-mass-assignment).
- **Dual-Token Architecture:** Short-lived JWT Access Tokens (`15m` via `Authorization: Bearer`) paired with `httpOnly`, `SameSite=Strict` Refresh Tokens (`7d`).
- **Atomic Refresh Token Rotation & Reuse Detection:** Created `002_refresh_tokens.sql` storing SHA-256 token hashes; `/api/auth/refresh` atomically revokes the used token and issues a new one inside a MySQL transaction, revoking all user sessions if token reuse is detected.
- **RBAC & Error Handling:** Built `authenticate` and `authorizeRoles(...roles)` middlewares (`401` vs `403`) plus centralized Express 5 `errorHandler` and `AppError`.
- **Auth Endpoints:** Implemented and verified `/api/auth/register`, `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, `/api/auth/me`, and `/api/auth/audit-check`.

### ✅ Day 5: Double-Entry Ledger Core
- **Database Engine Hardening & Idempotent Migrations:** Upgraded `migrate.js` with `schema_migrations` tracking and multi-statement trigger support, and applied `003_ledger_constraints.sql` adding `CHECK (amount > 0)`, unique `(user_id, currency)` wallet constraint, composite ledger indexes, and append-only `BEFORE UPDATE` / `BEFORE DELETE` immutability triggers.
- **Exact Scaled Integer Money Math:** Built `src/utils/money.js` using exact `BigInt` scaled units ($10^4$) for `DECIMAL(18,4)` to eliminate IEEE-754 floating-point drift (`0.1 + 0.2 === 0.3000`).
- **Ledger Repositories & Service Engine:** Added `wallet.repository.js`, `transaction.repository.js`, `ledgerEntry.repository.js`, `accountRepository.findByIds`, and `ledger.service.js` enforcing normal-balance accounting (`Asset`/`Expense` vs `Liability`/`Equity`/`Revenue`), paired wallet-to-`Liability` account creation, atomic journal posting, and IDOR ownership guards.
- **Ledger API & Trial Balance Audit:** Exposed `/api/ledger/wallets`, `/api/ledger/accounts/system`, `/api/ledger/accounts/:accountId/balance`, `/api/ledger/journal-entries`, `/api/ledger/transactions/:referenceId`, and `/api/ledger/trial-balance` confirming $\sum \text{Debits} \equiv \sum \text{Credits}$.

### ✅ Day 6: Concurrency & Locking Engine
- **Peer-to-Peer Transfer API (`POST /api/transfers`):** Built `transfer.service.js`, `transfer.controller.js`, and `transfer.routes.js` enforcing wallet ownership, active wallet status, matching currency, and strictly positive transfers.
- **Pessimistic Locking (`SELECT ... FOR UPDATE`) & Two-Phase Locking (2PL):** Added `walletRepository.findByIdsForUpdate` and `accountRepository.findByWalletIdsForUpdate` acquiring exclusive row locks in deterministic ascending ID order (`ORDER BY id ASC`) to prevent AB-BA deadlocks.
- **Snapshot-Safe Isolation & Rollbacks:** Scoped transactions to `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` so locked balance checks always read the latest committed `ledger_entries` without stale MVCC snapshots, rolling back cleanly on any failure or insufficient balance.
- **Concurrency Verification:** Stress-tested 25 simultaneous `$10` debits against an `$80` balance (8 succeeded, 17 failed, zero overdraft) and 20 simultaneous bidirectional A↔B transfers (zero deadlocks).

### ✅ Day 7: Atomic Idempotency Layer
- **Idempotency Schema (`004_idempotency_keys.sql`):** Created `idempotency_keys` with scoped uniqueness `(user_id, method, path, idempotency_key)`, canonical SHA-256 `request_hash`, lifecycle `status` (`processing` | `completed` | `failed`), cached `JSON` response, and TTL expiry.
- **Atomic Request Locking & Replay Middleware:** Built `idempotency.repository.js` and `idempotency.middleware.js` handling `ER_DUP_ENTRY` lock contention (`409 Conflict` with `Retry-After: 1` when in-flight), canonical JSON payload mismatch rejection (`422`), exact cached response replay (`X-Idempotency-Replayed: true`), and `5xx` retry unlocking.
- **Endpoint Protection:** Enforced mandatory `Idempotency-Key` on `POST /api/transfers` and optional `Idempotency-Key` support on `POST /api/ledger/journal-entries`.

### ✅ Day 8: Wallet Top-Up & HMAC Webhook Flow
- **Top-Up Intents & Webhook Event Schema (`005_wallet_topups_and_webhooks.sql`):** Added `topup_intents` (`pending` $\rightarrow$ `succeeded` | `failed`) and `webhook_events` (`UNIQUE event_id`) tables.
- **HMAC SHA-256 & Replay Defense:** Preserved raw request buffers (`req.rawBody`) in `app.js` and implemented constant-time `crypto.timingSafeEqual` verification plus timestamp tolerance windows in `webhookSignature.js`.
- **Two-Step Top-Up Settlement:** Exposed `POST /api/wallets/topup`, `GET /api/wallets/topups`, `GET /api/wallets/topups/:referenceId`, and `POST /api/webhooks/payment-gateway` debiting `PLATFORM_CASH_ASSET` and crediting the customer's `Liability` wallet only upon signed `payment.succeeded` confirmation, with atomic event deduplication.

### ✅ Day 9: Analytics & Advanced SQL
- **Composite B-Tree Indexes (`006_analytics_indexes.sql`):** Added `(status, posted_at, id)` on `transactions` and `(account_id, transaction_id, id)` on `ledger_entries`, verified via `EXPLAIN` (`ref` / `eq_ref` index lookups).
- **CTEs & SQL Window Functions (`analytics.repository.js` & `analytics.service.js`):** Built `GET /api/analytics/accounts/:accountId/statement` computing true cumulative `running_balance` via `SUM(signed_amount) OVER (ORDER BY posted_at ASC, entry_id ASC)` alongside `openingBalance`, `periodDebits`, `periodCredits`, and `closingBalance`.
- **Daily Cashflow & Platform Reporting:** Added `GET /api/analytics/accounts/:accountId/daily-summary` (daily cumulative EOD balance window function) and `GET /api/analytics/platform-summary` (`ADMIN` / `AUDITOR`).

### ✅ Day 10: Automated Testing Pyramid & 50-Concurrent Stress Test
- **Unit & Mocked-DB Tests (`npm test`):** Added 14 fast tests across `money.test.js`, `webhookSignature.test.js`, `ledgerService.mock.test.js`, and `transferService.mock.test.js` using Node's native `node:test` and `mock.method` to isolate accounting math, lock ordering, and rollback verification without database overhead.
- **End-to-End Integration Suite (`npm run test:integration`):** Automated Day 8 & Day 9 live HTTP + MySQL verification (`day8_day9.test.js`).
- **50-Concurrent Debit Stress Test (`npm run test:stress`):** Fired 50 simultaneous `$10.00` transfers against a `$200.00` wallet balance in `concurrency50.stress.js` — exactly 20 succeeded, 30 rejected for insufficient balance, zero deadlocks, zero overdraft, and balanced trial balance.

### ✅ Day 11: Frontend Client (React + Vite UI/UX)
- **Single-Flight JWT Refresh & In-Memory Auth (`client/src/api/client.js`, `AuthContext.jsx`):** Implemented Axios interceptors with `withCredentials: true`, in-memory access token isolation, and deduplicated `/api/auth/refresh` recovery safe under React 19 `StrictMode`.
- **Dashboard & Two-Step Top-Up (`DashboardPage.jsx`, `TopupModal.jsx`):** Added multi-currency wallet creation (`USD`, `EUR`, `INR`, `GBP`), derived ledger balance cards, idempotent top-up intent creation, and a sandbox webhook settlement simulator (`payment.succeeded` / `payment.failed` + duplicate test).
- **Transfer Modal & Live Idempotency Visualizer (`TransferModal.jsx`):** Added recipient email lookup (`GET /api/wallets/lookup`), `Idempotency-Key` rotation, **Retry Same Key** (`X-Idempotency-Replayed: true` replay log), and **422 Payload Tamper** live demos.
- **SQL Statement Viewer & Audit Panel (`StatementTable.jsx`, `AdminAuditPanel.jsx`):** Rendered CTE + Window Function running-balance statements, date filtering, daily cashflow summaries, and `ADMIN`/`AUDITOR` trial-balance invariant verification.

---

## 🛠️ Current Tech Stack
- **Runtime:** Node.js v22.14.0 (ES Modules)
- **Framework:** Express.js
- **Database:** MySQL 8.0 (InnoDB engine, strict foreign key constraints)
- **Database Driver:** `mysql2/promise` with connection pooling
- **Security:** `bcrypt`, `jsonwebtoken`, `cookie-parser`, `helmet`, `cors`, `dotenv`
- **Frontend Client:** React 19, Vite, Axios, Lucide Icons
- **Version Control:** Git & GitHub

---

## ⚙️ Running Locally

```bash
# 1. Clone the repository
git clone https://github.com/VedantTichkule/payshield.git
cd payshield

# 2. Install dependencies
npm install

# 3. Setup environment variables
cp .env.example .env

# 4. Run database migrations (creates all tables, triggers, and indexes in MySQL)
npm run migrate

# 5. Seed platform system accounts
npm run seed

# 6. Run unit, integration, and 50-concurrent stress tests
npm test
npm run test:integration
npm run test:stress

# 7. Start backend development server
npm run dev

# 8. Start frontend client (in a second terminal)
cd client
npm install
npm run dev
```

---

## 🔜 Next Milestone: Day 12
- **Docker & Environment Containerization:** `Dockerfile`, `docker-compose.yml` (Node app + MySQL 8.0), container networking, and persistent volumes.

---

*Engineered by [Vedant Tichkule](https://github.com/VedantTichkule)*
