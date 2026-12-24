# Backend Microservice Containerization (Step 66)

## 1. Architecture
All four NestJS microservices use a two-stage Docker build based on `node:24-slim` (Debian) with pinned `pnpm@12.16.1` via Corepack:
- **Builder stage:** Installs dependencies with `pnpm install --frozen-lockfile` (using `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml*`), compiles TypeScript via `pnpm build`, and prunes devDependencies via `pnpm prune --prod`.
- **Runner stage:** Sets `NODE_ENV=production`, copies only `package.json`, production `node_modules`, and `dist/` owned by `node:node`, switches to non-root `USER node`, exposes the service port, and starts with `CMD ["node", "dist/main"]`.

## 2. Services & Ports
| Service | Image | Port |
|---|---|---|
| `backend/auth-service` | `incidentops/auth-service:dev` | `3001` |
| `backend/order-service` | `incidentops/order-service:dev` | `3002` |
| `backend/payment-service` | `incidentops/payment-service:dev` | `3003` |
| `backend/incident-service` | `incidentops/incident-service:dev` | `3004` |

## 3. Security & Migration Strategy
- Non-root `node` user in all runner images.
- `.dockerignore` excludes `node_modules`, `dist`, `coverage`, `.git`, `.env`, `.env.*` (except `.env.example`), logs, and database dumps.
- Compiled migrations (`dist/database/migrations/*.js`) are included in `dist/` so TypeORM migrations can be executed explicitly without `ts-node` or TypeScript source files. Migrations are not run automatically on container startup.

## 4. Build Commands
```powershell
docker build -t incidentops/auth-service:dev backend/auth-service
docker build -t incidentops/order-service:dev backend/order-service
docker build -t incidentops/payment-service:dev backend/payment-service
docker build -t incidentops/incident-service:dev backend/incident-service
```


## 5. Frontend Containerization (Step 67)
- **Image:** `incidentops/frontend:dev` (`node:24-slim`, `pnpm@12.16.1`, `output: "standalone"` in `frontend/next.config.ts`).
- **Runtime:** `NODE_ENV=production`, `NEXT_TELEMETRY_DISABLED=1`, `HOSTNAME=0.0.0.0`, `PORT=3000`, non-root `USER node`, `CMD ["node", "server.js"]`.
- **Runtime Env Vars:** `AUTH_SERVICE_URL`, `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `INCIDENT_SERVICE_URL`, `APP_ORIGIN` (no `NEXT_PUBLIC_*` internal URLs, no baked `.env`).
- **Build Command:** `docker build -t incidentops/frontend:dev frontend`


## 6. Docker Compose Full-Stack Integration (Step 68)
- **Compose File:** `infrastructure/docker-compose.fullstack.yml` (preserves `infrastructure/docker-compose.yml`).
- **Env Template:** `infrastructure/.env.fullstack.example`.
- **Database Init:** `infrastructure/postgres-init/01-init-databases.sql` creates `order_db`, `payment_db`, `incident_management_db` (with `incident_db` via `POSTGRES_DB`) and enables `uuid-ossp` on fresh volumes.
- **Production Migrations:** One-shot services (`auth-migrate`, `order-migrate`, `payment-migrate`, `incident-migrate`) run `node ./node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js` before application services start.
- **Startup Command:**
```powershell
docker compose -p incidentops-fullstack-test -f infrastructure/docker-compose.fullstack.yml --env-file infrastructure/.env.fullstack.example up -d --build
```
- **Safe Shutdown Command:**
```powershell
docker compose -p incidentops-fullstack-test -f infrastructure/docker-compose.fullstack.yml down
```


## 7. Final Integration Corrections (Step 68)
- **Git Ignore:** Added `!infrastructure/.env.fullstack.example` to `.gitignore`; `infrastructure/.env.fullstack` remains ignored.
- **Runtime Env:** Use `--env-file infrastructure/.env.fullstack` (copied from `.env.fullstack.example`; replace all placeholders with strong unique secrets before fresh deployments). Note: PostgreSQL only applies `POSTGRES_PASSWORD` on fresh volume initialization.
- **Migration Config:** All four `data-source.ts` files select `*.ts` or `*.js` based on `__filename.endsWith('.ts')`, and `incident-service` loads `dotenv/config` only when running `.ts`.
- **Remaining Limitations (Deferred to Steps 69–70):** Frontend healthcheck improvements, readiness-based startup dependencies, network/env hardening, full payment & incident E2E scenarios, and direct inspection of session cookie security attributes.


## 8. Network, Environment and Healthcheck Hardening (Step 69)
- **Networks:** `application_net` (frontend + 4 backend services) and `database_net` (`internal: true`, postgres + 4 migrations + 4 backend services). Verified `frontend` cannot resolve `postgres` (`ENOTFOUND`).
- **Environment Hardening:** Required interpolation (`:?`) on `POSTGRES_PASSWORD`, `JWT_SECRET`, and `INTERNAL_SERVICE_KEY`.
- **Healthchecks:** Backend services use `/health/ready` (`interval: 10s`, `timeout: 5s`, `retries: 5`, `start_period: 15s`); frontend uses `GET /api/health` (`no-store`, HTTP 200). Note: Compose healthchecks do not automatically restart unhealthy containers.
- **Outage & Recovery Results:**
  - Payment Service stopped → `auth-service` `/health/ready=200`, `frontend` `/api/health=200`; recovered after restart.
  - PostgreSQL stopped → `auth-service` `/health/live=200`, `/health/ready=503`; after PostgreSQL restart, `/health/ready=200` recovered automatically without restarting backend containers.


## 9. Step 70 Final Security Review
- See [container-security-report.md](../security/container-security-report.md) for pinned image digests, Docker Scout CVE counts, and user-verified full-stack integration results.
