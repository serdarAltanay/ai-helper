# Yonga — Kurulum, Güncelleme ve Bakım

Bu belge sahaya kurulumu anlatır:

- teslim diskinin hazırlanması,
- tek bilgisayar, sunucu ve geliştirici bilgisayarı kurulumu,
- model motoru ve modeller,
- sistem bağımlılıkları,
- ekransız sunucu,
- güncelleme, geri alma, yedekler ve arıza durumları.

En kısa yol depodaki `kur.bat`'tır (§0). Geliştirme ortamı için [README](../README.md). Modelin hız/bellek ayarı için [MODEL-AYARI.md](MODEL-AYARI.md).

> Teknik olmayan, adım adım anlatım: [Kurulum Kılavuzu](kilavuz/KURULUM-KILAVUZU.md). Sunucu–istemci denemesi ve iki
> bilgisayarla kabul testi: [SUNUCU-ISTEMCI-TESTI.md](kilavuz/SUNUCU-ISTEMCI-TESTI.md).

Kurulum hedefleri kalıcı olarak çevrimdışıdır. Bu yüzden:

- **Her şey teslim diskindedir.** Node.js, model motoru (llama.cpp + CUDA kitaplıkları), modeller, VC++ çalışma zamanı,
  NVIDIA sürücüsü ve geliştirme araçları imzalı paketler hâlinde gelir. Hedef bilgisayarda internet, Node ya da npm
  gerekmez.
- **Kurulum eksikleri kendisi bulur ve diskten kurar** (§3.2).
- Her paket **imzalıdır**. Kurulu sistem yalnızca aynı anahtarla imzalanmış paketleri kabul eder.
- Son üç uygulama sürümü diskte tutulur; geri dönüş saniyeler sürer ve paket gerektirmez. Eski motor sürümleri de kalır.
- Sunucu güncellemesi başarısız olursa eski sürüme ve güncelleme öncesi veritabanına kendiliğinden döner.

## 0. Depodan kurulum (kur.bat)

Depo, kurulum için gereken her şeyi taşır ([vendor/BENIOKU.md](../vendor/BENIOKU.md)): Node.js, npm paketleri,
llama.cpp motoru + CUDA kitaplıkları, VC++ çalışma zamanı, clang/cmake/ninja/cppcheck/python/qemu. Depoyu (git klonu ya
da USB kopyası) internetsiz bilgisayara getirin ve `kur.bat`'ı çift tıklayın ya da komut isteminde çalıştırın:

```powershell
C:\Yonga-Depo\kur.bat --model-yolu D:\modeller
```

`kur.bat` sırasıyla:

1. Büyük dosyaları `vendor\parcalar\` altındaki parçalardan birleştirir ve SHA-256 ile doğrular.
2. npm paketlerini depodaki önbellek arşivinden (`vendor\npm.tar`) kurar; internet kullanılmaz.
3. Depoyla gelen küçük modelleri (Qwen3-Embedding-0.6B, Qwen3-Reranker-0.6B) `modeller\parcalar\` altındaki
   parçalardan `modeller\<kimlik>\` içine birleştirir ve SHA-256 ile doğrular
   ([modeller/BENIOKU.md](../modeller/BENIOKU.md)).
4. İmza anahtarı yoksa oluşturur (`%USERPROFILE%\.yonga-imza\imza-ozel.pem`). Bu bilgisayarda sonradan güncelleme
   paketi üretecekseniz anahtarı yedekleyin (§2.1).
5. Teslim paketlerini `dist\teslim\` altına üretir: uygulama, motor, araçlar, sistem bileşenleri (ve model paketi,
   aşağıda). Bu klasör eksiksiz bir teslim diskidir (§1); başka bilgisayarlara taşınıp `kur.cmd` ile de kurulabilir.
6. Kurulum sihirbazını açar (§3). Sihirbaz seçenekleri olduğu gibi iletilir.

Büyük modeller depoda yoktur. İnternetli bir Windows bilgisayarında `modelleri-indir.bat` indirir: katalogdaki
(`packages/kurulum/src/katalog.json`) Hugging Face commit'ine sabitlenmiş `url`'lerden, `Range` ile kaldığı yerden
sürerek; her dosya katalogdaki boyut ve SHA-256 ile doğrulanıp yerine konur. `--katman`, `--hedef <klasör>`
(varsayılan deponun `modeller\` klasörü), `--gorsel-yok`, `--atla <model kimliği,…>`, `--dene`, `--dogrula`, `--evet`; vekil sunucu için
`HTTPS_PROXY`. Ayrıntı: [Kurulum Kılavuzu §4.2](kilavuz/KURULUM-KILAVUZU.md#42-büyük-modelleri-indirme).

| Seçenek | Anlamı |
|---------|--------|
| `--model-yolu <klasör>` | GGUF dosyalarının klasörü (tekrarlanabilir). Deponun `modeller\` klasörü (küçük modeller; `modelleri-indir.bat`'ın varsayılan hedefi) her zaman eklenir. Verilmezse ve depoda küçük modellerden başkası yoksa etkileşimli çalışmada sorulur. Bu dalda (`modeller-elle`) sihirbaza iletilir ve dosyalar paketsiz yerleştirilir (§3.1.1); diğer dallarda bu klasörlerden model paketi üretilir (katman `--katman` ile ya da donanıma göre). Büyük model verilmezse sistem yalnızca küçük modellerle kurulur |
| `--yalniz-paket` | Yalnızca `dist\teslim\` üretilir, kurulum yapılmaz |
| `--kontrol` | Paketten önce tip denetimi ve testler de çalışır |
| `--teslim <klasör>` | Paketler başka bir klasöre |
| diğerleri | Sihirbaza gider: `--rol`, `--hedef`, `--hizmet-yok`, `--port`, `--evet` … (§3) |

Örnekler:

```powershell
kur.bat --rol tek --hizmet-yok --model-yolu D:\modeller
```

```powershell
kur.bat --rol istemci --sunucu http://192.168.1.10:8780
```

- **Disk:** depo ~6.5 GB (git geçmişiyle; klonlarken ~2.5 GB iner), `kur.bat` birleştirdiklerinden sonra ~10 GB;
  `dist\teslim\` ~2.7 GB (+ model paketi), kurulum ~2.7 GB + modeller.
- **Süre:** RTX 4060 dizüstünde modelsiz ~1.5 dk, hazır GGUF ile ~2 dk (K0 modellerinin kopyası dahil).
- **Yol:** depoyu kısa bir yola klonlayın (ör. `C:\Yonga-Depo`). En uzun dosya yolu 118 karakterdir; klasör yolu
  140 karakteri aşarsa Windows'un 260 karakter sınırı yüzünden git `core.longpaths` ister.
- **Windows programı derleme** için Visual Studio Build Tools gerekir (§2.4). Gömülü ARM derleme, analiz ve QEMU
  simülasyonu depodan gelir.
- Bağımlılıkları güncellemek (yeni llama.cpp, Node, araçlar): [vendor/BENIOKU.md](../vendor/BENIOKU.md).
- **Görsel üretimi (isteğe bağlı):** model klasöründe `z-image-turbo-q4k\` altında (ya da doğrudan klasörde)
  `z_image_turbo-Q4_K.gguf`, `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` ve `ae.safetensors` varsa onlar da kurulur ve sohbette
  **Görsel** düğmesi açılır. Yoksa görsel üretimi kapalı kalır, gerisi etkilenmez ([MODELLER.md §10](MODELLER.md#10-görsel-üretimi-metinden-görsel)).

### 0.1 Kurulu sistemi depodan güncelleme

Depo güncellenince (`git pull` ya da yeni bir kopya) `kur.bat`'ı yeniden çalıştırmak yeni kurulum dener ve "zaten
kurulum var" der. Kurulu sistem şöyle yükseltilir. Önce paketleri üretin (yönetici gerekmez):

```powershell
C:\Yonga-Depo\kur.bat --yalniz-paket
```

Sonra **yönetici olarak açılmış** komut isteminde `dist\teslim\` altındaki paketlerle (klasör adları sürüme göre değişir):

```powershell
C:\Yonga\yonga-kurulum guncelle C:\Yonga-Depo\dist\teslim\yonga-0.7.0-win32-x64
```

```powershell
C:\Yonga\yonga-kurulum motor-kur C:\Yonga-Depo\dist\teslim\yonga-motor-b13007-cuda12.4-win32-x64
```

```powershell
C:\Yonga\yonga-kurulum modeller-ekle D:\modeller
```

Son olarak denetleyiciyi yeniden başlatın (aynı yönetici komut isteminde):

```powershell
C:\Yonga\yonga-kurulum hizmet-durdur
```

```powershell
C:\Yonga\yonga-kurulum hizmet-baslat
```

- `guncelle`: uygulama (Gateway, web, ajan). Veritabanı önce yedeklenir, şema kendiliğinden yükselir; yeni sürüm
  açılmazsa eskisine dönülür (§5.1).
- `motor-kur`: motor paketi değiştiyse. 0.6.0'da motor paketine görsel üretimi (stable-diffusion.cpp) eklendi; motor
  sürümü `13007.124.1278` olur ve eski motorun yanına kurulur.
- `modeller-ekle`: yeni model kataloğu ve klasördeki yeni model dosyaları (ör. görsel üretim modeli). Kurulu dosyalar
  yeniden kopyalanmaz; `--tasi` kopyalamak yerine taşır, `--dene` yalnızca ne yapılacağını gösterir (§3.1.1). Model
  paketiyle çalışan dallarda bunun yerine `kur.bat --yalniz-paket --model-yolu D:\modeller` model paketi de üretir ve
  `modeller-kur <paket>` ile kurulur.
- `hizmet-durdur` + `hizmet-baslat`: denetleyici (zamanlanmış görev) güncellemede yeniden başlamaz, eski sürümüyle
  sürer. Model dosyası silinince ya da eklenince planın kendiliğinden yenilenmesi gibi yeni denetleyici özellikleri
  ancak böyle (ya da bilgisayar yeniden açılınca) devreye girer. Görev kurulu değilse (`--hizmet-yok`) `yonga-sunucu`
  penceresini kapatıp yeniden açın. 0.6.1'den başlayarak yeni denetleyici, motor ayarları (`modeller.ini`,
  `motor.json`) yeni sürümün ürettiğinden farklıysa (ör. 0.6.1'deki `cache-ram`) planı kendisi yeniler ve motorları
  yeniden başlatır; ayrıca `modeller-kur` gerekmez.

## 1. Teslim diski

Bütün paketler tek bir klasöre (USB disk, harici disk ya da ağ paylaşımı) yan yana konur:

```
TESLIM\
  yonga-0.5.0-win32-x64\                    uygulama: kur.cmd, node\, app\  (kurulum buradan başlar)
  yonga-motor-b13007-cuda12.4-win32-x64\    model motoru: llama-server.exe, CUDA kitaplıkları, VC++ DLL'leri
  yonga-modeller-K1.5-2026.12.10\           K1.5 model seti: katalog.json + modeller\<kimlik>\*.gguf
  yonga-modeller-K0-2026.12.10\             (isteğe bağlı) başka katmanlar
  yonga-araclar-2026.12.1-win32-x64\        clang, cmake, ninja, cppcheck, python, qemu …
  yonga-bagimliliklar-2026.12.10-win32-x64\ vc_redist.x64.exe, (isteğe bağlı) NVIDIA sürücüsü
