const DEFAULT_AUTH_SERVICE_URL = "http://localhost:3001"
const DEFAULT_ORDER_SERVICE_URL = "http://localhost:3002"
const DEFAULT_PAYMENT_SERVICE_URL = "http://localhost:3003"
const DEFAULT_INCIDENT_SERVICE_URL = "http://localhost:3004"
const DEFAULT_APP_ORIGIN = "http://localhost:3000"

export function getAuthServiceUrl(): string {
  const raw = process.env.AUTH_SERVICE_URL?.trim() || DEFAULT_AUTH_SERVICE_URL
  const parsed = new URL(raw)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("AUTH_SERVICE_URL must use http or https protocol")
  }
  return parsed.origin
}

export function getOrderServiceUrl(): string {
  const raw = process.env.ORDER_SERVICE_URL?.trim() || DEFAULT_ORDER_SERVICE_URL
  const parsed = new URL(raw)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("ORDER_SERVICE_URL must use http or https protocol")
  }
  return parsed.origin
}

export function getPaymentServiceUrl(): string {
  const raw =
    process.env.PAYMENT_SERVICE_URL?.trim() || DEFAULT_PAYMENT_SERVICE_URL
  const parsed = new URL(raw)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("PAYMENT_SERVICE_URL must use http or https protocol")
  }
  return parsed.origin
}

export function getIncidentServiceUrl(): string {
  const raw =
    process.env.INCIDENT_SERVICE_URL?.trim() || DEFAULT_INCIDENT_SERVICE_URL
  const parsed = new URL(raw)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("INCIDENT_SERVICE_URL must use http or https protocol")
  }
  return parsed.origin
}

export function getTrustedOrigins(): Set<string> {
  const raw = process.env.APP_ORIGIN?.trim() || DEFAULT_APP_ORIGIN
  const origins = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => new URL(entry).origin)

  return new Set(origins)
}
