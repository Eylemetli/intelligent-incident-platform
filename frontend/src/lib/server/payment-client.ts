import "server-only"

import axios, { AxiosError, type Method } from "axios"
import type { ZodType } from "zod"

import {
  paymentListResponseSchema,
  paymentResponseSchema,
  type CreatePaymentRequest,
  type Payment,
  type ProcessPaymentRequest,
} from "@/lib/payments/schemas"
import { getPaymentServiceUrl } from "@/lib/server/env"

const PAYMENT_REQUEST_TIMEOUT_MS = 8000

const paymentHttpClient = axios.create({
  timeout: PAYMENT_REQUEST_TIMEOUT_MS,
  headers: {
    Accept: "application/json",
  },
  validateStatus: () => true,
})

export class PaymentServiceError extends Error {
  readonly status: number
  readonly retryAfter?: string

  constructor(message: string, status: number, retryAfter?: string) {
    super(message)
    this.name = "PaymentServiceError"
    this.status = status
    this.retryAfter = retryAfter
  }
}

function mapPaymentHttpError(status: number): string {
  switch (status) {
    case 400:
      return "Geçersiz ödeme isteği."
    case 401:
      return "Oturumunuz geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın."
    case 403:
      return "Bu ödeme işlemi için yetkiniz bulunmuyor."
    case 404:
      return "Ödeme veya ilişkili sipariş bulunamadı."
    case 409:
      return "Ödeme veya sipariş durumu bu işlem için uygun değil."
    case 429:
      return "Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin."
    case 502:
    case 503:
    case 504:
      return "Ödeme servisi şu anda kullanılamıyor."
    default:
      return status >= 500
        ? "Ödeme servisinde beklenmeyen bir sunucu hatası oluştu."
        : "Ödeme işlemi tamamlanamadı."
  }
}

async function requestPaymentService<T>(options: {
  method: Method
  path: string
  token: string
  data?: unknown
  schema: ZodType<T>
}): Promise<T> {
  const baseUrl = getPaymentServiceUrl()

  try {
    const response = await paymentHttpClient.request({
      method: options.method,
      url: `${baseUrl}${options.path}`,
      headers: {
        Authorization: `Bearer ${options.token}`,
        ...(options.data !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      data: options.data,
    })

    if (response.status >= 200 && response.status < 300) {
      const parsed = options.schema.safeParse(response.data)
      if (!parsed.success) {
        throw new PaymentServiceError(
          "Ödeme servisi geçersiz bir yanıt döndürdü.",
          502
        )
      }
      return parsed.data
    }

    const retryAfterHeader = response.headers["retry-after"]
    const retryAfter =
      typeof retryAfterHeader === "string" ? retryAfterHeader : undefined

    throw new PaymentServiceError(
      mapPaymentHttpError(response.status),
      response.status,
      retryAfter
    )
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      throw error
    }

    if (error instanceof AxiosError) {
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        throw new PaymentServiceError(
          "Ödeme servisi yanıt vermedi. Lütfen tekrar deneyin.",
          503
        )
      }
    }

    throw new PaymentServiceError(
      "Ödeme servisine bağlanılamıyor.",
      503
    )
  }
}

export async function listPayments(token: string): Promise<Payment[]> {
  return requestPaymentService({
    method: "GET",
    path: "/payments",
    token,
    schema: paymentListResponseSchema,
  })
}

export async function getPayment(id: string, token: string): Promise<Payment> {
  return requestPaymentService({
    method: "GET",
    path: `/payments/${id}`,
    token,
    schema: paymentResponseSchema,
  })
}

export async function createPayment(
  payload: CreatePaymentRequest,
  token: string
): Promise<Payment> {
  return requestPaymentService({
    method: "POST",
    path: "/payments",
    token,
    data: payload,
    schema: paymentResponseSchema,
  })
}

export async function processPayment(
  id: string,
  payload: ProcessPaymentRequest,
  token: string
): Promise<Payment> {
  return requestPaymentService({
    method: "PATCH",
    path: `/payments/${id}/process`,
    token,
    data: payload,
    schema: paymentResponseSchema,
  })
}
