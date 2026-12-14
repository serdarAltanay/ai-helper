# P2 notları: Gateway efor, kuyruk, Sunucu sekmesi (taslak)

Bu dosya P2'nin (Gateway + web) getirdiği uçları, ayarları ve ekranları toplar. P6'da `MIMARI.md`, `MODELLER.md`
ve `KURULUM.md`'ye dağıtılıp silinecek.

## 1. Veritabanı (migrasyon 3)

- Yeni profil **`derin`** ("Derin": saatler süren işler, en büyük model, sınırsız düşünme, en geniş bağlam).
  Profil sırası her yerde: `sohbet, ajan, hizli, derin, embedding, rerank`.
- `profiles.ayarlar` (JSON metni, varsayılan `{}`), P1'in kurulumda yazdığı değerlerle doldurulur:

| Profil | dusunmeButcesi | yuksekDusunmeButcesi | baslikZamanAsimiSn | durmaZamanAsimiSn | yuksek |
|--------|---------------:|---------------------:|-------------------:|------------------:|--------|
| hizli  | 0 | 0 | 300 | 120 | — |
| sohbet | 4096 | 16384 | 900 | 300 | `{ "max_tokens": 32768 }` |
| ajan   | 4096 | 32768 | 1800 | 600 | `{ "max_tokens": 65536 }` |
| derin  | -1 | -1 | 3600 | 1800 | — |

- `backends.max_concurrent` (tamsayı, 0 = sınırsız), `backends.context_length` (boş = otomatik).
- `conversations.efor` (web sohbetinin son eforu; eski sohbetlerde boş, profilden çıkarılır).

## 2. Profil ayarları

```
ProfilAyarlari = {
  varsayilan: object,                 // istek gövdesine derin birleştirilir; istemcinin verdiği alan kazanır
  yuksek: object,                     // x-yonga-efor: yuksek isteğinde varsayilan'ın üstüne eklenir
  dusunmeButcesi: int | null,         // 0 kapalı, -1 sınırsız, >0 token (yaklaşık), null = karışma
  yuksekDusunmeButcesi: int | null,   // x-yonga-efor: yuksek'te; null ise dusunmeButcesi
  baslikZamanAsimiSn: int | null,     // ilk parçaya kadar bekleme; null/0 → upstreamTimeoutSec
  durmaZamanAsimiSn: int | null       // akışta iki parça arası en uzun sessizlik; 0 sınırsız, null → upstreamIdleTimeoutSec
}
```

- **Bütçe 0:** gövdeye `chat_template_kwargs.enable_thinking = false` eklenir (istemci kendisi vermediyse).
- **Bütçe > 0 (yalnızca `stream: true`):** gövdeye `reasoning_control: true` eklenir; Gateway akıştaki düşünme
  parçalarını sayar. Tahmin = `max(parça sayısı, ⌈karakter / 4⌉)`. Sınır aşılınca bir kez
  `POST {baseUrl}/chat/completions/control` `{ id, action: "reasoning_end", model }` gönderilir; 404 ya da hata
  sessizce yok sayılır (düşünme sürer). Yanıt metni ya da araç çağrısı başlayınca sayım durur. İstemci düşünmeyi
  kendisi kapattıysa (`enable_thinking: false`) bütçe uygulanmaz.
- **`stream: false`:** yalnızca 0 (kapalı) ve -1 (sınırsız) anlamlıdır; >0 bütçe uygulanamaz.
- `varsayilan`/`yuksek` içinde `model`, `messages`, `input`, `stream` yasak; JSON en çok 16 KB.
- Sınırlar: bütçeler -1 … 10.000.000, zaman aşımları 0 … 604.800 sn, tamsayı.
- Yönetim → Modeller'de her profil kartında özet satırı ("düşünme 4.096 token · yüksek 16.384 token · ilk yanıt
  ≤ 900 sn · durma ≤ 300 sn") ve **Ayarlar** formu (bütçeler, zaman aşımları, iki JSON alanı).

## 3. Yönetim API'si (yeni / değişen)

