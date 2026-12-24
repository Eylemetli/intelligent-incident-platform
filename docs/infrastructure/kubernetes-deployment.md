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
