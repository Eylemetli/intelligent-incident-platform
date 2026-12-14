"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"

import { createOrder, orderKeys } from "@/features/orders/api/orders-api"
import type { CreateOrderRequest, Order } from "@/lib/orders/schemas"

export function useCreateOrder(userId?: string) {
  const queryClient = useQueryClient()

  return useMutation<Order, Error, CreateOrderRequest>({
    mutationFn: createOrder,
    retry: false,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: orderKeys.list(userId),
      })
    },
  })
}
