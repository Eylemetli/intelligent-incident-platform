import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { RegisterForm } from "@/features/auth/register-form"
import { getServerSession } from "@/lib/server/session"

export const metadata: Metadata = {
  title: "Kayıt Ol",
}

export default async function RegisterPage() {
  const session = await getServerSession()
  if (session.status === "authenticated") {
    redirect("/dashboard")
  }

  return <RegisterForm />
}
