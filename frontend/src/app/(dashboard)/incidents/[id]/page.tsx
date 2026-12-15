import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { IncidentDetail } from "@/features/incidents/components/incident-detail"
import { requireAuthenticatedSession } from "@/lib/server/session"

export const metadata: Metadata = {
  title: "Olay Detayı",
}

export default async function IncidentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  const { id } = await params

  return (
    <IncidentDetail
      userId={session.user.id}
      userRole={session.user.role}
      incidentId={id}
    />
  )
}
