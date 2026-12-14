import type { Metadata } from "next"

import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { OrderDetailView } from "@/features/orders/components/order-detail"
import { orderIdParamSchema } from "@/lib/orders/schemas"
import { requireAuthenticatedSession } from "@/lib/server/session"

export const metadata: Metadata = {
  title: "Sipariş Detayı",
}

export default async function OrderDetailPage(context: {
  params: Promise<{ id: string }>
}) {
  const session = await requireAuthenticatedSession()
  if (session.status === "unavailable") {
    return <AuthServiceUnavailable message={session.message} />
  }

  const { id } = await context.params
  const parsedId = orderIdParamSchema.safeParse(id)
  const safeOrderId = parsedId.success ? parsedId.data : id

  return (
    <OrderDetailView
      orderId={safeOrderId}
      userId={session.user.id}
      userRole={session.user.role}
    />
  )
}
