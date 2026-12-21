"use client"

import { useMemo } from "react"
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  WifiOff,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useServiceHealth } from "@/features/services/hooks/use-service-health"
import {
  calculateHealthSummary,
  formatHealthTimestamp,
  getDependencyStatusLabel,
  getHealthStatusLabel,
  getHealthStatusVariant,
} from "@/features/services/utils/format-health"

interface ServicesOverviewProps {
  userId: string
}

export function ServicesOverview({ userId }: ServicesOverviewProps) {
  const healthQuery = useServiceHealth(userId)
  const services = healthQuery.data?.services
  const hasData = services !== undefined

  const summary = useMemo(
    () => (services ? calculateHealthSummary(services) : null),
    [services]
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Servis Sağlığı</h2>
          <p className="text-sm text-muted-foreground">
            Mikroservislerin anlık erişilebilirlik ve bağımlılık durumu •
            Görünür sekmede 15 saniyede bir otomatik yenilenir
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => healthQuery.refetch()}
          disabled={healthQuery.isFetching}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${healthQuery.isFetching ? "animate-spin" : ""}`}
          />
          Yenile
        </Button>
      </header>

      {healthQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {hasData
                ? "Sağlık bilgileri yenilenemedi; gösterilen durumlar güncel olmayabilir."
                : healthQuery.error instanceof Error
                  ? healthQuery.error.message
                  : "Servis sağlık bilgileri alınamadı."}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => healthQuery.refetch()}
          >
            Tekrar Dene
          </Button>
        </div>
      ) : null}

      <section
        aria-label="Servis Özeti"
        className="grid grid-cols-2 gap-4 xl:grid-cols-4"
      >
        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Toplam Servis</p>
              <p className="text-2xl font-semibold">
                {healthQuery.isLoading ? "..." : summary ? summary.total : "—"}
              </p>
            </div>
            <Server className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Sağlıklı</p>
              <p className="text-2xl font-semibold">
                {healthQuery.isLoading ? "..." : summary ? summary.healthy : "—"}
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Sağlıksız</p>
              <p className="text-2xl font-semibold">
                {healthQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.unhealthy
                    : "—"}
              </p>
            </div>
            <Activity className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Erişilemiyor</p>
              <p className="text-2xl font-semibold">
                {healthQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.unreachable
                    : "—"}
              </p>
            </div>
            <WifiOff className="h-5 w-5 text-destructive" />
          </CardContent>
        </Card>
      </section>

      {healthQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-36 w-full" />
          ))}
        </div>
      ) : services ? (
        <div className="grid gap-4 md:grid-cols-2">
          {services.map((service) => (
            <Card key={service.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-base">{service.name}</CardTitle>
                  <CardDescription className="text-xs">
                    Son kontrol: {formatHealthTimestamp(service.checkedAt)}
                  </CardDescription>
                </div>
                <Badge variant={getHealthStatusVariant(service.status)}>
                  {getHealthStatusLabel(service.status)}
                </Badge>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">
                    Sağlık Kontrolü Yanıt Süresi
                  </p>
                  <p className="font-mono font-medium">
                    {service.responseTimeMs !== null
                      ? `${service.responseTimeMs} ms`
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Database className="h-3.5 w-3.5" />
                    Veritabanı Bağımlılığı
                  </p>
                  <p className="font-medium">
                    {getDependencyStatusLabel(service.databaseStatus)}
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  )
}
