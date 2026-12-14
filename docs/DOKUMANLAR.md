# Doküman Koleksiyonları ve Arama (RAG) — Yönetici Kılavuzu

Kurumun datasheet, başvuru kılavuzu (reference manual), errata, register haritası ve kodlama standartları Gateway'de
**koleksiyonlar** hâlinde tutulur. Kullanıcılar sohbette **Kaynaklar** düğmesiyle koleksiyon seçer. Yanıtlar bulunan
parçalara dayanır ve `[1]`, `[2]` alıntılarıyla gelir. Ajan aynı koleksiyonlarda `search_docs` aracıyla arar.

## 1. Koleksiyon oluşturma ve doküman yükleme

**Yönetim → Dokümanlar**

1. **Kimlik** (küçük harf, rakam, tire: `stm32f4`, `kodlama-standardi`), **Ad** ve **Açıklama** girip *Oluştur*.
2. Koleksiyonu seçin. Dosyaları kutuya sürükleyin ya da *Dosya seç…* düğmesini kullanın. Dosya başına sınır 512 MB'tır.
3. Her doküman sırayla işlenir: okuma → parçalama → anahtar kelime dizini → (embedding sunucusu varsa) vektör.
   Durum sütununda ilerleme görünür (`sayfa 120/1749`).
4. *Parçalar* düğmesi ayrıştırılan metni gösterir. Tablo ve başlıkların düzgün geldiğini kontrol edin.
5. Bölümün en altındaki **Arama testi**, kullanıcıların ve ajanın göreceği sonuçları aynen gösterir. İki tür sorguyla
   deneyin: bir register adı (`USART_CR1`) ve bir doğal dil sorusu ("baud hızı nasıl hesaplanır").

| Tür | Okunan | Notlar |
|-----|--------|--------|
| PDF | Metin katmanı, sayfa numaraları, yer imleri (bölüm başlıkları) | Tekrarlayan üst/alt bilgi atılır. **Taranmış PDF'te metin yoktur** (OCR henüz yok); uyarıyla işaretlenir. Parola korumalı PDF okunmaz. |
| DOCX | Başlıklar, numaralı/madde listeler, tablolar, metin kutuları | Üst/alt bilgi, dipnot ve izlenen silmeler atlanır. Eski `.doc` desteklenmez; Word ile `.docx` olarak kaydedin. |
| XLSX | Her çalışma sayfası bir tablo | Formüllerin son hesaplanan değerleri okunur. Tarihler seri sayı olarak görünür. Eski `.xls` desteklenmez. |
| MD, TXT, CSV, kaynak kod, SVD | Metin olduğu gibi | UTF-8, UTF-16 ve Windows-1254 kodlamaları tanınır. |

Aynı dosya bir koleksiyona iki kez yüklenemez; içerik özeti (SHA-256) ile kontrol edilir. Özgün dosyalar
`<dataDir>/documents/` altında saklanır. Ayrıştırıcı güncellendiğinde dokümanı *Yeniden işle* (↻) ile baştan
işleyebilirsiniz; dosyayı yeniden yüklemeniz gerekmez.

**Ne yüklenmeli:** kullanılan MCU'nun başvuru kılavuzu, datasheet'i ve errata'sı; HAL/SDK kullanıcı kılavuzu; kurum
kodlama standardı ve sapma listesi; donanım şematiğinin pin tablosu (XLSX); iletişim protokolü şartnameleri.
Her ürün ailesi için ayrı bir koleksiyon açmak, aramanın isabetini artırır.

## 2. Arama nasıl çalışır

1. **Anahtar kelime (BM25, SQLite FTS5).** GPU gerektirmez, her zaman çalışır. Register ve alan adları gibi tam terimlerde
   en isabetli yöntemdir. `USART_CR1` gibi alt çizgili adlar tek öbek olarak aranır. Türkçe `ı/i` farkı ve aksanlar
   yok sayılır.
2. **Vektör (anlamsal).** `embedding` profilinde sunucu varsa her parçanın vektörü arka planda üretilir. Sorgu da
   vektöre çevrilip en yakın parçalar bulunur. Farklı kelimelerle sorulan soruları ve Türkçe soru + İngilizce doküman
   durumunu yakalar.
