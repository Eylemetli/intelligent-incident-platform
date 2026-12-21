import { z } from "zod"

export const userRoleSchema = z.enum(["admin", "manager", "developer"])
export type UserRole = z.infer<typeof userRoleSchema>

export const loginRequestSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Geçerli bir e-posta adresi girin.")
      .max(255, "E-posta adresi en fazla 255 karakter olabilir."),
    password: z
      .string()
      .min(1, "Şifre zorunludur.")
      .max(128, "Şifre en fazla 128 karakter olabilir."),
  })
  .strict()

export type LoginRequest = z.infer<typeof loginRequestSchema>

export const registerRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Ad en az 2 karakter olmalıdır.")
      .max(100, "Ad en fazla 100 karakter olabilir."),
    email: z
      .string()
      .trim()
      .email("Geçerli bir e-posta adresi girin.")
      .max(255, "E-posta adresi en fazla 255 karakter olabilir."),
    password: z
      .string()
      .min(8, "Şifre en az 8 karakter olmalıdır.")
      .max(128, "Şifre en fazla 128 karakter olabilir."),
  })
  .strict()

export type RegisterRequest = z.infer<typeof registerRequestSchema>

export const registerFormSchema = registerRequestSchema
  .extend({
    confirmPassword: z.string().min(1, "Şifre tekrarı zorunludur."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Şifreler eşleşmiyor.",
    path: ["confirmPassword"],
  })

export type RegisterFormValues = z.infer<typeof registerFormSchema>

export function toRegisterPayload(values: RegisterFormValues): RegisterRequest {
  return {
    name: values.name,
    email: values.email,
    password: values.password,
  }
}

export const backendLoginResponseSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number().int().positive(),
})

export type BackendLoginResponse = z.infer<typeof backendLoginResponseSchema>

export const backendProfileUserSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  role: userRoleSchema,
  iat: z.number().optional(),
  exp: z.number().optional(),
})

export const backendProfileResponseSchema = z.object({
  message: z.string(),
  user: backendProfileUserSchema,
})

export type BackendProfileResponse = z.infer<
  typeof backendProfileResponseSchema
>

export const backendRegisterResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email(),
  role: userRoleSchema,
  createdAt: z.string().min(1),
})

export type BackendRegisterResponse = z.infer<
  typeof backendRegisterResponseSchema
>

export const sessionUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  role: userRoleSchema,
})

export type SessionUser = z.infer<typeof sessionUserSchema>

export const sessionResponseSchema = z.object({
  authenticated: z.literal(true),
  user: sessionUserSchema,
})

export type SessionResponse = z.infer<typeof sessionResponseSchema>

export const logoutResponseSchema = z.object({
  authenticated: z.literal(false),
})

export type LogoutResponse = z.infer<typeof logoutResponseSchema>
