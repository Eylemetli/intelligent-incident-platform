import type { Metadata } from "next"

import { DashboardOverview } from "@/features/dashboard/dashboard-overview"
import { getNavItem } from "@/types/navigation"

const page = getNavItem("/dashboard")

export const metadata: Metadata = {
  title: page.title,
}

export default function DashboardPage() {
  return <DashboardOverview />
}
