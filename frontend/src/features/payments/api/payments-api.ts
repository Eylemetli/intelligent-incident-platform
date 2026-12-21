import axios from "axios"

import {
  paymentListResponseSchema,
  paymentResponseSchema,
  type CreatePaymentRequest,
  type Payment,
  type ProcessPaymentRequest,
} from "@/lib/payments/schemas"

export class PaymentApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "PaymentApiError"
    this.status = status
  }
}

const bffPaymentClient = axios.create({
  baseURL: "/api/payments",
  timeout: 10000,
  headers: {
    Accept: "application/json",
  },
})

function extractErrorMessage(error: unknown): never {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 503
    const serverMessage = (error.response?.data as { error?: unknown } | undefined)
      ?.error
    const message =
      typeof serverMessage === "string" && serverMessage.trim().length > 0
        ? serverMessage
        : status === 401
          ? "Oturumunuz geçersiz veya süresi dolmuş."
          : "Ödeme servisi şu anda kullanılamıyor."
    throw new PaymentApiError(message, status)
  }

  throw new PaymentApiError("Ödeme işlemi tamamlanamadı.", 500)
}

export async function fetchPayments(): Promise<Payment[]> {
  try {
    const response = await bffPaymentClient.get("")
    const parsed = paymentListResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new PaymentApiError("Ödeme listesi doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof PaymentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function fetchPayment(id: string): Promise<Payment> {
  try {
    const response = await bffPaymentClient.get(`/${id}`)
    const parsed = paymentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new PaymentApiError("Ödeme detayı doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof PaymentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function createPaymentRequest(
  payload: CreatePaymentRequest
): Promise<Payment> {
  try {
    const response = await bffPaymentClient.post("", payload)
    const parsed = paymentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new PaymentApiError("Oluşturulan ödeme doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof PaymentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function processPaymentRequest(
  id: string,
  payload: ProcessPaymentRequest
): Promise<Payment> {
  try {
    const response = await bffPaymentClient.patch(`/${id}/process`, payload)
    const parsed = paymentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new PaymentApiError("İşlenen ödeme doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof PaymentApiError) throw error
    extractErrorMessage(error)
  }
}
