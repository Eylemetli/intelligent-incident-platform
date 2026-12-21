import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/server/incident-client", () => ({
  IncidentServiceError: class extends Error {},
  listIncidents: vi.fn(),
  getIncident: vi.fn(),
  createIncident: vi.fn(),
  updateIncidentStatus: vi.fn(),
}))
vi.mock("@/lib/server/payment-client", () => ({
  PaymentServiceError: class extends Error {},
  listPayments: vi.fn(),
  getPayment: vi.fn(),
  createPayment: vi.fn(),
  processPayment: vi.fn(),
}))
vi.mock("@/lib/server/notification-client", () => ({
  NotificationServiceError: class extends Error {},
  listNotifications: vi.fn(),
  getNotification: vi.fn(),
}))
vi.mock("@/lib/server/health-client", () => ({
  checkAllServicesHealth: vi.fn(),
}))

import { GET as getIncidents, POST as postIncident } from "@/app/api/incidents/route"
import { GET as getIncidentById } from "@/app/api/incidents/[id]/route"
import { PATCH as patchIncidentStatus } from "@/app/api/incidents/[id]/status/route"
import { GET as getNotifications } from "@/app/api/notifications/route"
import { GET as getNotificationById } from "@/app/api/notifications/[id]/route"
import { GET as getPayments, POST as postPayment } from "@/app/api/payments/route"
import { GET as getPaymentById } from "@/app/api/payments/[id]/route"
import { PATCH as patchProcessPayment } from "@/app/api/payments/[id]/process/route"
import { GET as getServicesHealth } from "@/app/api/services/health/route"
import { notificationResponseSchema } from "@/lib/notifications/schemas"
import { paymentResponseSchema } from "@/lib/payments/schemas"

function makeRequest(
  url: string,
  options: {
    method?: string
    cookie?: string
    origin?: string
    contentType?: string
    body?: string
  } = {}
): NextRequest {
  const headers = new Headers()
  if (options.cookie) headers.set("cookie", options.cookie)
  if (options.origin) headers.set("origin", options.origin)
  if (options.contentType) headers.set("content-type", options.contentType)

  return new NextRequest(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body,
  })
}

describe("BFF Security Controls", () => {
  it("rejects unauthenticated requests with 401 and no-store", async () => {
    const responses = await Promise.all([
      getPayments(makeRequest("http://localhost:3000/api/payments")),
      getIncidents(makeRequest("http://localhost:3000/api/incidents")),
      getNotifications(makeRequest("http://localhost:3000/api/notifications")),
      getServicesHealth(makeRequest("http://localhost:3000/api/services/health")),
    ])

    for (const res of responses) {
      expect(res.status).toBe(401)
      expect(res.headers.get("cache-control")).toContain("no-store")
    }
  })

  it("enforces same-origin protection on mutations", async () => {
    const crossOriginPost = makeRequest("http://localhost:3000/api/payments", {
      method: "POST",
      origin: "https://evil.example.com",
      cookie: "incidentops_session=valid-token",
      contentType: "application/json",
      body: JSON.stringify({}),
    })
    const res1 = await postPayment(crossOriginPost)
    expect(res1.status).toBe(403)

    const crossOriginIncident = makeRequest(
      "http://localhost:3000/api/incidents",
      {
        method: "POST",
        origin: "https://evil.example.com",
        cookie: "incidentops_session=valid-token",
        contentType: "application/json",
        body: JSON.stringify({}),
      }
    )
    const res2 = await postIncident(crossOriginIncident)
    expect(res2.status).toBe(403)

    const crossOriginPatch = makeRequest(
      "http://localhost:3000/api/incidents/11111111-1111-4111-8111-111111111111/status",
      {
        method: "PATCH",
        origin: "https://evil.example.com",
        cookie: "incidentops_session=valid-token",
        contentType: "application/json",
        body: JSON.stringify({ status: "investigating" }),
      }
    )
    const res3 = await patchIncidentStatus(crossOriginPatch, {
      params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }),
    })
    expect(res3.status).toBe(403)
  })

  it("validates UUID route parameters on detail and mutation endpoints", async () => {
    const authHeaders = {
      cookie: "incidentops_session=valid-token",
      origin: "http://localhost:3000",
      contentType: "application/json",
    }

    const r1 = await getPaymentById(
      makeRequest("http://localhost:3000/api/payments/not-a-uuid", authHeaders),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    )
    expect(r1.status).toBe(400)

    const r2 = await getIncidentById(
      makeRequest("http://localhost:3000/api/incidents/not-a-uuid", authHeaders),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    )
    expect(r2.status).toBe(400)

    const r3 = await getNotificationById(
      makeRequest(
        "http://localhost:3000/api/notifications/not-a-uuid",
        authHeaders
      ),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    )
    expect(r3.status).toBe(400)

    const r4 = await patchProcessPayment(
      makeRequest("http://localhost:3000/api/payments/not-a-uuid/process", {
        method: "PATCH",
        ...authHeaders,
        body: JSON.stringify({ result: "success" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    )
    expect(r4.status).toBe(400)
  })

  it("strips sensitive worker lock and coordination metadata in Zod schemas", () => {
    const sanitizedNotification = notificationResponseSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      incidentId: "22222222-2222-4222-8222-222222222222",
      eventType: "opened",
      channel: "telegram",
      status: "sent",
      attempts: 1,
      lastError: null,
      createdAt: "2026-12-21T09:00:00.000Z",
      updatedAt: "2026-12-21T09:00:00.000Z",
      lockedBy: "worker-secret-id",
      lockedAt: "2026-12-21T09:00:00.000Z",
      payload: { chatId: "12345" },
    })
    expect("lockedBy" in sanitizedNotification).toBe(false)
    expect("lockedAt" in sanitizedNotification).toBe(false)
    expect("payload" in sanitizedNotification).toBe(false)

    const sanitizedPayment = paymentResponseSchema.parse({
      id: "11111111-1111-4111-8111-111111111111",
      orderId: "22222222-2222-4222-8222-222222222222",
      userId: "33333333-3333-4333-8333-333333333333",
      amount: "100.00",
      currency: "TRY",
      status: "pending",
      failureReason: null,
      createdAt: "2026-12-21T09:00:00.000Z",
      updatedAt: "2026-12-21T09:00:00.000Z",
      processingState: "reserved",
      recoveryLockedBy: "worker-1",
    })
    expect("processingState" in sanitizedPayment).toBe(false)
    expect("recoveryLockedBy" in sanitizedPayment).toBe(false)
  })
})
