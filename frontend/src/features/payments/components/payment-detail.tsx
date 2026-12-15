"use client"

import Link from "next/link"
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  CreditCard,
  ExternalLink,
  RefreshCw,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useOrders } from "@/features/orders/hooks/use-orders"
import { ProcessPaymentDialog } from "@/features/payments/components/process-payment-dialog"
import { usePayment } from "@/features/payments/hooks/use-payments"
import {
  formatPaymentAmount,
  formatPaymentDate,
  getPaymentStatusLabel,
  getPaymentStatusVariant,
} from "@/features/payments/utils/format-payment"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"
import type { UserRole } from "@/lib/auth/schemas"

interface PaymentDetailProps {
  userId: string
  userRole: UserRole
  paymentId: string
}

export function PaymentDetail({
  userId,
  userRole,
  paymentId,
}: PaymentDetailProps) {
  const paymentQuery = usePayment(userId, paymentId)
  const orderId = paymentQuery.data?.orderId ?? ""
  const ordersQuery = useOrders(userId)
  const relatedOrder = ordersQuery.data?.find((o) => o.id === orderId)

  const canProcessPayment = hasPermission(
    userRole,
    PERMISSIONS.PAYMENTS_PROCESS_OWN
  )

  if (paymentQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (paymentQuery.isError || !paymentQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
          <AlertCircle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-destructive">
            {paymentQuery.error instanceof Error
              ? paymentQuery.error.message
              : "Ödeme detayı yüklenemedi."}
          </p>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/payments">Ödemelere Dön</Link>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => paymentQuery.refetch()}
            >
              Tekrar Dene
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const payment = paymentQuery.data
  const isOrderSyncPending =
    payment.status === "success" &&
    relatedOrder !== undefined &&
    relatedOrder.status !== "paid"

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="gap-2">
          <Link href="/payments">
            <ArrowLeft className="h-4 w-4" />
            Ödemelere Dön
          </Link>
        </Button>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void paymentQuery.refetch()
              if (orderId) void ordersQuery.refetch()
            }}
            disabled={paymentQuery.isFetching}
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${paymentQuery.isFetching ? "animate-spin" : ""}`}
            />
            Yenile
          </Button>
          {payment.status === "pending" && canProcessPayment ? (
            <ProcessPaymentDialog
              userId={userId}
              paymentId={payment.id}
              orderId={payment.orderId}
            />
          ) : null}
        </div>
      </div>

      {isOrderSyncPending ? (
        <div className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-medium">Sipariş senkronizasyonu bekleniyor</p>
            <p className="text-muted-foreground">
              Ödeme başarılı olarak kaydedildi. İlişkili siparişin{" "}
              <span className="font-medium">Ödendi</span> durumuna geçişi
              asenkron olarak tamamlanmaktadır.
            </p>
          </div>
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CreditCard className="h-5 w-5 text-primary" />
              Ödeme Detayı
            </CardTitle>
            <CardDescription className="font-mono text-xs">
              {payment.id}
            </CardDescription>
          </div>
          <Badge variant={getPaymentStatusVariant(payment.status)}>
            {getPaymentStatusLabel(payment.status)}
          </Badge>
        </CardHeader>

        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Tutar</p>
            <p className="text-lg font-semibold">
              {formatPaymentAmount(payment.amount, payment.currency)}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">İlişkili Sipariş</p>
            <Link
              href={`/orders/${payment.orderId}`}
              className="inline-flex items-center gap-1 font-mono text-sm text-primary hover:underline"
            >
              {payment.orderId}
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Oluşturulma Tarihi</p>
            <p className="text-sm">{formatPaymentDate(payment.createdAt)}</p>
          </div>

          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Son Güncelleme</p>
            <p className="text-sm">{formatPaymentDate(payment.updatedAt)}</p>
          </div>

          {payment.failureReason ? (
            <div className="space-y-1 sm:col-span-2">
              <p className="text-xs text-muted-foreground">Hata Nedeni</p>
              <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {payment.failureReason}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
