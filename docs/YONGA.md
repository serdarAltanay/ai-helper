# Yonga — Kodlama Ajanı Kullanım Kılavuzu

> Bütün özelliklerin (sohbet, belge kütüphanesi, görsel üretimi, ajan) teknik olmayan anlatımı:
> [Kullanım Kılavuzu](kilavuz/KULLANIM-KILAVUZU.md). Bu belge ajanın ayrıntılı başvuru kaynağıdır.

Ajan, seçtiğiniz **proje klasöründe** dosya okuyan, değiştiren ve komut çalıştıran bir yazılım asistanıdır.
Geliştiricinin kendi bilgisayarında çalışır; model sunucusuna Gateway üzerinden (`http://<sunucu>:8780/v1`) ulaşır.
Kaynak kod bilgisayardan yalnızca modele gönderilen istekler içinde çıkar; dosyalar sunucuda saklanmaz.

## 1. Kurulum (her geliştirici bilgisayarında bir kez)

1. Kurulum paketinin klasöründen (ör. ağ paylaşımı) çalıştırın; yönetici hakkı gerekmez:

   ```powershell
   .\kur.cmd --rol istemci --sunucu http://<sunucu>:8780
   ```

   Çift tıklanırsa rol ve Gateway adresi sorulur. Kurulum `%LOCALAPPDATA%\Programs\Yonga` altına yapılır, klasörü
   kullanıcı `PATH`'ine ekler ve Başlat menüsüne "Yonga" kısayolu koyar. Ayrıntı: [KURULUM.md §4](KURULUM.md#4-geliştirici-bilgisayarı-istemci-kurulumu).
2. Yeni bir terminal açıp `yonga --surum` ile kontrol edin. Ayarlar `%USERPROFILE%\.yonga\config.json` dosyasındadır.
3. Bu bilgisayarın IP adresi Gateway yönetim panelindeki **Erişim** listesinde olmalıdır.

4. Yerel ajan Windows oturumuyla arka planda başlar (`yonga-kurulum yerel-ajan durum|ac|kapat`); arayüz için terminal
   açmak gerekmez.

**Güncelleme:** `yonga guncelle`. Yeni sürüm Gateway'den alınır; yalnızca değişen dosyalar iner ve imza doğrulanır.
Gateway daha yeni bir sürümdeyse `yonga` ve `yonga ui` bunu bildirir. Önceki sürüme dönmek için `yonga-kurulum geri-al`.

Depodan (geliştirme ortamında) çalıştırmak için `npm install`, `npm run build`, sonra `apps\agent\bin` klasörünü
`PATH`'e ekleyin. Bu kopya `yonga guncelle` ile güncellenmez.

### config.json

| Alan | Varsayılan | Açıklama |
|------|-----------|----------|
| `sunucu` | `http://127.0.0.1:8780` | Gateway adresi (`YONGA_SUNUCU` ortam değişkeni ezer) |
| `mod` | `sor` | Varsayılan izin modu |
| `efor` | `normal` | Varsayılan efor: `hizli`, `normal`, `yuksek`, `derin` (§2.1) |
| `profil` | `ajan` | Normal eforun model profili |
| `hizliProfili` / `yuksekProfili` / `derinProfili` | `hizli` / `yuksek` / `derin` | Hızlı, yüksek ve derin eforun profilleri. Gateway'de `yuksek` yoksa (eski sürüm) yüksek efor `profil`'e gider |
| `model` | `otomatik` | Elle model seçimi: `otomatik` = eforun modeli; ya da `yonga modeller`'in listelediği ad (§2.1) |
| `ozetProfili` | `hizli` | Bağlam özeti için yedek profil (ana profil başarısız olursa) |
| `baglamSiniri` | `otomatik` | Modelin bağlam penceresi (token). Otomatikte gerçek değer Gateway'den alınır; elle yalnızca bilerek kısaltmak için |
| `maksAdim` | `otomatik` | Bir turdaki en fazla model çağrısı. Otomatikte efora göre: 40 / 80 / 150 / 300 |
| `modelIlkYanitSn` / `modelDurmaSn` | `otomatik` | İlk yanıt ve akış sessizliği zaman aşımı; efora göre, Gateway'inkinden biraz uzun. `0` = sınırsız |
| `yenidenDenemeSn` | `120` | Bağlantı koparsa model çağrısının yeniden denendiği süre (arka plan işinde `isYenidenDenemeSn`, 1800) |
| `isSuresi` | `12sa` | Arka plan işinin varsayılan süre sınırı |
| `komutZamanAsimiSn` | `300` | Tek komutun zaman aşımı; aşılınca süreç ağacı sonlandırılır |
| `yeniDosyaSatirSonu` | `lf` | Ajanın oluşturduğu yeni dosyaların satır sonu (`lf` / `crlf`). Mevcut dosyalarda dosyanınki korunur |
| `dusunmeyiGeriGonder` | `true` | Modelin düşünme metni aynı tur içinde modele geri gönderilir |
| `port` | `8781` | `yonga ui` yerel portu |

### istemci.json: istemci anahtarı

`%USERPROFILE%\.yonga\istemci.json` ilk çalıştırmada bir kez üretilir. Sohbet geçmişi bilgisayarın IP adresine değil bu
anahtara bağlıdır; adres değişse de geçmiş kalır. Anahtar erişim vermez (izin yine IP listesindedir). Dosya silinirse
yeni anahtar üretilir; aynı adresten bağlanıldığı sürece Gateway eski geçmişi yine bulur.

### cli.json: kendi yapay zekâ hizmetiniz ve CLI kaynakları

OpenCode'da kullanılan bir yapay zekâ hizmeti ya da bu bilgisayarda kurulu bir CLI sohbette ve ajanda model olarak
kullanılabilir. İstek Gateway'e uğramaz, yerel ajandan gider.

**OpenCode ayarından ekleme.** `opencode.json` dosyası **Bu bilgisayar** sayfasına sürüklenip bırakılır (dosya seçme ve
metin yapıştırma da vardır). Yonga bulduklarını gösterir, **Ekle** denince kaydeder. İki kullanım biçimi vardır:

| Biçim | Ne olur | Gereken |
|-------|---------|---------|
| **Yonga'ya uyarla** (önerilen) | Dosyadaki adres, anahtar ve modeller `cli.json`'a `hizmet` türünde yazılır; Yonga hizmete kendisi bağlanır | Hizmetin OpenAI uyumlu olması (`/chat/completions`). OpenCode gerekmez |
| **Olduğu gibi kullan** | Dosyanın kopyası `%USERPROFILE%\.yonga\cli-ayar\<ad>\opencode.json` olur, istekler `opencode run` ile gider | OpenCode'un kurulu olması |

Dosyadan okunanlar:

- `provider` (`npm`, `options`, `models`) ve yeni yazım `providers` (`package`, `settings`, `models`). Yorum satırları,
  sondaki virgüller ve yalnızca `"provider": { … }` parçası da kabul edilir.
