import { z } from "zod"

import { createOrderRequestSchema } from "@/lib/orders/schemas"

export const COMMON_CURRENCIES = ["TRY", "USD", "EUR"] as const

const STRICT_DECIMAL_PATTERN = /^[+-]?\d+([.,]\d+)?$/

export function normalizeOrderAmount(rawValue: string): number | null {
  const trimmed = rawValue.trim()
  if (!trimmed || !STRICT_DECIMAL_PATTERN.test(trimmed)) {
    return null
  }

  const normalized = trimmed.replace(",", ".")
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed)) {
    return null
  }

  return parsed
}

export const createOrderFormSchema = z.object({
  amount: z
    .string()
    .trim()
    .min(1, "Sipariş tutarı zorunludur.")
    .superRefine((value, ctx) => {
      const normalized = normalizeOrderAmount(value)
      if (normalized === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Geçerli bir tutar girin (ör. 1250,50 veya 1250.50).",
        })
        return
      }

      const result = createOrderRequestSchema.shape.totalAmount.safeParse(normalized)
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: issue.message,
          })
        }
      }
    }),
  currency: z
    .string()
    .trim()
    .length(3, "Para birimi 3 karakter olmalıdır."),
})

export type CreateOrderFormValues = z.infer<typeof createOrderFormSchema>
