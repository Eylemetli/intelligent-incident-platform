import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as notificationsApi from "@/features/notifications/api/notifications-api"
import { NotificationsOverview } from "@/features/notifications/components/notifications-overview"
import { calculateNotificationSummary } from "@/features/notifications/utils/format-notification"
import {
  notificationResponseSchema,
  type NotificationDelivery,
} from "@/lib/notifications/schemas"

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

const sampleNotification: NotificationDelivery = {
  id: "11111111-1111-4111-8111-111111111111",
  incidentId: "22222222-2222-4222-8222-222222222222",
  incident: {
    id: "22222222-2222-4222-8222-222222222222",
    title: "Ödeme Servisi Kesintisi",
    sourceService: "payment-service",
    severity: "high",
    status: "open",
  },
  eventType: "opened",
  channel: "telegram",
  status: "sent",
  attempts: 1,
  maxAttempts: 5,
  lastError: null,
  nextAttemptAt: "2026-12-16T17:00:00.000Z",
  sentAt: "2026-12-16T17:00:05.000Z",
  createdAt: "2026-12-16T17:00:00.000Z",
  updatedAt: "2026-12-16T17:00:05.000Z",
}

describe("Notification Schemas & Summary", () => {
  it("strips sensitive internal fields from notification response", () => {
    const parsed = notificationResponseSchema.parse({
      ...sampleNotification,
      lockedBy: "worker-lock-uuid",
      lockedAt: "2026-12-16T17:00:00.000Z",
    })
    expect("lockedBy" in parsed).toBe(false)
    expect("lockedAt" in parsed).toBe(false)
  })

  it("calculates summary counts accurately", () => {
    expect(
      calculateNotificationSummary([
        sampleNotification,
        { ...sampleNotification, id: "2", status: "pending" },
        { ...sampleNotification, id: "3", status: "processing" },
        { ...sampleNotification, id: "4", status: "failed" },
      ])
    ).toEqual({
      total: 4,
      sent: 1,
      pending: 1,
      processing: 1,
      failed: 1,
    })
  })
})

describe("NotificationsOverview", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("renders empty state when there are no notifications", async () => {
    vi.spyOn(notificationsApi, "fetchNotifications").mockResolvedValue([])

    renderWithQuery(<NotificationsOverview userId="user-1" />)

    expect(
      await screen.findByText("Gösterilecek bildirim kaydı bulunmuyor.")
    ).toBeInTheDocument()
  })

  it("renders notification rows with incident link and Turkish labels", async () => {
    vi.spyOn(notificationsApi, "fetchNotifications").mockResolvedValue([
      sampleNotification,
    ])

    renderWithQuery(<NotificationsOverview userId="user-1" />)

    const incidentLink = await screen.findByRole("link", {
      name: "Ödeme Servisi Kesintisi",
    })
    expect(incidentLink).toHaveAttribute(
      "href",
      `/incidents/${sampleNotification.incidentId}`
    )
    expect(screen.getAllByText("Telegram").length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText("Gönderildi").length).toBeGreaterThanOrEqual(1)
  })

  it("renders error alert with retry when API fails", async () => {
    vi.spyOn(notificationsApi, "fetchNotifications").mockRejectedValue(
      new Error("Bildirim servisi şu anda kullanılamıyor.")
    )

    renderWithQuery(<NotificationsOverview userId="user-1" />)

    expect(
      await screen.findByText("Bildirim servisi şu anda kullanılamıyor.")
    ).toBeInTheDocument()
    expect(screen.getByText("Tekrar Dene")).toBeInTheDocument()
  })
})
