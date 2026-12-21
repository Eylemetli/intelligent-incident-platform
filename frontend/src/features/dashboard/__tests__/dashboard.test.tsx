import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildIncidentTrendData,
  buildSeverityDistribution,
  calculateDashboardMetrics,
  getRecentIncidents,
} from "@/features/dashboard/dashboard-metrics"
import { DashboardOverview } from "@/features/dashboard/dashboard-overview"
import * as incidentsApi from "@/features/incidents/api/incidents-api"
import type { Incident } from "@/lib/incidents/schemas"

function makeIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Örnek Olay",
    description: "Detay",
    sourceService: "payment-service",
    source: "application",
    alertName: null,
    alertFingerprint: null,
    alertStartsAt: null,
    severity: "medium",
    status: "open",
    errorCode: null,
    resolvedAt: null,
    createdAt: "2026-12-15T08:00:00.000Z",
    updatedAt: "2026-12-15T08:00:00.000Z",
    ...overrides,
  }
}

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  )
}

describe("dashboard-metrics", () => {
  it("calculates total, active, unresolved critical, and resolved counts", () => {
    const incidents = [
      makeIncident({ id: "1", status: "open", severity: "critical" }),
      makeIncident({ id: "2", status: "investigating", severity: "high" }),
      makeIncident({
        id: "3",
        status: "resolved",
        severity: "critical",
        resolvedAt: "2026-12-15T09:00:00.000Z",
      }),
      makeIncident({ id: "4", status: "open", severity: "low" }),
    ]

    expect(calculateDashboardMetrics(incidents)).toEqual({
      total: 4,
      active: 3,
      critical: 1,
      resolved: 1,
    })

    expect(calculateDashboardMetrics([])).toEqual({
      total: 0,
      active: 0,
      critical: 0,
      resolved: 0,
    })
  })

  it("builds 7-day chronological trend using createdAt and resolvedAt", () => {
    const refDate = new Date(2026, 11, 15, 12, 0, 0)
    const incidents = [
      makeIncident({
        createdAt: new Date(2026, 11, 15, 10, 0, 0).toISOString(),
        resolvedAt: new Date(2026, 11, 15, 11, 0, 0).toISOString(),
        status: "resolved",
      }),
      makeIncident({
        createdAt: new Date(2026, 11, 13, 9, 0, 0).toISOString(),
        resolvedAt: null,
      }),
    ]

    const trend = buildIncidentTrendData(incidents, refDate)
    expect(trend).toHaveLength(7)
    expect(trend[0].dateKey).toBe("2026-12-09")
    expect(trend[6].dateKey).toBe("2026-12-15")
    expect(trend[6].createdCount).toBe(1)
    expect(trend[6].resolvedCount).toBe(1)
    expect(trend[4].createdCount).toBe(1)
    expect(trend[4].resolvedCount).toBe(0)
  })

  it("builds severity distribution and recent incidents", () => {
    const incidents = Array.from({ length: 6 }).map((_, idx) =>
      makeIncident({
        id: `id-${idx}`,
        severity: idx === 0 ? "critical" : "low",
        createdAt: new Date(2026, 11, 10 + idx, 10, 0, 0).toISOString(),
      })
    )

    const dist = buildSeverityDistribution(incidents)
    expect(dist.find((d) => d.severity === "critical")?.count).toBe(1)
    expect(dist.find((d) => d.severity === "low")?.count).toBe(5)

    const recent = getRecentIncidents(incidents, 5)
    expect(recent).toHaveLength(5)
    expect(recent[0].id).toBe("id-5")
  })
})

describe("DashboardOverview", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("renders empty state when there are no incidents", async () => {
    vi.spyOn(incidentsApi, "fetchIncidents").mockResolvedValue([])

    renderWithQuery(<DashboardOverview userId="user-1" />)

    expect(
      await screen.findByText("Gösterilecek olay kaydı bulunmuyor.")
    ).toBeInTheDocument()
  })

  it("renders error alert with retry when API fails", async () => {
    vi.spyOn(incidentsApi, "fetchIncidents").mockRejectedValue(
      new Error("Olay servisi şu anda kullanılamıyor.")
    )

    renderWithQuery(<DashboardOverview userId="user-1" />)

    expect(
      await screen.findByText("Olay servisi şu anda kullanılamıyor.")
    ).toBeInTheDocument()
    expect(screen.getByText("Tekrar Dene")).toBeInTheDocument()
  })

  it("renders real incident metrics and recent incident link", async () => {
    vi.spyOn(incidentsApi, "fetchIncidents").mockResolvedValue([
      makeIncident({
        id: "11111111-1111-4111-8111-111111111111",
        title: "Kritik Veritabanı Hatası",
        severity: "critical",
        status: "open",
      }),
    ])

    renderWithQuery(<DashboardOverview userId="user-1" />)

    const link = await screen.findByRole("link", {
      name: "Kritik Veritabanı Hatası",
    })
    expect(link).toHaveAttribute(
      "href",
      "/incidents/11111111-1111-4111-8111-111111111111"
    )
  })
})
