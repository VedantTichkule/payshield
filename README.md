# PayShield 🛡️

> **Double-Entry Financial Ledger, Pessimistic Concurrency Engine & Idempotent Payment Platform**

PayShield is a full-stack financial ledger and payment processing engine built with **Node.js 22, Express 5, MySQL 8.0, React 19, Vite, and Docker**. It enforces strict mathematical accounting invariants ($\sum \text{Debits} \equiv \sum \text{Credits}$), eliminates overdraft race conditions and AB-BA deadlocks with Two-Phase Locking (`SELECT ... FOR UPDATE`), guarantees at-most-once execution via atomic HTTP idempotency keys, settles virtual top-ups over HMAC SHA-256 signed webhooks, and generates running-balance statements using SQL CTEs and Window Functions.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    UI["React 19 + Vite Client<br/>(Nginx Reverse Proxy :8080)"] -->|"/api/* & /health"| API["Express 5 API Gateway<br/>(Helmet, CORS, RawBody, Logger)"]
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
        bigint wallet_id FK "NULL for system accounts"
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
        decimal amount "DECIMAL(18,4) > 0"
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

## 🔐 Core Engineering Guarantees

1. **Immutable Double-Entry Accounting (`003_ledger_constraints.sql`, `ledger.service.js`, `money.js`)**
   - Every transaction enforces $\sum \text{Debits} \equiv \sum \text{Credits}$ using exact `BigInt` scaled units ($10^{-4}$ matching MySQL `DECIMAL(18,4)`), eliminating IEEE-754 floating-point drift (`0.1 + 0.2 === 0.3000`).
   - Database-level `CHECK (amount > 0)` plus `BEFORE UPDATE` and `BEFORE DELETE` triggers make `ledger_entries` strictly append-only.
   - Customer wallets store zero mutable balance columns; balances are derived exclusively from posted ledger entries using accounting normal balances (`Asset`/`Expense` = Debits − Credits; `Liability`/`Equity`/`Revenue` = Credits − Debits).

2. **Deadlock-Free Pessimistic Concurrency (`transfer.service.js`)**
   - Uses `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` paired with `SELECT ... FOR UPDATE` so waiting transactions always observe newly committed balances rather than stale `REPEATABLE READ` MVCC snapshots.
   - Locks wallets and paired accounts in **deterministic ascending ID order** (`ORDER BY id ASC`) to prevent AB-BA deadlocks under concurrent bidirectional transfers.

3. **Atomic HTTP Idempotency (`idempotency.middleware.js`, `004_idempotency_keys.sql`)**
   - Scopes keys uniquely to `(user_id, method, path, idempotency_key)` with canonicalized SHA-256 payload hashing.
   - Handles concurrent duplicate requests (`409 Conflict` + `Retry-After: 1`), payload mismatches (`422`), cached replays (`X-Idempotency-Replayed: true`), and `5xx` lock release for safe retries.

4. **Signed Webhook Settlement (`webhookSignature.js`, `webhook.service.js`)**
   - Captures exact UTF-8 `req.rawBody` bytes before JSON parsing, verifies `X-PayShield-Signature: t=<unix>,v1=<hex>` using `crypto.timingSafeEqual` and a timestamp tolerance window, and deduplicates `event_id` inside MySQL transactions.

5. **SQL CTE & Window Function Analytics (`analytics.repository.js`, `006_analytics_indexes.sql`)**
   - Computes historically accurate `running_balance` across date filters and pagination via `SUM(signed_amount) OVER (ORDER BY posted_at ASC, entry_id ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)` backed by composite B-Tree indexes.

6. **Auth, RBAC & Production Observability**
   - `bcrypt` (12 salt rounds), forced `CUSTOMER` signup role, short-lived Bearer JWTs (`15m`), `httpOnly` `SameSite=Strict` refresh cookies (`7d`) with atomic SHA-256 rotation + reuse detection, structured JSON logs (`logger.js`), live MySQL `/health` readiness checks, and graceful `SIGTERM`/`SIGINT` shutdown.

---

## 📡 API Reference

