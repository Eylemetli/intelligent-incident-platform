import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AppShell } from "@/components/layout/app-shell"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { TooltipProvider } from "@/components/ui/tooltip"
import { RecentIncidentsTable } from "@/features/dashboard/recent-incidents-table"
import { navigationGroups } from "@/types/navigation"

const mockSetTheme = vi.fn()
let mockResolvedTheme = "light"
let mockIsMobile = false

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({
    resolvedTheme: mockResolvedTheme,
    setTheme: mockSetTheme,
  }),
}))

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => mockIsMobile,
}))

describe("Phase 1.4 Frontend Temel Testleri", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolvedTheme = "light"
    mockIsMobile = false
  })

  it("tüm navigasyon bağlantılarını ve aktif sayfayı doğru render eder", () => {
    render(
      <TooltipProvider>
        <AppShell>
          <div>İçerik</div>
        </AppShell>
      </TooltipProvider>
    )

    const allItems = navigationGroups.flatMap((group) => group.items)
    expect(allItems).toHaveLength(9)

    for (const item of allItems) {
      const link = screen.getByRole("link", { name: item.title })
      expect(link).toHaveAttribute("href", item.href)
    }

    expect(
      screen.getByRole("link", { name: "Kontrol Paneli" })
    ).toHaveAttribute("aria-current", "page")
  })

  it("Dashboard son olaylar tablosu API entegrasyonu öncesinde doğru empty state gösterir", () => {
    render(<RecentIncidentsTable />)
    expect(screen.getByText("Olay verileri henüz alınmadı.")).toBeInTheDocument()
  })

  it("masaüstünde sidebar açma ve kapatma düğmesi data-state değerini değiştirir", async () => {
    const user = userEvent.setup()
    const { container } = render(
      <TooltipProvider>
        <AppShell>
          <div>İçerik</div>
        </AppShell>
      </TooltipProvider>
    )

    const sidebar = container.querySelector("[data-slot='sidebar']")
    expect(sidebar).toHaveAttribute("data-state", "expanded")

    const toggleButton = screen.getAllByRole("button", {
      name: "Kenar çubuğunu aç veya kapat",
    })[0]
    await user.click(toggleButton)

    expect(sidebar).toHaveAttribute("data-state", "collapsed")
  })

  it("tema değiştirme düğmesi light ve dark arasında geçiş yapar", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ThemeToggle />)

    const toDarkBtn = screen.getByRole("button", { name: "Koyu temaya geç" })
    await user.click(toDarkBtn)
    expect(mockSetTheme).toHaveBeenCalledWith("dark")

    mockResolvedTheme = "dark"
    rerender(<ThemeToggle />)

    const toLightBtn = screen.getByRole("button", { name: "Açık temaya geç" })
    await user.click(toLightBtn)
    expect(mockSetTheme).toHaveBeenCalledWith("light")
  })

  it("mobilde navigasyon çekmecesi açılır", async () => {
    mockIsMobile = true
    const user = userEvent.setup()

    render(
      <TooltipProvider>
        <AppShell>
          <div>İçerik</div>
        </AppShell>
      </TooltipProvider>
    )

    expect(screen.queryByRole("link", { name: "Ödemeler" })).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "Kenar çubuğunu aç veya kapat" })
    )

    expect(screen.getByRole("link", { name: "Ödemeler" })).toBeInTheDocument()
  })
})
