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
