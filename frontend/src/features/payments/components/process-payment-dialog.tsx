"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, CheckCircle2, Loader2, Play } from "lucide-react"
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
import { orderKeys } from "@/features/orders/api/orders-api"
import { PaymentApiError } from "@/features/payments/api/payments-api"
import {
  paymentKeys,
  useProcessPayment,
} from "@/features/payments/hooks/use-payments"

interface ProcessPaymentDialogProps {
  userId: string
  paymentId: string
  orderId: string
  disabled?: boolean
}

const DEFAULT_FAILURE_REASON = "Payment gateway connection timeout"

export function ProcessPaymentDialog({
  userId,
  paymentId,
  orderId,
  disabled = false,
}: ProcessPaymentDialogProps) {
  const [open, setOpen] = useState(false)
  const [selectedResult, setSelectedResult] = useState<"success" | "failed">(
    "success"
  )
  const [failureReason, setFailureReason] = useState(DEFAULT_FAILURE_REASON)
  const [formError, setFormError] = useState<string | null>(null)

  const queryClient = useQueryClient()
  const processMutation = useProcessPayment(userId, paymentId)

  const handleOpenChange = (nextOpen: boolean) => {
    if (processMutation.isPending) return
    setOpen(nextOpen)
    if (nextOpen) {
      setFormError(null)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (processMutation.isPending) return

    if (selectedResult === "failed") {
      const trimmed = failureReason.trim()
      if (!trimmed) {
        setFormError("Başarısız ödeme için hata nedeni zorunludur.")
        return
      }
      if (trimmed.length > 500) {
        setFormError("Hata nedeni en fazla 500 karakter olabilir.")
        return
      }
    }

    setFormError(null)
    try {
      await processMutation.mutateAsync(
        selectedResult === "success"
          ? { result: "success" }
          : { result: "failed", failureReason: failureReason.trim() }
      )

      toast.success(
        selectedResult === "success"
          ? "Ödeme başarıyla tamamlandı."
          : "Ödeme başarısız olarak işlendi."
      )
      setOpen(false)
    } catch (error) {
      const message =
        error instanceof PaymentApiError
          ? error.message
          : "Ödeme işlenirken bir hata oluştu."
      setFormError(message)
      toast.error(message)

      if (error instanceof PaymentApiError && error.status === 409) {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: paymentKeys.detail(userId, paymentId),
          }),
          queryClient.invalidateQueries({
            queryKey: paymentKeys.list(userId),
          }),
          queryClient.invalidateQueries({
            queryKey: orderKeys.detail(userId, orderId),
          }),
        ])
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={disabled} className="gap-2">
          <Play className="h-4 w-4" />
          Ödemeyi İşle
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Demo Ödeme İşleme</DialogTitle>
          <DialogDescription>
            Bu işlem simüle edilmiş bir ödeme sonucudur; gerçek banka işlemi
            gerçekleştirilmez.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant={selectedResult === "success" ? "default" : "outline"}
              className="gap-2"
              onClick={() => setSelectedResult("success")}
              disabled={processMutation.isPending}
            >
              <CheckCircle2 className="h-4 w-4" />
              Başarılı Ödeme
            </Button>
            <Button
              type="button"
              variant={selectedResult === "failed" ? "destructive" : "outline"}
              className="gap-2"
              onClick={() => setSelectedResult("failed")}
              disabled={processMutation.isPending}
            >
              <AlertTriangle className="h-4 w-4" />
              Başarısız Ödeme
            </Button>
          </div>

          {selectedResult === "failed" ? (
            <div className="space-y-2">
              <Label htmlFor="payment-failure-reason">Hata Nedeni</Label>
              <Input
                id="payment-failure-reason"
                value={failureReason}
                onChange={(e) => setFailureReason(e.target.value)}
                maxLength={500}
                placeholder="Örn: Payment gateway connection timeout"
                disabled={processMutation.isPending}
              />
            </div>
          ) : null}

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
              disabled={processMutation.isPending}
            >
              İptal
            </Button>
            <Button type="submit" disabled={processMutation.isPending}>
              {processMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  İşleniyor...
                </>
              ) : (
                "İşlemi Onayla"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
