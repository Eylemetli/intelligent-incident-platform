import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { AccessDenied } from "@/components/shared/access-denied"
import { PermissionGate } from "@/components/shared/permission-gate"
import {
  hasAnyPermission,
  hasPermission,
  isValidUserRole,
  PERMISSIONS,
} from "@/lib/auth/permissions"

describe("Phase 2.4 RBAC İzin Matrisi", () => {
  it("admin tüm tanımlı izinlere, manager ise simülasyon dışındaki tüm izinlere sahip olmalıdır", () => {
    for (const permission of Object.values(PERMISSIONS)) {
      expect(hasPermission("admin", permission)).toBe(true)
      expect(hasPermission("manager", permission)).toBe(
        permission !== PERMISSIONS.SIMULATIONS_VIEW
      )
    }
  })

  it("developer yalnızca görüntüleme, sipariş oluşturma/iptal ve ödeme oluşturma izinlerine sahip olmalıdır", () => {
    expect(hasPermission("developer", PERMISSIONS.INCIDENTS_VIEW)).toBe(true)
    expect(hasPermission("developer", PERMISSIONS.ORDERS_VIEW_OWN)).toBe(true)
    expect(hasPermission("developer", PERMISSIONS.ORDERS_CREATE)).toBe(true)
    expect(hasPermission("developer", PERMISSIONS.ORDERS_CANCEL_OWN)).toBe(true)
    expect(hasPermission("developer", PERMISSIONS.PAYMENTS_CREATE_OWN)).toBe(true)

    expect(hasPermission("developer", PERMISSIONS.INCIDENTS_CREATE)).toBe(false)
    expect(hasPermission("developer", PERMISSIONS.INCIDENTS_UPDATE_STATUS)).toBe(false)
    expect(hasPermission("developer", PERMISSIONS.ORDERS_CONFIRM_OWN)).toBe(false)
    expect(hasPermission("developer", PERMISSIONS.PAYMENTS_PROCESS_OWN)).toBe(false)
  })

  it("bilinmeyen veya geçersiz rolleri reddeder", () => {
    for (const badRole of ["customer", "superadmin", "", null, undefined, 123]) {
      expect(isValidUserRole(badRole)).toBe(false)
      expect(hasPermission(badRole, PERMISSIONS.INCIDENTS_VIEW)).toBe(false)
      expect(
        hasAnyPermission(badRole, [
          PERMISSIONS.INCIDENTS_VIEW,
          PERMISSIONS.ORDERS_CREATE,
        ])
      ).toBe(false)
    }
  })

  it("PermissionGate ve AccessDenied bileşenlerini doğru render eder", () => {
    const { rerender } = render(
      <PermissionGate
        role="developer"
        permission={PERMISSIONS.INCIDENTS_CREATE}
        fallback={<AccessDenied />}
      >
        <button type="button">Olay Oluştur</button>
      </PermissionGate>
    )

    expect(screen.queryByRole("button", { name: "Olay Oluştur" })).not.toBeInTheDocument()
    expect(screen.getByText("Erişim Reddedildi")).toBeInTheDocument()

    rerender(
      <PermissionGate
        role="admin"
        permission={PERMISSIONS.INCIDENTS_CREATE}
        fallback={<AccessDenied />}
      >
        <button type="button">Olay Oluştur</button>
      </PermissionGate>
    )

    expect(screen.getByRole("button", { name: "Olay Oluştur" })).toBeInTheDocument()
  })
})
