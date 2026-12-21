import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { IncidentDetail } from "@/features/incidents/components/incident-detail"
import { IncidentsTable } from "@/features/incidents/components/incidents-table"
import * as incidentsApi from "@/features/incidents/api/incidents-api"
import {
  createIncidentRequestSchema,
  incidentResponseSchema,
  updateIncidentStatusRequestSchema,
} from "@/lib/incidents/schemas"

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

const sampleIncident = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Ödeme servisi yüksek gecikme",
  description: "Son 5 dakikada p95 gecikmesi 3 saniyeyi aştı.",
  sourceService: "payment-service",
  source: "manual" as const,
  alertName: null,
  alertFingerprint: null,
  alertStartsAt: null,
  severity: "high" as const,
  status: "open" as const,
  errorCode: "PAYMENT_TIMEOUT",
  resolvedAt: null,
  createdAt: "2026-12-15T07:00:00.000Z",
  updatedAt: "2026-12-15T07:00:00.000Z",
}

describe("Incident Schemas", () => {
  it("validates incidentResponseSchema", () => {
    expect(incidentResponseSchema.safeParse(sampleIncident).success).toBe(true)
  })

  it("validates createIncidentRequestSchema", () => {
    expect(
      createIncidentRequestSchema.safeParse({
        title: "Test Olay",
        description: "Detay",
        sourceService: "order-service",
        severity: "critical",
      }).success
    ).toBe(true)

    expect(
      createIncidentRequestSchema.safeParse({
        title: "",
        description: "Detay",
        sourceService: "order-service",
      }).success
    ).toBe(false)
  })

  it("validates updateIncidentStatusRequestSchema", () => {
    expect(
      updateIncidentStatusRequestSchema.safeParse({ status: "investigating" })
        .success
    ).toBe(true)
    expect(
      updateIncidentStatusRequestSchema.safeParse({ status: "invalid" }).success
    ).toBe(false)
  })
})

describe("IncidentsTable & IncidentDetail", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("renders empty state when there are no incidents", async () => {
    vi.spyOn(incidentsApi, "fetchIncidents").mockResolvedValue([])

    renderWithQuery(
      <IncidentsTable userId="user-1" userRole="developer" />
    )

    expect(
      await screen.findByText("Gösterilecek olay kaydı bulunmuyor.")
    ).toBeInTheDocument()
    expect(screen.queryByText("Yeni Olay Oluştur")).not.toBeInTheDocument()
  })

  it("renders incident rows and create button for admin", async () => {
    vi.spyOn(incidentsApi, "fetchIncidents").mockResolvedValue([sampleIncident])

    renderWithQuery(
      <IncidentsTable userId="user-1" userRole="admin" />
    )

    expect(
      await screen.findByText("Ödeme servisi yüksek gecikme")
    ).toBeInTheDocument()
    expect(screen.getByText("Yüksek")).toBeInTheDocument()
    expect(screen.getByText("Açık")).toBeInTheDocument()
    expect(screen.getByText("Yeni Olay Oluştur")).toBeInTheDocument()
  })

  it("shows status transition buttons for admin on open incident, hides for developer and resolved", async () => {
    vi.spyOn(incidentsApi, "fetchIncident").mockResolvedValue(sampleIncident)

    const { unmount } = renderWithQuery(
      <IncidentDetail
        userId="user-1"
        userRole="admin"
        incidentId={sampleIncident.id}
      />
    )

    expect(await screen.findByText("İncelemeye Al")).toBeInTheDocument()
    expect(screen.getByText("Çözüldü İşaretle")).toBeInTheDocument()
    unmount()

    renderWithQuery(
      <IncidentDetail
        userId="user-1"
        userRole="developer"
        incidentId={sampleIncident.id}
      />
    )

    expect(
      await screen.findByText("Ödeme servisi yüksek gecikme")
    ).toBeInTheDocument()
    expect(screen.queryByText("İncelemeye Al")).not.toBeInTheDocument()
    expect(screen.queryByText("Çözüldü İşaretle")).not.toBeInTheDocument()
  })
})