- Anahtar: `apiKey`; `{env:AD}` (değişken her istekte okunur, değeri kopyalanmaz); `{file:yol}` (tam yol, `~/` ya da
  birlikte bırakılan dosya); birlikte bırakılan OpenCode `auth.json`. Hiçbiri yoksa önizlemede yazılır.
- Model başına ad, `limit.context`, `limit.output`, `options`, `interleaved`; `headers`; seçili `model` listede başa gelir.
- `mcp`, `plugin` gibi bölümler kullanılmaz. Anthropic, Google, Azure ve Bedrock paketleri OpenAI uyumlu değildir:
  yalnızca "olduğu gibi" kullanılabilir.

**Uyarılar.** Açık kaynakların durumu istem gönderilmeden denetlenir: hizmet için `GET <adres>/models`, Ollama için
`/api/version`, ötekilerde komutun varlığı. Program açık değilse, anahtar eksik ya da reddedilmişse, adrese
ulaşılamıyorsa bu sayfada, sohbette ve ajanda yazma kutusunun üstünde yazar.

Bağlantı Windows'un sertifika deposunu ve `HTTPS_PROXY` / `NO_PROXY` değişkenlerini kullanır; `localhost` adresine proxy
ile gidilmez.

Kayıtlar `%USERPROFILE%\.yonga\cli.json` dosyasında durur:

```json
{
  "kaynaklar": [
    { "ad": "acme", "tur": "hizmet", "etkin": true, "etiket": "Acme AI", "adres": "https://ai.acme.example/v1", "apiAnahtariDegiskeni": "ACME_API_KEY", "modeller": ["kod-buyuk"], "modelBilgisi": { "kod-buyuk": { "baglam": 128000 } } },
    { "ad": "ollama", "tur": "ollama", "etkin": true, "komut": "ollama", "modeller": ["qwen2.5-coder:7b"], "baglam": 32768 },
    { "ad": "kurum", "tur": "genel", "etkin": true, "komut": "C:\\araclar\\llm.exe", "argumanlar": ["--model", "{model}"], "modeller": ["buyuk"] }
  ]
}
```

