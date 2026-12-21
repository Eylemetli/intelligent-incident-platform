"use client"

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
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
import type { IncidentTrendPoint } from "@/features/dashboard/dashboard-metrics"

interface IncidentTrendChartProps {
  data?: IncidentTrendPoint[]
  isLoading?: boolean
  hasIncidents?: boolean
}

export function IncidentTrendChart({
  data = [],
  isLoading = false,
  hasIncidents = false,
}: IncidentTrendChartProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Son 7 Gün Olay Eğilimi</CardTitle>
        <CardDescription>
          Oluşturulan ve çözülen olayların günlük dağılımı
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[240px] w-full" />
        ) : !hasIncidents ? (
          <div className="flex h-[240px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Grafik için henüz olay verisi bulunmuyor.
          </div>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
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
                <Legend />
                <Line
                  type="monotone"
                  dataKey="createdCount"
                  name="Oluşturulan Olaylar"
                  stroke="#6366f1"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
                <Line
                  type="monotone"
                  dataKey="resolvedCount"
                  name="Çözülen Olaylar"
                  stroke="#10b981"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
