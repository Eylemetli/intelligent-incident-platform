"use client"

import { useQuery } from "@tanstack/react-query"

import { fetchServicesHealth } from "@/features/services/api/services-api"

export const serviceHealthKeys = {
  all: ["services", "health"] as const,
  list: (userId: string) => ["services", "health", userId] as const,
}

export function useServiceHealth(userId: string) {
  return useQuery({
    queryKey: serviceHealthKeys.list(userId),
    queryFn: fetchServicesHealth,
    enabled: Boolean(userId),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false,
    staleTime: 10_000,
  })
}
