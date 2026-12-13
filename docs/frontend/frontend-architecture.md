# Frontend Mimarisi

**Uygulama:** IncidentOps (`frontend/`)  
**Yığın:** Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query, Recharts, Vitest, Playwright

---

## 1. Dizin Yapısı

- `src/app/` — App Router kök düzeni (`layout.tsx`, `globals.css`, `page.tsx`) ve `(dashboard)` rota grubu:
  - `/dashboard` (kök `/` geçici olarak `/dashboard`'a yönlendirir)
  - `/services`, `/incidents`, `/automations`, `/notifications`, `/simulations`, `/monitoring`, `/orders`, `/payments`
- `src/providers/app-providers.tsx` — `ThemeProvider` (`next-themes`, `storageKey="incidentops-theme"`), `QueryClientProvider` (`retry: false`, `refetchOnWindowFocus: false`) ve `TooltipProvider`.
- `src/components/layout/` — Uygulama kabuğu:
  - `AppShell` (`app-shell.tsx`): `SidebarProvider`, `AppSidebar`, `SidebarInset`, `AppHeader` ve ana içerik alanı.
  - `AppSidebar` (`app-sidebar.tsx`): Üç navigasyon grubu (`Operasyon`, `Otomasyon ve İzleme`, `İşlemler`) ve alt kısımda kimlik bilgisi alanı ("Oturum yok").
  - `AppHeader` (`app-header.tsx`): `SidebarTrigger`, aktif sayfa başlığı ve `ThemeToggle`.
  - `ThemeToggle` (`theme-toggle.tsx`): `useSyncExternalStore` ile hydration-safe tema geçişi.
- `src/components/shared/preparation-page.tsx` — Phase 1'de henüz API bağlantısı yapılmamış alt sayfalar için ortak hazırlık ekranı.
- `src/components/ui/` — shadcn/ui tabanlı temel bileşenler (`sidebar`, `card`, `table`, `badge`, `button`, `sheet`, `tooltip`, vb.).
- `src/features/dashboard/` — Kontrol Paneli bileşenleri (`DashboardOverview`, `SummaryCard`, `ServiceHealthCard`, `IncidentTrendChart`, `SeverityDistributionChart`, `ChartDesignPreview`, `RecentIncidentsTable`, `incident-badges.tsx`, `types.ts`).
- `src/hooks/use-mobile.ts` — `useSyncExternalStore` tabanlı mobil kırılım (`768px`) kancası.
- `src/types/navigation.ts` — `navigationGroups`, `productName` ve `productIcon` tanımları.

---

## 2. Veri ve Entegrasyon Sınırları (Phase 1)

- Phase 1.4 itibarıyla BFF, authentication ve canlı backend API çağrıları henüz bağlı değildir.
- Dashboard bileşenleri (`SummaryCard`, `ServiceHealthCard`, `RecentIncidentsTable`) veri gelmediğinde boş/bekleme durumlarını ("Olay verileri henüz alınmadı.", "Bilinmiyor") gösterir.
- `ChartDesignPreview` bileşeni yalnızca grafik tasarım önizlemesi sunar ve gerçek API entegrasyonu aşamasında kaldırılacaktır.
- Entegrasyon kararları ve endpoint eşlemeleri `docs/frontend/integration-plan.md` ve `docs/frontend/api-contracts.md` dosyalarında belgelenmiştir.
