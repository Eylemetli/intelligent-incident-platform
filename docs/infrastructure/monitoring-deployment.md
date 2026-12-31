# Monitoring Deployment (Step 84 — Prometheus & kube-prometheus-stack)

## 1. Architecture & Versions
- **Namespace:** `monitoring`
- **Helm Chart:** `prometheus-community/kube-prometheus-stack` pinned at **`96.11.2`** (App Version `v0.96.0`, Prometheus `v3.17.0-distroless`).
- **Enabled Components:** Prometheus Operator, Prometheus Server (`1` replica, `StatefulSet`), `kube-state-metrics`.
- **Intentionally Disabled (until subsequent steps):** Grafana, Alertmanager, Node Exporter, `defaultRules`, and Docker Desktop-incompatible control-plane targets (`kubeControllerManager`, `kubeScheduler`, `kubeEtcd`, `kubeProxy`).
- **Values File:** `infrastructure/kubernetes/monitoring/kube-prometheus-stack-values.yaml`.

## 2. Installation, Upgrade & Rollback
```powershell
C:\Tools\helm\helm.exe repo add prometheus-community https://prometheus-community.github.io/helm-charts
C:\Tools\helm\helm.exe repo update
C:\Tools\helm\helm.exe upgrade --install kube-prometheus-stack prometheus-community/kube-prometheus-stack `
  --version 96.11.2 --namespace monitoring `
  -f infrastructure/kubernetes/monitoring/kube-prometheus-stack-values.yaml --wait --timeout 180s

# Rollback:
C:\Tools\helm\helm.exe uninstall kube-prometheus-stack --namespace monitoring
```

## 3. Resource Requests, Limits & Storage
| Component | CPU Request / Limit | Memory Request / Limit |
|---|---|---|
| `prometheus` | `100m` / `500m` | `256Mi` / `512Mi` |
| `prometheusOperator` | `50m` / `200m` | `64Mi` / `128Mi` |
| `kube-state-metrics` | `50m` / `200m` | `64Mi` / `128Mi` |

- **Scrape / Evaluation Interval:** `30s` / `30s`.
- **Retention & Storage:** `24h`, `1GB` retention size on a `2Gi` `ReadWriteOnce` PVC (`hostpath` StorageClass, `pvc-4a16fd86-d812-408e-931e-8a782491799d` `Bound`).
- **Service Exposure:** `ClusterIP` only (`kube-prometheus-stack-prometheus:9090`). Access locally via:
  ```powershell
  kubectl port-forward --address 127.0.0.1 -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090
  ```

## 4. Verification Results
- **Health:** `/-/healthy` → `200`, `/-/ready` → `200`.
- **Targets:** `10` UP (`apiserver`, `coredns`, `kube-state-metrics`, `kubelet`, `kube-prometheus-stack-operator`, `kube-prometheus-stack-prometheus`), `0` DOWN.
- **PromQL (`incidentops`):**
  - `kube_pod_status_phase{namespace="incidentops",phase="Running"}==1`: `6`
  - `kube_deployment_status_replicas_available{namespace="incidentops"}`: `5`
  - `kube_node_status_condition{condition="Ready",status="true"}`: `1`
- **Application Metrics:** `serviceMonitorSelectorNilUsesHelmValues: false` is configured; NestJS application `ServiceMonitor`s will be added in the next step.
- **Application Health:** All 5 `incidentops` Deployments and `postgres-0` remain `1/1 Ready`, `http://localhost/api/health` → `200`.

## Step 85 — Microservice Metrics Integration (`ServiceMonitor`)
- **Manifest:** `infrastructure/kubernetes/monitoring/application-servicemonitors.yaml` (4 `ServiceMonitor` resources in `monitoring` discovering `incidentops` Services on named port `http`, path `/metrics`, `interval: 30s`, `scrapeTimeout: 10s`, `scheme: http`).
  - `auth-service` (`app: auth-service`, `:3001/metrics`)
  - `order-service` (`app: order-service`, `:3002/metrics`)
  - `payment-service` (`app: payment-service`, `:3003/metrics`)
  - `incident-service` (`app.kubernetes.io/name: incident-service`, `:3004/metrics`)
