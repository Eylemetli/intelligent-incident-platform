import type { NextRequest } from "next/server"
import { z } from "zod"

import {
  getNotification,
  NotificationServiceError,
} from "@/lib/server/notification-client"
import { jsonNoStore } from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

const uuidSchema = z.string().uuid()

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  const { id } = await context.params
  if (!uuidSchema.safeParse(id).success) {
    return jsonNoStore({ error: "Geçersiz bildirim kimliği." }, { status: 400 })
  }

  try {
    const notification = await getNotification(id, token)
    return jsonNoStore(notification, { status: 200 })
  } catch (error) {
    if (error instanceof NotificationServiceError) {
      const headers: HeadersInit | undefined = error.retryAfter
        ? { "Retry-After": error.retryAfter }
        : undefined
      return jsonNoStore(
        { error: error.message },
        { status: error.status, headers }
      )
    }

    return jsonNoStore(
      { error: "Bildirim servisi şu anda kullanılamıyor." },
      { status: 503 }
    )
  }
}
