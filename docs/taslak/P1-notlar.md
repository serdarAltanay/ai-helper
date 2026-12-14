# P1 notları: motor, kurulum, ekransız sunucu (taslak)

Bu dosya P1'in (paket `packages/kurulum`) diğer iş paketlerine verdiği sözleşmeyi ve bilinen sınırları toplar.
P6'da `KURULUM.md`, `MODELLER.md` ve `MIMARI.md`'ye dağıtılıp silinecek.

## 1. Dosyalar ve klasörler

```
<kök>\
  motor\aktif                    etkin motor sürümü (ör. 13007.124 = llama.cpp b13007 + CUDA 12.4)
  motor\<sürüm>\                 llama-server.exe + DLL'ler, .yonga-motor.json (eski sürümler geri dönüş için kalır)
  modeller\katalog.json          kurulu model paketinin kataloğu
  modeller\kurulu.json           { katman, katalog, modelDir, modeller[], tarih }
  <model klasörü>\<kimlik>\<dosya>.gguf   varsayılan <kök>\modeller, başka diske alınabilir
  sunucu\gateway.config.json
  sunucu\denetleyici.json        denetleyici durumu (aşağıda)
  sunucu\komut                   denetleyiciye tek satırlık komut (aşağıda)
  sunucu\motor\modeller.ini      llama.cpp router ön ayarı (version = 1, [*], [ana], [derin], [yedek])
  sunucu\motor\motor.json        denetleyicinin başlattığı motorlar
  sunucu\motor\plan.json         Gateway tanımları için kaydedilmiş plan (katman, roller, zincirler)
  sunucu\gunluk\gateway-*.log, motor-<ad>-*.log
```

## 2. `motor.json`

```json
{ "bicim": 1, "motorlar": [
  { "ad": "router", "exe": "{motor}\\llama-server.exe", "args": ["--models-preset", "{sunucu}\\motor\\modeller.ini", "..."],
    "port": 8800, "router": true, "saglik": "/health", "etkin": true, "baslatmaSuresiSn": 600 },
  { "ad": "embedding", "port": 8801, "...": "..." },
  { "ad": "rerank", "port": 8802, "...": "..." } ] }
```

- Yer tutucular denetleyicide açılır: `{kurulum}`, `{sunucu}`, `{motor}` (etkin motor klasörü), `{modeller}` (model klasörü).
- Ad: `^[a-z0-9][a-z0-9-]{0,31}$`, adlar ve etkin motorların portları benzersiz. Bozuk dosyada denetleyici eski
  hâliyle sürer, nedeni `motorHatasi` alanına yazar.
- Sağlık: `GET /health` 200 = hazır; 503 (model yükleniyor) dahil her HTTP yanıtı "canlı" sayılır. Hazır olduktan sonra
  6 kez üst üste yanıt yoksa süreç ağacı sonlandırılıp yeniden başlatılır. Bekleme süreleri: 1, 2, 5, 10, 30, 60 sn.

## 3. `denetleyici.json` (Gateway'in Yönetim → Sunucu sekmesi okur)

Var olan alanlara (pid, durum, surum, hazir, cocukPid, port, gorev, baslangic, yenidenBaslatma, sonHata, guncelleme)
ek olarak:

| Alan | Tür | Not |
|------|-----|-----|
| `motorlar` | `MotorDurumu[]` | `{ ad, pid, durum: 'calisiyor'│'baslatiliyor'│'durdu'│'hata', port, router, yenidenBaslatma, sonHata, baslama, exe }` |
| `motorHatasi` | `string │ null` | motor.json okunamadıysa nedeni |
| `sistem` | `SistemDurumu │ null` | 15 sn'de bir: `{ gpular: [{ sira, ad, vramMiB, kullanilanMiB, surucu, sicaklikC, kullanimYuzde, gucW }], ramMiB, ramBosMiB, cpu, disk: { yol, bosMiB, toplamMiB }, calismaSn, guncelleme }` |

