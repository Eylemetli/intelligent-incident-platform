import {
  CircleCheck,
  Server,
  ShieldAlert,
  Siren,
} from "lucide-react"

import { ChartDesignPreview } from "./chart-design-preview"
import { IncidentTrendChart } from "./incident-trend-chart"
import { RecentIncidentsTable } from "./recent-incidents-table"
import { ServiceHealthCard } from "./service-health-card"
import { SeverityDistributionChart } from "./severity-distribution-chart"
import { SummaryCard } from "./summary-card"
import type { ServiceHealthItem } from "./types"

const services: ServiceHealthItem[] = [
  { id: "auth", name: "Kimlik Doğrulama Servisi", status: "unknown" },
  { id: "order", name: "Sipariş Servisi", status: "unknown" },
  { id: "payment", name: "Ödeme Servisi", status: "unknown" },
  { id: "incident", name: "Olay Yönetimi Servisi", status: "unknown" },
]

export function DashboardOverview() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Kontrol Paneli</h2>
        <p className="text-sm text-muted-foreground">
          Sistem sağlığı ve operasyonel durum
        </p>
      </header>

      <section aria-label="Özet" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <SummaryCard
          title="Aktif Servisler"
          value="—"
          icon={Server}
          tone="primary"
        />
        <SummaryCard
          title="Açık Olaylar"
          value="—"
          icon={Siren}
          tone="warning"
        />
        <SummaryCard
          title="Kritik Olaylar"
          value="—"
          icon={ShieldAlert}
          tone="critical"
        />
        <SummaryCard
          title="Çözülen Olaylar"
          value="—"
          icon={CircleCheck}
          tone="success"
        />
      </section>

      <section aria-label="Grafikler" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <IncidentTrendChart />
        <SeverityDistributionChart />
      </section>

      <section aria-label="Servis durumları" className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Servis Durumları</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {services.map((service) => (
            <ServiceHealthCard key={service.id} service={service} />
          ))}
        </div>
      </section>

      <RecentIncidentsTable />
      <ChartDesignPreview />
    </div>
  )
}
