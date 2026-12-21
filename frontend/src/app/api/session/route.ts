import type { NextRequest } from "next/server"

import { loginRequestSchema, type SessionResponse } from "@/lib/auth/schemas"
import {
  AuthServiceError,
  getProfileFromAuthService,
  loginWithAuthService,
} from "@/lib/server/auth-client"
import {
  jsonNoStore,
  validateJsonContentType,
  validateSameOrigin,
} from "@/lib/server/request-security"
import {
  calculateSafeSessionMaxAge,
  clearSessionCookie,
  getSessionTokenFromRequest,
  setSessionCookie,
} from "@/lib/server/session-cookie"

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

  const parsed = loginRequestSchema.safeParse(rawBody)
  if (!parsed.success) {
    return jsonNoStore(
      { error: "E-posta veya şifre formatı geçersiz." },
      { status: 400 }
    )
  }

  try {
    const loginResult = await loginWithAuthService(parsed.data)
    const profile = await getProfileFromAuthService(loginResult.accessToken)
    const safeMaxAge = calculateSafeSessionMaxAge(
      loginResult.expiresIn,
      profile.user.exp
    )

    if (safeMaxAge <= 0) {
      return jsonNoStore(
        { error: "Oturum süresi dolmuş." },
        { status: 401 }
      )
    }

    const sessionBody: SessionResponse = {
      authenticated: true,
      user: {
        id: profile.user.sub,
        email: profile.user.email,
        role: profile.user.role,
      },
    }

    const response = jsonNoStore(sessionBody, { status: 200 })
    setSessionCookie(response, loginResult.accessToken, safeMaxAge)
    return response
  } catch (error) {
    if (error instanceof AuthServiceError) {
      return jsonNoStore(
        { error: error.message },
        { status: error.statusCode }
      )
    }

    return jsonNoStore(
      { error: "Oturum açma işlemi sırasında beklenmeyen bir hata oluştu." },
      { status: 500 }
    )
  }
}

export async function GET(request: NextRequest) {
  const token = getSessionTokenFromRequest(request)
  if (!token) {
    return jsonNoStore(
      { error: "Oturum bulunamadı." },
      { status: 401 }
    )
  }

  try {
    const profile = await getProfileFromAuthService(token)

    const sessionBody: SessionResponse = {
      authenticated: true,
      user: {
        id: profile.user.sub,
        email: profile.user.email,
        role: profile.user.role,
      },
    }

    return jsonNoStore(sessionBody, { status: 200 })
  } catch (error) {
    if (error instanceof AuthServiceError) {
      if (error.statusCode === 401) {
        const response = jsonNoStore(
          { error: error.message },
          { status: 401 }
        )
        clearSessionCookie(response)
        return response
      }

      return jsonNoStore(
        { error: error.message },
        { status: error.statusCode }
      )
    }

    return jsonNoStore(
      { error: "Oturum doğrulanırken beklenmeyen bir hata oluştu." },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const originError = validateSameOrigin(request)
  if (originError) {
    return originError
  }

  const response = jsonNoStore({ authenticated: false }, { status: 200 })
  clearSessionCookie(response)
  return response
}