Okuma için `@yonga/kurulum` içindeki `readState(inst)`, yazma için `sendCommand(inst, komut)` kullanılmalı
(Gateway `Install.current()`'ı zaten bu paketten alıyor). Router'da hangi modelin yüklü olduğu
`GET http://127.0.0.1:8800/models` → `data[].status.value` (`loaded` / `unloaded` / `loading`).

## 4. `komut` dosyası

Tek satır; denetleyici okuyup siler. Yazma atomik (`komut.tmp` → `komut`).

| Komut | Etki |
|-------|------|
| `bekle` / `basla` / `yeniden-baslat` / `kapat` | Gateway (bekle motorlara dokunmaz) |
| `motor-yeniden-baslat [ad]` | ad yoksa tüm motorlar |
| `motor-durdur [ad]` / `motor-basla [ad]` | ad yoksa tüm motorlar |
| `motorlar-yeniden-yukle` | motor.json'u yeniden okur; yalnızca değişen motorlar yeniden başlar |

## 5. Gateway'e yazılanlar (`provisionGateway`, kurulumda ve `yonga-kurulum modelleri-tanimla`)

- Model sunucuları `yerel-<rol>`: `yerel-ana`, `yerel-derin`, `yerel-yedek` (hepsi router'da, `baseUrl`
  `http://127.0.0.1:8800/v1`, `model` = ön ayar bölümü `ana`/`derin`/`yedek`), `yerel-embedding` (8801),
  `yerel-rerank` (8802). Derin "ayni: ana" ise (K0) ayrı `yerel-derin` yoktur, derin zinciri `yerel-ana`'yı gösterir.
- Ardından her sunucuya `PATCH /api/admin/backends/:id` `{ maxConcurrent, contextLength }` (camelCase).
  **P2:** bu iki alanı tanıyıp `max_concurrent`/`context_length` sütunlarına yazmalı; bugün yok sayılıyor.
- Zincirler: `sohbet`/`ajan` → ana, yedek · `hizli` → ana · `derin` → derin, ana · `embedding` · `rerank`.
  `derin` profili bu Gateway sürümünde yok → 404, uyarı verilip geçiliyor.
- Profil ayarları: `PUT /api/admin/profiles/:id/ayarlar` (bugün 404 → tek uyarı). Gövde ve varsayılanlar:

| Profil | dusunmeButcesi | yuksekDusunmeButcesi | baslikZamanAsimiSn | durmaZamanAsimiSn | yuksek |
|--------|---------------:|---------------------:|-------------------:|------------------:|--------|
| hizli  | 0 | 0 | 300 | 120 | — |
| sohbet | 4096 | 16384 | 900 | 300 | `{ max_tokens: 32768 }` |
| ajan   | 4096 | 32768 | 1800 | 600 | `{ max_tokens: 65536 }` |
| derin  | -1 | -1 | 3600 | 1800 | — |

  Bütçe: 0 kapalı, -1 sınırsız, >0 Gateway sınırlar. `varsayilan` istek gövdesine (istemci aynı alanı vermediyse)
  derin birleştirilir; `yuksek`, `x-yonga-efor: yuksek` başlığında onun üstüne eklenir.
- Router her rolde `reasoning-budget = -1` ile çalışır; sınır Gateway'dedir.

## 6. Bilinen sınırlar / P2'ye notlar

1. **Model değiş tokuşu (thrash):** `yerel-ana`, `yerel-derin`, `yerel-yedek` aynı router sürecindedir ve K0–K3'te
   `--models-max 1`. Birbirine karışan istekler modeli her seferinde boşaltıp yeniden yükletir (büyük modelde
   dakikalar). Öneri: Gateway aynı `baseUrl`'i paylaşan sunucuları **tek kuyruk** saysın; derin iş sürerken gelen
   `ana` isteği beklesin (ya da kullanıcıya "derin iş sürüyor" gösterilsin). `ana` → `yedek` yedeklemesi de aynı
   router'da olduğu için çökme dışında yarar sağlamaz; zincir yedeği gerçek anlamda yalnızca K4'te (models-max 2).
2. Motor portları 8800–8802 sabit (`VARSAYILAN_PORTLAR`). Aynı bilgisayarda başka bir llama-server bu portları
   kullanıyorsa çakışır; gerekirse sonra `kurulu.json`'a port alanı eklenir.
3. `powercfg` (uyku kapatma) gerçek kurulumda denenmedi: "tek" rolünde varsayılan kapalı, sunucu rolünde açık.
   Açılışta (yeniden başlatmadan sonra) kendiliğinden kalkma da denenmedi; görev XML'i önceki sürümde denenmişti.
4. Katalogda yalnızca K0 dosyaları doğrulandı (SHA-256 gerçek dosyalarla tuttu). K1–K4 boyutları yaklaşık
   (`boyutYaklasik`); hedef PC'de model paketi üretilirken özetler katalogdan değil dosyadan alınır.
5. llama.cpp b13007 `--version` çıktısı `version: 1.1.1-dev (build 13007, …)`; motor paketi sürümü `build`
   numarasından okunur (`parseLlamaBuild`).

## 7. Yönetici denemesi (6 Aralık 2026, RTX 4060 Laptop 8 GB, 16 GB RAM, pilde)

Teslim klasörü (`npm run paket` + `motor-paketi` + `model-paketi --katman K0`, deneme anahtarıyla) → yönetici komut
isteminde `kur.cmd --rol tek --hedef C:\YongaDeneme --parola-dosyasi … --evet`:

- Kopyalama ve özet doğrulama: uygulama 152 MB, motor 1,45 GB, modeller 7,88 GB (260–400 MB/sn).
- Hizmet NETWORK SERVICE ile, oturum 0'da başladı; Gateway 60 sn içinde hazır; parola, model sunucuları ve zincirler
  yönetim API'siyle yazıldı (derin profili ve profil ayarları için beklenen iki uyarı); ana model 30 sn'de yüklendi.
- **CUDA NETWORK SERVICE altında çalışıyor**: model GPU'da, hız kullanıcı oturumundaki aynı komutla birebir aynı
  (`--hesap sistem` gerekmedi).
- Gateway üzerinden sohbet, embedding (1024 boyut) ve rerank yanıt verdi; kurulu `ajan` (aynı bilgisayar) tek turda
  dosya oluşturdu. `yonga-kurulum motor yeniden-baslat|durdur|basla router` hizmet çalışırken yönetici izni olmadan çalıştı.
- **Bulgu 1 — fit payı:** llama.cpp `--fit`'in varsayılan 1024 MiB payı 8 GB kartta (ekran ~0,7 GB tutarken) modelin
  bir kısmını işlemciye itti: 20 tok/s. `fit-target = 256` → 30 tok/s, `-ngl 99` ile aynı. Katalogda katman başına
  `fitPayiMiB` (K0 256, K1 384, K2–K3 512, K4 1024; verilmezse 512). K1–K4 değerleri hedef PC'de doğrulanmalı.
- **Bulgu 2 — "CPU" yerleşimli embedding/rerank:** `-ngl 0` ağırlıkları RAM'de tutar ama büyük toplu işlemleri GPU'ya
  taşır (op offload): 2.400 token 0,8 sn. `-dev none` ile tamamen işlemcide 23,8 sn (30 kat yavaş). Bu yüzden `-ngl 0`
  kalıyor; bedeli motor başına ~200 MB GPU belleği.
- Dizüstü pildeyken üretim 30 tok/s, prizdeyken önceki ölçüm ~41 tok/s: hız ölçümleri (P4) güç durumunu kaydetmeli.
- Ajan bağlamı 131K sanıyor, gerçek sınır 32K (P3: bağlamı Gateway'den almalı).
- Yönetici penceresine tıklanınca (QuickEdit seçimi) konsol donuyor: bekleyen toplu iş dosyaları buna karşı kırılgan.
