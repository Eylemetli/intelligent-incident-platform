"use client"

import { AlertCircle, ArrowLeft, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { OrdersApiError } from "@/features/orders/api/orders-api"
import { OrderActions } from "@/features/orders/components/order-actions"
import { useOrder } from "@/features/orders/hooks/use-order"
import {
  formatOrderAmount,
  formatOrderDate,
  ORDER_STATUS_BADGE_CLASSES,
  ORDER_STATUS_LABELS,
} from "@/features/orders/utils/format-order"
import type { UserRole } from "@/lib/auth/schemas"
import { orderIdParamSchema } from "@/lib/orders/schemas"
import { cn } from "@/lib/utils"

interface OrderDetailViewProps {
  orderId: string
  userId?: string
  userRole?: UserRole
}

export function OrderDetailView({
  orderId,
  userId,
  userRole,
}: OrderDetailViewProps) {
  const router = useRouter()
  const isValidId = orderIdParamSchema.safeParse(orderId).success
  const {
    data: order,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useOrder(orderId, userId)

  const isAuthError =
    isError && error instanceof OrdersApiError && error.statusCode === 401

  const isNotFoundOrForbidden =
    !isValidId ||
    (isError &&
      error instanceof OrdersApiError &&
      [400, 403, 404].includes(error.statusCode))

  useEffect(() => {
    let active = true
    if (active && isAuthError) {
      router.replace("/login")
    }
    return () => {
      active = false
    }
  }, [isAuthError, router])

  if (isAuthError) {
    return null
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Sipariş Detayı
          </h1>
          <p className="text-muted-foreground text-sm">
            Seçilen siparişin güncel durumunu ve tutar bilgilerini görüntüleyin.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/orders">
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
            Siparişlere Dön
          </Link>
        </Button>
      </div>

      {isNotFoundOrForbidden ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="font-medium">
              Sipariş bulunamadı veya bu siparişe erişim yetkiniz yok.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href="/orders">Siparişlere Dön</Link>
            </Button>
          </CardContent>
        </Card>
      ) : isError ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Sipariş detayı yüklenemedi</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {error instanceof Error
                ? error.message
                : "Sipariş servisi şu anda kullanılamıyor."}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw
                className={cn("mr-2 h-4 w-4", isFetching && "animate-spin")}
              />
              Tekrar Dene
            </Button>
          </AlertDescription>
        </Alert>
      ) : isLoading || !order ? (
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-48" />
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <CardTitle className="font-mono text-lg">
                {order.orderNumber}
              </CardTitle>
              <Badge
                variant="outline"
                className={cn(
                  "font-medium",
                  ORDER_STATUS_BADGE_CLASSES[order.status]
                )}
              >
                {ORDER_STATUS_LABELS[order.status]}
              </Badge>
            </div>
            <OrderActions order={order} userId={userId} userRole={userRole} />
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Sipariş Numarası
                </dt>
                <dd className="mt-1 font-mono text-sm font-medium">
                  {order.orderNumber}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Durum
                </dt>
                <dd className="mt-1 text-sm font-medium">
                  {ORDER_STATUS_LABELS[order.status]}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Sipariş Tutarı
                </dt>
                <dd className="mt-1 text-sm font-medium tabular-nums">
                  {formatOrderAmount(order.totalAmount, order.currency)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Para Birimi
                </dt>
                <dd className="mt-1 text-sm font-medium">{order.currency}</dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Oluşturulma Tarihi
                </dt>
                <dd className="mt-1 text-sm">
                  {formatOrderDate(order.createdAt)}
                </dd>
              </div>
              <div className="rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs font-medium">
                  Son Güncelleme
                </dt>
                <dd className="mt-1 text-sm">
                  {formatOrderDate(order.updatedAt)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
