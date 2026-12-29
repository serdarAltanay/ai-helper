# Yonga — Çevrimdışı Gömülü C++ Yapay Zekâ Asistanı

İnternetsiz (air-gapped) ortamda çalışmak üzere tasarlanmış, gömülü C/C++ ekipleri için yapay zekâ asistanı.

Sunucu–istemci mimarisi:

- Modeller tek GPU'lu bir sunucu PC'de llama.cpp ile çalışır.
- Servis yerel ağdaki geliştirici bilgisayarlarına verilir; her şey tek bir PC'de de çalışabilir.
- Erişim, yönetim panelinden girilen **IP izin listesi** ile denetlenir.
- Kurulum teslim diskinden yapılır; motor, modeller ve sistem bağımlılıkları dahil her şey imzalı paketlerdedir.

> Ürünün adı **Yonga**, komutu `yonga`. Web arayüzünde görünen ad `gateway.config.json` içindeki `appName` ile değiştirilebilir.

**Kılavuzlar** (teknik olmayan, adım adım; ekran görüntüleriyle):

- [Kurulum Kılavuzu](docs/kilavuz/KURULUM-KILAVUZU.md): tek bilgisayar, sunucu, geliştirici bilgisayarı; güncelleme, yedek, sorun giderme
- [Kullanım Kılavuzu](docs/kilavuz/KULLANIM-KILAVUZU.md): sohbet, dosya ekleme, belge kütüphanesi, kodlama ajanı, görsel üretimi
- [Sunucu–İstemci Denemesi](docs/kilavuz/SUNUCU-ISTEMCI-TESTI.md): tek bilgisayarda benzetim, sonuçlar, iki bilgisayarla kabul testi

**Teknik belgeler:**

- Mimari: [docs/MIMARI.md](docs/MIMARI.md)
- Kurulum, güncelleme, bağımlılıklar, ekransız sunucu: [docs/KURULUM.md](docs/KURULUM.md)
- Model katmanları, seçim ve yedeklilik: [docs/MODELLER.md](docs/MODELLER.md)
- Model ayarı (hız, bellek, bağlam, düşünme): [docs/MODEL-AYARI.md](docs/MODEL-AYARI.md)
- Ölçüm düzeneği ve C/C++ görev seti: [docs/OLCUM.md](docs/OLCUM.md)
- Ajan kullanım kılavuzu: [docs/YONGA.md](docs/YONGA.md)
- Doküman koleksiyonları ve arama (RAG): [docs/DOKUMANLAR.md](docs/DOKUMANLAR.md)
- Araştırma raporu: [reports/](reports/) — ayrıntılı notlar [research_notes/](research_notes/)

## Kurulum (depodan, internetsiz)

Depo bütün bağımlılıklarını taşır ([vendor/](vendor/BENIOKU.md)): Node.js, npm paketleri, llama.cpp motoru + CUDA,
VC++ çalışma zamanı, clang/cmake/ninja/cppcheck/python/qemu. Bilgisayarda Node, npm, Visual Studio ya da internet
gerekmez. Depoyu klonlayın (ya da USB diskle kopyalayın) ve `kur.bat`'ı çift tıklayın:

```powershell
git clone https://github.com/serdarAltanay/ai-helper.git C:\Yonga-Depo
```

```powershell
C:\Yonga-Depo\kur.bat --model-yolu D:\modeller
```

