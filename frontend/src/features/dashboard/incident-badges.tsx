import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

import type { IncidentSeverity, IncidentStatus } from "./types"

const severityLabel: Record<IncidentSeverity, string> = {
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  critical: "Kritik",
}

const severityClassName: Record<IncidentSeverity, string> = {
  low: "border-transparent bg-muted text-muted-foreground",
  medium: "border-transparent bg-primary/12 text-primary",
  high: "border-transparent bg-warning/15 text-warning",
  critical: "border-transparent bg-critical/15 text-critical",
}

const statusLabel: Record<IncidentStatus, string> = {
  open: "Açık",
  investigating: "İnceleniyor",
  resolved: "Çözüldü",
}

const statusClassName: Record<IncidentStatus, string> = {
  open: "border-transparent bg-warning/15 text-warning",
  investigating: "border-transparent bg-primary/12 text-primary",
  resolved: "border-transparent bg-success/15 text-success",
}

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  return (
    <Badge variant="outline" className={cn(severityClassName[severity])}>
      {severityLabel[severity]}
    </Badge>
  )
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  return (
    <Badge variant="outline" className={cn(statusClassName[status])}>
      {statusLabel[status]}
    </Badge>
  )
}

export { severityLabel }
