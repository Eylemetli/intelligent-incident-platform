import type { NextRequest } from "next/server"
import { z } from "zod"

import { updateIncidentStatusRequestSchema } from "@/lib/incidents/schemas"
import {
  IncidentServiceError,
  updateIncidentStatus,
} from "@/lib/server/incident-client"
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
    return jsonNoStore({ error: "Geçersiz olay kimliği." }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonNoStore({ error: "Geçersiz JSON gövdesi." }, { status: 400 })
  }

  const parsed = updateIncidentStatusRequestSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "Geçersiz olay durumu verisi." },
      { status: 400 }
    )
  }

  try {
    const incident = await updateIncidentStatus(id, parsed.data, token)
    return jsonNoStore(incident, { status: 200 })
  } catch (error) {
    if (error instanceof IncidentServiceError) {
      const headers: HeadersInit | undefined = error.retryAfter
        ? { "Retry-After": error.retryAfter }
        : undefined
      return jsonNoStore(
        { error: error.message },
        { status: error.status, headers }
      )
    }

    return jsonNoStore(
      { error: "Olay servisi şu anda kullanılamıyor." },
      { status: 503 }
    )
  }
}
