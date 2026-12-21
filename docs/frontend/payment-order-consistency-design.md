# Payment and Order Consistency Architecture (Phase 4.3.1)

## 1. Current Implementation & Confirmed Defects

- **Order Service (`backend/order-service/src/orders/orders.service.ts`):** `confirm` ve `cancel` atomik koşullu `UPDATE ... WHERE ... RETURNING *` kullanır (`pending -> confirmed`, `pending|confirmed -> cancelled`).
- **Payment Service (`backend/payment-service/src/payments/payments.service.ts`):** `process` `dataSource.transaction` içinde koşullu atomik `UPDATE` yapar ve `failed` durumunda `OutboxEvent` (`payment.failed`) oluşturur; ancak `success` durumunda Order Service'i `paid` yapmaz.
- **Doğrulanmış Kusur:** Ödeme `pending` veya `success` iken sipariş `confirmed -> cancelled` yapılabilir; eş zamanlı iptal ve ödeme işleme birbirini engelleyecek bir koordinasyon mekanizmasına sahip değildir.

## 2. Business Invariants

- **Anlık Güvenlik (Immediate Safety):**
  - İptal edilmiş (`cancelled`) bir sipariş için başarılı ödeme işlenemez.
  - Başarılı ödemesi olan (`success`) veya ödeme rezervasyonu aktif olan bir sipariş iptal edilemez.
  - Yalnızca `confirmed` durumundaki sipariş ödeme işlemine başlayabilir.
  - Eş zamanlı iptal ve ödeme rezervasyonu aynı anda başarılı olamaz.
- **Nihai Tutarlılık (Eventual Consistency):**
  - Başarılı ödeme (`success`) sonrasında `Order Service` geçici olarak kapalı olsa bile sipariş nihayetinde `paid` durumuna geçer.
  - Çift event teslimatı (`at-least-once`) geçersiz durum geçişine yol açmaz.
  - `payment.failed` incident üretimi korunur.

## 3. Recommended Architecture (Alternative C)

### Alternatif Karşılaştırması
- **A (Yalnızca Senkron HTTP):** Order Service kesintisinde ödeme başarılı olup sipariş `confirmed` kalır; eş zamanlı iptali engellemez.
- **B (Rezervasyonsuz Outbox):** `payment.succeeded` olayını garanti eder ancak ödeme işlenirken siparişin iptal edilmesini (`confirmed -> cancelled`) engelleyemez.
- **C (Önerilen — Atomik Sipariş Rezervasyonu + Transactional Outbox):** Hem eş zamanlı iptal/ödeme yarışını anlık olarak engeller hem de `paid` geçişini Outbox üzerinden dayanıklı biçimde garanti eder. Yeni altyapı (Kafka/RabbitMQ) gerektirmez.

### Sipariş Rezervasyon Tasarımı
- Public `OrderStatus` enum'ı (`pending | confirmed | paid | cancelled`) **korunur**.
- `orders` tablosuna `payment_reservation_id` (`uuid`, `nullable: true`) kolonu eklenir.
- `OrdersService.cancel(id, userId)` koşullu `UPDATE` koşuluna `AND payment_reservation_id IS NULL` eklenir (rezerve edilmiş sipariş iptal edilemez → `409 ConflictException`).
- **Rezervasyon Alma (`reserve-payment`):** `UPDATE orders SET payment_reservation_id = :paymentId WHERE id = :orderId AND user_id = :userId AND status = 'confirmed' AND (payment_reservation_id IS NULL OR payment_reservation_id = :paymentId) RETURNING *` (idempotent).

## 4. Internal API Contracts (`Order Service`)

`backend/incident-service/src/auth/guards/internal-service.guard.ts` desenine uygun `InternalServiceGuard` (`x-internal-service-key`) ile korunur; public BFF üzerinden dışa açılmaz:

1. **`POST /internal/orders/:id/reserve-payment`**
   - Body: `{ paymentId: string (UUID), userId: string (UUID) }`
   - Atomik koşul: `status = 'confirmed' AND (payment_reservation_id IS NULL OR payment_reservation_id = :paymentId)`.
   - Yanıt: `200 OK` (`Order`) | `404` | `409`.
2. **`POST /internal/orders/:id/mark-paid`**
   - Body: `{ paymentId: string (UUID), userId: string (UUID) }`
   - Atomik koşul: `(status = 'confirmed' AND payment_reservation_id = :paymentId)` (idempotent: zaten `status = 'paid' AND payment_reservation_id = :paymentId` ise `200 OK` döner).
3. **`POST /internal/orders/:id/release-payment`**
   - Body: `{ paymentId: string (UUID), userId: string (UUID) }`
   - Atomik koşul: `status = 'confirmed' AND payment_reservation_id = :paymentId` → `payment_reservation_id = NULL` (idempotent: zaten `NULL` ise `200 OK`).

## 5. Transactional Outbox & Crash Recovery

