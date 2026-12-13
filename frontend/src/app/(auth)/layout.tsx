import { Activity, BellRing, ShieldCheck } from "lucide-react"

import { ThemeToggle } from "@/components/layout/theme-toggle"
import { productIcon as ProductIcon, productName } from "@/types/navigation"

const highlights = [
  {
    icon: Activity,
    title: "Merkezi Olay Yönetimi",
    description: "Servis kesintilerini ve alarmları tek operasyon panelinden izleyin.",
  },
  {
    icon: ShieldCheck,
    title: "Rol Tabanlı Erişim",
    description: "Operasyon ve ödeme süreçlerini yetki sınırlarıyla güvenle yönetin.",
  },
  {
    icon: BellRing,
    title: "Kesintisiz Bildirim Akışı",
    description: "Çok kanallı bildirim kuyruğu ve durum takibi ile koordinasyonu koruyun.",
  },
] as const

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r border-border bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
            <ProductIcon className="size-4" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight">
            {productName}
          </span>
        </div>

        <div className="max-w-md space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium tracking-wider text-primary uppercase">
              Olay ve Operasyon Platformu
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Sistem kesintilerini kontrollü ve izlenebilir biçimde yönetin.
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              IncidentOps; servis sağlığı, olay yaşam döngüsü, sipariş ve ödeme
              akışlarını tek bir operasyon merkezinde birleştirir.
            </p>
          </div>

          <div className="space-y-3 border-t border-border pt-6">
            {highlights.map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-lg border border-border bg-card/60 p-3.5"
              >
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                  <item.icon className="size-4" aria-hidden="true" />
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">
                    {item.title}
                  </p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          {productName} · Kurumsal Olay Yönetim Altyapısı
        </p>
      </aside>

      <div className="relative flex min-h-svh flex-col px-4 py-6 sm:px-8">
        <header className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ProductIcon className="size-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              {productName}
            </span>
          </div>
          <ThemeToggle />
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 items-center justify-center py-8">
          {children}
        </main>
      </div>
    </div>
  )
}
