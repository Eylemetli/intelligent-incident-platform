# n8n Deployment (Step 93 — Automation Infrastructure)

## 1. Architecture & Image
- **Namespace:** `automation`
- **Image:** `docker.n8n.io/n8nio/n8n@sha256:d02752c6ab446ae9db8deec2f9cc887c378f77cdcad31650814df936b7386dfb` (n8n `2.44.6`, pinned by digest)
- **Execution Mode:** `regular`, SQLite database (`/home/node/.n8n`), `Europe/Istanbul` timezone, `Recreate` deployment strategy (`1` replica).
- **Manifests:**
  - `infrastructure/kubernetes/automation/n8n-configmap.yaml`
  - `infrastructure/kubernetes/automation/n8n-secret.yaml.example` (actual `n8n-secret` created locally via `System.Security.Cryptography.RandomNumberGenerator`, never committed)
  - `infrastructure/kubernetes/automation/n8n-pvc.yaml` (`2Gi` `ReadWriteOnce` `hostpath` PVC `n8n-data`)
  - `infrastructure/kubernetes/automation/n8n-deployment.yaml`
  - `infrastructure/kubernetes/automation/n8n-service.yaml` (`ClusterIP` on port `5678`)

## 2. Security & Resources
- **SecurityContext:** `runAsNonRoot: true`, `runAsUser: 1000`, `runAsGroup: 1000`, `fsGroup: 1000`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`.
- **Resources:** `requests: 100m CPU / 256Mi memory`, `limits: 500m CPU / 512Mi memory`.
- **Probes:** `startupProbe` (`/healthz`), `readinessProbe` (`/healthz/readiness`), `livenessProbe` (`/healthz`) on port `5678`.
- **Secret Backup:** Back up `N8N_ENCRYPTION_KEY` from `secret/n8n-secret` in `automation` securely; losing it renders stored n8n credentials unreadable.

## 3. Local Access
```powershell
kubectl port-forward --address 127.0.0.1 -n automation svc/n8n 5678:5678
```
Open `http://localhost:5678` in the browser to create the initial owner account.

## 4. Verification & Limitations
- **Endpoints:** `/healthz` → `200`, `/healthz/readiness` → `200`, `/` (editor) → `200`.
- **Persistence:** `pvc/n8n-data` (`pvc-05b993ff-34ee-4b54-aece-305e956f9d49`) remained `Bound` across controlled Pod deletion and recreation. Workflow and credential persistence will be verified after importing real workflows in the next step.
- **Regression:** All 5 `incidentops` Deployments, `postgres-0`, and `http://localhost/api/health` (`200`) remain healthy.

## Step 94 — Workflow Migration & Credential Preparation
- **Workflow Inventory:**
  1. `infrastructure/n8n/workflows/notifications.json` (`Incident Automation - Notifications`, `6` nodes) — **Import 1st**.
  2. `infrastructure/n8n/workflows/notification-worker.json` (`Incident Automation - Notification Worker`, `13` nodes) — **Import 2nd**; remap `Send Notification` (`Execute Sub-workflow`) to the newly imported `Incident Automation - Notifications` workflow ID.
  3. `infrastructure/n8n/workflows/alertmanager-webhook.json` (`Incident Automation - Alertmanager Webhook`, `10` nodes) — **Import 3rd**.
- **Kubernetes URL Migration:** Replaced `http://host.docker.internal:3004` with `http://incident-service.incidentops.svc.cluster.local:3004` in `alertmanager-webhook.json` and `notification-worker.json` (verified `200 OK` from `n8n` pod to `/health/ready`).
- **Required Credentials (configure manually in n8n UI at `http://localhost:5678`):**
  - `httpHeaderAuth` (Incident Service): Header Name `X-Service-Key`, Value from `incidentops-secrets` (`INTERNAL_SERVICE_KEY`). Assign to `Send Alert to Incident Service`, `Claim Notification Deliveries`, `Renew Notification Lease`, `Mark Notification As Failed`, `Mark Notification As Sent`.
  - `httpHeaderAuth` (Alertmanager Webhook): Header Name `X-Webhook-Key`, Value = shared webhook secret. Assign to `Webhook` node in `alertmanager-webhook.json`.
  - `smtp`: Gmail/SMTP credentials for `Send Incident Email` in `notifications.json`.
  - `telegramApi`: Telegram Bot Token for `Send Incident Telegram` in `notifications.json`.
- **Persistence Verification Plan (after user import & credential setup):**
  1. Delete `n8n` pod (`kubectl delete pod -n automation -l app.kubernetes.io/name=n8n`) and wait for `1/1 Ready`.
  2. Re-open `http://localhost:5678` and confirm all 3 workflows and credential references remain intact.
- **Note:** Do not activate or publish workflows yet.

### Step 94 Validation & Resource Optimization
- **Resource Optimization:** Updated `n8n-deployment.yaml` to `100m` CPU request / `1000m` CPU limit and `384Mi` memory request / `768Mi` memory limit (previous `512Mi` limit caused an `OOMKilled` event with exit code `137`), updated startup/readiness/liveness probes, and set `N8N_RUNNERS_GRANT_TOKEN_TTL=120`.
- **Migrated Workflows & Subworkflow Mapping:** Imported `Incident Automation - Notifications`, `Incident Automation - Notification Worker` (remapped `Send Notification` subworkflow reference), and `Incident Automation - Alertmanager Webhook` using `http://incident-service.incidentops.svc.cluster.local:3004`.
- **Manually Configured Credentials:** `IncidentOps Internal Service Key`, `Alertmanager Webhook Key`, `IncidentOps Gmail SMTP`, and `IncidentOps Telegram Bot`.
- **Observed Persistence Test Results:**
  - Previous pod `n8n-746c89fd9-6bvhg` (`51m` uptime, `0` restarts) was replaced by `n8n-746c89fd9-vxk9s` (`Running`, `1/1 Ready`, `0` restarts) with rollout completing successfully.
  - PVC `n8n-data` (`2Gi`, `Bound`) retained the same volume ID; all 3 workflows and credential records remained available after pod recreation and port-forward restart.
- **Limitations:** Active workflow load testing has not been performed; credential record persistence does not prove successful authentication after restart; actual notification delivery and Alertmanager integration remain pending.

