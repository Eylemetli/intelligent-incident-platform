import { redirect } from "next/navigation"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { getServerSession } from "@/lib/server/session"

export default async function HomePage() {
  const session = await getServerSession()

  if (session.status === "authenticated") {
    redirect("/dashboard")
  }

  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  redirect("/login")
}
