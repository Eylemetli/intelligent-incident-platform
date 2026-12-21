# Frontend entegrasyon planı

Bu plan `docs/frontend/api-contracts.md` içindeki sözleşmeye ve mevcut sayfa iskeletine dayanır. Bu aşamada authentication, BFF veya API çağrısı yazılmaz. Backend yetkileri genişletilmez. Public register'a rol alanı eklenmez.

## Kimlik ve BFF

Backend access token'ı JSON gövdede döner. CORS `credentials: false` olduğu için tarayıcı, API'ye cookie taşıyacak şekilde doğrudan bağlanmaz.

Sonraki authentication aşamasında Next.js BFF kullanılır:

1. `POST /api/session` sunucuda Auth Service `POST /auth/login` çağırır.
2. Dönen `accessToken` HttpOnly, `Secure` (production), `SameSite=Lax` cookie'ye yazılır. Süre, yanıttaki `expiresIn` ile sınırlanır. Token JavaScript'ten okunmaz.
3. Sayfa ve Server Action çağrıları aynı origin BFF üzerinden gider. BFF, cookie'deki token'ı `Authorization: Bearer` olarak ilgili servise ekler.
4. `GET /api/session` profil için Auth Service `GET /auth/profile` çağırır. `401` cookie'yi siler.
5. `DELETE /api/session` cookie'yi siler. Backend'de iptal endpoint'i yoktur; sunucu tarafı revocation yoktur.
6. Internal yüzey altı endpoint'tir: `POST /incidents/internal`, `POST /incidents/alerts` ve bildirim tarafında `claim`, `renew`, `sent`, `failed`. Kullanıcı BFF'si bunları çağırmaz.

Register da BFF arkasında kalır. Başarılı register oturum açmaz; kullanıcı login olur. Register her zaman `developer` üretir. `CreateUserDto` rol kabul etmez.

`GET /auth/profile` gövdesindeki `user`, JWT payload'ıdır: `sub`, `email`, `role` ve süre alanları. Ad alanı yoktur. Kullanıcı adı bu yanıttan türetilmez ve sahte profil bilgisi gösterilmez. Oturum yokken kenar çubuğu "Oturum yok" der.

Admin ve manager demo hesapları public API ile üretilmez. Geliştirme ortamı için `backend/auth-service` içinde açık CLI komutu (`pnpm seed:demo`) kullanılır:

- **Demo e-postaları:** `admin.demo@example.com` (`admin`) ve `manager.demo@example.com` (`manager`).
- **Gerekli ortam değişkenleri:** `ALLOW_DEMO_SEED=true`, `DEMO_ADMIN_PASSWORD`, `DEMO_MANAGER_PASSWORD` (8–128 karakter; `NODE_ENV=production` iken `ALLOW_DEMO_SEED=true` olsa bile reddedilir).
- **PowerShell ile güvenli yerel çalıştırma (`backend/auth-service` dizininde):**
  ```powershell
  $env:NODE_ENV="development"
  $env:ALLOW_DEMO_SEED="true"
  $env:DEMO_ADMIN_PASSWORD="<en-az-8-karakter>"
  $env:DEMO_MANAGER_PASSWORD="<en-az-8-karakter>"
  pnpm seed:demo
  ```
- **Rol doğrulama:** Hesaplarla login olduktan sonra `GET /api/session` veya `GET /auth/profile` yanıtındaki `user.role` alanı ile doğrulanır. Seed idempotenttir; mevcut eşleşen hesapları şifre değiştirmeden atlar, rol çakışmasında hata verir.

Frontend rolü menüyü gizlemek için kullanabilir. Asıl ret backend `403` ve ownership `404` yanıtlarıdır. UI, bu yanıtları başarıya çevirmez.

Önerilen görünürlük, mevcut guard'larla aynıdır:

- Olay listesi ve detay: üç rol.
- Olay oluşturma ve durum değiştirme: `admin`, `manager`.
- Sipariş okuma, oluşturma ve iptal: üç rol, yalnız kendi satırları.
- Sipariş onayı ve ödeme işleme: `admin`, `manager`, ve yine yalnız kendi satırları.
- Ödeme oluşturma: üç rol, onaylı ve kendine ait sipariş.

## Sayfa eşlemesi