### Step 95 Finalization — Alertmanager Webhook Integration
- Updated `infrastructure/n8n/workflows/alertmanager-webhook.json` (`Validate Alert Payload` and `Normalize Alerts`) to read `alert.labels?.source_service ?? alert.labels?.service` while preserving legacy `service` label compatibility.
- Verified end-to-end Alertmanager → n8n (`X-Webhook-Key`) → Incident Service incident creation and auto-resolution during a controlled `order-service` outage.
- **Limitations:** Actual email/Telegram delivery, automated remediation, and active-load stability testing remain pending.

## Step 96 — Alert Validation, Normalization & Severity Verification
- **Test Suite:** `infrastructure/n8n/tests/alertmanager-webhook.test.mjs` (executes the exact `Validate Alert Payload` and `Normalize Alerts` `jsCode` from `alertmanager-webhook.json` with a mocked `$input`).
- **Command:** `node infrastructure/n8n/tests/alertmanager-webhook.test.mjs`
- **Results:** `23/23` passed (`0` failed), covering all 10 Prometheus alert types (`ServiceDown`, `HighCPUUsage`, `HighMemoryUsage`, `HighHTTPErrorRate`, `HighResponseLatency`, `PodRestartDetected`, `DeploymentUnavailable`, `NodeNotReady`, `NodePressure`, `PersistentVolumeNotBound`), `firing`/`resolved` states, zero-value `endsAt`, `source_service` vs legacy `service` precedence, and invalid payload rejections (`valid: false`).
- **Limitations:** `resource_type` and `resource_name` are not forwarded in the current Incident Service DTO (`CreateMonitoringAlertDto`), which is preserved without schema expansion.

## Step 97 — Automatic Incident Creation & Resolution Lifecycle Verification
- **Incident Service Unit & Mocked Integration Tests:**
  - Command: `pnpm --dir backend/incident-service test -- --testPathPatterns="monitoring-alerts|incidents"`
  - Results: `3` suites passed, **`52/52` tests passed** (`incidents.controller.spec.ts`, `incidents.service.spec.ts`, `incidents.integration.spec.ts` — mocked TypeORM/unit tests).
  - Verified lifecycle contract: `firing` alert creates an `open` `monitoring` incident; matching `resolved` alert updates it to `resolved` with `resolvedAt` populated; `alertName`, `sourceService`, `severity`, `fingerprint`, and `startsAt` are preserved; independent alerts create separate incidents; missing/invalid `X-Service-Key` is rejected (`401`).
- **n8n Normalization Tests (Step 96):** `node infrastructure/n8n/tests/alertmanager-webhook.test.mjs` → `23/23` passed.
- **Limitations:** These Jest runs are mocked unit/integration tests rather than live PostgreSQL database integration tests; live end-to-end `firing` → `resolved` behavior was previously verified in Step 95 during the controlled `order-service` outage.
- **Frontend Status Mapping:** `frontend/src/features/incidents/__tests__/incidents.test.tsx` verifies `"open"` (`"Açık"`) and `"resolved"` (hides `"Çözüldü İşaretle"`).
- **Missing Backend Unit Test Coverage (explicitly noted):** `incidents.service.spec.ts` and `incidents.integration.spec.ts` do not currently have dedicated unit tests for (1) a new outage after a previous resolution, (2) a `resolved` alert arriving before `firing`, or (3) a late `firing` alert arriving after resolution of the same lifecycle.

## Step 98 — Alert Deduplication & Notification Delivery Verification
- **Incident Service Full Test Suite:**
  - Command: `pnpm --dir backend/incident-service test`
  - Results: `16` suites passed, **`222/222` tests passed** (mocked unit/integration tests, including `notifications.service.spec.ts` and `notifications.controller.spec.ts`).
- **n8n Normalization Tests:** `node infrastructure/n8n/tests/alertmanager-webhook.test.mjs` → `23/23` passed.
- **Verified Contracts (via unit tests & static inspection):**
  - **Severity Routing:** `low` → no notification; `medium` → `email`; `high` / `critical` → `email` + `telegram`.
  - **Delivery Lifecycle:** `pending` → `processing` (lease-based claim & renewal) → `sent` / `failed` with retry scheduling, max attempts, expired lease recovery, stale lease rejection, and resolution notifications waiting for opening notification.
- **Limitations:**
  - External notification delivery is **at-least-once** (not exactly-once): if an external provider (SMTP/Telegram) accepts a message but persisting `sent` fails, a duplicate delivery can occur on retry.
  - Real PostgreSQL concurrency and live Notification Worker / SMTP / Telegram execution were not run in this step.
- **Step 98 Regression Tests Added (`incidents.service.spec.ts`):**
  - `aynı fingerprint fakat farklı startsAt ile gelen yeni kesinti için yeni incident oluşturmalı`
  - `aynı yaşam döngüsünde çözülmeden sonra gelen geç firing alarmı incidenti yeniden açmamalı`
  - (Existing tests in `incidents.service.spec.ts` already cover `firing öncesinde resolved gelirse resolved incident oluşturmalı` and `eşzamanlı resolved bildirimlerinde ilk çözülme tarihi korunmalı`.)
  - Updated Incident Service test count: **`16` suites, `224/224` passed**.

## Steps 99 & 100 — Live Gmail & Telegram Notification Integration
- **Gmail SMTP:** Gmail SMTP credential configured; runtime sender and recipient addresses set in `Send Incident Email`. Isolated synthetic test succeeded (`250 2.0.0 OK`, `1` accepted, `0` rejected, inbox delivery confirmed); temporary pinned test data removed.
- **Telegram:** Telegram Chat ID configured in `Send Incident Telegram`; `Incident Automation - Notifications` sub-workflow published.
- **Stale Sub-Workflow Reference Troubleshooting:** Initial manual `Notification Worker` execution claimed `5` deliveries but failed with `Workflow does not exist` when invoking `Send Notification`. Reselecting `Incident Automation - Notifications` in the `Send Notification` (`Execute Sub-workflow`) node and saving resolved the reference.
- **Live Delivery & Scheduling:** Subsequent manual execution and published `Notification Worker` (`10s` schedule) delivered real Gmail and Telegram messages, transitioning queued opening and resolution notifications to `sent` with populated delivery timestamps while retaining retry eligibility for failed deliveries. IncidentOps notification UI refreshed automatically.
- **Limitations:** External notification delivery remains at-least-once (duplicates can occur if a provider accepts a message but persisting `sent` fails); long-duration active-load stability and real PostgreSQL concurrency testing remain pending.

