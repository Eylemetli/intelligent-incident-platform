import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

import type { ServiceHealthItem, ServiceHealthStatus } from "./types"

const statusLabel: Record<ServiceHealthStatus, string> = {
  operational: "Çalışıyor",
  degraded: "Kısmen Çalışıyor",
  unreachable: "Erişilemiyor",
  unknown: "Bilinmiyor",
}

const statusClassName: Record<ServiceHealthStatus, string> = {
  operational: "bg-success/15 text-success",
  degraded: "bg-warning/15 text-warning",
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
          {statusLabel[service.status]}
        </span>
      </CardContent>
    </Card>
  )
}