- **Başarılı Ödeme (`process` → `success`):**
  1. Önce `Order Service` `POST /internal/orders/:orderId/reserve-payment` çağrılır.
  2. Ardından `Payment Service` `dataSource.transaction` içinde `Payment` `pending -> success` güncellenir ve aynı transaction'da `OutboxEvent` (`eventType: 'payment.succeeded'`, `aggregateId: payment.id`) yazılır.
  3. `OutboxWorker` `payment.succeeded` olayını `Order Service` `POST /internal/orders/:orderId/mark-paid` ucuna iletir.
- **Başarısız Ödeme (`process` → `failed`):**
  - Aynı transaction'da mevcut `payment.failed` (Incident Service) ve yeni `payment.reservation_release` (Order Service `release-payment`) outbox kayıtları yazılır.
- **TTL / Zaman Aşımı ile Otomatik Bırakma Yok:** Rezervasyon yalnızca `payment.reservation_release` veya `mark-paid` ile sonlandırılır; böylece gecikmiş bir başarı olayının iptal edilmiş bir siparişe denk gelmesi engellenir.

## 6. Required Tests & Incremental Plan

- **Gerekli Testler:** Başarılı/başarısız ödeme senkronizasyonu, rezervasyon öncesi/sırası eş zamanlı iptal (`409`), Order Service `503` kesintisi sonrası Outbox toparlanması, çift Outbox teslimatı idempotency, `InternalServiceGuard` `401/403` testleri ve mevcut `payment.failed` incident üretimi.
- **Uygulama Sırası:**
  - **Phase 4.3.2:** `orders` `payment_reservation_id` migration + `Order Service` internal uçlar + `cancel` rezervasyon koruması.
  - **Phase 4.3.3:** `Payment Service` rezervasyon çağrısı + `payment.succeeded` / `payment.reservation_release` OutboxWorker yönlendirmesi + gerçek PostgreSQL/cross-service testleri.


## 7. Gap Closures & Refined Architecture (Phase 4.3.1.1)

