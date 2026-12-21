"use client"

import { useMemo, useState } from "react"
import { CreditCard, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useOrders } from "@/features/orders/hooks/use-orders"
import { PaymentApiError } from "@/features/payments/api/payments-api"
import {
  useCreatePayment,
  usePayments,
} from "@/features/payments/hooks/use-payments"
import {
  formatPaymentAmount,
  formatShortId,
} from "@/features/payments/utils/format-payment"

interface CreatePaymentDialogProps {
  userId: string
  defaultOrderId?: string
  triggerLabel?: string
  onCreated?: (paymentId: string) => void
}

export function CreatePaymentDialog({
  userId,
  defaultOrderId,
  triggerLabel = "Yeni Ödeme Oluştur",
  onCreated,
}: CreatePaymentDialogProps) {
  const [open, setOpen] = useState(false)
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    defaultOrderId ?? ""
  )
  const [formError, setFormError] = useState<string | null>(null)

  const ordersQuery = useOrders(userId)
  const paymentsQuery = usePayments(userId)
  const createMutation = useCreatePayment(userId)

  const existingPaymentOrderIds = useMemo(() => {
    const ids = new Set<string>()
    for (const payment of paymentsQuery.data ?? []) {
      ids.add(payment.orderId)
    }
    return ids
  }, [paymentsQuery.data])

  const eligibleOrders = useMemo(() => {
    const orders = ordersQuery.data ?? []
    return orders.filter(
      (order) =>
        order.status === "confirmed" && !existingPaymentOrderIds.has(order.id)
    )
  }, [ordersQuery.data, existingPaymentOrderIds])

  const activeOrderId = useMemo(() => {
    if (
      selectedOrderId &&
      eligibleOrders.some((order) => order.id === selectedOrderId)
    ) {
      return selectedOrderId
    }
    if (
      defaultOrderId &&
      eligibleOrders.some((order) => order.id === defaultOrderId)
    ) {
      return defaultOrderId
    }
    return eligibleOrders[0]?.id ?? ""
  }, [selectedOrderId, defaultOrderId, eligibleOrders])

  const selectedOrder = useMemo(
    () => eligibleOrders.find((order) => order.id === activeOrderId) ?? null,
    [eligibleOrders, activeOrderId]
  )

  const handleOpenChange = (nextOpen: boolean) => {
    if (createMutation.isPending) return
    setOpen(nextOpen)
    if (nextOpen) {
      setFormError(null)
      if (defaultOrderId) {
        setSelectedOrderId(defaultOrderId)
      }
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedOrder || createMutation.isPending) return

    const numericAmount = Number(selectedOrder.totalAmount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError("Seçilen siparişin tutarı geçersiz.")
      return
    }

    setFormError(null)
    try {
      const created = await createMutation.mutateAsync({
        orderId: selectedOrder.id,
        amount: numericAmount,
        currency: selectedOrder.currency,
      })
      toast.success("Ödeme kaydı oluşturuldu.")
      setOpen(false)
      onCreated?.(created.id)
    } catch (error) {
      const message =
        error instanceof PaymentApiError
          ? error.message
          : "Ödeme oluşturulurken bir hata oluştu."
      setFormError(message)
      toast.error(message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <CreditCard className="h-4 w-4" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Yeni Ödeme Oluştur</DialogTitle>
          <DialogDescription>
            Onaylanmış bir siparişiniz için ödeme kaydı başlatın. Tutar ve para
            birimi seçilen siparişten otomatik alınır.
          </DialogDescription>
        </DialogHeader>

        {ordersQuery.isLoading || paymentsQuery.isLoading ? (
          <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Uygun siparişler yükleniyor...
          </div>
        ) : eligibleOrders.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            Ödeme oluşturulabilecek onaylanmış sipariş bulunmuyor.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="payment-order-select">Onaylı Sipariş</Label>
              <Select
                value={activeOrderId}
                onValueChange={setSelectedOrderId}
                disabled={createMutation.isPending || Boolean(defaultOrderId)}
              >
                <SelectTrigger id="payment-order-select">
                  <SelectValue placeholder="Sipariş seçiniz" />
                </SelectTrigger>
                <SelectContent>
                  {eligibleOrders.map((order) => (
                    <SelectItem key={order.id} value={order.id}>
                      {formatShortId(order.id)} —{" "}
                      {formatPaymentAmount(order.totalAmount, order.currency)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="payment-amount-readonly">Tutar</Label>
                <Input
                  id="payment-amount-readonly"
                  value={selectedOrder?.totalAmount ?? ""}
                  readOnly
                  disabled
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="payment-currency-readonly">Para Birimi</Label>
                <Input
                  id="payment-currency-readonly"
                  value={selectedOrder?.currency ?? ""}
                  readOnly
                  disabled
                />
              </div>
            </div>

            {formError ? (
              <p className="text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={createMutation.isPending}
              >
                İptal
              </Button>
              <Button
                type="submit"
                disabled={!selectedOrder || createMutation.isPending}
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Oluşturuluyor...
                  </>
                ) : (
                  "Ödeme Oluştur"
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
