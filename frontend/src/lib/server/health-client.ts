import "server-only"

import axios from "axios"

import {
  getAuthServiceUrl,
  getIncidentServiceUrl,
  getOrderServiceUrl,
  getPaymentServiceUrl,
} from "@/lib/server/env"
import type {
  DependencyStatus,
  ServiceHealthItem,
  ServiceHealthStatus,
  ServiceId,
  ServicesHealthResponse,
} from "@/lib/services/schemas"

const HEALTH_TIMEOUT_MS = 3000

const healthHttpClient = axios.create({
  timeout: HEALTH_TIMEOUT_MS,
  maxRedirects: 0,
  headers: {
    Accept: "application/json",
  },
  validateStatus: () => true,
})

interface ServiceTarget {
  id: ServiceId
  name: string
  getBaseUrl: () => string
}

const ALLOWED_SERVICES: readonly ServiceTarget[] = [
  { id: "auth", name: "Kimlik Doğrulama Servisi", getBaseUrl: getAuthServiceUrl },
  { id: "order", name: "Sipariş Servisi", getBaseUrl: getOrderServiceUrl },
  { id: "payment", name: "Ödeme Servisi", getBaseUrl: getPaymentServiceUrl },
  {
    id: "incident",
    name: "Olay Yönetimi Servisi",
    getBaseUrl: getIncidentServiceUrl,
  },
]

interface TerminusBody {
  status?: unknown
  details?: {
    database?: {
      status?: unknown
    }
  }
}

function parseDatabaseStatus(body: TerminusBody): DependencyStatus {
  const dbStatus = body.details?.database?.status
  if (dbStatus === "up" || dbStatus === "down") {
    return dbStatus
  }
  return "unknown"
}

function classifyTerminusResponse(
  httpStatus: number,
  data: unknown
): { status: ServiceHealthStatus; databaseStatus: DependencyStatus } {
  if (typeof data !== "object" || data === null) {
    return { status: "unknown", databaseStatus: "unknown" }
  }

  const body = data as TerminusBody
  const databaseStatus = parseDatabaseStatus(body)

  if (httpStatus === 200 && body.status === "ok") {
    return { status: "healthy", databaseStatus }
  }

  if (
    (httpStatus === 503 || httpStatus === 200) &&
    body.status === "error"
  ) {
    return { status: "unhealthy", databaseStatus }
  }

  return { status: "unknown", databaseStatus }
}

async function checkSingleService(
  target: ServiceTarget
): Promise<ServiceHealthItem> {
  const startedAt = Date.now()
  const checkedAt = new Date().toISOString()

  try {
    const baseUrl = target.getBaseUrl()
    const response = await healthHttpClient.get(`${baseUrl}/health`)
    const responseTimeMs = Math.max(0, Date.now() - startedAt)
    const classified = classifyTerminusResponse(response.status, response.data)

    return {
      id: target.id,
      name: target.name,
      status: classified.status,
      responseTimeMs,
      checkedAt,
      databaseStatus: classified.databaseStatus,
    }
  } catch {
    return {
      id: target.id,
      name: target.name,
      status: "unreachable",
      responseTimeMs: null,
      checkedAt,
      databaseStatus: "unknown",
    }
  }
}

export async function checkAllServicesHealth(): Promise<ServicesHealthResponse> {
  const services = await Promise.all(ALLOWED_SERVICES.map(checkSingleService))
  return {
    services,
    checkedAt: new Date().toISOString(),
  }
}
