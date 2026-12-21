import {
  orderListSchema,
  orderSchema,
  type CreateOrderRequest,
  type Order,
} from "@/lib/orders/schemas"
import { getOrderServiceUrl } from "@/lib/server/env"

const ORDER_SERVICE_TIMEOUT_MS = 8_000

export class OrderServiceError extends Error {
  readonly status: number
  readonly retryAfter?: string

  constructor(status: number, message: string, retryAfter?: string) {
    super(message)
    this.name = "OrderServiceError"
    this.status = status
    this.retryAfter = retryAfter
  }
}

function getSanitizedOrderErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "Geçersiz sipariş isteği."
    case 401:
      return "Oturumunuz geçersiz veya süresi dolmuş."
    case 403:
      return "Bu sipariş işlemi için yetkiniz bulunmuyor."
    case 404:
      return "Sipariş bulunamadı."
    case 409:
      return "Sipariş durumu bu işlem için uygun değil."
    case 429:
      return "Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin."
    case 502:
      return "Sipariş servisinden geçersiz yanıt alındı."
    default:
      return "Sipariş servisi şu anda kullanılamıyor."
  }
}

async function requestOrderService(
  path: string,
  init: {
    method: "GET" | "POST" | "PATCH"
    body?: unknown
    accessToken: string
  }
): Promise<unknown> {
  const token = init.accessToken
  if (!token) {
    throw new OrderServiceError(401, "Oturum bulunamadı.")
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), ORDER_SERVICE_TIMEOUT_MS)

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    }

    let serializedBody: string | undefined
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json"
      serializedBody = JSON.stringify(init.body)
    }

    const response = await fetch(`${getOrderServiceUrl()}${path}`, {
      method: init.method,
      headers,
      body: serializedBody,
      cache: "no-store",
      signal: controller.signal,
    })

    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after") ?? undefined
      const mappedStatus =
        response.status >= 500
          ? 503
          : [400, 401, 403, 404, 409, 429].includes(response.status)
            ? response.status
            : 502

      throw new OrderServiceError(
        mappedStatus,
        getSanitizedOrderErrorMessage(mappedStatus),
        retryAfter
      )
    }

    try {
      return await response.json()
    } catch {
      throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
    }
  } catch (error) {
    if (error instanceof OrderServiceError) {
      throw error
    }
    throw new OrderServiceError(503, getSanitizedOrderErrorMessage(503))
  } finally {
    clearTimeout(timeout)
  }
}

export async function listOrders(accessToken: string): Promise<Order[]> {
  const raw = await requestOrderService("/orders", {
    method: "GET",
    accessToken,
  })
  const parsed = orderListSchema.safeParse(raw)
  if (!parsed.success) {
    throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
  }
  return parsed.data
}

export async function getOrderById(
  id: string,
  accessToken: string
): Promise<Order> {
  const raw = await requestOrderService(`/orders/${id}`, {
    method: "GET",
    accessToken,
  })
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) {
    throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
  }
  return parsed.data
}

export async function createOrder(
  payload: CreateOrderRequest,
  accessToken: string
): Promise<Order> {
  const raw = await requestOrderService("/orders", {
    method: "POST",
    body: payload,
    accessToken,
  })
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) {
    throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
  }
  return parsed.data
}

export async function confirmOrder(
  id: string,
  accessToken: string
): Promise<Order> {
  const raw = await requestOrderService(`/orders/${id}/confirm`, {
    method: "PATCH",
    accessToken,
  })
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) {
    throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
  }
  return parsed.data
}

export async function cancelOrder(
  id: string,
  accessToken: string
): Promise<Order> {
  const raw = await requestOrderService(`/orders/${id}/cancel`, {
    method: "PATCH",
    accessToken,
  })
  const parsed = orderSchema.safeParse(raw)
  if (!parsed.success) {
    throw new OrderServiceError(502, getSanitizedOrderErrorMessage(502))
  }
  return parsed.data
}
