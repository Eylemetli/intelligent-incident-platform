"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import {
  confirmOrder,
  orderKeys,
  OrdersApiError,
} from "@/features/orders/api/orders-api"
import type { Order } from "@/lib/orders/schemas"

export function useConfirmOrder(orderId: string, userId?: string) {
  const queryClient = useQueryClient()

  return useMutation<Order, Error, void>({
    mutationFn: () => confirmOrder(orderId),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orderKeys.list(userId) }),
        queryClient.invalidateQueries({
          queryKey: orderKeys.detail(userId, orderId),
        }),
      ])
    },
    onError: async (error) => {
      if (error instanceof OrdersApiError && error.statusCode === 409) {
        await queryClient.invalidateQueries({
          queryKey: orderKeys.detail(userId, orderId),
        })
      }
    },
  })
}
