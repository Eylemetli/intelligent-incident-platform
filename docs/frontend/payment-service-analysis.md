# Payment Service Architecture and API Analysis (Phase 4.1)

## 1. Current Architecture

- **Servis:** `backend/payment-service` (NestJS, TypeORM, PostgreSQL, port `3003`).
- **Bağımlılıklar:** `Order Service` (`ORDER_SERVICE_URL`, `GET /orders/:id`, 5000ms timeout) ve `Incident Service` (Transactional Outbox Worker üzerinden dahili `payment.failed` olayı).
- **Güvenlik:** `JwtAuthGuard` + `RolesGuard` (`PaymentsController` sınıf düzeyinde).

## 2. API Inventory

| Method | Path | Controller / Service | Auth & Roles | Durum |
|---|---|---|---|---|
| `POST` | `/payments` | `PaymentsController.create` / `PaymentsService.create` | JWT, tüm roller (`admin`, `manager`, `developer`), kendi `confirmed` siparişi | Mevcut |
| `PATCH` | `/payments/:id/process` | `PaymentsController.process` / `PaymentsService.process` | JWT + `@Roles(ADMIN, MANAGER)`, kendi `pending` ödemesi | Mevcut |
| `GET` | `/payments` | — | Önerilen: JWT, tüm roller, yalnızca kendi ödemeleri | **Eksik** |
| `GET` | `/payments/:id` | — | Önerilen: JWT + `ParseUUIDPipe`, yalnızca kendi ödemesi (`404`) | **Eksik** |

### Request / Response Contracts
- **`POST /payments` (`CreatePaymentDto`):** `{ orderId: string (UUID), amount: number (> 0, <= 9999999999.99, max 2 ondalık), currency?: string (3 karakter, varsayılan TRY) }` → `201 Created` (`Payment`).
- **`PATCH /payments/:id/process` (`ProcessPaymentDto`):** `{ result: 'success' | 'failed', failureReason?: string (result === 'failed' iken zorunlu, max 500) }` → `200 OK` (`Payment`).

## 3. Payment Entity & State Machine

`backend/payment-service/src/payments/entities/payment.entity.ts`:
- **Kolonlar:** `id` (uuid PK), `orderId` (`order_id`, uuid, unique index `UQ_payments_order_id`), `userId` (`user_id`, uuid), `amount` (`decimal(12,2)` → string), `currency` (`varchar(3)`, default `'TRY'`), `status` (`enum: pending | success | failed | refunded`), `failureReason` (`failure_reason`, `varchar(500)`, nullable), `createdAt` (`timestamptz`), `updatedAt` (`timestamptz`).
- **Geçişler:** `pending -> success`, `pending -> failed`. `refunded` enum değerine geçiş implemente edilmemiştir.

## 4. Creation, Processing & Concurrency

- **Oluşturma (`PaymentsService.create`):**
  1. `orderId` ile mevcut ödeme kontrolü (`resolveExistingPayment`: farklı `userId` → `404`, farklı `amount/currency` → `409`, aynıysa idempotent dönüş).
  2. `Order Service` `GET /orders/:id` çağrısı (`isValidOrderResponse` doğrulaması, `404`/`503` eşleme).
  3. `order.userId === userId` (`404`), `order.status === 'confirmed'` (`409`), tutar/para birimi eşleşmesi (`400`).
  4. `UQ_payments_order_id` (`23505`) yakalaması ile eş zamanlı oluşturma koruması.
- **İşleme (`PaymentsService.process`):**
  - `this.dataSource.transaction` içinde koşullu atomik `UPDATE ... WHERE id = :paymentId AND user_id = :userId AND status = 'pending'`.
  - `affected !== 1` ise `404` (yok/yabancı) veya `409` (`pending` değil).
  - `failed` durumunda aynı transaction içinde `OutboxEvent` (`payment.failed`) kaydedilir.

## 5. Cross-Service Consistency Risks (Order `paid` Sync)

Mevcut kodda `PaymentsService.process` `success` olduğunda `Order Service` üzerindeki siparişi `paid` durumuna **geçirmemektedir**.
- **Riskler:** Ödeme başarılıyken Order Service'in kapalı olması, ödeme oluşturulduktan veya işlenirken siparişin iptal edilmesi (`confirmed -> cancelled`), senkronizasyon olayının çift iletilmesi.
- **Önerilen Minimal Çözüm:**
  1. `Payment Service` tarafında `GET /payments` ve `GET /payments/:id` (owner-scoped) uçlarının eklenmesi.
  2. `Payment` `success` geçişinde mevcut `OutboxEvent` altyapısı üzerinden `payment.succeeded` olayı üretilip `Order Service` dahili/güvenli bir uçla `confirmed -> paid` atomik güncellemesinin yapılması (veya `pending` ödemesi olan siparişin iptal kurallarının netleştirilmesi).

## 6. Frontend Requirements (Phase 4.2+)

- **BFF:** `PAYMENT_SERVICE_URL=http://localhost:3003`, `/api/payments`, `/api/payments/[id]`, `/api/payments/[id]/process` (`validateSameOrigin`, `no-store`, `503` oturum korunumu).
- **UI & Önbellek:** `/payments` listeleme, siparişten ödeme başlatma, `/payments/[id]` detay ve `admin`/`manager` için `Ödemeyi İşle` (`Başarılı` / `Başarısız + Hata Nedeni`). Türkçe durum etiketleri: `Bekliyor`, `Başarılı`, `Başarısız`, `İade Edildi`.

## 7. Existing Test Coverage & Sequence

- **Mevcut Testler:** `payments.controller.spec.ts`, `payments.service.spec.ts`, `payments.integration.spec.ts`, `outbox.worker.spec.ts`, `test/postgres-integration.e2e-spec.ts`, `test/cross-service.e2e-spec.ts`.
- **Eksik Testler:** `GET /payments` ve `GET /payments/:id` testleri, `payment.succeeded` -> `Order` `paid` senkronizasyon testleri, frontend BFF ve UI testleri.
- **Önerilen Sıra:** Backend read uçları + `paid` senkronizasyonu → Frontend BFF → Ödeme listesi/oluşturma/detay/işleme UI → Gerçek E2E.


## Phase 4.3.6 Verification Summary

- `PaymentService` unit tests: 18 suites, 222 tests passed.
- `PaymentService` isolated PostgreSQL E2E: 5/5 passed.
- `Cross-Service` live 4-service E2E (`cross-service.e2e-spec.ts`): 2/2 passed.
