import { z } from "zod"

export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "paid",
  "cancelled",
] as const

export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const orderStatusSchema = z.enum(ORDER_STATUSES)

export const orderIdParamSchema = z.string().uuid("Geçersiz sipariş kimliği.")

export const orderSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  orderNumber: z.string().min(1).max(50),
  totalAmount: z
    .union([z.string().min(1), z.number().finite()])
    .transform((value) => String(value)),
  currency: z.string().length(3),
  status: orderStatusSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
})

export const orderListSchema = z.array(orderSchema)

export const createOrderRequestSchema = z
  .object({
    totalAmount: z
      .number({ message: "Sipariş tutarı sayı olmalıdır." })
      .finite("Sipariş tutarı geçerli bir sayı olmalıdır.")
      .positive("Sipariş tutarı sıfırdan büyük olmalıdır.")
      .max(9999999999.99, "Sipariş tutarı izin verilen üst sınırı aşıyor.")
      .refine(
        (value) => Math.round(value * 100) === value * 100,
        "Sipariş tutarı en fazla 2 ondalık basamak içerebilir."
      ),
    currency: z
      .string()
      .trim()
      .length(3, "Para birimi 3 karakter olmalıdır.")
      .optional(),
  })
  .strict()

export type Order = z.infer<typeof orderSchema>
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>
