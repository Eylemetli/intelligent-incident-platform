import { useMutation, useQueryClient } from "@tanstack/react-query"
import axios from "axios"
import { z } from "zod"

import {
  backendRegisterResponseSchema,
  logoutResponseSchema,
  sessionResponseSchema,
  type BackendRegisterResponse,
  type LoginRequest,
  type LogoutResponse,
  type RegisterRequest,
  type SessionResponse,
} from "@/lib/auth/schemas"

export class AuthApiError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = "AuthApiError"
    this.statusCode = statusCode
  }
}

const registerApiResponseSchema = z.object({
  user: backendRegisterResponseSchema,
})

export interface RegisterApiResponse {
  user: BackendRegisterResponse
}

export const bffClient = axios.create({
  baseURL: "",
  timeout: 10_000,
  headers: {
    "Content-Type": "application/json",
  },
})

const DEFAULT_ERROR_MESSAGES: Record<number, string> = {
  400: "Gönderilen bilgiler geçersiz.",
  401: "E-posta veya şifre hatalı.",
  409: "Bu e-posta adresi zaten kayıtlı.",
  429: "Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin.",
  502: "Sunucudan geçersiz yanıt alındı.",
  503: "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
}

export function mapAuthApiError(error: unknown): AuthApiError {
  if (error instanceof AuthApiError) {
    return error
  }

  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new AuthApiError(
        503,
        "İstek zaman aşımına uğradı. Lütfen tekrar deneyin."
      )
    }

    if (!error.response) {
      return new AuthApiError(
        503,
        "Sunucuya bağlanılamadı. Ağ bağlantınızı kontrol edin."
      )
    }

    const status = error.response.status
    const responseData = error.response.data as { error?: unknown } | undefined
    const serverMessage =
      typeof responseData?.error === "string" && responseData.error.trim()
        ? responseData.error.trim()
        : undefined

    const message =
      serverMessage ??
      DEFAULT_ERROR_MESSAGES[status] ??
      "İşlem sırasında beklenmeyen bir hata oluştu."

    return new AuthApiError(status, message)
  }

  return new AuthApiError(
    500,
    "İşlem sırasında beklenmeyen bir hata oluştu."
  )
}

export async function loginWithBff(
  payload: LoginRequest
): Promise<SessionResponse> {
  try {
    const response = await bffClient.post("/api/session", {
      email: payload.email,
      password: payload.password,
    })

    const parsed = sessionResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new AuthApiError(502, "Sunucudan geçersiz oturum yanıtı alındı.")
    }

    return parsed.data
  } catch (error) {
    throw mapAuthApiError(error)
  }
}

export async function registerWithBff(
  payload: RegisterRequest
): Promise<RegisterApiResponse> {
  try {
    const response = await bffClient.post("/api/register", {
      name: payload.name,
      email: payload.email,
      password: payload.password,
    })

    const parsed = registerApiResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new AuthApiError(502, "Sunucudan geçersiz kayıt yanıtı alındı.")
    }

    return parsed.data
  } catch (error) {
    throw mapAuthApiError(error)
  }
}

export function useLoginMutation() {
  return useMutation<SessionResponse, AuthApiError, LoginRequest>({
    mutationFn: loginWithBff,
    retry: false,
  })
}

export function useRegisterMutation() {
  return useMutation<RegisterApiResponse, AuthApiError, RegisterRequest>({
    mutationFn: registerWithBff,
    retry: false,
  })
}

export async function logoutWithBff(): Promise<LogoutResponse> {
  try {
    const response = await bffClient.delete("/api/session")

    const parsed = logoutResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new AuthApiError(502, "Sunucudan geçersiz çıkış yanıtı alındı.")
    }

    return parsed.data
  } catch (error) {
    throw mapAuthApiError(error)
  }
}

export function useLogoutMutation() {
  const queryClient = useQueryClient()

  return useMutation<LogoutResponse, AuthApiError, void>({
    mutationFn: logoutWithBff,
    retry: false,
    onSuccess: async () => {
      await queryClient.cancelQueries()
      queryClient.clear()
    },
  })
}