## Step 101 — Least-Privilege Kubernetes RBAC (Prepared, Not Applied)
- **Manifest:** `infrastructure/kubernetes/automation/n8n-remediation-rbac.yaml`
  - `ServiceAccount/n8n-remediation` (`automation`, `automountServiceAccountToken: false`).
  - `Role/n8n-deployment-restart` (`incidentops`): `apps/deployments` `get`, `patch` restricted via `resourceNames` to `auth-service`, `order-service`, `payment-service`, `incident-service`.
  - `RoleBinding/n8n-remediation-restart` (`incidentops`): binds `n8n-deployment-restart` to `ServiceAccount/n8n-remediation` (`automation`).
- **Projected Token & CA Design:** Mount a short-lived `projected` ServiceAccount token (`expirationSeconds: 600`) and cluster CA (`/var/run/secrets/kubernetes.io/serviceaccount/ca.crt`) only when remediation is enabled; never create permanent token Secrets or store tokens in workflow JSON.
- **Security Limitation:** Kubernetes RBAC cannot restrict `patch` to only `spec.template.metadata.annotations["kubectl.kubernetes.io/restartedAt"]`; strict target allowlisting and request construction are required.
- **Manual Deployment & Verification Commands:**
  ```powershell
  kubectl apply --dry-run=server -f infrastructure/kubernetes/automation/n8n-remediation-rbac.yaml
  kubectl apply -f infrastructure/kubernetes/automation/n8n-remediation-rbac.yaml
  kubectl auth can-i patch deployments/order-service -n incidentops --as=system:serviceaccount:automation:n8n-remediation
  kubectl auth can-i get secrets -n incidentops --as=system:serviceaccount:automation:n8n-remediation
  # Rollback:
  kubectl delete -f infrastructure/kubernetes/automation/n8n-remediation-rbac.yaml
  ```

### Step 101 Finalization — Applied RBAC & Authorization Verification
- **Applied Resources:** `ServiceAccount/n8n-remediation` (`automation`, `SECRETS=0`), `Role/n8n-deployment-restart` (`incidentops`), and `RoleBinding/n8n-remediation-restart` (`incidentops`).
- **Authorization Checks (`kubectl auth can-i`):**
  - `8/8` positive checks passed (`get` and `patch` on `auth-service`, `order-service`, `payment-service`, `incident-service`).
  - `10/10` negative checks returned `no` (Secret access, Pod deletion, `frontend` patch, PostgreSQL StatefulSet patch, Deployment deletion/creation, `scale` subresource patch, RoleBinding creation, `monitoring` Deployment patch, and namespace deletion with expected non-namespace-scoped warning).
- **Status & Limitations:** RBAC resources are applied and verified, but `n8n-remediation` is not yet attached to `n8n` and automated remediation is not enabled; `patch` cannot be restricted to restart annotations by RBAC alone.

## Step 102.2 — ServiceAccount & Projected Token Integration (Applied & Verified)
- **Configuration (`infrastructure/kubernetes/automation/n8n-deployment.yaml`):**
  - Attached `serviceAccountName: n8n-remediation` while preserving `automountServiceAccountToken: false`.
  - Added read-only `projected` volume `kube-api-access` (`defaultMode: 0440`) mounted at `/var/run/secrets/kubernetes.io/serviceaccount`:
    - `serviceAccountToken` (`path: token`, `expirationSeconds: 600`, automatically rotated by kubelet).
    - `configMap` `kube-root-ca.crt` (`key: ca.crt`, `path: ca.crt`) for TLS verification.
- **Status & Verification:** Applied to the cluster; `n8n` rollout succeeded, `n8n-remediation` ServiceAccount is attached, projected `token` and `ca.crt` files are readable, authenticated Kubernetes API `GET` returned `HTTP 200` with TLS verification enabled, and final RBAC spot checks passed. Automated remediation remains unimplemented and disabled.
- **Manual PowerShell Validation & Rollback Commands:**
  ```powershell
  kubectl apply -f infrastructure/kubernetes/automation/n8n-deployment.yaml
  kubectl rollout status deployment/n8n -n automation --timeout=120s
  kubectl get pod -n automation -l app.kubernetes.io/name=n8n -o jsonpath="{.items[0].spec.serviceAccountName}"
  kubectl exec -n automation deployment/n8n -- ls -la /var/run/secrets/kubernetes.io/serviceaccount/token /var/run/secrets/kubernetes.io/serviceaccount/ca.crt
  # Read-only API check without printing token:
  kubectl exec -n automation deployment/n8n -- node -e "const fs=require('fs'),https=require('https');const tok=fs.readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token','utf8').trim();const ca=fs.readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt');https.get('https://kubernetes.default.svc/apis/apps/v1/namespaces/incidentops/deployments/order-service',{ca,headers:{Authorization:'Bearer '+tok}},r=>console.log('K8S_API_GET:',r.statusCode));"
  # Rollback:
  kubectl rollout undo deployment/n8n -n automation
  ```

## Step 102.3 — Persistent Remediation Records & Migration (Applied and Verified)
- **Entity & Enums:** `backend/incident-service/src/incidents/entities/remediation-attempt.entity.ts` (`remediation_attempts` table, `RemediationStatus`: `pending`, `running`, `verification_pending`, `succeeded`, `failed`, `skipped`; `RemediationAction`: `deployment_restart`).
- **Migration:** `backend/incident-service/src/database/migrations/1797300000000-CreateRemediationAttempts.ts` (with `uq_remediation_attempts_idempotency_key`, `uq_remediation_attempts_incident_attempt`, `uq_remediation_attempts_active_target` partial unique index, `chk_remediation_attempts_attempt_positive`, `ON DELETE RESTRICT` FK to `incidents`).
- **Applied & Verified Results:**
  - `incident-service` build succeeded; `17/17` Jest suites (`228/228` mocked tests) passed; `incidentops/incident-service:dev` image built.
  - PostgreSQL backup created outside the repository and verified readable via `pg_restore --list` (full restore not tested).
  - Migration `CreateRemediationAttempts1797300000000` applied and committed; all `14` columns, enums, constraints, and indexes verified in PostgreSQL.
  - `11/11` PostgreSQL runtime constraint assertions passed in an isolated `ROLLBACK` transaction; post-test counts: `8` incidents, `24` notification deliveries, `0` remediation attempts.
  - `incident-service` rollout succeeded (`1/1 Ready`, `0` restarts), `/health/live` → `200`, `/health/ready` → `200` (`1 ms` PostgreSQL response time). A transient database health-check timeout / `503` was observed earlier; subsequent checks succeeded, root cause unconfirmed.
