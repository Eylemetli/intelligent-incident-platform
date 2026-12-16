"use client"

import { useMemo } from "react"
import Link from "next/link"
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CircleCheck,
  RefreshCw,
  ShieldAlert,
  Siren,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  buildIncidentTrendData,
  buildSeverityDistribution,
  calculateDashboardMetrics,
  getRecentIncidents,
} from "@/features/dashboard/dashboard-metrics"
import { IncidentTrendChart } from "@/features/dashboard/incident-trend-chart"
import { RecentIncidentsTable } from "@/features/dashboard/recent-incidents-table"
import { ServiceHealthCard } from "@/features/dashboard/service-health-card"
import { SeverityDistributionChart } from "@/features/dashboard/severity-distribution-chart"
import { SummaryCard } from "@/features/dashboard/summary-card"
import { useIncidents } from "@/features/incidents/hooks/use-incidents"
import { formatIncidentDate } from "@/features/incidents/utils/format-incident"
import { useServiceHealth } from "@/features/services/hooks/use-service-health"
import type { ServiceHealthItem } from "@/lib/services/schemas"

interface DashboardOverviewProps {
  userId: string
}

const fallbackServices: ServiceHealthItem[] = [
  { id: "auth", name: "Kimlik Doğrulama Servisi", status: "unknown", responseTimeMs: null, checkedAt: "", databaseStatus: "unknown" },
  { id: "order", name: "Sipariş Servisi", status: "unknown", responseTimeMs: null, checkedAt: "", databaseStatus: "unknown" },
  { id: "payment", name: "Ödeme Servisi", status: "unknown", responseTimeMs: null, checkedAt: "", databaseStatus: "unknown" },
  { id: "incident", name: "Olay Yönetimi Servisi", status: "unknown", responseTimeMs: null, checkedAt: "", databaseStatus: "unknown" },
]

export function DashboardOverview({ userId }: DashboardOverviewProps) {
  const incidentsQuery = useIncidents(userId)
  const healthQuery = useServiceHealth(userId)
  const incidents = incidentsQuery.data
  const hasData = incidents !== undefined
  const services = healthQuery.data?.services ?? fallbackServices

  const metrics = useMemo(
    () => (incidents ? calculateDashboardMetrics(incidents) : null),
    [incidents]
  )
  const trendData = useMemo(
    () => (incidents ? buildIncidentTrendData(incidents) : []),
    [incidents]
  )
  const severityData = useMemo(
    () => (incidents ? buildSeverityDistribution(incidents) : []),
    [incidents]
  )
  const recentIncidents = useMemo(
    () => (incidents ? getRecentIncidents(incidents, 5) : []),
    [incidents]
  )

  const lastUpdatedLabel = incidentsQuery.dataUpdatedAt
    ? formatIncidentDate(new Date(incidentsQuery.dataUpdatedAt).toISOString())
    : null

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Kontrol Paneli</h2>
          <p className="text-sm text-muted-foreground">
            Sistem olayları ve operasyonel özet
            {lastUpdatedLabel ? ` • Son güncelleme: ${lastUpdatedLabel}` : ""}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => incidentsQuery.refetch()}
          disabled={incidentsQuery.isFetching}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${incidentsQuery.isFetching ? "animate-spin" : ""}`}
          />
          Yenile
        </Button>
      </header>

      {incidentsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {hasData
                ? "Veriler yenilenemedi; gösterilen istatistikler güncel olmayabilir."
                : incidentsQuery.error instanceof Error
                  ? incidentsQuery.error.message
                  : "Olay verileri alınamadı."}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => incidentsQuery.refetch()}
          >
            Tekrar Dene
          </Button>
        </div>
      ) : null}

      <section aria-label="Özet" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <SummaryCard
          title="Toplam Olay"
          value={
            incidentsQuery.isLoading
              ? "..."
              : metrics
                ? String(metrics.total)
                : "—"
          }
          icon={Activity}
          tone="primary"
        />
        <SummaryCard
          title="Aktif Olay"
          value={
            incidentsQuery.isLoading
              ? "..."
              : metrics
                ? String(metrics.active)
                : "—"
          }
          icon={Siren}
          tone="warning"
        />
        <SummaryCard
          title="Kritik Olay"
          value={
            incidentsQuery.isLoading
              ? "..."
              : metrics
                ? String(metrics.critical)
                : "—"
          }
          icon={ShieldAlert}
          tone="critical"
        />
        <SummaryCard
          title="Çözülen Olay"
          value={
            incidentsQuery.isLoading
              ? "..."
              : metrics
                ? String(metrics.resolved)
                : "—"
          }
          icon={CircleCheck}
          tone="success"
        />
      </section>

      <section aria-label="Grafikler" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <IncidentTrendChart
          data={trendData}
          isLoading={incidentsQuery.isLoading}
          hasIncidents={Boolean(incidents && incidents.length > 0)}
        />
        <SeverityDistributionChart
          data={severityData}
          isLoading={incidentsQuery.isLoading}
          hasIncidents={Boolean(incidents && incidents.length > 0)}
        />
      </section>

      <section aria-label="Servis durumları" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium">Servis Durumları</h2>
          <Button asChild variant="ghost" size="sm" className="gap-1 text-xs">
            <Link href="/services">
              Detaylar
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
        {healthQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <Skeleton key={idx} className="h-16 w-full" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {services.map((service) => (
              <ServiceHealthCard key={service.id} service={service} />
            ))}
          </div>
        )}
      </section>

      <RecentIncidentsTable
        incidents={recentIncidents}
        isLoading={incidentsQuery.isLoading}
      />
    </div>
  )
}
