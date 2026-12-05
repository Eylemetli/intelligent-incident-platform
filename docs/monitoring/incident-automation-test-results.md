# Automatic Incident Management – Test Results

## 1. Amaç

Monitoring sistemlerinden gelen alarmların otomatik olarak Incident kayıtlarına dönüştürülmesi, tekrarlanan bildirimlerin yönetilmesi ve sistem arızaları giderildiğinde ilgili Incident kayıtlarının otomatik olarak çözümlenmesi amaçlanmıştır.

## 2. Gerçekleştirilen geliştirmeler

- IncidentSource enum yapısı oluşturuldu: manual, application, monitoring.
- Monitoring alarmları için fingerprint, alertName ve alertStartsAt alanları eklendi.
- POST /incidents/alerts endpoint'i geliştirildi.
- InternalServiceGuard ile servisler arası iletişim güvenliği sağlandı.
- Fingerprint ve başlangıç zamanı üzerinden alarm tekilleştirme mekanizması oluşturuldu.
- Firing ve resolved alarm durumları yönetildi.
- Tekrarlanan alarmların yeni Incident oluşturması engellendi.
- Çözümlenmiş Incident kayıtlarının yeniden açılması engellendi.
- Eşzamanlı işlemler için unique index ve koşullu güncelleme mekanizmaları kullanıldı.
- Manuel ve uygulama kaynaklı Incident oluşturma işlemleri ayrıştırıldı.

## 3. Fonksiyonel testler

| Test senaryosu | Sonuç |
|---|---|
| Yeni firing alarmı | Başarılı |
| Tekrarlanan firing alarmı | Başarılı |
| Resolved alarmı | Başarılı |
| Tekrarlanan resolved alarmı | Başarılı |
| Resolved sonrasında gelen firing alarmı | Başarılı |
| Farklı başlangıç zamanına sahip aynı alarm | Başarılı |
| Resolved alarmının firing alarmından önce gelmesi | Başarılı |
| Geçersiz alarm tarihleri | Başarılı |
| Yetkisiz servis isteği | Başarılı |
| Manuel Incident oluşturma | Başarılı |
| Application Incident oluşturma | Başarılı |
| Çözümlenmiş Incident kaydını yeniden açma isteği | 409 Conflict |

## 4. Eşzamanlılık testleri

| Senaryo | İstek sayısı | Oluşan kayıt |
|---|---:|---:|
| Aynı firing alarmı | 20 | 1 |
| Aynı resolved alarmı | 20 | 1 |
| Karışık firing ve resolved alarmı | 20 | 1 |
| Aynı application event | 20 | 1 |

Manuel durum güncellemesi ile otomatik resolved işleminin eşzamanlı gerçekleşmesi de test edilmiştir. Çözümlenmiş Incident kayıtlarının yeniden açılmadığı doğrulanmıştır.

## 5. Tarih ve saat dilimi standardizasyonu

Testler sırasında PostgreSQL timestamp without time zone kolonları ile Node.js Date nesnelerinin kullanımı arasında üç saatlik zaman farkı tespit edilmiştir.

Incident Service üzerinde aşağıdaki kolonlar timestamptz tipine dönüştürülmüştür:

- created_at
- updated_at
- resolved_at

Payment Service üzerinde:

- payments.created_at
- payments.updated_at
- outbox_events.created_at
- outbox_events.next_attempt_at
- outbox_events.sent_at
- outbox_events.locked_at

Migration öncesinde veritabanı yedeği alınmıştır. Geçmiş kayıtlar, önceki yazım biçimleri dikkate alınarak dönüştürülmüştür.

| Kontrol | Migration öncesi | Migration sonrası |
|---|---|---|
| Payment kayıt sayısı | 28 | 28 |
| Outbox kayıt sayısı | 16 | 16 |
| Payment ve Outbox tarih kolonları | timestamp | timestamptz |
| Outbox örnek gönderim süresi | 3 saat 8,234 saniye | 8,234 saniye |

