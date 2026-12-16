import type {
  DependencyStatus,
  ServiceHealthItem,
  ServiceHealthStatus,
} from "@/lib/services/schemas"

export const HEALTH_STATUS_LABELS: Record<ServiceHealthStatus, string> = {
  healthy: "Sağlıklı",
  unhealthy: "Sağlıksız",
  unreachable: "Erişilemiyor",
  unknown: "Bilinmiyor",
}

export const DEPENDENCY_STATUS_LABELS: Record<DependencyStatus, string> = {
  up: "Bağlı",
  down: "Kesik",
  unknown: "Bilinmiyor",
}

export function getHealthStatusLabel(status: ServiceHealthStatus): string {
  return HEALTH_STATUS_LABELS[status]
}

export function getDependencyStatusLabel(status: DependencyStatus): string {
  return DEPENDENCY_STATUS_LABELS[status]
}

export function getHealthStatusVariant(
  status: ServiceHealthStatus
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "healthy":
      return "default"
    case "unhealthy":
      return "secondary"
    case "unreachable":
      return "destructive"
    case "unknown":
      return "outline"
  }
}

export interface HealthSummary {
  total: number
  healthy: number
  unhealthy: number
  unreachable: number
  unknown: number
}

export function calculateHealthSummary(
  services: readonly ServiceHealthItem[]
): HealthSummary {
  let healthy = 0
  let unhealthy = 0
  let unreachable = 0
  let unknown = 0

  for (const svc of services) {
    if (svc.status === "healthy") healthy += 1
    else if (svc.status === "unhealthy") unhealthy += 1
    else if (svc.status === "unreachable") unreachable += 1
    else unknown += 1
  }

  return {
    total: services.length,
    healthy,
    unhealthy,
    unreachable,
    unknown,
  }
}

export function formatHealthTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "medium",
  }).format(date)
}
