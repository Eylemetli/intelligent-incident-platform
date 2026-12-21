import type {
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from "@/lib/incidents/schemas"

export const INCIDENT_SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  critical: "Kritik",
}

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  open: "Açık",
  investigating: "İnceleniyor",
  resolved: "Çözüldü",
}

export const INCIDENT_SOURCE_LABELS: Record<IncidentSource, string> = {
  manual: "Manuel",
  application: "Uygulama",
  monitoring: "İzleme",
}

export function getIncidentSeverityLabel(severity: IncidentSeverity): string {
  return INCIDENT_SEVERITY_LABELS[severity]
}

export function getIncidentStatusLabel(status: IncidentStatus): string {
  return INCIDENT_STATUS_LABELS[status]
}

export function getIncidentSourceLabel(source: IncidentSource): string {
  return INCIDENT_SOURCE_LABELS[source]
}

export function getIncidentSeverityVariant(
  severity: IncidentSeverity
): "default" | "secondary" | "destructive" | "outline" {
  switch (severity) {
    case "critical":
    case "high":
      return "destructive"
    case "medium":
      return "secondary"
    case "low":
      return "outline"
  }
}

export function getIncidentStatusVariant(
  status: IncidentStatus
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "open":
      return "destructive"
    case "investigating":
      return "secondary"
    case "resolved":
      return "default"
  }
}

export function formatIncidentDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }

  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}