- **Config-Reloader Hardening:** Added `prometheusOperator.prometheusConfigReloader.resources` (`requests: 10m / 16Mi`, `limits: 100m / 64Mi`) in `kube-prometheus-stack-values.yaml` and upgraded release (`REVISION: 2`, preserving PVC `pvc-4a16fd86-d812-408e-931e-8a782491799d`).
- **Metrics Inventory (all 4 NestJS services via `prom-client`):**
  - Default Node.js/process metrics (`process_cpu_seconds_total`, `process_resident_memory_bytes`, `nodejs_eventloop_lag_seconds`, `nodejs_heap_size_used_bytes`, `nodejs_gc_duration_seconds`, etc.).
  - `http_requests_total` (`counter`, labels: `method`, `route`, `status_code`, `service`).
  - `http_request_duration_seconds` (`histogram`, labels: `method`, `route`, `status_code`, `service`).
  - Note: `frontend` (Next.js) does not expose a `/metrics` endpoint.
- **Target Verification:** `14` UP (`10` baseline + `4` NestJS services), `0` DOWN.
- **Rollback vs Uninstall Note:** `helm rollback kube-prometheus-stack <revision> -n monitoring` restores a previous Helm revision; `helm uninstall` removes the release. Neither should be used casually.

## Step 86 — Grafana Deployment Architecture (Native Windows Grafana)
- **Architecture Decision:** On this 8 GB RAM Windows host, running Grafana inside Docker Desktop Kubernetes (`kube-prometheus-stack` revision 3) caused resource pressure and pod restarts. Grafana OSS **13.4.1** is therefore run **natively on Windows** at `http://localhost:3000`, while Prometheus remains in Kubernetes (`monitoring` namespace).
- **Helm Reconciliation:** `kube-prometheus-stack-values.yaml` sets `grafana.enabled: false`; Helm revision `4` (`96.11.2`) reconciled cleanly with `STATUS: deployed`.
- **Preserved Kubernetes Resources:** `pvc/kube-prometheus-stack-grafana` (`1Gi`, `pvc-c6fcd44e-e302-4395-9034-74bf60781dac`, annotated `helm.sh/resource-policy=keep`), `secret/grafana-admin-credentials`, and `pvc/prometheus-...` (`2Gi`, `pvc-4a16fd86-d812-408e-931e-8a782491799d`) remain `Bound` and intact.
- **Optional Future Kubernetes Grafana:** Saved in `infrastructure/kubernetes/monitoring/grafana-optional-values.yaml` for environments with >8 GB RAM.
- **Connecting Windows Grafana to Kubernetes Prometheus:**
  ```powershell
  kubectl port-forward --address 127.0.0.1 -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090
  ```
  - Grafana Data Source URL: `http://127.0.0.1:9090` (verified with `sum(up)`, `up{namespace="incidentops"}`, `process_resident_memory_bytes{namespace="incidentops"}`, and `http_requests_total`).
- **Starting/Stopping Windows Grafana:** Manage via Windows Services (`Grafana` service) or `grafana-server.exe` in the local installation directory.
- **Security & Limitations:** `port-forward` is bound strictly to `127.0.0.1:9090`; neither Prometheus nor Grafana is exposed publicly.
- **Verified Native Windows Grafana Security Configuration (`C:\Program Files\GrafanaLabs\grafana\conf\custom.ini`):**
  ```ini
  [server]
  http_addr = 127.0.0.1
  http_port = 3000

  [analytics]
  reporting_enabled = false
  ```
  - Restart Grafana in an elevated PowerShell: `Restart-Service -Name Grafana` (allow sufficient startup time before checking the listening port).
  - Verify listening socket: `Get-NetTCPConnection -LocalPort 3000 -State Listen` → confirmed `127.0.0.1:3000 Listen`.
  - Grafana UI verified at `http://127.0.0.1:3000` (with Prometheus `port-forward` active on `127.0.0.1:9090`).

