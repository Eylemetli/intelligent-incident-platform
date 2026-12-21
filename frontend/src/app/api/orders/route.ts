import type { NextRequest } from "next/server"

import { createOrderRequestSchema } from "@/lib/orders/schemas"
import {
  createOrder,
  listOrders,
  OrderServiceError,
} from "@/lib/server/order-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

function handleOrderError(error: unknown) {
  if (error instanceof OrderServiceError) {
    const headers: HeadersInit | undefined = error.retryAfter
      ? { "Retry-After": error.retryAfter }
      : undefined
    return jsonNoStore(
      { error: error.message },
      { status: error.status, headers }
    )
  }

  return jsonNoStore(
    { error: "Sipariş servisi şu anda kullanılamıyor." },
    { status: 503 }
  )
}

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  try {
    const orders = await listOrders(token)
    return jsonNoStore(orders, { status: 200 })
  } catch (error) {
    return handleOrderError(error)
  }
}

export async function POST(request: NextRequest) {
  const originError = validateSameOrigin(request)
  if (originError) {
    return originError
  }

  const contentTypeError = validateJsonContentType(request)
  if (contentTypeError) {
    return contentTypeError
  }

  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonNoStore({ error: "Geçersiz JSON gövdesi." }, { status: 400 })
  }

  const parsed = createOrderRequestSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "Geçersiz sipariş verisi." },
      { status: 400 }
    )
  }

  try {
    const order = await createOrder(parsed.data, token)
    return jsonNoStore(order, { status: 201 })
  } catch (error) {
    return handleOrderError(error)
  }
}