- Belge araması için iki küçük model (embedding, rerank; 1.3 GB) depoyla gelir (`modeller\parcalar\`). Büyük modeller
  (GGUF, katmana göre 13–157 GB) depoda yoktur: internetli bir bilgisayarda `modelleri-indir.bat --katman K1.5 --hedef E:\modeller`
  ile indirilir (sabit Hugging Face sürümleri, boyut ve SHA-256 denetimi, kaldığı yerden sürme), sonra
  `--model-yolu <klasör>` ile verilir. Ayrıntı: [Kurulum Kılavuzu §4.2](docs/kilavuz/KURULUM-KILAVUZU.md#42-büyük-modelleri-indirme).
  Büyük model verilmezse sistem yalnızca küçük modellerle kurulur; büyükler sonradan eklenir.
- Modeller iki yoldan verilir, her yol ayrı bir daldadır: `modeller-paketle` (`main` ile aynı; `kur.bat` modellerden
  imzalı model paketi üretir) ve `modeller-elle` (hazır GGUF klasörü paketsiz kopyalanır ya da taşınır;
  `git clone -b modeller-elle …`). Seçim ve adımlar: [Kurulum Kılavuzu §2.2](docs/kilavuz/KURULUM-KILAVUZU.md#22-modeller-nasıl-gelecek).
- `kur.bat` önce depodaki dosyalardan teslim paketlerini üretir (`dist\teslim\`; başka bilgisayarlara da taşınabilir),
  sonra kurulum sihirbazını açar. Seçenekler ve roller: [docs/KURULUM.md §0](docs/KURULUM.md#0-depodan-kurulum-kurbat).

## Durum

| Bileşen | Durum |
|---------|-------|
| Gateway: IP izin listesi, yönetici oturumu, denetim kaydı | ✔ |
| Gateway: profil → yedek zinciri (birincil / yedek / acil durum), sağlık kontrolü, otomatik yedeğe geçiş | ✔ |
| Gateway: sohbet geçmişi, SSE akışı, OpenAI uyumlu `/v1` uçları | ✔ |
| Web: Sohbet, Yönetim (Erişim, Modeller, Denetim, Sistem) | ✔ |
| Ajan çekirdeği: araçlar, izin modları (sor / otomatik / plan), tur bazında geri alma, tur özeti | ✔ |
| Ajan bağlam yönetimi: tam döküm, eski çıktıları budama, yapılandırılmış özetleme, geçmişte arama | ✔ |
| Ajan terminal arayüzü (`yonga`) | ✔ |
| Ajan web arayüzü (`yonga ui`): yerel klasör seçimi, izin kartları, diff, geri alma, görev listesi | ✔ |
| Doküman okuma: PDF (sayfa, yer imi, üst/alt bilgi temizliği), DOCX, XLSX, Markdown/metin | ✔ |
| Doküman koleksiyonları: yükleme, işleme kuyruğu, hibrit arama (BM25 + vektör + yeniden sıralama) | ✔ |
| Sohbette kaynaklı yanıt ([n] alıntıları), yönetim panelinde Dokümanlar sekmesi ve arama testi | ✔ |
| Sohbette soru düzenleme, silme, yeniden üretme, kopyalama; yanıtı Word/Excel indirme; kod bloğu indirme ve HTML/SVG önizleme | ✔ (20.12.2026, tarayıcıda gerçek modelle) |
| Sohbette dosya ve görsel ekleri (PDF, DOCX, XLSX, HTML, CSV, XML, kaynak kod; PNG/JPEG/GIF/BMP, WebP/SVG tarayıcıda çevrilir), görsel destekli modele yönlendirme | ✔ (20.12.2026, Qwen3.5-9B + mmproj ile) |
| Görsel üretimi: Z-Image Turbo + stable-diffusion.cpp (Vulkan), GPU'yu dil modeliyle paylaşma | ✔ (RTX 4060 8 GB: 1024×1024, 8 adım ~65 sn) |
| Model dosyası silinince/eklenince motor planının kendiliğinden yenilenmesi (denetleyici dakikada bir bakar) | ✔ |
| Ajan: `read_document`, `search_docs`, `write_docx` (Markdown → Word) | ✔ |
| Taranmış PDF için OCR, sayfa görselini görsel modele okutma, PDF/diyagram üretimi | Sonraki faz |
| Gömülü araçlar: `build` (yapılandırılmış hata listesi + flash/RAM ve fark), `analyze` (cppcheck / clang-tidy / MISRA), `run_tests`, `memory_report` | ✔ |
| Araç zinciri keşfi (PATH dışındaki VS / Arm GNU / STM32CubeCLT kurulumları), `yonga araclar`, `yonga init` (YONGA.md taslağı) | ✔ |
| clangd ile kod gezinme (`code_nav`): tanım, başvurular, çağıranlar, tip/ofset bilgisi, taslak | ✔ |
| QEMU/Renode simülasyonu (`simulate`): seri port, semihosting, hedef üzerinde Unity/GoogleTest | ✔ (QEMU 11.1.0 ve Renode 1.17.1 ile denendi) |
| MISRA kural metinleri ve onaylı sapmalar (`misra-kurallari`, `misra-sapmalar`) | ✔ (cppcheck 2.22.0 + Python 3.14 ile denendi) |
| İmzalı çevrimdışı kurulum paketi (taşınabilir Node), sunucu/istemci kurulumu, araç paketi | ✔ |
| Güncelleme (istemciler Gateway'den alır), otomatik geri dönüş, `geri-al`, `dogrula` / `onar` | ✔ |
| Gateway denetleyicisi + açılışta başlayan Windows görevi, günlük veritabanı yedeği | ✔ |
| Kurulum sihirbazı: tek bilgisayar / sunucu / geliştirici, donanım algılama ve katman önerisi, sessiz kurulum | ✔ (K0 dizüstünde yönetici kurulumuyla denendi) |
| Model motoru (llama.cpp router + embedding + rerank) denetleyicinin yönetiminde; motor ve model paketleri | ✔ |
| Model katmanları K0–K4 ve K1.5 (RTX 4000 Ada 20 GB, Qwen3.6-35B-A3B) | K0 ölçüldü; K1.5 kullanıcı testinde çalıştı, ölçüm bekliyor; diğerleri [D] |
| Efor başına model (K1.5: hızlı Qwen3.5-9B, normal Qwen3.6-35B-A3B, yüksek Qwen4-35B-A3B, derin Qwen3.6-27B) ve elle model seçimi (web, `yonga ui`, `--model`, `/model`) | ✔ (Qwen4 dizüstünde b13007 ile CPU'da yüklenip yanıt verdi; hedef PC'de ölçülmedi) |
| Bağımlılık denetimi ve teslim diskinden internetsiz kurulum (VC++, NVIDIA sürücüsü, motor, modeller, araçlar) | ✔ (NVIDIA sessiz kurulumu gerçek kartta denenmedi) |
| Bu PC'ye özel motor ayarı (`yerel-ayar.json`), model ayar rehberi | ✔ |
| Depodan internetsiz kurulum: `kur.bat` + `vendor/` (Node, npm önbelleği, motor, araçlar, VC++; büyük dosyalar parçalı) | ✔ (15.12.2026, PATH'te Node/Git olmayan temiz ortamda: modelsiz ve hazır GGUF ile tek bilgisayar, sohbet, ajan, `dogrula-set` 44/44) |
| Modelsiz kurulum, sonradan model ekleme; model sunucularının Gateway'e kendiliğinden tanımlanması (parolasız), `--motor-portu`, dolu port uyarısı | ✔ (14.12.2026 kabul testi, temiz ortam: modelsiz → `modeller-kur`, model paketli teslim diski, hazır GGUF `--model-yolu --tasi`, istemci rolü; hepsi `--hizmet-yok`. Hizmetli kurulum bu turda yönetici izni gerektiği için denenmedi) |
| Ekransız sunucu: uyku kapatma, Yönetim → Sunucu sekmesi (GPU, motorlar, yüklü modeller, günlükler, yeniden başlatma) | ✔ |
| Efor seviyeleri (hızlı / normal / yüksek / derin), profil başına düşünme bütçesi ve zaman aşımları | ✔ |
| Gateway kuyruğu: model başına eşzamanlılık, model değişimi koruması, etkileşimli istek önceliği | ✔ |
| Kuyruğun görünmesi: yazma kutusunun üstünde kendi sıranız, Yönetim → İş kuyruğu'nda bütün istekler ve geçmiş | ✔ (29.12.2026, gerçek modelle; dört istemci tek PC'de benzetildi) |
| İstemci anahtarı: geçmiş IP'ye değil bilgisayara bağlı; ajan terminal açmadan başlar, sohbet ve ajan geçmişi açılışta gelir | ✔ (29.12.2026, kurulu sistemde; iki ayrı PC'de denenmedi) |
| Kendi yapay zekâ hizmeti: `opencode.json` arayüze sürüklenir, Yonga hizmete doğrudan bağlanır (OpenCode gerekmez) ya da dosyayı OpenCode ile olduğu gibi kullanır; kapalı program, eksik anahtar uyarısı | ✔ doğrudan bağlantı Ollama'nın OpenAI uyumlu ucuyla; OpenCode taklit programla sınandı |
| Harici CLI model kaynağı: istemcide kurulu CLI sohbette ve ajanda model olur, istek Gateway'e uğramaz | ✔ Ollama ile; diğer CLI'lar taklit programlarla sınandı |
| Ajana dosya, görsel ve `@` ile proje bağlamı ekleme (arayüzde ataç / sürükle-bırak / yapıştırma, terminalde `--ek`) | ✔ (29.12.2026, kurulu sistemde Qwen3.5-9B ile: PDF, şema görseli, dosya, klasör, satır aralığı) |
| Yönetim → İzleme: GPU/CPU kadranları, isteğe bağlı güç sınırı | ✔ (CPU sınırı gerçek ölçümle doğrulandı; ekran kartı sınırı ve `guc-yetkisi` görevi denenmedi) |
| Ajan: kopmaya dayanıklı model çağrısı, arka plan işleri (`yonga is`, 12 saate kadar), `yonga incele`, `--json` | ✔ |
| Ölçüm düzeneği (`yonga-olcum`): hız, görev seti, Ollama ve Claude kıyası | ✔ (Claude yolları sahte API ile sınandı) |
| Gömülü C/C++ görev seti: 44 görev, 15 alan | ✔ (`dogrula-set` 44/44) |
| LoRA ince ayarı (isteğe bağlı) | Yapılmadı (gerekçe: [MODEL-AYARI.md](docs/MODEL-AYARI.md) §9) |

## Gereksinimler

- **Kurulum için:** yalnızca 64 bit Windows 10/11; gereken her şey depoda (`kur.bat`).
- **Geliştirme için:** Node.js 24.11.x (sabit sürüm; yerleşik SQLite ve TypeScript çalıştırma kullanılır, derlenmesi
  gereken yerel modül yoktur). Depodaki `vendor\node\` de kullanılabilir. npm paketleri depodaki önbellek arşivinden
  (`vendor\npm.tar`) internetsiz kurulur; `kur.bat` bunu kendisi yapar.
- Model motoru: kurulumla gelen llama.cpp (PC sınıfı). Gateway, OpenAI uyumlu başka uçlara da (vLLM, SGLang)
  bağlanabilir. Öneri ve gerekçe: [docs/MODELLER.md](docs/MODELLER.md)

## Depo yapısı

```
apps/gateway     Merkezi servis (Fastify + node:sqlite). TypeScript doğrudan Node ile çalışır, derleme yok.
apps/gateway/dev Sahte model sunucusu (mock-llm) — GPU olmadan test ve bakım için
apps/web         Web arayüzü (Vite + React). `npm run build` ile derlenir, Gateway ve `yonga ui` tarafından sunulur.
apps/agent       `yonga` komutu: terminal arayüzü + `yonga ui` yerel sunucusu (127.0.0.1)
packages/core    Ajan çekirdeği: döngü, araçlar, izinler, checkpoint, bağlam yönetimi (çalışma anı bağımlılığı yok)
packages/documents PDF/DOCX/XLSX okuma, parçalama, Markdown → DOCX yazma (tek bağımlılık: pdfjs-dist, Apache-2.0)
packages/embedded Araç keşfi, derleyici/analiz/test çıktısı ayrıştırma, ELF + linker script bellek raporu, proje tanıma (bağımlılık yok)
packages/kurulum `yonga-kurulum`: paket üretimi ve imza, kurulum sihirbazı, güncelleme, geri alma, denetleyici,
                 model motoru ve katalog (katalog.json), bağımlılık denetimi (bağımlılık yok)
packages/olcum   `yonga-olcum`: hız ölçümü, görev seti koşturucu, puanlama, Claude/Ollama kıyası; gorevler/ (44 görev)
packages/protocol Ortak tipler (yalnızca tip)
scripts/dev.ts   Geliştirme ortamını tek komutla başlatır
docs/            Mimari ve model dokümanları
```

## Geliştirme

```powershell
npm install
npm run dev
```

`npm run dev` dört süreç başlatır: sahte model sunucusu (`:8790`), Gateway (`:8780`), yerel ajan sunucusu (`:8781`), Vite (`:5173`).
Yedeğe geçişi denemek için `npm run dev -- --yedek` ikinci sahte sunucuyu (`:8791`) da başlatır.

- Sohbet: <http://localhost:5173>
- Ajan (yerel anahtarla): <http://localhost:5173/?anahtar=gelistirme-anahtari-0123456789abcdef#/ajan>

Sahte model sunucusu araç çağrılarını da taklit eder (klasörü listeler → dosya okur → görev listesi → düzenleme → komut → özet),
böylece ajanın tüm akışı GPU olmadan denenebilir. Geliştirme ajan verisi `apps/agent/.dev-home/` klasöründedir.
Sahte sunucu ayrıca belirlenimci bir embedding (`mock-embed-256`) ve terim örtüşmesine dayalı bir yeniden sıralayıcı sunar;
geliştirme ortamında bunlar `embedding` ve `rerank` profillerine otomatik bağlanır, doküman araması da GPU'suz denenir.

- Geliştirme verisi `apps/gateway/data/` klasöründedir; silinirse her şey sıfırlanır.
- İlk açılışta yönetim panelinde yönetici parolası belirlenir (yalnızca localhost'tan). Yerel geliştirme veritabanında kullanılan test parolası: `gelistirme-parola-123`.

Diğer komutlar:

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run build
```

Kurulum paketi (typecheck + test + derleme, sonra imzalı paket `dist\paket\` altına):

```powershell
npm run paket
```

İlk kez paket üretmeden önce imza anahtarını oluşturup yedekleyin: `npm run paket:anahtar`
(ayrıntı: [docs/KURULUM.md §2](docs/KURULUM.md#2-paketleri-hazırlama-geliştirme-bilgisayarında)).

## Sahaya kurulum

En kısa yol depodaki `kur.bat`'tır (yukarıda): teslim paketlerini kendisi üretip kurar. Aşağıdaki adımlar teslim
diskini elle hazırlamak içindir. Sunucu ve geliştirici bilgisayarları **kurulum paketiyle** kurulur; hedef bilgisayarda
Node, npm veya internet gerekmez. Ayrıntı, güncelleme, geri alma ve yedekler: [docs/KURULUM.md](docs/KURULUM.md).

1. **Teslim diskini hazırlayın** (geliştirme bilgisayarında). Paketlerin hepsi aynı imza anahtarıyla üretilir ve tek bir
   klasöre konur ([KURULUM.md §1–2](docs/KURULUM.md#1-teslim-diski)):

   | Paket | Komut |
   |-------|-------|
   | Uygulama | `npm run paket` |
   | Motor | `npm run paket -- motor-paketi <llama.cpp klasörü>` |
   | Modeller | `npm run paket -- model-paketi --katman K1.5 <gguf klasörü>` |
   | Araçlar | `npm run paket:araclar -- <klasör> --surum …` |
   | Sistem bileşenleri | `npm run paket:bagimliliklar -- --surum …` |

2. **Sunucu ya da tek bilgisayar:** teslim diskindeki `yonga-<sürüm>-win32-x64\kur.cmd` dosyasını çift tıklayın.
   Sihirbaz şunları yapar:
   - Rolü sorar, donanımı algılar ve model katmanını önerir.
   - Eksik sistem bileşenlerini diskten kurar.
   - Motoru ve modelleri kopyalar. Modeller bu bilgisayarda zaten duruyorsa model paketi gerekmez: sihirbaz klasör
     yolunu sorar, tanıdığı modelleri kopyalar ya da taşır (sonradan: `yonga-kurulum modeller-ekle <klasör>`;
     [KURULUM.md §3.1.1](docs/KURULUM.md)). Bütün modellerin olması gerekmez; olmayan rol eldeki modele düşer.
   - Yönetici parolasını ve izinli ağı sorar.
   - Açılışta oturum açmadan başlayan hizmeti kurar.
   - Gateway'deki model sunucularını ve zincirleri kendisi tanımlar.

   Kurulum `C:\Yonga` altına yapılır.
3. **Geliştirici bilgisayarları** (yönetici hakkı gerekmez; paket bir ağ paylaşımından da çalışır):

   ```powershell
   .\kur.cmd --rol istemci --sunucu http://<sunucu>:8780
   ```

4. Kontrol: `C:\Yonga\yonga-kurulum bagimliliklar` (her bileşen `tamam` olmalı) ve `yonga-olcum hiz …`
   ([MODEL-AYARI.md](docs/MODEL-AYARI.md)).
5. Güncelleme:
   - Sunucuda `C:\Yonga\yonga-kurulum guncelle <yeni paket>`; motor ve modeller için `motor-kur` ve `modeller-kur`.
   - Geliştirici bilgisayarlarında `yonga guncelle`; yeni sürüm Gateway'den alınır.

`gateway.config.json` alanları: `host`, `port`, `dataDir`, `webDist`, `appName`, `healthIntervalSec`,
`upstreamTimeoutSec`, `upstreamIdleTimeoutSec`, `supervisorDir`, `nvidiaSmi`, `auditRetentionDays`, `backupDir`,
`backupKeepDays`. Ortam değişkenleri dosyayı ezer:
`YONGA_HOST`, `YONGA_PORT`, `YONGA_DATA_DIR`, `YONGA_WEB_DIST`, `YONGA_CONFIG` (dosya yolu).

Paketsiz (depodan) çalıştırmak da mümkündür: `npm run build`, sonra `npm start` (Gateway, `apps/gateway`);
ajan için `apps\agent\bin` klasörünü `PATH`'e ekleyin. Bu yol geliştirme içindir; güncelleme ve geri alma yoktur.

## Ajanı geliştirici bilgisayarında kullanma

Ajan, dosyalara erişebilmek için **geliştiricinin kendi bilgisayarında** çalışır; modele Gateway üzerinden ulaşır.
Ayrıntılı kılavuz: [docs/YONGA.md](docs/YONGA.md).

1. Paketle kurun (yukarıda 4. adım). Kurulum `PATH`'i ve Gateway adresini (`%USERPROFILE%\.yonga\config.json` →
   `sunucu`) ayarlar; yeni bir komut istemi açın.
2. Kullanım:
   - Terminal: proje klasöründe `yonga` (etkileşimli) veya `yonga "görev"` (tek seferlik).
   - Arayüz: web sayfasındaki **Ajan** sekmesi ya da Başlat → Yonga; çalışma klasörünü oradan seçersiniz.
5. Gömülü projede ilk kez:
   - `yonga araclar` ile derleyici, CMake ve analiz araçlarının bulunduğunu kontrol edin.
   - `yonga init` ile YONGA.md taslağını oluşturup "Hedef" ve "Komutlar" bölümlerini düzeltin.

## Bakım notları

- **Yedekleme:** Gateway veritabanını her gün kendisi yedekler (`veri\yedekler\`, 14 gün); her güncelleme öncesinde de yedek alınır. Yönetim → Sistem → *Şimdi yedekle* elle yedek alır. Doküman özgünleri (`veri\documents\`) yedeğe girmez. `veri\yedekler\` ve `veri\documents\` klasörlerini düzenli olarak başka bir diske kopyalayın. Geri yükleme: [docs/KURULUM.md §8](docs/KURULUM.md#8-yedekler).
- **Çevrimdışı kurulum notu:** `pdfjs-dist`, isteğe bağlı bağımlılık olarak platforma özel `@napi-rs/canvas` ikilisini getirir. Metin çıkarmak için gerekmez: yoksa PDF okuma yine çalışır (denendi), yalnızca "Cannot polyfill DOMMatrix" gibi zararsız uyarılar yazılır.
- **Model sunucusu arızası:** Modeller sekmesinde kırmızı nokta + son hata görünür. İstekler zincirdeki sıradaki sunucuya otomatik aktarılır.
- **Gateway'i GPU'suz test etmek:** `node apps/gateway/dev/mock-llm.ts 8790` ile sahte sunucuyu başlatıp zincire ekleyin.
- **Kendinizi kilitlediyseniz:** sunucunun kendisinden (localhost) erişim her zaman yöneticidir.
- **Parolayı unuttuysanız:** servisi durdurun (`C:\Yonga\yonga-kurulum hizmet-durdur`), `yonga.db` içindeki `settings` tablosundan `admin_password_hash` satırını silin, servisi başlatıp (`hizmet-baslat`) localhost'tan yeniden kurun.
- **OpenAI uyumlu erişim:** VS Code eklentileri ve ajan, `http://<sunucu>:8780/v1` adresine bağlanır; `model` alanına profil adı yazılır (`sohbet`, `ajan`, `hizli`, `yuksek`, `derin`, `embedding`, `rerank`). `x-yonga-efor: yuksek` başlığı `sohbet`/`ajan` profilinde yüksek eforun ayarlarını seçer. `x-yonga-model: <ad>` belirli bir model sunucusunu önce dener (adlar: `GET /api/modeller`). IP izin listesi burada da geçerlidir.
