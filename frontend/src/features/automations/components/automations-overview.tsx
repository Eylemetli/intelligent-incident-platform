"use client"

import Link from "next/link"
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Info,
  Workflow,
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
import {
  MONITORING_FLOW_STEPS,
  NOTIFICATION_FLOW_STEPS,
  VERIFIED_WORKFLOWS,
} from "@/features/automations/automations-data"

function FlowStrip({
  title,
  steps,
}: {
  title: string
  steps: readonly string[]
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-center gap-2">
          {steps.map((step, index) => (
            <div key={step} className="flex items-center gap-2">
              <span className="rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium">
                {step}
              </span>
              {index < steps.length - 1 ? (
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              ) : null}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export function AutomationsOverview() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Workflow className="h-5 w-5 text-primary" />
            Otomasyon Yönetimi (n8n İş Akışları)
          </h2>
          <p className="text-sm text-muted-foreground">
            Dışa aktarılmış n8n iş akışı tanımları ve doğrulanmış otomasyon
            mimarisi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/incidents">
              <AlertTriangle className="h-3.5 w-3.5" />
              Olaylar
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/notifications">
              <Bell className="h-3.5 w-3.5" />
              Bildirimler
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/services">
              <Activity className="h-3.5 w-3.5" />
              Servisler
            </Link>
          </Button>
        </div>
      </header>

      <div className="flex items-start gap-2.5 rounded-md border border-border bg-muted/30 p-3.5 text-sm text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div>
          <p className="font-medium text-foreground">
            Canlı çalışma durumu henüz doğrulanamıyor.
          </p>
          <p className="text-xs">
            Bu sayfada yalnızca depodaki n8n iş akışı tanımlarından
            doğrulanan statik yapılandırma bilgileri gösterilmektedir.
          </p>
        </div>
      </div>

      <section aria-label="Mimari Akışlar" className="grid gap-4 lg:grid-cols-2">
        <FlowStrip
          title="İzleme Alarmı Akışı"
          steps={MONITORING_FLOW_STEPS}
        />
        <FlowStrip
          title="Bildirim İşleme Akışı"
          steps={NOTIFICATION_FLOW_STEPS}
        />
      </section>

      <section aria-label="Doğrulanmış İş Akışları" className="space-y-3">
        <h3 className="text-sm font-medium">Doğrulanmış İş Akışı Envanteri</h3>
        <div className="grid gap-4 lg:grid-cols-3">
          {VERIFIED_WORKFLOWS.map((workflow) => (
            <Card key={workflow.id} className="flex flex-col justify-between">
              <CardHeader className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{workflow.name}</CardTitle>
                  <Badge variant="outline">Statik Tanım</Badge>
                </div>
                <CardDescription className="text-xs">
                  {workflow.purpose}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                <div>
                  <p className="text-muted-foreground">Tetikleyici Türü</p>
                  <p className="font-medium">{workflow.triggerType}</p>
                </div>
                {workflow.interval ? (
                  <div>
                    <p className="text-muted-foreground">Çalışma Aralığı</p>
                    <p className="font-medium">{workflow.interval}</p>
                  </div>
                ) : null}
                <div>
                  <p className="text-muted-foreground">İlgili Servisler</p>
                  <p className="font-mono">
                    {workflow.relatedServices.join(", ")}
                  </p>
                </div>
                {workflow.channels ? (
                  <div>
                    <p className="text-muted-foreground">Bildirim Kanalları</p>
                    <p className="font-medium">
                      {workflow.channels.join(", ")}
                    </p>
                  </div>
                ) : null}
                <div>
                  <p className="mb-1 text-muted-foreground">İşlem Adımları</p>
                  <ol className="list-inside list-decimal space-y-0.5 text-muted-foreground">
                    {workflow.stages.map((stage) => (
                      <li key={stage}>{stage}</li>
                    ))}
                  </ol>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}
