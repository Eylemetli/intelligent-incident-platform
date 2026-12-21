import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PaymentDetail } from "@/features/payments/components/payment-detail"
import { PaymentsTable } from "@/features/payments/components/payments-table"
import * as paymentsApi from "@/features/payments/api/payments-api"
import * as ordersApi from "@/features/orders/api/orders-api"
import {
  createPaymentRequestSchema,
  paymentResponseSchema,
  processPaymentRequestSchema,
} from "@/lib/payments/schemas"

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}))

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  )
}

const samplePayment = {
  id: "11111111-1111-4111-8111-111111111111",
  orderId: "22222222-2222-4222-8222-222222222222",
  userId: "33333333-3333-4333-8333-333333333333",
  amount: "250.00",
  currency: "TRY",
  status: "pending" as const,
  failureReason: null,
  createdAt: "2026-12-15T07:00:00.000Z",
  updatedAt: "2026-12-15T07:00:00.000Z",
}

describe("Payment Schemas", () => {
  it("strips internal coordination fields from payment response", () => {
    const parsed = paymentResponseSchema.parse({
      ...samplePayment,
      processingState: "reserved",
      recoveryLockedBy: "worker-1",
    })

    expect(parsed).toEqual(samplePayment)
    expect("processingState" in parsed).toBe(false)
    expect("recoveryLockedBy" in parsed).toBe(false)
  })

  it("validates createPaymentRequestSchema", () => {
    expect(
      createPaymentRequestSchema.safeParse({
        orderId: samplePayment.orderId,
        amount: 250,
        currency: "TRY",
      }).success
    ).toBe(true)

    expect(
      createPaymentRequestSchema.safeParse({
        orderId: samplePayment.orderId,
        amount: -10,
      }).success
    ).toBe(false)
  })

  it("validates processPaymentRequestSchema", () => {
    expect(
      processPaymentRequestSchema.safeParse({ result: "success" }).success
    ).toBe(true)

    expect(
      processPaymentRequestSchema.safeParse({
        result: "failed",
        failureReason: "   ",
      }).success
    ).toBe(false)

    expect(
      processPaymentRequestSchema.safeParse({
        result: "failed",
        failureReason: "Gateway timeout",
      }).success
    ).toBe(true)
  })
})

describe("PaymentsTable & PaymentDetail", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(ordersApi, "fetchOrders").mockResolvedValue([])
    vi.spyOn(ordersApi, "fetchOrder").mockResolvedValue({
      id: samplePayment.orderId,
      userId: samplePayment.userId,
      orderNumber: "ORD-1001",
      totalAmount: "250.00",
      currency: "TRY",
      status: "confirmed",
      createdAt: "2026-12-15T07:00:00.000Z",
      updatedAt: "2026-12-15T07:00:00.000Z",
    })
  })

  it("renders empty state when user has no payments", async () => {
    vi.spyOn(paymentsApi, "fetchPayments").mockResolvedValue([])

    renderWithQuery(
      <PaymentsTable userId={samplePayment.userId} userRole="developer" />
    )

    expect(
      await screen.findByText("Gösterilecek ödeme kaydı bulunmuyor.")
    ).toBeInTheDocument()
  })

  it("renders payment rows and status badge", async () => {
    vi.spyOn(paymentsApi, "fetchPayments").mockResolvedValue([samplePayment])

    renderWithQuery(
      <PaymentsTable userId={samplePayment.userId} userRole="admin" />
    )

    expect(await screen.findByText("Bekliyor")).toBeInTheDocument()
    expect(screen.getByText("Detay")).toBeInTheDocument()
  })

  it("shows process button for admin on pending payment, hides for developer", async () => {
    vi.spyOn(paymentsApi, "fetchPayment").mockResolvedValue(samplePayment)

    const { unmount } = renderWithQuery(
      <PaymentDetail
        userId={samplePayment.userId}
        userRole="admin"
        paymentId={samplePayment.id}
      />
    )

    expect(await screen.findByText("Ödemeyi İşle")).toBeInTheDocument()
    unmount()

    renderWithQuery(
      <PaymentDetail
        userId={samplePayment.userId}
        userRole="developer"
        paymentId={samplePayment.id}
      />
    )

    expect(await screen.findByText("Ödeme Detayı")).toBeInTheDocument()
    expect(screen.queryByText("Ödemeyi İşle")).not.toBeInTheDocument()
  })
})
