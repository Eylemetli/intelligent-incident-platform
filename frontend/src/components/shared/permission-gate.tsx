import { hasPermission, type Permission } from "@/lib/auth/permissions"

interface PermissionGateProps {
  role: unknown
  permission: Permission
  children: React.ReactNode
  fallback?: React.ReactNode
}

// Yalnızca arayüz sunumu içindir; nihai yetki kararı backend tarafından verilir.
export function PermissionGate({
  role,
  permission,
  children,
  fallback = null,
}: PermissionGateProps) {
  if (!hasPermission(role, permission)) {
    return <>{fallback}</>
  }

  return <>{children}</>
}
