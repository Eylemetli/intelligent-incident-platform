"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  ArrowUpDown,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  XCircle,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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
import { useNotifications } from "@/features/notifications/hooks/use-notifications"
import {
  calculateNotificationSummary,
  formatNotificationDate,
  getNotificationChannelLabel,
  getNotificationEventLabel,
  getNotificationStatusLabel,
  getNotificationStatusVariant,
} from "@/features/notifications/utils/format-notification"
import type {
  NotificationChannel,
  NotificationDelivery,
  NotificationEventType,
  NotificationStatus,
} from "@/lib/notifications/schemas"

interface NotificationsOverviewProps {
  userId: string
}

type SortDirection = "asc" | "desc"
const PAGE_SIZE = 10

export function NotificationsOverview({ userId }: NotificationsOverviewProps) {
  const [search, setSearch] = useState("")
  const [channelFilter, setChannelFilter] = useState<
    "all" | NotificationChannel
  >("all")
  const [statusFilter, setStatusFilter] = useState<"all" | NotificationStatus>(
    "all"
  )
  const [eventFilter, setEventFilter] = useState<
    "all" | NotificationEventType
  >("all")
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc")
  const [page, setPage] = useState(1)
  const [selectedNotification, setSelectedNotification] =
    useState<NotificationDelivery | null>(null)

  const notificationsQuery = useNotifications(userId)
  const notifications = notificationsQuery.data
  const hasData = notifications !== undefined

  const summary = useMemo(
    () => (notifications ? calculateNotificationSummary(notifications) : null),
    [notifications]
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    const items = notifications ?? []

    return items
      .filter((item) => {
        if (channelFilter !== "all" && item.channel !== channelFilter) {
          return false
        }
        if (statusFilter !== "all" && item.status !== statusFilter) {
          return false
        }
        if (eventFilter !== "all" && item.eventType !== eventFilter) {
          return false
        }
        if (!query) return true
        return (
          item.id.toLowerCase().includes(query) ||
          item.incidentId.toLowerCase().includes(query) ||
          (item.incident?.title ?? "").toLowerCase().includes(query)
        )
      })
      .sort((a, b) => {
        const multiplier = sortDirection === "asc" ? 1 : -1
        return (
          (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) *
          multiplier
        )
      })
  }, [
    notifications,
    search,
    channelFilter,
    statusFilter,
    eventFilter,
    sortDirection,
  ])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const paginated = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Bildirim Geçmişi</h2>
          <p className="text-sm text-muted-foreground">
            Olay bildirimlerinin kanal bazlı gönderim durumları • Görünür
            sekmede 15 saniyede bir yenilenir
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => notificationsQuery.refetch()}
          disabled={notificationsQuery.isFetching}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${notificationsQuery.isFetching ? "animate-spin" : ""}`}
          />
          Yenile
        </Button>
      </header>

      {notificationsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {hasData
                ? "Bildirimler yenilenemedi; gösterilen veriler güncel olmayabilir."
                : notificationsQuery.error instanceof Error
                  ? notificationsQuery.error.message
                  : "Bildirim geçmişi alınamadı."}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => notificationsQuery.refetch()}
          >
            Tekrar Dene
          </Button>
        </div>
      ) : null}

      <section
        aria-label="Bildirim Özeti"
        className="grid grid-cols-2 gap-4 xl:grid-cols-4"
      >
        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Toplam Bildirim</p>
              <p className="text-2xl font-semibold">
                {notificationsQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.total
                    : "—"}
              </p>
            </div>
            <Bell className="h-5 w-5 text-primary" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Gönderilen</p>
              <p className="text-2xl font-semibold">
                {notificationsQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.sent
                    : "—"}
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">
                Bekleyen{summary && summary.processing > 0 ? ` (+${summary.processing} işleniyor)` : ""}
              </p>
              <p className="text-2xl font-semibold">
                {notificationsQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.pending
                    : "—"}
              </p>
            </div>
            <Clock className="h-5 w-5 text-amber-500" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs text-muted-foreground">Başarısız</p>
              <p className="text-2xl font-semibold">
                {notificationsQuery.isLoading
                  ? "..."
                  : summary
                    ? summary.failed
                    : "—"}
              </p>
            </div>
            <XCircle className="h-5 w-5 text-destructive" />
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bildirim Kayıtları</CardTitle>
          <CardDescription>
            Salt okunur bildirim teslimat geçmişi
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
                placeholder="Olay başlığı veya ID ara..."
                className="pl-9"
                aria-label="Bildirim ara"
              />
            </div>

            <Select
              value={channelFilter}
              onValueChange={(value) => {
                setChannelFilter(value as "all" | NotificationChannel)
                setPage(1)
              }}
            >
              <SelectTrigger aria-label="Kanal filtresi">
                <SelectValue placeholder="Tüm Kanallar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Kanallar</SelectItem>
                <SelectItem value="email">E-posta</SelectItem>
                <SelectItem value="telegram">Telegram</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as "all" | NotificationStatus)
                setPage(1)
              }}
            >
              <SelectTrigger aria-label="Durum filtresi">
                <SelectValue placeholder="Tüm Durumlar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Durumlar</SelectItem>
                <SelectItem value="pending">Bekliyor</SelectItem>
                <SelectItem value="processing">İşleniyor</SelectItem>
                <SelectItem value="sent">Gönderildi</SelectItem>
                <SelectItem value="failed">Başarısız</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={eventFilter}
              onValueChange={(value) => {
                setEventFilter(value as "all" | NotificationEventType)
                setPage(1)
              }}
            >
              <SelectTrigger aria-label="Olay türü filtresi">
                <SelectValue placeholder="Tüm Olay Türleri" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Olay Türleri</SelectItem>
                <SelectItem value="opened">Olay Açıldı</SelectItem>
                <SelectItem value="resolved">Olay Çözüldü</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {notificationsQuery.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 w-full" />
              ))}
            </div>
          ) : paginated.length === 0 ? (
            <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
              Gösterilecek bildirim kaydı bulunmuyor.
            </div>
          ) : (
            <>
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>İlgili Olay</TableHead>
                      <TableHead>Bildirim Kanalı</TableHead>
                      <TableHead>Olay Türü</TableHead>
                      <TableHead>Durum</TableHead>
                      <TableHead>Deneme Sayısı</TableHead>
                      <TableHead>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="-ml-3 h-8 gap-1"
                          onClick={() => {
                            setSortDirection((prev) =>
                              prev === "asc" ? "desc" : "asc"
                            )
                            setPage(1)
                          }}
                        >
                          Oluşturulma Zamanı
                          <ArrowUpDown className="h-3.5 w-3.5" />
                        </Button>
                      </TableHead>
                      <TableHead>Gönderilme Zamanı</TableHead>
                      <TableHead className="text-right">İşlemler</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginated.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-[220px] truncate font-medium">
                          <Link
                            href={`/incidents/${item.incidentId}`}
                            className="hover:text-primary hover:underline"
                          >
                            {item.incident?.title ?? item.incidentId}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center gap-1.5 text-sm">
                            {item.channel === "email" ? (
                              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                            {getNotificationChannelLabel(item.channel)}
                          </span>
                        </TableCell>
                        <TableCell className="text-sm">
                          {getNotificationEventLabel(item.eventType)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={getNotificationStatusVariant(item.status)}
                          >
                            {getNotificationStatusLabel(item.status)}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {item.attempts}
                          {item.maxAttempts ? ` / ${item.maxAttempts}` : ""}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatNotificationDate(item.createdAt)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {item.sentAt
                            ? formatNotificationDate(item.sentAt)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="gap-1"
                            onClick={() => setSelectedNotification(item)}
                          >
                            <Eye className="h-4 w-4" />
                            Detay
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Toplam {filtered.length} kayıt • Sayfa {currentPage} /{" "}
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
                    onClick={() =>
                      setPage((p) => Math.min(totalPages, p + 1))
                    }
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

      <Dialog
        open={Boolean(selectedNotification)}
        onOpenChange={(open) => {
          if (!open) setSelectedNotification(null)
        }}
      >
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Bildirim Detayı</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {selectedNotification?.id}
            </DialogDescription>
          </DialogHeader>

          {selectedNotification ? (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">İlgili Olay</p>
                <Link
                  href={`/incidents/${selectedNotification.incidentId}`}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  {selectedNotification.incident?.title ??
                    selectedNotification.incidentId}
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Durum</p>
                <Badge
                  variant={getNotificationStatusVariant(
                    selectedNotification.status
                  )}
                >
                  {getNotificationStatusLabel(selectedNotification.status)}
                </Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Kanal</p>
                <p>{getNotificationChannelLabel(selectedNotification.channel)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Olay Türü</p>
                <p>
                  {getNotificationEventLabel(selectedNotification.eventType)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Deneme Sayısı</p>
                <p className="font-mono">
                  {selectedNotification.attempts}
                  {selectedNotification.maxAttempts
                    ? ` / ${selectedNotification.maxAttempts}`
                    : ""}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Oluşturulma</p>
                <p>{formatNotificationDate(selectedNotification.createdAt)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Gönderilme</p>
                <p>
                  {selectedNotification.sentAt
                    ? formatNotificationDate(selectedNotification.sentAt)
                    : "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  Sonraki Deneme
                </p>
                <p>
                  {selectedNotification.nextAttemptAt
                    ? formatNotificationDate(selectedNotification.nextAttemptAt)
                    : "—"}
                </p>
              </div>
              {selectedNotification.lastError ? (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Hata Özeti</p>
                  <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive">
                    {selectedNotification.lastError}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