- **Pending:** Automated remediation remains unimplemented and disabled; n8n workflows remain unpublished; concurrent request testing, cooldown enforcement, remediation APIs, restart execution, and recovery verification are not yet implemented.
- **Manual Migration & Deployment Commands:**
  ```powershell
  docker build -t incidentops/incident-service:dev -f backend/incident-service/Dockerfile backend/incident-service
  kubectl delete job incident-migration -n incidentops --ignore-not-found
  kubectl apply -f infrastructure/kubernetes/backend/incident-migration-job.yaml
  kubectl wait --for=condition=complete job/incident-migration -n incidentops --timeout=60s
  kubectl exec -n incidentops postgres-0 -- psql -U incident_user -d incident_management_db -c "\d remediation_attempts"
  kubectl rollout restart deployment/incident-service -n incidentops
  kubectl rollout status deployment/incident-service -n incidentops --timeout=90s
  ```

## Step 102.4.2 — Remediation Feature Flag & Configuration (Implemented Locally, Not Applied)
- **Centralized Parser:** `backend/incident-service/src/config/remediation.config.ts` (`parseRemediationConfig`), using safe defaults for missing variables and failing closed (disabling remediation) on any invalid value:
  - `REMEDIATION_ENABLED=false` (strict boolean)
  - `REMEDIATION_COOLDOWN_SECONDS=900` (integer `60..86400`)
  - `REMEDIATION_MAX_ATTEMPTS_PER_INCIDENT=1` (integer `1..5`)
  - `REMEDIATION_EVIDENCE_MAX_AGE_SECONDS=60` (integer `1..60`)
  - `REMEDIATION_CLAIM_LEASE_SECONDS=60` (integer `30..300`)
- **Security Decisions:** Initial allowlist is `auth-service`, `order-service`, `payment-service` (`incident-service` excluded; remove from RBAC before activation); dedicated `REMEDIATION_SERVICE_KEY`; hashed claim tokens; ambiguous K8s PATCH blocks further remediation until reconciliation.
- **Runtime & Deployment Integration:** `remediationConfig` (`registerAs('remediation', ...)`) is loaded in `AppModule` (`ConfigModule.forRoot({ load: [remediationConfig] })`), emitting sanitized `Logger.warn` messages on invalid values without blocking startup; `incident-deployment.yaml` maps all 5 `REMEDIATION_*` keys from `incidentops-config` via `configMapKeyRef` (still local, not applied).

## Step 102.4.3 — Remediation Policy Service (Implemented Locally, Not Applied)
- **Files:** `backend/incident-service/src/incidents/remediation-policy.types.ts` and `remediation-policy.service.ts` (`RemediationPolicyService`, deterministic, side-effect-free).
- **Allowlist:** `auth-service`, `order-service`, `payment-service` (`incident-service` explicitly rejected). Action: `deployment_restart` only.
- **Policy Rules:** Requires `REMEDIATION_ENABLED=true`, `monitoring` source, `open`/`investigating` status, `high`/`critical` severity, `ServiceDown`/`DeploymentUnavailable` alert, fresh (`<= evidenceMaxAgeSeconds`) corroborated evidence (`postgresHealthy`, `nodeReady`, `!nodePressure`, healthy peers, and target-specific outage).
- **Note:** Policy approval does not authorize or execute a restart; transactional locking, cooldowns, and claim tokens will be added in Step 102.4.4.
- **Safety Hardening:** `RemediationPolicyService` now requires explicit `'unhealthy'` (not `'healthy'` or `'unreachable'`) liveness + `'unhealthy'` readiness + `availableReplicas === 0` (`desiredReplicas > 0`, not transitioning), per-signal freshness (`<= evidenceMaxAgeSeconds`), and explicit `'healthy'` status for PostgreSQL, node conditions (`Ready`, `MemoryPressure`, `DiskPressure`, `PIDPressure`), and all non-target monitored services (`auth-service`, `order-service`, `payment-service`, `incident-service`).
- **Alert Occurrence & Independent Evidence:** `RemediationPolicyService` binds `alertFingerprint`, `alertStartsAt`, `deploymentNamespace` (`incidentops`), and requires `independentFailureObserved === 'unhealthy'`. **Monitoring Audit:** Prometheus `up`, `kube_deployment_status_replicas_available`, and `kube_node_status_condition` are **Supported**; independent per-container application failure signals beyond `/health/live` remain **Missing/Unverified** on Docker Desktop cAdvisor.

## Step 102.4.4.1 — Remediation Schema Extension (Implemented Locally, Not Applied)
- **Entity & Migration:** Added `claimTokenHash` (`varchar(64)`, `select: false`, SHA-256 hex), `leaseExpiresAt` (`timestamptz`), and `failureCode` (`varchar(64)`) to `RemediationAttempt` via `1797400000000-AddRemediationOwnershipFields.ts`.
- **Ownership & Lease Rules:** Plaintext claim tokens are never stored; expired `running` leases do not automatically return to `pending` and ambiguous K8s PATCH outcomes block retries until reconciliation.
- **Runtime Registration & Hash Constraint:** Registered `RemediationAttempt` in `AppModule` `TypeOrmModule.forRootAsync` (`synchronize: false`) and added `chk_remediation_attempts_claim_token_hash_format` (`IS NULL OR ~ '^[0-9a-f]{64}$'`); future remediation APIs must use explicit response DTOs that never expose `claimTokenHash`.

## Step 102.4.4.2 — Transactional Remediation Authorization (Implemented Locally, Not Deployed)
- **Service:** `backend/incident-service/src/incidents/remediations.service.ts` (`RemediationsService.authorize`), registered in `IncidentsModule`.
- **Transaction Flow:** Checks `REMEDIATION_ENABLED` fail-closed → validates inputs → `DataSource.transaction`: acquires `pg_advisory_xact_lock(hashtext('remediation:' || targetService))` → `SELECT ... FOR UPDATE` on `Incident` → checks `idempotencyKey` (replay/conflict) → evaluates `RemediationPolicyService` → checks active attempts (`pending|running|verification_pending`) → checks cooldown (`COALESCE(restart_requested_at, started_at, created_at)`) → checks `maxAttemptsPerIncident` (excluding `skipped`) → allocates monotonic `attemptNumber` → saves `pending` `RemediationAttempt`.
- **Concurrency & Safety:** Handles PostgreSQL `23505` outside the aborted transaction; strips `claimTokenHash` from returned objects. Real concurrent PostgreSQL session tests remain for a later verification step.
- **Safety Corrections:** `IDEMPOTENT_REPLAY` returns `authorized: false` (authorization is not execution permission; a separate claim is required); `SafeRemediationAttempt` uses explicit allowlisted field mapping (excluding `claimTokenHash`, `idempotencyKey`, and `failureReason`); `uq_remediation_attempts_incident_attempt` `23505` maps to `CONCURRENCY_CONFLICT`.

