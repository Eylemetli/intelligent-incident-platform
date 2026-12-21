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

---

## 3. Sunucu Taraflı Rota Koruması ve Oturum Doğrulama (Phase 2.4)

- **Oturum Doğrulama (`src/lib/server/session.ts`):**
  - `getServerSession()`, `incidentops_session` HttpOnly cookie'sini okur ve doğrudan `getProfileFromAuthService(token)` (`GET /auth/profile`) üzerinden doğrular; cookie varlığını tek başına oturum kanıtı saymaz ve JWT'yi istemciye sızdırmaz.
  - React `cache()` ile aynı sunucu render'ı içindeki mükerrer profil istekleri tekilleştirilir; istekler veya kullanıcılar arasında önbellek tutulmaz.
  - Üç durum ayırt edilir: `authenticated`, `unauthenticated` (cookie yok veya `401`) ve `unavailable` (`503`/ağ hatası). `unavailable` durumunda cookie silinmez ve `/login` yönlendirmesi yapılmaz; `AuthServiceUnavailable` bileşeni ("Tekrar Dene" düğmesiyle) gösterilir.
- **Korumalı Rotalar:**
  - `(dashboard)/layout.tsx` ve altındaki tüm 9 sayfa (`/dashboard`, `/services`, `/incidents`, `/automations`, `/notifications`, `/simulations`, `/monitoring`, `/orders`, `/payments`) sayfa sınırında `requireAuthenticatedSession()` çalıştırır. Böylece App Router istemci içi navigasyonunda layout yeniden kullanılsa bile her sayfa sunucuda korunur.
  - `/login` ve `/register` sayfaları doğrulanmış oturum varsa `/dashboard`'a yönlendirir; Auth Service erişilemezse yönlendirme döngüsü oluşturmaz.
  - Kök `/` rotası `authenticated` → `/dashboard`, `unauthenticated` → `/login`, `unavailable` → `AuthServiceUnavailable` döner.

---

## 4. RBAC İzin Matrisi ve Sahiplik (Ownership)

- **Kimlik Doğrulama vs Yetkilendirme:** `401` kimlik doğrulama eksikliğini/geçersizliğini, `403` yetersiz rol yetkisini, `503` Auth Service erişilemezliğini ifade eder.
- **İzin Matrisi (`src/lib/auth/permissions.ts`):**
  - `admin` ve `manager`: `incidents:view`, `incidents:create`, `incidents:update_status`, `orders:view_own`, `orders:create`, `orders:cancel_own`, `orders:confirm_own`, `payments:create_own`, `payments:process_own`.
  - `developer`: `incidents:view`, `orders:view_own`, `orders:create`, `orders:cancel_own`, `payments:create_own`.
  - Bilinmeyen roller (`customer` vb.) reddedilir.
- **Sahiplik Kısıtı:** Backend `order-service` ve `payment-service` üzerinde `admin` ve `manager` dahil tüm kullanıcılar yalnızca kendi sipariş ve ödemelerini görüntüleyebilir/onaylayabilir/işleyebilir (başkasının kaydı `404`). Frontend `PermissionGate` yalnızca sunum amaçlıdır; nihai yetki kararı backend'dedir.
- **Kalan Sınırlamalar:** BFF üzerinden gelen isteklerde backend `ThrottlerGuard` istemci IP'si yerine BFF IP'sini görebilir; backend'de JWT revocation yoktur.

---

## 5. Kullanıcı Profili ve Güvenli Çıkış (Phase 2.5)

- **Profil Veri Akışı:** `(dashboard)/layout.tsx` sunucu oturumundan yalnızca güvenli `{ id, email, role }` alanlarını `AppShell` → `AppSidebar` → `ProfileDropdown` bileşenine aktarır; JWT istemci bileşenlerine geçirilmez.
- **Rol Etiketleri:** `admin` → `Yönetici`, `manager` → `Operasyon Yöneticisi`, `developer` → `Geliştirici`. Ad soyad alanı backend'de bulunmadığı için e-posta yerel kısmından türetilen görünen ad ve baş harf avatarı kullanılır.
- **Çıkış Akışı (`useLogoutMutation`):** `DELETE /api/session` çağrılır → başarıda bekleyen TanStack Query istekleri `cancelQueries()` ile iptal edilip `queryClient.clear()` ile önbellek temizlenir → `window.location.replace("/login")` ile tam sayfa yönlendirmesi yapılarak eski App Router önbelleğinin korunması önlenir. `localStorage.clear()` kullanılmaz; `incidentops-theme` tema tercihi korunur.


## Order Management Architecture (Phase 3)

- **Özellik Modülü:** `src/features/orders/` (`api/orders-api.ts`, `hooks/use-orders.ts`, `hooks/use-order.ts`, `hooks/use-create-order.ts`, `hooks/use-confirm-order.ts`, `hooks/use-cancel-order.ts`, `components/orders-table.tsx`, `components/create-order-dialog.tsx`, `components/order-detail.tsx`, `components/order-actions.tsx`).
- **Önbellek İzolasyonu:** `orderKeys.list(userId)` ve `orderKeys.detail(userId, orderId)` kullanıcı kimliğine göre ayrıştırılır; çıkışta `queryClient.clear()` ile temizlenir.
