# Design System

**Uygulama:** IncidentOps (`frontend/`)  
**Altyapı:** Tailwind CSS v4 (`@theme inline`), CSS değişkenleri (`src/app/globals.css`), `next-themes` (`class` stratejisi), shadcn/ui + Lucide ikonları

---

## 1. Tema ve Renk Token'ları

Tema geçişi `html` elementi üzerindeki `.dark` sınıfı ve `incidentops-theme` (`localStorage`) anahtarı ile yönetilir (`defaultTheme="system"`, `enableSystem`).

| Token | Açık Tema (`:root`) | Anlam / Kullanım |
|---|---|---|
| `--background` | `#f4f6fb` | Sayfa arka planı |
| `--foreground` | `#0d1321` | Ana metin rengi |
| `--card` | `#ffffff` | Kart ve panel yüzeyi |
| `--primary` | `#3730a3` | Birincil aksiyonlar ve aktif vurgu |
| `--secondary` | `#e7ebf4` | İkincil yüzeyler |
| `--muted` / `--muted-foreground` | `#eef1f6` / `#3d4a63` | Yardımcı yüzey ve ikincil metin |
| `--border` | `#d5dbe7` | Kenarlıklar ve ayırıcılar |
| `--success` | `#047857` | Başarılı / sağlıklı durumlar |
| `--warning` | `#b45309` | Uyarı / orta önem durumları |
| `--critical` / `--destructive` | `#b91c1c` | Kritik / hata durumları |

---

## 2. Tipografi ve Yüzeyler

- **Yazı Tipleri:** `Geist` (`--font-sans`) ve `Geist Mono` (`--font-mono`), `src/app/layout.tsx` üzerinden yüklenir.
- **Gölgeler:** Paneller için `--shadow-panel` (`shadow-panel` utility) kullanılır.
- **Yuvarlatma:** `--radius` tabanlı `--radius-sm` .. `--radius-4xl` ölçeği.

---

## 3. Yerleşim ve Bileşen Kuralları

- **Kabuk:** Masaüstünde daraltılabilir (`collapsible="icon"`) sabit yan menü (`AppSidebar`), mobilde `768px` altında `Sheet` tabanlı çekmece navigasyon.
- **Durum Rozetleri:** `incident-badges.tsx` içinde önem derecesi (`low`, `medium`, `high`, `critical`) ve olay durumu (`open`, `investigating`, `resolved`) için semantik rozetler.
- **Boş Durumlar:** API entegrasyonu öncesinde son olaylar tablosu `"Olay verileri henüz alınmadı."` mesajını, liste boş geldiğinde `"Gösterilecek olay bulunmuyor."` mesajını gösterir.
