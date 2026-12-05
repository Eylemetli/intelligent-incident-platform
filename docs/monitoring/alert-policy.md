# Monitoring and Alert Policy

## Purpose

Detect service failures and performance problems using
Prometheus metrics, Alertmanager and n8n workflows.

## Monitored Services

- auth-service
- order-service
- payment-service
- incident-service

## Severity Levels

- LOW: Minor problem.
- MEDIUM: Requires investigation.
- HIGH: Requires intervention.
- CRITICAL: Critical service disruption.

## Alert Rules

| Alert | Threshold | Duration | Severity |
|---|---|---|---|
| ServiceDown | up == 0 | 1m | CRITICAL |
| HighCpuUsage | CPU > 80% | 2m | HIGH |
| HighMemoryUsage | RSS > 512 MiB | 2m | HIGH |
| HighLatency | P95 > 1s | 2m | MEDIUM |
| HighErrorRate | HTTP 5xx > 5% | 2m | HIGH |
| HighPaymentFailureRate | Failed payments > 20% | 2m | HIGH |
| OutboxBacklog | Pending events > 10 | 2m | HIGH |
| HighOutboxRetry | At least 5 retries in 1m | 2m | MEDIUM |

## Evaluation Policy

- HTTP evaluation window: 5 minutes.
- Payment evaluation window: 5 minutes.
- Minimum HTTP requests per window: 20.
- Minimum processed payments per window: 10.
- HTTP 4xx responses are excluded from the error numerator.
- CPU usage is measured relative to one CPU core.
- Memory usage is based on process RSS.
- Outbox backlog must not be summed across replicas
  reading the same database.
- Alert thresholds must remain exceeded for the
  configured duration before firing.

## Incident Management

- Prometheus evaluates alert rules.
- Alertmanager groups and forwards alerts.
- n8n processes incoming alerts.
- Incident Service stores incident records.
- Duplicate incidents must be prevented.
- Resolved alerts trigger incident recovery workflows.

## Notes

Thresholds are initial development and demonstration values.
They will be reviewed after performance and Kubernetes tests.

Alert rules will be implemented and validated during
the Prometheus and Alertmanager integration phase.
