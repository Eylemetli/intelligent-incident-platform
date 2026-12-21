import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { LoginForm } from "@/features/auth/login-form"
import { RegisterForm } from "@/features/auth/register-form"

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
  }),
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

describe("Phase 2.2 Auth Formları", () => {
  it("LoginForm tüm gerekli alanları, düğmeyi ve kayıt bağlantısını render eder", () => {
    renderWithQuery(<LoginForm />)

    expect(screen.getByLabelText("E-posta")).toHaveAttribute(
      "autocomplete",
      "email"
    )
    expect(screen.getByLabelText("Şifre")).toHaveAttribute(
      "autocomplete",
      "current-password"
    )
    expect(screen.getByRole("button", { name: "Giriş Yap" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Hesap oluştur" })).toHaveAttribute(
      "href",
      "/register"
    )
  })

  it("RegisterForm tüm gerekli alanları render eder ve rol seçimi içermez", () => {
    renderWithQuery(<RegisterForm />)

    expect(screen.getByLabelText("Ad Soyad")).toHaveAttribute(
      "autocomplete",
      "name"
    )
    expect(screen.getByLabelText("E-posta")).toHaveAttribute(
      "autocomplete",
      "email"
    )
    expect(screen.getByLabelText("Şifre")).toHaveAttribute(
      "autocomplete",
      "new-password"
    )
    expect(screen.getByLabelText("Şifre Tekrarı")).toHaveAttribute(
      "autocomplete",
      "new-password"
    )
    expect(screen.getByRole("button", { name: "Kayıt Ol" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Giriş yap" })).toHaveAttribute(
      "href",
      "/login"
    )

    expect(screen.queryByLabelText(/rol/i)).not.toBeInTheDocument()
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
  })

  it("LoginForm geçersiz e-posta ve zorunlu alan doğrulamasını gösterir", async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<LoginForm onSubmit={onSubmit} />)

    await user.click(screen.getByRole("button", { name: "Giriş Yap" }))
    expect(await screen.findByText("Geçerli bir e-posta adresi girin.")).toBeInTheDocument()
    expect(screen.getByText("Şifre zorunludur.")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText("E-posta"), "gecersiz-eposta")
    await user.type(screen.getByLabelText("Şifre"), "123456")
    await user.click(screen.getByRole("button", { name: "Giriş Yap" }))
    expect(await screen.findByText("Geçerli bir e-posta adresi girin.")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("RegisterForm şifre tekrarı uyuşmadığında hata gösterir ve geçerli gönderimde confirmPassword içermez", async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<RegisterForm onSubmit={onSubmit} />)

    await user.type(screen.getByLabelText("Ad Soyad"), "Eylem Test")
    await user.type(screen.getByLabelText("E-posta"), "eylem@example.com")
    await user.type(screen.getByLabelText("Şifre"), "StrongPassword123!")
    await user.type(screen.getByLabelText("Şifre Tekrarı"), "DifferentPass123!")
    await user.click(screen.getByRole("button", { name: "Kayıt Ol" }))

    expect(await screen.findByText("Şifreler eşleşmiyor.")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText("Şifre Tekrarı"))
    await user.type(screen.getByLabelText("Şifre Tekrarı"), "StrongPassword123!")
    await user.click(screen.getByRole("button", { name: "Kayıt Ol" }))

    expect(onSubmit).toHaveBeenCalledWith({
      name: "Eylem Test",
      email: "eylem@example.com",
      password: "StrongPassword123!",
    })
  })

  it("şifre görünürlük düğmesi input tipini password ve text arasında değiştirir", async () => {
    const user = userEvent.setup()
    renderWithQuery(<LoginForm />)

    const passwordInput = screen.getByLabelText("Şifre")
    expect(passwordInput).toHaveAttribute("type", "password")

    await user.click(screen.getByRole("button", { name: "Şifreyi göster" }))
    expect(passwordInput).toHaveAttribute("type", "text")

    await user.click(screen.getByRole("button", { name: "Şifreyi gizle" }))
    expect(passwordInput).toHaveAttribute("type", "password")
  })
})