Mevcut primary key, unique index ve sorgu indexlerinin korunduğu doğrulanmıştır.

## 6. Outbox regresyon testleri

### Normal gönderim

- Event durumu: sent
- Başarısız deneme sayısı: 0
- Gönderim süresi: 3,028 saniye
- Worker kilit alanları: NULL
- Sonuç: Başarılı

### Retry ve yeniden gönderim

Incident Service durdurularak servis erişilemezliği simüle edilmiştir.

- Başarısız deneme sayısı: 4
- Planlanan gönderim zamanı: 20:47:50.553 UTC
- Gerçek gönderim zamanı: 20:48:00.280 UTC
- Gönderim gecikmesi: 9,727 saniye
- Son durum: sent
- Sonuç: Başarılı

### Lease timeout ve recovery

Süresi dolmuş Worker kilidi veritabanı üzerinden simüle edilmiştir.

- Event başlangıç durumu: processing
- Event son durumu: sent
- Recovery sonrası gönderim süresi: 2,661 saniye
- Kilit alanları: NULL
- Sonuç: Başarılı

### Çoklu Worker

İki Payment Service instance'ı aynı veritabanına bağlanmıştır.

- Birinci instance: 3003
- İkinci instance: 3013
- Event'i işleyen gözlemlenen instance: 3003
- Oluşan Incident sayısı: 1
- Sonuç: Başarılı

## 7. Veri bütünlüğü kontrolleri

- Tekrarlanan monitoring alarm kayıtları bulunmadı.
- Tekrarlanan application event kayıtları bulunmadı.
- Incident kaynak alanlarında tutarsızlık bulunmadı.
- Incident durum ve resolvedAt alanlarında tutarsızlık bulunmadı.
- Outbox tarih sıralamasında tutarsızlık bulunmadı.
- Worker kilit alanlarında tutarsızlık bulunmadı.
- Payment tarih alanlarında tutarsızlık bulunmadı.
- Mevcut indexler korundu.

## 8. Test kapsamı ve sınırlamalar

- Testler yerel geliştirme ortamında gerçekleştirilmiştir.
- Eşzamanlılık testleri tüm olası işlem sıralamalarını garanti etmez.
- Recovery testi gerçek Worker çökmesi yerine süresi dolmuş kilit simülasyonu ile gerçekleştirilmiştir.
- Exponential backoff sürelerinin tamamı çalışma zamanı loglarından doğrulanmamıştır.
- Geçmiş tarih dönüşümleri mevcut veritabanındaki kayıtların tarihsel yazım biçimlerine dayanmaktadır.
- Veritabanı yedeğinin okunabilirliği kontrol edilmiş ancak tam geri yükleme testi yapılmamıştır.
- Gerçek Prometheus, Alertmanager ve n8n entegrasyonu sonraki aşamalarda gerçekleştirilecektir.

## 9. Sonuç

Otomatik Incident oluşturma, alarm tekilleştirme, durum yönetimi, eşzamanlı istek yönetimi ve Outbox mekanizmasının test edilen senaryolarda başarılı şekilde çalıştığı doğrulanmıştır. Saat dilimi kaynaklı tutarsızlıklar giderilmiş ve tarih kolonları standartlaştırılmıştır.

## 10. Unit Test, Coverage ve Build Sonuçları

| Metrik | Incident Service | Payment Service |
|---|---:|---:|
| Test Suites | 8/8 | 9/9 |
| Tests | 78/78 | 93/93 |
| Statement Coverage | %52,36 | %67,45 |
| Branch Coverage | %62,18 | %71,74 |
| Function Coverage | %55,93 | %63,33 |
| Line Coverage | %52,76 | %68,07 |
| Build | Başarılı | Başarılı |

Toplam 17 test suite ve 171 unit test başarıyla tamamlanmıştır. Her iki servisin build işlemi hatasız gerçekleştirilmiştir.

Eksik test kapsamlarının iyileştirilmesi, projenin 52. maddesinde gerçekleştirilecektir.