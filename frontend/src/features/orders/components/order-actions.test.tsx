import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OrdersApiError, orderKeys } from "@/features/orders/api/orders-api"
import * as ordersApi from "@/features/orders/api/orders-api"
import { OrderActions } from "@/features/orders/components/order-actions"
import type { UserRole } from "@/lib/auth/schemas"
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

const ORDER_ID = "11111111-1111-4111-8111-111111111111"

function makeOrder(status: Order["status"]): Order {
  return {
    id: ORDER_ID,
    userId: "22222222-2222-4222-8222-222222222222",
    orderNumber: "ORD-2026-0500",
    totalAmount: "300.00",
    currency: "TRY",
    status,
    createdAt: "2026-12-13T10:00:00.000Z",
    updatedAt: "2026-12-13T10:00:00.000Z",
  }
}

function renderActions(order: Order, userRole: UserRole, userId = "user-1") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries")

  const utils = render(
    <QueryClientProvider client={queryClient}>
      <OrderActions order={order} userId={userId} userRole={userRole} />
    </QueryClientProvider>
  )

  return { ...utils, queryClient, invalidateSpy }
}

describe("Phase 3.5 OrderActions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("rol ve sipariş durumuna göre buton görünürlüğünü doğru uygular", () => {
    const pending = makeOrder("pending")

    const { rerender } = renderActions(pending, "admin")
    expect(
      screen.getByRole("button", { name: "Siparişi Onayla" })
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Siparişi İptal Et" })
    ).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <OrderActions order={pending} userId="user-1" userRole="developer" />
      </QueryClientProvider>
    )
    expect(
      screen.queryByRole("button", { name: "Siparişi Onayla" })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Siparişi İptal Et" })
    ).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <OrderActions
          order={makeOrder("confirmed")}
          userId="user-1"
          userRole="manager"
        />
      </QueryClientProvider>
    )
    expect(
      screen.queryByRole("button", { name: "Siparişi Onayla" })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Siparişi İptal Et" })
    ).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <OrderActions
          order={makeOrder("cancelled")}
          userId="user-1"
          userRole="admin"
        />
      </QueryClientProvider>
    )
    expect(screen.queryByRole("button")).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <OrderActions
          order={makeOrder("paid")}
          userId="user-1"
          userRole="admin"
        />
      </QueryClientProvider>
    )
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("diyalog Vazgeç ile kapatıldığında istek göndermez", async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(ordersApi, "confirmOrder")
    renderActions(makeOrder("pending"), "admin")

    await user.click(screen.getByRole("button", { name: "Siparişi Onayla" }))
    await user.click(screen.getByRole("button", { name: "Vazgeç" }))

    expect(confirmSpy).not.toHaveBeenCalled()
  })

  it("onaylama başarılı olduğunda cache geçersiz kılar ve toast gösterir", async () => {
    const user = userEvent.setup()
    const confirmSpy = vi
      .spyOn(ordersApi, "confirmOrder")
      .mockResolvedValueOnce(makeOrder("confirmed"))
    const { invalidateSpy } = renderActions(
      makeOrder("pending"),
      "manager",
      "user-7"
    )

    await user.click(screen.getByRole("button", { name: "Siparişi Onayla" }))
    await user.click(screen.getByRole("button", { name: "Onayla" }))

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith(ORDER_ID)
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.list("user-7"),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.detail("user-7", ORDER_ID),
    })
    expect(toast.success).toHaveBeenCalledWith("Sipariş başarıyla onaylandı.")
  })

  it("iptal başarılı olduğunda cache geçersiz kılar ve toast gösterir", async () => {
    const user = userEvent.setup()
    const cancelSpy = vi
      .spyOn(ordersApi, "cancelOrder")
      .mockResolvedValueOnce(makeOrder("cancelled"))
    const { invalidateSpy } = renderActions(
      makeOrder("confirmed"),
      "developer",
      "user-8"
    )

    await user.click(screen.getByRole("button", { name: "Siparişi İptal Et" }))
    await user.click(screen.getByRole("button", { name: "İptal Et" }))

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith(ORDER_ID)
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.list("user-8"),
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.detail("user-8", ORDER_ID),
    })
    expect(toast.success).toHaveBeenCalledWith("Sipariş başarıyla iptal edildi.")
  })

  it("409 çakışmasında detay sorgusunu yeniler ve 503 hatasında otomatik tekrar deneme yapmaz", async () => {
    const user = userEvent.setup()
    const confirmSpy = vi
      .spyOn(ordersApi, "confirmOrder")
      .mockRejectedValueOnce(
        new OrdersApiError(409, "Sipariş durumu bu işlem için uygun değil.")
      )
      .mockRejectedValueOnce(
        new OrdersApiError(503, "Sipariş servisi şu anda kullanılamıyor.")
      )

    const { invalidateSpy } = renderActions(
      makeOrder("pending"),
      "admin",
      "user-1"
    )

    await user.click(screen.getByRole("button", { name: "Siparişi Onayla" }))
    await user.click(screen.getByRole("button", { name: "Onayla" }))

    expect(
      await screen.findByText("Sipariş durumu bu işlem için uygun değil.")
    ).toBeInTheDocument()
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: orderKeys.detail("user-1", ORDER_ID),
    })

    await user.click(screen.getByRole("button", { name: "Onayla" }))
    expect(
      await screen.findByText("Sipariş servisi şu anda kullanılamıyor.")
    ).toBeInTheDocument()
    expect(confirmSpy).toHaveBeenCalledTimes(2)
  })
})
