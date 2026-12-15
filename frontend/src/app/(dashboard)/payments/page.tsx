import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { PaymentsTable } from "@/features/payments/components/payments-table"
import { requireAuthenticatedSession } from "@/lib/server/session"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/payments")

export const metadata: Metadata = {
  title: page.title,
}

export default async function PaymentsPage() {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  return (
    <PaymentsTable
      userId={session.user.id}
      userRole={session.user.role}
    />
  )
}
