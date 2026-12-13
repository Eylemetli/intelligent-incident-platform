import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AxiosError, AxiosHeaders } from "axios"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ProfileDropdown } from "@/components/layout/profile-dropdown"
import { SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { bffClient } from "@/features/auth/auth-api"
import type { SessionUser } from "@/lib/auth/schemas"

const mockToastError = vi.fn()

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
  },
}))

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}))

function renderDropdown(
  user: SessionUser,
  queryClient: QueryClient,
  onLoggedOut = vi.fn()
) {
  return {
    onLoggedOut,
    ...render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <SidebarProvider>
            <ProfileDropdown user={user} onLoggedOut={onLoggedOut} />
          </SidebarProvider>
        </TooltipProvider>
      </QueryClientProvider>
    ),
  }
}

describe("Phase 2.5 ProfileDropdown ve Güvenli Çıkış", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockToastError.mockReset()
    localStorage.clear()
    localStorage.setItem("incidentops-theme", "dark")
  })

  it.each([
    { role: "admin" as const, label: "Yönetici" },
    { role: "manager" as const, label: "Operasyon Yöneticisi" },
    { role: "developer" as const, label: "Geliştirici" },
  ])("$role rolü için Türkçe etiket ($label) ve e-posta türevli avatar gösterir", async ({
    role,
    label,
  }) => {
    const user = userEvent.setup()
    const queryClient = new QueryClient()

    renderDropdown(
      { id: "u-1", email: "eylem.test@example.com", role },
      queryClient
    )

    expect(screen.getByText("ET")).toBeInTheDocument()
    expect(screen.getByText("eylem.test")).toBeInTheDocument()
    expect(screen.getByText(label)).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "Kullanıcı profili menüsü" })
    )

    expect(await screen.findByText("eylem.test@example.com")).toBeInTheDocument()
    expect(
      screen.getByRole("menuitem", { name: "Çıkış Yap" })
    ).toBeInTheDocument()
  })

  it("başarılı çıkışta DELETE /api/session çağırır, query cache temizler, tema tercihini korur", async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient()
    queryClient.setQueryData(["incidents"], [{ id: "inc-1" }])
    const cancelSpy = vi.spyOn(queryClient, "cancelQueries")
    const clearSpy = vi.spyOn(queryClient, "clear")

    const deleteSpy = vi
      .spyOn(bffClient, "delete")
      .mockResolvedValueOnce({ data: { authenticated: false } })

    const { onLoggedOut } = renderDropdown(
      { id: "u-1", email: "dev@example.com", role: "developer" },
      queryClient
    )

    await user.click(
      screen.getByRole("button", { name: "Kullanıcı profili menüsü" })
    )
    await user.click(await screen.findByRole("menuitem", { name: "Çıkış Yap" }))

    await waitFor(() => {
      expect(onLoggedOut).toHaveBeenCalledTimes(1)
    })

    expect(deleteSpy).toHaveBeenCalledWith("/api/session")
    expect(cancelSpy).toHaveBeenCalledTimes(1)
    expect(clearSpy).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryData(["incidents"])).toBeUndefined()
    expect(localStorage.getItem("incidentops-theme")).toBe("dark")
  })

  it("çıkış başarısız olursa hata gösterir, cache silmez ve yönlendirmez", async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient()
    queryClient.setQueryData(["orders"], [{ id: "ord-1" }])
    const clearSpy = vi.spyOn(queryClient, "clear")

    vi.spyOn(bffClient, "delete").mockRejectedValueOnce(
      new AxiosError(
        "Service Unavailable",
        "ERR_BAD_RESPONSE",
        { headers: new AxiosHeaders() },
        {},
        {
          status: 503,
          statusText: "Service Unavailable",
          headers: {},
          config: { headers: new AxiosHeaders() },
          data: { error: "Kimlik doğrulama servisine şu anda ulaşılamıyor." },
        }
      )
    )

    const { onLoggedOut } = renderDropdown(
      { id: "u-1", email: "dev@example.com", role: "developer" },
      queryClient
    )

    await user.click(
      screen.getByRole("button", { name: "Kullanıcı profili menüsü" })
    )
    await user.click(await screen.findByRole("menuitem", { name: "Çıkış Yap" }))

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        "Kimlik doğrulama servisine şu anda ulaşılamıyor."
      )
    })

    expect(onLoggedOut).not.toHaveBeenCalled()
    expect(clearSpy).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(["orders"])).toEqual([{ id: "ord-1" }])
  })

  it("çıkış isteği sürerken yinelenen tıklamaları engeller", async () => {
    let resolveDelete!: (value: unknown) => void
    const deleteSpy = vi
      .spyOn(bffClient, "delete")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDelete = resolve
          })
      )

    const user = userEvent.setup()
    const queryClient = new QueryClient()
    const { onLoggedOut } = renderDropdown(
      { id: "u-1", email: "dev@example.com", role: "developer" },
      queryClient
    )

    await user.click(
      screen.getByRole("button", { name: "Kullanıcı profili menüsü" })
    )
    const logoutItem = await screen.findByRole("menuitem", { name: "Çıkış Yap" })
    await user.click(logoutItem)

    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", { name: "Çıkış yapılıyor..." })
      ).toHaveAttribute("aria-disabled", "true")
    })

    await user.click(
      screen.getByRole("menuitem", { name: "Çıkış yapılıyor..." })
    )
    expect(deleteSpy).toHaveBeenCalledTimes(1)

    resolveDelete({ data: { authenticated: false } })
    await waitFor(() => {
      expect(onLoggedOut).toHaveBeenCalledTimes(1)
    })
  })
})
