# Kubernetes Deployment Architecture (Step 72)

## 1. Local Cluster Environment
- **Context:** `docker-desktop` (Kubernetes `v1.34.1`, Docker Desktop `4.54.0`)
- **Node:** Single control-plane node (`Ready`)
- **Allocatable Resources:** `8` CPU, `3803356Ki` (~3.6 GiB) memory
- **Default StorageClass:** `hostpath`

## 2. Directory Structure (`infrastructure/kubernetes/`)
- `namespaces/` — Declarative Namespace definitions (`incidentops`, `monitoring`, `automation`)
- `config/` — ConfigMaps and Secret templates
- `database/` — PostgreSQL StatefulSet, PVC, and initialization
- `backend/` — NestJS microservices (`auth`, `order`, `payment`, `incident`) & migration Jobs
- `frontend/` — Next.js standalone Deployment and Service
- `network/` — Ingress and NetworkPolicy manifests
- `monitoring/` — Prometheus, Alertmanager, and Grafana manifests
- `automation/` — n8n Deployment and Service

## 3. Namespace Responsibilities
- **`incidentops`:** Core application workloads (PostgreSQL, 4 NestJS services, Next.js frontend).
- **`monitoring`:** Observability stack (Prometheus, Alertmanager, Grafana).
- **`automation`:** n8n workflow automation engine.

## 4. Resource Constraints & Notes
- With ~3.6 GiB allocatable memory on the single local node, resource requests/limits must be sized conservatively across all three namespaces.
- NetworkPolicy enforcement depends on the active CNI plugin and has not yet been verified on `docker-desktop`.


## 5. ConfigMaps and Secrets (Step 73)
- **ConfigMap (`incidentops-config`):** `infrastructure/kubernetes/config/app-configmap.yaml` holds non-sensitive runtime values (`DB_HOST=postgres`, `DB_PORT=5432`, database names, internal Kubernetes Service URLs, `APP_ORIGIN=http://localhost:3000`, `CORS_ORIGINS=http://localhost:3000`). Update `APP_ORIGIN` and `CORS_ORIGINS` when Ingress is configured.
- **Secret Template (`incidentops-secrets`):** `infrastructure/kubernetes/config/app-secrets.yaml.example` (never commit real Secrets; base64 encoding in Kubernetes Secrets is **not** encryption).
- **Status:** `incidentops-config` (15 keys) and `incidentops-secrets` (3 keys) have been created and verified in namespace `incidentops`.
- **Local Secret Creation (PowerShell CSPRNG):**
```powershell
function New-Base64Secret([int]$ByteCount) {
  $bytes = [byte[]]::new($ByteCount)
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  return [Convert]::ToBase64String($bytes)
}

$pgPass = New-Base64Secret 32
$jwtSecret = New-Base64Secret 48
$internalKey = New-Base64Secret 48

@{
  apiVersion = "v1"
  kind       = "Secret"
  metadata   = @{ name = "incidentops-secrets"; namespace = "incidentops" }
  type       = "Opaque"
  stringData = @{
    POSTGRES_PASSWORD    = $pgPass
    JWT_SECRET           = $jwtSecret
    INTERNAL_SERVICE_KEY = $internalKey
  }
} | ConvertTo-Json -Depth 4 | kubectl create -f -

Remove-Variable pgPass, jwtSecret, internalKey -ErrorAction SilentlyContinue
```


## 6. PostgreSQL StatefulSet and Persistent Storage (Step 74)
- **Manifests (`infrastructure/kubernetes/database/`):** `postgres-init-configmap.yaml`, `postgres-service.yaml` (`postgres-headless` + ClusterIP `postgres:5432`), `postgres-statefulset.yaml` (`postgres:17@sha256:3b0cda93be7c8dba2ed484d19393d93845dc3dafb88973e248ba8e6d99d784e1`, `1` replica, `2Gi` `hostpath` PVC, `100m/256Mi` requests, `500m/512Mi` limits).
- **Initialization:** `01-init-databases.sql` mounts to `/docker-entrypoint-initdb.d` and runs only when `PGDATA` (`/var/lib/postgresql/data/pgdata`) is empty.
- **Verification:** `statefulset/postgres` `1/1`, `pvc/postgres-data-postgres-0` `Bound`, all 4 databases (`incident_db`, `order_db`, `payment_db`, `incident_management_db`) created, and Pod recreation persistence test passed (`42` survived `kubectl delete pod postgres-0`).


