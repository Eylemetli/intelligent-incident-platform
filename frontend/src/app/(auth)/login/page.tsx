import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { LoginForm } from "@/features/auth/login-form"
import { getServerSession } from "@/lib/server/session"

export const metadata: Metadata = {
  title: "Giriş Yap",
}

export default async function LoginPage() {
  const session = await getServerSession()
  if (session.status === "authenticated") {
    redirect("/dashboard")
  }

  return <LoginForm />
}
