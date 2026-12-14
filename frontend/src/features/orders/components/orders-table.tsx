"use client"

import {
  columnFilteringFeature,
  flexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type Row,
  type SortingState,
} from "@tanstack/react-table"
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  RefreshCw,
  Search,
  ShoppingCart,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { OrdersApiError } from "@/features/orders/api/orders-api"
import { CreateOrderDialog } from "@/features/orders/components/create-order-dialog"
import { useOrders } from "@/features/orders/hooks/use-orders"
import {
  formatOrderAmount,
  formatOrderDate,
  ORDER_STATUS_BADGE_CLASSES,
  ORDER_STATUS_LABELS,
  parseOrderAmount,
} from "@/features/orders/utils/format-order"
import { ORDER_STATUSES, type Order, type OrderStatus } from "@/lib/orders/schemas"
import { cn } from "@/lib/utils"

interface OrdersViewProps {
  userId?: string
}

const features = tableFeatures({
  columnFilteringFeature,
  rowSortingFeature,
  rowPaginationFeature,
})

function SortIcon({ direction }: { direction: false | "asc" | "desc" }) {
  if (direction === "asc") {
    return <ArrowUp className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
  }
  if (direction === "desc") {
    return <ArrowDown className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
  }
  return <ArrowUpDown className="ml-1.5 h-3.5 w-3.5 opacity-50" aria-hidden="true" />
}

