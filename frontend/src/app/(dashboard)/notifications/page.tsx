import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { NotificationsOverview } from "@/features/notifications/components/notifications-overview"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/notifications")

export const metadata: Metadata = {
  title: page.title,
}

export default async function NotificationsPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  return <NotificationsOverview userId={session.user.id} />
}
