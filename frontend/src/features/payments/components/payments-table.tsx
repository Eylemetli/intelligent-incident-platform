"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Eye,
  RefreshCw,
  Search,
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
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { CreatePaymentDialog } from "@/features/payments/components/create-payment-dialog"
import { usePayments } from "@/features/payments/hooks/use-payments"
import {
  formatPaymentAmount,
  formatPaymentDate,
  formatShortId,
  getPaymentStatusLabel,
  getPaymentStatusVariant,
} from "@/features/payments/utils/format-payment"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"
import type { UserRole } from "@/lib/auth/schemas"
import type { PaymentStatus } from "@/lib/payments/schemas"

interface PaymentsTableProps {
  userId: string
  userRole: UserRole
}

type SortField = "createdAt" | "amount"
type SortDirection = "asc" | "desc"

const PAGE_SIZE = 10

export function PaymentsTable({ userId, userRole }: PaymentsTableProps) {
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | PaymentStatus>("all")
  const [sortField, setSortField] = useState<SortField>("createdAt")
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc")
  const [page, setPage] = useState(1)

  const paymentsQuery = usePayments(userId)
  const canCreatePayment = hasPermission(userRole, PERMISSIONS.PAYMENTS_CREATE_OWN)

  const filteredPayments = useMemo(() => {
    const query = search.trim().toLowerCase()
    const items = paymentsQuery.data ?? []

    return items
      .filter((payment) => {
        if (statusFilter !== "all" && payment.status !== statusFilter) {
          return false
        }
        if (!query) return true
        return (
          payment.id.toLowerCase().includes(query) ||
          payment.orderId.toLowerCase().includes(query)
        )
      })
      .sort((a, b) => {
        const multiplier = sortDirection === "asc" ? 1 : -1
        if (sortField === "amount") {
          return (Number(a.amount) - Number(b.amount)) * multiplier
        }
        return (
          (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) *
          multiplier
        )
      })
  }, [paymentsQuery.data, search, statusFilter, sortField, sortDirection])

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const paginatedPayments = filteredPayments.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  )

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"))
    } else {
      setSortField(field)
      setSortDirection("desc")
    }
    setPage(1)
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <CreditCard className="h-5 w-5 text-primary" />
            Ödemeler
          </CardTitle>
          <CardDescription>
            Hesabınıza ait ödeme kayıtlarını görüntüleyin ve yönetin.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => paymentsQuery.refetch()}
            disabled={paymentsQuery.isFetching}
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${paymentsQuery.isFetching ? "animate-spin" : ""}`}
            />
            Yenile
          </Button>
          {canCreatePayment ? <CreatePaymentDialog userId={userId} /> : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Ödeme veya sipariş ID ara..."
              className="pl-9"
              aria-label="Ödeme veya sipariş ID ara"
            />
          </div>

          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value as "all" | PaymentStatus)
              setPage(1)
            }}
          >
            <SelectTrigger className="w-full sm:w-[180px]" aria-label="Durum filtresi">
              <SelectValue placeholder="Tüm durumlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm Durumlar</SelectItem>
              <SelectItem value="pending">Bekliyor</SelectItem>
              <SelectItem value="success">Başarılı</SelectItem>
              <SelectItem value="failed">Başarısız</SelectItem>
              <SelectItem value="refunded">İade Edildi</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {paymentsQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : paymentsQuery.isError ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-8 text-center">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <p className="text-sm text-destructive">
              {paymentsQuery.error instanceof Error
                ? paymentsQuery.error.message
                : "Ödemeler yüklenemedi."}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => paymentsQuery.refetch()}
            >
              Tekrar Dene
            </Button>
          </div>
        ) : paginatedPayments.length === 0 ? (
          <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
            Gösterilecek ödeme kaydı bulunmuyor.
          </div>
        ) : (
          <>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ödeme ID</TableHead>
                    <TableHead>Sipariş</TableHead>
                    <TableHead>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-3 h-8 gap-1"
                        onClick={() => toggleSort("amount")}
                      >
                        Tutar
                        <ArrowUpDown className="h-3.5 w-3.5" />
                      </Button>
                    </TableHead>
                    <TableHead>Durum</TableHead>
                    <TableHead>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-3 h-8 gap-1"
                        onClick={() => toggleSort("createdAt")}
                      >
                        Oluşturulma Tarihi
                        <ArrowUpDown className="h-3.5 w-3.5" />
                      </Button>
                    </TableHead>
                    <TableHead className="text-right">İşlemler</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedPayments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="font-mono text-xs">
                        {formatShortId(payment.id)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        <Link
                          href={`/orders/${payment.orderId}`}
                          className="text-primary hover:underline"
                        >
                          {formatShortId(payment.orderId)}
                        </Link>
                      </TableCell>
                      <TableCell className="font-medium">
                        {formatPaymentAmount(payment.amount, payment.currency)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={getPaymentStatusVariant(payment.status)}>
                          {getPaymentStatusLabel(payment.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatPaymentDate(payment.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm" className="gap-1">
                          <Link href={`/payments/${payment.id}`}>
                            <Eye className="h-4 w-4" />
                            Detay
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Toplam {filteredPayments.length} kayıt • Sayfa {currentPage} /{" "}
                {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
