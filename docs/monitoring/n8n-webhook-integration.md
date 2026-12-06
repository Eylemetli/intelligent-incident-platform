# n8n Alertmanager Webhook Integration

## 1. Amaç

Monitoring sisteminden gelen alarmların n8n üzerinden doğrulanması, dönüştürülmesi ve Incident Service'e iletilerek otomatik olay yönetiminin gerçekleştirilmesi amaçlanmıştır.

## 2. Kullanılan teknolojiler

- n8n Community Edition
- Docker
- NestJS
- PostgreSQL
- REST API
- Header Authentication
- Postman

## 3. Workflow mimarisi

Workflow adı: Incident Automation - Alertmanager Webhook

İşlem sırası:

1. Webhook: Alarm verilerini kabul eder.
2. Validate Alert Payload: Zorunlu alanları, veri tiplerini, alan uzunluklarını ve tarih formatlarını kontrol eder.
3. Is Payload Valid: Geçersiz istekleri ayırır.
4. Normalize Alerts: Alarm verilerini Incident Service DTO formatına dönüştürür.
5. Send Alert to Incident Service: Her alarmı HTTP POST isteğiyle backend'e iletir.
6. Evaluate Incident Responses: Başarılı ve başarısız sonuçları birleştirir.
7. Are All Alerts Processed: İşlem sonucunu değerlendirir.
8. Respond to Webhook: Uygun HTTP yanıtını döndürür.

## 4. Endpoint bilgileri

| Endpoint | Adres |
|---|---|
| Test Webhook | http://localhost:5678/webhook-test/alertmanager |
| Production Webhook | http://localhost:5678/webhook/alertmanager |
| Incident Service | http://host.docker.internal:3004/incidents/alerts |

HTTP metodu: POST

## 5. Güvenlik

Webhook erişimi X-Webhook-Key başlığıyla korunmaktadır.

n8n ile Incident Service arasındaki iletişim X-Service-Key başlığıyla doğrulanmaktadır.

Anahtarlar n8n Credentials üzerinden yönetilmektedir. Gerçek anahtar değerleri kaynak kod içerisinde tutulmamalıdır.

Credential isimleri:

- Alertmanager Webhook Auth
- Incident Service Internal Auth

## 6. Hata yönetimi

| HTTP kodu | Açıklama |
|---|---|
| 200 | Tüm alarmlar başarıyla işlendi. |
| 400 | Geçersiz alarm verisi. |
| 401/403 | Yetkisiz erişim. |
| 502 | Incident Service iletişim veya işlem hatası. |

Birden fazla alarm içeren isteklerde başarılı ve başarısız işlemlerin sayıları ayrı ayrı hesaplanmaktadır.

Geçersiz veri içeren alarm paketleri backend'e iletilmeden reddedilmektedir.

## 7. Incident yaşam döngüsü

Alarm kayıtları fingerprint ve startsAt değerlerinin birleşimiyle tekilleştirilmektedir.

- Yeni firing alarmı Incident oluşturur.
- Tekrarlanan firing alarmı yeni kayıt oluşturmaz.
- Resolved alarmı mevcut Incident kaydını çözümler.
- Tekrarlanan resolved alarmı ilk çözüm zamanını değiştirmez.
- Geç gelen firing alarmı çözümlenmiş Incident kaydını yeniden açmaz.
- Aynı fingerprint ile farklı başlangıç zamanında gelen alarm yeni Incident oluşturur.

## 8. Test sonuçları

| Test senaryosu | Sonuç |
|---|---|
| Geçerli alarm oluşturma | Başarılı |
| Tekrarlanan firing | Başarılı |
| Resolved alarmı | Başarılı |
| Geç gelen firing | Başarılı |
| Tekrarlanan resolved | Başarılı |
| Alarmın yeniden oluşması | Başarılı |
| Çoklu alarm işleme | Başarılı |
| Kısmi başarısızlık ve yeniden gönderim | Başarılı |
| Veritabanı kayıt tutarlılığı | Başarılı |
| Yetkisiz webhook erişimi | Başarılı |
| Alan uzunluğu doğrulaması | Başarılı |
| Boş alarm listesi | Başarılı |
| Severity doğrulaması | Başarılı |
| Saat dilimi doğrulaması | Başarılı |
| Tarih sıralaması doğrulaması | Başarılı |
| Incident Service erişim hatası | Başarılı |
| Incident Service yeniden başlatma | Başarılı |
| Production webhook | Başarılı |

Kısmi başarısızlık testi, alan uzunluğu doğrulaması güçlendirilmeden önce gerçekleştirilmiştir. Sonraki regresyon testlerinde geçersiz verilerin n8n tarafından reddedildiği doğrulanmıştır.

## 9. Workflow kurulumu

Workflow export dosyası:

`infrastructure/n8n/workflows/alertmanager-webhook.json`

Yeni ortamda kurulum:

1. n8n ortamını başlat.
2. JSON dosyasını Import from file seçeneğiyle yükle.
3. Gerekli credential kayıtlarını oluştur ve ilgili node'lara bağla.
4. Incident Service adresini ortama uygun şekilde düzenle.
5. Test webhook üzerinden doğrulama yap.
6. Workflow'u Publish et.

## 10. Mevcut sınırlamalar

- Testler simüle edilmiş Alertmanager verileriyle gerçekleştirilmiştir.
- Gerçek Prometheus ve Alertmanager entegrasyonu sonraki aşamalarda yapılacaktır.
- Kubernetes servis adresleri henüz kullanılmamaktadır.
- TLS ve production ortamı ağ güvenliği sonraki aşamalarda yapılandırılacaktır.
- Backend kaynaklı başarısız yanıtlar şu anda genel olarak 502 ile karşılanmaktadır.
- Tarih doğrulaması tüm takvimsel sınır durumlarını kapsamamaktadır.

## 11. Sonuç

n8n tabanlı otomatik Incident yönetiminin webhook altyapısı tamamlanmıştır. Alarm doğrulama, veri dönüşümü, güvenli servis iletişimi, otomatik Incident oluşturma, çözümleme ve hata yönetimi başarıyla test edilmiştir.