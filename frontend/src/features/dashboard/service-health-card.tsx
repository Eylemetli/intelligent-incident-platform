import { Card, CardContent } from "@/components/ui/card"
import {
  getHealthStatusLabel,
} from "@/features/services/utils/format-health"
import type {
  ServiceHealthItem,
  ServiceHealthStatus,
} from "@/lib/services/schemas"
import { cn } from "@/lib/utils"

const statusClassName: Record<ServiceHealthStatus, string> = {
  healthy: "bg-success/15 text-success",
  unhealthy: "bg-warning/15 text-warning",
  unreachable: "bg-critical/15 text-critical",
  unknown: "bg-muted text-muted-foreground",
}

export function ServiceHealthCard({ service }: { service: ServiceHealthItem }) {
  return (
    <Card className="min-w-0 shadow-panel">
      <CardContent className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm font-medium">{service.name}</p>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
            statusClassName[service.status]
          )}
        >
          {getHealthStatusLabel(service.status)}
        </span>
      </CardContent>
    </Card>
  )
}
