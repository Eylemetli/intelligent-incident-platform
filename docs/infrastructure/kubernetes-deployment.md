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
