import { z } from "zod"

export const notificationChannelSchema = z.enum(["email", "telegram"])
export type NotificationChannel = z.infer<typeof notificationChannelSchema>

export const notificationEventTypeSchema = z.enum(["opened", "resolved"])
export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>

export const notificationStatusSchema = z.enum([
  "pending",
  "processing",
  "sent",
  "failed",
])
export type NotificationStatus = z.infer<typeof notificationStatusSchema>

export const notificationIncidentSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  sourceService: z.string(),
  severity: z.string(),
  status: z.string(),
})

export const notificationResponseSchema = z.object({
  id: z.string().uuid(),
  incidentId: z.string().uuid(),
  incident: notificationIncidentSummarySchema.nullable().optional(),
  eventType: notificationEventTypeSchema,
  channel: notificationChannelSchema,
  status: notificationStatusSchema,
  attempts: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive().optional(),
  lastError: z.string().nullable().optional(),
  nextAttemptAt: z.string().nullable().optional(),
  sentAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type NotificationDelivery = z.infer<typeof notificationResponseSchema>

export const notificationListResponseSchema = z.array(
  notificationResponseSchema
)
