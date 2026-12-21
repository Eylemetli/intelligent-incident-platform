# Backend API sözleşmeleri

Bu belge dört NestJS servisinin güncel kaynak kodundan çıkarılmıştır. Global bir path prefix yoktur. Query parametresi kullanan controller yoktur.

Ortak HTTP katmanı, her servisin `src/main.ts` dosyasındadır:

- `ValidationPipe`: `whitelist`, `forbidNonWhitelisted`, `transform`. Tanınmayan alan ve DTO ihlali `400` döner.
- `GlobalExceptionFilter`: `500` ve üzeri yanıtlarda mesaj `Sunucu hatası oluştu` olur. Daha düşük HTTP hatalarında Nest yanıt gövdesi korunur.
- CORS varsayılan origin `http://localhost:3000`. İzin verilen başlıklar `Content-Type` ve `Authorization`. `credentials` kapalıdır. `x-service-key` tarayıcı CORS listesinde yoktur.
- Helmet ve shutdown hook açıktır.

Kimlik doğrulama üç sınıftır:

- **Public:** guard yoktur.
- **Authenticated:** `Authorization: Bearer <JWT>`, HS256.
- **Internal:** `x-service-key`. Bu endpoint'ler frontend kullanıcısı veya tarayıcı tarafından çağrılmaz. Yalnızca servisler arası işler içindir.

## Kaynak dosyalar

| Konu | Dosyalar |
| --- | --- |
| Auth HTTP ve JWT | `backend/auth-service/src/main.ts`, `src/auth/auth.controller.ts`, `src/auth/auth.service.ts`, `src/auth/auth.module.ts`, `src/users/users.controller.ts`, `src/users/users.service.ts` |
| Auth kuralları | `src/users/dto/create-user.dto.ts`, `src/auth/dto/login.dto.ts`, `src/users/entities/user.entity.ts`, `src/auth/guards/jwt-auth.guard.ts`, `src/auth/guards/roles.guard.ts`, `src/config/env.validation.ts` |
| Sipariş | `backend/order-service/src/main.ts`, `src/orders/orders.controller.ts`, `src/orders/orders.service.ts`, `src/orders/dto/create-order.dto.ts`, `src/orders/entities/order.entity.ts`, `src/auth/guards/*`, `src/auth/enums/user-role.enum.ts` |
| Ödeme | `backend/payment-service/src/main.ts`, `src/payments/payments.controller.ts`, `src/payments/payments.service.ts`, `src/payments/dto/create-payment.dto.ts`, `src/payments/dto/process-payment.dto.ts`, `src/payments/entities/payment.entity.ts` |
| Olay ve bildirim | `backend/incident-service/src/main.ts`, `src/incidents/*.controller.ts`, `src/incidents/incidents.service.ts`, `src/incidents/dto/*`, `src/incidents/entities/incident.entity.ts`, `src/notifications/notifications.controller.ts`, `src/notifications/dto/*`, `src/auth/guards/internal-service.guard.ts` |
| Sağlık ve metrik | Her serviste `src/health/health.controller.ts`, `src/metrics/metrics.controller.ts` |

`AppController` sınıfları boştur; kök `GET /` route'u tanımlamazlar.

## Auth Service

Port: `process.env.PORT`, yoksa `3001` (`src/main.ts`, `src/config/env.validation.ts`).

Roller (`UserRole`): `admin`, `developer`, `manager`.

### Public

#### `POST /users/register`

- Kimlik: yok. Rate limit: 60 saniyede 5 istek (`ThrottlerGuard`).
- Query/path: yok.
- Gövde: `name` string 2–100, `email` e-posta en fazla 255, `password` string 8–128. Rol alanı yoktur; fazladan alan `400`.
- Başarı: oluşturulan kullanıcı. `UsersService.create` şunları döner: `id`, `name`, `email`, `role`, `createdAt`. `passwordHash` dönmez.
- Varsayılan rol: entity default `developer`. Servis rol atamaz.
- Kurallar: e-posta trim ve lowercase. Argon2id hash. Aynı e-posta `409` `Bu e-posta zaten kayıtlı`.
- Diğer hatalar: doğrulama `400`, limit `429`, beklenmeyen hata `500`.