## Step 102.4.4.3 — Secure Remediation Claim & State Management (Implemented Locally, Not Deployed)
- **Claim & Ownership (`RemediationsService.claim`):** Re-checks `REMEDIATION_ENABLED`, acquires `pg_advisory_xact_lock` → `Incident` lock → `RemediationAttempt` lock, re-evaluates `RemediationPolicyService`, atomically transitions `pending` → `running`, generates 32-byte `randomBytes` token, stores only SHA-256 hex in `claimTokenHash`, and returns plaintext `claimToken` once.
- **Outcome Reporting (`reportAccepted`, `reportFailed`, `reportAmbiguous`):** Verifies `claimToken` via `timingSafeEqual`. `reportAccepted` transitions `running` → `verification_pending` (sets `restartRequestedAt`, not `completedAt`); `reportFailed` transitions `running` → `failed` (allowlisted `failureCode`, `completedAt`); `reportAmbiguous` keeps `running` (blocking) without `completedAt`.
- **Note:** Claim tokens provide application-level ownership only, not Kubernetes-level fencing.
- **Safety Corrections:** `reportFailed` and `reportAmbiguous` use fixed server-controlled `FAILURE_DESCRIPTIONS` (never caller-provided text); ambiguous outcomes block subsequent `reportFailed` (`OUTCOME_CONFLICT`) and conflicting ambiguous codes (`OUTCOME_CONFLICT`); `claimToken` requires exact 64-char lowercase hex format; `claim` revalidates locked attempt identity against the discovered incident.

## Step 102.4.5.2 — Dedicated Remediation Authentication Guard (Implemented Locally, Not Deployed)
- **Guard:** `backend/incident-service/src/auth/guards/remediation-internal.guard.ts` (`RemediationInternalGuard`), registered in `IncidentsModule`.
- **Authentication:** Requires `X-Remediation-Service-Key` matching `REMEDIATION_SERVICE_KEY` (>= 32 chars, distinct from `INTERNAL_SERVICE_KEY` and `JWT_SECRET`, `timingSafeEqual`, rejects duplicates/arrays/commas/control chars). Missing key fails closed on remediation endpoints without blocking `incident-service` startup.
- **Kubernetes:** `incident-deployment.yaml` references `REMEDIATION_SERVICE_KEY` from `incidentops-secrets` with `optional: true`.
- **Example Secret:** `infrastructure/kubernetes/config/app-secrets.yaml.example` intentionally sets `REMEDIATION_SERVICE_KEY: ""` so the template remains non-operational until a real >=32-char secret is provisioned.

## Step 102.4.5.3 — Internal Remediation Request DTOs (Implemented Locally, Not Deployed)
- **DTOs:** `backend/incident-service/src/incidents/dto/remediations.dto.ts` (`AuthorizeRemediationDto`, `ClaimRemediationDto` + `assertEmptyClaimBody`, `ReportAcceptedDto`, `ReportFailedDto`, `ReportAmbiguousDto`).
- **Validation:** Enforces strict allowlists (`auth-service`, `order-service`, `payment-service`; `deployment_restart`), 64-char lowercase hex `claimToken`, allowlisted `failureCode`s, and rejects `evidence`, `now`, `failureReason`, or unknown fields without exposing token values in error messages.
- **Trust Boundary & Controller Requirements:** HTTP DTOs remain separate from `AuthorizeRemediationInput` / `ClaimRemediationInput`; trusted server-side evidence is mandatory before `authorize()` or `claim()` (failing closed if unavailable even when `REMEDIATION_ENABLED=true`). Empty claim body validation must inspect the raw body before transformation. Future remediation controllers must sanitize validation errors (global `ValidationPipe` includes unknown property names in 400 messages) and set `Cache-Control: no-store`. Implementation remains local and not deployed.
- **Execution Trust Boundary:** A valid claim token and an allowlisted failure code do not independently prove definitive Kubernetes request rejection. A trusted execution adapter is required before automated remediation can be enabled.

## Step 102.4.5.4.1 — Secure Remediation HTTP Validation Layer (Implemented Locally, Not Applied)
- **Scoped Components:** `createRemediationHttpMiddleware` (`middleware/remediation-http.middleware.ts`, mounted at `/internal/remediations`), `RemediationHttpExceptionFilter` (`filters/remediation-http-exception.filter.ts`), `NoStoreInterceptor` (`interceptors/no-store.interceptor.ts`), and `EmptyClaimBodyPipe` (`pipes/empty-claim-body.pipe.ts`).
- **Dependency & Parser Architecture:** Uses `body-parser` (`2.4.0`, declared directly in `backend/incident-service/package.json`) with `bodyParser.json({ strict: true, limit: 100 * 1024, verify })`. Custom stream parsing and `req._body` were removed.
- **Bootstrap & Registration Order:** `main.ts` initializes NestJS with `{ bodyParser: false }`, applies `helmet()` and `enableCors(...)` first, mounts `createRemediationHttpMiddleware()` on `/internal/remediations`, and wraps default `bodyParser.json()` / `bodyParser.urlencoded({ extended: true })` to skip `isRemediationPath(req.path)` (preventing duplicate parsing). `ValidationPipe` and `GlobalExceptionFilter` remain unchanged.
- **Parser-Level & Controller-Level Protections:**
  - Sets `Cache-Control: no-store` before parsing; accepts genuinely absent bodies (`Content-Length: 0` or omitted without `Transfer-Encoding`) and `{}` for claim requests.
  - When a body is present, requires `Content-Encoding: identity` (or omitted) and `Content-Type: application/json` (allowing only `charset=utf-8`), returning sanitized `415 Unsupported Media Type` otherwise.
  - `verify` hook validates strict UTF-8 via `TextDecoder('utf-8', { fatal: true })` and rejects non-empty whitespace-only bodies (`400 Bad Request`); oversized payloads (`> 100 KiB`) return `413 Payload Too Large`.
  - `RemediationHttpExceptionFilter` handles controller-scoped error responses (`400`/`401`/`500`) with `Cache-Control: no-store`; `NoStoreInterceptor` sets `Cache-Control: no-store` on successful controller responses. `EmptyClaimBodyPipe` rejects empty and non-empty arrays and objects containing unexpected fields. Unrelated endpoints preserve existing JSON and URL-encoded parsing behavior.
  - Parser protections apply to application-level requests; transport-level failures (such as invalid HTTP framing or premature socket resets) may occur before middleware execution.
