"use client"

import { useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RefreshCw,
  SearchCheck,
} from "lucide-react"
import { toast } from "sonner"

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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { IncidentApiError } from "@/features/incidents/api/incidents-api"
import {
  useIncident,
  useUpdateIncidentStatus,
} from "@/features/incidents/hooks/use-incidents"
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
import type { IncidentStatus } from "@/lib/incidents/schemas"

interface IncidentDetailProps {
  userId: string
  userRole: UserRole
  incidentId: string
}

export function IncidentDetail({
  userId,
  userRole,
  incidentId,
}: IncidentDetailProps) {
  const [confirmResolveOpen, setConfirmResolveOpen] = useState(false)
  const incidentQuery = useIncident(userId, incidentId)
  const updateStatusMutation = useUpdateIncidentStatus(userId, incidentId)

  const canUpdateStatus = hasPermission(
    userRole,
    PERMISSIONS.INCIDENTS_UPDATE_STATUS
  )

  const handleStatusChange = async (nextStatus: IncidentStatus) => {
    if (updateStatusMutation.isPending) return

    try {
      await updateStatusMutation.mutateAsync({ status: nextStatus })
      toast.success(
        nextStatus === "investigating"
          ? "Olay durumu 'İnceleniyor' olarak güncellendi."
          : "Olay 'Çözüldü' olarak işaretlendi."
      )
      setConfirmResolveOpen(false)
    } catch (error) {
      const message =
        error instanceof IncidentApiError
          ? error.message
          : "Olay durumu güncellenemedi."
      toast.error(message)

      if (error instanceof IncidentApiError && error.status === 409) {
        await incidentQuery.refetch()
      }
    }
  }

  if (incidentQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (incidentQuery.isError || !incidentQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
          <AlertCircle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-destructive">
            {incidentQuery.error instanceof Error
              ? incidentQuery.error.message
              : "Olay detayı yüklenemedi."}
          </p>
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/incidents">Olaylara Dön</Link>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={() => incidentQuery.refetch()}
            >
              Tekrar Dene
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const incident = incidentQuery.data

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm" className="gap-2">
          <Link href="/incidents">
            <ArrowLeft className="h-4 w-4" />
            Olaylara Dön
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => incidentQuery.refetch()}
            disabled={incidentQuery.isFetching || updateStatusMutation.isPending}
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${incidentQuery.isFetching ? "animate-spin" : ""}`}
            />
            Yenile
          </Button>

          {canUpdateStatus && incident.status === "open" ? (
            <Button
              variant="secondary"
              size="sm"
              className="gap-2"
              disabled={updateStatusMutation.isPending}
              onClick={() => handleStatusChange("investigating")}
            >
              <SearchCheck className="h-4 w-4" />
              İncelemeye Al
            </Button>
          ) : null}

          {canUpdateStatus &&
          (incident.status === "open" ||
            incident.status === "investigating") ? (
            <Button
              variant="default"
              size="sm"
              className="gap-2"
              disabled={updateStatusMutation.isPending}
              onClick={() => setConfirmResolveOpen(true)}
            >
              <CheckCircle2 className="h-4 w-4" />
              Çözüldü İşaretle
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="h-5 w-5 text-primary" />
              {incident.title}
            </CardTitle>
            <CardDescription className="font-mono text-xs">
              {incident.id}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={getIncidentSeverityVariant(incident.severity)}>
              {getIncidentSeverityLabel(incident.severity)}
            </Badge>
            <Badge variant={getIncidentStatusVariant(incident.status)}>
              {getIncidentStatusLabel(incident.status)}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">Açıklama</p>
            <p className="whitespace-pre-wrap text-sm">{incident.description}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Kaynak Servis</p>
              <p className="font-mono text-sm">{incident.sourceService}</p>
            </div>

            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Kaynak Türü</p>
              <p className="text-sm">{getIncidentSourceLabel(incident.source)}</p>
            </div>

            {incident.errorCode ? (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Hata Kodu</p>
                <p className="font-mono text-sm">{incident.errorCode}</p>
              </div>
            ) : null}

            {incident.alertName ? (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Alarm Adı</p>
                <p className="text-sm">{incident.alertName}</p>
              </div>
            ) : null}

            {incident.alertFingerprint ? (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Alarm Parmak İzi</p>
                <p className="font-mono text-xs">{incident.alertFingerprint}</p>
              </div>
            ) : null}

            {incident.alertStartsAt ? (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Alarm Başlangıcı</p>
                <p className="text-sm">
                  {formatIncidentDate(incident.alertStartsAt)}
                </p>
              </div>
            ) : null}
          </div>

          <div className="border-t pt-4">
            <p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Yaşam Döngüsü Zaman Çizelgesi
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Oluşturulma</p>
                <p className="text-sm font-medium">
                  {formatIncidentDate(incident.createdAt)}
                </p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Son Güncelleme</p>
                <p className="text-sm font-medium">
                  {formatIncidentDate(incident.updatedAt)}
                </p>
              </div>
              {incident.resolvedAt ? (
                <div className="rounded-md border p-3">
                  <p className="text-xs text-muted-foreground">Çözülme Zamanı</p>
                  <p className="text-sm font-medium">
                    {formatIncidentDate(incident.resolvedAt)}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={confirmResolveOpen}
        onOpenChange={(open) => {
          if (!updateStatusMutation.isPending) setConfirmResolveOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Olayı Çözüldü İşaretle</DialogTitle>
            <DialogDescription>
              Bu olay çözüldü olarak işaretlendiğinde tekrar açılamaz. Devam
              etmek istiyor musunuz?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmResolveOpen(false)}
              disabled={updateStatusMutation.isPending}
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              onClick={() => handleStatusChange("resolved")}
              disabled={updateStatusMutation.isPending}
            >
              {updateStatusMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Güncelleniyor...
                </>
              ) : (
                "Onayla"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