3. İki sonuç listesi **RRF** (karşılıklı sıra birleştirme) ile birleştirilir.
4. **Yeniden sıralama.** `rerank` profilinde sunucu varsa ilk 24 aday soruyla birlikte yeniden puanlanır. Bu adım
   isteğe bağlıdır.
5. Anahtar kelimeyle de doğrulanmayan, yalnızca vektörle bulunan parçalardan en fazla 3'ü tutulur. Böylece ilgisiz
   bağlam modele taşınmaz.

Sohbette en iyi 6 parça, soruyla birlikte modele verilir (yalnızca o tur için; sohbet geçmişine yazılmaz). Modele
kaynaklarda olmayan register, adres ya da zamanlama değerini uydurmaması söylenir. Kullanılan kaynaklar yanıtın
altında listelenir ve tıklanınca parça metni açılır.

## 3. Embedding ve yeniden sıralama sunucuları

**Kurulumla gelen sunucuda bu adım gerekmez.** Kurulum embedding ve rerank motorlarını (llama.cpp, işlemcide, portlar
8801 ve 8802) başlatır ve `yerel-embedding` / `yerel-rerank` sunucularını profillere kendisi bağlar. Model katmana
göre değişir: K0–K2'de Qwen3-Embedding-0.6B, K3–K4'te 4B ([MODELLER.md §2](MODELLER.md#2-donanım-katmanına-göre)).

Başka bir sunucu eklemek için **Modeller** sekmesinde sunucuyu ekleyip ilgili profilin zincirine koyun:

| Profil | Uç nokta | Önerilen model ([MODELLER.md](MODELLER.md)) | Yedek |
|--------|----------|---------------------------------------------|-------|
| `embedding` | `POST /v1/embeddings` (OpenAI uyumlu) | Qwen3-Embedding-4B/8B | bge-m3 (CPU'da da çalışır) |
| `rerank` | `POST /v1/rerank` (vLLM ve llama.cpp'nin Jina uyumlu biçimi) | Qwen3-Reranker-4B | bge-reranker-v2-m3 |

- **Sorgu talimatı.** Qwen3-Embedding sorguları `Instruct: … Query: …` biçiminde bekler; varsayılan talimat
  buna göredir. bge-m3 gibi talimatsız bir modele geçerseniz *Vektör ve yeniden sıralama* bölümünde
  *Talimatsız* seçin.
- **Model değişince.** Vektörler hangi modelle üretildiyse o modelin adıyla etiketlenir. Sorgu vektörü yalnızca
  **aynı modelden** istenir, çünkü farklı modellerin vektörleri karşılaştırılamaz. Birincil embedding sunucusu düşer
  ve yedek (farklı model) devreye girerse arama otomatik olarak yalnızca anahtar kelimeyle sürer; sonuçlarda bunu
  belirten bir not görünür. Kalıcı olarak model değiştirdiyseniz koleksiyonda *Yeniden vektörle* düğmesine basın.
- **Embedding sunucusu hiç yoksa** sistem anahtar kelime aramasıyla tam çalışır. Sunucu sonradan eklendiğinde eksik
  vektörler dakikada bir yapılan kontrolle kendiliğinden tamamlanır.

## 4. Bakım

- **Yedek:** `dataDir` klasörünün tamamı (`yonga.db` + `documents/`). Vektörler veritabanındadır; geri yüklemede yeniden
  üretilmeleri gerekmez.
- **Disk:** özgün dosyalar ve parçalar yer kaplar. Büyük bir başvuru kılavuzu yaklaşık özgün boyutu kadar ek alan tutar.
  Kullanılmayan koleksiyonları silin; aynı dosya başka koleksiyonda yoksa özgün kopya da silinir.
- **Bellek:** vektör araması bellekte yapılır. 50.000 parça × 1024 boyut ≈ 200 MB'tır; koleksiyon ilk aramada
  yüklenir ve değişince yenilenir.
- **Taranmış dokümanlar:** OCR desteği gelene kadar, metin katmanı olan bir kopyasını (üreticinin sitesindeki asıl PDF)
  arşive koyun.
- **Kayıtlar:** yükleme, silme ve arama işlemleri **Denetim** sekmesine yazılır (`rag.*`).
