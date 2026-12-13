"use client"

import { RefreshCw, ServerCrash } from "lucide-react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

export function AuthServiceUnavailable({
  message = "Kimlik doğrulama servisine şu anda ulaşılamıyor.",
}: {
  message?: string
}) {
  const router = useRouter()

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-panel" role="alert">
        <CardHeader className="flex flex-row items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-warning/15 text-warning">
            <ServerCrash className="size-5" aria-hidden="true" />
          </span>
          <CardTitle className="text-lg">Servis Geçici Olarak Erişilemiyor</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{message}</p>
        </CardContent>
        <CardFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.refresh()}
          >
            <RefreshCw className="size-4" data-icon="inline-start" />
            Tekrar Dene
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
