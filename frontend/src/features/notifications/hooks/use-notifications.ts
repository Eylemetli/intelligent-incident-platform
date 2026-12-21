"use client"

import { useQuery } from "@tanstack/react-query"

import {
  fetchNotification,
  fetchNotifications,
} from "@/features/notifications/api/notifications-api"

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (userId: string) => ["notifications", "list", userId] as const,
  detail: (userId: string, id: string) =>
    ["notifications", "detail", userId, id] as const,
}

export function useNotifications(userId: string) {
  return useQuery({
    queryKey: notificationKeys.list(userId),
    queryFn: fetchNotifications,
    enabled: Boolean(userId),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false,
    staleTime: 10_000,
  })
}

export function useNotification(userId: string, id: string) {
  return useQuery({
    queryKey: notificationKeys.detail(userId, id),
    queryFn: () => fetchNotification(id),
    enabled: Boolean(userId && id),
    retry: false,
    staleTime: 10_000,
  })
}
