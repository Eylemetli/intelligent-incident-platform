import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as servicesApi from "@/features/services/api/services-api"
import { ServicesOverview } from "@/features/services/components/services-overview"
import { calculateHealthSummary } from "@/features/services/utils/format-health"
import type { ServicesHealthResponse } from "@/lib/services/schemas"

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

const sampleHealthResponse: ServicesHealthResponse = {
  checkedAt: "2026-12-16T17:00:00.000Z",
  services: [
    {
      id: "auth",
      name: "Kimlik Doğrulama Servisi",
      status: "healthy",
      responseTimeMs: 12,
      checkedAt: "2026-12-16T17:00:00.000Z",
      databaseStatus: "up",
    },
    {
      id: "order",
      name: "Sipariş Servisi",
      status: "unhealthy",
      responseTimeMs: 45,
      checkedAt: "2026-12-16T17:00:00.000Z",
      databaseStatus: "down",
    },
    {
      id: "payment",
      name: "Ödeme Servisi",
      status: "unreachable",
      responseTimeMs: null,
      checkedAt: "2026-12-16T17:00:00.000Z",
      databaseStatus: "unknown",
    },
    {
      id: "incident",
      name: "Olay Yönetimi Servisi",
      status: "healthy",
      responseTimeMs: 18,
      checkedAt: "2026-12-16T17:00:00.000Z",
      databaseStatus: "up",
    },
  ],
}

describe("calculateHealthSummary", () => {
  it("computes total, healthy, unhealthy, unreachable, and unknown counts", () => {
    expect(calculateHealthSummary(sampleHealthResponse.services)).toEqual({
      total: 4,
      healthy: 2,
      unhealthy: 1,
      unreachable: 1,
      unknown: 0,
    })
  })
})

describe("ServicesOverview", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("renders partial service health statuses and response times", async () => {
    vi.spyOn(servicesApi, "fetchServicesHealth").mockResolvedValue(
      sampleHealthResponse
    )

    renderWithQuery(<ServicesOverview userId="user-1" />)

    expect(
      await screen.findByText("Kimlik Doğrulama Servisi")
    ).toBeInTheDocument()
    expect(screen.getAllByText("Sağlıklı")).toHaveLength(3) // 1 summary + 2 badges
    expect(screen.getByText("12 ms")).toBeInTheDocument()
    expect(screen.getByText("45 ms")).toBeInTheDocument()
    expect(screen.getByText("Kesik")).toBeInTheDocument()
  })

  it("renders error alert with retry when health BFF fails", async () => {
    vi.spyOn(servicesApi, "fetchServicesHealth").mockRejectedValue(
      new Error("Servis sağlık bilgileri şu anda alınamıyor.")
    )

    renderWithQuery(<ServicesOverview userId="user-1" />)

    expect(
      await screen.findByText("Servis sağlık bilgileri şu anda alınamıyor.")
    ).toBeInTheDocument()
    expect(screen.getByText("Tekrar Dene")).toBeInTheDocument()
  })
})
