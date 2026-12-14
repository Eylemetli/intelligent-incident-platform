import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PATCH as cancelOrderHandler } from "@/app/api/orders/[id]/cancel/route"
import { PATCH as confirmOrderHandler } from "@/app/api/orders/[id]/confirm/route"
import { GET as getOrderHandler } from "@/app/api/orders/[id]/route"
import {
  GET as listOrdersHandler,
  POST as createOrderHandler,
} from "@/app/api/orders/route"
import { SESSION_COOKIE_NAME } from "@/lib/server/session-cookie"

const SAMPLE_ORDER_ID = "11111111-1111-4111-8111-111111111111"
const SAMPLE_USER_ID = "22222222-2222-4222-8222-222222222222"

const SAMPLE_ORDER = {
  id: SAMPLE_ORDER_ID,
  userId: SAMPLE_USER_ID,
  orderNumber: "ORD-2026-0001",
  totalAmount: "150.50",
  currency: "TRY",
  status: "pending",
  createdAt: "2026-12-13T18:00:00.000Z",
  updatedAt: "2026-12-13T18:00:00.000Z",
}

describe("Phase 3.1 Order BFF Route Handlers", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock)
    process.env.ORDER_SERVICE_URL = "http://localhost:3002"
    process.env.APP_ORIGIN = "http://localhost:3000"
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it("GET /api/orders oturumlu istekte JWT'yi Bearer ile iletir ve sipariş listesini döner", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([SAMPLE_ORDER]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )

    const request = new NextRequest("http://localhost:3000/api/orders", {
      method: "GET",
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
      },
    })

    const response = await listOrdersHandler(request)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(body).toEqual([SAMPLE_ORDER])
    expect(JSON.stringify(body)).not.toContain("secret-jwt-token")
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3002/orders",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer secret-jwt-token",
        }),
      })
    )
  })

  it("oturumsuz istekte 401 döner", async () => {
    const request = new NextRequest("http://localhost:3000/api/orders", {
      method: "GET",
    })

    const response = await listOrdersHandler(request)
    expect(response.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("POST /api/orders geçerli payload ile sipariş oluşturur", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(SAMPLE_ORDER), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    )

    const request = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
      },
      body: JSON.stringify({ totalAmount: 150.5, currency: "TRY" }),
    })

    const response = await createOrderHandler(request)
    const body = await response.json()

    expect(response.status).toBe(201)
    expect(body.id).toBe(SAMPLE_ORDER_ID)
    expect(JSON.stringify(body)).not.toContain("secret-jwt-token")
  })

  it("POST /api/orders desteklenmeyen alanları (userId, status) ve geçersiz tutarı reddeder", async () => {
    const injectedRequest = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
      },
      body: JSON.stringify({
        totalAmount: 100,
        userId: SAMPLE_USER_ID,
        status: "paid",
      }),
    })

    const injectedRes = await createOrderHandler(injectedRequest)
    expect(injectedRes.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()

    const invalidAmountRequest = new NextRequest(
      "http://localhost:3000/api/orders",
      {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
        },
        body: JSON.stringify({ totalAmount: -10 }),
      }
    )

    const invalidAmountRes = await createOrderHandler(invalidAmountRequest)
    expect(invalidAmountRes.status).toBe(400)
  })

  it("cross-origin mutasyon ve geçersiz content-type isteklerini reddeder", async () => {
    const crossOriginReq = new NextRequest("http://localhost:3000/api/orders", {
      method: "POST",
      headers: {
        origin: "https://evil.example.com",
        "content-type": "application/json",
        cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
      },
      body: JSON.stringify({ totalAmount: 100 }),
    })
    expect((await createOrderHandler(crossOriginReq)).status).toBe(403)

    const badContentTypeReq = new NextRequest(
      "http://localhost:3000/api/orders",
      {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "text/plain",
          cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
        },
        body: "totalAmount=100",
      }
    )
    expect((await createOrderHandler(badContentTypeReq)).status).toBe(415)
  })

  it("GET /api/orders/[id] geçersiz UUID'yi 400 ile reddeder, geçerli ID'yi döner", async () => {
    const badReq = new NextRequest(
      "http://localhost:3000/api/orders/not-a-uuid",
      {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token` },
      }
    )
    const badRes = await getOrderHandler(badReq, {
      params: Promise.resolve({ id: "not-a-uuid" }),
    })
    expect(badRes.status).toBe(400)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(SAMPLE_ORDER), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    const okReq = new NextRequest(
      `http://localhost:3000/api/orders/${SAMPLE_ORDER_ID}`,
      {
        method: "GET",
        headers: { cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token` },
      }
    )
    const okRes = await getOrderHandler(okReq, {
      params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual(SAMPLE_ORDER)
  })

  it("PATCH confirm ve cancel 200, 403, 404 ve 409 durumlarını doğru iletir", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ...SAMPLE_ORDER, status: "confirmed" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )
    const confirmReq = new NextRequest(
      `http://localhost:3000/api/orders/${SAMPLE_ORDER_ID}/confirm`,
      {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
        },
      }
    )
    const confirmRes = await confirmOrderHandler(confirmReq, {
      params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
    })
    expect(confirmRes.status).toBe(200)
    expect((await confirmRes.json()).status).toBe("confirmed")

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Forbidden" }), { status: 403 })
    )
    const forbiddenRes = await confirmOrderHandler(confirmReq, {
      params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
    })
    expect(forbiddenRes.status).toBe(403)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not found" }), { status: 404 })
    )
    const notFoundReq = new NextRequest(
      `http://localhost:3000/api/orders/${SAMPLE_ORDER_ID}/cancel`,
      {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
        },
      }
    )
    expect(
      (
        await cancelOrderHandler(notFoundReq, {
          params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
        })
      ).status
    ).toBe(404)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Conflict" }), { status: 409 })
    )
    expect(
      (
        await cancelOrderHandler(notFoundReq, {
          params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
        })
      ).status
    ).toBe(409)
  })

  it("Order Service erişilemediğinde 503 döner, cookie silmez ve bozuk yanıtta 502 döner", async () => {
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED internal stack"))
    const req = new NextRequest("http://localhost:3000/api/orders", {
      method: "GET",
      headers: { cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token` },
    })

    const outageRes = await listOrdersHandler(req)
    const outageBody = await outageRes.json()
    expect(outageRes.status).toBe(503)
    expect(outageRes.headers.get("set-cookie")).toBeNull()
    expect(JSON.stringify(outageBody)).not.toContain("ECONNREFUSED")

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ invalid: true }), { status: 200 })
    )
    const malformedRes = await listOrdersHandler(req)
    expect(malformedRes.status).toBe(502)
  })

  it("PATCH confirm ve cancel cross-origin (403) ve oturumsuz (401) istekleri reddeder", async () => {
    const crossOriginConfirm = new NextRequest(
      `http://localhost:3000/api/orders/${SAMPLE_ORDER_ID}/confirm`,
      {
        method: "PATCH",
        headers: {
          origin: "https://evil.example.com",
          cookie: `${SESSION_COOKIE_NAME}=secret-jwt-token`,
        },
      }
    )
    expect(
      (
        await confirmOrderHandler(crossOriginConfirm, {
          params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
        })
      ).status
    ).toBe(403)

    const unauthCancel = new NextRequest(
      `http://localhost:3000/api/orders/${SAMPLE_ORDER_ID}/cancel`,
      {
        method: "PATCH",
        headers: {
          origin: "http://localhost:3000",
        },
      }
    )
    expect(
      (
        await cancelOrderHandler(unauthCancel, {
          params: Promise.resolve({ id: SAMPLE_ORDER_ID }),
        })
      ).status
    ).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