## 6. PostgreSQL StatefulSet and Persistent Storage (Step 74)
- **Manifests (`infrastructure/kubernetes/database/`):** `postgres-init-configmap.yaml`, `postgres-service.yaml` (`postgres-headless` + ClusterIP `postgres:5432`), `postgres-statefulset.yaml` (`postgres:17@sha256:3b0cda93be7c8dba2ed484d19393d93845dc3dafb88973e248ba8e6d99d784e1`, `1` replica, `2Gi` `hostpath` PVC, `100m/256Mi` requests, `500m/512Mi` limits).
- **Initialization:** `01-init-databases.sql` mounts to `/docker-entrypoint-initdb.d` and runs only when `PGDATA` (`/var/lib/postgresql/data/pgdata`) is empty.
- **Verification:** `statefulset/postgres` `1/1`, `pvc/postgres-data-postgres-0` `Bound`, all 4 databases (`incident_db`, `order_db`, `payment_db`, `incident_management_db`) created, and Pod recreation persistence test passed (`42` survived `kubectl delete pod postgres-0`).


## 7. Kubernetes Database Migration Jobs (Step 75)
- **Manifests (`infrastructure/kubernetes/backend/`):** `auth-migration-job.yaml`, `order-migration-job.yaml`, `payment-migration-job.yaml`, `incident-migration-job.yaml` (`imagePullPolicy: Never`, `restartPolicy: Never`, `backoffLimit: 2`, `activeDeadlineSeconds: 300`, `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`).
- **Job Immutability Note:** Kubernetes Jobs are immutable after creation; for future migration releases, delete the completed Job (`kubectl delete job <name> -n incidentops`) before re-applying (`kubectl apply -f ...`).
- **Idempotency Verification:** Temporary `*-migration-idemp` Jobs ran sequentially; all 4 reported `No migrations are pending` and were removed. Migration history counts remained unchanged (`auth`: 1, `order`: 2, `payment`: 7, `incident`: 5).


