# Monitoring Test Results

## 1. Test Environment

- Auth Service: Port 3001
- Order Service: Port 3002
- Payment Service: Port 3003
- Incident Service: Port 3004
- Database: PostgreSQL (Docker)
- Metrics Library: prom-client
- Test Tools: PowerShell and Postman

## 2. CPU Usage Test

Service: payment-service

- Initial CPU time: 1.281 seconds
- Final CPU time: 1.328 seconds
- Measurement duration: 10.1902436 seconds
- CPU usage: 0.46%
- Threshold: 80%
- Result: PASSED

## 3. Memory Usage Test

Service: payment-service

- Process RSS: 35.77 MiB
- Heap Total: 43.09 MiB
- Heap Used: 40.06 MiB
- External Memory: 4.53 MiB
- Threshold: 512 MiB
- Result: PASSED

## 4. HTTP Latency Test

Endpoint: GET /health/live

- Total requests: 20
- Average latency: 11.67 ms
- P50: 11.05 ms
- P95: 15.35 ms
- P99: 18.53 ms
- Histogram count: 20
- P95 threshold: 1000 ms
- Result: PASSED

## 5. HTTP Error Rate Test

| Scenario | Requests | 4xx | 5xx | Error Rate |
|---|---|---|---|---|
| Normal operation | 20 | 0 | 0 | 0% |
| Unauthorized request | 21 | 1 | 0 | 0% |
| Order Service unavailable | 22 | 1 | 1 | 4.55% |

Result: PASSED

HTTP 4xx responses were excluded from the
server error numerator.

## 6. Service Down Test

- All services running: UP
- Payment Service stopped: DOWN
- Payment Service restarted: UP

Result: PASSED

## 7. Database Failure Test

| Endpoint | Normal | DB Down | Recovered |
|---|---|---|---|
| /health/live | 200 | 200 | 200 |
| /health/ready | 200 | 503 | 200 |
| /health | 200 | 503 | 200 |
| /metrics | 200 | 200 | 200 |

All four microservices produced the expected results.

Result: PASSED

## 8. High Error Rate Test

- Total requests: 25
- Server errors: 5
- Error rate: 20%
- Threshold: 5%
- Detected severity: HIGH

Result: PASSED

## 9. Recovery Test

- Total requests: 128
- Client errors: 0
- Server errors: 5
- Error rate: 3.91%
- Threshold: 5%
- Final state: NORMAL ERROR RATE

Result: PASSED

## 10. Monitoring Scripts

- scripts/monitoring/check-services.ps1
- scripts/monitoring/check-health.ps1
- scripts/monitoring/check-error-rate.ps1

## 11. Limitations

- Tests were performed in a local development environment.
- CPU and memory measurements represent process metrics.
- HTTP latency tests used a lightweight health endpoint.
- Error rate scripts use cumulative counters.
- Alert duration and rolling evaluation windows
  have not been implemented yet.
- High CPU, high memory and high latency fault
  scenarios require additional load testing.
- Automatic incident creation and resolution
  will be validated during integration testing.

## 12. Conclusion

Basic metric collection, service availability detection,
database failure detection, HTTP error rate calculation
and service recovery checks were successfully validated.

The system is prepared for Prometheus, Alertmanager
and n8n integration.
