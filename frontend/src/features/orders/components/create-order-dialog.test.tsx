import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrdersApiError, orderKeys } from "@/features/orders/api/orders-api"
import * as ordersApi from "@/features/orders/api/orders-api"
import { CreateOrderDialog } from "@/features/orders/components/create-order-dialog"
import type { Order } from "@/lib/orders/schemas"

const replaceMock = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}))

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const CREATED_ORDER: Order = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  orderNumber: "ORD-2026-9999",
  totalAmount: "1250.50",
  currency: "TRY",
  status: "pending",
  createdAt: "2026-12-13T20:00:00.000Z",
  updatedAt: "2026-12-13T20:00:00.000Z",
}

function renderDialog(userId = "user-1", onOrderCreated = vi.fn()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries")

  const utils = render(
    <QueryClientProvider client={queryClient}>
      <CreateOrderDialog userId={userId} onOrderCreated={onOrderCreated} />
    </QueryClientProvider>
  )

  return { ...utils, queryClient, invalidateSpy, onOrderCreated }
}

describe("Phase 3.3 CreateOrderDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("diyalogu açıp kapatır ve varsayılan para birimi TRY gösterir", async () => {
    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole("button", { name: "Yeni Sipariş" }))
    expect(
      screen.getByRole("heading", { name: "Yeni Sipariş Oluştur" })
    ).toBeInTheDocument()
    expect(screen.getByLabelText("Para Birimi")).toHaveTextContent("TRY")

    await user.click(screen.getByRole("button", { name: "Vazgeç" }))
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Yeni Sipariş Oluştur" })
      ).not.toBeInTheDocument()
    })
  })

  it("zorunlu alan, sıfır/negatif, üst sınır, 2 ondalık ve geçersiz sayı doğrulamalarını uygular", async () => {
    const user = userEvent.setup()
    const createSpy = vi.spyOn(ordersApi, "createOrder")
    renderDialog()

    await user.click(screen.getByRole("button", { name: "Yeni Sipariş" }))

    // Boş gönderim
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(await screen.findByText("Sipariş tutarı zorunludur.")).toBeInTheDocument()

    const amountInput = screen.getByLabelText("Sipariş Tutarı")

    // Sıfır
    await user.type(amountInput, "0")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(
      await screen.findByText("Sipariş tutarı sıfırdan büyük olmalıdır.")
    ).toBeInTheDocument()

    // Negatif
    await user.clear(amountInput)
    await user.type(amountInput, "-50")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(
      await screen.findByText("Sipariş tutarı sıfırdan büyük olmalıdır.")
    ).toBeInTheDocument()

    // Üst sınır aşımı
    await user.clear(amountInput)
    await user.type(amountInput, "10000000000")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(
      await screen.findByText("Sipariş tutarı izin verilen üst sınırı aşıyor.")
    ).toBeInTheDocument()

    // 2'den fazla ondalık
    await user.clear(amountInput)
    await user.type(amountInput, "10.123")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(
      await screen.findByText("Sipariş tutarı en fazla 2 ondalık basamak içerebilir.")
    ).toBeInTheDocument()

    // Bilimsel gösterim / geçersiz metin
    await user.clear(amountInput)
    await user.type(amountInput, "1e5")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))
    expect(
      await screen.findByText("Geçerli bir tutar girin (ör. 1250,50 veya 1250.50).")
    ).toBeInTheDocument()

    expect(createSpy).not.toHaveBeenCalled()
  })

  it("Türkçe ondalık (1250,50) ile sipariş oluşturur, cache geçersiz kılar ve toast gösterir", async () => {
    const user = userEvent.setup()
    const createSpy = vi
      .spyOn(ordersApi, "createOrder")
      .mockResolvedValueOnce(CREATED_ORDER)
    const { invalidateSpy, onOrderCreated } = renderDialog("user-42")

    await user.click(screen.getByRole("button", { name: "Yeni Sipariş" }))
    await user.type(screen.getByLabelText("Sipariş Tutarı"), "1250,50")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        { totalAmount: 1250.5, currency: "TRY" },
        expect.anything()
      )
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.list("user-42"),
    })
    expect(onOrderCreated).toHaveBeenCalledTimes(1)
    expect(toast.success).toHaveBeenCalledWith("Sipariş başarıyla oluşturuldu.")
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Yeni Sipariş Oluştur" })
      ).not.toBeInTheDocument()
    })
  })

  it("yükleme durumunda yinelenen gönderimi engeller", async () => {
    const user = userEvent.setup()
    let resolveCreate!: (value: Order) => void
    const createSpy = vi.spyOn(ordersApi, "createOrder").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve
        })
    )

    renderDialog()
    await user.click(screen.getByRole("button", { name: "Yeni Sipariş" }))
    await user.type(screen.getByLabelText("Sipariş Tutarı"), "250.50")

    const submitBtn = screen.getByRole("button", { name: "Sipariş Oluştur" })
    await user.click(submitBtn)

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Oluşturuluyor/i })
      ).toBeDisabled()
    })
    expect(createSpy).toHaveBeenCalledTimes(1)

    resolveCreate(CREATED_ORDER)
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: "Yeni Sipariş Oluştur" })
      ).not.toBeInTheDocument()
    })
  })

  it("hata durumunda diyalogu açık tutar, girilen değeri korur ve otomatik yeniden deneme yapmaz", async () => {
    const user = userEvent.setup()
    const createSpy = vi
      .spyOn(ordersApi, "createOrder")
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )

    renderDialog()
    await user.click(screen.getByRole("button", { name: "Yeni Sipariş" }))
    await user.type(screen.getByLabelText("Sipariş Tutarı"), "500,25")
    await user.click(screen.getByRole("button", { name: "Sipariş Oluştur" }))

    expect(
      await screen.findByText("Sipariş servisi şu anda kullanılamıyor.")
    ).toBeInTheDocument()
    expect(screen.getByLabelText("Sipariş Tutarı")).toHaveValue("500,25")
    expect(createSpy).toHaveBeenCalledTimes(1)
  })
})