## Step 87 — IncidentOps Grafana Monitoring Dashboard
- **Dashboard File:** `infrastructure/grafana/dashboards/incidentops-overview.json`
- **Title & UID:** `IncidentOps - System Overview` (`uid: incidentops-system-overview`), default time range `now-30m` (`30s` auto-refresh), configurable `${DS_PROMETHEUS}` data source variable.
- **Panels & Validated PromQL Queries:**
  1. **Auth / Order / Payment / Incident Service Status (`stat`):** `up{namespace="incidentops", job="<service>"}` (`NO DATA` when missing, `UP`/`DOWN` mapped).
  2. **CPU Usage per Service (`timeseries`):** `rate(process_cpu_seconds_total{namespace="incidentops"}[5m])`
  3. **Resident Memory Usage per Service (`timeseries`):** `process_resident_memory_bytes{namespace="incidentops"}`
  4. **Total HTTP Requests per Service (`timeseries`):** `sum by (service) (http_requests_total{namespace="incidentops"})`
  5. **HTTP Request Rate per Service (`timeseries`):** `sum by (service) (rate(http_requests_total{namespace="incidentops"}[5m]))`
  6. **HTTP 5xx Error Percentage per Service (`timeseries`):** `(sum by (service) (rate(http_requests_total{namespace="incidentops", status_code=~"5.."}[5m])) or 0 * sum by (service) (rate(http_requests_total{namespace="incidentops"}[5m]))) / (sum by (service) (rate(http_requests_total{namespace="incidentops"}[5m])) > 0) * 100`
  7. **P95 HTTP Response Latency per Service (`timeseries`):** `histogram_quantile(0.95, sum by (service, le) (rate(http_request_duration_seconds_bucket{namespace="incidentops"}[5m])))`
- **Manual Import Instructions:**
  1. Ensure Prometheus `port-forward` is running on `127.0.0.1:9090`.
  2. Open Grafana at `http://127.0.0.1:3000`, go to **Dashboards → New → Import**.
  3. Upload `infrastructure/grafana/dashboards/incidentops-overview.json`, select the `prometheus` data source for `DS_PROMETHEUS`, and click **Import**.

## Step 88 — Kubernetes Infrastructure Monitoring Dashboard
- **Dashboard File:** `infrastructure/grafana/dashboards/incidentops-kubernetes.json`
- **Title & UID:** `IncidentOps - Kubernetes Infrastructure` (`uid: incidentops-kubernetes-infrastructure`), `now-30m`, `30s` refresh, `${DS_PROMETHEUS}` variable.
- **Validated Panels & Series Counts:**
  - `Node Ready`: `kube_node_status_condition{condition="Ready", status="true"}` (`1` series)
  - `Node Pressure Conditions`: `kube_node_status_condition{condition=~"MemoryPressure|DiskPressure|PIDPressure", status="true"}` (`3` series)
  - `Node Memory Requests / Limits (% Allocatable)`: `sum(kube_pod_container_resource_requests{resource="memory"}) / sum(kube_node_status_allocatable{resource="memory"}) * 100` (`1` series) and limits (`1` series)
  - `PVC Bound Status (incidentops)`: `kube_persistentvolumeclaim_status_phase{namespace="incidentops", phase="Bound"}` (`1` series)
  - `Pod Counts by Phase (incidentops)`: `sum by (phase) (kube_pod_status_phase{namespace="incidentops"} == 1)` (`2` series)
  - `Desired vs Available Deployment Replicas`: `kube_deployment_spec_replicas{namespace="incidentops"}` (`5` series) & `kube_deployment_status_replicas_available{namespace="incidentops"}` (`5` series)
  - `Container Restart Counts & 15m Increases`: `kube_pod_container_status_restarts_total{namespace="incidentops"}` (`10` series)
  - `Container CPU Usage`, `Container Memory Working Set`, `Container Memory Usage % of Limits`: use cAdvisor metrics (`container_cpu_usage_seconds_total`, `container_memory_working_set_bytes`). **Known Limitation:** On Docker Desktop Kubernetes, these cAdvisor queries returned `0` series; panels display `NO DATA` rather than fabricating values.