| Uç | Not |
|----|-----|
| `GET /api/admin/profiles` | her profilde `ayarlar: ProfilAyarlari` |
| `PUT /api/admin/profiles/:id/ayarlar` | gövde `{ varsayilan, yuksek, dusunmeButcesi, yuksekDusunmeButcesi, baslikZamanAsimiSn, durmaZamanAsimiSn }`; **verilmeyen alan değişmez, `null` temizler**. 404 bilinmeyen profil, 400 hatalı değer (Türkçe `error`). Yanıt `{ ok, ayarlar }`. Denetim: `profil.ayarlar`. P1 kurulumu bu ucu çağırır, sözleşme sabit. |
| `GET /api/admin/backends` | her sunucuda `maxConcurrent`, `contextLength` (elle), `detectedContextLength` (otomatik), `active`, `queued`, `queuedBackground`, `queueNote` (ilk bekleyenin nedeni) |
| `POST/PATCH /api/admin/backends[/:id]` | `maxConcurrent` (0–1024) ve `contextLength` (boş/0 = otomatik, yoksa 256–16.777.216) kabul eder; snake_case (`max_concurrent`, `context_length`) da olur. PATCH yalnızca adres/model/anahtar değiştiyse sağlık kontrolünü yeniler. |
| `GET /api/admin/sunucu` | `{ sistem, denetleyici, denetleyiciDizini, gunlukler }` (aşağıda) |
| `GET /api/admin/sunucu/modeller` | router'lar ve modelleri: `[{ ad, kok, kaynak: 'motor'│'backend', modeller: [{ id, durum, nCtx }], hata, kuyruk: { calisan: { <model>: n }, bekleyen } }]` |
| `POST /api/admin/sunucu/model` | `{ kok, model, islem: 'yukle'│'bosalt' }` → router'ın `/models/load│unload`'u. Yalnızca listelenen router köklerine gider. Denetim: `sunucu.model.yukle│bosalt` |
| `POST /api/admin/sunucu/yeniden-baslat` | `{ hedef: 'gateway' }` ya da `{ hedef: 'motor', ad }`. Denetleyici yok/çalışmıyor → 409, bilinmeyen motor → 404, önceki komut henüz alınmadıysa (10 sn) → 409. Denetim: `sunucu.yeniden-baslat` |
| `GET /api/admin/sunucu/gunluk?dosya=<ad>.log&satir=200` | son N satır (en çok 2000; dosyanın son 1 MB'ı okunur) |

Hepsi yönetici oturumu ister.

## 4. OpenAI uyumlu API

**İstek başlıkları** (`/v1/chat/completions`; kuyruk başlığı embeddings/rerank'te de geçerli):

| Başlık | Etki |
|--------|------|
| `x-yonga-efor: yuksek` | profilin `yuksek` gövde ekleri ve `yuksekDusunmeButcesi` |
| `x-yonga-oncelik: arka-plan` | sunucu doluysa etkileşimli isteklerin arkasında bekler (uzun ajan işleri, toplu işler) |

**Yanıt başlıkları:** `x-yonga-backend` (yanıtı veren sunucu), `x-yonga-bekleme-ms` (kuyrukta beklenen süre).

**Akış hataları:** başlık zaman aşımında istek yedek sunucuya geçer (başka sunucu yoksa 504). Akış başladıktan sonra
durma zaman aşımı ya da kopma olursa istemciye son olay olarak
`data: {"error":{"message":"…","type":"upstream_error"}}` yazılıp bağlantı kapanır.

**`GET /v1/models`:** her profil için

```json
{ "id": "sohbet", "object": "model", "owned_by": "yonga", "description": "…", "available": true,
  "context_length": 32768, "efor": "normal" }
```

- `efor`: `hizli` → `"hizli"`, `sohbet`/`ajan` → `"normal"`, `derin` → `"derin"`, diğerleri `null`.
  (Yüksek efor ayrı model değildir: `sohbet`/`ajan` + `x-yonga-efor: yuksek`.)
- `context_length`: zincirdeki ilk erişilebilir sunucunun elle girilen değeri; yoksa otomatik:
  tek model llama-server → `GET {kök}/props` → `default_generation_settings.n_ctx`; router →
  `GET {kök}/models` içindeki modelin `memory.effective.n_ctx`'i, yoksa `/props?model=<ad>`. Kök = `baseUrl`'in
  `/v1`'siz hâli. Sonuç 5 dk (bulunamadıysa 1 dk) önbellekte. Bulunamazsa `null`.
- **Belirsizlik:** router'ın `memory.effective.n_ctx`'i paralel yuva sayısıyla bölünmemiş toplam olabilir; tek bir
  isteğin gerçek sınırı `n_ctx / parallel` ise elle `contextLength` girilmeli. Gerçek router'da doğrulanmadı.

## 5. Eşzamanlılık ve kuyruk

- **Hat:** aynı köke giden bütün sunucu kayıtları (adresin `/v1`'siz hâli; ör. P1'in `yerel-ana`, `yerel-derin`,
  `yerel-yedek`'i → `http://127.0.0.1:8800`) Gateway'de **tek kuyruktur**. Embedding (8801) ve rerank (8802) ayrı hatlardır.
- **Sınır model başınadır:** `maxConcurrent`, o sunucu kaydının modeli için aynı anda süren istek sayısıdır
  (0 = sınırsız). Dolunca yeni istekler bekler.
- **Model değişimi (thrash) koruması:** hatta bir model çalışırken başka bir modelin isteği gelirse, istenen model
  router'da bellekteyse (`GET {kök}/models` → `status.value` = `loaded`/`loading`) hemen geçer (K4, `models-max 2`);
  değilse çalışan istekler bitene dek bekler (K0–K3, `models-max 1`: derin iş sürerken gelen sohbet bekler, derin iş
  bozulmaz). Boş hatta yeni model başladıktan sonraki 10 sn router'ın listesine güvenilmez (router eskisini boşaltırken
  liste bir süre eski durumu gösterebilir). Model değişimi bekleyen varken router'a 5 sn'de bir yeniden sorulur
  (yönetimden model yüklenirse bekleyen geçer). Router değilse (durum alanı yok) ya da ulaşılamazsa kısıt uygulanmaz.
- **Sıra:** etkileşimli istekler (başlıksız) arka plan isteklerinin önüne geçer; aynı öncelikte geliş sırası korunur.
  Model değişimi bekleyen istek, arkasındakileri de bekletir (aç kalmasın); önündeki etkileşimli istekler geçebilir.
- Kuyrukta bekleyen istemci bağlantıyı koparırsa istek kuyruktan düşer, model sunucusuna hiç gitmez.
- Yer, yanıt gövdesi bitince/koptuğunda/zaman aşımında bırakılır; yedeğe geçişte önceki sunucunun yeri bırakılır.
- Sınır değişince (PATCH) bekleyenler hemen yeniden değerlendirilir. Başlık zaman aşımı kuyruktan çıkınca başlar.
- **Görünürlük:** web sohbetinde bekleme nedeni yazma kutusunun altında ("sırada · Aynı model sunucusunda "derin"
  (1 istek) çalışıyor; bitince "ana" yüklenecek."); Modeller tablosunda sunucu satırının altında "Kuyruk: …";
  Sunucu sekmesinde router başına bekleyen sayısı ve model başına süren istek; denetim kaydında "(kuyrukta N sn)".
- **P3 için:** `/v1` istemcileri bekleme süresince hiçbir şey almaz (yanıt başlığı `x-yonga-bekleme-ms` sonradan gelir).
  K0–K3'te derin iş sürerken ajan isteği saatlerce bekleyebilir: istemci tarafı zaman aşımı bunu kaldırmalı ya da
  kullanıcıya "derin iş sürüyor" gösterilmeli (`GET /api/admin/backends` → `queued`, `queueNote`).
- **Bilinen sınırlar:** (1) Yedeğe geçiş yalnızca hatayla olur: zincirdeki ilk sunucu model değişimi için beklerken
  başka köke giden yedek boşta olsa bile ona geçilmez. (2) Hatta üç model varken (`models-max 2`, ana+derin yüklü,
  yedek istenirse) istek çalışanların hepsi bitene dek bekler. (3) Gerçek llama.cpp router'ında denenmedi; sahte
  router `models_max = 1` ile denendi.

## 6. Gateway yapılandırması (`gateway.config.json`)

| Anahtar | Varsayılan | Not |
|---------|-----------:|-----|
| `upstreamTimeoutSec` | 300 | ilk parçaya kadar bekleme (profil `baslikZamanAsimiSn` vermezse) |
| `upstreamIdleTimeoutSec` | 300 | akışta parça arası en uzun sessizlik; 0 sınırsız (profil `durmaZamanAsimiSn` vermezse) |
| `supervisorDir` | `""` | denetleyici klasörü; boşsa Gateway'in çalışma dizini (kurulu sistemde `<kök>\sunucu`, P1 Gateway'i orada başlatır) |
| `nvidiaSmi` | `"nvidia-smi"` | GPU bilgisi için program |

## 7. Yönetim → Sunucu sekmesi

- **Donanım** (5 sn'de bir): GPU adı, VRAM çubuğu, kullanım ve sıcaklık (`nvidia-smi`, 3 sn zaman aşımı,
  5 sn önbellek; bulunamazsa "GPU bulunamadı"), RAM, veri diskindeki boş alan, işlemci, sistem ve Gateway çalışma
  süresi. Gateway bunları kendisi okur; `denetleyici.json`'daki `sistem` alanı kullanılmaz.
- **Denetleyici ve motorlar:** `<supervisorDir>\denetleyici.json` okunur. Denetleyici "çalışıyor" sayılması için
  `pid` canlı ve `guncelleme` 15 sn'den yeni olmalı. Motor tablosu: ad (router etiketi), durum, port, pid, başlama,
  son hata ve yeniden başlatma sayısı; her motorda ve Gateway için **Yeniden başlat** (iki adımlı onay: ilk tıklama
  düğmeyi "Onayla"ya çevirir, 3 sn içinde ikinci tıklama uygular). Komutlar `<supervisorDir>\komut` dosyasına atomik
  yazılır (`komut.tmp` → `komut`): `yeniden-baslat`, `motor-yeniden-baslat <ad>`.
  Dosya yoksa: "Denetleyici yok (geliştirme ortamı)" ve aranan klasör gösterilir.
- **Yüklü modeller:** denetleyicideki `router: true` motorların `http://127.0.0.1:<port>/models`'i; denetleyici yoksa
  model sunucusu adreslerinden router biçiminde yanıt verenler. Her modelde durum (yüklü / boşaltılmış / yükleniyor),
  bağlam ve **Yükle / Boşalt**.
- **Günlükler:** `<supervisorDir>\gunluk\*.log` (ör. `gateway-YYYYMMDD.log`, `motor-<ad>-YYYYMMDD.log`); seçilen
  dosyanın son 200 satırı, **Yenile** düğmesi.

## 8. Yönetim → Modeller sekmesi

- Sunucu tablosunda yeni sütunlar: **İstek** (`süren/sınır`, ∞ = sınırsız; bekleyen varsa "N bekliyor (M arka plan)")
  ve **Bağlam** (elle girilen; otomatik bulunan soluk renkte). Ad sütununda adres de görünür. Tablo 5 sn'de bir yenilenir.
- Her satırda **Düzenle**: adres, model adı, API anahtarı ("anahtarı sil" seçeneği), eşzamanlı istek sınırı
  (0 = sınırsız), bağlam (boş = otomatik, yer tutucu otomatik bulunan değeri gösterir).
- Profil kartlarında ayar özeti ve **Ayarlar** formu (bölüm 2).

## 9. Web sohbeti: efor seçici

Yazma kutusunun altında dört düğmeli seçici: **Hızlı / Normal / Yüksek / Derin**.

| Efor | Profil | Başlık |
|------|--------|--------|
| Hızlı | `hizli` | — |
| Normal | `sohbet` | — |
| Yüksek | `sohbet` | `x-yonga-efor: yuksek` |
| Derin | `derin` | — |

- Kullanılabilir sunucusu olmayan efor soluk/seçilemez (üzerine gelince nedeni yazar). Derin seçiliyken
  "derin: yanıt uzun sürebilir" notu çıkar. Sohbet başlığının yanında "efor: …" rozeti.
- Son seçim tarayıcıda saklanır (`ajan.efor`); eski `ajan.profil = hizli` kaydı Hızlı'ya çevrilir. Açılan sohbet
  kendi eforuyla gelir. "Düşünüyor" göstergesi değişmedi.
- `/api/conversations/:id/messages` aynı `x-yonga-efor` başlığını kabul eder; denetim kaydına "(efor yüksek)" düşer.
- Sohbet akışına yeni olay: `{ type: 'bekliyor', message }` — istek Gateway kuyruğunda beklerken, `start`'tan önce
  (neden değiştikçe yeniden). Akış bu olayla açıldıysa sonraki hata HTTP kodu yerine `error` olayı olarak gelir.

## 10. Geliştirme: sahte model sunucusu ve testler

- `apps/gateway/dev/mock-llm.ts` artık modül (`startMockLlm({ port, tokenDelayMs, mod: 'router'│'tek', nCtx })`) ve
  komut satırından da çalışır. Uçlar: `/v1/chat/completions` (düşünme akışı dahil), `/v1/chat/completions/control`,
  `/v1/embeddings`, `/v1/rerank`, `/props`, `/models`, `/models/load|unload`, `/health`.
  Üçüncü komut satırı değeri / `modelsMax` seçeneği: router gibi, sohbet isteği gelen modeli yükleyip sınırı aşan
  diğerlerini boşaltır (`node dev/mock-llm.ts 8790 18 1` → models-max 1).
- Mesajdaki işaretle senaryo: `[uzun-dusunme]` (bitmeyen düşünme; control ucuyla kesilir), `[durgun]` (akış ortasında
  susar), `[kopma]` (bağlantı kopar), `[yavas]` (yavaş parça).
- `npm test -w apps/gateway` → `node --test test/*.test.ts`: birleştirme ve istemci önceliği, yüksek efor başlığı,
  bütçe aşımında control çağrısı, akışsız istekte bütçe yok, kuyruk sırası/öncelik/kopma, durma zaman aşımı ve kopmada
  hata olayı, `/v1/models` alanları ve bağlam algılama, Sunucu uçları (denetleyici yokken ve sahte denetleyici
  dosyalarıyla), aynı router'da model değişimi beklemesi (birim: bekleme/öncelik/models-max 2/router değil;
  uçtan uca: derin sürerken sohbet bekler, `bekliyor` olayı, `queueNote`, sıra, denetim). Testler rastgele boş port kullanır.
- Gateway kurulumu `src/app.ts`'e (`buildApp`) taşındı; `src/main.ts` yalnızca başlatıcı (testler aynı uygulamayı kurar).

## 11. Doğrulama ve açık noktalar

- `npm run typecheck`, `npm test` (gateway 24 test), `npm run build` temiz.
- Tarayıcı denemesi `npm run dev` yerine aynı kodla 8880 (Gateway) + 8790 (sahte model sunucusu) üzerinde yapıldı:
  8780'de kurulu Gateway, 8800–8802'de gerçek motorlar çalışıyordu. Efor seçici (Yüksek ile akış, rozet), Sunucu
  sekmesi (donanım, denetleyici yokken mesaj, sahte `denetleyici.json` ile motor tablosu ve motor yeniden başlatma
  komutu, router modeli yükleme, günlük), Modeller'de sunucu düzenleme ve profil ayarı kaydetme denendi; denetim
  kaydına düştüğü görüldü. Ortak kuyruk: sahte router `models-max 1` iken derin (arka plan) iş sürerken web sohbeti
  26 sn bekledi, nedeni sohbette, Modeller'de ve Sunucu sekmesinde göründü; iş bitince router modeli değiştirdi ve
  yanıt geldi; denetimde "(kuyrukta 26 sn)".
- Kapsam dışı ama gerekli iki küçük web değişikliği: `apps/web/src/api.ts` (yeni yönetim çağrıları, efor başlığı) ve
  `apps/web/src/router.ts` (`sunucu` sekmesi).
- Gerçek llama.cpp router'ında denenmedi: `reasoning_control` + control ucu, `memory.effective.n_ctx` anlamı,
  `/models/load|unload` yanıt süreleri.
