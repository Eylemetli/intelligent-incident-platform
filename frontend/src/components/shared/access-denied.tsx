import { ShieldAlert } from "lucide-react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export function AccessDenied({
  title = "Erişim Reddedildi",
  description = "Bu işlem veya sayfa için yeterli yetkiniz bulunmuyor.",
}: {
  title?: string
  description?: string
}) {
  return (
    <Card className="mx-auto max-w-lg shadow-panel" role="alert">
      <CardHeader className="flex flex-row items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive">
          <ShieldAlert className="size-5" aria-hidden="true" />
        </span>
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardContent>
    </Card>
  )
}
