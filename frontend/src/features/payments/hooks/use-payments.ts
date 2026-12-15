"use client"

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import { orderKeys } from "@/features/orders/api/orders-api"
import {
  createPaymentRequest,
  fetchPayment,
  fetchPayments,
  processPaymentRequest,
} from "@/features/payments/api/payments-api"
import type {
  CreatePaymentRequest,
  ProcessPaymentRequest,
} from "@/lib/payments/schemas"

export const paymentKeys = {
  all: ["payments"] as const,
  list: (userId: string) => ["payments", "list", userId] as const,
  detail: (userId: string, id: string) =>
    ["payments", "detail", userId, id] as const,
}

export function usePayments(userId: string) {
  return useQuery({
    queryKey: paymentKeys.list(userId),
    queryFn: fetchPayments,
    enabled: Boolean(userId),
    staleTime: 15_000,
  })
}

export function usePayment(userId: string, id: string) {
  return useQuery({
    queryKey: paymentKeys.detail(userId, id),
    queryFn: () => fetchPayment(id),
    enabled: Boolean(userId && id),
    staleTime: 10_000,
  })
}

export function useCreatePayment(userId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: CreatePaymentRequest) =>
      createPaymentRequest(payload),
    retry: false,
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: paymentKeys.list(userId),
        }),
        queryClient.invalidateQueries({
          queryKey: orderKeys.list(userId),
        }),
        queryClient.invalidateQueries({
          queryKey: orderKeys.detail(userId, created.orderId),
        }),
      ])
    },
  })
}

export function useProcessPayment(userId: string, paymentId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: ProcessPaymentRequest) =>
      processPaymentRequest(paymentId, payload),
    retry: false,
    onSuccess: async (updated) => {
      queryClient.setQueryData(
        paymentKeys.detail(userId, paymentId),
        updated
      )
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: paymentKeys.list(userId),
        }),
        queryClient.invalidateQueries({
          queryKey: orderKeys.list(userId),
        }),
        queryClient.invalidateQueries({
          queryKey: orderKeys.detail(userId, updated.orderId),
        }),
      ])
    },
  })
}