| Sayfa | Endpoint'ler | Sınıf |
| --- | --- | --- |
| Kontrol Paneli | `GET /incidents`. Servis ulaşılabilirliği için dört `GET /health/ready`. | Kısmen geliştirilebilir |
| Servisler | Dört servisin `GET /health/live` ve `GET /health/ready` | Kısmen geliştirilebilir |
| Olay Yönetimi | `GET /incidents`, `GET /incidents/:id`, `POST /incidents`, `PATCH /incidents/:id/status` | Mevcut API ile geliştirilebilir |
| Siparişler | `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/cancel`, `PATCH /orders/:id/confirm` | Mevcut API ile geliştirilebilir |
| Ödemeler | `POST /payments`, `PATCH /payments/:id/process`. Liste ve detay ödeme entegrasyonunda, ownership korunarak eklenecek. | Yeni backend endpoint'i gerektirir |
| Otomasyonlar | HTTP geçmişi yok. n8n dışarıda. | n8n aşamasını beklemelidir |
| Bildirimler | Kullanıcı listesi yok. Internal claim geçmiş değildir. Rol kontrollü salt okunur endpoint geliştirilecek. | Yeni backend endpoint'i gerektirir |
| Simülasyon Merkezi | Senaryo endpoint'i henüz yok. Kapsamda kalır. | Kubernetes, Prometheus ve n8n aşamasında kontrollü senaryolar eklenecek |
| Sistem İzleme | `GET /metrics` Prometheus metnidir, kimliksizdir. Grafik ve alarm için Grafana/Prometheus gerekir. | Prometheus, Grafana ve Kubernetes aşamasını beklemelidir |

### Kontrol Paneli hesabı

`GET /incidents` sayfasızdır ve `createdAt` azalan tam diziyi döner. Şunlar bu tam diziden hesaplanabilir; ilk sayfa diye bir dilim yoktur:

- Açık olay: `status` değeri `open` veya `investigating` olan kayıtlar. `resolved` bu sayıya girmez.
- Kritik olay: `severity === "critical"` ve `status !== "resolved"`.
- Çözülen olay: `status === "resolved"`.
- Önem dağılımı: dört enum için tam dizi sayımı.
- Son olaylar: dizinin başı. Ayrı bir endpoint gerekmez.
- Olay yoğunluğu: `createdAt` gün kovaları. Tarih aralığı parametresi yoktur; grafik seçilen pencereyi istemcide süzer. Pencere dışını sunucu kırpmaz.

Aktif servis sayısı olay listesinden çıkmaz. Dört health ready sonucu ulaşılabilir servisi sayabilir. `degraded` karşılığı yoktur. Ready başarısı `Çalışıyor`, ağ veya `5xx` `Erişilemiyor`, çağrı yapılmadıysa `Bilinmiyor` olarak eşlenir. `Kısmen Çalışıyor` uydurulmaz.

Ayrı dashboard istatistik endpoint'i önermiyorum. Tam liste büyürse o zaman sayfalama ile birlikte bir özet endpoint'i değerlendirilir. Sayfalı bir listeden toplam üretmek bu API'de mümkün değildir çünkü sayfa yoktur; ileride sayfa eklenirse toplamlar sayfa öğesinden hesaplanmaz.

### Ödemeler

Kullanıcı kendi ödemesini listeleyemez ve id ile okuyamaz. Oluşturma ve, admin veya manager ise, kendi bekleyen ödemesini işleme mevcuttur. Tablo bu iki çağrıyla doldurulamaz.

Ödeme entegrasyonunda `GET /payments` ve `GET /payments/:id` eklenecek. İkisi de siparişlerdeki gibi ownership korur: başka kullanıcının kaydı listede görünmez ve detayda `404` olur.

`payments.service.ts` içindeki `process`, başarılı sonuçta sipariş durumunu `paid` yapmaz. Sipariş `confirmed` kalır. Bu, mevcut bir iş kuralı eksikliğidir. Sipariş ve ödeme entegrasyonu aşamasında giderilecek. Bu aşamada backend değiştirilmez.

`PATCH /payments/:id/process` bir senaryo kataloğu değildir. Simülasyon Merkezi kapsam dışına alınmaz. Kontrollü senaryolar Kubernetes, Prometheus ve n8n aşamalarında eklenir.

Grafik tasarım önizlemesi (`ChartDesignPreview`, "Örnek veri") operasyon verisi değildir. Gerçek API entegrasyonunda kaldırılır.

## Eksik yetenekler

