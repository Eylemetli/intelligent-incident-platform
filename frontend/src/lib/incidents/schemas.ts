import { z } from "zod"

export const incidentSeveritySchema = z.enum([
  "low",
  "medium",
  "high",
  "critical",
])
export type IncidentSeverity = z.infer<typeof incidentSeveritySchema>

export const incidentStatusSchema = z.enum([
  "open",
  "investigating",
  "resolved",
])
export type IncidentStatus = z.infer<typeof incidentStatusSchema>

export const incidentSourceSchema = z.enum([
  "manual",
  "application",
  "monitoring",
])
export type IncidentSource = z.infer<typeof incidentSourceSchema>

export const incidentResponseSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string(),
  sourceService: z.string(),
  source: incidentSourceSchema,
  alertName: z.string().nullable().optional(),
  alertFingerprint: z.string().nullable().optional(),
  alertStartsAt: z.string().nullable().optional(),
  severity: incidentSeveritySchema,
  status: incidentStatusSchema,
  errorCode: z.string().nullable().optional(),
  resolvedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Incident = z.infer<typeof incidentResponseSchema>

export const incidentListResponseSchema = z.array(incidentResponseSchema)

export const createIncidentRequestSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Olay başlığı zorunludur.")
    .max(200, "Olay başlığı en fazla 200 karakter olabilir."),
  description: z.string().trim().min(1, "Açıklama zorunludur."),
  sourceService: z
    .string()
    .trim()
    .min(1, "Kaynak servis zorunludur.")
    .max(100, "Kaynak servis en fazla 100 karakter olabilir."),
  severity: incidentSeveritySchema.optional(),
  errorCode: z
    .string()
    .trim()
    .max(100, "Hata kodu en fazla 100 karakter olabilir.")
    .optional(),
})

export type CreateIncidentRequest = z.infer<typeof createIncidentRequestSchema>

export const updateIncidentStatusRequestSchema = z.object({
  status: incidentStatusSchema,
})

export type UpdateIncidentStatusRequest = z.infer<
  typeof updateIncidentStatusRequestSchema
>
