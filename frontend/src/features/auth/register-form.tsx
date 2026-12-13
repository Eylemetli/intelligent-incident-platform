"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  registerFormSchema,
  toRegisterPayload,
  type RegisterFormValues,
  type RegisterRequest,
} from "@/lib/auth/schemas"

import { useRegisterMutation } from "./auth-api"
import { PasswordField } from "./password-field"

interface RegisterFormProps {
  onSubmit?: (payload: RegisterRequest) => void | Promise<void>
}

export function RegisterForm({ onSubmit }: RegisterFormProps) {
  const router = useRouter()
  const registerMutation = useRegisterMutation()

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  })

  const isBusy = isSubmitting || registerMutation.isPending

  const handleFormSubmit = async (values: RegisterFormValues) => {
    if (isBusy) return

    const payload = toRegisterPayload(values)
    if (onSubmit) {
      await onSubmit(payload)
      return
    }

    try {
      await registerMutation.mutateAsync(payload)
      toast.success("Kayıt başarılı. Şimdi giriş yapabilirsiniz.")
      router.replace("/login")
    } catch {
      // Hata registerMutation.error üzerinden kullanıcıya gösterilir.
    }
  }

  return (
    <Card className="w-full shadow-panel">
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl tracking-tight">Kayıt Ol</CardTitle>
        <CardDescription>
          Yeni bir geliştirici hesabı oluşturmak için bilgilerinizi girin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={handleSubmit(handleFormSubmit)}
          className="space-y-4"
        >
          {registerMutation.error ? (
            <Alert variant="destructive">
              <AlertDescription>
                {registerMutation.error.message}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="register-name">Ad Soyad</Label>
            <Input
              id="register-name"
              type="text"
              autoComplete="name"
              placeholder="Ad Soyad"
              disabled={isBusy}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "register-name-error" : undefined}
              {...register("name")}
            />
            {errors.name ? (
              <p
                id="register-name-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="register-email">E-posta</Label>
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="ornek@sirket.com"
              disabled={isBusy}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={
                errors.email ? "register-email-error" : undefined
              }
              {...register("email")}
            />
            {errors.email ? (
              <p
                id="register-email-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <PasswordField
            id="register-password"
            label="Şifre"
            autoComplete="new-password"
            placeholder="En az 8 karakter"
            disabled={isBusy}
            error={errors.password?.message}
            {...register("password")}
          />

          <PasswordField
            id="register-confirm-password"
            label="Şifre Tekrarı"
            autoComplete="new-password"
            placeholder="Şifrenizi tekrar girin"
            disabled={isBusy}
            error={errors.confirmPassword?.message}
            {...register("confirmPassword")}
          />

          <Button type="submit" className="w-full" disabled={isBusy}>
            {isBusy ? "Kayıt oluşturuluyor..." : "Kayıt Ol"}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4">
        <p className="text-sm text-muted-foreground">
          Zaten hesabınız var mı?{" "}
          <Link
            href="/login"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Giriş yap
          </Link>
        </p>
      </CardFooter>
    </Card>
  )
}
