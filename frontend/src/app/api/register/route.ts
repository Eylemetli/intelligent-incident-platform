import type { NextRequest } from "next/server"

import { registerRequestSchema } from "@/lib/auth/schemas"
import {
  AuthServiceError,
  registerWithAuthService,
} from "@/lib/server/auth-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"

export async function POST(request: NextRequest) {
  const originError = validateSameOrigin(request)
  if (originError) {
    return originError
  }

  const contentTypeError = validateJsonContentType(request)
  if (contentTypeError) {
    return contentTypeError
  }

  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return jsonNoStore(
      { error: "Geçersiz JSON gövdesi." },
      { status: 400 }
    )
  }

  const parsed = registerRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "Kayıt bilgileri geçersiz." },
      { status: 400 }
    )
  }

  try {
    const createdUser = await registerWithAuthService(parsed.data)

    return jsonNoStore(
      {
        user: {
          id: createdUser.id,
          name: createdUser.name,
          email: createdUser.email,
          role: createdUser.role,
          createdAt: createdUser.createdAt,
        },
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonNoStore(
        { error: error.message },
        { status: error.statusCode }
      )
    }

    return jsonNoStore(
      { error: "Kayıt işlemi sırasında beklenmeyen bir hata oluştu." },
      { status: 500 }
    )
  }
}
