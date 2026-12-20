import axios from "axios"

import {
  notificationListResponseSchema,
  notificationResponseSchema,
  type NotificationDelivery,
} from "@/lib/notifications/schemas"

export class NotificationApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "NotificationApiError"
    this.status = status
  }
}

const bffNotificationClient = axios.create({
  baseURL: "/api/notifications",
  timeout: 10000,
  headers: { Accept: "application/json" },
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
          : "Bildirim servisi şu anda kullanılamıyor."
    throw new NotificationApiError(message, status)
  }

  throw new NotificationApiError("Bildirim bilgileri alınamadı.", 500)
}

export async function fetchNotifications(): Promise<NotificationDelivery[]> {
  try {
    const response = await bffNotificationClient.get("")
    const parsed = notificationListResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new NotificationApiError("Bildirim listesi doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof NotificationApiError) throw error
    extractErrorMessage(error)
  }
}

export async function fetchNotification(
  id: string
): Promise<NotificationDelivery> {
  try {
    const response = await bffNotificationClient.get(`/${id}`)
    const parsed = notificationResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new NotificationApiError("Bildirim detayı doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof NotificationApiError) throw error
    extractErrorMessage(error)
  }
}