- **Manual Import:** Import `infrastructure/grafana/dashboards/incidentops-kubernetes.json` in Grafana (`http://127.0.0.1:3000` → **Dashboards → New → Import**) and select the `prometheus` data source.

### Step 88 Fix — Pod-Level cAdvisor Metrics & Node Allocation Accuracy
- **cAdvisor Finding:** Docker Desktop kubelet cAdvisor exposes pod-level cgroup metrics with `container=""` and `cpu="total"` (6 series in `incidentops`). The previous `container!=""` filter excluded all of them.
- **Updated Panels (`6` series each in `incidentops`):**
  - `Pod CPU Usage (incidentops)`: `sum by (namespace, pod) (rate(container_cpu_usage_seconds_total{namespace="incidentops", pod!="", container="", cpu="total"}[5m]))`
  - `Pod Memory Working Set (incidentops)`: `sum by (namespace, pod) (container_memory_working_set_bytes{namespace="incidentops", pod!="", container=""})`
  - `Pod Memory Usage % of Limits (incidentops)`: `sum by (namespace, pod) (container_memory_working_set_bytes{namespace="incidentops", pod!="", container=""}) / (sum by (namespace, pod) (kube_pod_container_resource_limits{namespace="incidentops", resource="memory"}) > 0) * 100` (pod-level comparison against summed container limits).
- **Node Memory Requests / Limits (% Allocatable):** Filtered to active pods (`kube_pod_status_phase{phase!~"Succeeded|Failed"} == 1`), yielding **`50.83%`** requests and **`98.76%`** limits, matching `kubectl describe node docker-desktop` (`1888Mi (50%)` / `3668Mi (98%)`).

## Step 89 — Prometheus Alert Rules (`PrometheusRule`)
- **Manifest:** `infrastructure/kubernetes/monitoring/application-prometheus-rules.yaml` (`PrometheusRule/incidentops-application-rules` in `monitoring`, discovered via `ruleSelectorNilUsesHelmValues: false`).
- **Groups & Rules (10 total, all `health=ok`, `state=inactive`):**
  - `incidentops.application`:
    - `ServiceDown` (`1m`, `critical`): `up{namespace="incidentops", job=~"auth-service|order-service|payment-service|incident-service"} == 0` or `absent(...)` for each expected backend job. (Note: scrape availability is not equivalent to application readiness.)
    - `HighCPUUsage` (`2m`, `high`): pod-level cAdvisor `container_cpu_usage_seconds_total{container="", cpu="total"}` > 80% of running pod CPU limits.
    - `HighMemoryUsage` (`2m`, `high`): pod-level cAdvisor `container_memory_working_set_bytes{container=""}` > 80% of running pod memory limits.
    - `HighHTTPErrorRate` (`2m`, `high`): HTTP 5xx ratio > 5% with minimum traffic `> 0.05 req/s`.
    - `HighResponseLatency` (`2m`, `medium`): P95 HTTP latency > 2s with minimum traffic `> 0.05 req/s`.
  - `incidentops.kubernetes`:
    - `PodRestartDetected` (`0m`, `medium`): `increase(kube_pod_container_status_restarts_total{namespace="incidentops"}[5m]) > 0`
    - `DeploymentUnavailable` (`1m`, `high`): `kube_deployment_status_replicas_available{namespace="incidentops"} < kube_deployment_spec_replicas{namespace="incidentops"}`
    - `NodeNotReady` (`1m`, `critical`): `kube_node_status_condition{condition="Ready", status!="true"} == 1`
    - `NodePressure` (`1m`, `high`): `kube_node_status_condition{condition=~"MemoryPressure|DiskPressure|PIDPressure", status="true"} == 1`
    - `PersistentVolumeNotBound` (`1m`, `high`): `kube_persistentvolumeclaim_status_phase{namespace="incidentops", phase=~"Pending|Lost"} == 1`
- **Deployment & Verification:**
  ```powershell
  kubectl apply --dry-run=server -f infrastructure/kubernetes/monitoring/application-prometheus-rules.yaml
  kubectl apply -f infrastructure/kubernetes/monitoring/application-prometheus-rules.yaml
  ```

