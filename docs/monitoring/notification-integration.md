# Incident Notification Integration

## 1. Amaç

Sistemde tespit edilen arızaların ilgili kişilere otomatik olarak bildirilmesi ve arıza çözümlendiğinde bilgilendirme yapılması amaçlanmaktadır.

Bildirim sistemi NestJS, PostgreSQL ve n8n kullanılarak geliştirilmiştir. Bildirim kanalları olarak Email ve Telegram kullanılmaktadır.

## 2. Sistem Mimarisi

Bildirim süreci aşağıdaki sırayla çalışmaktadır:

1. Alarm, n8n Alertmanager Webhook workflow'una ulaşır.
2. Alarm verileri doğrulanır ve normalize edilir.
3. Incident Service üzerinden arıza kaydı oluşturulur veya güncellenir.
4. Bildirim kayıtları PostgreSQL kuyruğuna eklenir.
5. Notification Worker gönderilmeyi bekleyen bildirimleri alır.
6. Notifications sub-workflow ilgili kanal üzerinden bildirim gönderir.
7. Bildirim sonucu veritabanına kaydedilir.

Incident kaydı ve bildirim kuyruğu kayıtları aynı veritabanı transaction'ı içerisinde oluşturulmaktadır.

## 3. Severity Bazlı Bildirim Kuralları

| Severity | Email | Telegram |
|---|---|---|
| LOW | Hayır | Hayır |
| MEDIUM | Evet | Hayır |
| HIGH | Evet | Evet |
| CRITICAL | Evet | Evet |

Bu kurallar arıza açılış ve çözüm bildirimleri için uygulanmaktadır.

## 4. Veritabanı Tasarımı

Bildirim kayıtları `notification_deliveries` tablosunda tutulmaktadır.

| Kolon | Açıklama |
|---|---|
| id | Bildirim kaydının benzersiz kimliği |
| incident_id | İlişkili incident kaydı |
| event_type | opened veya resolved |
| channel | email veya telegram |
| status | Bildirim durumu |
| attempts | İşleme denemesi sayısı |
| last_error | Son hata bilgisi |
| next_attempt_at | Sonraki deneme zamanı |
| locked_at | Kilit alınma zamanı |
| locked_by | Kilit kimliği |
| created_at | Oluşturulma zamanı |
| updated_at | Güncellenme zamanı |
| sent_at | Başarılı gönderim zamanı |

Bildirim durumları:

- pending: Gönderilmeyi bekliyor.
- processing: Worker tarafından işleniyor.
- sent: Başarıyla gönderildi.
- failed: Gönderim başarısız oldu.

## 5. Idempotency ve Eş Zamanlı İşleme

Aynı incident, event type ve channel kombinasyonu için birden fazla bildirim kaydı oluşturulması unique constraint ile engellenmektedir.

Unique constraint:

`uq_notification_incident_event_channel`

Birden fazla worker'ın aynı bildirimi eş zamanlı olarak almasını engellemek için PostgreSQL `FOR UPDATE SKIP LOCKED` mekanizması kullanılmaktadır.

Bildirim durumunun güncellenmesi sırasında kilit kimliği ve kilit geçerlilik süresi kontrol edilmektedir.

## 6. Internal API Endpoint'leri

| Method | Endpoint | Amaç |
|---|---|---|
| POST | /notifications/internal/claim | Bekleyen bildirimleri almak |
| POST | /notifications/internal/:id/renew | Kilit süresini yenilemek |
| PATCH | /notifications/internal/:id/sent | Başarılı gönderimi kaydetmek |
| PATCH | /notifications/internal/:id/failed | Başarısız gönderimi kaydetmek |

Endpoint'ler InternalServiceGuard ile korunmaktadır.

Servisler arası kimlik doğrulama için `X-Service-Key` header'ı kullanılmaktadır.

## 7. Retry ve Hata Yönetimi

Notification Worker her 10 saniyede bir çalışacak şekilde yapılandırılmıştır.

- Batch size: 5
- Maksimum deneme sayısı: 5
- Kilit geçerlilik süresi: 60 saniye
- Başlangıç retry süresi: 10 saniye
- Maksimum retry gecikmesi: 300 saniye

Başarısız bildirimler exponential backoff yaklaşımıyla yeniden denenmektedir.

Kilit süresi dolan bildirimler tekrar işlenebilir duruma getirilmektedir. Maksimum deneme sayısına ulaşan bildirimler otomatik olarak yeniden alınmamaktadır.

Email ve Telegram gönderimleri birbirinden bağımsız olarak yönetilmektedir.

## 8. Bildirim Sıralaması

Aynı incident ve bildirim kanalı için açılış bildirimi tamamlanmadan çözüm bildiriminin gönderilmesi engellenmektedir.

