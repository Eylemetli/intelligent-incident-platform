import {
  Activity,
  Bell,
  CreditCard,
  FlaskConical,
  LayoutDashboard,
  type LucideIcon,
  Radar,
  Server,
  ShoppingBag,
  Siren,
  Workflow,
} from "lucide-react"

export type NavItem = {
  title: string
  href: string
  description: string
  pendingDescription: string
  icon: LucideIcon
}

export type NavGroup = {
  label: string
  items: NavItem[]
}

export const navigationGroups: NavGroup[] = [
  {
    label: "GENEL BAKIŞ",
    items: [
      {
        title: "Kontrol Paneli",
        href: "/dashboard",
        description: "Operasyon özeti",
        pendingDescription:
          "Kontrol paneli sonraki aşamada hazırlanacak.",
        icon: LayoutDashboard,
      },
      {
        title: "Servisler",
        href: "/services",
        description: "İzlenen servisler",
        pendingDescription: "Servis ekranı sonraki aşamada hazırlanacak.",
        icon: Server,
      },
      {
        title: "Olay Yönetimi",
        href: "/incidents",
        description: "Açık ve kapanmış olaylar",
        pendingDescription:
          "Olay yönetimi sonraki aşamada hazırlanacak.",
        icon: Siren,
      },
    ],
  },
  {
    label: "OTOMASYON",
    items: [
      {
        title: "Otomasyonlar",
        href: "/automations",
        description: "Olay otomasyonları",
        pendingDescription:
          "Otomasyon ekranı sonraki aşamada hazırlanacak.",
        icon: Workflow,
      },
      {
        title: "Bildirimler",
        href: "/notifications",
        description: "Bildirim kayıtları",
        pendingDescription:
          "Bildirim ekranı sonraki aşamada hazırlanacak.",
        icon: Bell,
      },
      {
        title: "Simülasyon Merkezi",
        href: "/simulations",
        description: "Arıza simülasyonları",
        pendingDescription:
          "Simülasyon merkezi sonraki aşamada hazırlanacak.",
        icon: FlaskConical,
      },
      {
        title: "Sistem İzleme",
        href: "/monitoring",
        description: "Sistem metrikleri",
        pendingDescription:
          "Sistem izleme sonraki aşamada hazırlanacak.",
        icon: Activity,
      },
    ],
  },
  {
    label: "DEMO UYGULAMASI",
    items: [
      {
        title: "Siparişler",
        href: "/orders",
        description: "Demo siparişleri",
        pendingDescription: "Sipariş ekranı sonraki aşamada hazırlanacak.",
        icon: ShoppingBag,
      },
      {
        title: "Ödemeler",
        href: "/payments",
        description: "Demo ödemeleri",
        pendingDescription: "Ödeme ekranı sonraki aşamada hazırlanacak.",
        icon: CreditCard,
      },
    ],
  },
]

export function getNavItem(href: string): NavItem {
  const item = navigationGroups
    .flatMap((group) => group.items)
    .find((entry) => entry.href === href)

  if (!item) {
    throw new Error(`Unknown navigation href: ${href}`)
  }

  return item
}

export function findNavContext(pathname: string) {
  for (const group of navigationGroups) {
    const item = group.items.find((entry) => entry.href === pathname)

    if (item) {
      return { group, item }
    }
  }

  return undefined
}

export const productName = "IncidentOps"
export const productIcon = Radar
