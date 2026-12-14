"use client"

import { useQuery } from "@tanstack/react-query"

import {
  fetchOrder,
  orderKeys,
  OrdersApiError,
} from "@/features/orders/api/orders-api"
import { orderIdParamSchema } from "@/lib/orders/schemas"

export function useOrder(orderId: string, userId?: string) {
  const isValidId = orderIdParamSchema.safeParse(orderId).success

  return useQuery({
    queryKey: orderKeys.detail(userId, orderId),
    queryFn: () => fetchOrder(orderId),
    enabled: Boolean(userId) && isValidId,
    retry: (failureCount, error) => {
      if (
        error instanceof OrdersApiError &&
        [400, 401, 403, 404].includes(error.statusCode)
      ) {
        return false
      }
      return failureCount < 1
    },
  })
}
