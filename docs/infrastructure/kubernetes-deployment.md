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