Mevcut olanlar ayrıca endpoint istemez: olay listesi, olay detayı, olay oluşturma, durum güncelleme, sipariş CRUD benzeri mevcut beş route, ödeme oluşturma, ödeme işleme, health, profil ve login.

| Yetenek | Kaynak kod | Karar | Öncelik |
| --- | --- | --- | --- |
| Ödeme listeleme | Yok | Ödeme entegrasyonunda `GET /payments`. Yalnız sahip olunan kayıtlar. | P0 |
| Ödeme detayı | Yok | Aynı aşamada `GET /payments/:id`. Başka kullanıcının kaydı `404`. | P0 |
| Dashboard istatistik endpoint'i | Yok | Tam `GET /incidents` yeterli. Yeni endpoint yok. | Gerekmez |
| Olay yoğunluğu, önem dağılımı, son olaylar | Liste var, agregasyon yok | İstemci tam diziden hesaplar. | Gerekmez |
| Incident filtre ve sayfalama | Yok | İlk olay ekranı tam liste ile yapılır. Hacim büyürse eklenir. | P2 |
| Bildirim geçmişi | Yalnızca internal worker | Rol kontrollü salt okunur endpoint geliştirilecek. Internal claim çağrılmaz. | P1 |
| Siparişi `paid` yapma | Başarılı ödeme siparişi güncellemez | Sipariş ve ödeme entegrasyonunda giderilecek iş kuralı eksikliği. | P0, o aşamada |
| Otomasyon geçmişi | Yok | n8n çalıştırması bu deponun HTTP API'sinde değil. | P2, n8n ile |
| Servis sağlık durumu | `GET /health/live`, `GET /health/ready` | Dört durumun `degraded` değeri yok. Yeni health API'si gerekmez. | Gerekmez |
| Simülasyon senaryoları | Yok | Kapsamda kalır. Kubernetes, Prometheus ve n8n aşamalarında kontrollü senaryolar eklenir. | P2, altyapı ile |

Ödeme sayfasının tablosu `GET /payments` ve `GET /payments/:id` yazılmadan bağlanmaz. Başarılı ödemenin siparişi `paid` yapmaması da aynı entegrasyon aşamasının iş kuralıdır.

## Frontend yetki uygulaması

Route düzeyi:

- Oturum cookie'si yoksa operasyon sayfaları login'e gider. Bu yönlendirme authentication aşamasında yazılır. Kök `/` bugün dashboard'a gider; o geçici davranış o aşamada kalkar.
- Üç rol de aynı sayfa iskeletini görür. Ayrı admin uygulaması yoktur.

Eylem düzeyi:

- Developer için olay oluşturma, durum değiştirme, sipariş onayı ve ödeme işleme kontrolleri kapalıdır.
- Admin ve manager kontrolleri açıktır; backend yine de başka kullanıcının sipariş veya ödemesini `404` ile reddeder. Arayüz bu `404`'ü "bulunamadı" olarak gösterir, yetki varmış gibi tekrar denemez.
- Register ve login formları rol seçtirmez.

## Güvenlik notları

- Access token tarayıcı belleğine veya `localStorage`'a yazılmaz.
- `GET /metrics` kimliksizdir. BFF onu kullanıcı özelliği yapmaz.
- Health endpoint'leri kimliksizdir. Durum kartı için yeterlidir; sır içermez.
- Rate limit yalnız auth service üzerindedir, bellek içidir ve login ile register dışındaki route'larda yoktur.
- JWT iptali yoktur. Cookie silmek yerel oturumu kapatır, süre dolana kadar token geçerliliğini kaldırmaz.
- Sipariş onayı ve ödeme işleme admin için bile ownership ister. Arayüz "tüm kullanıcıların siparişini yönet" göstermez.
- Olay listesi üç rol için ortaktır. Developer başka kullanıcıların olaylarını görür. Bu controller'da bilinçli roldür; daraltma önerilmez.

## Sonraki sıra

1. HttpOnly BFF session, login, register, çıkış ve route koruması. Demo admin ve manager, public register dışında hazırlanır.
2. Olay Yönetimi ve Siparişler, mevcut endpoint'lerle.
3. Kontrol Paneli: tam olay listesinden kart, grafik ve son olaylar; servis kartları health ready ile. Örnek veri önizlemesi kalkar.
4. Servisler sayfası, aynı health çağrılarıyla.
5. Ödeme entegrasyonu: ownership koruyan `GET /payments` ve `GET /payments/:id`, ardından oluşturma ve işleme. Aynı aşamada başarılı ödeme siparişi `paid` yapar. Grafik tasarım önizlemesi, kontrol paneli gerçek veriye bağlanırken kaldırılır.
6. Bildirim geçmişi için rol kontrollü salt okunur endpoint ve Bildirimler sayfası.
7. Otomasyon geçmişi, kontrollü simülasyon senaryoları ve sistem izleme grafikleri Kubernetes, Prometheus, Grafana ve n8n aşamasında.


