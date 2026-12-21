"use client"

import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { Loader2, Plus } from "lucide-react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { IncidentApiError } from "@/features/incidents/api/incidents-api"
import { useCreateIncident } from "@/features/incidents/hooks/use-incidents"
import {
  createIncidentRequestSchema,
  type CreateIncidentRequest,
  type IncidentSeverity,
} from "@/lib/incidents/schemas"

interface CreateIncidentDialogProps {
  userId: string
}

export function CreateIncidentDialog({ userId }: CreateIncidentDialogProps) {
  const [open, setOpen] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const createMutation = useCreateIncident(userId)

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateIncidentRequest>({
    resolver: zodResolver(createIncidentRequestSchema),
    defaultValues: {
      title: "",
      description: "",
      sourceService: "",
      severity: "medium",
      errorCode: "",
    },
  })

  const handleOpenChange = (nextOpen: boolean) => {
    if (createMutation.isPending) return
    setOpen(nextOpen)
    if (nextOpen) {
      setServerError(null)
    }
  }

  const onSubmit = async (values: CreateIncidentRequest) => {
    if (createMutation.isPending) return
    setServerError(null)

    try {
      await createMutation.mutateAsync({
        title: values.title.trim(),
        description: values.description.trim(),
        sourceService: values.sourceService.trim(),
        severity: values.severity,
        errorCode: values.errorCode?.trim() ? values.errorCode.trim() : undefined,
      })
      toast.success("Manuel olay kaydı oluşturuldu.")
      reset()
      setOpen(false)
    } catch (error) {
      const message =
        error instanceof IncidentApiError
          ? error.message
          : "Olay oluşturulurken bir hata oluştu."
      setServerError(message)
      toast.error(message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-2">
          <Plus className="h-4 w-4" />
          Yeni Olay Oluştur
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Manuel Olay Oluştur</DialogTitle>
          <DialogDescription>
            Operasyonel takip için yeni bir manuel olay kaydı oluşturun.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="incident-title">Başlık</Label>
            <Input
              id="incident-title"
              placeholder="Örn: Ödeme servisi yüksek gecikme"
              disabled={createMutation.isPending}
              {...register("title")}
            />
            {errors.title ? (
              <p className="text-xs text-destructive">{errors.title.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="incident-description">Açıklama</Label>
            <textarea
              id="incident-description"
              rows={3}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              placeholder="Gözlemlenen belirtiler ve etki..."
              disabled={createMutation.isPending}
              {...register("description")}
            />
            {errors.description ? (
              <p className="text-xs text-destructive">
                {errors.description.message}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="incident-source-service">Kaynak Servis</Label>
              <Input
                id="incident-source-service"
                placeholder="Örn: payment-service"
                disabled={createMutation.isPending}
                {...register("sourceService")}
              />
              {errors.sourceService ? (
                <p className="text-xs text-destructive">
                  {errors.sourceService.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="incident-severity">Önem Derecesi</Label>
              <Select
                defaultValue="medium"
                onValueChange={(value) =>
                  setValue("severity", value as IncidentSeverity)
                }
                disabled={createMutation.isPending}
              >
                <SelectTrigger id="incident-severity">
                  <SelectValue placeholder="Seçiniz" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Düşük</SelectItem>
                  <SelectItem value="medium">Orta</SelectItem>
                  <SelectItem value="high">Yüksek</SelectItem>
                  <SelectItem value="critical">Kritik</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="incident-error-code">Hata Kodu (Opsiyonel)</Label>
            <Input
              id="incident-error-code"
              placeholder="Örn: PAYMENT_TIMEOUT"
              disabled={createMutation.isPending}
              {...register("errorCode")}
            />
            {errors.errorCode ? (
              <p className="text-xs text-destructive">
                {errors.errorCode.message}
              </p>
            ) : null}
          </div>

          {serverError ? (
            <p className="text-sm text-destructive" role="alert">
              {serverError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={createMutation.isPending}
            >
              İptal
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Oluşturuluyor...
                </>
              ) : (
                "Olay Oluştur"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
