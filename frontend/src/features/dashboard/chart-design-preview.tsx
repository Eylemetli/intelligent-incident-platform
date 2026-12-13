import { Badge } from "@/components/ui/badge"

import { IncidentTrendChart } from "./incident-trend-chart"
import { SeverityDistributionChart } from "./severity-distribution-chart"
import type { IncidentTrendPoint, SeverityCount } from "./types"

const sampleTrend: IncidentTrendPoint[] = [
  { label: "Pzt", count: 4 },
  { label: "Sal", count: 7 },
  { label: "Çar", count: 5 },
  { label: "Per", count: 9 },
  { label: "Cum", count: 6 },
  { label: "Cmt", count: 3 },
  { label: "Paz", count: 2 },
]

const sampleSeverity: SeverityCount[] = [
  { severity: "low", count: 6 },
  { severity: "medium", count: 8 },
  { severity: "high", count: 3 },
  { severity: "critical", count: 1 },
]

export function ChartDesignPreview() {
  return (
    <section
      aria-label="Tasarım önizlemesi"
      className="flex flex-col gap-4 rounded-xl border border-dashed border-border p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">Grafik tasarım önizlemesi</h2>
        <Badge variant="outline">Örnek veri</Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        Bu grafikler operasyon verisi değildir.
      </p>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <IncidentTrendChart data={sampleTrend} />
        <SeverityDistributionChart data={sampleSeverity} />
      </div>
    </section>
  )
}
