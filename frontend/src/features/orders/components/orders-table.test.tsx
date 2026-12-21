import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrdersApiError } from "@/features/orders/api/orders-api"
import * as ordersApi from "@/features/orders/api/orders-api"
import { OrdersView } from "@/features/orders/components/orders-table"
import type { Order } from "@/lib/orders/schemas"

const replaceMock = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}))

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }
}

const BASE_ORDERS: Order[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    userId: "99999999-9999-4999-8999-999999999999",
    orderNumber: "ORD-2026-0001",
    totalAmount: "90.00",
    currency: "TRY",
    status: "pending",
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    userId: "99999999-9999-4999-8999-999999999999",
    orderNumber: "ORD-2026-0002",
    totalAmount: "1000.50",
    currency: "USD",
    status: "confirmed",
    createdAt: "2026-12-12T12:00:00.000Z",
    updatedAt: "2026-12-12T12:00:00.000Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    userId: "99999999-9999-4999-8999-999999999999",
    orderNumber: "ORD-2026-0003",
    totalAmount: "250.00",
    currency: "EUR",
    status: "paid",
    createdAt: "2026-12-11T11:00:00.000Z",
    updatedAt: "2026-12-11T11:00:00.000Z",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    userId: "99999999-9999-4999-8999-999999999999",
    orderNumber: "ORD-2026-0004",
    totalAmount: "120.00",
    currency: "TRY",
    status: "cancelled",
    createdAt: "2026-12-09T09:00:00.000Z",
    updatedAt: "2026-12-09T09:00:00.000Z",
  },
]

describe("Phase 3.2 OrdersView", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("yükleme durumunu gösterir ve ardından siparişleri Türkçe durum etiketleriyle listeler", async () => {
    let resolveFetch!: (value: Order[]) => void
    vi.spyOn(ordersApi, "fetchOrders").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        })
    )

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    expect(screen.getByLabelText("Siparişler yükleniyor")).toBeInTheDocument()

    resolveFetch(BASE_ORDERS)

    await waitFor(() => {
      expect(screen.getByText("ORD-2026-0002")).toBeInTheDocument()
    })

    expect(screen.getByText("Bekliyor")).toBeInTheDocument()
    expect(screen.getByText("Onaylandı")).toBeInTheDocument()
    expect(screen.getByText("Ödendi")).toBeInTheDocument()
    expect(screen.getByText("İptal edildi")).toBeInTheDocument()

    // Varsayılan sıralama: en yeni tarihli sipariş (ORD-2026-0002) ilk sırada
    const rows = screen.getAllByRole("row")
    expect(within(rows[1]).getByText("ORD-2026-0002")).toBeInTheDocument()
  })

  it("boş sipariş listesinde uygun Türkçe mesaj gösterir", async () => {
    vi.spyOn(ordersApi, "fetchOrders").mockResolvedValueOnce([])

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("Henüz siparişiniz bulunmuyor")).toBeInTheDocument()
    })
  })

  it("büyük/küçük harf duyarsız arama, eşleşmeyen sonuç ve filtre sıfırlamayı destekler", async () => {
    const user = userEvent.setup()
    vi.spyOn(ordersApi, "fetchOrders").mockResolvedValueOnce(BASE_ORDERS)

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("ORD-2026-0001")).toBeInTheDocument()
    })

    const searchInput = screen.getByLabelText("Sipariş numarası ara")
    await user.type(searchInput, "ord-2026-0003")

    expect(screen.getByText("ORD-2026-0003")).toBeInTheDocument()
    expect(screen.queryByText("ORD-2026-0001")).not.toBeInTheDocument()

    await user.clear(searchInput)
    await user.type(searchInput, "olmayan-siparis")

    expect(screen.getByText("Eşleşen sipariş bulunamadı")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Filtreleri Sıfırla" }))
    expect(screen.getByText("ORD-2026-0001")).toBeInTheDocument()
  })

  it("tutara göre sayısal sıralama yapar (90 < 120 < 250 < 1000.50)", async () => {
    const user = userEvent.setup()
    vi.spyOn(ordersApi, "fetchOrders").mockResolvedValueOnce(BASE_ORDERS)

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("ORD-2026-0001")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: /Tutar/i }))

    const rows = screen.getAllByRole("row")
    expect(within(rows[1]).getByText("ORD-2026-0001")).toBeInTheDocument()
    expect(within(rows[4]).getByText("ORD-2026-0002")).toBeInTheDocument()
  })

  it("sayfalama ve filtreleme sonrası sayfa sıfırlamayı doğru uygular", async () => {
    const user = userEvent.setup()
    const twelveOrders: Order[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      userId: "99999999-9999-4999-8999-999999999999",
      orderNumber: `ORD-PAGE-${String(idx + 1).padStart(2, "0")}`,
      totalAmount: `${(idx + 1) * 10}.00`,
      currency: "TRY",
      status: "pending",
      createdAt: new Date(Date.UTC(2026, 11, idx + 1)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 11, idx + 1)).toISOString(),
    }))

    vi.spyOn(ordersApi, "fetchOrders").mockResolvedValueOnce(twelveOrders)

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(screen.getByText("Sayfa 1 / 2")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: "Sonraki" }))
    await waitFor(() => {
      expect(screen.getByText(/Sayfa 2 \/ 2/)).toBeInTheDocument()
    })

    // Arama yapıldığında sayfa 1'e sıfırlanmalı
    await user.type(screen.getByLabelText("Sipariş numarası ara"), "ORD-PAGE-12")
    expect(screen.getByText("Sayfa 1 / 1")).toBeInTheDocument()
  })

  it("servis erişilemezliğinde hata gösterir ve Tekrar Dene ile yeniden yükler", async () => {
    const user = userEvent.setup()
    const fetchSpy = vi
      .spyOn(ordersApi, "fetchOrders")
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )
      .mockResolvedValueOnce(BASE_ORDERS)

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(
      () => {
        expect(screen.getByText("Siparişler yüklenemedi")).toBeInTheDocument()
      },
      { timeout: 3000 }
    )

    await user.click(screen.getByRole("button", { name: "Tekrar Dene" }))

    await waitFor(() => {
      expect(screen.getByText("ORD-2026-0001")).toBeInTheDocument()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it("401 kimlik doğrulama hatasında /login'e yönlendirir", async () => {
    vi.spyOn(ordersApi, "fetchOrders").mockRejectedValueOnce(
      new OrdersApiError(401, "Oturumunuz geçersiz veya süresi dolmuş.")
    )

    render(<OrdersView userId="user-1" />, { wrapper: createWrapper() })

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login")
    })
  })
})
