# Kubernetes Security & NetworkPolicy Report (Step 82)

## 1. CNI Identification & NetworkPolicy Enforcement Test
- **Cluster:** Docker Desktop Kubernetes `v1.34.1` (`docker-desktop` context, single-node).
- **Control Plane / Networking Pods (`kube-system`):** `coredns`, `kube-proxy`, `vpnkit-controller`, `storage-provisioner`. No Calico or Cilium workloads are present.
- **Enforcement Test (`netpol-test` isolated namespace):**
  - Baseline TCP connection (`netpol-client` → `netpol-server:8080`): `CONNECT:OK`.
  - Applied `default-deny-ingress` (`networking.k8s.io/v1` `NetworkPolicy` with `podSelector: {}`, `policyTypes: ["Ingress"]`).
  - Post-policy TCP connection (`netpol-client` → `netpol-server:8080`): `CONNECT:OK`.
- **Conclusion:** Docker Desktop's built-in CNI accepts `NetworkPolicy` API objects but **does not enforce** them. Therefore, runtime NetworkPolicy isolation tests in `incidentops` are **not applicable / blocked** on this cluster, and unverified policies were **not** applied to `incidentops`.
- **Remediation Options:** Install a NetworkPolicy-enforcing CNI such as **Cilium** or **Calico** (note: requires additional node memory, typically ~200–400Mi+ for agent/operator pods).

## 2. Network Communication Matrix & Policies
Prepared and dry-run validated manifests:
- `infrastructure/kubernetes/network/default-deny-policies.yaml`: `default-deny-all` (Ingress + Egress) and `allow-dns-egress` (`kube-system`, `k8s-app=kube-dns`, UDP/TCP `53`).
- `infrastructure/kubernetes/network/application-network-policies.yaml`:
  - `traefik` (`ingress-system`, `app.kubernetes.io/name=traefik`) → `frontend` (`app.kubernetes.io/name=frontend`, TCP `3000`)
  - `frontend` → `auth-service` (`3001`), `order-service` (`3002`), `payment-service` (`3003`), `incident-service` (`3004`)
  - `payment-service` (`app=payment-service`) → `order-service` (`3002`), `incident-service` (`3004`)
  - `auth-service`, `order-service`, `payment-service`, `incident-service`, and migration Jobs → `postgres` (`app=postgres`, TCP `5432`)
  - `frontend` → `postgres` is **explicitly denied**.

### Application & Rollback (on a NetworkPolicy-enforcing CNI)
```powershell
# Apply allow policies first, then default-deny:
kubectl apply -f infrastructure/kubernetes/network/application-network-policies.yaml
kubectl apply -f infrastructure/kubernetes/network/default-deny-policies.yaml

# Rollback:
kubectl delete -f infrastructure/kubernetes/network/default-deny-policies.yaml
kubectl delete -f infrastructure/kubernetes/network/application-network-policies.yaml
```

## 3. SecurityContext, ServiceAccount, RBAC & Secret Audit
- **SecurityContext:** All 5 application Deployments (`auth-service`, `order-service`, `payment-service`, `incident-service`, `frontend`) run with `runAsNonRoot: true`, `runAsUser: 1000`, `runAsGroup: 1000`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, `seccompProfile: RuntimeDefault`, and `readOnlyRootFilesystem: true` (with `emptyDir` for `/tmp` and `/app/.next/cache` on frontend).
- **ServiceAccount & RBAC:** `automountServiceAccountToken: false` is set on all application workloads. `kubectl get role,rolebinding -n incidentops` returned `No resources found`. Traefik retains its chart-managed `ClusterRole/traefik-ingress-system` for Ingress discovery.
- **Services & Secrets:** All backend Services and PostgreSQL are `ClusterIP`. `frontend` receives no `JWT_SECRET`, `INTERNAL_SERVICE_KEY`, or `DB_PASSWORD`.

## 4. Future Monitoring & Automation Requirements
- When Prometheus, Alertmanager, and n8n are deployed, add narrowly scoped `NetworkPolicy` rules for Prometheus scraping (`/metrics` on backend pods), Alertmanager → n8n webhook, and n8n → `incident-service` (`3004`).

## 5. Automated Remediation RBAC (Step 101 — Prepared, Not Applied)
- `infrastructure/kubernetes/automation/n8n-remediation-rbac.yaml` defines `ServiceAccount/n8n-remediation` (`automation`), `Role/n8n-deployment-restart` (`incidentops`, `get`/`patch` on `apps/deployments` restricted to `auth-service`, `order-service`, `payment-service`, `incident-service`), and `RoleBinding/n8n-remediation-restart`.
- No Secret access, Pod deletion, Deployment creation/deletion, scaling subresources, or cluster-wide permissions are granted.
- **Applied & Verified:** `n8n-remediation-rbac.yaml` is applied (`SECRETS=0`); `8/8` positive `kubectl auth can-i` checks (`get`/`patch` on the 4 backend Deployments) passed and `10/10` negative checks returned `no`. `n8n-remediation` is not yet attached to `n8n` and automated remediation remains disabled.