export function OrdersView({ userId }: OrdersViewProps) {
  const router = useRouter()
  const { data: orders, isLoading, isError, error, refetch, isFetching } = useOrders(userId)

  const [sorting, setSorting] = useState<SortingState>([
    { id: "createdAt", desc: true },
  ])
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  const [searchValue, setSearchValue] = useState("")
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all")
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 })

  const isAuthError =
    isError && error instanceof OrdersApiError && error.statusCode === 401

  useEffect(() => {
    if (isAuthError) {
      router.replace("/login")
    }
  }, [isAuthError, router])

  const columns = useMemo<ColumnDef<typeof features, Order>[]>(
    () => [
      {
        accessorKey: "orderNumber",
        header: "Sipariş No",
        cell: ({ row }) => (
          <Link
            href={`/orders/${row.original.id}`}
            className="text-primary font-mono text-sm font-medium underline-offset-4 hover:underline"
          >
            {row.original.orderNumber}
          </Link>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: ({ column }) => {
          const sorted = column.getIsSorted()
          return (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 h-8 font-medium"
              onClick={() => column.toggleSorting(sorted === "asc")}
            >
              Tutar
              <SortIcon direction={sorted} />
            </Button>
          )
        },
        sortingFn: (
          rowA: Row<typeof features, Order>,
          rowB: Row<typeof features, Order>
        ) =>
          parseOrderAmount(rowA.original.totalAmount) -
          parseOrderAmount(rowB.original.totalAmount),
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">
            {formatOrderAmount(row.original.totalAmount, row.original.currency)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Durum",
        filterFn: (row, _columnId, filterValue) => {
          if (!filterValue || filterValue === "all") return true
          return row.original.status === filterValue
        },
        cell: ({ row }) => {
          const status = row.original.status
          return (
            <Badge
              variant="outline"
              className={cn("font-medium", ORDER_STATUS_BADGE_CLASSES[status])}
            >
              {ORDER_STATUS_LABELS[status]}
            </Badge>
          )
        },
      },
      {
        accessorKey: "createdAt",
        header: ({ column }) => {
          const sorted = column.getIsSorted()
          return (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-3 h-8 font-medium"
              onClick={() => column.toggleSorting(sorted === "asc")}
            >
              Oluşturulma Tarihi
              <SortIcon direction={sorted} />
            </Button>
          )
        },
        sortingFn: (
          rowA: Row<typeof features, Order>,
          rowB: Row<typeof features, Order>
        ) =>
          new Date(rowA.original.createdAt).getTime() -
          new Date(rowB.original.createdAt).getTime(),
        cell: ({ row }) => (
          <span className="text-muted-foreground text-sm">
            {formatOrderDate(row.original.createdAt)}
          </span>
        ),
      },
    ],
    []
  )

  const tableData = useMemo(() => orders ?? [], [orders])

  const filteredOrders = useMemo(() => {
    const query = searchValue.trim().toLowerCase()
    return tableData.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) {
        return false
      }
      if (query && !order.orderNumber.toLowerCase().includes(query)) {
        return false
      }
      return true
    })
  }, [tableData, searchValue, statusFilter])

  const sortedOrders = useMemo(() => {
    const activeSort = sorting[0]
    if (!activeSort) return filteredOrders
    const copy = [...filteredOrders]
    copy.sort((a, b) => {
      let cmp = 0
      if (activeSort.id === "totalAmount") {
        cmp = parseOrderAmount(a.totalAmount) - parseOrderAmount(b.totalAmount)
      } else if (activeSort.id === "createdAt") {
        cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      }
      return activeSort.desc ? -cmp : cmp
    })
    return copy
  }, [filteredOrders, sorting])

  const pageCount = Math.max(
    Math.ceil(sortedOrders.length / pagination.pageSize),
    1
  )
  const safePageIndex = Math.min(pagination.pageIndex, pageCount - 1)
  const paginatedOrders = useMemo(() => {
    const start = safePageIndex * pagination.pageSize
    return sortedOrders.slice(start, start + pagination.pageSize)
  }, [sortedOrders, safePageIndex, pagination.pageSize])

  const table = useTable<typeof features, Order>({
    features,
    data: paginatedOrders,
    columns,
    initialState: {
      sorting: [{ id: "createdAt", desc: true }],
    },
    state: {
      sorting,
      columnFilters,
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
  })

  const handleSearchChange = (value: string) => {
    setSearchValue(value)
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    table.getColumn("orderNumber")?.setFilterValue(value)
  }

  const handleStatusChange = (value: string) => {
    const nextStatus = value as "all" | OrderStatus
    setStatusFilter(nextStatus)
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    table
      .getColumn("status")
      ?.setFilterValue(nextStatus === "all" ? undefined : nextStatus)
  }

  const handleResetFilters = () => {
    setSearchValue("")
    setStatusFilter("all")
    setColumnFilters([])
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
  }

  if (isAuthError) {
    return null
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Siparişler</h1>
          <p className="text-muted-foreground text-sm">
            Hesabınıza ait siparişleri görüntüleyin, arayın ve durumlarına göre
            filtreleyin.
          </p>
        </div>
        <CreateOrderDialog userId={userId} onOrderCreated={handleResetFilters} />
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Siparişler yüklenemedi</AlertTitle>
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
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base font-medium">
              Sipariş Listesi
            </CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-64">
                <Search
                  className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 h-4 w-4"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Sipariş numarası ara"
                  placeholder="Sipariş no ara..."
                  value={searchValue}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="pl-8"
                />
              </div>
              <Select value={statusFilter} onValueChange={handleStatusChange}>
                <SelectTrigger
                  aria-label="Duruma göre filtrele"
                  className="w-full sm:w-44"
                >
                  <SelectValue placeholder="Tüm durumlar" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tüm durumlar</SelectItem>
                  {ORDER_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {ORDER_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="space-y-3" aria-label="Siparişler yükleniyor">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </div>
          ) : tableData.length === 0 && !isError ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShoppingCart className="text-muted-foreground mb-3 h-10 w-10" />
              <p className="font-medium">Henüz siparişiniz bulunmuyor</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Hesabınızla oluşturulmuş bir sipariş kaydı henüz yok.
              </p>
            </div>
          ) : filteredOrders.length === 0 && !isError ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="font-medium">Eşleşen sipariş bulunamadı</p>
              <p className="text-muted-foreground mt-1 text-sm">
                Arama veya durum filtresi kriterlerinize uyan sipariş yok.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={handleResetFilters}
              >
                Filtreleri Sıfırla
              </Button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    {table.getHeaderGroups().map((headerGroup) => (
                      <TableRow key={headerGroup.id}>
                        {headerGroup.headers.map((header) => (
                          <TableHead key={header.id}>
                            {header.isPlaceholder
                              ? null
                              : flexRender(
                                  header.column.columnDef.header,
                                  header.getContext()
                                )}
                          </TableHead>
                        ))}
                      </TableRow>
                    ))}
                  </TableHeader>
                  <TableBody>
                    {table.getRowModel().rows.map((row) => (
                      <TableRow key={row.id}>
                        {row.getAllCells().map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext()
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Sayfa boyutu:</span>
                  <Select
                    value={String(pagination.pageSize)}
                    onValueChange={(value) =>
                      setPagination({ pageIndex: 0, pageSize: Number(value) })
                    }
                  >
                    <SelectTrigger
                      aria-label="Sayfa boyutu"
                      className="h-8 w-20"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10</SelectItem>
                      <SelectItem value="20">20</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-muted-foreground">
                    Toplam {filteredOrders.length} kayıt
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPagination((prev) => ({
                        ...prev,
                        pageIndex: Math.max(0, prev.pageIndex - 1),
                      }))
                    }
                    disabled={safePageIndex <= 0}
                  >
                    Önceki
                  </Button>
                  <span className="text-muted-foreground text-sm">
                    Sayfa {safePageIndex + 1} / {pageCount}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPagination((prev) => ({
                        ...prev,
                        pageIndex: Math.min(pageCount - 1, prev.pageIndex + 1),
                      }))
                    }
                    disabled={safePageIndex + 1 >= pageCount}
                  >
                    Sonraki
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
