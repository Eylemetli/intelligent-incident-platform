import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrdersApiError, orderKeys } from "@/features/orders/api/orders-api"
import * as ordersApi from "@/features/orders/api/orders-api"
import { OrderDetailView } from "@/features/orders/components/order-detail"
import type { Order } from "@/lib/orders/schemas"

const replaceMock = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}))

const VALID_ORDER_ID = "11111111-1111-4111-8111-111111111111"

const SAMPLE_ORDER: Order = {
  id: VALID_ORDER_ID,
  userId: "22222222-2222-4222-8222-222222222222",
  orderNumber: "ORD-2026-0777",
  totalAmount: "450.75",
  currency: "USD",
  status: "confirmed",
  createdAt: "2026-12-12T10:00:00.000Z",
  updatedAt: "2026-12-13T11:30:00.000Z",
}

function renderDetail(orderId = VALID_ORDER_ID, userId = "user-1") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <OrderDetailView orderId={orderId} userId={userId} />
    </QueryClientProvider>
  )
  return { ...utils, queryClient }
}

describe("Phase 3.4 OrderDetailView", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("yükleme durumunu gösterir ve ardından sipariş detayını Türkçe etiketlerle render eder", async () => {
    let resolveFetch!: (value: Order) => void
    vi.spyOn(ordersApi, "fetchOrder").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve
        })
    )

    const { queryClient } = renderDetail(VALID_ORDER_ID, "user-9")

    expect(
      screen.getByRole("link", { name: /Siparişlere Dön/i })
    ).toHaveAttribute("href", "/orders")

    resolveFetch(SAMPLE_ORDER)

    await waitFor(() => {
      expect(screen.getAllByText("ORD-2026-0777").length).toBeGreaterThan(0)
    })

    expect(screen.getAllByText("Onaylandı").length).toBeGreaterThan(0)
    expect(screen.getByText("USD")).toBeInTheDocument()
    expect(
      queryClient.getQueryData(orderKeys.detail("user-9", VALID_ORDER_ID))
    ).toEqual(SAMPLE_ORDER)
  })

  it("geçersiz UUID için istek atmadan bulunamadı mesajı gösterir", () => {
    const fetchSpy = vi.spyOn(ordersApi, "fetchOrder")
    renderDetail("not-a-valid-uuid", "user-1")

    expect(
      screen.getByText(
        "Sipariş bulunamadı veya bu siparişe erişim yetkiniz yok."
      )
    ).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("404 yanıtında erişim/bulunamadı mesajı gösterir", async () => {
    vi.spyOn(ordersApi, "fetchOrder").mockRejectedValueOnce(
      new OrdersApiError(404, "Sipariş bulunamadı.")
    )

    renderDetail(VALID_ORDER_ID, "user-1")

    await waitFor(() => {
      expect(
        screen.getByText(
          "Sipariş bulunamadı veya bu siparişe erişim yetkiniz yok."
        )
      ).toBeInTheDocument()
    })
  })

  it("401 yanıtında /login sayfasına yönlendirir", async () => {
    vi.spyOn(ordersApi, "fetchOrder").mockRejectedValueOnce(
      new OrdersApiError(401, "Oturumunuz geçersiz veya süresi dolmuş.")
    )

    renderDetail(VALID_ORDER_ID, "user-1")

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/login")
    })
  })

  it("503 hatasında Tekrar Dene ile yeniden yükler", async () => {
    const user = userEvent.setup()
    const fetchSpy = vi
      .spyOn(ordersApi, "fetchOrder")
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )
      .mockResolvedValueOnce(SAMPLE_ORDER)

    renderDetail(VALID_ORDER_ID, "user-1")

    await waitFor(
      () => {
        expect(
          screen.getByText("Sipariş detayı yüklenemedi")
        ).toBeInTheDocument()
      },
      { timeout: 3000 }
    )

    await user.click(screen.getByRole("button", { name: "Tekrar Dene" }))

    await waitFor(() => {
      expect(screen.getAllByText("ORD-2026-0777").length).toBeGreaterThan(0)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })
})