#### `POST /auth/login`

- Kimlik: yok. Rate limit: 60 saniyede 10 istek. HTTP status başarıda `200`.
- Gövde: `email` e-posta en fazla 255, `password` boş olmayan string en fazla 128.
- Başarı gövdesi (`AuthService.login`):

```json
{
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

- `expiresIn`, `JWT_EXPIRES_IN_SECONDS` değeridir. Örnek dosyada `900` yazar. Canlı değer ortam değişkenidir. İmza `auth.module.ts` içinde HS256 ve aynı süreyle üretilir.
- JWT payload: `sub` (kullanıcı id), `email`, `role`. Kütüphane `iat` ve `exp` ekler. Parola payload'a girmez.
- Hatalar: kullanıcı yok, pasif (`isActive === false`) veya parola yanlış ise aynı `401` `E-posta veya şifre hatalı`. Doğrulama `400`, limit `429`.

### Authenticated

JWT guard (`jwt-auth.guard.ts`), dört serviste aynı kuralları uygular:

- `Authorization` yoksa `401` `Token bulunamadı`.
- `Bearer <token>` dışında, boş token veya fazla parça: `401` `Geçersiz token formatı`.
- İmza, algoritma veya süre geçersizse `401` `Geçersiz veya süresi dolmuş token`.
- `sub`, `email`, `role` dolu string olmalıdır. `role` yalnızca `admin`, `developer`, `manager`. `exp` sayı olmalı ve gelecekte olmalıdır. Aksi halde `401` `Geçersiz token içeriği`.

`RolesGuard`: metadata yoksa geçer. Rol listede yoksa `403` `Bu işlem için yetkiniz bulunmuyor`.

#### `GET /auth/profile`

- Kimlik: JWT. Rol sınırı yok.
- Başarı: `{ message: "Korumalı profile erişim başarılı", user }`. `user`, doğrulanmış JWT payload'ıdır.

#### Rol denemeleri

| Method | Path | Rol | Başarı |
| --- | --- | --- | --- |
| GET | `/auth/admin-only` | `admin` | `{ message: "Admin alanına erişim başarılı" }` |
| GET | `/auth/developer-only` | `developer` | `{ message: "Developer alanına erişim başarılı" }` |
| GET | `/auth/manager-only` | `manager` | `{ message: "Manager alanına erişim başarılı" }` |

Bunlar ürün API'si değil, rol guard denemesidir. Frontend bunlara bağlanmaz.

### Public operasyon

#### `GET /health/live`

`{ status: "ok", service: "auth-service", timestamp }`.

#### `GET /health/ready` ve `GET /health`

`@nestjs/terminus` veritabanı ping'i, timeout 2000 ms. Yerel bir response DTO yoktur. Başarısız ping Terminus hata kodunu döner. Kesin JSON şekli bu depodaki bir tipte tanımlı değildir.

#### `GET /metrics`

Kimlik yoktur. Gövde Prometheus metin formatıdır. `Content-Type`, `MetricsService.getContentType()` değeridir. Frontend kullanıcı API'si olarak kullanılmaz.

## Order Service

Port: yoksa `3002`.

Sipariş durumları: `pending`, `confirmed`, `paid`, `cancelled`.

Controller sınıfında `JwtAuthGuard` vardır. `POST`, `GET`, `GET :id`, `PATCH :id/cancel` için ek rol yoktur; geçerli üç rolden biri yeter. `PATCH :id/confirm` ek olarak `admin` veya `manager` ister.

Ownership: liste, detay, iptal ve onay sorguları `id` ile birlikte `userId = JWT sub` arar. Başka kullanıcının siparişi `404` `Sipariş bulunamadı` olur. Admin bile başkasının siparişini bu endpoint'lerle göremez veya onaylayamaz.

### `POST /orders`

- Gövde: `totalAmount` pozitif sayı, en fazla 2 ondalık, en fazla `9999999999.99`. `currency` opsiyonel, tam 3 karakter. Yoksa `TRY`. Para birimi büyük harfe çevrilir.
- Kayıt: `userId` token içinden, `orderNumber` `ORD-<uuid>`, durum `pending`.
- Başarı: kayıtlı `Order`. `totalAmount` veritabanında decimal olduğu için string döner. Alanlar: `id`, `userId`, `orderNumber`, `totalAmount`, `currency`, `status`, `createdAt`, `updatedAt`.

### `GET /orders`

- Parametre yok. Sayfalama, filtre ve sıralama parametresi yoktur.
- Yanıt: çağıran kullanıcının siparişleri, `createdAt` azalan. Başka kullanıcının satırı yoktur. Boş liste `[]`.

### `GET /orders/:id`

- Path: UUID. Geçersiz UUID, `ParseUUIDPipe` ile `400`.
- Yanıt: sahip olunan sipariş. Aksi `404`.

### `PATCH /orders/:id/cancel`

- Gövde yok.
- `pending` veya `confirmed` iptal edilir ve `cancelled` döner.
- `paid` veya `cancelled` için `409` `Bu durumdaki sipariş iptal edilemez`.
- Sahip değilse `404`.

### `PATCH /orders/:id/confirm`

- Rol: `admin`, `manager`. `developer` için `403`.
- Yalnızca `pending` ve yalnızca sahip olunan kayıt. Aksi `409` `Yalnızca bekleyen siparişler onaylanabilir` veya `404`.
- Başarı durumu `confirmed`.

Bu serviste siparişi `paid` yapan bir endpoint yoktur.

### Public operasyon

`GET /health/live` içinde `service: "order-service"`. Ready ve metrics, auth service ile aynı desendedir ve kimlik istemez.

## Payment Service

Port: yoksa `3003`.

Controller `JwtAuthGuard` ve `RolesGuard` kullanır. `POST /payments` rol metadata'sı taşımaz; üç rol de oluşturabilir. `PATCH /payments/:id/process` yalnız `admin` ve `manager`.

Durumlar: `pending`, `success`, `failed`, `refunded`. `refunded` için bir endpoint yoktur.

İşlem sonucu gövdesi: `result` = `success` veya `failed`. `failed` ise `failureReason` zorunlu, boş olmayan, en fazla 500 karakter.

### `POST /payments`

- Gövde: `orderId` UUID, `amount` pozitif sayı, en fazla 2 ondalık ve `9999999999.99`, `currency` opsiyonel 3 karakter, yoksa `TRY`.
- Ownership: Order Service `GET /orders/:id` çağrısı, aynı Bearer token ile yapılır. `order.userId` JWT `sub` ile aynı değilse `404` `Sipariş bulunamadı`. Başka kullanıcının ödemesi de aynı `404` ile gizlenir.
- İş kuralı: sipariş `confirmed` olmalıdır. Tutar ve para birimi siparişle aynı olmalıdır. Aksi `409` veya `400` `Ödeme tutarı veya para birimi siparişle uyuşmuyor`.
- Aynı sipariş ve aynı kullanıcı için aynı tutar ve para birimi varsa mevcut kayıt döner. Farklı tutar veya para birimi `409`. Eşzamanlı oluşturma `409` `Ödeme eşzamanlı olarak oluşturuluyor, tekrar deneyin`.
- Order Service `404` ise `404`. Upstream `401`/`403`, timeout, `5xx` veya geçersiz gövde `503`.
- Başarı: `Payment`. `amount` string. Alanlar: `id`, `orderId`, `userId`, `amount`, `currency`, `status`, `failureReason`, `createdAt`, `updatedAt`. Başlangıç durumu `pending`.

`payments.service.ts` içindeki `process` başarılı ödemede sipariş durumunu güncellemez. Yalnızca ödeme satırını değiştirir. Başarısız ödemede outbox kaydı `payment.failed` açar. Bu outbox HTTP endpoint'i değildir.

### `PATCH /payments/:id/process`

- Path UUID. Gövde yukarıdaki `result` / `failureReason`.
- Güncelleme hem `id`, hem `user_id`, hem `pending` şartına bakar.
- Kayıt kullanıcıya ait değilse `404` `Ödeme bulunamadı`.
- Kayıt var ama `pending` değilse `409` `Yalnızca bekleyen ödemeler işlenebilir`.
- `developer` bu route'a giremez (`403`).

Liste ve detay endpoint'i yoktur. `GET /payments` ve `GET /payments/:id` kaynak kodda tanımlı değildir.

### Public operasyon

`GET /health/live` içinde `service: "payment-service"`. Ready ve metrics kimlik istemez.

## Incident Service

Port: yoksa `3004`.

Önem: `low`, `medium`, `high`, `critical`. Varsayılan `medium`.

Durum: `open`, `investigating`, `resolved`. Varsayılan `open`.

Kaynak: `manual`, `application`, `monitoring`.

Kullanıcı endpoint'lerinde sahiplik yoktur. Yetki roldedir. `developer` dahil üç rol de bütün olayları okur.

### Authenticated

#### `POST /incidents`

- Rol: `admin`, `manager`.
- Gövde: `title` dolu string en fazla 200, `description` dolu string, `sourceService` dolu string en fazla 100, opsiyonel `severity` enum, opsiyonel `errorCode` en fazla 100.
- Kayıt kaynağı `manual`, durum `open`. `eventId` bu route'ta yazılmaz.
- Başarı: `Incident` entity.

#### `GET /incidents`

- Rol: `admin`, `manager`, `developer`.
- Query, filtre ve sayfalama yoktur.
- Yanıt: tüm olaylar, `createdAt` azalan, eksiksiz dizi. `IncidentsService.findAll` `skip` veya `take` kullanmaz.

#### `GET /incidents/:id`

- Rol: üç rol. Path UUID. Yoksa `404` `Incident bulunamadı`.

#### `PATCH /incidents/:id/status`

- Rol: `admin`, `manager`. `developer` için `403`.
- Gövde: `status` = `open` | `investigating` | `resolved`.
- Çözülmüş olay farklı bir duruma alınamaz: `409` `Çözümlenmiş incident yeniden açılamaz`. Aynı `resolved` değeri mevcut kaydı geri döner.
- `resolved` atanırsa `resolvedAt` dolar. Monitoring kaynağı ilk kez çözülürse çözüm bildirimi aynı transaction içinde yazılır. Bu bildirim kullanıcıya bir HTTP listesi olarak açılmaz.

### Internal

Internal yüzey altı endpoint'tir: iki olay route'u ve dört bildirim route'u. Hepsi `InternalServiceGuard` kullanır. Header `x-service-key`, `INTERNAL_SERVICE_KEY` ile sabit sürede karşılaştırılır. Eksik, boş, virgül içeren veya yanlış anahtar `401` `Geçersiz servis anahtarı`. JWT ve kullanıcı rolü aranmaz.

Frontend BFF'si bu route'ları kullanıcı oturumu adına çağırmaz.

#### `POST /incidents/internal`

- Gövde: manuel oluşturma alanları artı zorunlu UUID v4 `eventId`.
- Kaynak `application`. Aynı `eventId` varsa yeni satır açılmaz, mevcut olay döner.
- `eventId` yoksa `400` `Application incident için eventId zorunludur`.

#### `POST /incidents/alerts`

- HTTP `200`.
- Gövde: `alertName` en fazla 100, `fingerprint` en fazla 128, `status` `firing` | `resolved`, `sourceService` en fazla 100, `severity` enum, `title` en fazla 200, `description` en fazla 5000, `startsAt` sıkı ISO-8601 ve saat dilimi son eki. `resolved` veya `endsAt` gönderilmişse `endsAt` aynı biçimdedir.
- `startsAt` geçersizse `400`. `resolved` için `endsAt` yoksa `400` `Alarm bitiş zamanı zorunludur`. Bitiş başlangıçtan küçükse `400` `Alarm bitiş zamanı geçersiz`.
- Aynı fingerprint ve başlangıç için mevcut kayıt güncellenir veya oluşturulur. Ayrı bir simülasyon veya otomasyon geçmişi dönmez.

#### `POST /notifications/internal/claim`

- Gövde yok. HTTP `200`.
- Yanıt: kilitlenmiş teslimatlar. Her öğe `NotificationClaimResponseDto`: `id`, `incidentId`, `eventType` (`opened` | `resolved`), `channel` (`email` | `telegram`), `lockId`, `attempts`, gömülü `incident` özeti.
- Bu, kullanıcı bildirim geçmişi değildir. Worker kuyruğudur.

#### `POST /notifications/internal/:id/renew`

- Path UUID v4. Gövde: `lockId` UUID v4.
- Başarı `{ success: true }`. Kilit yenilenemezse `409` `Notification lease could not be renewed`.

#### `PATCH /notifications/internal/:id/sent`

- Aynı `lockId`. Başarı `{ success: true }`. Aksi `409` `Notification could not be marked as sent`.

#### `PATCH /notifications/internal/:id/failed`

- `lockId` artı `errorMessage` dolu string, en fazla 1000, yalnızca boşluk olamaz.
- Başarı `{ success: true }`. Aksi `409` `Notification could not be marked as failed`.

Kullanıcıya açık `GET /notifications` yoktur. Otomasyon çalışması veya simülasyon senaryosu için controller yoktur.

### Public operasyon

`GET /health/live` içinde `service: "incident-service"`. Ready ve metrics kimlik istemez.

## Doğrulanamayan ayrıntılar

- Terminus ready gövdesinin alan adları bu depoda bir DTO ile sabitlenmemiştir.
- `429` gövdesi controller'da özelleştirilmemiştir; Nest throttler varsayılanını kullanır.
- Canlı `JWT_EXPIRES_IN_SECONDS` değeri kodda sabit değildir.
- Servislerin Kubernetes içindeki DNS adları bu HTTP katmanında yoktur. Tarayıcı entegrasyonu için baz adresler ayrıca yapılandırılacaktır.


## Order BFF Contracts (Phase 3 Completed)

- `GET /api/orders` → `GET /orders` (`200 Order[]`)
- `POST /api/orders` → `POST /orders` (`{ totalAmount: number, currency?: string }`, `.strict()`, `201 Order`)
- `GET /api/orders/[id]` → `GET /orders/:id` (UUID doğrulamalı, `200 Order` / `404`)
- `PATCH /api/orders/[id]/confirm` → `PATCH /orders/:id/confirm` (`admin`, `manager`, `pending -> confirmed`, `200` / `403` / `404` / `409`)
- `PATCH /api/orders/[id]/cancel` → `PATCH /orders/:id/cancel` (`admin`, `manager`, `developer`, `pending|confirmed -> cancelled`, `200` / `404` / `409`)


## Payment Read Endpoints (Phase 4.2)

- `GET /payments` → `PaymentsController.findAll` / `PaymentsService.findAll(userId)` (`JwtAuthGuard`, tüm roller, `where: { userId }`, `order: { createdAt: 'DESC', id: 'DESC' }`, `200 Payment[]`).
- `GET /payments/:id` → `PaymentsController.findOne` / `PaymentsService.findOne(id, userId)` (`JwtAuthGuard`, `ParseUUIDPipe`, `where: { id, userId }`, `200 Payment` / `400` / `401` / `404`).


## Payment BFF Endpoints

- `GET /api/payments` → `GET /payments`
- `POST /api/payments` → `POST /payments` (body: `{ orderId, amount, currency? }`, same-origin + JSON content-type)
- `GET /api/payments/[id]` → `GET /payments/:id` (UUID param validation)
- `PATCH /api/payments/[id]/process` → `PATCH /payments/:id/process` (body: `{ result: "success" } | { result: "failed", failureReason }`, same-origin + JSON content-type)


## Incident BFF Endpoints

- `GET /api/incidents` → `GET /incidents`
- `POST /api/incidents` → `POST /incidents` (body: `{ title, description, sourceService, severity?, errorCode? }`, same-origin + JSON content-type)
- `GET /api/incidents/[id]` → `GET /incidents/:id` (UUID param validation)
- `PATCH /api/incidents/[id]/status` → `PATCH /incidents/:id/status` (body: `{ status: "open" | "investigating" | "resolved" }`, same-origin + JSON content-type)


## Service Health BFF Endpoint

- `GET /api/services/health` → concurrently checks `/health` on Auth, Order, Payment, and Incident services (3000ms timeout, `no-store`, authenticated session required).


## Notification BFF Endpoints

- `GET /api/notifications` → `GET /notifications` (authenticated, read-only, `no-store`)
- `GET /api/notifications/[id]` → `GET /notifications/:id` (UUID validation, authenticated, read-only, `no-store`)
