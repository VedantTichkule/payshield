# PayShield Production Deployment Guide (12-Factor App)

## 1. Pre-Deployment Security & 12-Factor Checklist
- **Secrets via Environment Variables (Factor III):** Generate strong 256-bit random secrets (`openssl rand -hex 32`) for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `WEBHOOK_SECRET`. Never commit `.env` files.
- **HTTPS Cookies:** Set `NODE_ENV=production` and `COOKIE_SECURE=true` behind TLS so `httpOnly` refresh cookies travel strictly over HTTPS.
- **Database Backing Service (Factor IV):** Point `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` to a managed MySQL 8.0 instance (e.g., AWS RDS MySQL) with InnoDB and automated snapshots.
- **Stateless Web Processes (Factor VI):** Express API processes store zero local state (JWT access tokens are stateless; refresh tokens, idempotency locks, and ledger rows live in MySQL), allowing horizontal scaling behind an AWS ALB or Nginx.
- **Logs as Event Streams (Factor XI):** In `NODE_ENV=production`, Winston emits newline-delimited JSON logs (`timestamp`, `level`, `service`, `requestId`, `http`) directly to `stdout`/`stderr` for AWS CloudWatch, Datadog, or Docker logging drivers.
- **Deep Health Readiness:** Load balancers should poll `GET /health` (`200 OK` when `SELECT 1` succeeds; `503 Service Unavailable` if MySQL disconnects).

---

## 2. Option A — AWS EC2 + Docker Compose + Nginx TLS
1. Provision an Ubuntu EC2 instance (`t3.small` or larger) with Security Group inbound rules `22` (SSH), `80` (HTTP), and `443` (HTTPS).
2. Point your DNS `A` record (`payshield.yourdomain.com`) to the EC2 public IP.
3. Install Docker & Docker Compose, clone the repository, and create a production `.env` file:
   ```bash
   git clone https://github.com/VedantTichkule/payshield.git
   cd payshield
   cp .env.example .env
   # Edit .env with strong secrets, DB_PASSWORD, CORS_ORIGIN, NODE_ENV=production, COOKIE_SECURE=true
   ```
4. Boot the 3-tier stack:
   ```bash
   docker compose up -d --build
   ```
5. Terminate TLS on the host using [nginx.prod.conf](./nginx.prod.conf) + Certbot (`certbot --nginx -d payshield.yourdomain.com`).

---

## 3. Option B — Managed PaaS (Render / Railway / AWS ECS)
- **Database:** Provision a managed MySQL 8.0 instance.
- **Backend Service:** Deploy root `Dockerfile` with `PORT=5000`, `NODE_ENV=production`, `COOKIE_SECURE=true`, and health check path `/health`.
- **Frontend Service:** Deploy `client/` static build (`npm run build` $\rightarrow$ `dist/`) with `VITE_API_URL=https://api.yourdomain.com`, and set `CORS_ORIGIN=https://app.yourdomain.com` on the backend.
