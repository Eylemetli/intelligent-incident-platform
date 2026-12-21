import "server-only"

import axios, { AxiosError, type Method } from "axios"
import type { ZodType } from "zod"

import {
  notificationListResponseSchema,
  notificationResponseSchema,
  type NotificationDelivery,
} from "@/lib/notifications/schemas"
import { getIncidentServiceUrl } from "@/lib/server/env"

const NOTIFICATION_REQUEST_TIMEOUT_MS = 8000

const notificationHttpClient = axios.create({
  timeout: NOTIFICATION_REQUEST_TIMEOUT_MS,
  headers: {
    Accept: "application/json",
  },
  validateStatus: () => true,
})

export class NotificationServiceError extends Error {
  readonly status: number
  readonly retryAfter?: string

  constructor(message: string, status: number, retryAfter?: string) {
    super(message)
    this.name = "NotificationServiceError"
    this.status = status
    this.retryAfter = retryAfter
  }
}

function mapNotificationHttpError(status: number): string {
  switch (status) {
    case 400:
      return "Geçersiz bildirim isteği."
    case 401:
      return "Oturumunuz geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın."
    case 403:
      return "Bildirim geçmişini görüntüleme yetkiniz bulunmuyor."
    case 404:
      return "Bildirim kaydı bulunamadı."
    case 429:
      return "Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin."
    case 502:
    case 503:
    case 504:
      return "Bildirim servisi şu anda kullanılamıyor."
    default:
      return status >= 500
        ? "Bildirim servisinde beklenmeyen bir sunucu hatası oluştu."
        : "Bildirim bilgileri alınamadı."
  }
}

async function requestNotificationService<T>(options: {
  method: Method
  path: string
  token: string
  schema: ZodType<T>
}): Promise<T> {
  const baseUrl = getIncidentServiceUrl()

  try {
    const response = await notificationHttpClient.request({
      method: options.method,
      url: `${baseUrl}${options.path}`,
      headers: {
        Authorization: `Bearer ${options.token}`,
      },
    })

    if (response.status >= 200 && response.status < 300) {
      const parsed = options.schema.safeParse(response.data)
      if (!parsed.success) {
        throw new NotificationServiceError(
          "Bildirim servisi geçersiz bir yanıt döndürdü.",
          502
        )
      }
      return parsed.data
    }

    const retryAfterHeader = response.headers["retry-after"]
    const retryAfter =
      typeof retryAfterHeader === "string" ? retryAfterHeader : undefined

    throw new NotificationServiceError(
      mapNotificationHttpError(response.status),
      response.status,
      retryAfter
    )
  } catch (error) {
    if (error instanceof NotificationServiceError) {
      throw error
    }

    if (error instanceof AxiosError) {
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        throw new NotificationServiceError(
          "Bildirim servisi yanıt vermedi. Lütfen tekrar deneyin.",
          503
        )
      }
    }

    throw new NotificationServiceError(
      "Bildirim servisine bağlanılamıyor.",
      503
    )
  }
}

export async function listNotifications(
  token: string
): Promise<NotificationDelivery[]> {
  return requestNotificationService({
    method: "GET",
    path: "/notifications",
    token,
    schema: notificationListResponseSchema,
  })
}

export async function getNotification(
  id: string,
  token: string
): Promise<NotificationDelivery> {
  return requestNotificationService({
    method: "GET",
    path: `/notifications/${id}`,
    token,
    schema: notificationResponseSchema,
  })
}
