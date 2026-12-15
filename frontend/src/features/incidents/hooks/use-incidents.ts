"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import {
  createIncidentRequest,
  fetchIncident,
  fetchIncidents,
  updateIncidentStatusRequest,
} from "@/features/incidents/api/incidents-api"
import type {
  CreateIncidentRequest,
  UpdateIncidentStatusRequest,
} from "@/lib/incidents/schemas"

export const incidentKeys = {
  all: ["incidents"] as const,
  list: (userId: string) => ["incidents", "list", userId] as const,
  detail: (userId: string, id: string) =>
    ["incidents", "detail", userId, id] as const,
}

export function useIncidents(userId: string) {
  return useQuery({
    queryKey: incidentKeys.list(userId),
    queryFn: fetchIncidents,
    enabled: Boolean(userId),
    staleTime: 15_000,
  })
}

export function useIncident(userId: string, id: string) {
  return useQuery({
    queryKey: incidentKeys.detail(userId, id),
    queryFn: () => fetchIncident(id),
    enabled: Boolean(userId && id),
    staleTime: 10_000,
  })
}

export function useCreateIncident(userId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: CreateIncidentRequest) =>
      createIncidentRequest(payload),
    retry: false,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: incidentKeys.list(userId),
      })
    },
  })
}

export function useUpdateIncidentStatus(userId: string, incidentId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload: UpdateIncidentStatusRequest) =>
      updateIncidentStatusRequest(incidentId, payload),
    retry: false,
    onSuccess: async (updated) => {
      queryClient.setQueryData(
        incidentKeys.detail(userId, incidentId),
        updated
      )
      await queryClient.invalidateQueries({
        queryKey: incidentKeys.list(userId),
      })
    },
  })
}
