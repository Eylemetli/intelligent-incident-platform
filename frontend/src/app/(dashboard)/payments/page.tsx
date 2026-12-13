import type { Metadata } from "next"

import { PreparationPage } from "@/components/shared/preparation-page"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/payments")

export const metadata: Metadata = {
  title: page.title,
}

export default function PaymentsPage() {
  return <PreparationPage description={page.pendingDescription} />
}
