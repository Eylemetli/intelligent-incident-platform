"use client"

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { SeverityDistributionItem } from "@/features/dashboard/dashboard-metrics"
import type { IncidentSeverity } from "@/lib/incidents/schemas"

interface SeverityDistributionChartProps {
  data?: SeverityDistributionItem[]
  isLoading?: boolean
  hasIncidents?: boolean
}

const SEVERITY_COLORS: Record<IncidentSeverity, string> = {
  low: "#64748b",
  medium: "#f59e0b",
  high: "#f97316",
  critical: "#ef4444",
}

export function SeverityDistributionChart({
  data = [],
  isLoading = false,
  hasIncidents = false,
}: SeverityDistributionChartProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Önem Derecesi Dağılımı</CardTitle>
        <CardDescription>
          Tüm olay kayıtlarının önem derecesine göre dağılımı
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[240px] w-full" />
        ) : !hasIncidents ? (
          <div className="flex h-[240px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Dağılım için henüz olay verisi bulunmuyor.
          </div>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12 }}
                  className="text-muted-foreground"
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12 }}
                  className="text-muted-foreground"
                />
                <Tooltip />
                <Bar dataKey="count" name="Olay Sayısı" radius={[4, 4, 0, 0]}>
                  {data.map((entry) => (
                    <Cell
                      key={entry.severity}
                      fill={SEVERITY_COLORS[entry.severity]}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
