import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { AutomationsOverview } from "@/features/automations/components/automations-overview"
import { SimulationsOverview } from "@/features/simulations/components/simulations-overview"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"

describe("Simulation & Automation RBAC", () => {
  it("restricts SIMULATIONS_VIEW to admin only", () => {
    expect(hasPermission("admin", PERMISSIONS.SIMULATIONS_VIEW)).toBe(true)
    expect(hasPermission("manager", PERMISSIONS.SIMULATIONS_VIEW)).toBe(false)
    expect(hasPermission("developer", PERMISSIONS.SIMULATIONS_VIEW)).toBe(false)
  })

  it("allows all authenticated roles to view automations", () => {
    expect(hasPermission("admin", PERMISSIONS.AUTOMATIONS_VIEW)).toBe(true)
    expect(hasPermission("manager", PERMISSIONS.AUTOMATIONS_VIEW)).toBe(true)
    expect(hasPermission("developer", PERMISSIONS.AUTOMATIONS_VIEW)).toBe(true)
  })
})

describe("SimulationsOverview", () => {
  it("renders supported and planned scenarios with disabled planned actions", () => {
    render(<SimulationsOverview />)

    expect(
      screen.getByText("Senaryo A: Ödeme İşleme Hatası")
    ).toBeInTheDocument()
    expect(
      screen.getByText("Senaryo B: Servis Erişilemezliği")
    ).toBeInTheDocument()
    expect(
      screen.getByText("Senaryo C: Simüle Edilmiş İzleme Alarmı")
    ).toBeInTheDocument()

    const plannedButtons = screen.getAllByRole("button", {
      name: /Kubernetes \/ İzleme Aşamasında Planlandı/i,
    })
    expect(plannedButtons).toHaveLength(5)
    for (const btn of plannedButtons) {
      expect(btn).toBeDisabled()
    }
  })
})

describe("AutomationsOverview", () => {
  it("renders static workflow inventory, live-status notice, and navigation links", () => {
    render(<AutomationsOverview />)

    expect(
      screen.getByText("Canlı çalışma durumu henüz doğrulanamıyor.")
    ).toBeInTheDocument()
    expect(screen.getByText("Alertmanager Webhook")).toBeInTheDocument()
    expect(
      screen.getAllByText("Notification Worker").length
    ).toBeGreaterThanOrEqual(1)
    expect(screen.getByText("Notifications")).toBeInTheDocument()

    expect(screen.getByRole("link", { name: /Olaylar/i })).toHaveAttribute(
      "href",
      "/incidents"
    )
    expect(screen.getByRole("link", { name: /Bildirimler/i })).toHaveAttribute(
      "href",
      "/notifications"
    )
    expect(screen.getByRole("link", { name: /Servisler/i })).toHaveAttribute(
      "href",
      "/services"
    )
  })
})