## Phase 2.7 — Real Backend Authentication Integration Tests

- **Mimari:** `frontend/playwright.real.config.ts` ve `frontend/e2e-real/run-real-e2e.mjs` üzerinden gerçek Next.js (`127.0.0.1:3002`), gerçek NestJS Auth Service (`127.0.0.1:3101`) ve izole PostgreSQL test veritabanı (`iip_test_auth_e2e_<timestamp>`) orkestre edilir.
- **Mock vs Real Farkı:** Varsayılan `pnpm exec playwright test` komutu `e2e/mock-auth-server.mjs` (port `3199`) ile çalışır; `pnpm test:e2e:real` ise gerçek Auth Service, TypeORM migration'ları ve `seedDemoAccounts()` ile izole test veritabanı kullanır.
- **Ön Koşullar:** PostgreSQL (`127.0.0.1:5432`) çalışıyor olmalı, `backend/auth-service` derlenmiş (`pnpm build`) olmalı ve `DB_PASSWORD` ortam değişkeni (veya `backend/auth-service/.env`) ayarlanmış olmalıdır.
- **PowerShell Çalıştırma Komutu:**
  ```powershell
  Push-Location frontend
  $env:DB_PASSWORD = "<postgres-password>"
  pnpm test:e2e:real
  ```
- **Temizlik:** Test sonunda yalnızca o çalıştırmada oluşturulan `iip_test_auth_e2e_<timestamp>` veritabanı ve test sürecine ait Next.js / Auth Service süreçleri sonlandırılır; geliştirme veritabanına dokunulmaz.


## Phase 3.1 — Order Service BFF Infrastructure

- **Ortam Değişkeni:** `ORDER_SERVICE_URL=http://localhost:3002` (yalnızca sunucu tarafında okunur, `NEXT_PUBLIC_*` olarak dışa açılmaz).
- **BFF Rotaları:**
  - `GET /api/orders` → `GET /orders`
  - `POST /api/orders` → `POST /orders` (`totalAmount` ve opsiyonel `currency`, `.strict()`)
  - `GET /api/orders/[id]` → `GET /orders/:id` (UUID doğrulamalı)
  - `PATCH /api/orders/[id]/confirm` → `PATCH /orders/:id/confirm` (`admin` ve `manager`, yalnızca kendi siparişi)
  - `PATCH /api/orders/[id]/cancel` → `PATCH /orders/:id/cancel` (`admin`, `manager`, `developer`, yalnızca kendi siparişi)
- **Güvenlik:** Tüm mutasyonlar `validateSameOrigin` ile korunur; `POST /api/orders` `application/json` içerik türü ve strict Zod şeması ile doğrulanır; `Cache-Control: no-store` uygulanır; Order Service erişilemediğinde (`503`) mevcut oturum cookie'si silinmez.


## Phase 3.2 — Order Listing UI and Real API Integration

- **İstemci API ve Sorgu Mimarisi:** `src/features/orders/api/orders-api.ts` (`/api/orders` üzerinden `bffClient` ve `orderListSchema` doğrulaması) ve `src/features/orders/hooks/use-orders.ts` (`useOrders(userId)`, kullanıcıya özel `orderKeys.list(userId)` anahtarı).
- **Tablo Özellikleri:** `@tanstack/react-table` ile `Sipariş No`, `Tutar` (`Intl.NumberFormat("tr-TR")` ve sayısal sıralama), `Durum` (`Bekliyor`, `Onaylandı`, `Ödendi`, `İptal edildi`) ve `Oluşturulma Tarihi` (varsayılan en yeni ilk).
- **Arama, Filtre ve Sayfalama:** İstemci tarafında büyük/küçük harf duyarsız sipariş no araması, durum filtresi ve `10/20/50` sayfa boyutu desteklenir; arama veya filtre değiştiğinde sayfa 1'e sıfırlanır.
- **Backend Sınırlaması:** `backend/order-service` `GET /orders` şu anda sunucu taraflı sayfalama, arama veya filtreleme query parametreleri desteklememektedir; bu nedenle tüm liste çekilip istemcide filtrelenmektedir.


