"use client"

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

import { severityLabel } from "./incident-badges"
import type { IncidentSeverity, SeverityCount } from "./types"

const severityColor: Record<IncidentSeverity, string> = {
  low: "var(--chart-5)",
  medium: "var(--chart-1)",
  high: "var(--chart-3)",
  critical: "var(--chart-4)",
}

export function SeverityDistributionChart({
  data,
}: {
  data?: SeverityCount[]
}) {
  const slices = (data ?? []).filter((item) => item.count > 0)
  const hasData = slices.length > 0

  return (
    <Card className="min-w-0 shadow-panel">
      <CardHeader>
        <CardTitle>Önem Derecesi Dağılımı</CardTitle>
      </CardHeader>
      <CardContent>
        {hasData ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center">
            <div className="h-64 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={slices.map((item) => ({
                      ...item,
                      name: severityLabel[item.severity],
                    }))}
                    dataKey="count"
                    nameKey="name"
                    innerRadius="62%"
                    outerRadius="82%"
                    paddingAngle={3}
                    stroke="var(--card)"
                  >
                    {slices.map((item) => (
                      <Cell
                        key={item.severity}
                        fill={severityColor[item.severity]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: "var(--popover)",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius)",
                      color: "var(--popover-foreground)",
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-1">
              {slices.map((item) => (
                <li
                  key={item.severity}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: severityColor[item.severity] }}
                    />
                    <span className="truncate">{severityLabel[item.severity]}</span>
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {item.count}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
            Önem derecesi dağılımı henüz alınmadı.
          </div>
        )}
      </CardContent>
    </Card>
  )
}