### 7.1 Durable Crash Recovery (Processing Intent)
- `payments` tablosuna dayanıklı koordinasyon alanları eklenir (public `PaymentStatus` enum'ı korunur):
  - `processing_state`: `'none' | 'reserving' | 'reserved' | 'completed' | 'abandoned'` (varsayılan `'none'`)
  - `processing_result`: `'success' | 'failed' | null`
  - `processing_failure_reason`: `varchar(500) | null`
- **Akış:**
  1. `PATCH /payments/:id/process` çağrısında önce atomik `UPDATE payments SET processing_state = 'reserving', processing_result = :result, processing_failure_reason = :reason WHERE id = :id AND user_id = :userId AND status = 'pending' AND processing_state = 'none'` çalıştırılır.
  2. Ardından `Order Service` `POST /internal/orders/:orderId/reserve-payment` çağrılır.
  3. Rezervasyon başarılı olunca lokal transaction içinde `Payment` `pending -> success|failed`, `processing_state = 'completed'` güncellenir ve ilgili `OutboxEvent` kayıtları yazılır.
  4. **Crash Recovery:** Süreç yeniden başladığında recovery worker `status = 'pending' AND processing_state IN ('reserving', 'reserved')` kayıtlarını bulur, `reserve-payment` (idempotent) + lokal transaction adımını tamamlar. TTL/zaman aşımı ile otomatik rezervasyon bırakılmaz.

### 7.2 Delayed Reservation Fencing (`order_payment_reservations`)
- `order-service` tarafında `order_payment_reservations (payment_id uuid PK, order_id uuid, state enum('reserved','paid','released'), created_at, updated_at)` tablosu tutulur.
- `reserve-payment`: `order_payment_reservations` içinde `payment_id` zaten `released` veya `paid` ise `409 Conflict` döner; böylece gecikmiş bir `reserve-payment` isteği serbest bırakılmış bir siparişi tekrar rezerve edemez.
- `release-payment`: yalnızca `orders.payment_reservation_id = :paymentId` ve `order_payment_reservations.state = 'reserved'` iken `payment_reservation_id = NULL` ve `state = 'released'` yapar; başka bir aktif rezervasyonu asla temizlemez.

### 7.3 Internal Authentication
- `backend/incident-service/src/auth/guards/internal-service.guard.ts` desenine birebir uygun olarak **`X-Service-Key`** (`x-service-key`) başlığı, **`INTERNAL_SERVICE_KEY`** ortam değişkeni, çoklu başlık reddi (`includes(',')`) ve `timingSafeEqual` kullanılır.

### 7.4 Outbox Delivery Independence
- Başarısız ödemede iki bağımsız `OutboxEvent` kaydı oluşturulur: `payment.failed` (Incident Service) ve `payment.reservation_release` (Order Service). Her biri `(eventType, aggregateId)` unique kısıtı ile bağımsız işlenir; bir hedefin hatası diğerini etkilemez.

### 7.5 Incremental Implementation Sequence
- **Phase 4.3.2:** Order Service rezervasyon (`payment_reservation_id`, `order_payment_reservations`) ve dahili uçlar (`X-Service-Key`).
- **Phase 4.3.3:** Payment Service dayanıklı `processing_state` koordinasyonu ve recovery.
- **Phase 4.3.4:** `payment.succeeded` ve `payment.reservation_release` Outbox entegrasyonu.
- **Phase 4.3.5:** Recovery ve retry doğrulaması.
- **Phase 4.3.6:** Gerçek cross-service entegrasyon testleri.


### 7.6 Final State & Failure Matrix

| Senaryo | Kalıcı Durum & Kurtarma | Korunan İş Kuralı |
|---|---|---|
| 1. Rezervasyon öncesi çökme | `processing_state='reserving'`; recovery worker `reserve-payment` + lokal tx'i tamamlar | İşlem kaybolmaz |
| 2. Rezervasyon sonrası çökme | `orders.payment_reservation_id = paymentId`, `processing_state='reserving'|'reserved'`; recovery worker tamamlar | Rezerve sipariş iptal edilemez |
| 3. Rezervasyon HTTP yanıtı kayboldu | `reserve-payment` idempotent; tekrar çağrıda `200 OK` döner | Çift rezervasyon oluşmaz |
| 4. İptal yarışı kazandı | `orders.status='cancelled'`; `reserve-payment` `409` döner, ödeme `pending` kalır | İptal edilmiş sipariş ödenemez |
| 5. Rezervasyon yarışı kazandı | `orders.payment_reservation_id = paymentId`; `cancel` `409` döner | Rezerve sipariş iptal edilemez |
| 6. Eş zamanlı success & failure | İlk `UPDATE ... WHERE processing_state='none'` kazanır, diğeri `409` alır | Ödeme yalnızca bir kez işlenir |
| 7. Payment tx rollback | `processing_state='reserved'` kalır; recovery worker lokal tx'i yeniden dener | Outbox ve Payment atomik kalır |
| 8. Başarılı ödeme, Order Service kapalı | `payment.succeeded` Outbox'ta bekler, `OutboxWorker` üstel geri çekilmeyle iletir | Sipariş nihayetinde `paid` olur |
| 9. Başarısız ödeme, Order Service kapalı | `payment.failed` Incident'a gider; `payment.reservation_release` Outbox'ta bekler | İki hedef birbirinden bağımsızdır |
| 10. Çift `payment.succeeded` teslimatı | `mark-paid` zaten `paid` + aynı `paymentId` için idempotent `200 OK` döner | Geçersiz durum geçişi olmaz |
| 11. Çift `release-payment` teslimatı | `release-payment` zaten `released` için idempotent `200 OK` döner | Hata üretmez |
| 12. Release sonrası gecikmiş `reserve` | `order_payment_reservations.state='released'` olduğu için `409 Conflict` döner | Eski istek siparişi tekrar kilitlemez |
| 13. Başka rezervasyona eski `release` | `WHERE payment_reservation_id = :paymentId` eşleşmediği için aktif rezervasyona dokunmaz | Aktif rezervasyon silinmez |
| 14. Worker yeniden başlatma | Recovery ve Outbox worker'lar DB'deki kalıcı durumdan devam eder | Bellek içi duruma bağımlılık yok |
| 15. Retry tükenmesi | Outbox `failed` (terminal) olur; operasyonel görünürlük/manuel müdahale gerekir | Koşulsuz teslimat iddia edilmez |


## Phase 4.3.5.1 — Recovery Safety Corrections

- **Safe Abandonment:** `PaymentRecoveryWorker` only transitions a `reserving` payment to `abandoned` on `RemoteReservationRejectedException` (verified NestJS JSON `404`/`409` from `OrderService`). Local `ConflictException`/`NotFoundException` and ambiguous remote `409` responses schedule retries instead. `abandonReservingPayment` atomically sets `processing_state = abandoned` and persists a `payment.reservation_release` `OutboxEvent` in the same transaction. Abandoned payments remain publicly `pending` and cannot be restarted.
- **Lease Fencing:** `claimBatch()` assigns a unique `claimToken` per claimed payment (`recovery_locked_by`). `renewLease`, `markReservationAcquired`, `finalizeCoordinatedPayment`, `abandonReservingPayment`, and retry updates enforce `recovery_locked_by = :claimToken` and non-terminal state predicates.
- **Response & Intent Validation:** `reserveOrderForPayment` validates `status === 'confirmed'`, `id`, `userId`, and `paymentReservationId`. `finalizeCoordinatedPayment` validates `processingResult` (`success` | `failed`) and non-empty `processingFailureReason` for `failed` without silent fallback.
- **Retry & Outbox Replay Limitation:** Worker retries use exponential backoff (`5s..300s`) guarded by `status = 'pending'`. `OutboxWorker` marks terminal failures as `failed` and logs `outbox_event_max_attempts_reached`. No unrestricted public replay endpoint exists; operational recovery replays terminal `outbox_events` by resetting `status = 'pending'`, `attempts = 0`, `next_attempt_at = NOW()` while preserving the original `id`, `event_type`, and `aggregate_id`.
