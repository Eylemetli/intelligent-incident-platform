import type { LucideIcon } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

const toneClassName = {
  primary: "bg-primary/12 text-primary",
  warning: "bg-warning/15 text-warning",
  critical: "bg-critical/15 text-critical",
  success: "bg-success/15 text-success",
} as const

export function SummaryCard({
  title,
  value,
  icon: Icon,
  tone,
}: {
  title: string
  value: string
  icon: LucideIcon
  tone: keyof typeof toneClassName
}) {
  return (
    <Card className="min-w-0 shadow-panel">
      <CardContent className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">{title}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
            {value}
            {value === "—" ? <span className="sr-only">, veri yok</span> : null}
          </p>
        </div>
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg",
            toneClassName[tone]
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </CardContent>
    </Card>
  )
}
