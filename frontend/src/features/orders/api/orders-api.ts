import axios from "axios"

import { bffClient } from "@/features/auth/auth-api"
import {
  createOrderRequestSchema,
  orderIdParamSchema,
  orderListSchema,
  orderSchema,
  type CreateOrderRequest,
  type Order,
} from "@/lib/orders/schemas"

export const orderKeys = {
  all: ["orders"] as const,
  list: (userId?: string) => ["orders", "list", userId ?? "anonymous"] as const,
  detail: (userId: string | undefined, orderId: string) =>
    ["orders", "detail", userId ?? "anonymous", orderId] as const,
}

export class OrdersApiError extends Error {
  readonly statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = "OrdersApiError"
    this.statusCode = statusCode
  }
}

const DEFAULT_ORDER_ERROR_MESSAGES: Record<number, string> = {
  400: "Geçersiz sipariş isteği.",
  401: "Oturumunuz geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın.",
  403: "Siparişleri görüntüleme yetkiniz bulunmuyor.",
  404: "Sipariş bulunamadı.",
  429: "Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin.",
  502: "Sipariş servisinden geçersiz yanıt alındı.",
  503: "Sipariş servisi şu anda kullanılamıyor.",
}

export function mapOrdersApiError(error: unknown): OrdersApiError {
  if (error instanceof OrdersApiError) {
    return error
  }

  if (axios.isAxiosError(error)) {
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new OrdersApiError(
        503,
        "Sipariş servisi yanıt vermedi. Lütfen tekrar deneyin."
      )
    }

    const status = error.response?.status
    if (status) {
      const serverMessage =
        typeof error.response?.data === "object" &&
        error.response?.data !== null &&
        "error" in error.response.data &&
        typeof error.response.data.error === "string"
          ? error.response.data.error
          : undefined

      return new OrdersApiError(
        status,
        serverMessage ??
          DEFAULT_ORDER_ERROR_MESSAGES[status] ??
          "Siparişler yüklenirken bir hata oluştu."
      )
    }

    return new OrdersApiError(
      503,
      "Sipariş servisine ulaşılamıyor. Lütfen bağlantınızı kontrol edin."
    )
  }

  return new OrdersApiError(
    500,
    "Siparişler yüklenirken beklenmeyen bir hata oluştu."
  )
}

export async function fetchOrders(): Promise<Order[]> {
  try {
    const response = await bffClient.get<unknown>("/api/orders")
    const parsed = orderListSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new OrdersApiError(502, DEFAULT_ORDER_ERROR_MESSAGES[502])
    }
    return parsed.data
  } catch (error) {
    throw mapOrdersApiError(error)
  }
}

export async function fetchOrder(orderId: string): Promise<Order> {
  const parsedId = orderIdParamSchema.safeParse(orderId)
  if (!parsedId.success) {
    throw new OrdersApiError(400, DEFAULT_ORDER_ERROR_MESSAGES[400])
  }

  try {
    const response = await bffClient.get<unknown>(`/api/orders/${parsedId.data}`)
    const parsed = orderSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new OrdersApiError(502, DEFAULT_ORDER_ERROR_MESSAGES[502])
    }
    return parsed.data
  } catch (error) {
    throw mapOrdersApiError(error)
  }
}

export async function createOrder(
  payload: CreateOrderRequest
): Promise<Order> {
  const validatedPayload = createOrderRequestSchema.parse(payload)
  try {
    const response = await bffClient.post<unknown>(
      "/api/orders",
      validatedPayload
    )
    const parsed = orderSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new OrdersApiError(502, DEFAULT_ORDER_ERROR_MESSAGES[502])
    }
    return parsed.data
  } catch (error) {
    throw mapOrdersApiError(error)
  }
}

export async function confirmOrder(orderId: string): Promise<Order> {
  const parsedId = orderIdParamSchema.safeParse(orderId)
  if (!parsedId.success) {
    throw new OrdersApiError(400, DEFAULT_ORDER_ERROR_MESSAGES[400])
  }

  try {
    const response = await bffClient.patch<unknown>(
      `/api/orders/${parsedId.data}/confirm`
    )
    const parsed = orderSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new OrdersApiError(502, DEFAULT_ORDER_ERROR_MESSAGES[502])
    }
    return parsed.data
  } catch (error) {
    throw mapOrdersApiError(error)
  }
}

export async function cancelOrder(orderId: string): Promise<Order> {
  const parsedId = orderIdParamSchema.safeParse(orderId)
  if (!parsedId.success) {
    throw new OrdersApiError(400, DEFAULT_ORDER_ERROR_MESSAGES[400])
  }

  try {
    const response = await bffClient.patch<unknown>(
      `/api/orders/${parsedId.data}/cancel`
    )
    const parsed = orderSchema.safeParse(response.data)
    if (!parsed.success) {
      throw new OrdersApiError(502, DEFAULT_ORDER_ERROR_MESSAGES[502])
    }
    return parsed.data
  } catch (error) {
    throw mapOrdersApiError(error)
  }
}
