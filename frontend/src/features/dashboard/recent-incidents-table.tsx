import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

import { SeverityBadge, StatusBadge } from "./incident-badges"
import type { IncidentRow } from "./types"

const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeStyle: "short",
})

export function RecentIncidentsTable({
  incidents,
}: {
  incidents?: IncidentRow[]
}) {
  const rows = incidents ?? []

  return (
    <Card className="min-w-0 shadow-panel">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Son Olaylar</CardTitle>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/incidents">
              Tüm Olayları Gör
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Olay</TableHead>
              <TableHead>Kaynak Servis</TableHead>
              <TableHead>Önem Derecesi</TableHead>
              <TableHead>Durum</TableHead>
              <TableHead className="pr-4">Oluşturulma Zamanı</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {incidents === undefined ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="px-4 py-10 text-center whitespace-normal text-muted-foreground"
                >
                  Olay verileri henüz alınmadı.
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="px-4 py-10 text-center whitespace-normal text-muted-foreground"
                >
                  Gösterilecek olay bulunmuyor.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((incident) => (
                <TableRow key={incident.id}>
                  <TableCell className="max-w-64 truncate pl-4 font-medium whitespace-normal">
                    {incident.title}
                  </TableCell>
                  <TableCell>{incident.sourceService}</TableCell>
                  <TableCell>
                    <SeverityBadge severity={incident.severity} />
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={incident.status} />
                  </TableCell>
                  <TableCell className="pr-4 text-muted-foreground">
                    {dateFormatter.format(new Date(incident.createdAt))}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
