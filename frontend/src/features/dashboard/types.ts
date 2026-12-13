export type IncidentSeverity = "low" | "medium" | "high" | "critical"

export type IncidentStatus = "open" | "investigating" | "resolved"

export type ServiceHealthStatus =
  | "operational"
  | "degraded"
  | "unreachable"
  | "unknown"

export type IncidentTrendPoint = {
  label: string
  count: number
}

export type SeverityCount = {
  severity: IncidentSeverity
  count: number
}

export type ServiceHealthItem = {
  id: string
  name: string
  status: ServiceHealthStatus
}

export type IncidentRow = {
  id: string
  title: string
  sourceService: string
  severity: IncidentSeverity
  status: IncidentStatus
  createdAt: string
}
