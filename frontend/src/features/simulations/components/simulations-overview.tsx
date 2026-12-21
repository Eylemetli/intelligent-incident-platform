"use client"

import Link from "next/link"
import { ArrowRight, FlaskConical, Info, Lock } from "lucide-react"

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
  PLANNED_SCENARIOS,
  SUPPORTED_SCENARIOS,
  type ScenarioAvailability,
  type SimulationScenario,
} from "@/features/simulations/simulations-data"

const AVAILABILITY_LABELS: Record<ScenarioAvailability, string> = {
  app_available: "Uygulama İçinden Kullanılabilir",
  manual_dev_test: "Manuel Geliştirme Testi",
  planned: "Planlanan Entegrasyon",
}

const AVAILABILITY_VARIANTS: Record<
  ScenarioAvailability,
  "default" | "secondary" | "outline"
> = {
  app_available: "default",
  manual_dev_test: "secondary",
  planned: "outline",
}

function ScenarioCard({ scenario }: { scenario: SimulationScenario }) {
  return (
    <Card className="flex flex-col justify-between">
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">{scenario.title}</CardTitle>
          <Badge variant={AVAILABILITY_VARIANTS[scenario.availability]}>
            {AVAILABILITY_LABELS[scenario.availability]}
          </Badge>
        </div>
        <CardDescription>{scenario.description}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Hedef Servis</p>
          <p className="font-mono text-xs">{scenario.targetService}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Ön Koşullar</p>
          <p className="text-xs">{scenario.prerequisites}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Beklenen Davranış</p>
          <p className="text-xs">{scenario.expectedBehavior}</p>
        </div>

        {scenario.guideSteps ? (
          <div className="rounded-md border bg-muted/40 p-3">
            <p className="mb-1.5 text-xs font-medium">Uygulama Adımları</p>
            <ol className="list-inside list-decimal space-y-1 text-xs text-muted-foreground">
              {scenario.guideSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        ) : null}

        {scenario.notice ? (
          <div className="flex items-start gap-2 rounded-md border border-border/70 bg-muted/30 p-2.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{scenario.notice}</span>
          </div>
        ) : null}

        {scenario.href && scenario.actionLabel ? (
          <Button asChild size="sm" variant="outline" className="w-full gap-2">
            <Link href={scenario.href}>
              {scenario.actionLabel}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled
            className="w-full gap-2"
          >
            <Lock className="h-3.5 w-3.5" />
            Kubernetes / İzleme Aşamasında Planlandı
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function SimulationsOverview() {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <FlaskConical className="h-5 w-5 text-primary" />
          Simülasyon Merkezi
        </h2>
        <p className="text-sm text-muted-foreground">
          Yalnızca yönetici (admin) erişimine açık kontrollü arıza ve olay
          simülasyon senaryoları
        </p>
      </header>

      <section aria-label="Kullanılabilir Senaryolar" className="space-y-3">
        <h3 className="text-sm font-medium">
          Mevcut ve Rehberli Test Senaryoları
        </h3>
        <div className="grid gap-4 lg:grid-cols-3">
          {SUPPORTED_SCENARIOS.map((scenario) => (
            <ScenarioCard key={scenario.id} scenario={scenario} />
          ))}
        </div>
      </section>

      <section aria-label="Planlanan Senaryolar" className="space-y-3">
        <h3 className="text-sm font-medium">
          Planlanan Altyapı Senaryoları (Kubernetes & İzleme Aşamaları)
        </h3>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PLANNED_SCENARIOS.map((scenario) => (
            <ScenarioCard key={scenario.id} scenario={scenario} />
          ))}
        </div>
      </section>
    </div>
  )
}