- **Regression & Production Status:** All 23/23 Jest suites (383/383 tests, including `node:http` raw tests for missing `Content-Type`, chunked transfer encoding, invalid UTF-8, and client-aborted requests) pass locally. Production remediation controllers are not yet implemented, and changes are not deployed to Kubernetes.

## Step 102.4.5.4.2 — Remediation Controller and Secure Read Endpoint (Implemented Locally, Not Applied)
- **Endpoint Contract:** `GET /internal/remediations/:id` in `RemediationsController` (`backend/incident-service/src/incidents/remediations.controller.ts`), registered in `IncidentsModule`. Not exposed via frontend BFF or external ingress.
- **Authentication & Validation:** Protected at controller scope by `RemediationInternalGuard` (`X-Remediation-Service-Key`), `RemediationHttpExceptionFilter`, and `NoStoreInterceptor`. Validates `:id` with `ParseUUIDPipe`.
- **Read-Only Service & Feature Flag Behavior:** `RemediationsService.getAttemptById(id)` queries `RemediationAttempt` without transactions or write locks, works when `REMEDIATION_ENABLED=false`, and returns `SafeRemediationAttempt` (excluding `claimToken`, `claimTokenHash`, `idempotencyKey`, and `failureReason`).
- **Error Responses:** Sanitized `400` (invalid UUID), `401` (missing/invalid key or `INTERNAL_SERVICE_KEY`), `404` (nonexistent attempt), and `500` (unexpected DB error), all with `Cache-Control: no-store`.
- **Test & Deployment Status:** Added 2 `RemediationsService.getAttemptById` unit tests and 7 `RemediationsController` HTTP integration tests (24/24 Jest suites, 392/392 tests passing locally). Not deployed to Kubernetes.

## Step 102.4.5.4.3 — Secure Authorize and Claim Endpoints (Implemented Locally, Not Applied)
- **Endpoint Contracts:** Added `POST /internal/remediations/authorize` (`AuthorizeRemediationDto`) and `POST /internal/remediations/:id/claim` (`ParseUUIDPipe`, `EmptyClaimBodyPipe`) to `RemediationsController`.
- **Trusted Evidence Boundary:** `RemediationEvidenceProvider` (`remediation-evidence.provider.ts`) enforces a fail-closed boundary: both `authorize` and `claim` request trusted server-side evidence before calling `RemediationsService.authorize()` or `claim()`. Because the trusted evidence collector is not yet implemented, both endpoints return sanitized HTTP `503` (`{ statusCode: 503, message: 'Request failed' }`) with `Cache-Control: no-store` even when `REMEDIATION_ENABLED=true`.
- **Authentication, Validation & Parser Regression:** Preserves `RemediationInternalGuard`, `RemediationHttpExceptionFilter`, `NoStoreInterceptor`, and `remediation-http.middleware.ts`. Verified that framed non-empty `text/plain` claim requests are rejected with `415` (`no-store`) and never reach the handler.
- **Test & Deployment Status:** Added 10 `RemediationsController` HTTP integration tests covering `authorize` and `claim` (24/24 Jest suites, 402/402 tests passing locally). Outcome reporting endpoints, evidence collection, and execution adapters remain unimplemented; not deployed to Kubernetes.

## Step 102.4.5.4.4 — Secure Outcome Reporting Endpoints (Implemented Locally, Not Applied)
- **Endpoint Contracts:** Added `POST /internal/remediations/:id/accepted` (`ReportAcceptedDto`), `POST /internal/remediations/:id/failed` (`ReportFailedDto`), and `POST /internal/remediations/:id/ambiguous` (`ReportAmbiguousDto`) to `RemediationsController`, each validating `:id` with `ParseUUIDPipe` and rejecting unknown fields, `failureReason`, and cross-category failure codes.
- **Trusted Execution Outcome Boundary:** `RemediationExecutionProvider` (`remediation-execution.provider.ts`) enforces a fail-closed boundary before calling `reportAccepted()`, `reportFailed()`, or `reportAmbiguous()`. Because the trusted execution adapter is not yet implemented, all three endpoints return sanitized HTTP `503` (`{ statusCode: 503, message: 'Request failed' }`) with `Cache-Control: no-store` regardless of `REMEDIATION_ENABLED`.
- **Intended State Transitions:** `accepted` (`running` → `verification_pending`), `failed` (`running` → `failed`), `ambiguous` (remains `running`, blocking).
- **Test & Deployment Status:** Added 17 parameterized/targeted `RemediationsController` HTTP integration tests (24/24 Jest suites, 419/419 tests passing locally). Not deployed to Kubernetes.

## Step 102.4.5.5 — Comprehensive Remediation API and Security Tests (Implemented Locally, Not Applied)
- **JSON Parser Postcondition:** Added a defensive postcondition in `remediation-http.middleware.ts` rejecting `req.body === undefined` after `bodyParser.json()` when a request body is framed (verified with an explicit test-only parser stub, not a naturally occurring HTTP parser bypass). Empty chunked requests (`Transfer-Encoding: chunked`, `""`) are accepted as `{}` by the test-only controller (`200`); the production `claim` endpoint currently fails closed with `503`.
- **Typed Provider Contracts:** `RemediationEvidenceProvider.getTrustedEvidence(request)` binds `authorize` (`incidentId`, `targetService`, `action`) and `claim` (`attemptId`); `RemediationExecutionProvider.verifyOutcome(request)` binds `attemptId`, `outcome`, `claimToken`, and `failureCode` (`ReportFailedInput['failureCode']` / `ReportAmbiguousInput['failureCode']`). Both continue failing closed with `503` in both `REMEDIATION_ENABLED=true` and `false`.
- **Internal API Exposure (Source-Level):** Confirmed `frontend/src/app/api/` has no remediation proxy routes and `frontend-ingress.yaml` does not route `/internal/remediations`; `incident-service` is `ClusterIP` on port `3004`. `NetworkPolicy` manifests exist under `infrastructure/kubernetes/network/` but their enforcement on the current Docker Desktop cluster remains unverified.
- **CORS & Sensitive Logging:** `main.ts` sets `Cache-Control: no-store` on `isRemediationPath(req.path)` before `enableCors(...)` so CORS preflight `OPTIONS` responses carry `no-store`. Tested request/console-logging paths do not expose synthetic sensitive markers; broader runtime logging and network enforcement checks are deferred to Step 102.4.7.
- **Test & Deployment Status:** 24/24 Jest suites, 429/429 tests passing locally. Not deployed to Kubernetes.

