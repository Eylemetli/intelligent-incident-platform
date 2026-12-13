import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AxiosError, AxiosHeaders } from "axios"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { bffClient } from "@/features/auth/auth-api"
import { LoginForm } from "@/features/auth/login-form"
import { RegisterForm } from "@/features/auth/register-form"

const mockReplace = vi.fn()
const mockToastSuccess = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
  }),
}))

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
  },
}))

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  )
}

function makeAxiosError(status: number, errorMessage: string) {
  return new AxiosError(
    errorMessage,
    "ERR_BAD_REQUEST",
    { headers: new AxiosHeaders() },
    {},
    {
      status,
      statusText: "Error",
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { error: errorMessage },
    }
  )
}

describe("Phase 2.3 Auth BFF Entegrasyon Testleri", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockReplace.mockReset()
    mockToastSuccess.mockReset()
    localStorage.clear()
    sessionStorage.clear()
  })

  it("başarılı login isteği /api/session çağırır, token saklamaz ve /dashboard'a yönlendirir", async () => {
    const protoPostSpy = vi
      .spyOn(bffClient, "post")
      .mockResolvedValueOnce({
        data: {
          authenticated: true,
          user: {
            id: "u-1",
            email: "dev@example.com",
            role: "developer",
          },
        },
      })

    const user = userEvent.setup()
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("E-posta"), "dev@example.com")
    await user.type(screen.getByLabelText("Şifre"), "StrongPassword123!")
    await user.click(screen.getByRole("button", { name: "Giriş Yap" }))

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/dashboard")
    })

    expect(protoPostSpy).toHaveBeenCalledWith("/api/session", {
      email: "dev@example.com",
      password: "StrongPassword123!",
    })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it("hatalı kimlik bilgilerinde (401) hata mesajı gösterir ve yönlendirme yapmaz", async () => {
    vi.spyOn(bffClient, "post").mockRejectedValueOnce(
      makeAxiosError(401, "E-posta veya şifre hatalı.")
    )

    const user = userEvent.setup()
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("E-posta"), "dev@example.com")
    await user.type(screen.getByLabelText("Şifre"), "WrongPassword!")
    await user.click(screen.getByRole("button", { name: "Giriş Yap" }))

    expect(
      await screen.findByText("E-posta veya şifre hatalı.")
    ).toBeInTheDocument()
    expect(mockReplace).not.toHaveBeenCalled()
  })

  it("yükleme durumunda yinelenen login gönderimini engeller", async () => {
    let resolveRequest!: (value: unknown) => void
    const postSpy = vi
      .spyOn(bffClient, "post")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRequest = resolve
          })
      )

    const user = userEvent.setup()
    renderWithQuery(<LoginForm />)

    await user.type(screen.getByLabelText("E-posta"), "dev@example.com")
    await user.type(screen.getByLabelText("Şifre"), "StrongPassword123!")

    const submitBtn = screen.getByRole("button", { name: "Giriş Yap" })
    await user.click(submitBtn)

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Giriş yapılıyor..." })
      ).toBeDisabled()
    })

    await user.click(
      screen.getByRole("button", { name: "Giriş yapılıyor..." })
    )
    expect(postSpy).toHaveBeenCalledTimes(1)

    resolveRequest({
      data: {
        authenticated: true,
        user: { id: "u-1", email: "dev@example.com", role: "developer" },
      },
    })

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/dashboard")
    })
  })

  it("başarılı kayıt sonrası role/confirmPassword göndermeden toast gösterir ve /login'e yönlendirir", async () => {
    const postSpy = vi
      .spyOn(bffClient, "post")
      .mockResolvedValueOnce({
        data: {
          user: {
            id: "u-2",
            name: "Yeni Kullanıcı",
            email: "yeni@example.com",
            role: "developer",
            createdAt: "2026-12-13T15:00:00.000Z",
          },
        },
      })

    const user = userEvent.setup()
    renderWithQuery(<RegisterForm />)

    await user.type(screen.getByLabelText("Ad Soyad"), "Yeni Kullanıcı")
    await user.type(screen.getByLabelText("E-posta"), "yeni@example.com")
    await user.type(screen.getByLabelText("Şifre"), "StrongPassword123!")
    await user.type(screen.getByLabelText("Şifre Tekrarı"), "StrongPassword123!")
    await user.click(screen.getByRole("button", { name: "Kayıt Ol" }))

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login")
    })

    expect(postSpy).toHaveBeenCalledWith("/api/register", {
      name: "Yeni Kullanıcı",
      email: "yeni@example.com",
      password: "StrongPassword123!",
    })
    const sentPayload = postSpy.mock.calls[0][1] as Record<string, unknown>
    expect(sentPayload).not.toHaveProperty("confirmPassword")
    expect(sentPayload).not.toHaveProperty("role")
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Kayıt başarılı. Şimdi giriş yapabilirsiniz."
    )
  })

  it("mükerrer e-posta (409) ve servis erişilemezliği (503) durumlarında hata gösterir ve yönlendirmez", async () => {
    const postSpy = vi
      .spyOn(bffClient, "post")
      .mockRejectedValueOnce(
        makeAxiosError(409, "Bu e-posta adresi zaten kayıtlı.")
      )
      .mockRejectedValueOnce(
        makeAxiosError(503, "Kimlik doğrulama servisine şu anda ulaşılamıyor.")
      )

    const user = userEvent.setup()
    renderWithQuery(<RegisterForm />)

    await user.type(screen.getByLabelText("Ad Soyad"), "Eylem")
    await user.type(screen.getByLabelText("E-posta"), "eylem@example.com")
    await user.type(screen.getByLabelText("Şifre"), "StrongPassword123!")
    await user.type(screen.getByLabelText("Şifre Tekrarı"), "StrongPassword123!")
    await user.click(screen.getByRole("button", { name: "Kayıt Ol" }))

    expect(
      await screen.findByText("Bu e-posta adresi zaten kayıtlı.")
    ).toBeInTheDocument()
    expect(mockReplace).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: "Kayıt Ol" }))
    expect(
      await screen.findByText(
        "Kimlik doğrulama servisine şu anda ulaşılamıyor."
      )
    ).toBeInTheDocument()
    expect(mockReplace).not.toHaveBeenCalled()
    expect(postSpy).toHaveBeenCalledTimes(2)
  })
})
