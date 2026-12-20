import type { Metadata } from "next"

import { AccessDenied } from "@/components/shared/access-denied"
import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { AutomationsOverview } from "@/features/automations/components/automations-overview"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/automations")

export const metadata: Metadata = {
  title: page.title,
}

export default async function AutomationsPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  if (!hasPermission(session.user.role, PERMISSIONS.AUTOMATIONS_VIEW)) {
    return (
      <AccessDenied description="Otomasyon Yönetimi sayfasını görüntüleme yetkiniz bulunmuyor." />
    )
  }

  return <AutomationsOverview />
}