### Step 89 Refinement — Identity Labels & Route Filtering
- Added `resource_type` (`service`, `pod`, `deployment`, `node`, `pvc`) and `resource_name` labels alongside `source_service` on all 10 rules.
- `HighHTTPErrorRate` and `HighResponseLatency` now exclude health and metrics endpoints (`route!~"/health.*|/metrics"`) in both numerator and denominator, preserving the `> 0.05 req/s` minimum traffic threshold.
- `ServiceDown` preserves `job` label on both `up == 0` and `absent(up{namespace="incidentops", job="..."})`; when multiple replicas exist, `up == 0` fires per down target instance.

## Step 90 — Controlled Failure Simulation and Alert Validation
- **`ServiceDown` Live Test (`order-service`):**
  - Scaled `deployment/order-service` to `0` at `22:26:28`.
  - Transitioned to `pending` at `22:27:39` (~71s) and `firing` at `22:28:40` (~61s `for: 1m` duration).
  - Observed labels: `alertname="ServiceDown"`, `severity="critical"`, `source_service="order-service"`, `resource_type="service"`, `resource_name="order-service"`, `namespace="incidentops"`, `job="order-service"`.
  - Restored `deployment/order-service` to `1` replica (`22:29:19`); alert cleared to `inactive` at `22:30:09` (~50s).
- **Deferred Live Tests:** `DeploymentUnavailable` (scaling to 0 sets `desired=0`, and no safe non-destructive readiness-only fault was injected) and `PodRestartDetected` (containers run `runAsNonRoot: true`, `readOnlyRootFilesystem: true`) are deferred; their PromQL expressions are validated (`health=ok`).
- **Remaining Rules:** `HighCPUUsage`, `HighMemoryUsage`, `HighHTTPErrorRate`, `HighResponseLatency`, `NodeNotReady`, `NodePressure`, and `PersistentVolumeNotBound` are validated (`health=ok`, `state=inactive`) without synthetic stress or destructive node/PVC faults.

## Step 91 — Alertmanager Deployment and Configuration
- **Helm Release:** `kube-prometheus-stack` (`96.11.2`), **Revision 6**, `STATUS: deployed`.
- **Alertmanager Spec:** `1` replica (`alertmanager-kube-prometheus-stack-alertmanager-0` `2/2 Running`, `0` restarts), `ClusterIP` on port `9093` (`EndpointSlice` `10.1.0.124:9093,8080`), `retention: 120h`, `requests: 25m CPU / 32Mi memory`, `limits: 100m CPU / 128Mi memory`, `1Gi` `hostpath` RWO PVC (`pvc-cb6a0880-08fb-4a56-85d4-d5a114e95e9e`, `Bound`).
- **Routing & Temporary Receiver:**
  - `receiver: incidentops-local` (no external notification integration; does not deliver external notifications).
  - `group_by: ['alertname', 'source_service']`, `group_wait: 10s`, `group_interval: 30s`, `repeat_interval: 5m`, `routes: []`.
  - Future n8n integration will replace `incidentops-local` with a webhook receiver (`send_resolved: true`) pointing to n8n.
- **Verification:**
  - `/-/healthy` → `200`, `/-/ready` → `200`, `/api/v2/status` → `cluster.status=disabled`, `incidentops-local` loaded, `0` active alerts.
  - Prometheus `/api/v1/alertmanagers` discovered `1` active Alertmanager (`http://10.1.0.124:9093/api/v2/alerts`).
  - Existing Prometheus PVC (`pvc-4a16fd86-d812-408e-931e-8a782491799d`) and Grafana PVC (`pvc-c6fcd44e-e302-4395-9034-74bf60781dac`) remain `Bound`.
- **Local Access:**
  ```powershell
  kubectl port-forward --address 127.0.0.1 -n monitoring svc/kube-prometheus-stack-alertmanager 9093:9093
  ```

