import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { PaymentDetail } from "@/features/payments/components/payment-detail"
import { requireAuthenticatedSession } from "@/lib/server/session"

export const metadata: Metadata = {
  title: "Ödeme Detayı",
}

export default async function PaymentDetailPage({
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
    <PaymentDetail
      userId={session.user.id}
      userRole={session.user.role}
      paymentId={id}
    />
  )
}