## Phase 3.3 — Create Order UI and Mutation Integration

- **Form ve Doğrulama:** `Yeni Sipariş` düğmesiyle açılan `Yeni Sipariş Oluştur` diyaloğu (`React Hook Form` + `Zod`) `Sipariş Tutarı` (`1250,50` ve `1250.50` normalizasyonu, `> 0`, `<= 9999999999.99`, en fazla 2 ondalık, bilimsel gösterim reddi) ve `Para Birimi` (varsayılan `TRY`, yaygın seçenekler `TRY`, `USD`, `EUR`) alanlarını içerir.
- **Mutasyon ve Önbellek:** `useCreateOrder(userId)` (`retry: false`) `POST /api/orders` üzerinden mutasyonu yürütür, başarıda yalnızca `orderKeys.list(userId)` sorgusunu geçersiz kılar, liste filtrelerini/sayfalamayı sıfırlar ve Sonner ile `Sipariş başarıyla oluşturuldu.` bildirimi gösterir.
- **Sınırlama:** `backend/order-service` `POST /orders` otomatik idempotency key desteklemediğinden ağ kesintilerinde otomatik yeniden deneme yapılmaz.


## Phase 3.4 — Order Detail Page and Query Integration

- **Dinamik Rota:** `src/app/(dashboard)/orders/[id]/page.tsx` sunucu tarafında oturumu doğrular, UUID parametresini kontrol eder ve `OrderDetailView` bileşenini render eder.
- **Sorgu ve Önbellek:** `fetchOrder(orderId)` (`GET /api/orders/:id`) ve `useOrder(orderId, userId)` (`orderKeys.detail(userId, orderId)`) kullanıcıya özel önbellek anahtarı kullanır; `400`, `401`, `403`, `404` hatalarında yeniden deneme yapmaz.
- **Durumlar ve Sahiplik:** Geçersiz UUID veya `400/403/404` yanıtlarında `Sipariş bulunamadı veya bu siparişe erişim yetkiniz yok.` mesajı gösterilir (başka kullanıcının siparişinin varlığı sızdırılmaz). `503` durumunda oturum korunur ve `Tekrar Dene` sunulur.


## Phase 3.5 — Order Confirmation and Cancellation

- **Durum Geçişleri ve Yetkiler:**
  - `PATCH /api/orders/:id/confirm` (`Siparişi Onayla`): Yalnızca `admin` ve `manager` rolleri, yalnızca kendi `pending` siparişini `confirmed` durumuna geçirebilir.
  - `PATCH /api/orders/:id/cancel` (`Siparişi İptal Et`): `admin`, `manager` ve `developer` rolleri, yalnızca kendi `pending` veya `confirmed` siparişini `cancelled` durumuna geçirebilir.
  - `cancelled` ve `paid` siparişlerde onaylama/iptal aksiyonları gösterilmez.
- **Mutasyon ve Önbellek:** `useConfirmOrder` ve `useCancelOrder` (`retry: false`) başarıda `orderKeys.list(userId)` ve `orderKeys.detail(userId, orderId)` sorgularını geçersiz kılar; `409` durum çakışmasında detay sorgusunu yeniler.
- **Sınırlama:** Ödeme entegrasyonu (`paid` geçişi) bu fazın dışındadır.


## Phase 3.6 — Order RBAC, Ownership and Security Verification

