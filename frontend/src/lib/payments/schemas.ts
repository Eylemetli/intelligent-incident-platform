import { z } from "zod"

export const paymentStatusSchema = z.enum([
  "pending",
  "success",
  "failed",
  "refunded",
])

export type PaymentStatus = z.infer<typeof paymentStatusSchema>

export const paymentResponseSchema = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  userId: z.string().uuid(),
  amount: z.union([z.string(), z.number()]).transform((val) => String(val)),
  currency: z.string().length(3),
  status: paymentStatusSchema,
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export type Payment = z.infer<typeof paymentResponseSchema>

export const paymentListResponseSchema = z.array(paymentResponseSchema)

export const createPaymentRequestSchema = z.object({
  orderId: z.string().uuid("Geçerli bir sipariş seçiniz."),
  amount: z
    .number({ message: "Tutar sayısal olmalıdır." })
    .positive("Tutar sıfırdan büyük olmalıdır.")
    .max(9999999999.99, "Tutar izin verilen sınırı aşıyor."),
  currency: z.string().trim().length(3, "Para birimi 3 karakter olmalıdır.").optional(),
})

export type CreatePaymentRequest = z.infer<typeof createPaymentRequestSchema>

export const processPaymentRequestSchema = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("success"),
  }),
  z.object({
    result: z.literal("failed"),
    failureReason: z
      .string()
      .trim()
      .min(1, "Başarısız ödeme için hata nedeni zorunludur.")
      .max(500, "Hata nedeni en fazla 500 karakter olabilir."),
  }),
])

export type ProcessPaymentRequest = z.infer<typeof processPaymentRequestSchema>
