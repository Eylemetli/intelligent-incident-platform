import { z } from "zod"

import {
  backendLoginResponseSchema,
  backendProfileResponseSchema,
  backendRegisterResponseSchema,
  type BackendLoginResponse,
  type BackendProfileResponse,
  type BackendRegisterResponse,
  type LoginRequest,
  type RegisterRequest,
} from "@/lib/auth/schemas"
import { getAuthServiceUrl } from "@/lib/server/env"

const AUTH_REQUEST_TIMEOUT_MS = 5000

export class AuthServiceError extends Error {
  readonly statusCode: number
  readonly isUnavailable: boolean

  constructor(statusCode: number, message: string, isUnavailable = false) {
    super(message)
    this.name = "AuthServiceError"
    this.statusCode = statusCode
    this.isUnavailable = isUnavailable
  }
}

async function requestAuthService<T>(
  path: string,
  init: RequestInit,
  schema: z.ZodType<T>,
  unauthorizedMessage: string
): Promise<T> {
  const url = `${getAuthServiceUrl()}${path}`

  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new AuthServiceError(
      503,
      "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
      true
    )
  }

  if (!response.ok) {
    if (response.status === 400) {
      throw new AuthServiceError(400, "Gönderilen bilgiler geçersiz.")
    }
    if (response.status === 401) {
      throw new AuthServiceError(401, unauthorizedMessage)
    }
    if (response.status === 409) {
      throw new AuthServiceError(409, "Bu e-posta adresi zaten kayıtlı.")
    }
    if (response.status === 429) {
      throw new AuthServiceError(
        429,
        "Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin."
      )
    }
    throw new AuthServiceError(
      503,
      "Kimlik doğrulama servisi geçici olarak kullanılamıyor.",
      true
    )
  }

  let json: unknown
  try {
    json = await response.json()
  } catch {
    throw new AuthServiceError(
      502,
      "Kimlik doğrulama servisinden geçersiz yanıt alındı."
    )
  }

  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    throw new AuthServiceError(
      502,
      "Kimlik doğrulama servisinden geçersiz yanıt alındı."
    )
  }

  return parsed.data
}

export async function loginWithAuthService(
  payload: LoginRequest
): Promise<BackendLoginResponse> {
  return requestAuthService(
    "/auth/login",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    backendLoginResponseSchema,
    "E-posta veya şifre hatalı."
  )
}

export async function registerWithAuthService(
  payload: RegisterRequest
): Promise<BackendRegisterResponse> {
  return requestAuthService(
    "/users/register",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
    backendRegisterResponseSchema,
    "Kayıt işlemi yetkilendirilemedi."
  )
}

export async function getProfileFromAuthService(
  accessToken: string
): Promise<BackendProfileResponse> {
  return requestAuthService(
    "/auth/profile",
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    backendProfileResponseSchema,
    "Oturum geçersiz veya süresi dolmuş."
  )
}
