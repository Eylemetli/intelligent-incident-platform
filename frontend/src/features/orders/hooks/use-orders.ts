"use client"

import { useQuery } from "@tanstack/react-query"

import {
  fetchOrders,
  orderKeys,
  OrdersApiError,
} from "@/features/orders/api/orders-api"

export function useOrders(userId?: string) {
  return useQuery({
    queryKey: orderKeys.list(userId),
    queryFn: fetchOrders,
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