## Step 102.4.5.6 — Internal Remediation API Reference & Security Summary (Implemented Locally, Not Applied)

### Consolidated API Reference
All endpoints require `X-Remediation-Service-Key` (>= 32 chars, distinct from `INTERNAL_SERVICE_KEY` and `JWT_SECRET`) and return `Cache-Control: no-store` on all responses (including CORS preflight `OPTIONS`).

| Method & Path | Path Params | Request Body | Current Status (Valid Auth) | Intended Future Behavior |
|---|---|---|---|---|
| `GET /internal/remediations/:id` | `id` (UUID) | None | **Available (`200`)** / `404` | Returns `SafeRemediationAttempt` even when `REMEDIATION_ENABLED=false`. |
| `POST /internal/remediations/authorize` | — | `incidentId`, `targetService`, `action`, `idempotencyKey` | **Fail-closed (`503`)** | Evaluates policy and persists `pending` attempt when `REMEDIATION_ENABLED=true`. |
| `POST /internal/remediations/:id/claim` | `id` (UUID) | Absent or `{}` | **Fail-closed (`503`)** | Claims `pending` → `running`, issues 64-hex `claimToken` once. |
| `POST /internal/remediations/:id/accepted` | `id` (UUID) | `claimToken` | **Fail-closed (`503`)** | Transitions `running` → `verification_pending`. |
| `POST /internal/remediations/:id/failed` | `id` (UUID) | `claimToken`, definitive `failureCode` | **Fail-closed (`503`)** | Transitions `running` → `failed` with server-controlled description. |
| `POST /internal/remediations/:id/ambiguous` | `id` (UUID) | `claimToken`, ambiguous `failureCode` | **Fail-closed (`503`)** | Keeps `running` (blocking) without `completedAt`. |

- **Error Statuses:** `400` (invalid UUID/JSON/DTO/unexpected fields), `401` (missing/invalid/duplicate key or `INTERNAL_SERVICE_KEY`), `404` (missing attempt on `GET`), `413` (`> 100 KiB`), `415` (non-JSON `Content-Type`, unsupported/malformed `charset`, non-`identity` `Content-Encoding`), `500` (sanitized internal error), `503` (trusted provider unavailable).

### Security Controls Summary
- Dedicated `RemediationInternalGuard` (`timingSafeEqual`), strict DTOs (`forbidNonWhitelisted`), scoped `body-parser` (`strict: true`, `100 KiB`, `TextDecoder('utf-8', { fatal: true })`, `req.body === undefined` postcondition), `RemediationHttpExceptionFilter`, `NoStoreInterceptor` + pre-CORS `no-store`, typed `RemediationEvidenceProvider` / `RemediationExecutionProvider` boundaries, `REMEDIATION_ENABLED` fail-closed default, SHA-256 `claimTokenHash` ownership, and transactional idempotency/state machine.

### Remaining Limitations
- Trusted evidence collection and trusted execution adapter are not implemented.
- Real PostgreSQL concurrency verification remains pending in **Step 102.4.6**.
- Pending migrations and backend changes have not been deployed to Kubernetes.
- Runtime network isolation (`NetworkPolicy` enforcement) and external infrastructure logging checks remain pending in **Step 102.4.7**.
- n8n remediation workflow is not implemented; automated remediation must remain disabled.

## Step 102.4.6.1 — Isolated PostgreSQL Concurrency Test Environment (Prepared Locally, Not Started)
- **Isolated Docker Compose:** `infrastructure/docker-compose.remediation-test.yml` defines `incidentops-remediation-pg-test` (`postgres:17@sha256:3b0cda93be7c8dba2ed484d19393d93845dc3dafb88973e248ba8e6d99d784e1`) with `command: ["postgres", "-c", "incidentops.remediation_test_container=true"]`, bound to `127.0.0.1:${REMEDIATION_TEST_DB_PORT:-5439}`, ephemeral `tmpfs` storage, `256m` memory limit, `0.5` CPU, and `pg_isready` healthcheck.
- **Test Database Safety & Harness:** `backend/incident-service/test/remediation-pg-test.harness.ts` (outside `dist/` production build) requires `REMEDIATION_PG_TEST_ENABLED=true`, `host=127.0.0.1`, `username=remediation_test`, `REMEDIATION_TEST_DB_PASSWORD`, and `database=incident_remediation_test`, and verifies `current_database()`, `current_user`, and `incidentops.remediation_test_container='true'` before migrations and inside transactional fixture cleanup (`NotificationDelivery` → `RemediationAttempt` → `Incident`).
- **Dedicated Jest Script:** `pnpm --dir backend/incident-service test` excludes `*.pg-concurrency.spec.ts`; `pnpm --dir backend/incident-service test:remediation-pg` runs `**/*.pg-concurrency.spec.ts` sequentially and fails if no matching tests exist.
- **Manual PowerShell Commands:**
  - Start: `docker compose -f infrastructure/docker-compose.remediation-test.yml up -d --wait`
  - Run tests (Step 102.4.6.2): `$env:REMEDIATION_PG_TEST_ENABLED='true'; $env:REMEDIATION_TEST_DB_USER='remediation_test'; $env:REMEDIATION_TEST_DB_PASSWORD='remediation_test_pw'; $env:REMEDIATION_TEST_DB_NAME='incident_remediation_test'; pnpm --dir backend/incident-service test:remediation-pg`
  - Cleanup: `docker compose -f infrastructure/docker-compose.remediation-test.yml down -v`
