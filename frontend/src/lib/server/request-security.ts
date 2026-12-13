import { NextResponse, type NextRequest } from "next/server"

import { getTrustedOrigins } from "@/lib/server/env"

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const

export function jsonNoStore(
  body: unknown,
  init?: Omit<ResponseInit, "headers"> & { headers?: HeadersInit }
): NextResponse {
  const headers = new Headers(init?.headers)
  headers.set("Cache-Control", "no-store")
  return NextResponse.json(body, {
    ...init,
    headers,
  })
}

export function validateSameOrigin(request: NextRequest): NextResponse | null {
  const trustedOrigins = getTrustedOrigins()

  const originHeader = request.headers.get("origin")
  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin
      if (trustedOrigins.has(origin)) {
        return null
      }
    } catch {
      return jsonNoStore(
        { error: "Geçersiz istek kaynağı." },
        { status: 403 }
      )
    }

    return jsonNoStore(
      { error: "Yetkisiz istek kaynağı." },
      { status: 403 }
    )
  }

  const refererHeader = request.headers.get("referer")
  if (refererHeader) {
    try {
      const refererOrigin = new URL(refererHeader).origin
      if (trustedOrigins.has(refererOrigin)) {
        return null
      }
    } catch {
      return jsonNoStore(
        { error: "Geçersiz istek kaynağı." },
        { status: 403 }
      )
    }
  }

  return jsonNoStore(
    { error: "Yetkisiz istek kaynağı." },
    { status: 403 }
  )
}

export function validateJsonContentType(
  request: NextRequest
): NextResponse | null {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? ""
  const mimeType = contentType.split(";")[0]?.trim()

  if (mimeType !== "application/json") {
    return jsonNoStore(
      { error: "Desteklenmeyen içerik türü." },
      { status: 415 }
    )
  }

  return null
}
