import { userRoleSchema, type UserRole } from "@/lib/auth/schemas"

export const PERMISSIONS = {
  INCIDENTS_VIEW: "incidents:view",
  INCIDENTS_CREATE: "incidents:create",
  INCIDENTS_UPDATE_STATUS: "incidents:update_status",
  ORDERS_VIEW_OWN: "orders:view_own",
  ORDERS_CREATE: "orders:create",
  ORDERS_CANCEL_OWN: "orders:cancel_own",
  ORDERS_CONFIRM_OWN: "orders:confirm_own",
  PAYMENTS_CREATE_OWN: "payments:create_own",
  PAYMENTS_PROCESS_OWN: "payments:process_own",
  SIMULATIONS_VIEW: "simulations:view",
  AUTOMATIONS_VIEW: "automations:view",
} as const

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

const ALL_ROLES: readonly UserRole[] = ["admin", "manager", "developer"]
const PRIVILEGED_ROLES: readonly UserRole[] = ["admin", "manager"]

export const PERMISSION_MATRIX: Record<Permission, readonly UserRole[]> = {
  [PERMISSIONS.INCIDENTS_VIEW]: ALL_ROLES,
  [PERMISSIONS.INCIDENTS_CREATE]: PRIVILEGED_ROLES,
  [PERMISSIONS.INCIDENTS_UPDATE_STATUS]: PRIVILEGED_ROLES,
  [PERMISSIONS.ORDERS_VIEW_OWN]: ALL_ROLES,
  [PERMISSIONS.ORDERS_CREATE]: ALL_ROLES,
  [PERMISSIONS.ORDERS_CANCEL_OWN]: ALL_ROLES,
  [PERMISSIONS.ORDERS_CONFIRM_OWN]: PRIVILEGED_ROLES,
  [PERMISSIONS.PAYMENTS_CREATE_OWN]: ALL_ROLES,
  [PERMISSIONS.PAYMENTS_PROCESS_OWN]: PRIVILEGED_ROLES,
  [PERMISSIONS.SIMULATIONS_VIEW]: ["admin"],
  [PERMISSIONS.AUTOMATIONS_VIEW]: ALL_ROLES,
}

export function isValidUserRole(role: unknown): role is UserRole {
  return userRoleSchema.safeParse(role).success
}

export function hasPermission(role: unknown, permission: Permission): boolean {
  if (!isValidUserRole(role)) {
    return false
  }
  return PERMISSION_MATRIX[permission].includes(role)
}

export function hasAnyPermission(
  role: unknown,
  permissions: readonly Permission[]
): boolean {
  return permissions.some((permission) => hasPermission(role, permission))
}