| Alan | Açıklama |
|------|----------|
| `ad` | Kısa ad; model adı `cli:<ad>` ya da `cli:<ad>/<model>` olur (`--model`, `/model` ve model seçicide) |
| `tur` | `hizmet` (OpenAI uyumlu adrese doğrudan bağlanır), `claude`, `codex`, `gemini`, `qwen`, `opencode`, `ollama` ya da `genel` (istemi standart girdiden alıp yanıtı standart çıktıya yazan herhangi bir komut) |
| `etkin` | Varsayılan `false`: hiçbir kaynak kendiliğinden kullanılmaz |
| `adres` | `hizmet` türünde kök adres (`…/v1`) |
| `basliklar` | `hizmet` türünde her isteğe eklenen başlıklar; değerde `{env:AD}` kullanılabilir |
| `modelBilgisi` | Model başına `etiket`, `kimlik` (hizmete giden ad), `baglam`, `cikti`, `dusunceGeri`, `govde` (istek gövdesine eklenen alanlar) |
| `komut` | Komut adı (PATH'te aranır) ya da tam yol |
| `modeller` | Seçicide görünecek model adları; boşsa CLI'ın varsayılanı (`hizmet` türünde en az bir model gerekir) |
| `apiAnahtari`, `apiAnahtariDegiskeni` | `hizmet` türünde anahtar `Authorization: Bearer` ile gider; değer yoksa adı verilen ortam değişkeni okunur. CLI'larda anahtar yalnızca o sürece, bu değişkenle geçer. Arayüze geri gönderilmez |
| `ortam` | Ek ortam değişkenleri (ör. `"OLLAMA_HOST"`) |
| `ekArgumanlar` / `argumanlar` | Hazır komut satırına ek / `genel` türünde komutun argümanları |
| `zamanAsimiSn` | Bu süre boyunca hiç çıktı gelmezse çağrı kesilir (varsayılan 900) |
| `baglam` | Modelin bağlam penceresi (token); ajanın bağlam yönetimi buna göre çalışır |

- Kaynak bulunamazsa, hata verirse ya da susarsa yalnızca o yanıt hata verir. Başka modele kendiliğinden **geçilmez**;
  sunucu modelleri, dosya bozuk olsa bile etkilenmez.
- Araçları (dosya okuma/yazma, komut) yine Yonga çalıştırır: izin kuralları, klasör sınırı ve geri alma aynıdır. CLI'ın
  kendi araçları kapatılır ya da boş bir klasörde çalıştırılır.
- Bu modellerle yapılan sohbetler `%USERPROFILE%\.yonga\sohbetler\` altında kalır. Dosya eki, belge araması ve görsel üretimi yoktur.
- Ollama ajan için en az 16–32K bağlam ister: Ollama sunucusunu `OLLAMA_CONTEXT_LENGTH=32768` ile başlatın.
- `hizmet` türü Ollama'nın OpenAI uyumlu ucuyla (`http://localhost:11434/v1`) gerçek olarak denendi.
- Ollama 0.40.26 gerçek programla denendi. Diğer türler belgelerindeki çıktı biçimine göre yazıldı ve taklit
  programlarla sınandı; ilk kullanımda **Dene** ile kontrol edin.

## 2. Kullanım

### Arayüzden

Sunucudaki web arayüzünde **Ajan** sekmesine basmak yeter. Yerel ajan çalışıyorsa sayfa kendiliğinden
`http://127.0.0.1:8781` adresine geçer; kapalıysa **Yerel ajanı başlat** düğmesi onu arka planda açar. Başlat
menüsündeki **Yonga** kısayolu da aynı işi yapar. Ajan dosyalarınızla kendi bilgisayarınızda çalıştığı için bu arayüz
her geliştiricinin bilgisayarında açılır. Sohbetler ve ajan oturumları açılışta listelenir.

Terminalden: `yonga ui` (ön planda), `yonga ui --arka` (penceresiz), `yonga ui --kapat`.

1. **Çalışma klasörünü seçin:** *Klasör seç…* Windows'un klasör seçme penceresini açar. Açılamazsa (ör. kısıtlı
   PowerShell) uygulama içi gezgin devreye girer; *Gözat* ile de kullanılabilir. Son klasörler listelenir; yol
   doğrudan da yazılabilir. Sürücü kökü (`C:\`) ve kullanıcı klasörünün kendisi güvenlik için kabul edilmez.
2. **Modu seçin:** Sor / Otomatik / Plan (aşağıda).
3. **Görevi yazın** ve gönderin. Ataç düğmesi, sürükle-bırak ya da yapıştırma ile dosya; `@` ile proje dosyası
   ekleyebilirsiniz (§2.5). Her araç çağrısı satır olarak görünür; dosya değişikliklerinin diff'i açılır, komut
   çıktıları tıklanınca görünür.
4. **İzin kartı** (Sor modunda): *Onayla*, *Oturum boyunca bu dosyaya/komuta izin ver*, *Tümüne onay* (oturumu
   Otomatik moda geçirir) veya *Reddet*. Ret nedeni yazarsanız ajana iletilir ve ajan buna göre yön değiştirir.
5. **Tur özeti:** her görevin sonunda değişen dosyalar (+/− satır), çalışan komutlar ve çıkış kodları, süre ve bağlam
   kullanımı gösterilir. *Geri al* o turun (ve sonrasının) dosya değişikliklerini geri yükler.

Sol çubuktaki **Ajan** sekmesi oturumları listeler; çalışan oturumun yanında turuncu kare yanıp söner. Sekme
kapatılsa bile ajan çalışmaya devam eder; geri dönünce kaldığı yerden izlenir.

### Terminalden

```powershell
cd D:\Projeler\motor-surucu
ajan
```

| Komut | İşlev |
|-------|-------|
| `yonga` | Bu klasörde etkileşimli oturum |
| `yonga "görev"` | Tek seferlik görev; bitince çıkar. Betikten/borudan çalışırsa (soru sorulamaz) izin gerektiren işlemler reddedilir |
| `yonga --devam [kimlik]` | Son (veya verilen) oturuma devam |
| `yonga oturumlar` | Bu klasördeki oturumlar |
| `yonga araclar [klasör]` | Bulunan derleme/analiz araçları (sürüm, kaynak, yol) ve proje tespiti |
| `yonga init` | Bu klasöre YONGA.md taslağı yazar (varsa dokunmaz) |
| `yonga geri-al [tur] [--zorla] [--oturum KİMLİK]` | Son oturumun dosya değişikliklerini geri al |
| `yonga ui [--port N] [--acma] [--arka]` | Yerel arayüz; `--arka` terminali kapatınca da sürer |
| `yonga ui --kapat [--zorla]` | Arka plandaki yerel arayüzü kapatır (süren iş varsa `--zorla` ister) |
| `yonga guncelle [kaynak] [--zorla]` | Yeni sürümü Gateway'den (ya da verilen paket klasöründen) kurar. Yalnızca paketle kurulmuş kopyada |
| `yonga "görev" --ek <dosya>` | Göreve dosya ya da görsel ekler; yinelenebilir, `yonga is baslat` de alır (§2.5) |
| `yonga "görev" --efor derin` | Efor seçimi (§2.1) |
| `yonga modeller [--json]` | Seçilebilir modeller, hangi eforun varsayılanı oldukları ve bağlamları |
| `yonga "görev" --model <ad>\|otomatik` | Bu çalıştırmada belirli bir model (§2.1); `yonga is baslat` de alır |
| `yonga is baslat "görev" [--efor derin] [--sure 12sa]` | Uzun işi arka planda başlatır (§2.2) |
| `yonga is liste\|durum\|izle\|durdur\|devam [kimlik]` | Arka plan işlerini yönetir |
| `yonga incele [yol…\|--diff] [--json] [--profil <ad>]` | Salt okunur kod inceleme (§2.3) |
| `yonga "görev" --mod otomatik --json` | Başsız çalışma: satır başına bir JSON olay, son satır özet (§2.4) |

Oturum içinde: `/mod sor|otomatik|plan`, `/efor hizli|normal|yuksek|derin`, `/model [ad|otomatik]`, `/geri-al [tur] [--zorla]`, `/baglam`,
`/oturumlar`, `/devam`, `/yeni`, `/yardim`, `/cikis`. Türkçe klavyede `/` yerine `\` basılırsa (`\efor yuksek`) de komut sayılır.
**Ctrl+C** çalışan görevi durdurur; iki kez basılırsa çıkar.
İzin sorusunda: `[e]` evet, `[o]` oturum boyunca, `[t]` tümüne onay (otomatik), `[h]` hayır (ardından isteğe bağlı not).

### 2.1 Efor

Efor, işin ne kadar düşünüleceğini ve hangi modelin kullanılacağını belirler. Terminalde `--efor` ya da `/efor`,
arayüzde görev kutusunun yanındaki seçici, web sohbetinde de aynı seçici.

| Efor | Profil | K1.5 modeli (RTX 4000 Ada) | Düşünme | Adım sınırı | Ne için |
|------|--------|-----------------------------|---------|------------:|---------|
| hızlı | `hizli` | Qwen3.5-9B (küçük, en hızlı) | yok | 40 | Soru-cevap, küçük düzeltme |
| normal | `ajan` | Qwen3.6-35B-A3B | ~4K token | 80 | Günlük iş |
| yüksek | `yuksek` | Qwen4-35B-A3B (en yeni) | ~32K token, uzun yanıt | 150 | Zor hata, tasarım |
| derin | `derin` | Qwen3.6-27B (yoğun, en güvenilir) | sınırsız | 300 | Saatler süren iş |

Eforun modelini katman belirler; katmanda eforun kendi modeli yoksa ana model kullanılır (K0'da hepsi aynı model).

**Model seçimi.** Eforun modeli yerine belirli bir model de seçilebilir: arayüzde ve web sohbetinde efor seçicinin
yanındaki model listesi, terminalde `--model <ad>` ya da oturumda `/model <ad>` (`/model` tek başına listeler,
`/model otomatik` seçimi kaldırır). Seçilen model önce denenir; yanıt vermezse eforun zinciri devreye girer. Düşünme
bütçesi, adım sınırı ve zaman aşımları yine efordan gelir; bağlam sınırı seçilen modelinkidir. Seçim Gateway'e
`x-yonga-model` başlığıyla gider.

- Düşünme bütçeleri ve zaman aşımları sunucuda profil başına ayarlanır (Yönetim → Modeller → Ayarlar;
  [MODEL-AYARI.md §6](MODEL-AYARI.md#6-davranış-efor-düşünme-bütçesi-örnekleme)).
- Aynı anda tek sohbet modelinin yüklü kaldığı katmanlarda (K0–K3) eforun ya da seçilen modelin değişmesi modeli
  değiştirir (9B birkaç saniye, 27B/35B 30–90 sn). Model yüklenirken ve derin iş sürerken diğer istekler sunucuda
  kuyrukta bekler.
- Model sunucusu kısa süre koparsa (yeniden başlatma, 503, akış ortasında kesilme) ajan isteği artan beklemeyle yeniden
  dener ve kaldığı yerden sürer. Yanıt uzunluk sınırında kesilirse devam etmesi istenir; yarım kalan araç çağrısı çalıştırılmaz.
- Model aynı metni durmadan yinelemeye başlarsa (tekrar döngüsü; yanıtta ya da düşünmede ~1500 karakter boyunca aynı
  parça en az 4 kez) istek hemen kesilir ve tekrar cezasıyla (`presence_penalty`, ikinci denemede llama.cpp DRY) en çok
  iki kez yeniden istenir. Yine çıkamazsa tekrarlanan kısım atılır ve modelden yinelemeden devam etmesi istenir; bu da
  iki kez işe yaramazsa tur hata ile biter. Ceza yalnızca döngüye giren çağrıda kullanılır, varsayılan örnekleme değişmez.

### 2.2 Uzun işler (arka planda)

```powershell
yonga is baslat "sürücü katmanını HAL'e taşı, testleri geçir" --efor derin --sure 10sa
yonga is izle
yonga is liste
```

- İş ayrı bir süreçte çalışır; terminal kapansa da sürer. Gözetimsizdir: izin isteyen işlem sorulmadan reddedilir ve
  neden modele bildirilir. Bu yüzden genelde `--mod otomatik` ile başlatılır.
- Adım sınırına gelince süre bitene kadar kendiliğinden devam eder. Sonunda `rapor.md` yazılır.
- Durumlar: başlıyor, çalışıyor, bitti, süresi doldu, durduruldu, hata, kesildi. Bilgisayar yeniden başladıysa ya da
  süreç öldüyse iş "kesildi" olur; `yonga is devam <kimlik>` ile sürdürülür.
- Dosyalar: `<proje>\.yonga\isler\<kimlik>\` (`durum.json`, `gunluk.txt`, `rapor.md`).
- `yonga ui`'de işler listesi ve "arka planda çalıştır" kutusu (süre seçimiyle) vardır.

### 2.3 Kod inceleme

```powershell
yonga incele src\uart.c src\dma.c
yonga incele --diff
yonga incele --json --profil derin
```

1. Verilen dosyaları inceler.
2. Commit edilmemiş değişiklikleri inceler (`git diff HEAD` ve yeni dosyalar; proje git deposu olmalı).
3. Makine tarafından okunacak çıktı üretir; ikinci göz olarak başka bir model kullanır.

İnceleme salt okunurdur; hiçbir dosyayı değiştirmez. Bulgular: dosya:satır, önem, tür (UB, taşma, ISR/eşzamanlılık,
register/bit maskesi, MISRA …), açıklama ve öneri. Farklı model ailesinden ikinci göz için `--profil` ile yedek modelin
profili verilebilir.

### 2.4 Başsız çalışma (`--json`)

Betikler ve ölçüm düzeneği içindir. Her satır bir olaydır (araç çağrısı, sonuç, yeniden deneme …). Son satır özettir:

```json
{"tur":"ozet","basari":true,"adim":12,"token":{"istem":48211,"uretim":3120},"sureMs":95400,"degisenDosyalar":["src/crc.c"],"oturum":"…"}
```

Çıkış kodları:

| Kod | Anlamı |
|-----|--------|
| `0` | Tur bitti. Adım sınırında `basari: false` |
| `1` | Model hatası |
| `2` | Kullanım hatası |

### 2.5 Dosya ve bağlam ekleme (`@`, `--ek`)

```powershell
yonga "@src/uart.c ekteki kılavuza uyuyor mu?" --ek D:\belgeler\sensor.pdf --ek sema.png
```

- **`@`** projedeki dosyayı ya da klasörü anar: `@src/uart.c`, `@src/uart.c#10-40` (PDF'te sayfa aralığı), `@src/`
  (dosya listesi), `@"boşluklu yol.c"`. Arayüzde öneri listesi açılır (↑ ↓, Enter), terminalde Tab tamamlar.
  Projede karşılığı olmayan `@` metinleri (`@param`, `@brief`) ve kod blokları olduğu gibi kalır.
- **Ek dosya** projeye `.yonga/ekler/<oturum>/` altında kopyalanır (arka plan işinde `.yonga/isler/<kimlik>/ekler/`).
- İçerik gönderim anında bir kez okunur ve oturum kaydına yazılır. Dosya sonradan değişse de model o turdaki hâlini
  hatırlar; güncel hâli için yeniden anın ya da ajanın okumasını isteyin.
- Sınırlar: mesaj başına 20 ek ve 4 görsel; dosya 100 MB, görsel 10 MB. Metinler birlikte bağlamın en çok %35'ini
  alır; sığmayan kısım için modele nereden okuyacağı yazılır.
- Görsel, görsel anlayan bir modele gider. Seçili model göremiyorsa Gateway o isteği görebilen modele yönlendirir;
  hiçbiri yoksa ve CLI modellerinde görselin yerine bir not verilir.

## 3. İzin modları

| Mod | Dosya değişikliği | Komut | Proje dışı okuma |
|-----|-------------------|-------|------------------|
| **Sor** | Her değişiklikte diff ile sorulur | Salt okunur komutlar serbest, diğerleri sorulur | Sorulur |
| **Otomatik** | Sormadan uygulanır | Serbest; **tehlikeli komutlar yine sorulur** | Serbest |
| **Plan** | Yasak (araç modele hiç sunulmaz) | Yalnızca salt okunur komutlar | Serbest |

- **Salt okunur komutlar:** `git status/diff/log/show…`, `dir`, `type`, `Get-ChildItem`, `Get-Content`, `Select-String`,
  `rg`, `findstr`, `<araç> --version` gibi. Bileşik komutun her parçası salt okunur olmalı; yönlendirme (`>`),
  `$(...)`, `{...}` içeren komutlar salt okunur sayılmaz.
- **Tehlikeli komutlar (her modda sorulur, "oturum boyunca" seçeneği sunulmaz):** özyinelemeli silme, disk
  biçimlendirme, kayıt defteri/servis/güvenlik ayarları, `git push`, `git reset --hard`, `git clean`, ağ erişimi
  (`curl`, `Invoke-WebRequest`, `ssh`…), süreç sonlandırma, `Invoke-Expression`.
- Bu sınıflandırma bir **güvenlik ağıdır, kum havuzu değildir**: komutlar sizin kullanıcı yetkilerinizle çalışır.

### Her modda geçerli korumalar

- **Klasör sınırı:** yazma yalnızca seçilen klasörün içinde. `..`, sembolik bağ ve Windows junction kaçışları,
  alternatif veri akışları (`dosya:akış`) ve ayrılmış adlar (`CON`, `NUL`…) engellenir. `.git`, `.svn`, `.hg`, `.yonga`
  klasörlerine yazılamaz.
- **Düzenleme güvenliği:** ajan bir dosyayı değiştirmeden önce okumuş olmalıdır; okuduktan sonra dosya sizin
  tarafınızdan değiştirildiyse yeniden okumak zorundadır (üzerine yazma kazası olmaz).
- **Kodlama korunur:** UTF-8, UTF-8 BOM, UTF-16 ve Windows-1254 (Türkçe) dosyalar kendi kodlamasıyla, satır sonları
  (CRLF/LF) korunarak yazılır. İkili dosyalar düzenlenmez.

## 4. Geri alma

Ajanın her dosya değişikliğinden önce dosyanın önceki hâli `.yonga/objects/` altında saklanır.

- *Geri al* / `yonga geri-al N`: **N. tur ve sonrasındaki** dosya değişiklikleri geri yüklenir; ajanın oluşturduğu
  dosyalar silinir.
- Ajan değişikliğinden sonra dosyayı **siz elle değiştirdiyseniz** o dosyaya dokunulmaz ve listelenir; emin
  olduğunuzda *Yine de geri al* / `--zorla` ile geri alınır.
- `run_command` ile çalıştırılan komutların yan etkileri (derleme çıktıları, komutla silinen dosyalar) geri **alınamaz**.
  Bu yüzden komutlar Sor modunda tek tek sorulur.
- Geri alma sonrası bir sonraki mesajda ajana hangi dosyaların geri alındığı bildirilir; ajan eski içeriğe göre
  davranmaz.

## 5. Bağlam: ajan konuşmayı nasıl unutmaz

Uzun oturumlarda modelin bağlam penceresi dolar. Ajan bunu katmanlı yönetir; **tam döküm hiçbir zaman silinmez**
(`.yonga/sessions/<kimlik>.jsonl`).

1. **Tam geçmiş:** bağlam yettiği sürece bütün konuşma, araç çağrıları ve sonuçları aynen modele gider.
2. **Budama (%55):** eski turların araç **çıktıları** (dosya içerikleri, komut çıktıları) ve ek içerikleri bağlamdan çıkarılır;
   istekleriniz, ajanın yanıtları ve yaptığı değişiklikler kalır. Gerekirse ajan dosyayı yeniden okur.
3. **Özetleme (%70):** eski turlar yapılandırılmış bir özetle değiştirilir:
   - **Değişmez kayıt (modelden bağımsız):** yazdığınız tüm istekler **kelimesi kelimesine**, her turda değişen dosyalar
     ve çalışan komutlar, geri almalar, görev listesi.
   - **Model özeti:** hedefler ve kısıtlar, alınan kararlar (gerekçesiyle), **numaralı henüz uygulanmamış öneriler**
     ("2. öneriyi uygula" dediğinizde neyin kastedildiği bilinir), yazılan kod, doğrulamalar, açık sorunlar,
     ortak terimler ("yeni sürücü", "eski yöntem" neyi ifade ediyor).
   - Son turlar aynen korunur; içinde bulunulan tur hiçbir zaman özetlenmez.
4. **Geçmişte arama:** ajan özetlenmiş ayrıntıya ihtiyaç duyduğunda `session_search` ile tam dökümde arar,
   `session_diff` ile bir turda yaptığı değişikliğin tam diff'ini görür. "Daha önce önerdiğin yöntem" gibi
   göndermeler böyle çözülür.

Arayüzdeki **Bağlam** göstergesi ve terminaldeki `/baglam` komutu doluluk oranını gösterir. Özetleme yapıldığında
konuşmada "Bağlam özetlendi" çizgisi görünür.

## 6. Dokümanlarla çalışma

| Araç | Ne yapar | İzin |
|------|----------|------|
| `read_document` | Projedeki PDF, DOCX, XLSX, Markdown dosyasını metne çevirir. PDF'te sayfa işaretleri ve yer imlerinden bölüm yolu verir; uzun PDF'lerde varsayılan ilk 30 sayfa, `pages="120-160"` ile aralık. | Okuma (proje dışı yollar Sor modunda sorulur) |
| `search_docs` | Gateway'deki kurum koleksiyonlarında (datasheet, başvuru kılavuzu, standart) arar; sonuçları doküman ve sayfa ile verir. | Okuma, her modda serbest |
| `write_docx` | Markdown'dan Word belgesi (.docx) üretir: tasarım dokümanı, test raporu, inceleme notu. | Dosya yazma. Onay ekranında belgenin Markdown kaynağı gösterilir; geri alınabilir. |

Örnek istekler:

- "docs/RM0090.pdf içinde USART bölümünü oku, BRR hesabını uart.c ile karşılaştır."
- "STM32F4 koleksiyonunda RCC_APB1ENR'de USART2 saatini açan biti bul ve init kodunu düzelt."
- "Bu turdaki değişiklikler için docs/inceleme-raporu.docx olarak bir inceleme raporu yaz."

Ajan register adı, adres veya zamanlama değeri gerektiğinde önce koleksiyonlarda arar ve bulduğu bilgiyi kaynak
göstererek kullanır. Aramada en yakın parçalar bile ilgisizse (yeniden sıralama puanı 0,05'in altında) ajana parçalar
gösterilmez; "bu konuda belge yok, uydurma" denir. Böylece ör. bir üreticinin kartı için kılavuz yokken alakasız bir
register tablosu bağlam sanılmaz. Ajanın bir ürün için doğru kod yazması isteniyorsa o ürünün kılavuzu koleksiyona,
SDK başlık dosyaları projeye eklenmelidir. Koleksiyonlara doküman eklemek yöneticinin işidir: [DOKUMANLAR.md](DOKUMANLAR.md).

Oluşturulan .docx dosyası Word ile açılıp kontrol edilmelidir. Görseller belgeye eklenmez, yerlerine "[Görsel: …]"
yazılır.

## 7. Gömülü geliştirme: derleme, analiz, test, bellek, kod gezinme, simülasyon

Klasörde C/C++ projesi algılanırsa (CMake, Makefile, CubeMX, kaynak dosyalar) ajana şu araçlar da sunulur:

| Araç | Ne yapar | İzin |
|------|----------|------|
| `build` | YONGA.md'deki `derleme:` komutunu çalıştırır; yoksa CMakePresets / derleme klasörü / CMakeLists / Makefile'dan tahmin eder. Hatalar ve uyarılar dosya:satır ile, hata satırının kaynağıyla gelir. Başarılı derlemede ELF'ten **flash/RAM kullanımı** ve **önceki derlemeye göre fark** raporlanır. | Komut (Sor modunda sorulur) |
| `analyze` | cppcheck ve/veya clang-tidy. Varsayılan: oturumda değişen dosyalar; `all` ile tüm proje (üretici kodu hariç). `misra` cppcheck MISRA eklentisini açar; kural metni dosyası varsa bulgular metin ve kategoriyle gelir. | Okuma (yerleşik araçlar); YONGA.md'deki `analiz:` komutu sorulur |
| `run_tests` | YONGA.md'deki `test:` komutu ya da CTest. CTest, Unity, GoogleTest, CppUTest çıktısından geçen/başarısız sayıları ve başarısız testlerin ayrıntısı | Komut |
| `memory_report` | ELF ve linker script'ten bölge doluluğu (FLASH, RAM, CCMRAM…), bölümler ve en büyük fonksiyon/değişkenler. Harici araç gerekmez. | Okuma |
| `code_nav` | clangd ile kod gezinme: tanım ve bildirim, tüm başvurular, çağıranlar / çağrılanlar, tip bilgisi (yapı alanlarının ofset ve boyutu, makro değeri), dosya taslağı, sembol arama, tek dosyanın tanılaması. **clangd bulunursa** sunulur. | Okuma |
| `simulate` | Firmware'i ya da hedef için derlenmiş birim testlerini QEMU veya Renode'da çalıştırır; seri port ve semihosting çıktısını, Unity/GoogleTest özetini döndürür. **qemu-system-arm, Renode ya da YONGA.md `simulasyon:` komutu varsa** sunulur. | Komut (Sor modunda sorulur); Plan modunda yok |

Arayüzde sonuçlar bulgu listesi, bellek çubukları, test özeti ve dosyaya göre gruplanmış konum listesi olarak
görünür. Bir bölge %90'ı aşarsa ajan uyarır.

### Derleyici denetimi ve tur doğrulaması

Küçük modeller "derle ve doğrula" talimatını sık atlar; bu yüzden denetim modelden bağımsız yapılır:

- **Anında denetim:** ajan bir C/C++ dosyası yazdığında ya da düzenlediğinde dosya derleyiciyle sözdizimi/tip
  denetiminden geçirilir (`-fsyntax-only`; bayraklar `compile_commands.json`'dan, yoksa clang/gcc ile dosyanın
  klasörü, proje kökü ve include klasörlerinden). Hatalar araç sonucuna eklenir, model hemen düzeltir. Bulunamayan
  bir üretici başlığı (ör. `UeiDaq.h`) bildirilir; model o API'yi uydurmamalı, SDK'yı istemelidir.
- **Tur sonu denetimi:** turda C/C++ ya da CMake/Make dosyası değiştiyse ve model, son değişiklikten sonra başarılı
  bir derleme yapmadan (`build` aracı ya da `cmake --build`, `make`, `ninja`, `clang`, `gcc`… komutu) ya da
  derleyici hataları dururken turu bitirmek isterse bir kez uyarılır ve devam eder. Klasör oturum başında boş
  olup tur içinde C/C++ projesine döndüyse `build` aracı o anda açılır.
- **Tur özeti:** kod değişen turda "Doğrulama: derlendi / derlenmedi / derleyici hataları var" satırı (arayüzde
  rozet) görünür. "derlenmedi" yazan turun kodu çalıştırılmadan önce derlenmelidir.

Anında denetim bağlama (link) hatalarını yakalamaz; onları tur sonu derlemesi yakalar.

### Kod gezinme (clangd)

Ajan sembol aramak için metin araması yerine `code_nav` kullanır: makrolar, aynı adlı yerel değişkenler ve
yorumlardaki geçişler karışmaz. Bir fonksiyonun imzasını değiştirmeden önce başvuruları ve çağıranları bulur.

- clangd proje başına bir kez başlar, aynı projedeki oturumlar paylaşır; 10 dakika kullanılmazsa kapanır.
- `compile_commands.json` varsa clang-tidy ile aynı uyarlanmış kopya (`.yonga/cdb/`) kullanılır; dizin
  `.yonga/cdb/.cache/clangd/` altına yazılır. Proje ve derleme klasörüne bir şey yazılmaz.
- `compile_commands.json` yoksa clangd varsayılan bayraklarla çalışır: başlıklar bulunamayabilir, başvurular
  eksik kalabilir. Ajan bunu sonuçta belirtir.
- Büyük projelerde ilk dizinleme bir iki dakika sürebilir; bu sırada gelen sonuçlar eksik olabilir ve ajan bunu
  not eder. Dizin diskte kalır, sonraki açılışlar hızlıdır.

### Simülasyon (QEMU / Renode)

Donanım yokken iki kullanım için:

1. **Hedef üzerinde birim testi:** Unity / GoogleTest testleri hedef için derlenir, QEMU'da çalışır. Testler
   semihosting ile yazdırır ve `SYS_EXIT` ile çıkar; çıkış kodu ve test özeti sonuçtur.
2. **Firmware duman testi:** firmware açılır, seri porta beklenen satırı yazar (`expect`, ör. `SELFTEST OK`).
   Sürekli dönen firmware için süre dolması olağandır; beklenen çıktı görülünce hemen durulur.

HardFault iletileri ve QEMU'nun ölümcül hataları her zaman başarısızlıktır; `fail` ile ek bir hata deseni
verilebilir (ör. `ASSERT|PANIC`).

QEMU makinesi MCU'dan seçilir; ELF'in yükleme adresleri makinenin belleğine sığmıyorsa çalıştırılmaz:

| MCU | QEMU makinesi |
|-----|---------------|
| STM32F405 / F407 / F415 / F417 | `netduinoplus2` |
| STM32F2xx | `netduino2` |
| STM32F100–F103 | `stm32vldiscovery` (8 KB RAM: F103 firmware'i RAM taşmasıyla çökebilir) |
| STM32L475 / L476 / L486 | `b-l475e-iot01a` |
| Kodu 0x0'dan başlayan Cortex-M3/M4/M7/M33/M55 | `mps2-an385` / `an386` / `an500` / `an505`, `mps3-an547` |

Başka bir makine için YONGA.md'ye `qemu-makine:` yazın.

**Sınırlar:** QEMU'nun STM32 çevre birimi desteği azdır: USART ve zamanlayıcı var; GPIO, DMA, I2C, ADC ve saat
kurulumu (RCC hazır bayrakları) yok. HAL'in saat kurulumu sonsuza dek bekleyebilir. Bu yüzden:

- birim testlerini çevre birimine dokunmayan kodla (sürücü katmanı soyutlanmış) ve semihosting çıktısıyla yazın;
- çevre birimi davranışı gerekiyorsa Renode kullanın. Renode bir betik ister (YONGA.md `renode-betik:`). Betik
  makineyi kurar, ELF'i `sysbus LoadELF $bin` ile yükler ve UART'ı `showAnalyzer sysbus.usart2` ile açar:

```text
:name: STM32F4 Discovery
using sysbus
mach create "stm32f4"
machine LoadPlatformDescription @platforms/boards/stm32f4_discovery-kit.repl
showAnalyzer sysbus.usart2
sysbus LoadELF $bin
```

Seri port ve semihosting çıktıları `.yonga/sim/` altına yazılır. Renode'da UART satırları Renode günlüğünden
ayrılır ve kendi kanallarında (USART2…) önekleri atılmış olarak görünür; Unity/GoogleTest özeti oradan okunur.
Renode'da semihosting kullanılmaz: testler UART'tan yazdırılır. Renode'un açılışı birkaç saniye sürdüğü için
varsayılan süre Renode'da 60 sn, QEMU'da 20 sn'dir.

> **Renode çevrimdışı:** Renode'un STM32 platform dosyaları register adları için bir SVD dosyasını internetten
> indirir (`dl.antmicro.com`). İnternet yoksa her çalıştırma 5 denemeyle **yaklaşık 40 sn** bekler, sonra
> simülasyon yine çalışır. Bekleme olmasın diye: interneti olan bir makinede aynı betiği bir kez çalıştırın ve
> `%APPDATA%\renode\` altındaki `cached_binaries` klasörünü ve `binaries_index` dosyasını çevrimdışı makinedeki
> kullanıcının `%APPDATA%\renode\` klasörüne kopyalayın. Önbellek dizini yalnızca adresleri tutar, makineye bağlı
> yol içermez. Ajan indirme hatasını görürse sonuçta bunu hatırlatır.

Denenmiş sürümler: QEMU 11.1.0 (qemu.weilnetz.de Windows derlemesi), Renode 1.17.1 (windows-portable),
STM32F4 için `netduinoplus2` ve `stm32f4_discovery-kit` platformu.

> **Güvenlik:** semihosting, firmware'in bu bilgisayarda dosya açmasına izin verir. Bu yüzden simülasyon her
> komut gibi izin motorundan geçer ve Plan modunda sunulmaz. Güvenmediğiniz ELF'leri çalıştırmayın.

### MISRA kural metinleri

cppcheck'in MISRA C:2012 eklentisi kural metinlerini içermez: metinler telifli olduğu için kullanıcı, lisanslı MISRA
belgesinden bir metin dosyası hazırlar. Biçim cppcheck'in `misra.py` biçimidir:

```text
Appendix A Summary of guidelines
Dir 4.6 Advisory
typedefs that indicate size and signedness should be used in place of the basic numerical types
Rule 10.4 Required
Both operands of an operator in which the usual arithmetic conversions are performed shall have the same
essential type category
Rule 17.3 Mandatory
A function shall not be declared implicitly
Appendix B
```

- Kategori kural satırında ya da bir sonraki satırda olabilir. Metnin devam satırları küçük harfle başlar;
  büyük harfle başlayan satır (bölüm başlığı) metne eklenmez.
- `Appendix A` başlığı yoksa dosyanın başından okunur. UTF-8 ya da Windows-1252 olabilir.
- Dosyayı YONGA.md'de `misra-kurallari:` ile verin; proje dışında olabilir (ör. ortak bir standartlar klasörü).

`analyze` (misra) çıktısının başında dosyanın özeti yazar (ör. "143 kural + 17 yönerge (Mandatory 16 · Required
109 · Advisory 35)"); bozuk satırlar varsa uyarır. Bulguların önemi kategoriden gelir:

| Kategori | Önem | Anlamı |
|----------|------|--------|
| Mandatory | hata | Sapma yapılamaz |
| Required | uyarı | Yalnızca belgelenmiş, onaylı sapmayla kabul edilir |
| Advisory | not | Önerilir |

**Onaylı sapmalar** cppcheck bastırma dosyasına yazılır ve YONGA.md'de `misra-sapmalar:` ile verilir. Dosyadaki
bastırmalar tüm cppcheck çalıştırmalarına uygulanır. Yol kısmı proje köküne göre göreli (`src/hal/*.c`,
`src\hal\uart.c`), joker (`*/uart.c`) ya da mutlak olabilir (cppcheck 2.22 ile denendi):

```text
# Sapma S-012: donanım register erişimi (bkz. docs/sapmalar.md)
misra-c2012-11.4:src/hal/*.c
misra-c2012-15.5
```

Eklenti Python 3 ister. Python bulunamazsa ajan bunu açıkça söyler ve sonucu "denetim yapılamadı" olarak döndürür;
yolu `config.json` → `"araclar": { "python": "…/python.exe" }` ile verin. Denenmiş: cppcheck 2.22.0 ve Python 3.14.

### Araçların bulunması

Araçlar PATH'te olmasa da bulunur:

1. `config.json` → `"araclar"`
2. araç paketi: `<kurulum klasörü>\araclar` (`yonga-kurulum araclar-kur`, bkz. [KURULUM.md §9](KURULUM.md#9-araç-paketi-kurulumu));
   geliştirme ortamında depodaki `tools/`. Kök, `*\bin` ve `*` alt klasörleri aranır.
3. PATH
4. Bilinen kurulum klasörleri:
   - Visual Studio'nun LLVM'i (clang, clang-tidy), CMake'i ve Ninja'sı
   - LLVM, CMake, Cppcheck kurulumları
   - Arm GNU Toolchain
   - STM32CubeCLT ve STM32CubeIDE
   - MSYS2

Bulunan klasörler komut çalışırken PATH'in **sonuna** eklenir; `cmake --build build` gibi komutlar ayrıca PATH ayarı gerektirmez.

```powershell
yonga araclar
```

Bu komut bulunan araçları (sürüm ve kaynakla) ve proje tespitini gösterir. Bulunamayan bir aracın yolunu elle verin:

```json
{ "araclar": { "cppcheck": "D:/araclar/cppcheck/cppcheck.exe", "arm-none-eabi-gcc": "D:/arm/bin/arm-none-eabi-gcc.exe" } }
```

Araç kimlikleri:

- Derleme: `cmake`, `ctest`, `ninja`, `make`
- Derleyiciler: `arm-none-eabi-gcc`, `gcc`, `clang`, `cl`
- Analiz ve biçimlendirme: `clang-tidy`, `clang-format`, `clangd`, `cppcheck`
- Simülasyon: `qemu-system-arm`, `renode`
- MISRA eklentisi: `python` (Microsoft Store'un sahte `python` kısayolu sayılmaz)

### Notlar

- **clang-tidy için** `compile_commands.json` gerekir. CMake'te `-DCMAKE_EXPORT_COMPILE_COMMANDS=ON` ile üretilir.
  arm-none-eabi-gcc projelerinde ajan, clang'ın tanımadığı GCC bayraklarını (`-specs=nano.specs`…) atar ve
  `--target=arm-none-eabi` ile newlib başlıklarını ekleyen bir kopyasını `.yonga/cdb/` altına yazar. Özgün dosyaya
  dokunulmaz.
- **MISRA:** cppcheck'in MISRA eklentisi Python ister. Kural metinleri lisanslıdır; elinizdeyse YONGA.md'ye
  `misra-kurallari:` satırını yazın (bkz. [MISRA kural metinleri](#misra-kural-metinleri)). Yoksa bulgular yalnızca
  kural numarasıyla gelir.
- **Artımlı derleme:** derleme sistemi yalnızca değişen dosyaları derler; değişmemiş dosyaların uyarıları tekrar
  görünmez. Tüm uyarılar için `analyze` (all) ya da temiz derleme (`build` clean) kullanın.
- **Bellek farkı:** ELF her değiştiğinde önceki ölçüm `.yonga/bellek.json` dosyasına yazılır. Fark, son iki farklı
  ELF arasındadır.

## 8. Proje belleği: `YONGA.md`

Proje kökündeki `YONGA.md` her oturumun başında sistem istemine eklenir. Eski adla yazılmış `AJAN.md` de okunur
(ikisi birden varsa `YONGA.md`). Proje klasöründeki eski `.ajan` durum klasörü ilk oturumda `.yonga` olarak yeniden
adlandırılır; oturumlar ve geri alma kayıtları korunur. Taslağını ajan hazırlayabilir:

```powershell
yonga init
```

Arayüzde aynı işi klasör seçildikten sonra görünen proje kartındaki *YONGA.md oluştur* düğmesi yapar. Taslak
tespit edilenleri yazar:

- MCU, çekirdek, araç zinciri, RTOS ve SDK
- derleme/test komutları ve linker script
- varsayılan gömülü kurallar; CubeMX projelerinde "yalnızca USER CODE blokları düzenlenir" kuralı da eklenir

Var olan YONGA.md'nin üzerine yazılmaz.

**`## Komutlar` bölümü** araçların ne çalıştıracağını belirler; diğer bölümler olduğu gibi sistem istemine girer:

```markdown
## Komutlar
- derleme: cmake --build build
- test: cmake --build build-host; if ($LASTEXITCODE -eq 0) { ctest --test-dir build-host --output-on-failure }
- analiz: (boş: ajan cppcheck / clang-tidy'yi kendisi çalıştırır)
- elf: build/firmware.elf
- linker: STM32F407VGTX_FLASH.ld
- misra-kurallari: D:/standartlar/misra-c2012.txt
- misra-sapmalar: docs/misra-sapmalar.txt
- qemu-makine: netduinoplus2
- renode-betik: sim/kart.resc
- simulasyon: (boş: QEMU / Renode ajan tarafından çalıştırılır)
```

Komutlar PowerShell'de çalışır. PowerShell 5.1'de `&&` olmadığı için ardışık komutlar yukarıdaki
`; if ($LASTEXITCODE -eq 0) { … }` kalıbıyla yazılır. Boş bırakılan satırlar proje yapısından tahmin edilir.

| Anahtar | Diğer yazımlar | Anlamı |
|---------|----------------|--------|
| `misra-kurallari` | `misra` | MISRA kural metni dosyası |
| `misra-sapmalar` | `sapmalar`, `misra-suppressions` | cppcheck bastırma dosyası (onaylı sapmalar) |
| `qemu-makine` | `qemu-machine` | QEMU makinesi (MCU'dan seçileni geçersiz kılar) |
| `renode-betik` | `renode-script` | Renode `.resc` betiği; varsa simülasyon Renode ile yapılır |
| `simulasyon` | `sim`, `simulation` | Özel emülatör komutu. `{elf}` ELF yoluyla değiştirilir. Kabuksuz çalışır: yönlendirme ve `;` kullanılamaz |

## 9. `.yonga` klasörü

Proje kökünde oluşur ve kendi `.gitignore` dosyasıyla depoya girmez.

| Yol | İçerik |
|-----|--------|
| `sessions/<kimlik>.jsonl` | Oturumun tam dökümü (oturum buradan yeniden kurulur) |
| `checkpoints/<kimlik>.json` | Tur bazında dosya önce/sonra özetleri |
| `objects/` | Dosya içerikleri (içerik adresli, tekrar etmez) |
| `ekler/<kimlik>/` | Oturuma eklenen dosyaların kopyaları (oturumla birlikte silinir) |
| `audit.jsonl` | Her araç çağrısının denetim kaydı |
| `bellek.json` | Son iki ELF ölçümü (bellek farkı için) |
| `cdb/compile_commands.json` | clang-tidy ve clangd için uyarlanmış derleme veritabanı |
| `cdb/.cache/clangd/` | clangd dizini (silinirse yeniden oluşturulur) |
| `sim/` | Son simülasyonun seri port (`uart0…5.txt`) ve semihosting çıktıları |

Oturum `yonga ui` kenar çubuğundan silindiğinde döküm ve geri alma verisi silinir; proje dosyalarına dokunulmaz.

## 10. Sorun giderme

| Belirti | Çözüm |
|---------|-------|
| "Model sunucusuna (Gateway) ulaşılamıyor" | `config.json` → `sunucu` adresini ve bu bilgisayarın IP izin listesinde olduğunu kontrol edin |
| "Yerel ajan bu tarayıcıyı tanımadı" | Sayfayı Başlat menüsündeki Yonga kısayoluyla açın; doğru anahtarı o verir |
| "Yerel ajan kapalı" | **Yerel ajanı başlat** düğmesi ya da Başlat → Yonga. Düğme çalışmıyorsa `yonga-kurulum yerel-ajan ac` |
| CLI modeli "komutu bulunamadı" diyor | **Bu bilgisayar** sayfasında tam yolu verin; sunucu modelleri etkilenmez |
| Ajan CLI modeliyle araç çağıramıyor, konuyu unutuyor | Küçük model ya da küçük bağlam. Ollama'da `OLLAMA_CONTEXT_LENGTH` ayarlayın |
| Ajan neden bekliyor? | Yazma kutusunun üstündeki sıra şeridine bakın; sunucu modeli başka isteklerle doluysa sıranız yazar |
| Klasör penceresi açılmıyor | *Gözat* ile uygulama içi gezgini kullanın veya yolu yazın |
| Port kullanımda | `yonga ui --port 8782` |
| Ajan aynı hatada dönüp duruyor | Durdurun, ret notu veya yeni mesajla yön verin; gerekiyorsa *Geri al* |
| "Derleme komutu bulunamadı" | YONGA.md → `## Komutlar` → `- derleme: …` satırı ekleyin (`yonga init` taslak üretir) |
| "cppcheck / clang-tidy bulunamadı" | `yonga araclar` ile kontrol edin; yolu `config.json` → `"araclar"` ile verin |
| clang-tidy başlık bulamıyor | `compile_commands.json` güncel mi? arm-none-eabi-gcc bulunuyor mu (newlib başlıkları ondan alınır)? |
| `code_nav` sunulmuyor | clangd bulunamadı: `yonga araclar` ile kontrol edin (LLVM ya da Visual Studio C++ araçlarıyla gelir) |
| `code_nav` başvuruları eksik | `compile_commands.json` yok ya da eski; ilk dizinleme sürüyor olabilir (sonuçtaki nota bakın) |
| Renode her çalıştırmada ~40 sn bekliyor | Platform dosyasının SVD indirmesi; Renode önbelleğini kopyalayın ([Simülasyon](#simülasyon-qemu--renode)) |
| Simülasyonda hiç çıktı yok | Firmware QEMU'da desteklenmeyen bir çevre biriminde (çoğunlukla saat kurulumu) bekliyor. Testleri semihosting ile yazdırın ya da Renode kullanın |
| "ELF … makinesinde çalışamaz" | ELF başka bir kartın bellek haritasıyla bağlanmış; `qemu-makine:` ile uyan bir makine seçin ya da testleri o kartın linker script'iyle derleyin |
| "MISRA eklentisi çalışmadı" | Python 3 bulunamadı ya da eklenti hata verdi: `yonga araclar`, gerekirse `config.json` → `"araclar": { "python": … }` |
| MISRA bulgularında metin yok | YONGA.md `misra-kurallari:` dosyasının biçimi: analiz çıktısındaki "Kural metni dosyası" uyarısına bakın |
| Derleme hatası "tanınmadı" | Araç ham çıktının sonunu verir; hata biçimini örnek çıktıyla birlikte bildirin (ayrıştırıcı genişletilir) |
| `yonga guncelle` imza/özet hatası veriyor | Gateway'deki paket dosyaları bozuk olabilir; sunucuda `yonga-kurulum dogrula`, gerekirse `onar` ([KURULUM.md §7](KURULUM.md#7-doğrulama-ve-onarım)). Etkin sürüm değişmez |
| Güncellemeden sonra eski arayüz görünüyor | Terminalde açık `yonga ui` eski sürümle çalışıyor; kapatıp yeniden açın. Arka plandaki ajan boşta kalınca kendisi geçer |
