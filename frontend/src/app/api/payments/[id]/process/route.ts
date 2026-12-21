import type { NextRequest } from "next/server"
import { z } from "zod"

import { processPaymentRequestSchema } from "@/lib/payments/schemas"
import {
  PaymentServiceError,
  processPayment,
} from "@/lib/server/payment-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

const uuidSchema = z.string().uuid()

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Geçersiz ödeme kimliği." }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonNoStore({ error: "Geçersiz JSON gövdesi." }, { status: 400 })
  }

  const parsed = processPaymentRequestSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "Geçersiz ödeme işleme verisi." },
      { status: 400 }
    )
  }

  try {
    const payment = await processPayment(id, parsed.data, token)
    return jsonNoStore(payment, { status: 200 })
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      const headers: HeadersInit | undefined = error.retryAfter
        ? { "Retry-After": error.retryAfter }
        : undefined
      return jsonNoStore(
        { error: error.message },
        { status: error.status, headers }
      )
    }

    return jsonNoStore(
      { error: "Ödeme servisi şu anda kullanılamıyor." },
      { status: 503 }
    )
  }
}
