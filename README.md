# PayShield 🛡️

> **Double-Entry Financial Ledger, Pessimistic Concurrency Engine & Idempotent Payment Platform**

PayShield is a full-stack financial ledger and payment processing engine built with **Node.js 22, Express 5, MySQL 8.0, React 19, Vite, and Docker**. It enforces strict mathematical accounting invariants ($\sum \text{Debits} \equiv \sum \text{Credits}$), eliminates overdraft race conditions and AB-BA deadlocks with Two-Phase Locking (`SELECT ... FOR UPDATE`), guarantees at-most-once execution via atomic HTTP idempotency keys, settles virtual top-ups over HMAC SHA-256 signed webhooks, and generates running-balance statements using SQL CTEs and Window Functions.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    UI["React 19 + Vite Client<br/>(Nginx Reverse Proxy :8080)"] -->|"/api/* & /health"| API["Express 5 API Gateway<br/>(Helmet, CORS, RequestId, Winston)"]
    API --> AUTH["JWT + Refresh Rotation<br/>& RBAC Middleware"]
    API --> IDEM["Atomic Idempotency Layer<br/>(SHA-256 + Processing Lock)"]
    API --> WH["HMAC SHA-256 Webhook Guard<br/>(TimingSafe + Replay Window)"]

    AUTH --> SVC["Domain Services<br/>(Ledger, Transfer, TopUp, Analytics)"]
    IDEM --> SVC
    WH --> SVC

    SVC -->|"READ COMMITTED +<br/>Ordered FOR UPDATE"| REPO["Dual-Mode Repositories<br/>(connection = pool)"]
    REPO --> DB[("MySQL 8.0 InnoDB<br/>Triggers, CHECKs, CTEs, B-Tree Indexes")]
```

---

## 🗄️ Entity-Relationship Data Model

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : "rotates"
    USERS ||--o{ WALLETS : "owns"
    USERS ||--o{ IDEMPOTENCY_KEYS : "scopes"
    USERS ||--o{ TOPUP_INTENTS : "initiates"
    WALLETS ||--o| ACCOUNTS : "pairs Liability account"
    WALLETS ||--o{ TOPUP_INTENTS : "targets"
    ACCOUNTS ||--o{ LEDGER_ENTRIES : "records legs"
    TRANSACTIONS ||--o{ LEDGER_ENTRIES : "balances >=2 legs"

    USERS {
        bigint id PK
        varchar full_name
        varchar email UK
        varchar password_hash
        enum role "CUSTOMER | ADMIN | AUDITOR"
    }
    WALLETS {
        bigint id PK
        bigint user_id FK
        varchar currency
        enum status "Active | Frozen | Closed"
    }
    ACCOUNTS {
        bigint id PK
        bigint wallet_id FK
        varchar account_number UK
        enum type "Asset | Liability | Equity | Revenue | Expense"
    }
    TRANSACTIONS {
        bigint id PK
        varchar reference_id UK
        varchar description
        enum status "pending | posted | failed | reversed"
        timestamp posted_at
    }
    LEDGER_ENTRIES {
        bigint id PK
        bigint transaction_id FK
        bigint account_id FK
        decimal amount "18,4 CHECK > 0"
        enum direction "debit | credit"
    }
    IDEMPOTENCY_KEYS {
        bigint id PK
        varchar idempotency_key
        bigint user_id FK
        char request_hash
        enum status "processing | completed | failed"
        json response_body
    }
    TOPUP_INTENTS {
        bigint id PK
        varchar reference_id UK
        bigint wallet_id FK
        decimal amount
        enum status "pending | succeeded | failed"
        varchar gateway_event_id UK
    }
    WEBHOOK_EVENTS {
        bigint id PK
        varchar event_id UK
        varchar event_type
        char payload_hash
    }
```

---

## ⚙️ Core Engineering Guarantees

