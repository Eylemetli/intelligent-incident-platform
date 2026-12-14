# Order Management Security Review (Phase 3.6)

## 1. Verified Permission Matrix

| İşlem | `admin` | `manager` | `developer` | Sahiplik Kısıtı |
|---|---|---|---|---|
| Sipariş Listeleme (`GET /orders`) | Evet | Evet | Evet | Yalnızca kendi siparişleri |
| Sipariş Detayı (`GET /orders/:id`) | Evet | Evet | Evet | Yalnızca kendi siparişi (`404` döner) |
| Sipariş Oluşturma (`POST /orders`) | Evet | Evet | Evet | `userId` JWT `sub` üzerinden atanır |
| Sipariş Onaylama (`PATCH /orders/:id/confirm`) | Evet | Evet | Hayır (`403`) | Yalnızca kendi `pending` siparişi |
| Sipariş İptal (`PATCH /orders/:id/cancel`) | Evet | Evet | Evet | Yalnızca kendi `pending` / `confirmed` siparişi |

## 2. Layered Security Controls

- **Frontend UI:** `PERMISSIONS.ORDERS_CONFIRM_OWN` ve `PERMISSIONS.ORDERS_CANCEL_OWN` ile `OrderActions` buton görünürlüğü yönetilir; bilinmeyen roller fail-closed reddedilir.
- **Next.js BFF (`/api/orders/**`):**
  - `getSessionTokenFromRequest` ile `HttpOnly` cookie okunur; eksik oturumda `401`.
  - Tüm mutasyonlar (`POST`, `PATCH`) `validateSameOrigin` ile CSRF korumalıdır (`403`).
  - `POST /api/orders` `validateJsonContentType` (`415`) ve `.strict()` Zod şeması (`userId`, `orderNumber`, `status` reddedilir) uygular.
  - `[id]` rotaları `orderIdParamSchema` (UUID) doğrulaması yapar (`400`).
  - `Cache-Control: no-store` uygulanır; `503` kesintisinde oturum cookie'si korunur.
- **Backend (`backend/order-service`):** `JwtAuthGuard` + `RolesGuard` + `OrdersService` `where: { id, userId }` sorguları ile sahiplik ve IDOR koruması sağlar (yabancı ve olmayan siparişler `404` döner).

## 3. Session & Cache Isolation

- `orderKeys.list(userId)` ve `orderKeys.detail(userId, orderId)` kullanıcı kimliğine göre ayrıştırılmıştır.
- Çıkış (`DELETE /api/session`) sırasında `queryClient.clear()` ile tüm kullanıcı önbelleği temizlenir.

## 4. Backend Concurrency & Race-Condition Fix (Phase 3.6.2)

- **Dosya:** `backend/order-service/src/orders/orders.service.ts` (`cancel` ve `confirm`).
- **Önceki Bulgu:** Her iki metot da atomik olmayan `findOne` + `save` (read-then-save) kullanıyordu.
- **Uygulanan Çözüm:** Her iki metot da PostgreSQL üzerinde koşullu atomik `UPDATE ... WHERE id = :id AND userId = :userId AND status ... RETURNING *` (`createQueryBuilder().update(Order)...`) kullanacak şekilde güncellendi:
  - `confirm`: yalnızca `status = 'pending'` iken `confirmed` yapar.
  - `cancel`: yalnızca `status IN ('pending', 'confirmed')` iken `cancelled` yapar.
  - Etkilenen satır `0` ise `findOne({ where: { id, userId } })` ile `404` (yok/yabancı) veya `409` (uygun olmayan durum) ayrımı korunur.
- **Kalan Sınırlama:** Gerçek PostgreSQL üzerinde eş zamanlı yarış durumu E2E testi için `DB_PASSWORD` ortam değişkeni gereklidir.

## 5. Intermittent Logout Test Note

- Önceki paralel/yoğun çalıştırmalarda görülen aralıklı desktop logout zaman aşımı (`--workers=1` ile tekrarlanabilir değildir) kök nedeni doğrulanmamış olarak kayıt altındadır.


## 6. Phase 3.7–3.8 Real E2E & Concurrency Verification Summary

- Gerçek PostgreSQL (`iip_test_order_<ts>`) üzerinde 5 eş zamanlılık regresyon testi (`7/7` toplam) ve gerçek Auth + Order Service + Next.js BFF üzerinde `12/12` gerçek E2E testi başarıyla doğrulanmıştır.
- `create-order-dialog.tsx` içindeki `watch("currency")` React Compiler ESLint uyarısı ve önceki paralel logout zaman aşımı notu açık sınırlamalar olarak korunmaktadır.
