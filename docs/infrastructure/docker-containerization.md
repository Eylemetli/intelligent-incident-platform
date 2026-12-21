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