## 8. Auth Service Deployment and Service (Step 76)
- **Manifests (`infrastructure/kubernetes/backend/`):** `auth-deployment.yaml` (`1` replica, `incidentops/auth-service:dev`, `imagePullPolicy: Never`, `100m/192Mi` requests, `500m/384Mi` limits, `runAsUser: 1000`, `readOnlyRootFilesystem: true`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`, `/tmp` `emptyDir`) and `auth-service.yaml` (`ClusterIP` on port `3001`).
- **Verification:** `deployment/auth-service` `1/1` (`pod/auth-service` `Running`, `0` restarts), `/health`, `/health/live`, `/health/ready`, `/metrics` all returned `200`, and port-forward Auth API smoke test (`register`, `login`, `profile`, invalid credentials `401`, unauthenticated `401`) passed.
- **Additional Step 76 Checks:** `readOnlyRootFilesystem: true` verified (`Read-only file system`), `/metrics` returned valid Prometheus exposition (`# HELP` / `# TYPE`), and `developer` role received `403` on `GET /auth/admin-only`.


## 9. Order Service Deployment and Service (Step 77)
- **Manifests (`infrastructure/kubernetes/backend/`):** `order-deployment.yaml` (`1` replica, `incidentops/order-service:dev`, `imagePullPolicy: Never`, `100m/160Mi` requests, `400m/320Mi` limits, `runAsUser: 1000`, `readOnlyRootFilesystem: true`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`, `/tmp` `emptyDir`) and `order-service.yaml` (`ClusterIP` on port `3002`).
- **Verification:** `deployment/order-service` `1/1`, `uid=1000(node)`, `readOnlyRootFilesystem: true`, `/health`, `/health/live`, `/health/ready` (`200`), `/metrics` (valid Prometheus format), and port-forward Order API smoke test (`POST /orders` `201`, `GET /orders` `200`, `GET /orders/:id` `200`, `developer` `confirm` `403`, foreign `404`, `cancel` `200`, unauthenticated `401`, internal without key `403`) passed.


## 10. Payment Service Deployment and Service (Step 78)
- **Manifests (`infrastructure/kubernetes/backend/`):** `payment-deployment.yaml` (`1` replica, `incidentops/payment-service:dev`, `imagePullPolicy: Never`, `100m/192Mi` requests, `500m/384Mi` limits, `runAsUser: 1000`, `readOnlyRootFilesystem: true`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`, `/tmp` `emptyDir`) and `payment-service.yaml` (`ClusterIP` on port `3003`).
- **Verification:** `deployment/payment-service` `1/1`, `uid=1000(node)`, `readOnlyRootFilesystem: true`, `order-service:3002/health/ready=200` via Kubernetes DNS, `/health`, `/health/live`, `/health/ready` (`200`), `/metrics` (valid Prometheus format), `GET /payments` (`200`), unauthenticated (`401`), `developer` `process` (`403`). Full `paid` and failed-payment incident flows are deferred until `admin`/`manager` demo seeding and Incident Service (Step 79).

## Step 79 — Incident Service Deployment and Backend Integration

### Deployment & Service
- Manifests:
  - `infrastructure/kubernetes/backend/incident-deployment.yaml`
  - `infrastructure/kubernetes/backend/incident-service.yaml`
- Pod `incident-service` (`incidentops/incident-service:dev`, `imagePullPolicy: Never`, port `3004`) rolled out and reached `1/1 Running`.
- Security context verified: `uid=1000`, `gid=1000`, `readOnlyRootFilesystem: true` (`EROFS` on `/` write).
- Probes & metrics verified (`200 OK`): `/health`, `/health/live`, `/health/ready`, `/metrics` (Prometheus exposition format `# HELP` / `# TYPE`).
- Cross-service DNS/HTTP verified from `payment-service` to `http://incident-service:3004/health/ready` (`200 OK`).

### Demo Accounts & Cross-Service Integration Verification
- Provisioned `admin.demo@example.com` and `manager.demo@example.com` via temporary `auth-demo-seed-temp` Job (deleted after completion).
- **Payment E2E:**
  - Successful payment (`result: "success"`) -> `paymentStatus=success`.
  - Failed payment (`result: "failed"`) -> `paymentStatus=failed`, order remained `confirmed`, automatic `application` incident created (`GET /incidents` returned `source=application`).
  - Cross-user isolation: manager reading admin's payment returned `404`.
- **Incident API, RBAC & Monitoring Alerts:**
  - `POST /incidents` -> `open` -> `investigating` -> `resolved` (`resolvedAt` populated); reopen (`resolved` -> `open`) rejected with `409`.
  - `developer` role `POST /incidents` rejected with `403`; unauthenticated `GET /incidents` rejected with `401`.
  - `POST /incidents/alerts` without `X-Service-Key` rejected with `401`.
  - `POST /incidents/alerts` with `X-Service-Key`: `firing` created incident, duplicate `firing` returned same incident ID (idempotent), `resolved` transitioned status to `resolved`; `6` `notification_deliveries` rows observed in `incident_management_db`.
- All temporary test records, temporary developer user, and port-forwards were cleaned up.

### Step 79 Finalization Verification
- **Idempotency & Successful Payment:** Duplicate `POST /payments` for the same `orderId` returned the same payment ID; `PATCH /payments/:id/process` (`result: "success"`) transitioned `payments.status=success`, `outbox_events` (`payment.succeeded`) to `sent`, `order_payment_reservations.state=paid`, and `orders.status=paid`.
- **Failed Payment:** `payments.status=failed`; at the 6s check, `payment.failed` and `payment.reservation_release` outbox events were `pending` and `order_payment_reservations.state` was still `reserved` (async outbox delivery had not yet completed within 6s).
- **Notification Deliveries:** Synthetic `high` severity `firing` alert created 2 `notification_deliveries` rows (`email|opened|pending` and `telegram|opened|pending`).
- **Incident RBAC & Internal Auth:** `developer` `GET /incidents` returned `200`, `developer` `PATCH /incidents/:id/status` returned `403`, and invalid `X-Service-Key` on `POST /incidents/alerts` returned `401`.
- **Cluster & Cleanup:** All 4 backend Deployments (`auth-service`, `order-service`, `payment-service`, `incident-service`) and `postgres-0` are `1/1 Ready`; `incident-service` resources are `100m/160Mi` requests and `400m/320Mi` limits; temporary seed Job and test records were removed while `admin.demo@example.com` and `manager.demo@example.com` remain intact.
- **Failed Payment Outbox & Reservation Release (10s Outbox Worker Verification):**
  - Verified in `6.05s` via 3s database polling:
    - `payment_db.payments`: `f197fc02-020a-4823-b1b2-bce52c7fcbb7` -> `status=failed`
    - `payment_db.outbox_events`:
      - `6268ef86-dba9-45c7-a345-e0e224cbda95` (`payment.failed`) -> `status=sent`, `attempts=0`
      - `fdbac08f-4464-43e4-a1ad-2987bd8dc34b` (`payment.reservation_release`) -> `status=sent`, `attempts=0`
    - `order_db.order_payment_reservations`: `f197fc02-020a-4823-b1b2-bce52c7fcbb7` -> `state=released`
    - `order_db.orders`: `246225e7-6abd-42c4-b525-96383adb3c73` -> `status=confirmed`, `payment_reservation_id=NULL`
    - `incident_management_db.incidents`: `5f50df0e-3dbf-4a25-bdb4-ff2e6c93c0bc` (`source=application`, `severity=high`, `status=open`)
  - All temporary test records and port-forwards were cleaned up after verification.

## Step 80 — Frontend Deployment, Service and Ingress

### Frontend Deployment & Service
- Manifests:
  - `infrastructure/kubernetes/frontend/frontend-deployment.yaml`
  - `infrastructure/kubernetes/frontend/frontend-service.yaml`
- Pod `frontend` (`incidentops/frontend:dev`, `imagePullPolicy: Never`, port `3000`) rolled out and reached `1/1 Running` (`EndpointSlice` active).
- Environment: `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=0.0.0.0`, `NEXT_TELEMETRY_DISABLED=1`, `APP_ORIGIN=http://localhost:3000`, and internal `AUTH_SERVICE_URL`, `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`, `INCIDENT_SERVICE_URL` from `incidentops-config`. No `JWT_SECRET`, `INTERNAL_SERVICE_KEY`, or `DB_PASSWORD` injected.
- Security: `runAsNonRoot: true`, `runAsUser: 1000`, `runAsGroup: 1000`, `readOnlyRootFilesystem: true` (with `emptyDir` mounts at `/tmp` and `/app/.next/cache`), `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`.
- Resources: `requests: 100m CPU / 160Mi memory`, `limits: 400m CPU / 320Mi memory`.
- Probes: `startupProbe`, `readinessProbe`, and `livenessProbe` on `/api/health` (`3000`).

### Ingress & Browser Access
- **Ingress Controller Status:** `kubectl get ingressclass` returned no resources and no ingress controller pods are running in `docker-desktop`. No ingress controller was installed automatically; a supported controller (e.g., Traefik or Envoy Gateway, avoiding retired `ingress-nginx`) is required for Ingress routing.
- **Localhost Port-Forward Fallback:**
  ```powershell
  kubectl port-forward --address 127.0.0.1 -n incidentops svc/frontend 3000:3000
  ```
  Then open `http://localhost:3000/login` in the browser.

### Runtime & BFF Verification
- `GET /api/health` -> `200`; `GET /login` -> `200`; DNS/HTTP from `frontend` Pod to all four backend `/health/ready` endpoints -> `200`.
- `POST /api/session` (valid demo admin, `Origin: http://localhost:3000`) -> `200`, `Set-Cookie` with `HttpOnly`, `SameSite=Lax`, `Secure`.
- `POST /api/session` (invalid credentials) -> `401`.
- `GET /api/orders` (unauthenticated) -> `401`.
- `POST /api/session` (untrusted `Origin: https://evil.example`) -> `403`.
- `GET /api/services/health` (authenticated) -> `200`, all 4 backend services `healthy`.
- `DELETE /api/session` (authenticated, `Origin: http://localhost:3000`) -> `200`, session cookie cleared.

### Step 80 Finalization — Traefik Ingress Controller
- **Versions & Compatibility:**
  - Helm: `v4.3.3` (`KubeClientVersion: v1.37`), Kubernetes: `v1.34.1`.
  - Traefik Helm Chart: `traefik/traefik` pinned at `43.4.0` (App Version `v3.8.3`).
- **Manifests:**
  - `infrastructure/kubernetes/namespaces/ingress-system-namespace.yaml`
  - `infrastructure/kubernetes/network/traefik-values.yaml`
  - `infrastructure/kubernetes/network/frontend-ingress.yaml`
- **Installation & Rollback:**
  ```powershell
  C:\Tools\helm\helm.exe upgrade --install traefik traefik/traefik --version 43.4.0 --namespace ingress-system -f infrastructure/kubernetes/network/traefik-values.yaml --wait --timeout 120s
  # Rollback:
  C:\Tools\helm\helm.exe uninstall traefik --namespace ingress-system
  ```
- **Configuration & Resources:**
  - Single-replica Deployment in `ingress-system` (`requests: 100m CPU / 128Mi memory`, `limits: 300m CPU / 256Mi memory`).
  - `providers.kubernetesIngress.enabled: true`, `ingressClass.name: traefik` (`isDefaultClass: true`).
  - Disabled: `kubernetesCRD`, `kubernetesGateway`, `ingressRoute.dashboard`, `api.dashboard`, `api.insecure`, `checkNewVersion`, `sendAnonymousUsage`.
  - `service/traefik` (`LoadBalancer`) bound to `localhost` (`80:32076/TCP, 443:32443/TCP`).
- **Frontend Ingress & Origin:**
  - `frontend-ingress` (`networking.k8s.io/v1`, `ingressClassName: traefik`) routes `http://localhost/` (`Prefix`) to `frontend:3000`.
  - `frontend` `APP_ORIGIN` updated to `http://localhost`. Note: `http://localhost` is a local development HTTP configuration (not production TLS); modern browsers treat `localhost` as a trustworthy origin for `Secure` cookies.
- **Verification Results (via `http://localhost` Traefik Ingress):**
  - `GET /login` -> `200`, `GET /api/health` -> `200`.
  - `POST /api/session` (valid demo admin, `Origin: http://localhost`) -> `200` (`HttpOnly`, `SameSite=Lax`, `Secure`).
  - `GET /api/services/health` (authenticated) -> `200`, all 4 backend services `healthy`.
  - `DELETE /api/session` (authenticated) -> `200`, session cookie cleared.
  - `POST /api/session` (`Origin: https://evil.example`) -> `403`; `GET /api/orders` (unauthenticated) -> `401`.
  - All 5 application Deployments and `postgres-0` remain `1/1 Ready`.

## Step 81 — Health Probes and Resource Management

### Health Endpoint Semantics & Probe Standardization
- Backend `/health/live`: process-level liveness (does not depend on PostgreSQL or downstream services).
- Backend `/health/ready`: database-dependent readiness (`503` when PostgreSQL is unavailable).
- Frontend `/api/health`: independent frontend liveness/readiness (`200` even when backend services or PostgreSQL are unavailable).
- Standardized `timeoutSeconds: 3` on `incident-service` and `frontend` (`startupProbe`, `readinessProbe`, `livenessProbe`) to prevent 1s timeout false-negatives observed in cluster events.

### Resource Requests, Limits & QoS
| Workload | CPU Request / Limit | Memory Request / Limit | QoS Class |
|---|---|---|---|
| `auth-service` | `100m` / `500m` | `192Mi` / `384Mi` | `Burstable` |
| `order-service` | `100m` / `400m` | `160Mi` / `320Mi` | `Burstable` |
| `payment-service` | `100m` / `500m` | `192Mi` / `384Mi` | `Burstable` |
| `incident-service` | `100m` / `400m` | `160Mi` / `320Mi` | `Burstable` |
| `frontend` | `100m` / `400m` | `160Mi` / `320Mi` | `Burstable` |
| `traefik` | `100m` / `300m` | `128Mi` / `256Mi` | `Burstable` |
| `postgres` | `100m` / `500m` | `256Mi` / `512Mi` | `Burstable` |

- **Node Capacity:** `8` CPU, `3803356Ki` (~3.63 GiB) allocatable memory; `MemoryPressure=False`, `DiskPressure=False`, `PIDPressure=False`.
- **Metrics API Limitation:** Metrics Server is not installed; actual runtime CPU/memory utilization is not measured in this step. Upcoming Prometheus, Grafana, Alertmanager, and n8n workloads should use conservative requests/limits within the remaining ~2.3 GiB memory headroom.

### Controlled PostgreSQL Outage & Recovery Verification
- **PVC Preserved:** `postgres-data-postgres-0` -> `pvc-976176a1-7352-4148-8d3c-984569f7aa83` (`Bound` before and after).
- **During Outage (`postgres` scaled to `0` for 35s):**
  - All 4 backend `EndpointSlice` readiness states transitioned to `false`.
  - `frontend` `EndpointSlice` remained `true` and `http://localhost/api/health` returned `200`.
  - Backend container restart counts remained `0`.
- **After Recovery (`postgres` scaled back to `1`):**
  - All 5 Deployments (`auth-service`, `order-service`, `payment-service`, `incident-service`, `frontend`) and `postgres-0` returned to `1/1 Ready` with `0` restarts.
  - `http://localhost/api/health` returned `200`.
- **Direct Pod Health During Outage (`127.0.0.1` inside each backend Pod):**
  - `auth-service`: `/health/live` = `200`, `/health/ready` = `503`
  - `order-service`: `/health/live` = `200`, `/health/ready` = `503`
  - `payment-service`: `/health/live` = `200`, `/health/ready` = `503`
  - `incident-service`: `/health/live` = `200`, `/health/ready` = `503`
- **Post-Recovery Verification:** All 4 backend `/health/ready` endpoints returned `200`, all 5 Deployments returned `1/1 Ready` with `0` restarts, `postgres-data-postgres-0` (`pvc-976176a1-7352-4148-8d3c-984569f7aa83`) remained `Bound`, demo accounts (`admin.demo@example.com`, `manager.demo@example.com`) remained intact, and `http://localhost/api/health` returned `200`.
- **Headroom Clarification:** The ~2.3 GiB figure represents *theoretical request-based memory headroom* (`3803356Ki` allocatable minus configured Pod memory requests), not actual measured available memory (Metrics Server is not installed).

## Step 82 — Network Policies and Security
- **CNI Enforcement Test:** Tested in isolated `netpol-test` namespace; `default-deny-ingress` did not block TCP `8080` (`CONNECT:OK` before and after). Docker Desktop CNI does not enforce `NetworkPolicy`; therefore policies were **validated via dry-run** but **not applied** to `incidentops`.
- **Manifests Created:**
  - `infrastructure/kubernetes/network/default-deny-policies.yaml`
  - `infrastructure/kubernetes/network/application-network-policies.yaml`
- **Security Audit:** All 5 application Deployments run as non-root (`1000:1000`), `readOnlyRootFilesystem: true`, `automountServiceAccountToken: false`; all backend Services and PostgreSQL are `ClusterIP`; `incidentops` has no custom Roles/RoleBindings.
- Full report: `docs/security/kubernetes-security-report.md`.

## Step 83 — Self-Healing, Scaling and Integration Validation

### Restart Analysis
- `postgres-0` (`RESTARTS: 6`) last termination reason was `Completed` (`exitCode: 0`) with previous logs showing `database system is shut down` cleanly at `2026-12-29 12:12:33.566 UTC`, confirming a graceful host/Docker Desktop restart rather than `OOMKilled` or an application crash.

### Self-Healing (`order-service`, 1 Replica)
- Deleted `order-service-588595c7c9-dcsj5` (`UID: 435bd738-4669-4b87-b30b-72051331f0f`).
- ReplicaSet reconciled and created `order-service-588595c7c9-sc87s` (`UID: 3ca28aad-d9a6-4aae-b839-48638b66ea45`) in **`57.41s`** (`EndpointSlice` `10.1.0.69` `ready=true`, `/health/ready` `200`).
- Note: A single-replica Deployment experiences temporary unavailability during Pod replacement; zero downtime is not claimed.

### Manual Horizontal Scaling (`order-service`, 1 -> 2 -> 1)
- Scaled `order-service` to `2` replicas (`order-service-588595c7c9-sc87s` `10.1.0.69` and `order-service-588595c7c9-6hd79` `10.1.0.70`, both `ready=true`).
- Deleted `order-service-588595c7c9-6hd79` while `sc87s` remained available; 10/10 `http://order-service:3002/health/ready` requests succeeded (`ok=10 fail=0`), and Kubernetes restored 2/2 Ready in **`12.15s`**.
- Restored `order-service` to `1` replica (`kubectl scale deployment/order-service -n incidentops --replicas=1`).
- Automatic horizontal scaling (HPA) is not implemented, and single-node Docker Desktop does not provide multi-node high availability.

### PostgreSQL Persistence
- Created temporary table `step83_persistence_test` in `incident_db`, inserted `'k8s-persistence-ok'`, and gracefully deleted `pod/postgres-0`.
- `postgres-0` recovered in **`16.09s`** with new `UID: e80d41cd-9562-4477-8862-7ede87347ca8`, preserving `postgres-data-postgres-0` (`pvc-976176a1-7352-4148-8d3c-984569f7aa83`, `Bound`) and `'k8s-persistence-ok'`. All 4 backend `/health/ready` endpoints returned `200`.

### Final Integration & Cluster State
- All 4 backend services returned `200` for `/health`, `/health/live`, `/health/ready`, and `/metrics`.
- Through Traefik (`http://localhost`): `/api/health` `200`, login `200`, `/api/services/health` `200` (4 `healthy`), successful payment -> `order=paid`, failed payment -> `order=confirmed` + `1` `application` incident, logout `200`.
- All 5 Deployments (`1/1`), `postgres-0` (`1/1`), `traefik` (`1/1`), and 4 migration Jobs (`Complete`) are healthy; no `NetworkPolicy` is applied in `incidentops`.