```

| Paket | İçerik | Gerekli mi |
|-------|--------|------------|
| `yonga-<sürüm>` | Uygulama, taşınabilir Node.js, web arayüzü, belgeler, ölçüm düzeneği | Her rolde |
| `yonga-motor-…` | llama.cpp `llama-server` + CUDA kitaplıkları + VC++ çalışma zamanı (yerel kopya) | Sunucu / tek bilgisayar |
| `yonga-modeller-<katman>-…` | Katmanın modelleri (GGUF) ve kataloğu | Sunucu / tek bilgisayar |
| `yonga-araclar-…` | Ajanın derleme/analiz/test araçları | Geliştirici / tek bilgisayar |
| `yonga-bagimliliklar-…` | Sistem bileşenleri için kurulum dosyaları | Önerilir (bkz. §3.2) |

Her paket klasöründe şunlar bulunur:

- `MANIFEST.json`: her dosyanın boyutu ve SHA-256 özeti.
- `MANIFEST.sig`: manifestin Ed25519 imzası.
- `BENIOKU.txt`: kısa yönerge.

Kopyalama sırasında bozulan ya da değiştirilen dosya, kurulumda özeti tutmadığı için reddedilir. Uygulama paketi ayrıca
`imza-anahtari.pem` (açık anahtar, ilk kurulumda güven çapası olur) içerir.

### Neden tek dosya (exe) değil?

Node'un tek dosya uygulaması (SEA) için iki şey gerekir: kodun bir paketleyiciyle (esbuild vb.) tek dosyada toplanması ve
`postject` ile exe'ye gömülmesi. Bu, iki ek araç ve her sürümde ayrı bir derleme adımı demektir. PDF okuyucu (pdfjs) da
çalışırken diskte dosya ister.

Bunun yerine paket taşınabilir `node.exe`, kaynak ve bağımlılıklardan oluşur; `app\baslat.mjs`, `@yonga/*` adlarını paket
içindeki klasörlere çözer. Sonuç: derleme adımı yok, hata yığınları kaynak satırlarını gösterir, tek kişi bakabilir.

## 2. Paketleri hazırlama (geliştirme bilgisayarında)

### 2.1 İmza anahtarı (bir kez)

```powershell
npm run paket:anahtar
```

- Özel anahtar `%USERPROFILE%\.yonga-imza\imza-ozel.pem` dosyasına yazılır. Başka bir yer için
  `YONGA_IMZA_ANAHTARI` ortam değişkenini ya da `-- --anahtar <dosya>` seçeneğini kullanın.
- Komut bir **parmak izi** yazdırır (ör. `049D F464 54B3 C962 …`). Bunu kâğıda yazın. Kurulum yapan kişi
  `BENIOKU.txt` içindeki değerle karşılaştırır.
- **Özel anahtarı en az iki ayrı ortama yedekleyin** (ör. iki USB bellek, biri kilitli dolapta).
  Anahtar kaybolursa yeni anahtarla imzalanan paketleri mevcut kurulumlar kabul etmez. O durumda her
  bilgisayarda kaldırıp yeniden kurmak gerekir (bkz. [§10](#10-güven-ve-imza-anahtarı)).
- Özel anahtarı pakete, depoya ya da ağ paylaşımına koymayın.

### 2.2 Sürüm numarası

Kök, `apps/gateway` ve `apps/agent` içindeki `package.json` dosyalarının `version` alanı **aynı** olmalıdır.
Aksi halde paket üretilmez. Biçim `0.5.1` gibi sayısaldır. Güncelleme yalnızca büyük sürüme yapılır;
eskiye dönmek `geri-al` ile olur.

### 2.3 Uygulama paketi

```powershell
npm run paket
```

Sırasıyla `typecheck`, `npm test` ve `npm run build` çalışır. Biri başarısız olursa paket üretilmez.
Çıktı: `dist\paket\yonga-<sürüm>-win32-x64\`. Seçenekler (`npm run paket -- …`):

| Seçenek | Anlamı |
|---------|--------|
| `--kontrol-yok` | typecheck ve testleri atlar |
| `--derleme-yok` | web arayüzünü yeniden derlemez (`apps/web/dist` olmalı) |
| `--cikti <klasör>` | çıktı klasörü |
| `--uzerine-yaz` | aynı adlı paket klasörü varsa siler |
| `--anahtar <dosya>` | özel anahtar dosyası |

Paket, onu üreten Node ile çalışır (`process.execPath` kopyalanır); Node 24 dışında üretim reddedilir.
Windows paketi Windows'ta üretilir.

### 2.4 Araç paketi

Ajanın derleme, analiz ve test için kullandığı araçlar uygulamadan ayrı sürümlenir. Önce bir klasörde araçları alt
klasörler hâlinde toplayın:

```
araclar\
  llvm\bin\clang.exe, clang++.exe, clangd.exe, clang-tidy.exe, lld …
  cmake\bin\cmake.exe …
  ninja\ninja.exe
  cppcheck\cppcheck.exe …
  python\python.exe …          (Python 3; cppcheck MISRA eklentisi için)
  qemu\qemu-system-arm.exe …
  arm-gnu-toolchain\bin\arm-none-eabi-gcc.exe …   (isteğe bağlı)
  renode_1.17.1-portable\renode.exe …              (isteğe bağlı)
```

```powershell
npm run paket:araclar -- D:\hazirlik\araclar --surum 2026.12.1
```

Ajan bu klasörde kökü, `*\bin` ve `*` alt klasörlerini arar ([YONGA.md §7](YONGA.md#araçların-bulunması)).
Bağımlılık denetimi **clang, cmake, ninja ve cppcheck**'i zorunlu, python, git ve qemu-system-arm'ı isteğe bağlı sayar.

**Windows programı derleme sınırı.** clang paketle gelir; gömülü (ARM, çıplak metal: `--target=thumbv7em-none-eabi`
+ lld) derleme hiçbir ek kurulum olmadan çalışır. Windows'ta çalışacak (host) C/C++ programı derlemek ise MSVC
başlıklarını ve Windows SDK'yı ister. Bunlar Microsoft lisansıyla dağıtıldığı için araç paketine konmaz; o bilgisayara
Visual Studio Build Tools (çevrimdışı kurulum: `vs_BuildTools.exe --layout` ile hazırlanmış klasör) kurulmalıdır.
Eksikse:

- `yonga-kurulum bagimliliklar` "Geliştirme araçları" satırında "clang Windows programı derleyemez" der.
- Ajanın yazdığı dosyayı anında denetleyen derleyici, standart kütüphane başlığı (`<vector>`, `stdio.h` …)
  bulunamazsa bunu kodun hatası saymaz; modele derleyici kurulumunun eksik olduğunu söyler.

### 2.5 Motor paketi

llama.cpp'nin Windows CUDA derlemesi bir klasöre açılır: `llama-server.exe`, `ggml-cuda.dll`, `cudart`/`cublas`
DLL'leri.

```powershell
npm run paket -- motor-paketi D:\hazirlik\llama-b13007-bin-win-cuda-12.4-x64 --cuda 12.4 --llama b13007
```

- Sürüm `llama-server --version` çıktısından okunur. `--cuda`, motorun istediği en düşük CUDA sürümüdür; kurulum
  sürücünün bunu karşıladığını denetler.
- **VC++ çalışma zamanı:** llama.cpp `MSVCP140.dll`, `VCRUNTIME140.dll`, `VCRUNTIME140_1.dll` ister, ama bunları
  kendisi getirmez. Paket üretilirken bunlar Visual Studio'nun `VC\Redist\MSVC\<sürüm>\x64\Microsoft.VC*.CRT`
  klasöründen motorun yanına kopyalanır (yerel kopya; sistemde kurulu olmasa da motor açılır).
  - Başka bir klasör vermek için: `--crt <klasör>`.
  - Hiç kopyalamamak için: `--crt yok`.
  - Visual Studio bulunamazsa uyarı verilir; o zaman bağımlılık paketi (§2.7) şarttır.

### 2.6 Model paketi

```powershell
npm run paket -- model-paketi --katman K1.5 D:\hazirlik\gguf
```

- Katalogdaki (`packages/kurulum/src/katalog.json`) katmanın istediği dosyalar verilen klasörlerde
  `<klasör>\<model kimliği>\<dosya>` ya da `<klasör>\<dosya>` olarak aranır. Aynı adlı dosyaları (ör. iki modelin
  `mmproj-F16.gguf`'u) model kimliği adlı alt klasörlere koyun.
- Kaynakta bulunmayan model pakete girmez; uyarıda kaynak adresiyle yazılır ve paketin `BENIOKU.txt`'sine eklenir.
  Hiç dosya bulunmazsa paket üretilmez. Bütün modellerin olması gerekmez (§3.1 "Eksik modeller").
- Boyutları denetlenir. Katalogda SHA-256 varsa o da denetlenir; yoksa dosyadan hesaplanıp manifeste yazılır.
- Paket kataloğun kendisini de taşır. Sunucu, kurulu model setini ve ayarlarını bu katalogdan okur.
- Katmanlar ve modeller: [MODELLER.md §2](MODELLER.md#2-donanım-katmanına-göre).
- K1.5 paketi efor başına dört Qwen modeli ve yedeği taşır: ~95 GB. Qwen4-35B-A3B iki parçadır
  (`Qwen4-35B-A3B-UD-Q4_K_M-00001-of-00002.gguf`, `…-00002-of-00002.gguf`) ve `mmproj-F16.gguf`'u diğer modellerinkiyle
  aynı adı taşır: `<klasör>\qwen4-35b-a3b-q4km\` altına koyun. Kaynak: Hugging Face `unsloth/Qwen4-35B-A3B-GGUF`
  (`UD-Q4_K_M` klasörü; `Engram/` ve `MTP/` gerekmez).

### 2.7 Bağımlılık paketi

```powershell
npm run paket:bagimliliklar -- --surum 2026.12.10 --nvidia D:\hazirlik\nvidia\581.80-desktop-win10-win11-64bit.exe
```

- **VC++ çalışma zamanı** (`vc_redist.x64.exe`): verilmezse bu bilgisayardaki Visual Studio'nun `VC\Redist\MSVC`
  klasöründen alınır. Başka bir dosya için `--vc-redist <exe>`, koymamak için `--vc-redist yok`.
- **NVIDIA sürücüsü** (isteğe bağlı): `--nvidia <sürücü.exe>`. Sessiz kurulum argümanları varsayılan olarak
  `-s -noreboot -noeula`; değiştirmek için `--nvidia-arg "…"`.

  > Sürücünün sessiz kurulumu bu sürümde gerçek kartta denenmedi. Teslimden önce hedef PC'lerden birinde deneyin; olmazsa
  > sürücüyü elle kurun.

- Sürücünün hedef karta (ör. RTX 4000 Ada) ve motorun CUDA sürümüne uygun olduğundan emin olun.

### 2.8 Teslim diskini toplama

1. Bütün paketleri (§1) aynı anahtarla üretin ve tek bir klasöre kopyalayın.
2. Teslim diskinin bir kopyasını arşivde saklayın. Aynı disk sonradan onarım ve yeniden kurulum için de kullanılır.

Kurulum `yonga-<sürüm>-win32-x64\kur.cmd` ile başlar. Sihirbaz yanındaki diğer paketleri kendisi bulur.

## 3. İlk kurulum: sihirbaz ve roller

`yonga-<sürüm>-win32-x64\kur.cmd` çift tıklanır. Sihirbaz önce rolü sorar:

| Rol | Ne kurulur | Yönetici izni |
|-----|------------|---------------|
| **1) Tek bilgisayar** | Gateway + model motoru + modeller + ajan, aynı bilgisayarda | Gerekir |
| **2) Sunucu** | Gateway + model motoru + modeller. Diğer bilgisayarlar bağlanır; kurulumdan sonra ekransız çalışabilir | Gerekir |
| **3) Geliştirici** | Sunucuya bağlanan ajan ve araçlar | Gerekmez (§4) |

Sunucu rollerinde komut istemi yönetici değilse sihirbaz kendini yönetici olarak yeniden açar. Windows onay penceresini
siz onaylarsınız. Sonra sırasıyla:

1. **Donanım:** GPU, VRAM, sürücü/CUDA, RAM ve diskler gösterilir. Katalogdan **model katmanı önerilir**. Örneğin
   RTX 4000 Ada (20 GB) + 32 GB RAM için K1.5 önerilir (yüksek eforun Qwen4 modeli için 48 GB+ RAM önerilir).
2. **Paketler:** teslim diskindeki motor paketi ve önerilen katmanın model paketi seçilir. Birden çok model paketi
   varsa liste sunulur. Model klasörünün diskinde yer yoksa başka bir disk sorulur.
3. **Hazır model dosyaları:** "Bu bilgisayarda hazır model dosyaları (GGUF) var mı?" sorulur. Klasör yolu verilirse
   tanınan modeller ve hangi rolde kullanılacakları listelenir, sonra kopyalama mı taşıma mı sorulur (§3.1.1). Model
   paketi de hazır model de yoksa kurulum yine sürer; motorlar model eklenince başlar.
4. **Ağ** (sunucu rolü): bağlanabilecek ağlar sorulur. Varsayılan, bu bilgisayarın yerel ağıdır (ör. `192.168.1.0/24`).
5. **Bağımlılıklar:** Windows, VC++ çalışma zamanı ve NVIDIA sürücüsü denetlenir. Eksikler teslim diskinden kurulacak
   olarak özete yazılır.
6. **Yönetici parolası** (gizli giriş, iki kez).
7. **Özet ve onay.** Ardından kurulum:
   1. Uygulama dosyalarını doğrulayıp kurulum klasörüne (varsayılan `C:\Yonga`) kopyalar.
   2. Eksik sistem bileşenlerini kurar (§3.2).
   3. Motoru ve modelleri doğrulayarak kopyalar ve motor planını üretir.
   4. Açılışta oturum açmadan başlayan hizmeti kurar ve hazır olmasını bekler.
   5. Yönetici parolasını, model sunucularını, profil zincirlerini ve efor ayarlarını Gateway'e yazar.
   6. Sunucu rolünde uyku ve hazırda bekletmeyi kapatır.
   7. Son bir bağımlılık denetimi yapar; eksik kalan zorunlu bileşen varsa nasıl düzeltileceğini yazar.
   8. Geliştirici bilgisayarları için kurulum komutunu yazdırır.

**Sessiz kurulum** (bütün sorular bayrakla; `--evet` hiç soru sormaz). Yönetici komut isteminde:

```powershell
.\kur.cmd --rol sunucu --hedef C:\Yonga --katman K1.5 --parola-dosyasi D:\parola.txt --ag 192.168.1.0/24 --evet
```

| Seçenek | Anlamı |
|---------|--------|
| `--rol tek\|sunucu\|istemci` | Rol |
| `--hedef <klasör>` | Kurulum klasörü (sunucu `C:\Yonga`, istemci `%LOCALAPPDATA%\Programs\Yonga`) |
| `--motor <paket>`, `--modeller <paket>` | Paketi elle seçer (varsayılan: teslim diskinden) |
| `--katman K1.5` | Katmanı elle seçer (model paketinde o katman olmalı) |
| `--model-klasoru <klasör>` | Modeller başka bir diske |
| `--model-yolu <klasör\|dosya>` | Bu bilgisayarda hazır model dosyaları (tekrarlanabilir; §3.1.1) |
| `--model <rol>=<dosya>` | Dosyayı elle bir role verir; katalogda olmasa da alınır (tekrarlanabilir) |
| `--tasi` | Hazır model dosyaları kopyalanmaz, taşınır (aynı diskte anında) |
| `--parola-dosyasi <dosya>` | Yönetici parolası dosyadan (ilk satır). Dosyayı kurulumdan sonra silin |
| `--ag <cidr,…>` | İzinli ağlar |
| `--port <n>` | Gateway portu (varsayılan 8780) |
| `--motor-portu <n>` | Motor portları: router n, embedding n+1, rerank n+2 (varsayılan 8800). `yerel-ayar.json`'a yazılır |
| `--hesap ag-hizmeti\|sistem` | Hizmet hesabı (varsayılan NETWORK SERVICE) |
| `--hizmet-yok` | Hizmet kurulmaz; yönetici izni gerekmez. Sunucu `yonga-sunucu.cmd` ile ön planda açılır (aşağıda) |
| `--uyku-acik` / `--uyku-kapat` | Uyku ayarına dokunma / tek bilgisayarda da kapat |
| `--motor-bekleme-yok` | Ana modelin yüklenmesini bekleme |
| `--path-yok`, `--kisayol-yok` | PATH'e ekleme / Başlat menüsü kısayolu koyma |
| `--acilis-yok` | Yerel ajan Windows oturumuyla başlamasın (istemci ve tek rolü) |

Sihirbaz kurulumdan önce Gateway ve motor portlarının boş olduğunu denetler. Başka bir program kullanıyorsa uyarır;
o zaman `--port` / `--motor-portu` ile başka port verin.

**Model sunucuları kendiliğinden tanımlanır.** Model planı (`sunucu\motor\plan.json`) her değiştiğinde — ilk kurulum,
`modeller-kur`, `modeller-ekle`, katman değişikliği — denetleyici Gateway açılınca model sunucularını, profil
zincirlerini ve efor ayarlarını Gateway'e yazar. Parola gerekmez: denetleyici Gateway veritabanına kısa ömürlü,
yalnızca 127.0.0.1'den geçerli bir yönetici oturumu yazar ve Yönetim API'sini onunla kullanır (denetim kaydına düşer).
Plan değişmedikçe yönetici panelinden yapılan zincir ve efor değişikliklerine dokunulmaz.

**Hizmetsiz kurulum** (`--hizmet-yok`, yönetici izni olmayan bilgisayar): kurulum biter, sunucu
`C:\Yonga\yonga-sunucu.cmd` ile ön planda açılır. Model sunucuları ilk açılışta kendiliğinden tanımlanır.
`--parola-dosyasi` ve `--ag` verildiyse Gateway ilk açıldığında uygulanır (parolanın yalnızca özeti
`sunucu\bekleyen-saglama.json`'da bekler). Parola verilmediyse web arayüzü bu bilgisayardan ilk açılışta sorar.

Hizmet **NETWORK SERVICE** hesabıyla çalışır. Bu hesaba `sunucu\` klasörüne yazma, motor ve model klasörlerine okuma
izni verilir. CUDA bu hesapla çalışır (denendi). `--hesap sistem` SYSTEM hesabını kullanır; gerekmedikçe tercih etmeyin.

Kurulumdan sonra:

- Sunucudan <http://localhost:8780> → **Yönetim**.
  - **Erişim:** tek tek IP'ler eklenebilir.
  - **Modeller:** model sunucuları ve zincirler kurulumda tanımlandı.
  - **Sunucu:** GPU ve motorlar (§3.3).
- Geliştirici bilgisayarları için §4.

### Kurulum klasörü

```
C:\Yonga\
  yonga.cmd  yonga-kurulum.cmd  yonga-sunucu.cmd  yonga-olcum.cmd   başlatıcılar (etkin sürümü "aktif"ten okur)
  aktif                    etkin uygulama sürümü (tek satır)
  surumler\0.5.0\          uygulama paketi (node\, app\, MANIFEST.*)
  guvenilir-anahtar.pem    güncellemeler bu anahtarla doğrulanır
  kurulum.json             rol ve işlem geçmişi (sürüm, motor, modeller, bağımlılıklar)
  araclar\                 araç paketi (kurulduysa)
  motor\aktif              etkin motor sürümü (ör. 13007.124 = b13007 + CUDA 12.4)
  motor\13007.124\         llama-server.exe + DLL'ler (eski sürümler geri dönüş için kalır)
  modeller\katalog.json    kurulu model setinin kataloğu
  modeller\kurulu.json     katman, katalog sürümü, model klasörü
  modeller\<kimlik>\*.gguf model dosyaları (başka diske alındıysa orada)
  sunucu\
    gateway.config.json    Gateway ayarları
    veri\yonga.db           veritabanı
    veri\documents\        yüklenen dokümanların özgünleri
    veri\yedekler\         veritabanı yedekleri
    motor\modeller.ini     llama.cpp router ön ayarı      ┐ kurulum üretir,
    motor\motor.json       denetleyicinin başlattığı motorlar ├ elle düzenlemeyin
    motor\plan.json        Gateway tanımları için plan    ┘
    motor\yerel-ayar.json  bu bilgisayara özel motor ayarı (isteğe bağlı; MODEL-AYARI.md)
    gunluk\                gateway-*.log, motor-<ad>-*.log (30 gün)
    denetleyici.json       denetleyicinin durumu
```

### Denetleyici

Zamanlanmış görev ("Yonga Gateway") **denetleyiciyi** (`yonga-sunucu.cmd`) çalıştırır. Denetleyici:

- Önce model motorlarını başlatır:

  | Motor | Port | İş |
  |-------|-----:|----|
  | `router` | 8800 | Sohbet modelleri: ana, derin, yedek |
  | `embedding` | 8801 | Belge arama için embedding |
  | `rerank` | 8802 | Arama sonuçlarını yeniden sıralama |

  Motorlar yalnızca 127.0.0.1'i dinler. Sonra Gateway'i başlatır.
- Çöken süreci artan beklemeyle (1, 2, 5, 10, 30, 60 sn) yeniden başlatır. Hazır olduktan sonra yanıt vermeyi bırakan
  motoru da yeniden başlatır.
- Çıktıları günlük dosyalarına yazar; güncellemede Gateway'i durdurup yeni sürümle başlatır.

| Komut (yönetici olarak, `C:\Yonga\yonga-kurulum …`) | İş |
|-----------------------------------------------------|----|
| `durum` | Sürümler, Gateway ve motor durumu, son işlemler |
| `hizmet-baslat` / `hizmet-durdur` | Görevi başlatır / her şeyi düzgünce kapatır |
| `yeniden-baslat` | Yalnızca Gateway'i yeniden başlatır (ör. `gateway.config.json` değişince) |
| `hizmet-kur [--hesap …]` / `hizmet-kaldir` | Görevi ve güvenlik duvarı kuralını (yeniden) oluşturur / siler |
| `motor [durum]` | Motorlar: durum, port, son hata |
| `motor yeniden-baslat\|durdur\|basla [ad]` | Bir motoru (ad yoksa hepsini) yönetir |
| `motor gunluk <ad>` | Motorun son günlük satırları |
| `donanim` | GPU, RAM, disk ve önerilen katman |
| `modeller-kur [paket] [--katman …]` | Model paketini kurar ya da katmanı değiştirir; paketsiz: planı yeniden üretir |
| `motor-kur <paket>` | Motoru günceller |
| `modelleri-tanimla [--ag …] [--parola-dosyasi …]` | Model sunucularını, zincirleri ve efor ayarlarını Gateway'e şimdi yeniden yazar (elle yapılan zincir değişikliklerini sıfırlar). Parola gerekmez; Gateway veritabanına yazılamıyorsa sorulur |
| `bagimliliklar [--kur --teslim <klasör>]` | Sistem bileşenlerini denetler / kurar (§3.2) |
| `parola-sifirla [--parola-dosyasi …]` | Unutulan yönetici parolasının yerine yenisini yazar. Eski parola gerekmez; Gateway veritabanına yazabilmek gerekir (yönetici komut istemi). Bütün yönetici oturumları kapanır, işlem denetim kaydına düşer. Gateway açıkken de çalışır |

Görevsiz denemek için `C:\Yonga\yonga-sunucu.cmd` ön planda çalıştırılır (Ctrl+C ile kapanır).

### 3.1 Model motoru ve modeller

**Katman** donanıma göre seçilen model setidir: K0 (8 GB) … K1.5 (20 GB) … K4 (96 GB). Ayrıntı:
[MODELLER.md §2](MODELLER.md#2-donanım-katmanına-göre). Kurulumdan sonra:

```powershell
C:\Yonga\yonga-kurulum donanim
C:\Yonga\yonga-kurulum modeller-kur D:\TESLIM\yonga-modeller-K2-2026.12.10
C:\Yonga\yonga-kurulum modeller-kur --katman K0
C:\Yonga\yonga-kurulum motor-kur D:\TESLIM\yonga-motor-b13100-cuda12.4-win32-x64
```

1. Önerilen katmanı gösterir.
2. Başka bir katmanın model paketini kurar.
3. Kurulu paketteki başka bir katmana geçer (dosyaları kuruluysa).
4. Motoru günceller (eski sürüm diskte kalır).

- `modeller-kur` motor planını yeniden üretir, motorları yeni plana geçirir. Denetleyici model sunucularını ve
  Gateway'deki bağlam/eşzamanlılık bilgisini kendisi günceller; komut bunun bitmesini bekler. Parola gerekmez.
- **Modelsiz kurulum:** model paketi olmadan da kurulur. Gateway, web arayüzü, Yönetim ve doküman yükleme/arama
  (kelime araması; anlam araması embedding modeli gelince) çalışır. Sohbet ve ajan "model tanımlı değil" der ve
  modelin nasıl ekleneceğini söyler. Sonra `modeller-kur <paket>` ya da `modeller-ekle <GGUF klasörü>` yeterlidir.
- Ana model yeniden yüklenirken birkaç dakika yanıt gelmeyebilir. Gateway istekleri kuyrukta bekletir.
- Hız, bağlam ve bellek ayarı: [MODEL-AYARI.md](MODEL-AYARI.md). Kalıcı yerel ayar `sunucu\motor\yerel-ayar.json`
  dosyasındadır ve güncellemede korunur.

**Eksik modeller.** Katmandaki her modelin bu bilgisayarda olması gerekmez. Motor planı yalnızca dosyası olan
(ve boyutu tutan) modellerle üretilir; sistem eldekilerle çalışır:

| Olmayan | Sonuç |
|---|---|
| hızlı, yüksek, derin modeli | O efor ana modele düşer (hızlıda düşünme kapalı, derinde sınırsız). |
| ana model | Eldeki en güçlü sohbet modeli ana olur: yüksek → derin → hızlı → yedek sırasıyla. |
| yedek | Zincirde yedek olmaz; ana yanıt vermezse istek hata döner. |
| görsel kodlayıcı (`mmproj`) | Model çalışır, yalnızca resim girdisi kapanır. |
| embedding | Belge araması anahtar kelimeyle sürer (anlamsal arama yok). |
| rerank | Belge sonuçları yeniden sıralanmaz. |
| hiç sohbet modeli | Gateway, web ve belgeler açılır; sohbet ve ajan model eklenince çalışır. |

- Bölünmüş bir GGUF'un parçası eksikse o model hiç yok sayılır. Boyutu tutmayan dosya (yarım kopya) uyarıyla atlanır.
- `yonga-kurulum durum` ve `bagimliliklar` olmayan modelleri `YOK` diye yazar. Bu durum kurulumu durdurmaz
  (yalnızca hiç sohbet modeli yoksa zorunlu eksik sayılır).
- Modeli sonradan eklemek için dosyalarını model klasörüne koyup `modeller-kur` çalıştırın. Plan yeniden üretilir;
  Gateway'de modeli olmayan `yerel-*` sunucular kapatılır, model gelince yeniden açılır.
- Elle `--katman` ile seçilen katmanın hiçbir sohbet modeli yoksa plan değiştirilmez (yanlış yazılmış katman
  çalışan sistemi boşaltmasın).

#### 3.1.1 Hazır model dosyaları (paketsiz, yolu elle verilir)

Modeller bu bilgisayarda zaten duruyorsa (USB diskten kopyalanmış, başka bir kurulumdan kalmış) model paketi
gerekmez. Yolu kurulumda (`--model-yolu` ya da sihirbazın sorusu) ya da sonradan verin:

```powershell
C:\Yonga\yonga-kurulum modeller-ekle E:\modeller --dene
C:\Yonga\yonga-kurulum modeller-ekle E:\modeller --tasi
C:\Yonga\yonga-kurulum modeller-ekle --model ana="E:\baska\Benim-Model-Q4_K_M.gguf"
```

1. Ne yapılacağını yazar, dosyalara dokunmaz.
2. Klasördeki modelleri tanır, katmanda kullanılanları model klasörüne taşır, planı yeniler, motorları yeni plana
   geçirir ve Gateway'i günceller (yönetici parolası sorulur).
3. Katalogda olmayan bir GGUF'u ana role verir.

- **Tanıma:** klasör 3 kat derine kadar taranır. Katalogdaki modeller dosya adı ve boyutla tanınır. Aynı adlı dosyaları
  (ör. iki modelin `mmproj-F16.gguf`'u) boyut ya da model kimliği adlı klasör (`E:\modeller\qwen4-35b-a3b-q4km\`)
  ayırt eder. Boyutu tutmayan dosya (yarım kopya) ve tanınmayan dosya alınmaz, listede yazılır.
- **Yalnızca kullanılanlar alınır:** katmanda (ya da `--model` ile bir rolde) kullanılmayan model kopyalanmaz.
  Bölünmüş modelin bütün parçaları olmalıdır; `mmproj` yoksa model resim girdisi olmadan çalışır.
- **Kopyalama/taşıma:** dosyalar `<model klasörü>\<model kimliği>\<dosya>` düzenine konur. Kopyada katalogdaki
  SHA-256 doğrulanır. `--tasi` aynı diskte dosyayı anında taşır; başka diskte kopyalayıp doğruladıktan sonra kaynağı
  siler. Model klasörünün kendisi verilirse ya da hedefte aynı boyutta dosya varsa dokunulmaz (tekrar çalıştırılabilir).
  Kopyalanacak modellere yer yoksa başlamadan durur.
- **Katalogda olmayan model** (`--model <rol>=<dosya>`): mimari, bağlam uzunluğu, düşünme desteği ve parçalar GGUF
  başlığından okunur. Model `yerel-…` kimliğiyle `<kök>\modeller\yerel-modeller.json`'a yazılır. Aynı klasörde
  başlığındaki model adı aynı olan `mmproj` varsa resim girdisi de açılır. Bölünmüş dosyada hangi parça verilirse
  verilsin ilk parçadan tanınır. Rol türü (sohbet / embedding / rerank) başlıkla uyuşmuyorsa uyarı verilir.
- **Rol ataması** `sunucu\motor\yerel-ayar.json`'a yazılır ([MODEL-AYARI.md](MODEL-AYARI.md)). Bağlam, modelin
  desteklediğinden uzunsa ona indirilir. Katmanda ayrı modeli olmayan derin ve yedek rollerine de model verilebilir.
- Model paketi ile birlikte kullanılabilir: paket kurulur, hazır modeller yanına eklenir. Katman verilmezse kurulu
  katman, o da yoksa donanıma göre önerilen katman kullanılır (`--katman` ile değişir).

### 3.2 Bağımlılıklar

Kurulum, çalışması için gereken her şeyi denetler. Eksik olanı teslim diskindeki imzalı paketlerden **internetsiz**
kurar. Aynı denetim sonradan da çalıştırılabilir:

```powershell
C:\Yonga\yonga-kurulum bagimliliklar
C:\Yonga\yonga-kurulum bagimliliklar --kur --teslim D:\TESLIM
```

İlki yalnızca denetler. İkincisi eksikleri teslim diskinden kurar ve yönetici izni ister.

| Bileşen | Ne denetlenir | Kaynak | Hangi rolde |
|---------|---------------|--------|-------------|
| Windows | 64 bit, Windows 10 1809 / Server 2019 ya da yenisi; sistem araçları (PowerShell, schtasks, icacls, netsh, powercfg) | — (kurulamaz) | Hepsi |
| Uygulama | Etkin sürümün bütün dosyaları imzalı listeyle aynı mı | Uygulama paketi (`onar`) | Hepsi |
| VC++ çalışma zamanı | Sistemde 14.40 ya da yenisi, ya da motorun yanında yerel kopya | Bağımlılık paketi (`vc_redist`) | Hepsi |
| NVIDIA sürücüsü | Sürücünün CUDA sürümü motorun istediğini karşılıyor mu | Bağımlılık paketi (varsa) | Sunucu, tek |
| Model motoru | DLL'ler tam mı, `llama-server` açılıyor mu, GPU'yu görüyor mu | Motor paketi | Sunucu, tek |
| Modeller | Plandaki bütün dosyalar var mı, boyutları tutuyor mu | Model paketi | Sunucu, tek |
| Geliştirme araçları | clang, cmake, ninja, cppcheck (zorunlu); python, git, qemu (isteğe bağlı) | Araç paketi | Geliştirici, tek |

- Durumlar: `tamam`, `EKSİK`, `ESKİ`, `BOZUK`. Büyük harf zorunlu bileşen demektir; isteğe bağlılar küçük harfle yazılır.
  Diskte daha yeni bir motor ya da araç paketi varsa `ESKİ` görünür.
- Zorunlu bir bileşen eksikse komut 1 ile biter. Kurulum sonunda uyarı olarak yazılır.
- VC++ ve NVIDIA kurulumu Windows'ta yönetici izni ister. Yönetici değilseniz bu adımlar atlanır ve neden yazılır.
- NVIDIA sürücüsü kurulunca bilgisayarın yeniden başlatılması gerekebilir; komut bunu söyler.
- Motor, modeller ya da sürücü değiştiyse çalışan motorlar kendiliğinden yeniden başlatılır.
- Her kurulan bileşen `kurulum.json` geçmişine yazılır.

### 3.3 Ekransız sunucu

Sunucu PC kurulumdan sonra monitörsüz, klavyesiz çalışabilir. Hizmet oturum açılmadan başlar.

Kurulumdan sonra kontrol listesi:

- [ ] **Uyku kapalı:** sunucu rolünde kurulum güç planında uyku ve hazırda bekletmeyi kapatır. Uyuyan makinede Gateway
      askıda kalır. Kontrol: `powercfg /q`.
- [ ] **Elektrik gelince açılma:** BIOS/UEFI'de "Restore on AC Power Loss" → **Power On**.
- [ ] **Sabit adres:** sabit IP ya da DHCP rezervasyonu. İstemciler `http://<ad ya da IP>:8780` kullanır.
- [ ] **Güç düğmesi:** Windows güç seçeneklerinde "Güç düğmesine basıldığında: Kapat". Kısa basış düzgün kapanma olur.
- [ ] **Isı:** kasanın hava akışı. Uzun işlerde `nvidia-smi` ile sıcaklık ve saat hızı.
- [ ] **İsteğe bağlı Uzak Masaüstü:** yalnızca yerel ağdan.
- [ ] **Deneme:** monitörü çıkarıp yeniden başlatın. Bir geliştirici bilgisayarından 30 dk kullanın; Yönetim → Sunucu
      sekmesinde motorların "çalışıyor" olduğunu görün.

**Uzaktan yönetim** web arayüzünden yapılır: Yönetim → **Sunucu** sekmesi.

- Donanım, çalışma süresi.
- Motor tablosu: durum, port, son hata, yeniden başlatma sayısı. Motor ya da Gateway için **Yeniden başlat** (iki adımlı onay).
- Router'daki modeller: yüklü / boşaltılmış; **Yükle / Boşalt**.
- Günlük dosyalarının son satırları.

Komutlar denetleyiciye iletilir ve denetim kaydına düşer.

### 3.4 Kadranlı izleme ve güç sınırı

**Yönetim → İzleme** kadranlarının kaynağı:

| Ölçüm | Kaynak |
|-------|--------|
| Ekran kartı: kullanım, sıcaklık, güç, VRAM, saat | `nvidia-smi` |
| İşlemci kullanımı, RAM | İşletim sistemi sayaçları |
| İşlemci gücü (watt) | Windows "Energy Meter" sayacı (RAPL); yoksa "bildirmiyor" |
| İşlemci sıcaklığı | Windows ısı bölgesi sayacı, yalnızca değeri gerçekten değişiyorsa. Birçok anakart vermez ya da hep aynı değeri verir; o zaman gösterilmez |

Ölçüm yalnızca ekran açıkken yapılır; bakan kimse kalmayınca 30 saniye sonra durur.

**Güç sınırı** isteğe bağlıdır ve kapalı başlar; kaydırıcı çekilmedikçe hiçbir ayar yazılmaz.

- **İşlemci:** etkin güç planının "en yüksek işlemci durumu" (%30–100). Doğrudan watt sınırı ek sürücü gerektirdiği
  için sunulmaz. %100'ün altında turbo kapanır.
- **Ekran kartı:** `nvidia-smi -pl` ile watt, kartın bildirdiği aralıkta. Dizüstü kartlarının çoğu desteklemez.
- Önceki değerler saklanır; **Sınırı kaldır** ve `yonga-kurulum kaldir` onları geri yazar. Sınır etkinse Gateway her
  açılışta yeniden uygular (kart sınırı bilgisayar kapanınca kendiliğinden sıfırlanır).
- Hizmet hesabının (NETWORK SERVICE) yetkisi yetmezse yönetici komut isteminde bir kez:

  ```powershell
  C:\Yonga\yonga-kurulum guc-yetkisi
  ```

  "Yonga Guc" görevini kurar. Görev SYSTEM olarak çalışır; `sunucu\guc-istek.json` içindeki sayıları aralık denetiminden
  geçirip yalnızca `powercfg` ve `nvidia-smi`'yi çağırır. Betik görevin içindedir, hizmet hesabı onu değiştiremez.
  Kaldırma: `guc-yetkisi kaldir`.

## 4. Geliştirici bilgisayarı (istemci) kurulumu

Teslim diskini ya da paket klasörünü bir ağ paylaşımına koyun. Her bilgisayarda (yönetici hakkı gerekmez):

```powershell
\\sunucu\paylasim\TESLIM\yonga-0.5.0-win32-x64\kur.cmd
```

Çift tıklanırsa rol ve Gateway adresi sorulur. Komut satırından tek seferde:

```powershell
.\kur.cmd --rol istemci --sunucu http://10.0.0.5:8780
```

Kurulum şunları yapar:

- `%LOCALAPPDATA%\Programs\Yonga` altına kurar (`--hedef` ile değişir).
- **Araç paketi** teslim diskinde varsa onu da kurar. Kurulum sonunda bağımlılık tablosu yazılır; eksik zorunlu araç
  varsa uyarı verir.
- Kurulum klasörünü kullanıcı `PATH`'ine ekler. Yalnızca **yeni açılan** pencerelerde geçerlidir; istemiyorsanız
  `--path-yok`.
- Başlat menüsüne "Yonga" kısayolu (`yonga ui --arka`) ekler; istemiyorsanız `--kisayol-yok`.
- Yerel ajanın terminalsiz açılması için, yalnızca bu Windows kullanıcısına: Başlangıç klasörüne "Yonga yerel ajan"
  kısayolu (`--acilis-yok` ile konmaz) ve web sayfasındaki "Yerel ajanı başlat" düğmesi için `yonga:` bağlantısı
  (`HKCU\Software\Classes\yonga`; adresteki metin komuta geçmez). Durum ve değiştirme:
  `yonga-kurulum yerel-ajan [durum|ac|kapat]`. `kaldir` üçünü de siler.
- Gateway adresini `%USERPROFILE%\.yonga\config.json` → `sunucu` alanına yazar. Diğer ayarlara dokunmaz.

VC++ çalışma zamanı eksikse yönetici izni olmadan kurulamaz. O zaman bir yönetici
`yonga-kurulum bagimliliklar --kur --teslim <teslim diski>` çalıştırır.

Kontrol: yeni bir komut isteminde `yonga --surum`, `yonga araclar` ve `yonga-kurulum bagimliliklar`. Kullanım için
[YONGA.md](YONGA.md).

## 5. Güncelleme

### 5.1 Sunucu

Yeni paketi sunucuya kopyalayın, yönetici olarak:

```powershell
C:\Yonga\yonga-kurulum guncelle D:\paketler\yonga-0.5.1-win32-x64
```

Adımlar:

1. İmza kurulu anahtarla doğrulanır.
2. Dosyalar `surumler\0.5.1` altına kopyalanırken her biri özetiyle denetlenir. Önceki sürümle aynı olan dosyalar yerelden alınır.
3. Denetleyiciye "bekle" denir; Gateway düzgünce kapanır.
4. Veritabanının yedeği alınır: `veri\yedekler\guncelleme-oncesi-0.5.0-<tarih>.db`.
5. `aktif` dosyası 0.5.1 olur, Gateway başlatılır. Yeni sürüm açılışta veritabanı şemasını gerekirse yükseltir.
6. Gateway "hazır" bildirirse güncelleme tamamdır. Eski sürümlerden yalnızca son üçü tutulur.

Denetleyicinin kendisi (zamanlanmış görev) bu sırada yeniden başlamaz, eski sürümüyle çalışmayı sürdürür. Yeni
denetleyicinin değişiklikleri `yonga-kurulum hizmet-durdur` + `hizmet-baslat` ile ya da bilgisayar yeniden açılınca
devreye girer.

**Başarısızlıkta:** yeni sürüm iki kez üst üste çökerse ya da 90 sn içinde hazır olmazsa:

- `aktif` eski sürüme döner.
- Şema değiştiyse veritabanı güncelleme öncesi yedekten geri yüklenir. Yükseltilmiş kopya
  `yonga.db.geri-yukleme-oncesi-<tarih>` adıyla saklanır.
- Eski sürüm başlatılır ve başlamayan sürümün klasörü silinir.

Komut hata koduyla biter; nedeni `sunucu\gunluk\` altındadır.

Denetleyici çalışmıyorsa (görev kurulmamışsa) yeni sürüm önce kendini dener (`gateway --dene`: veritabanını açar,
şemayı yükseltir, çıkar). Başarısızsa aynı şekilde geri dönülür.

### 5.2 Motor, modeller ve sistem bileşenleri

Uygulama güncellemesi motora ve modellere dokunmaz; onlar ayrı güncellenir:

```powershell
C:\Yonga\yonga-kurulum motor-kur D:\paketler\yonga-motor-b13100-cuda12.4-win32-x64
C:\Yonga\yonga-kurulum modeller-kur D:\paketler\yonga-modeller-K1.5-2027.01.15
C:\Yonga\yonga-kurulum bagimliliklar --kur --teslim D:\paketler
```

- Yeni motor eski motorun yanına kurulur ve `motor\aktif` değişir. Çalışan motorlar yeni sürümle yeniden başlatılır.
  Geri dönüş için §6.
- Yeni model paketinde aynı olan dosyalar yeniden kopyalanmaz. `yerel-ayar.json` korunur. Yeni katalogda artık
  bulunmayan bir ayar varsa `modeller-kur` hata verir ve eski plan çalışmaya devam eder.

### 5.3 Geliştirici bilgisayarları

Sunucu güncellendikten sonra istemciler yeni sürümü **Gateway'den** alır:

```powershell
yonga guncelle
```

- Yalnızca değişen dosyalar indirilir. İmza ve özetler yine istemcinin kendi anahtarıyla doğrulanır. Gateway'deki bir
  dosya değiştirilmişse istemci reddeder ve etkin sürüme dokunmaz.
- `yonga ui` ana sayfası ve `yonga` açılışı, Gateway daha yeni bir sürümdeyse "Yeni sürüm var" uyarısı gösterir.
- Arka planda çalışan yerel ajan, boşta kalınca yeni sürüme kendisi geçer. Terminalde açılmış `yonga ui` eski sürümle
  çalışmaya devam eder; kapatıp yeniden açın.
- 0.6'dan 0.7'ye geçen kurulumda bir kez `yonga-kurulum yerel-ajan ac` çalıştırın; `guncelle` Windows'a kısayol ya da
  bağlantı eklemez.
- Gateway yerine paket klasörü de verilebilir: `yonga guncelle \\sunucu\paylasim\yonga-0.5.1-win32-x64`.
- Araç paketi güncellemesi: `yonga-kurulum araclar-kur <paket>` (§9).

## 6. Geri alma

```powershell
C:\Yonga\yonga-kurulum geri-al
```

- Bir önceki sürüme döner. Belirli bir sürüm için: `geri-al 0.5.0`. İleri dönmek de aynı komutla olur: `geri-al 0.5.1`.
- Dönülecek sürümün dosyaları önce doğrulanır.
- Sunucuda dönüşten önce veritabanının yedeği alınır (`geri-alma-oncesi-…`).

**Veritabanı şeması:** yeni sürüm şemayı yükselttiyse eski sürüm o veritabanını açamaz ve geri alma reddedilir.
Bu durumda güncelleme öncesi yedeğe dönmek gerekir:

```powershell
C:\Yonga\yonga-kurulum geri-al --veri-geri-yukle
```

Güncellemeden sonra yazılan sohbetler, denetim kayıtları ve doküman değişiklikleri geri yüklenen veritabanında
**olmaz**. Mevcut veritabanı silinmez; `yonga.db.geri-yukleme-oncesi-<tarih>` olarak saklanır.

**Motoru geri almak:**

1. `C:\Yonga\motor\` altındaki eski sürüm klasörünün adını `C:\Yonga\motor\aktif` dosyasına yazın (ör. `13007.124`).
2. `yonga-kurulum motor yeniden-baslat` çalıştırın.

**Model ayarını geri almak:** `sunucu\motor\yerel-ayar.json`'ı silin, `yonga-kurulum modeller-kur`.

İstemcide geri alma `%LOCALAPPDATA%\Programs\Yonga\yonga-kurulum geri-al` ile yapılır. Veritabanı olmadığı için
seçenek gerekmez.

## 7. Doğrulama ve onarım

```powershell
C:\Yonga\yonga-kurulum dogrula
```

Etkin sürümün tüm dosyalarını imzalı listeyle karşılaştırır, eksik ve değişmiş dosyaları yazar.
Disk hatası, virüs tarayıcısının karantinası veya elle yapılan değişiklikleri bulur.

```powershell
C:\Yonga\yonga-kurulum onar D:\paketler\yonga-0.5.1-win32-x64
```

Aynı sürümün paketinden yalnızca bozuk/eksik dosyaları yeniden yazar. İstemcide kaynak olarak Gateway adresi
de verilebilir (`onar http://10.0.0.5:8780`). İstemciler güncellemeyi Gateway'den aldığı için sunucuda
`dogrula`yı düzenli çalıştırmak iyi olur.

Motor, modeller, VC++ ve araçlar dahil her şeyi tek seferde denetlemek ve teslim diskinden onarmak için
`bagimliliklar --kur --teslim <klasör>` kullanılır (§3.2). Silinmiş bir model dosyası da bu yolla geri gelir.

## 8. Yedekler

Gateway veritabanını **servis durmadan** yedekler (SQLite çevrimiçi yedek; tek dosya, tutarlı kopya):

| Dosya | Ne zaman | Tutulma |
|-------|----------|---------|
| `gunluk-YYYY-MM-DD.db` | Her gün bir kez (açılıştan 30 sn sonra ve saatte bir kontrol) | `backupKeepDays` gün (varsayılan 14) |
| `elle-YYYYMMDD-HHMMSS.db` | Yönetim → Sistem → *Şimdi yedekle* | silinmez |
| `guncelleme-oncesi-*.db`, `geri-alma-oncesi-*.db` | `yonga-kurulum` sürüm değiştirmeden önce | silinmez |

- Yedek klasörü varsayılan olarak `sunucu\veri\yedekler`. `gateway.config.json` → `backupDir` ile başka bir diske
  alınabilir; `backupKeepDays: 0` günlük yedeği kapatır.
- **Doküman özgünleri** (`veri\documents\`) yedeğe girmez. İçerik özetiyle adlandırıldıkları için klasörü olduğu
  gibi kopyalamak yeterlidir.
- `sunucu\motor\yerel-ayar.json` küçük bir dosyadır; ayar değiştikçe yedekleyin.
- Önerilen düzen: `veri\yedekler\` ve `veri\documents\` klasörlerini haftada bir başka bir diske/makineye kopyalayın.
  Aynı diskteki yedek disk arızasına karşı korumaz.
- Modeller ve motor teslim diskinden yeniden kurulabilir; teslim diskinin arşiv kopyası yeterlidir.

**Geri yükleme (elle):**

1. `yonga-kurulum hizmet-durdur`
2. `veri\yonga.db` dosyasını başka bir ada taşıyın. Yanında `yonga.db-wal` / `yonga.db-shm` varsa onları da taşıyın.
3. Yedeği `veri\yonga.db` olarak kopyalayın.
4. `yonga-kurulum hizmet-baslat`

Yedek daha eski bir şemadaysa Gateway açılışta yükseltir. Daha yeni bir şemadaysa açılmaz; uygun sürüme
`geri-al` yapın.

## 9. Araç paketi kurulumu

```powershell
yonga-kurulum araclar-kur \\sunucu\paylasim\yonga-araclar-2026.12.1-win32-x64
```

İmza ve özetleri doğrulayıp `<kurulum>\araclar\` klasörüne yazar; önceki araç klasörünün yerini alır.
Ajan sürümünden bağımsızdır; uygulama güncellemesi araçlara dokunmaz. Kontrol: `yonga araclar` ya da
`yonga-kurulum bagimliliklar`.

## 10. Güven ve imza anahtarı

- İlk kurulumda paketin içindeki açık anahtar `guvenilir-anahtar.pem` olarak kurulum klasörüne kopyalanır.
  Bu yüzden **ilk kurulumu yapan kişi parmak izini kontrol etmelidir**: `kur.cmd` çıktısındaki ve
  `BENIOKU.txt`'deki değer, paketi hazırlayanın bildirdiği değerle aynı olmalı.
- Sonraki tüm güncellemeler, onarımlar, motor, model, araç ve bağımlılık paketleri bu kurulu anahtarla doğrulanır.
  Paketin içindeki anahtar dikkate alınmaz; başka bir anahtarla imzalanmış paket reddedilir.
- Bağımlılık paketindeki kurulum dosyaları çalıştırılmadan önce geçici klasöre kopyalanır ve özetleri yeniden denetlenir.
  Değiştirilmiş bir `vc_redist` çalıştırılmaz.
- **Anahtar değişikliği desteklenmez.** Anahtar kaybolursa ya da ele geçirildiyse:
  1. Yeni anahtar üretin.
  2. Her bilgisayarda `yonga-kurulum kaldir` çalıştırın, ardından kurulum klasörünü silip yeni paketle kurun.

  Sunucuda `sunucu\` klasörünü (veri ve ayarlar) önce başka bir yere alın, kurulumdan sonra geri koyun.
- İmza değişikliği, bozulmayı ve yetkisiz değişikliği yakalar. Anahtarı ele geçiren birine karşı korumaz;
  anahtarı ağdan ayrı tutun.

## 11. Kaldırma

```powershell
C:\Yonga\yonga-kurulum kaldir
```

- Zamanlanmış görevi, güvenlik duvarı kuralını, PATH kaydını ve Başlat menüsü kısayolunu siler.
- Klasörü silmez; çalışan kopya kendi dosyalarını silemediği için son adımı siz yaparsınız.
- Sunucuda `sunucu\veri\` korunur. Modeller başka bir diskteyse oradaki klasörü de elle silin.
- İstemcide `%USERPROFILE%\.yonga` (ayarlar) ve proje klasörlerindeki `.yonga` (oturumlar) korunur.
- Bağımlılık paketinin kurduğu VC++ çalışma zamanı ve NVIDIA sürücüsü sistemde kalır.

## 12. Linux sunucu (denenmedi)

Kod Linux'u hedefler ama bu sürümde **denenmemiştir**. Bilinen farklar:

- Paket Linux'ta, Linux için Node 24 ile üretilmelidir (`yonga-<sürüm>-linux-x64`). Motor paketi de Linux derlemesi olmalıdır.
- `.cmd` başlatıcılar, `hizmet-kur` ve bağımlılık paketi yalnızca Windows içindir.

Kurulum ve systemd birimi:

```sh
/paket/node/node /paket/app/baslat.mjs kurulum kur --rol sunucu --hedef /opt/yonga --evet
```

```ini
# /etc/systemd/system/yonga-gateway.service
[Unit]
Description=Ajan Gateway
After=network-online.target

[Service]
User=ajan
WorkingDirectory=/opt/yonga/sunucu
ExecStart=/bin/sh -c 'v=$(cat /opt/yonga/aktif); exec /opt/yonga/surumler/$v/node/node --disable-warning=ExperimentalWarning /opt/yonga/surumler/$v/app/baslat.mjs kurulum denetleyici'
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Diğer komutlar aynı biçimde çalışır, ör.
`/opt/yonga/surumler/$(cat /opt/yonga/aktif)/node/node …/app/baslat.mjs kurulum durum`.

## 13. Sorun giderme

| Belirti | Neden / çözüm |
|---------|---------------|
| "Paket imzası doğrulanamadı" | Paket değiştirilmiş, bozuk kopyalanmış ya da başka anahtarla imzalanmış. Parmak izini karşılaştırın, paketi yeniden kopyalayın |
| "özet tutmuyor" | Kopyalama sırasında bozulan dosya. Paketi yeniden kopyalayın; kurulu sürüm değişmez |
| "zaten kurulum var" | `kur.cmd` yerine `yonga-kurulum guncelle <paket>` kullanın |
| "Kaynaktaki sürüm … eski" | Eskiye dönmek için `geri-al`; yine de kurmak için `guncelle … --zorla` |
| Geri alma "şemayı açamaz" diyor | `geri-al --veri-geri-yukle` (bkz. §6) |
| Gateway günlüğünde "Veritabanı şeması (N) bu sürümün tanıdığından (M) yeni" | Veritabanı daha yeni bir sürümle yükseltilmiş; o sürüme `geri-al` yapın ya da uygun yedeği geri yükleyin |
| Motor başlamıyor, "DLL bulunamadı (0xC0000135)" | VC++ çalışma zamanı ya da CUDA DLL'i eksik. `yonga-kurulum bagimliliklar`, sonra `--kur --teslim <disk>` |
| Bağımlılık tablosunda NVIDIA sürücüsü `ESKİ` | Sürücü motorun CUDA sürümünü karşılamıyor. Bağımlılık paketindeki sürücüyü kurun (yeniden başlatma gerekebilir) ya da eski CUDA'lı motor paketi kullanın |
| Bağımlılık tablosunda motor `BOZUK`: "CUDA arka ucu GPU'yu görmüyor" | Sürücü kurulu değil ya da CUDA DLL'leri eksik. `nvidia-smi`; sonra `bagimliliklar --kur --teslim <disk>` |
| Model yüklenmiyor, motor günlüğünde "out of memory" | Bağlam ya da pay büyük. [MODEL-AYARI.md §8](MODEL-AYARI.md#8-belirti--ayar) |
| `modeller-kur` "yerel-ayar.json: …" hatası veriyor | Dosyada hata; mesajdaki alanı düzeltin. Eski plan çalışmaya devam eder |
| `modeller-kur` "model dosyaları eksik" diyor | Katmanın model paketi kurulu değil. `modeller-kur <paket>` ya da `bagimliliklar --kur --teslim <disk>` |
| Efor değişince yanıt geç geliyor | Ana ↔ derin model geçişi (tek model sığan katmanlarda beklenir); MODEL-AYARI.md §3 |
| `yonga` komutu bulunamıyor | Kurulumdan önce açılmış pencere; yeni pencere açın. PATH'e eklenmediyse tam yol: `%LOCALAPPDATA%\Programs\Yonga\yonga` |
| Yönetici parolası unutuldu | Sunucuda, yönetici komut isteminde `yonga-kurulum parola-sifirla` |
| İzleme'de güç kaydırıcısı "yetki yok" diyor | Hizmet hesabı güç ayarını değiştiremiyor. Yönetici komut isteminde bir kez `yonga-kurulum guc-yetkisi` (§3.4) |
| İzleme'de işlemci sıcaklığı "bildirmiyor" | Anakart Windows'a sıcaklık vermiyor ya da değer hiç değişmiyor; ek sürücü gerektiği için ölçülmez |
| "Yerel ajanı başlat" düğmesi bir şey yapmıyor | `yonga-kurulum yerel-ajan durum`; "kayıtlı değil" ise `yerel-ajan ac` |
| Gateway başlamıyor | `yonga-kurulum durum`, sonra `sunucu\gunluk\gateway-<tarih>.log`. Port başka bir programdaysa `gateway.config.json` → `port`, sonra `hizmet-kur` (güvenlik duvarı kuralı yeni portla yenilenir) |
| Diğer bilgisayarlar Gateway'e ulaşamıyor | Güvenlik duvarı kuralı (`hizmet-kur`; hizmetsiz kurulumda kural eklenmez), Yönetim → Erişim'deki IP listesi. `yonga modeller` nedeni ayırt eder: "erişimi reddetti" (IP listesi), "ulaşılamıyor (… ECONNREFUSED)" (sunucu kapalı / yanlış port), "ulaşılamıyor (… zaman aşımı)" (güvenlik duvarı / ağ) |
| Sunucu bir süre sonra yanıt vermiyor | Uyku açık kalmış olabilir: `powercfg /q`; §3.3 |
| "Kullanımda olduğu için silinemedi" | Eski sürümü kullanan açık bir `yonga ui` var; bir sonraki güncellemede silinir |
| `yonga guncelle` "kaynak klasöründen çalışıyor" diyor | Geliştirme deposundaki ajan güncellenmez; yalnızca paketle kurulmuş kopya güncellenir |
| Antivirüs `node.exe`'yi ya da `llama-server.exe`'yi engelliyor | Kurulum klasörünü istisnaya ekleyin; sonra `dogrula` ve `bagimliliklar` |
