export interface AutomationWorkflow {
  id: string
  name: string
  fileName: string
  purpose: string
  triggerType: string
  stages: string[]
  relatedServices: string[]
  channels?: string[]
  interval?: string
}

export const VERIFIED_WORKFLOWS: readonly AutomationWorkflow[] = [
  {
    id: "alertmanager-webhook",
    name: "Alertmanager Webhook",
    fileName: "alertmanager-webhook.json",
    purpose:
      "Alertmanager tarafından gönderilen alarm webhook çağrılarını Incident Service dahili alarm ucuna aktarır.",
    triggerType: "Webhook (HTTP POST)",
    stages: [
      "Alertmanager webhook yükünü al",
      "Alarm alanlarını normalize et",
      "Incident Service POST /incidents/alerts ucuna ilet",
    ],
    relatedServices: ["Alertmanager (Planlanan)", "incident-service"],
  },
  {
    id: "notification-worker",
    name: "Notification Worker",
    fileName: "notification-worker.json",
    purpose:
      "Bekleyen bildirim teslimatlarını periyodik olarak sahiplenir, kilit süresini yeniler ve alt iş akışına iletir.",
    triggerType: "Zamanlanmış Tetikleyici (Schedule)",
    interval: "Her 10 saniyede bir (secondsInterval: 10)",
    stages: [
      "POST /notifications/internal/claim ile teslimatları al",
      "POST /notifications/internal/:id/renew ile kilit yenile",
      "Notifications alt iş akışını çağır",
      "PATCH /notifications/internal/:id/sent veya /failed ile sonucu kaydet",
    ],
    relatedServices: ["incident-service"],
    channels: ["E-posta", "Telegram"],
  },
  {
    id: "notifications-subworkflow",
    name: "Notifications",
    fileName: "notifications.json",
    purpose:
      "Gelen bildirim teslimatını kanal türüne göre Telegram veya E-posta sağlayıcısına yönlendirir.",
    triggerType: "Alt İş Akışı Çağrısı (Execute Workflow)",
    stages: [
      "Kanal türünü (email / telegram) kontrol et",
      "Telegram Bot API veya E-posta düğümü ile gönderimi dene",
      "Başarı veya hata bilgisini Notification Worker'a döndür",
    ],
    relatedServices: ["Telegram", "E-posta"],
    channels: ["E-posta", "Telegram"],
  },
]

export const MONITORING_FLOW_STEPS = [
  "Prometheus (Planlanan)",
  "Alertmanager (Planlanan)",
  "n8n Webhook",
  "Incident Service",
  "Notification Delivery Kayıtları",
] as const

export const NOTIFICATION_FLOW_STEPS = [
  "Notification Worker",
  "Teslimatı Sahiplen (Claim)",
  "Kilidi Yenile (Renew Lease)",
  "Notifications Alt İş Akışı",
  "Telegram veya E-posta",
  "Sonucu Kaydet (Sent / Failed)",
] as const