- **Status:** Environment prepared and Compose config validated; containers not started and PostgreSQL concurrency tests not yet implemented.

## Step 102.4.6.2 — Real PostgreSQL Remediation Concurrency Tests (Verified Locally on Isolated Test Container)
- **Migrations & Schema:** Applied the full `incident-service` migration chain to `incident_remediation_test` via `runTestMigrations()` (`synchronize: false`); verified `incidents`, `notification_deliveries`, `remediation_attempts`, `migrations`, and ownership columns (`claim_token_hash`, `lease_expires_at`, `failure_code`).
- **Concurrency Scenarios (15/15 Passed x 3 Consecutive Runs):**
  - **Authorization:** Same incident/key (`AUTHORIZED` + `IDEMPOTENT_REPLAY`), different keys with `QueryRunner` `pg_advisory_xact_lock` contention (`AUTHORIZED` + `ACTIVE_ATTEMPT_EXISTS`), different incidents/same service, different target services without global lock, and shared key conflict (`IDEMPOTENCY_CONFLICT`).
  - **Claim & Ownership:** Barrier-synchronized dual claim (1 `claimed: true` with 64-hex token, 1 `INVALID_STATE`), SHA-256 `claimTokenHash` persistence only, invalid token rejection (`INVALID_CLAIM_TOKEN`), and expired running lease non-reclaim / blocking.
  - **Outcome Reporting:** Concurrent `accepted` (`PATCH_ACCEPTED` + `IDEMPOTENT_REPLAY`), concurrent `accepted`/`failed`, concurrent `failed` (`DEFINITIVE_FAILURE_RECORDED` + `IDEMPOTENT_REPLAY`), and `ambiguous` (`AMBIGUOUS_OUTCOME_RECORDED` + `IDEMPOTENT_REPLAY`, blocking `failed` with `OUTCOME_CONFLICT`, allowing `accepted`).
  - **Cooldown, Budget & Rollback:** `COOLDOWN_ACTIVE`, `attemptNumber` increment, `MAX_ATTEMPTS_REACHED`, and lock release after constraint rollback.
- **Remaining Limitations:** Unexpected database error propagation is not tested without production hooks; database concurrency tests do not prove exactly-once Kubernetes restart execution; trusted evidence/execution adapters and Kubernetes deployment remain pending.

## Step 102.4.7 — Kubernetes Deployment & Runtime Validation (Completed)
- **Kubernetes Health & Stability:** All application workloads were Running and Ready before deployment. Earlier widespread probe timeouts and container restarts were observed with ~90% host memory utilization (resource contention suspected, not established as definitive root cause; no resource optimization or infrastructure redesign performed).
- **Database Backup & Migration:** Created `incident-before-102-4-7.dump` (19,028 bytes; `pg_restore` archive listing succeeded; local and pod SHA-256 hashes matched; full restore not tested). Applied `AddRemediationOwnershipFields1797400000000` (7 migrations total); verified all 17 `remediation_attempts` columns, `claim_token_hash`, `lease_expires_at`, `failure_code`, hash-format `CHECK` constraint, and preserved indexes/constraints. Record counts unchanged: 8 incidents, 24 notification deliveries, 0 remediation attempts.
- **Incident Service Deployment:** Docker build succeeded (17/17 steps). Updated ConfigMap (`REMEDIATION_ENABLED=false`, cooldown 900s, max attempts 1, evidence max age 60s, claim lease 60s) and provisioned dedicated `REMEDIATION_SERVICE_KEY` (value not exposed). Rollout succeeded; all 6 remediation routes registered; new pod Running, Ready 1/1, 0 restarts at final check.
- **Runtime API Validation (15/15 Passed):** Health checks 2/2 (DB readiness 2 ms), missing/invalid auth 2/2, auth & request validation 6/6, fail-closed mutation endpoints 5/5 (`503`). `Cache-Control: no-store` verified on tested remediation responses; no tested sensitive values in inspected application logs; DB counts unchanged. `incident-service` remains `ClusterIP` (no external IP); only frontend ingress listed (root `307`, internal remediation path through ingress `404`); test variables cleaned up.
- **Remaining Limitations:** Trusted evidence/execution providers not implemented; Kubernetes remediation execution not enabled/tested; `GET` `200` on existing attempt not runtime-tested (table empty); log and external exposure checks limited in scope; long-term Kubernetes stability not established. Keep remediation disabled and n8n workflows unpublished.

## Step 102.4.8 — Documentation & Final Verification (Finalized, Subject to Final Review)
- Updated `docs/infrastructure/n8n-deployment.md` with Step 102.4.7 deployment and runtime validation results.

## Step 102 — Automated Remediation Workflow Finalization (Completed & Verified)
- **Workflow Architecture (`infrastructure/n8n/workflows/automated-remediation.json`):** Orchestrates `GET /internal/remediations/candidates` → `POST /internal/remediations/authorize` → `POST /internal/remediations/:id/claim` → `POST /internal/remediations/:id/execute` using `X-Remediation-Service-Key` without embedded credentials, claim tokens, or pinned data.
- **Trusted Evidence & Execution Safeguards:** `RemediationEvidenceProvider` collects live Prometheus (`ALERTS`, `kube_deployment_*`, node-scoped `kube_node_status_condition`), Alertmanager (`/api/v2/alerts?active=true`), and direct pod IP `/health/live` & `/health/ready` observations. `RemediationExecutionProvider` enforces atomic `EXECUTION_RESERVED` reservation, `claimTokenHash` ownership, unexpired lease, `resourceVersion` precondition, and `incident-remediation` least-privilege RBAC (`auth-service`, `order-service`, `payment-service`; `n8n-remediation` is `get`-only).
- **Observed Runtime Validation (Step 102.6):**
  - Controlled `order-service` readiness failure (`/tmp/incidentops-controlled-failure`) detected; automated Kubernetes deployment restart executed, creating a new `order-service` pod and recovering to `1/1 Running`.
  - Exactly one remediation attempt recorded for the current alert occurrence with `verification_pending` status.
  - Disabled-mode validation confirmed `GET /internal/remediations/candidates` returns `[]`.
  - Both `REMEDIATION_ENABLED` and `KUBERNETES_REMEDIATION_EXECUTION_ENABLED` are currently `false`, and the n8n workflow is unpublished.
- **Known Limitations:** Intermittent database health timeouts, an unexplained initial workflow authorization-node error, and automated recovery verification and escalation pending **Step 103**.
