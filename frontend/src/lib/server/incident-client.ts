import "server-only"

import axios, { AxiosError, type Method } from "axios"
import type { ZodType } from "zod"

import {
  incidentListResponseSchema,
  incidentResponseSchema,
  type CreateIncidentRequest,
  type Incident,
  type UpdateIncidentStatusRequest,
} from "@/lib/incidents/schemas"
import { getIncidentServiceUrl } from "@/lib/server/env"

const INCIDENT_REQUEST_TIMEOUT_MS = 8000

const incidentHttpClient = axios.create({
  timeout: INCIDENT_REQUEST_TIMEOUT_MS,
  headers: {
    Accept: "application/json",
  },
  validateStatus: () => true,
})

export class IncidentServiceError extends Error {
  readonly status: number
  readonly retryAfter?: string

  constructor(message: string, status: number, retryAfter?: string) {
    super(message)
    this.name = "IncidentServiceError"
    this.status = status
    this.retryAfter = retryAfter
  }
}

function mapIncidentHttpError(status: number): string {
  switch (status) {
    case 400:
      return "Geçersiz olay isteği."
    case 401:
      return "Oturumunuz geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın."
    case 403:
      return "Bu olay işlemi için yetkiniz bulunmuyor."
    case 404:
      return "Olay kaydı bulunamadı."
    case 409:
      return "Olay durumu bu geçiş için uygun değil."
    case 429:
      return "Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin."
    case 502:
    case 503:
    case 504:
      return "Olay servisi şu anda kullanılamıyor."
    default:
      return status >= 500
        ? "Olay servisinde beklenmeyen bir sunucu hatası oluştu."
        : "Olay işlemi tamamlanamadı."
  }
}

async function requestIncidentService<T>(options: {
  method: Method
  path: string
  token: string
  data?: unknown
  schema: ZodType<T>
}): Promise<T> {
  const baseUrl = getIncidentServiceUrl()

  try {
    const response = await incidentHttpClient.request({
      method: options.method,
      url: `${baseUrl}${options.path}`,
      headers: {
        Authorization: `Bearer ${options.token}`,
        ...(options.data !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      data: options.data,
    })

    if (response.status >= 200 && response.status < 300) {
      const parsed = options.schema.safeParse(response.data)
      if (!parsed.success) {
        throw new IncidentServiceError(
          "Olay servisi geçersiz bir yanıt döndürdü.",
          502
        )
      }
      return parsed.data
    }

    const retryAfterHeader = response.headers["retry-after"]
    const retryAfter =
      typeof retryAfterHeader === "string" ? retryAfterHeader : undefined

    throw new IncidentServiceError(
      mapIncidentHttpError(response.status),
      response.status,
      retryAfter
    )
  } catch (error) {
    if (error instanceof IncidentServiceError) {
      throw error
    }

    if (error instanceof AxiosError) {
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        throw new IncidentServiceError(
          "Olay servisi yanıt vermedi. Lütfen tekrar deneyin.",
          503
        )
      }
    }

    throw new IncidentServiceError("Olay servisine bağlanılamıyor.", 503)
  }
}

export async function listIncidents(token: string): Promise<Incident[]> {
  return requestIncidentService({
    method: "GET",
    path: "/incidents",
    token,
    schema: incidentListResponseSchema,
  })
}

export async function getIncident(id: string, token: string): Promise<Incident> {
  return requestIncidentService({
    method: "GET",
    path: `/incidents/${id}`,
    token,
    schema: incidentResponseSchema,
  })
}

export async function createIncident(
  payload: CreateIncidentRequest,
  token: string
): Promise<Incident> {
  return requestIncidentService({
    method: "POST",
    path: "/incidents",
    token,
    data: payload,
    schema: incidentResponseSchema,
  })
}

export async function updateIncidentStatus(
  id: string,
  payload: UpdateIncidentStatusRequest,
  token: string
): Promise<Incident> {
  return requestIncidentService({
    method: "PATCH",
    path: `/incidents/${id}/status`,
    token,
    data: payload,
    schema: incidentResponseSchema,
  })
}
