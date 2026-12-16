import { z } from "zod"

export const serviceIdSchema = z.enum(["auth", "order", "payment", "incident"])
export type ServiceId = z.infer<typeof serviceIdSchema>

export const serviceHealthStatusSchema = z.enum([
  "healthy",
  "unhealthy",
  "unreachable",
  "unknown",
])
export type ServiceHealthStatus = z.infer<typeof serviceHealthStatusSchema>

export const dependencyStatusSchema = z.enum(["up", "down", "unknown"])
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>

export const serviceHealthItemSchema = z.object({
  id: serviceIdSchema,
  name: z.string(),
  status: serviceHealthStatusSchema,
  responseTimeMs: z.number().nullable(),
  checkedAt: z.string(),
  databaseStatus: dependencyStatusSchema,
})

export type ServiceHealthItem = z.infer<typeof serviceHealthItemSchema>

export const servicesHealthResponseSchema = z.object({
  services: z.array(serviceHealthItemSchema),
  checkedAt: z.string(),
})

export type ServicesHealthResponse = z.infer<
  typeof servicesHealthResponseSchema
>
