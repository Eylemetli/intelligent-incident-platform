"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"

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
import { loginRequestSchema, type LoginRequest } from "@/lib/auth/schemas"

import { useLoginMutation } from "./auth-api"
import { PasswordField } from "./password-field"

interface LoginFormProps {
  onSubmit?: (values: LoginRequest) => void | Promise<void>
}

export function LoginForm({ onSubmit }: LoginFormProps) {
  const router = useRouter()
  const loginMutation = useLoginMutation()

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  const isBusy = isSubmitting || loginMutation.isPending

  const handleFormSubmit = async (values: LoginRequest) => {
    if (isBusy) return

    if (onSubmit) {
      await onSubmit(values)
      return
    }

    try {
      await loginMutation.mutateAsync({
        email: values.email,
        password: values.password,
      })
      router.replace("/dashboard")
    } catch {
      // Hata loginMutation.error üzerinden kullanıcıya gösterilir.
    }
  }

  return (
    <Card className="w-full shadow-panel">
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl tracking-tight">Giriş Yap</CardTitle>
        <CardDescription>
          IncidentOps operasyon paneline erişmek için hesap bilgilerinizi girin.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={handleSubmit(handleFormSubmit)}
          className="space-y-4"
        >
          {loginMutation.error ? (
            <Alert variant="destructive">
              <AlertDescription>{loginMutation.error.message}</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="login-email">E-posta</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="ornek@sirket.com"
              disabled={isBusy}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? "login-email-error" : undefined}
              {...register("email")}
            />
            {errors.email ? (
              <p
                id="login-email-error"
                role="alert"
                className="text-xs text-destructive"
              >
                {errors.email.message}
              </p>
            ) : null}
          </div>

          <PasswordField
            id="login-password"
            label="Şifre"
            autoComplete="current-password"
            placeholder="••••••••"
            disabled={isBusy}
            error={errors.password?.message}
            {...register("password")}
          />

          <Button type="submit" className="w-full" disabled={isBusy}>
            {isBusy ? "Giriş yapılıyor..." : "Giriş Yap"}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4">
        <p className="text-sm text-muted-foreground">
          Hesabınız yok mu?{" "}
          <Link
            href="/register"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Hesap oluştur
          </Link>
        </p>
      </CardFooter>
    </Card>
  )
}
