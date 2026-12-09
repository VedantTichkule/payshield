# PayShield 🛡️
> **Double-Entry Financial Ledger & Idempotent Payment Service**

PayShield is a backend financial transaction engine built with **Node.js, Express, and MySQL 8.0**. It is engineered to enforce strict mathematical accounting invariants, eliminate race conditions, and guarantee idempotent payment execution.

---

## 📌 Current Project Status: Day 5 Milestone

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

---

## 🛠️ Current Tech Stack
- **Runtime:** Node.js v22.14.0 (ES Modules)
- **Framework:** Express.js
- **Database:** MySQL 8.0 (InnoDB engine, strict foreign key constraints)
- **Database Driver:** `mysql2/promise` with connection pooling
- **Security:** `bcrypt`, `jsonwebtoken`, `cookie-parser`, `helmet`, `cors`, `dotenv`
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

# 4. Run database migrations (creates all 5 tables in MySQL)
npm run migrate

# 5. Seed platform system accounts
npm run seed

# 6. Start development server
npm run dev
```

---

## 🔜 Next Milestone: Day 6
- **Concurrency & Locking Engine:** Peer-to-peer transfer API, race-condition mitigation using MySQL pessimistic locking (`SELECT ... FOR UPDATE`), deterministic lock ordering, and atomic rollbacks.

---

*Engineered by [Vedant Tichkule](https://github.com/VedantTichkule)*
