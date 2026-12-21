import type { NextRequest } from "next/server"

import { createIncidentRequestSchema } from "@/lib/incidents/schemas"
import {
  createIncident,
  IncidentServiceError,
  listIncidents,
} from "@/lib/server/incident-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"
import { getSessionTokenFromRequest } from "@/lib/server/session-cookie"

function handleIncidentError(error: unknown) {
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

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore({ error: "Oturum bulunamadı." }, { status: 401 })
  }

  try {
    const incidents = await listIncidents(token)
    return jsonNoStore(incidents, { status: 200 })
  } catch (error) {
    return handleIncidentError(error)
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

  const parsed = createIncidentRequestSchema.safeParse(body)
  if (!parsed.success) {
    return jsonNoStore({ error: "Geçersiz olay verisi." }, { status: 400 })
  }

  try {
    const incident = await createIncident(parsed.data, token)
    return jsonNoStore(incident, { status: 201 })
  } catch (error) {
    return handleIncidentError(error)
  }
}