Açılış bildirimi maksimum deneme sayısına ulaşarak başarısız olduğunda çözüm bildiriminin işlenmesine izin verilmektedir.

## 9. n8n Workflow'ları

### Incident Automation - Alertmanager Webhook

Alarm verilerini kabul eder, doğrular ve Incident Service'e iletir.

Export dosyası:

`infrastructure/n8n/workflows/alertmanager-webhook.json`

### Incident Automation - Notification Worker

Bildirim kuyruğunu düzenli olarak kontrol eder, bildirimleri işler ve gönderim sonuçlarını kaydeder.

Export dosyası:

`infrastructure/n8n/workflows/notification-worker.json`

### Incident Automation - Notifications

Bildirim mesajlarını hazırlar ve ilgili kanal üzerinden gönderir.

Export dosyası:

`infrastructure/n8n/workflows/notifications.json`

## 10. Kurulum ve Güvenlik

Workflow dosyaları n8n ortamına import edildikten sonra aşağıdaki credential'lar oluşturulmalı ve ilgili node'lara bağlanmalıdır:

- Alertmanager Webhook Auth
- Incident Service Internal Auth
- Incident Email SMTP
- Incident Telegram Bot

Export dosyalarındaki aşağıdaki placeholder değerler ortamın gerçek değerleriyle değiştirilmelidir:

- YOUR_SMTP_EMAIL
- YOUR_RECIPIENT_EMAIL
- YOUR_TELEGRAM_CHAT_ID

Notification Worker içerisindeki Execute Sub-workflow node'unda import edilen Notifications workflow'u yeniden seçilmelidir.

Gerçek şifreler, Telegram bot token'ları ve servis anahtarları Git repository içerisinde tutulmamalıdır.

## 11. Test Sonuçları

| Test senaryosu | Sonuç |
|---|---|
| Email gönderimi | Başarılı |
| Telegram gönderimi | Başarılı |
| LOW bildirim kontrolü | Başarılı |
| MEDIUM kanal kontrolü | Başarılı |
| HIGH kanal kontrolü | Başarılı |
| CRITICAL kanal kontrolü | Başarılı |
| Mükerrer incident kontrolü | Başarılı |
| Mükerrer bildirim kaydı kontrolü | Başarılı |
| Eş zamanlı bildirim claim işlemi | Başarılı |
| Transaction rollback kontrolü | Başarılı |
| Başarısız Telegram gönderiminin yeniden denenmesi | Başarılı |
| Maksimum deneme sayısı kontrolü | Başarılı |
| Süresi dolan kilitlerin geri kazanılması | Başarılı |
| Açılış ve çözüm bildirimi sıralaması | Başarılı |
| Incident Service erişim hatası | Başarılı |
| Otomatik worker çalışması | Başarılı |
| Uçtan uca firing alarm testi | Başarılı |
| Uçtan uca resolved alarm testi | Başarılı |
| Geç gelen firing alarmı kontrolü | Başarılı |
| Mikroservis build kontrolleri | Başarılı |
| Mikroservis unit testleri | Başarılı |

## 12. Mevcut Sınırlamalar

- Gerçek Prometheus ve Alertmanager entegrasyonu henüz tamamlanmamıştır. Alarm testleri Alertmanager formatına uygun örnek isteklerle gerçekleştirilmiştir.
- Otomatik bildirimler mevcut aşamada monitoring kaynaklı incident kayıtları için oluşturulmaktadır.
- Bildirim kayıtlarının tekilleştirilmesi sağlanmaktadır ancak harici sağlayıcıya yapılan gönderimlerde exactly-once garantisi bulunmamaktadır.
- Bildirim gönderildikten sonra veritabanı güncellemesi başarısız olursa tekrar gönderim gerçekleşebilir.
- Harici bildirim gönderimi kilit süresini aşabilir.
- Eski worker kilidinin reddedilmesine ilişkin test kapsamı genişletilmelidir.
- Maksimum deneme sayısına ulaşan bildirimler için manuel yeniden gönderim mekanizması henüz bulunmamaktadır.
- Worker execution geçmişinin saklama politikası ilerleyen aşamalarda yapılandırılmalıdır.
- Production ortamına yönelik TLS, ağ güvenliği ve yük testleri ilerleyen aşamalarda ele alınacaktır.

## 13. Sonuç

Kalıcı bildirim kuyruğu, severity bazlı kanal seçimi, otomatik bildirim gönderimi, retry mekanizması, eş zamanlı işleme kontrolü ve arıza çözüm bildirimleri başarıyla geliştirilmiştir.

Sistem, n8n webhook'undan başlayan alarm işleme sürecini Email ve Telegram bildirimlerine kadar otomatik olarak gerçekleştirebilmektedir.