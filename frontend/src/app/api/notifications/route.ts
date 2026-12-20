import type { NextRequest } from "next/server"

import {
  listNotifications,
  NotificationServiceError,
} from "@/lib/server/notification-client"
import { jsonNoStore } from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  try {
    const notifications = await listNotifications(token)
    return jsonNoStore(notifications, { status: 200 })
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
