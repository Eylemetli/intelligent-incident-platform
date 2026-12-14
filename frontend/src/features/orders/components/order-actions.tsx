"use client"

import { AlertCircle, CheckCircle2, Loader2, XCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { OrdersApiError } from "@/features/orders/api/orders-api"
import { useCancelOrder } from "@/features/orders/hooks/use-cancel-order"
import { useConfirmOrder } from "@/features/orders/hooks/use-confirm-order"
import { hasPermission, PERMISSIONS } from "@/lib/auth/permissions"
import type { UserRole } from "@/lib/auth/schemas"
import type { Order } from "@/lib/orders/schemas"

interface OrderActionsProps {
  order: Order
  userId?: string
  userRole?: UserRole
}

export function OrderActions({ order, userId, userRole }: OrderActionsProps) {
  const router = useRouter()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)

  const confirmMutation = useConfirmOrder(order.id, userId)
  const cancelMutation = useCancelOrder(order.id, userId)

  const isMutating = confirmMutation.isPending || cancelMutation.isPending

  const canConfirm =
    order.status === "pending" &&
    Boolean(userRole && hasPermission(userRole, PERMISSIONS.ORDERS_CONFIRM_OWN))

  const canCancel =
    (order.status === "pending" || order.status === "confirmed") &&
    Boolean(userRole && hasPermission(userRole, PERMISSIONS.ORDERS_CANCEL_OWN))

  if (!canConfirm && !canCancel) {
    return null
  }

  const handleConfirm = async () => {
    if (isMutating) return
    try {
      await confirmMutation.mutateAsync()
      setConfirmOpen(false)
      toast.success("Sipariş başarıyla onaylandı.")
    } catch (error) {
      if (error instanceof OrdersApiError && error.statusCode === 401) {
        setConfirmOpen(false)
        router.replace("/login")
      }
    }
  }

  const handleCancel = async () => {
    if (isMutating) return
    try {
      await cancelMutation.mutateAsync()
      setCancelOpen(false)
      toast.success("Sipariş başarıyla iptal edildi.")
    } catch (error) {
      if (error instanceof OrdersApiError && error.statusCode === 401) {
        setCancelOpen(false)
        router.replace("/login")
      }
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canConfirm ? (
        <Dialog
          open={confirmOpen}
          onOpenChange={(open) => {
            if (!isMutating) {
              setConfirmOpen(open)
              if (!open) confirmMutation.reset()
            }
          }}
        >
          <Button
            type="button"
            size="sm"
            disabled={isMutating}
            onClick={() => setConfirmOpen(true)}
          >
            <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
            Siparişi Onayla
          </Button>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Siparişi Onayla</DialogTitle>
              <DialogDescription>
                <span className="font-mono font-medium">
                  {order.orderNumber}
                </span>{" "}
                numaralı siparişi onaylamak istediğinize emin misiniz?
              </DialogDescription>
            </DialogHeader>

            {confirmMutation.isError ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  {confirmMutation.error instanceof Error
                    ? confirmMutation.error.message
                    : "Sipariş onaylanırken bir hata oluştu."}
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmOpen(false)}
                disabled={isMutating}
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                onClick={() => void handleConfirm()}
                disabled={isMutating}
              >
                {confirmMutation.isPending ? (
                  <>
                    <Loader2
                      className="mr-2 h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Onaylanıyor...
                  </>
                ) : (
                  "Onayla"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {canCancel ? (
        <Dialog
          open={cancelOpen}
          onOpenChange={(open) => {
            if (!isMutating) {
              setCancelOpen(open)
              if (!open) cancelMutation.reset()
            }
          }}
        >
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isMutating}
            onClick={() => setCancelOpen(true)}
          >
            <XCircle className="mr-2 h-4 w-4" aria-hidden="true" />
            Siparişi İptal Et
          </Button>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Siparişi İptal Et</DialogTitle>
              <DialogDescription>
                <span className="font-mono font-medium">
                  {order.orderNumber}
                </span>{" "}
                numaralı siparişi iptal etmek istediğinize emin misiniz? Bu işlem
                geri alınamaz.
              </DialogDescription>
            </DialogHeader>

            {cancelMutation.isError ? (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  {cancelMutation.error instanceof Error
                    ? cancelMutation.error.message
                    : "Sipariş iptal edilirken bir hata oluştu."}
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelOpen(false)}
                disabled={isMutating}
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleCancel()}
                disabled={isMutating}
              >
                {cancelMutation.isPending ? (
                  <>
                    <Loader2
                      className="mr-2 h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    İptal Ediliyor...
                  </>
                ) : (
                  "İptal Et"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
