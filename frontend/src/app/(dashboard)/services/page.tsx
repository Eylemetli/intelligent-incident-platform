import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { ServicesOverview } from "@/features/services/components/services-overview"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/services")

export const metadata: Metadata = {
  title: page.title,
}

export default async function ServicesPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  return <ServicesOverview userId={session.user.id} />
}
