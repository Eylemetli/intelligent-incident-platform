import axios from "axios"

import {
  incidentListResponseSchema,
  incidentResponseSchema,
  type CreateIncidentRequest,
  type Incident,
  type UpdateIncidentStatusRequest,
} from "@/lib/incidents/schemas"

export class IncidentApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = "IncidentApiError"
    this.status = status
  }
}

const bffIncidentClient = axios.create({
  baseURL: "/api/incidents",
  timeout: 10000,
  headers: {
    Accept: "application/json",
  },
})

function extractErrorMessage(error: unknown): never {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 503
    const serverMessage = (error.response?.data as { error?: unknown } | undefined)
      ?.error
    const message =
      typeof serverMessage === "string" && serverMessage.trim().length > 0
        ? serverMessage
        : status === 401
          ? "Oturumunuz geçersiz veya süresi dolmuş."
          : "Olay servisi şu anda kullanılamıyor."
    throw new IncidentApiError(message, status)
  }

  throw new IncidentApiError("Olay işlemi tamamlanamadı.", 500)
}

export async function fetchIncidents(): Promise<Incident[]> {
  try {
    const response = await bffIncidentClient.get("")
    const parsed = incidentListResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new IncidentApiError("Olay listesi doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof IncidentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function fetchIncident(id: string): Promise<Incident> {
  try {
    const response = await bffIncidentClient.get(`/${id}`)
    const parsed = incidentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new IncidentApiError("Olay detayı doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof IncidentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function createIncidentRequest(
  payload: CreateIncidentRequest
): Promise<Incident> {
  try {
    const response = await bffIncidentClient.post("", payload)
    const parsed = incidentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new IncidentApiError("Oluşturulan olay doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof IncidentApiError) throw error
    extractErrorMessage(error)
  }
}

export async function updateIncidentStatusRequest(
  id: string,
  payload: UpdateIncidentStatusRequest
): Promise<Incident> {
  try {
    const response = await bffIncidentClient.patch(`/${id}/status`, payload)
    const parsed = incidentResponseSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new IncidentApiError("Güncellenen olay doğrulanamadı.", 502)
    }
    return parsed.data
  } catch (error) {
    if (error instanceof IncidentApiError) throw error
    extractErrorMessage(error)
  }
}
