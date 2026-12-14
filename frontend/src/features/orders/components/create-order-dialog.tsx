"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { AlertCircle, Loader2, Plus } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { OrdersApiError } from "@/features/orders/api/orders-api"
import { useCreateOrder } from "@/features/orders/hooks/use-create-order"
import {
  COMMON_CURRENCIES,
  createOrderFormSchema,
  normalizeOrderAmount,
  type CreateOrderFormValues,
} from "@/features/orders/utils/create-order-form"

interface CreateOrderDialogProps {
  userId?: string
  onOrderCreated?: () => void
}

export function CreateOrderDialog({
  userId,
  onOrderCreated,
}: CreateOrderDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const createOrderMutation = useCreateOrder(userId)

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<CreateOrderFormValues>({
    resolver: zodResolver(createOrderFormSchema),
    defaultValues: {
      amount: "",
      currency: "TRY",
    },
  })

  const currencyValue = watch("currency")

  const handleOpenChange = (nextOpen: boolean) => {
    if (createOrderMutation.isPending) {
      return
    }
    setOpen(nextOpen)
    if (!nextOpen) {
      createOrderMutation.reset()
      reset({ amount: "", currency: "TRY" })
    }
  }

  const onSubmit = async (values: CreateOrderFormValues) => {
    if (createOrderMutation.isPending) {
      return
    }

    const totalAmount = normalizeOrderAmount(values.amount)
    if (totalAmount === null) {
      return
    }

    try {
      await createOrderMutation.mutateAsync({
        totalAmount,
        currency: values.currency,
      })
      onOrderCreated?.()
      reset({ amount: "", currency: "TRY" })
      setOpen(false)
      toast.success("Sipariş başarıyla oluşturuldu.")
    } catch (error) {
      if (error instanceof OrdersApiError && error.statusCode === 401) {
        setOpen(false)
        router.replace("/login")
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button">
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Yeni Sipariş
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Yeni Sipariş Oluştur</DialogTitle>
          <DialogDescription>
            Hesabınız için yeni bir sipariş kaydı oluşturun.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {createOrderMutation.isError ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {createOrderMutation.error instanceof Error
                  ? createOrderMutation.error.message
                  : "Sipariş oluşturulurken bir hata oluştu."}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="order-amount">Sipariş Tutarı</Label>
            <Input
              id="order-amount"
              type="text"
              inputMode="decimal"
              placeholder="Örn. 1250,50"
              disabled={createOrderMutation.isPending}
              aria-invalid={Boolean(errors.amount)}
              {...register("amount")}
            />
            {errors.amount ? (
              <p className="text-destructive text-xs" role="alert">
                {errors.amount.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="order-currency">Para Birimi</Label>
            <Select
              value={currencyValue}
              onValueChange={(value) => setValue("currency", value, { shouldValidate: true })}
              disabled={createOrderMutation.isPending}
            >
              <SelectTrigger id="order-currency" aria-label="Para Birimi">
                <SelectValue placeholder="Para birimi seçin" />
              </SelectTrigger>
              <SelectContent>
                {COMMON_CURRENCIES.map((currency) => (
                  <SelectItem key={currency} value={currency}>
                    {currency}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.currency ? (
              <p className="text-destructive text-xs" role="alert">
                {errors.currency.message}
              </p>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={createOrderMutation.isPending}
            >
              Vazgeç
            </Button>
            <Button type="submit" disabled={createOrderMutation.isPending}>
              {createOrderMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Oluşturuluyor...
                </>
              ) : (
                "Sipariş Oluştur"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
