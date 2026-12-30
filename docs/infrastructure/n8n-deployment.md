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
