import type { Incident, IncidentSeverity } from "@/lib/incidents/schemas"

export interface DashboardMetrics {
  total: number
  active: number
  critical: number
  resolved: number
}

export interface IncidentTrendPoint {
  dateKey: string
  label: string
  createdCount: number
  resolvedCount: number
}

export interface SeverityDistributionItem {
  severity: IncidentSeverity
  label: string
  count: number
}

export function calculateDashboardMetrics(
  incidents: readonly Incident[]
): DashboardMetrics {
  let active = 0
  let critical = 0
  let resolved = 0

  for (const incident of incidents) {
    if (incident.status === "open" || incident.status === "investigating") {
      active += 1
    }
    if (incident.status === "resolved") {
      resolved += 1
    } else if (incident.severity === "critical") {
      critical += 1
    }
  }

  return {
    total: incidents.length,
    active,
    critical,
    resolved,
  }
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function buildIncidentTrendData(
  incidents: readonly Incident[],
  referenceDate: Date = new Date()
): IncidentTrendPoint[] {
  const formatter = new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
  })

  const points: IncidentTrendPoint[] = []
  const byKey = new Map<string, IncidentTrendPoint>()

  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() - offset
    )
    const dateKey = toLocalDateKey(day)
    const point: IncidentTrendPoint = {
      dateKey,
      label: formatter.format(day),
      createdCount: 0,
      resolvedCount: 0,
    }
    points.push(point)
    byKey.set(dateKey, point)
  }

  for (const incident of incidents) {
    const createdDate = new Date(incident.createdAt)
    if (!Number.isNaN(createdDate.getTime())) {
      const createdPoint = byKey.get(toLocalDateKey(createdDate))
      if (createdPoint) {
        createdPoint.createdCount += 1
      }
    }

    if (incident.resolvedAt) {
      const resolvedDate = new Date(incident.resolvedAt)
      if (!Number.isNaN(resolvedDate.getTime())) {
        const resolvedPoint = byKey.get(toLocalDateKey(resolvedDate))
        if (resolvedPoint) {
          resolvedPoint.resolvedCount += 1
        }
      }
    }
  }

  return points
}

export function buildSeverityDistribution(
  incidents: readonly Incident[]
): SeverityDistributionItem[] {
  const counts: Record<IncidentSeverity, number> = {
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  }

  for (const incident of incidents) {
    counts[incident.severity] += 1
  }

  return [
    { severity: "low", label: "Düşük", count: counts.low },
    { severity: "medium", label: "Orta", count: counts.medium },
    { severity: "high", label: "Yüksek", count: counts.high },
    { severity: "critical", label: "Kritik", count: counts.critical },
  ]
}

export function getRecentIncidents(
  incidents: readonly Incident[],
  limit = 5
): Incident[] {
  return [...incidents]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    .slice(0, limit)
}
