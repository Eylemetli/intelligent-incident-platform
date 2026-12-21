import type { NextRequest } from "next/server"

import { createPaymentRequestSchema } from "@/lib/payments/schemas"
import {
  createPayment,
  listPayments,
  PaymentServiceError,
} from "@/lib/server/payment-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

function handlePaymentError(error: unknown) {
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

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  try {
    const payments = await listPayments(token)
    return jsonNoStore(payments, { status: 200 })
  } catch (error) {
    return handlePaymentError(error)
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

  const parsed = createPaymentRequestSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "Geçersiz ödeme verisi." },
      { status: 400 }
    )
  }

  try {
    const payment = await createPayment(parsed.data, token)
    return jsonNoStore(payment, { status: 201 })
  } catch (error) {
    return handlePaymentError(error)
  }
}
