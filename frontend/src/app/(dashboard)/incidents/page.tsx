import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { IncidentsTable } from "@/features/incidents/components/incidents-table"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/incidents")

export const metadata: Metadata = {
  title: page.title,
}

export default async function IncidentsPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  return (
    <IncidentsTable
      userId={session.user.id}
      userRole={session.user.role}
    />
  )
}