1. **Zero Floating-Point Drift ([money.js](file:///d:/Project/payshield/src/utils/money.js)):** All `DECIMAL(18,4)` arithmetic converts to scaled `BigInt` minor units ($10^4$) so `0.1 + 0.2 === 0.3000` holds across arbitrary totals.
2. **Append-Only Ledger Immutability ([003_ledger_constraints.sql](file:///d:/Project/payshield/src/migrations/003_ledger_constraints.sql)):** `BEFORE UPDATE` and `BEFORE DELETE` triggers raise `SQLSTATE '45000'` to prevent tampering, paired with `CHECK (amount > 0)` and service-layer $\sum \text{Debits} \equiv \sum \text{Credits}$ validation.
3. **Race-Condition & Deadlock Elimination ([transfer.service.js](file:///d:/Project/payshield/src/services/transfer.service.js)):** Acquires exclusive `SELECT ... FOR UPDATE` row locks in deterministic ascending ID order (`ORDER BY id ASC`) under `SET TRANSACTION ISOLATION LEVEL READ COMMITTED`, eliminating overdrafts and AB-BA deadlocks across 50 concurrent debit requests.
4. **Atomic Idempotency Middleware ([idempotency.middleware.js](file:///d:/Project/payshield/src/middleware/idempotency.middleware.js)):** Scoped unique lock (`(user_id, method, path, idempotency_key)`), canonical SHA-256 payload mismatch rejection (`422`), `409 Conflict` in-flight gating, cached replay (`X-Idempotency-Replayed: true`), and `5xx` retry unlocking.
5. **HMAC SHA-256 Webhook Security ([webhookSignature.js](file:///d:/Project/payshield/src/utils/webhookSignature.js), [webhook.service.js](file:///d:/Project/payshield/src/services/webhook.service.js)):** Preserves raw UTF-8 buffers (`req.rawBody`), enforces timestamp replay windows, compares signatures with `crypto.timingSafeEqual`, and deduplicates gateway `event_id`s inside MySQL transactions.
6. **SQL CTEs & Window Function Analytics ([analytics.repository.js](file:///d:/Project/payshield/src/repositories/analytics.repository.js)):** Computes cumulative running balances via `SUM(signed_amount) OVER (ORDER BY posted_at ASC, entry_id ASC)` before date-range filtering, backed by composite B-Tree indexes.
7. **Production Observability ([logger.js](file:///d:/Project/payshield/src/utils/logger.js), [app.js](file:///d:/Project/payshield/src/app.js), [server.js](file:///d:/Project/payshield/server.js)):** Structured JSON logs via Winston + Morgan piped with `X-Request-Id` correlation headers, DB-verified `/health` readiness checks, and graceful `SIGTERM`/`SIGINT` shutdown.

---

## 📡 API Reference

| Group | Method & Endpoint | Auth / Guard | Purpose |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /health` | Public | Verifies MySQL connectivity (`SELECT 1`), uptime, `503` on outage |
| **Auth** | `POST /api/auth/register` | Public | Salted `bcrypt` signup (`CUSTOMER` role), issues JWT + `httpOnly` cookie |
| **Auth** | `POST /api/auth/login` | Public | Verifies credentials without user enumeration |
| **Auth** | `POST /api/auth/refresh` | Refresh Cookie | Atomic refresh rotation + stolen-token reuse revocation |
| **Auth** | `POST /api/auth/logout` / `GET /api/auth/me` | Cookie / Bearer | Revokes refresh token / returns profile |
| **Ledger** | `POST /api/ledger/wallets` | Bearer | Opens currency wallet + paired `Liability` ledger account |
| **Ledger** | `GET /api/ledger/wallets` | Bearer | Lists user wallets with live derived balances |
| **Ledger** | `GET /api/ledger/accounts/:accountId/balance` | Bearer (Owner / Admin) | Normal-balance summary (`debits`, `credits`, `balance`) |
| **Ledger** | `POST /api/ledger/journal-entries` | `ADMIN` + Optional Idemp. | Posts balanced multi-leg double-entry transactions |
| **Ledger** | `GET /api/ledger/transactions/:referenceId` | Bearer (Owner / Admin) | Inspects transaction header + immutable debit/credit legs |
| **Ledger** | `GET /api/ledger/trial-balance` | `ADMIN`, `AUDITOR` | System-wide proof that $\sum \text{Debits} \equiv \sum \text{Credits}$ |
| **Transfers** | `POST /api/transfers` | Bearer + `Idempotency-Key` | P2P transfer with `FOR UPDATE` locking and atomic replay |
| **Top-Ups** | `POST /api/wallets/topup` | Bearer + `Idempotency-Key` | Creates pending virtual top-up intent |
| **Top-Ups** | `GET /api/wallets/lookup?email=&currency=` | Bearer | Resolves recipient wallet ID without exposing balances |
| **Top-Ups** | `POST /api/wallets/topups/:referenceId/simulate` | Bearer (Dev Only) | Signs and triggers mock gateway settlement webhook |
| **Webhooks** | `POST /api/webhooks/payment-gateway` | `X-PayShield-Signature` | Verifies HMAC + timestamp window, deduplicates & credits wallet |
| **Analytics** | `GET /api/analytics/accounts/:id/statement` | Bearer (Owner / Admin) | CTE + Window Function running-balance statement & period totals |
| **Analytics** | `GET /api/analytics/accounts/:id/daily-summary` | Bearer (Owner / Admin) | Daily cashflow credits/debits + EOD cumulative balance |
| **Analytics** | `GET /api/analytics/platform-summary` | `ADMIN`, `AUDITOR` | Account-type rollup + SQL `EXPLAIN` query plan |

Import [docs/postman_collection.json](file:///d:/Project/payshield/docs/postman_collection.json) into Postman for ready-to-run requests with automatic JWT capture.

---

## 🛠️ Tech Stack

- **Backend:** Node.js 22 (ESM), Express 5, `mysql2/promise` (InnoDB)
- **Security & Observability:** `bcrypt`, `jsonwebtoken`, `cookie-parser`, `helmet`, `cors`, `winston`, `morgan`, `X-Request-Id`
- **Frontend:** React 19, Vite 8, Axios, Lucide Icons, Nginx 1.27 Alpine
- **Testing & Quality:** Node native `node --test` (unit + mocked DB + live integration + 50-concurrent stress), ESLint 10
- **DevOps & CI/CD:** Docker, Docker Compose, GitHub Actions (`.github/workflows/ci.yml`)

---

## 🚀 Quickstart

### Option 1: Docker Compose (Recommended — Zero Local Setup)
```bash
git clone https://github.com/VedantTichkule/payshield.git
cd payshield
docker compose up -d --build
```
- **App UI (Nginx Reverse Proxy):** `http://localhost:8080`
- **API & Health Check:** `http://localhost:8080/health` (or `http://localhost:5000/health`)

### Option 2: Local Development (MySQL 8.0 + Node 22)
```bash
cp .env.example .env
npm install
npm run migrate
npm run seed
npm run dev
```
In a second terminal for the React client:
```bash
cd client
npm install
npm run dev
```

### Automated Tests & Concurrency Stress Suite
```bash
npm run lint              # Backend ESLint check
npm test                  # 14 fast unit & mocked-DB tests
npm run test:integration  # Live HTTP + MySQL Day 8 & Day 9 tests
npm run test:stress       # 50 simultaneous $10 debits against a $200 balance
```

See [deploy/DEPLOYMENT.md](file:///d:/Project/payshield/deploy/DEPLOYMENT.md) and [deploy/nginx.prod.conf](file:///d:/Project/payshield/deploy/nginx.prod.conf) for AWS EC2 / TLS production deployment instructions.

---

## 📅 16-Day Engineering Milestone Log

- **Days 1–3:** Architecture, double-entry MySQL schema, Git workflow, dual-mode repositories (`connection = pool`), and idempotent seeding.
- **Days 4–5:** Salted `bcrypt`, JWT + atomic refresh rotation with reuse detection, RBAC, scaled `BigInt` math (`DECIMAL 18,4`), immutability triggers, and trial balance audit.
- **Days 6–7:** P2P transfers under `READ COMMITTED` + ordered `SELECT ... FOR UPDATE` locks, atomic HTTP `Idempotency-Key` middleware, and payload-mismatch blocking.
- **Days 8–10:** Two-step top-ups, constant-time HMAC SHA-256 webhooks, SQL CTE/Window Function statements, unit/mocked-DB/integration tests, and 50-concurrent stress verification.
- **Days 11–16:** React 19 dashboard + Idempotency Visualizer, multi-stage Docker + Compose + Nginx proxy, GitHub Actions CI, structured Winston JSON logging + graceful shutdown, Postman collection, and deployment/interview docs.

---

*Engineered by [Vedant Tichkule](https://github.com/VedantTichkule)*
