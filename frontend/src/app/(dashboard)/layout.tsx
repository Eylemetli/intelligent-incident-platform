import { AppShell } from "@/components/layout/app-shell"
import { AuthServiceUnavailable } from "@/components/shared/auth-service-unavailable"
import { requireAuthenticatedSession } from "@/lib/server/session"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await requireAuthenticatedSession()

  if (session.status === "unavailable") {
    return (
      <AppShell user={null}>
        <AuthServiceUnavailable message={session.message} />
      </AppShell>
    )
  }

  return <AppShell user={session.user}>{children}</AppShell>
}
