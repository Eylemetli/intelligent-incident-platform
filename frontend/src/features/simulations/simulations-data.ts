export type ScenarioAvailability =
  | "app_available"
  | "manual_dev_test"
  | "planned"

export interface SimulationScenario {
  id: string
  title: string
  description: string
  targetService: string
  prerequisites: string
  expectedBehavior: string
  availability: ScenarioAvailability
  href?: string
  actionLabel?: string
  guideSteps?: string[]
  notice?: string
}

export const SUPPORTED_SCENARIOS: readonly SimulationScenario[] = [
  {
    id: "payment-failure",
    title: "Senaryo A: Ödeme İşleme Hatası",
    description:
      "Mevcut ödeme yönetimi akışı üzerinden kontrollü başarısız ödeme simülasyonu.",
    targetService: "payment-service → order-service → incident-service",
    prerequisites:
      "Onaylanmış (confirmed) bir sipariş ve bekleyen (pending) bir ödeme kaydı.",
    expectedBehavior:
      "Ödeme 'failed' durumuna geçer, sipariş rezervasyonu serbest bırakılır ve Transactional Outbox üzerinden uygulama olayı (application incident) oluşturulabilir.",
    availability: "app_available",
    href: "/payments",
    actionLabel: "Ödemeler Sayfasına Git",
    notice:
      "Uygulama kaynaklı olaylar varsayılan olarak bildirim teslimatı oluşturmaz; bildirimler çözüm aşamasında veya izleme alarmlarıyla tetiklenir.",
  },
  {
    id: "service-unavailability",
    title: "Senaryo B: Servis Erişilemezliği",
    description:
      "Geliştirme ortamında bir mikroservis durdurulduğunda sağlık izleme davranışının gözlemlenmesi.",
    targetService: "auth-service / order-service / payment-service / incident-service",
    prerequisites: "Yerel geliştirme ortamında çalışan mikroservisler.",
    expectedBehavior:
      "GET /api/services/health durdurulan servisi 'Erişilemiyor' olarak işaretler, diğer servisler 'Sağlıklı' kalır.",
    availability: "manual_dev_test",
    href: "/services",
    actionLabel: "Servis Sağlığına Git",
    guideSteps: [
      "Yerel geliştirme terminalinde hedef mikroservislerden birini durdurun (Ctrl+C).",
      "Servis Sağlığı (/services) sayfasında Yenile butonuna basın veya 15 sn bekleyin.",
      "Durdurulan servisin 'Erişilemiyor' durumuna geçtiğini gözlemleyin ve servisi tekrar başlatın.",
    ],
    notice:
      "Tarayıcı üzerinden servis durdurma/başlatma komutu çalıştırılmaz; sağlık yoklaması otomatik olay oluşturmaz.",
  },
  {
    id: "monitoring-alert",
    title: "Senaryo C: Simüle Edilmiş İzleme Alarmı",
    description:
      "Incident Service dahili alarm ucu üzerinden simüle edilmiş izleme olayı ve bildirim kaydı üretimi.",
    targetService: "incident-service (POST /incidents/alerts)",
    prerequisites:
      "Yerel geliştirme ortamında çalışan incident-service ve Postman.",
    expectedBehavior:
      "Doğrulanmış X-Service-Key ile gönderilen 'firing' alarmı monitoring kaynaklı olay oluşturur ve önem derecesine göre email/telegram bildirim kayıtları üretir.",
    availability: "manual_dev_test",
    href: "/notifications",
    actionLabel: "Bildirim Geçmişine Git",
    guideSteps: [
      "Postman'de POST http://localhost:3004/incidents/alerts isteği hazırlayın.",
      "X-Service-Key başlığına yerel incident-service .env dosyasındaki INTERNAL_SERVICE_KEY değerini ekleyin.",
      "severity: 'high' ve status: 'firing' gövdesiyle isteği gönderin; /incidents ve /notifications sayfalarından sonucu doğrulayın.",
    ],
    notice:
      "Bu işlem simüle edilmiş bir izleme alarmıdır; gerçek altyapı arızası değildir. Dahili servis anahtarı tarayıcıya aktarılmaz.",
  },
]

export const PLANNED_SCENARIOS: readonly SimulationScenario[] = [
  {
    id: "high-cpu",
    title: "Yüksek CPU Kullanımı",
    description: "Prometheus/Alertmanager üzerinden CPU eşik aşımı alarmı.",
    targetService: "Kubernetes / Prometheus",
    prerequisites: "Kubernetes ve Prometheus entegrasyonu (Planlanan).",
    expectedBehavior: "Otomatik yüksek öncelikli izleme olayı tetiklenir.",
    availability: "planned",
  },
  {
    id: "high-memory",
    title: "Yüksek Bellek Kullanımı",
    description: "OOMKill öncesi bellek baskısı alarm senaryosu.",
    targetService: "Kubernetes / Prometheus",
    prerequisites: "Kubernetes ve Prometheus entegrasyonu (Planlanan).",
    expectedBehavior: "Bellek alarmı ile olay ve bildirim akışı başlatılır.",
    availability: "planned",
  },
  {
    id: "pod-failure",
    title: "Pod Hatası (CrashLoopBackOff)",
    description: "Pod yeniden başlatma döngüsü tespiti.",
    targetService: "Kubernetes",
    prerequisites: "Kubernetes küme entegrasyonu (Planlanan).",
    expectedBehavior: "Pod durum değişikliği izleme olayı olarak kaydedilir.",
    availability: "planned",
  },
  {
    id: "k8s-self-healing",
    title: "Kubernetes Self-Healing",
    description: "Sağlık kontrolü başarısız podların otomatik yenilenmesi.",
    targetService: "Kubernetes",
    prerequisites: "Kubernetes küme entegrasyonu (Planlanan).",
    expectedBehavior: "Pod yeniden oluşturulur ve olay çözüldü olarak işaretlenir.",
    availability: "planned",
  },
  {
    id: "automated-remediation",
    title: "Otomatik İyileştirme (Remediation)",
    description: "n8n üzerinden tanımlı kurtarma aksiyonlarının tetiklenmesi.",
    targetService: "n8n / Kubernetes",
    prerequisites: "Canlı n8n ve Kubernetes entegrasyonu (Planlanan).",
    expectedBehavior: "Onaylı runbook adımları otomatik çalıştırılır.",
    availability: "planned",
  },
]
