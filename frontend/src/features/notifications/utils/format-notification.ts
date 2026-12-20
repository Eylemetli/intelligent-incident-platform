import type {
  NotificationChannel,
  NotificationDelivery,
  NotificationEventType,
  NotificationStatus,
} from "@/lib/notifications/schemas"

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  email: "E-posta",
  telegram: "Telegram",
}

export const NOTIFICATION_STATUS_LABELS: Record<NotificationStatus, string> = {
  pending: "Bekliyor",
  processing: "İşleniyor",
  sent: "Gönderildi",
  failed: "Başarısız",
}

export const NOTIFICATION_EVENT_LABELS: Record<NotificationEventType, string> = {
  opened: "Olay Açıldı",
  resolved: "Olay Çözüldü",
}

export function getNotificationChannelLabel(channel: NotificationChannel): string {
  return NOTIFICATION_CHANNEL_LABELS[channel]
}

export function getNotificationStatusLabel(status: NotificationStatus): string {
  return NOTIFICATION_STATUS_LABELS[status]
}

export function getNotificationEventLabel(
  eventType: NotificationEventType
): string {
  return NOTIFICATION_EVENT_LABELS[eventType]
}

export function getNotificationStatusVariant(
  status: NotificationStatus
): "default" | "secondary" | "destructive" | "outline" {
  switch (status) {
    case "sent":
      return "default"
    case "pending":
    case "processing":
      return "secondary"
    case "failed":
      return "destructive"
  }
}

export interface NotificationSummary {
  total: number
  sent: number
  pending: number
  processing: number
  failed: number
}

export function calculateNotificationSummary(
  notifications: readonly NotificationDelivery[]
): NotificationSummary {
  let sent = 0
  let pending = 0
  let processing = 0
  let failed = 0

  for (const item of notifications) {
    if (item.status === "sent") sent += 1
    else if (item.status === "pending") pending += 1
    else if (item.status === "processing") processing += 1
    else if (item.status === "failed") failed += 1
  }

  return {
    total: notifications.length,
    sent,
    pending,
    processing,
    failed,
  }
}

export function formatNotificationDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}
