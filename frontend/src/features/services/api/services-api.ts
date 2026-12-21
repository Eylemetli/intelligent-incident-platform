import axios from "axios"

import {
  servicesHealthResponseSchema,
  type ServicesHealthResponse,
} from "@/lib/services/schemas"

export class ServiceHealthApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "ServiceHealthApiError"
    this.status = status
  }
}

export async function fetchServicesHealth(): Promise<ServicesHealthResponse> {
  try {
    const response = await axios.get("/api/services/health", {
      timeout: 10000,
      headers: { Accept: "application/json" },
    })
    const parsed = servicesHealthResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new ServiceHealthApiError(
        "Servis sağlık yanıtı doğrulanamadı.",
        502
      )
    }
    return parsed.data
  } catch (error) {
    if (error instanceof ServiceHealthApiError) throw error
    if (axios.isAxiosError(error)) {
      const status = error.response?.status ?? 503
      const message =
        status === 401
          ? "Oturumunuz geçersiz veya süresi dolmuş."
          : "Servis sağlık bilgileri şu anda alınamıyor."
      throw new ServiceHealthApiError(message, status)
    }
    throw new ServiceHealthApiError(
      "Servis sağlık bilgileri alınamadı.",
      500
    )
  }
}