Postman v2.1 Collection: [docs/postman_collection.json](file:///d:/Project/payshield/docs/postman_collection.json)

| Domain | Method & Endpoint | Auth / Guard | Purpose |
| :--- | :--- | :--- | :--- |
| **System** | `GET /health` | Public | Live MySQL `SELECT 1` readiness & uptime check |
| **Auth** | `POST /api/auth/register`, `login`, `refresh`, `logout` | Public / Cookie | Registration, login, atomic refresh rotation, logout |
| **Auth** | `GET /api/auth/me`, `GET /api/auth/audit-check` | Bearer / RBAC | Profile lookup & `ADMIN`/`AUDITOR` role guard |
| **Ledger** | `POST /api/ledger/wallets`, `GET /api/ledger/wallets` | Bearer | Open currency wallet + paired `Liability` account & balances |
| **Ledger** | `GET /api/ledger/accounts/:accountId/balance` | Bearer + Owner | Live normal-balance breakdown (IDOR-protected) |
| **Ledger** | `POST /api/ledger/journal-entries` | `ADMIN` + Optional Idempotency | Multi-leg balanced journal entry posting |
| **Ledger** | `GET /api/ledger/transactions/:referenceId` | Bearer + Owner | Inspect transaction header and all debit/credit legs |
| **Ledger** | `GET /api/ledger/trial-balance`, `/accounts/system` | `ADMIN` / `AUDITOR` | System-wide $\sum \text{Debits} \equiv \sum \text{Credits}$ audit |
| **Transfers** | `POST /api/transfers` | Bearer + `Idempotency-Key` | P2P locked wallet transfer (`FOR UPDATE` + `2PL`) |
| **Top-Ups** | `POST /api/wallets/topup`, `GET /api/wallets/topups` | Bearer + `Idempotency-Key` | Initiate & track virtual wallet top-up intents |
| **Top-Ups** | `GET /api/wallets/lookup?email=&currency=` | Bearer | Resolve recipient wallet ID safely by email |
| **Webhooks** | `POST /api/webhooks/payment-gateway` | HMAC `X-PayShield-Signature` | Settle/fail top-up intents with replay deduplication |
| **Top-Ups (Dev)** | `POST /api/wallets/topups/:referenceId/simulate` | Bearer (Non-Prod) | Sign & dispatch sandbox webhook for UI testing |
| **Analytics** | `GET /api/analytics/accounts/:accountId/statement` | Bearer + Owner | Paginated CTE + Window Function statement |
| **Analytics** | `GET /api/analytics/accounts/:accountId/daily-summary` | Bearer + Owner | Daily cashflow & cumulative EOD balance |
| **Analytics** | `GET /api/analytics/platform-summary` | `ADMIN` / `AUDITOR` | Account-type rollup + live SQL `EXPLAIN` plan |

---

## 🐳 Running with Docker Compose (Recommended)

Runs **MySQL 8.0**, **PayShield Backend (`:5000`, auto-migrated & seeded)**, and **React Frontend via Nginx (`:8080`, proxying `/api/*`)** in one command:

```bash
git clone https://github.com/VedantTichkule/payshield.git
cd payshield
docker compose up --build
```

- **Frontend UI:** `http://localhost:8080`
- **Backend Health:** `http://localhost:5000/health` (also proxied at `http://localhost:8080/health`)

---

## 💻 Running Locally (Development)

```bash
# 1. Install backend dependencies & configure .env
npm install
cp .env.example .env

# 2. Run idempotent migrations & seed system accounts
npm run migrate
npm run seed

# 3. Start backend server (:5000)
npm run dev

# 4. In a second terminal, start React + Vite client (:5173)
cd client
npm install
npm run dev
```

---

## 🧪 Automated Testing & CI Pipeline

GitHub Actions ([.github/workflows/ci.yml](file:///d:/Project/payshield/.github/workflows/ci.yml)) spins up `mysql:8.0` and verifies every layer on push/PR:

```bash
# 1. Unit & mocked-DB tests (money math, HMAC signatures, lock ordering, rollback isolation)
npm test

# 2. Live HTTP + MySQL integration suite (top-ups, webhooks, CORS, CTE/window statements)
npm run test:integration

# 3. Concurrency stress test (50 simultaneous $10 debits against a $200 balance -> 20 pass, 30 fail, 0 overdraft)
npm run test:stress

# 4. Frontend ESLint & Vite production build
cd client && npm run lint && npm run build
```

---

## 🏁 Sprint Completion (Days 1–16)
All 16 milestones completed: Architecture & Schema (Day 1) $\rightarrow$ Git Workflow (Day 2) $\rightarrow$ Repositories & Seeding (Day 3) $\rightarrow$ Auth & Refresh Rotation (Day 4) $\rightarrow$ Double-Entry Ledger Core (Day 5) $\rightarrow$ Pessimistic Locking Transfers (Day 6) $\rightarrow$ Atomic Idempotency (Day 7) $\rightarrow$ Wallet Top-Ups & HMAC Webhooks (Day 8) $\rightarrow$ CTE & Window Function Analytics (Day 9) $\rightarrow$ Testing Pyramid & 50-Concurrent Stress Test (Day 10) $\rightarrow$ React Dashboard & Idempotency Visualizer (Day 11) $\rightarrow$ Docker & Nginx Containerization (Day 12) $\rightarrow$ GitHub Actions CI/CD (Day 13) $\rightarrow$ Production Observability & Health Checks (Day 14) $\rightarrow$ Architecture/ER Docs & Postman Collection (Day 15) $\rightarrow$ Resume & Interview Readiness (Day 16).

---

*Engineered by [Vedant Tichkule](https://github.com/VedantTichkule)*
