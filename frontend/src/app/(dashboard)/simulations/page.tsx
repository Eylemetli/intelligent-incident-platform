import type { Metadata } from "next"

import { AccessDenied } from "@/components/shared/access-denied"
import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { SimulationsOverview } from "@/features/simulations/components/simulations-overview"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/simulations")

export const metadata: Metadata = {
  title: page.title,
}

export default async function SimulationsPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  if (!hasPermission(session.user.role, PERMISSIONS.SIMULATIONS_VIEW)) {
    return (
      <AccessDenied description="Simülasyon Merkezi yalnızca yönetici (admin) rolü için erişilebilirdir." />
    )
  }

  return <SimulationsOverview />
}
