import type { NextRequest } from "next/server"

import { orderIdParamSchema } from "@/lib/orders/schemas"
import { confirmOrder, OrderServiceError } from "@/lib/server/order-client"
import {
  jsonNoStore,
  validateSameOrigin,
} from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originError = validateSameOrigin(request)
  if (originError) {
    return originError
  }

  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  const { id } = await context.params
  const parsedId = orderIdParamSchema.safeParse(id)
  if (!parsedId.success) {
    return jsonNoStore({ error: "Geçersiz sipariş kimliği." }, { status: 400 })
  }

  try {
    const order = await confirmOrder(parsedId.data, token)
    return jsonNoStore(order, { status: 200 })
  } catch (error) {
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
}
