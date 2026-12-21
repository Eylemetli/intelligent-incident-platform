"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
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
import { CreateIncidentDialog } from "@/features/incidents/components/create-incident-dialog"
import { useIncidents } from "@/features/incidents/hooks/use-incidents"
import {
  formatIncidentDate,
  getIncidentSeverityLabel,
  getIncidentSeverityVariant,
  getIncidentSourceLabel,
  getIncidentStatusLabel,
  getIncidentStatusVariant,
} from "@/features/incidents/utils/format-incident"
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions"
import type { UserRole } from "@/lib/auth/schemas"
import type {
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from "@/lib/incidents/schemas"

interface IncidentsTableProps {
  userId: string
  userRole: UserRole
}

type SortDirection = "asc" | "desc"
const PAGE_SIZE = 10

export function IncidentsTable({ userId, userRole }: IncidentsTableProps) {
  const [search, setSearch] = useState("")
  const [severityFilter, setSeverityFilter] = useState<"all" | IncidentSeverity>(
    "all"
  )
  const [statusFilter, setStatusFilter] = useState<"all" | IncidentStatus>("all")
  const [sourceFilter, setSourceFilter] = useState<"all" | IncidentSource>("all")
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc")
  const [page, setPage] = useState(1)

  const incidentsQuery = useIncidents(userId)
  const canCreateIncident = hasPermission(userRole, PERMISSIONS.INCIDENTS_CREATE)

  const filteredIncidents = useMemo(() => {
    const query = search.trim().toLowerCase()
    const items = incidentsQuery.data ?? []

    return items
      .filter((incident) => {
        if (severityFilter !== "all" && incident.severity !== severityFilter) {
          return false
        }
        if (statusFilter !== "all" && incident.status !== statusFilter) {
          return false
        }
        if (sourceFilter !== "all" && incident.source !== sourceFilter) {
          return false
        }
        if (!query) return true
        return (
          incident.title.toLowerCase().includes(query) ||
          incident.sourceService.toLowerCase().includes(query) ||
          (incident.errorCode ?? "").toLowerCase().includes(query)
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
    incidentsQuery.data,
    search,
    severityFilter,
    statusFilter,
    sourceFilter,
    sortDirection,
  ])

  const totalPages = Math.max(1, Math.ceil(filteredIncidents.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const paginatedIncidents = filteredIncidents.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  )

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <AlertTriangle className="h-5 w-5 text-primary" />
            Olaylar
          </CardTitle>
          <CardDescription>
            Sistem olaylarını, önem derecelerini ve çözüm durumlarını izleyin.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => incidentsQuery.refetch()}
            disabled={incidentsQuery.isFetching}
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${incidentsQuery.isFetching ? "animate-spin" : ""}`}
            />
            Yenile
          </Button>
          {canCreateIncident ? <CreateIncidentDialog userId={userId} /> : null}
        </div>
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
              placeholder="Başlık, servis veya hata kodu..."
              className="pl-9"
              aria-label="Olay ara"
            />
          </div>

          <Select
            value={severityFilter}
            onValueChange={(value) => {
              setSeverityFilter(value as "all" | IncidentSeverity)
              setPage(1)
            }}
          >
            <SelectTrigger aria-label="Önem derecesi filtresi">
              <SelectValue placeholder="Önem Derecesi" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm Önem Dereceleri</SelectItem>
              <SelectItem value="low">Düşük</SelectItem>
              <SelectItem value="medium">Orta</SelectItem>
              <SelectItem value="high">Yüksek</SelectItem>
              <SelectItem value="critical">Kritik</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(value) => {
              setStatusFilter(value as "all" | IncidentStatus)
              setPage(1)
            }}
          >
            <SelectTrigger aria-label="Durum filtresi">
              <SelectValue placeholder="Durum" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm Durumlar</SelectItem>
              <SelectItem value="open">Açık</SelectItem>
              <SelectItem value="investigating">İnceleniyor</SelectItem>
              <SelectItem value="resolved">Çözüldü</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={sourceFilter}
            onValueChange={(value) => {
              setSourceFilter(value as "all" | IncidentSource)
              setPage(1)
            }}
          >
            <SelectTrigger aria-label="Kaynak türü filtresi">
              <SelectValue placeholder="Kaynak Türü" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm Kaynaklar</SelectItem>
              <SelectItem value="manual">Manuel</SelectItem>
              <SelectItem value="application">Uygulama</SelectItem>
              <SelectItem value="monitoring">İzleme</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {incidentsQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : incidentsQuery.isError ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-8 text-center">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <p className="text-sm text-destructive">
              {incidentsQuery.error instanceof Error
                ? incidentsQuery.error.message
                : "Olaylar yüklenemedi."}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => incidentsQuery.refetch()}
            >
              Tekrar Dene
            </Button>
          </div>
        ) : paginatedIncidents.length === 0 ? (
          <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
            Gösterilecek olay kaydı bulunmuyor.
          </div>
        ) : (
          <>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Olay Başlığı</TableHead>
                    <TableHead>Kaynak Servis</TableHead>
                    <TableHead>Önem Derecesi</TableHead>
                    <TableHead>Durum</TableHead>
                    <TableHead>Kaynak Türü</TableHead>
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
                    <TableHead className="text-right">İşlemler</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedIncidents.map((incident) => (
                    <TableRow key={incident.id}>
                      <TableCell className="max-w-[240px] truncate font-medium">
                        {incident.title}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {incident.sourceService}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={getIncidentSeverityVariant(
                            incident.severity
                          )}
                        >
                          {getIncidentSeverityLabel(incident.severity)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={getIncidentStatusVariant(incident.status)}
                        >
                          {getIncidentStatusLabel(incident.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {getIncidentSourceLabel(incident.source)}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatIncidentDate(incident.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm" className="gap-1">
                          <Link href={`/incidents/${incident.id}`}>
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
                Toplam {filteredIncidents.length} kayıt • Sayfa {currentPage} /{" "}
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
