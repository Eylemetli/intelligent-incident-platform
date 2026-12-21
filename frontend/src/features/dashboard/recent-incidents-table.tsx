"use client"

import Link from "next/link"
import { ArrowRight } from "lucide-react"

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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  formatIncidentDate,
  getIncidentSeverityLabel,
  getIncidentSeverityVariant,
  getIncidentStatusLabel,
  getIncidentStatusVariant,
} from "@/features/incidents/utils/format-incident"
import type { Incident } from "@/lib/incidents/schemas"

interface RecentIncidentsTableProps {
  incidents?: Incident[]
  isLoading?: boolean
}

export function RecentIncidentsTable({
  incidents = [],
  isLoading = false,
}: RecentIncidentsTableProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <CardTitle className="text-base">Son Olaylar</CardTitle>
          <CardDescription>
            En son oluşturulan 5 olay kaydı
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1">
          <Link href="/incidents">
            Tüm Olayları Gör
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Skeleton key={idx} className="h-10 w-full" />
            ))}
          </div>
        ) : incidents.length === 0 ? (
          <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
            Gösterilecek olay kaydı bulunmuyor.
          </div>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Olay Başlığı</TableHead>
                  <TableHead>Kaynak Servis</TableHead>
                  <TableHead>Önem</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead>Oluşturulma</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {incidents.map((incident) => (
                  <TableRow key={incident.id}>
                    <TableCell className="max-w-[260px] truncate font-medium">
                      <Link
                        href={`/incidents/${incident.id}`}
                        className="hover:text-primary hover:underline"
                      >
                        {incident.title}
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {incident.sourceService}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={getIncidentSeverityVariant(incident.severity)}
                      >
                        {getIncidentSeverityLabel(incident.severity)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={getIncidentStatusVariant(incident.status)}>
                        {getIncidentStatusLabel(incident.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatIncidentDate(incident.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