- **Güvenlik İncelemesi:** [order-security-review.md](file:///c:/Users/eylem/intelligent-incident-platform/docs/frontend/order-security-review.md) dosyasında izin matrisi, BFF CSRF/UUID/strict-schema kontrolleri, IDOR koruması, kullanıcıya özel önbellek izolasyonu ve `backend/order-service` eş zamanlılık (read-then-save) bulgusu belgelendi.
- **Gerçek Cross-User Entegrasyon Testleri:** Gerçek backend üzerinden kullanıcılar arası sahiplik/IDOR ve eş zamanlılık testleri Phase 3.7 kapsamına bırakılmıştır.


## Phase 3.6.2 — Order State Transition Race Condition Fix

- `backend/order-service/src/orders/orders.service.ts` içindeki `confirm` ve `cancel` metotları koşullu atomik `UPDATE ... WHERE ... RETURNING *` sorgularına geçirildi; `orders.service.spec.ts` ve `orders.integration.spec.ts` güncellendi (13/13 suite, 123/123 test geçti).


## Phase 3.6.3 — Real PostgreSQL Concurrency Regression Tests

- `backend/order-service/test/postgres-integration.e2e-spec.ts` dosyasına gerçek PostgreSQL ve izole geçici veritabanı (`iip_test_order_<timestamp>`) üzerinde 5 eş zamanlılık regresyon testi eklendi (eş zamanlı confirm, eş zamanlı cancel, eş zamanlı confirm+cancel, cancel-wins ve confirm-wins).
- **Çalıştırma Komutu:** `Push-Location backend/order-service; $env:DB_PASSWORD = "<postgres-password>"; pnpm test:e2e --runInBand --runTestsByPath test/postgres-integration.e2e-spec.ts`


## Phase 3.7 — Real Backend Order End-to-End Tests

- **Mimari:** `frontend/e2e-real/run-real-e2e.mjs` gerçek Next.js (`127.0.0.1:3002`), gerçek Auth Service (`127.0.0.1:3101`), gerçek Order Service (`127.0.0.1:3103`), test kontrol sunucusu (`127.0.0.1:3102`) ve iki izole PostgreSQL test veritabanı (`iip_test_auth_e2e_<ts>`, `iip_test_order_e2e_<ts>`) başlatır.
- **Kapsam (`frontend/e2e-real/orders-real.spec.ts`):** Admin/Manager/Developer yaşam döngüsü, kullanıcılar arası sahiplik/IDOR (`404`/`403`), girdi doğrulama (`400`), durum çakışmaları (`409`), CSRF (`403`), Order Service `503` kesinti/toparlanma ve hesap değişiminde önbellek izolasyonu.
- **Çalıştırma Komutu:**
  ```powershell
  Push-Location frontend
  $env:DB_PASSWORD = "<postgres-password>"
  pnpm test:e2e:real
  ```


## Phase 3.8 — Order Management Final Summary (Completed)

**Durum:** Phase 3 — Order Management tamamlanmıştır.

- **Tamamlanan Özellikler:** BFF uçları (`GET/POST /api/orders`, `GET /api/orders/[id]`, `PATCH /api/orders/[id]/confirm`, `PATCH /api/orders/[id]/cancel`), sipariş listeleme (arama, durum filtresi, sayısal tutar sıralaması, istemci sayfalama), sipariş oluşturma diyaloğu (`1250,50` / `1250.50` normalizasyonu), dinamik detay sayfası (`/orders/[id]`), rol/durum bazlı onaylama ve iptal aksiyonları.
- **Doğrulama Özeti:** Order Service Jest `123/123` (%100 Stmts, %87.28 Branch, %100 Funcs/Lines), gerçek PostgreSQL sahiplik/eş zamanlılık `7/7`, Frontend Vitest `73/73`, Mock Playwright `26 passed / 2 skipped`, Gerçek Backend Playwright E2E `12/12`.
- **Kalan Sınırlamalar:** Backend sayfalama/filtreleme yok (istemci taraflı), `POST /orders` backend idempotency key yok, `paid` geçişi ve ödeme entegrasyonu Phase 4'e bırakıldı, `create-order-dialog.tsx` içindeki `watch("currency")` ESLint uyarısı açık, önceki paralel logout zaman aşımının kök nedeni bağımsız olarak doğrulanmamış durumda.


## Phase 4.2 — Payment List and Detail Backend Endpoints

- `backend/payment-service` içine `GET /payments` ve `GET /payments/:id` (owner-scoped, `createdAt DESC, id DESC` sıralı) uçları eklendi; unit ve HTTP entegrasyon testleri genişletildi.


## Phase 4.3.2 — Order Service Payment Reservation Infrastructure

- **Migration:** `1797270000000-AddOrderPaymentReservations.ts` (`orders.payment_reservation_id` + `order_payment_reservations` tablosu).
- **Dahili Uçlar (`InternalOrdersController`, `X-Service-Key` + `INTERNAL_SERVICE_KEY`):** `POST /internal/orders/:id/reserve-payment`, `POST /internal/orders/:id/mark-paid`, `POST /internal/orders/:id/release-payment`.
- **İptal Koruması:** `OrdersService.cancel` artık `AND paymentReservationId IS NULL` koşulunu zorunlu kılar (`409`).
- **Kalan Sınırlama:** Payment Service tarafındaki koordinasyon ve Outbox teslimatı Phase 4.3.3–4.3.4 kapsamındadır.


## Phase 4.3.3 — Payment Service Durable Processing Coordination

- **Migration:** `1797280000000-AddPaymentProcessingCoordination.ts` (`payments.processing_state`, `processing_result`, `processing_failure_reason` + `IDX_payments_processing_recovery`).
- **Koordinasyon (`PaymentCoordinationService`):** `acquireProcessingIntent` (`none -> reserving`), `reserveOrderForPayment` (`POST /internal/orders/:id/reserve-payment` + `X-Service-Key`), `markReservationAcquired` (`reserving -> reserved`), ve `coordinateReservation`.
- **Public API:** `PaymentsController` `toPublicPayment` ile `processing_*` alanlarını dışa açmaz; mevcut `process()` akışı Phase 4.3.4'e kadar korunur.


## Phase 4.3.4 — Payment Outcome Transactional Outbox Integration

- **`PaymentCoordinationService.finalizeCoordinatedPayment` & `processCoordinated`:** `processing_state = 'reserved'` doğrulamasıyla tek transaction içinde `Payment` (`success` veya `failed`, `processing_state = 'completed'`) ve ilgili `OutboxEvent` kayıtlarını (`payment.succeeded` veya bağımsız `payment.failed` + `payment.reservation_release`) yazar.
- **`OutboxWorker` Yönlendirmesi:** `payment.succeeded` → `POST /internal/orders/:orderId/mark-paid`, `payment.reservation_release` → `POST /internal/orders/:orderId/release-payment` (`X-Service-Key: INTERNAL_SERVICE_KEY`), `payment.failed` → Incident Service.
- **Aktivasyon Sınırı:** Recovery worker Phase 4.3.5'te tamamlanana kadar public `PATCH /payments/:id/process` ucu mevcut akışında tutulmuştur.


## Phase 4.3.5 — Payment Crash Recovery, Retry and Safe Activation

- **Migration:** `1797290000000-AddPaymentRecoveryLeaseFields.ts` (`recovery_attempts`, `recovery_next_attempt_at`, `recovery_locked_at`, `recovery_locked_by`, `recovery_last_error`).
- **Recovery Worker (`PaymentRecoveryWorker`):** `FOR UPDATE SKIP LOCKED` ve 60s kilit süresiyle `reserving` / `reserved` ödemeleri kurtarır; geçici hatalarda üstel geri çekilme (`5s..300s`), `reserving` sırasında kesin `404`/`409` reddinde `abandoned` yapar.
- **Aktivasyon:** `PaymentsService.process()` artık `PaymentCoordinationService.processCoordinated()` üzerinden çalışır; eski koordinesiz yol kaldırılmıştır.


## Phase 4.3.6 — Real Cross-Service Payment Consistency Verification

- **4 Live Services Verified:** `auth-service` (3111), `order-service` (3112), `payment-service` (3113), `incident-service` (3114) against isolated temporary PostgreSQL databases.
- **Verified Flows:**
  - `Auth -> Order -> Payment -> Outbox Worker -> Incident -> Notification Queue` end-to-end flow passed with `payment.failed` and `payment.reservation_release` outbox events.
  - Cross-service ownership and `payment.succeeded` outbox creation passed.
  - Isolated Payment Service PostgreSQL suite (5/5) verified concurrent intent acquisition, concurrent finalization, lease fencing, atomic abandonment + `payment.reservation_release` outbox, and worker recovery.
- **Migration Readiness:** Development databases have not been migrated. Migrations must be applied in order (`AddOrderPaymentReservations` on Order Service; `AddPaymentProcessingCoordination` and `AddPaymentRecoveryLeaseFields` on Payment Service) before starting the updated services.


## Phase 4.4 / Steps 58.4–58.9 — Payment Frontend Integration

- **BFF Routes:** `GET /api/payments`, `POST /api/payments`, `GET /api/payments/[id]`, `PATCH /api/payments/[id]/process` (`PAYMENT_SERVICE_URL=http://localhost:3003`).
- **Frontend Feature:** `src/features/payments/` (`payments-api.ts`, `use-payments.ts`, `format-payment.ts`, `payments-table.tsx`, `create-payment-dialog.tsx`, `payment-detail.tsx`, `process-payment-dialog.tsx`) and routes `/payments`, `/payments/[id]`.
- **RBAC:** `admin` and `manager` can list, view, create, and process own pending payments; `developer` can list, view, and create own payments, but cannot process payments.
- **Verification:** `tsc --noEmit` (0 errors), `eslint .` (0 errors, 1 existing warning), `vitest run --maxWorkers=1` (13 files, 79 tests passed), `next build` (passed).


## Step 59 — Incident Frontend Integration

- **BFF Routes:** `GET /api/incidents`, `POST /api/incidents`, `GET /api/incidents/[id]`, `PATCH /api/incidents/[id]/status` (`INCIDENT_SERVICE_URL=http://localhost:3004`).
- **Frontend Feature:** `src/features/incidents/` (`incidents-api.ts`, `use-incidents.ts`, `format-incident.ts`, `incidents-table.tsx`, `create-incident-dialog.tsx`, `incident-detail.tsx`) and routes `/incidents`, `/incidents/[id]`.
- **RBAC:** `admin` and `manager` can list, view, create manual incidents, and update status (`open` -> `investigating` -> `resolved`); `developer` has read-only access.


## Step 60 — Dashboard Real Data Integration

- **Data Source:** Reuses `useIncidents(userId)` (`GET /api/incidents`).
- **Metrics:** `Toplam Olay`, `Aktif Olay` (`open` | `investigating`), `Kritik Olay` (unresolved `critical`), `Çözülen Olay` (`resolved`).
- **Charts:** 7-day trend (`createdAt` vs `resolvedAt`, local calendar-day boundaries) and severity distribution (`low`, `medium`, `high`, `critical`) using Recharts.
- **Recent Incidents:** Top 5 most recent incidents linking to `/incidents/[id]` and `/incidents`.
- **Service Health:** Preserved as `unknown` (deferred to Step 61).


## Step 61 — Service Health Monitoring Frontend Integration

- **Health Aggregation BFF:** `GET /api/services/health` concurrently checks `AUTH_SERVICE_URL`, `ORDER_SERVICE_URL`, `PAYMENT_SERVICE_URL`, and `INCIDENT_SERVICE_URL` (`/health`) with a 3000ms timeout, no automatic retries, and no-store responses.
- **Status Classification:** `healthy` (HTTP 200 + `status: "ok"`), `unhealthy` (reachable `status: "error"`), `unreachable` (network/timeout), `unknown` (unrecognized payload).
- **Frontend:** `useServiceHealth(userId)` polls every 15 seconds while the tab is visible (`refetchIntervalInBackground: false`) and powers both `/services` and the Dashboard service health cards independently of incident data.


## Step 62 — Notification Management Frontend Integration

- **Incident Service Read API:** Added `PublicNotificationsController` (`GET /notifications`, `GET /notifications/:id`) guarded by `JwtAuthGuard` + `RolesGuard` (`admin`, `manager`, `developer`), returning sanitized `NotificationDelivery` records with joined incident summary and no `lockedAt`/`lockedBy` fields.
- **BFF Routes:** `GET /api/notifications`, `GET /api/notifications/[id]` (`INCIDENT_SERVICE_URL`).
- **Frontend:** `/notifications` (`NotificationsOverview`) with 15s visible-tab polling, summary cards, channel/status/event filters, search, pagination, and read-only detail dialog linking to `/incidents/[id]`.


## Step 63 — Simulation Lab & Automation Management

- **Simulation Lab (`/simulations`):** Restricted to `admin` (`PERMISSIONS.SIMULATIONS_VIEW`). Displays Scenario A (Payment failure via `/payments`), Scenario B (Service unavailability via `/services`), Scenario C (Simulated monitoring alert via Postman to `POST /incidents/alerts` without exposing `INTERNAL_SERVICE_KEY`), and 5 disabled planned Kubernetes/Prometheus scenarios.
- **Automation Management (`/automations`):** Accessible to all authenticated roles (`PERMISSIONS.AUTOMATIONS_VIEW`). Displays static inventory of `Alertmanager Webhook`, `Notification Worker`, and `Notifications` subworkflow from `infrastructure/n8n/workflows/*.json`, plus flow diagrams and `"Canlı çalışma durumu henüz doğrulanamıyor."` notice.
- **Known Issue (from Step 62):** Manual incident resolution notification behavior reported in Step 62 remains recorded as a known operational observation without modifying backend notification rules.