## Step 92 — Final Monitoring Integration and Regression Tests
- **End-to-End `ServiceDown` Test (`order-service` → Prometheus → Alertmanager):**
  - `22:56:53` — `deployment/order-service` scaled to `0`.
  - `22:58:15` — Prometheus `ServiceDown` transitioned to `pending` (~82s).
  - `22:59:15` — Prometheus `ServiceDown` transitioned to `firing` (~60s `for: 1m`) and propagated to Alertmanager (`status.state=active`, `fingerprint=33b195e98a47e9bd`).
  - `22:59:16` → `22:59:32` — `deployment/order-service` restored to `1` replica (`1/1 Ready`).
  - `23:00:12` — Alertmanager active alert cleared (~40s).
  - `23:00:42` — Prometheus `ServiceDown` cleared to `inactive` (~70s).
- **Monitoring Phase Completion Checklist:**
  - [x] Prometheus (`v3.17.0-distroless`), Prometheus Operator, `kube-state-metrics` (`1/1`), Alertmanager (`2/2`) running in `monitoring`.
  - [x] `16` Prometheus scrape targets UP, `0` DOWN; `10` custom `PrometheusRule` alerts `health=ok`.
  - [x] Native Windows Grafana (`13.4.1`) connected to Prometheus (`127.0.0.1:9090`) with `IncidentOps - System Overview` and `IncidentOps - Kubernetes Infrastructure` dashboards.
  - [x] All `incidentops` workloads (`5` Deployments + `postgres-0`) and PVCs (`Bound`) healthy; `http://localhost/api/health` → `200`.
- **Next Phase (n8n Integration):** Replace `incidentops-local` in `kube-prometheus-stack-values.yaml` with the n8n webhook receiver (`send_resolved: true`) once n8n is deployed.

## Step 95 — Alertmanager-to-n8n Webhook Integration Preparation
- **Configuration (`infrastructure/kubernetes/monitoring/kube-prometheus-stack-values.yaml`):**
  - Replaced `incidentops-local` receiver with `n8n-webhook` (`url: http://n8n.automation.svc.cluster.local:5678/webhook/alertmanager`, `send_resolved: true`).
  - Configured `http_config.http_headers.X-Webhook-Key.files` pointing to `/etc/alertmanager/secrets/alertmanager-n8n-webhook/webhook-key` (mounted via `alertmanagerSpec.secrets: ["alertmanager-n8n-webhook"]`).
- **Manual Secret Creation (in `monitoring` namespace, using the same `X-Webhook-Key` configured in n8n):**
  ```powershell
  $sec = Read-Host -AsSecureString "Enter X-Webhook-Key"
  $key = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto([System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  kubectl create secret generic alertmanager-n8n-webhook -n monitoring --from-literal="webhook-key=$key"
  Remove-Variable sec, key -ErrorAction SilentlyContinue
  ```
- **Manual Helm Upgrade Command (not applied yet):**
  ```powershell
  C:\Tools\helm\helm.exe upgrade kube-prometheus-stack prometheus-community/kube-prometheus-stack `
    --version 96.11.2 --namespace monitoring `
    -f infrastructure/kubernetes/monitoring/kube-prometheus-stack-values.yaml --wait --timeout 180s
  ```
- **Limitations:** Changes are validated via `helm template` only and have not been applied to the running cluster; n8n workflows remain inactive.

### Step 95 Finalization — Observed Integration Results
- **Deployment:** `alertmanager-n8n-webhook` Secret created in `monitoring`, Helm upgrade applied, and Alertmanager loaded the configuration cleanly.
- **Auth & Payload Fixes:** Initial `403` (header key mismatch) was resolved by re-entering the matching n8n `X-Webhook-Key` credential; `Validate Alert Payload` and `Normalize Alerts` in `alertmanager-webhook.json` were updated to accept `alert.labels?.source_service ?? alert.labels?.service` (preserving legacy `service` compatibility).
- **End-to-End Verification:** A controlled `order-service` outage triggered Alertmanager → n8n → IncidentOps incident creation, and restoring `order-service` resolved the incident with no remaining active alerts in Alertmanager UI.
- **Limitations:** Actual email/Telegram delivery, automated remediation, and active-load stability testing remain pending; not all 10 alert rules have been live-tested.
