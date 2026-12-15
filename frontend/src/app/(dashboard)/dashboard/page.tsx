import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { DashboardOverview } from "@/features/dashboard/dashboard-overview"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/dashboard")

export const metadata: Metadata = {
  title: page.title,
}

export default async function DashboardPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  return <DashboardOverview userId={session.user.id} />
}
