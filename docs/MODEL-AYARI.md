# Model Ayarı Rehberi (Aralık 2026)

Bu rehber sunucu PC'sine bakan kişi içindir. Sunucunun hızlı, kararlı ve doğru yanıt vermesi için ayarlanabilecek her şey
burada: hangi ayarın nerede durduğu, nasıl ölçüleceği, RTX 4000 Ada (20 GB, katman **K1.5**) için nereden başlanacağı.

Üç tür ayar vardır. Önem sırasına göre:

1. **Çalışma ayarı** (asıl konu): bellek, bağlam, hız. Modelin ağırlıkları değişmez; aynı model daha hızlı ya da daha uzun
   bağlamla çalışır. Her şey geri alınabilir.
2. **Davranış ayarı:** düşünme bütçesi, efor, örnekleme (sıcaklık vb.), zaman aşımları.
3. **İnce ayar (LoRA):** modeli kendi verinizle yeniden eğitmek. Şimdilik önerilmez (§9).

İşaretler: **[D]** = bu sürümde hedef donanımda denenmedi, ölçerek doğrulayın.

---

## 0. Kısa yol

```
1. Temel ölçüm al            yonga-olcum hiz --hedef http://127.0.0.1:8800 --model ana --baglam 1k,8k,32k --tekrar 3
2. Tek bir şeyi değiştir     C:\Yonga\sunucu\motor\yerel-ayar.json
3. Uygula                    yonga-kurulum modeller-kur
4. Aynı ölçümü tekrarla      (1. adımdaki komut)
5. Kaliteyi denetle          yonga-olcum gorev --hedef profil:yonga --tekrar 3
6. Sonucu yaz                yerel-ayar.json içindeki "aciklama" alanına ve §7'deki tabloya
```

Her seferinde **tek** değişiklik. İki şeyi birden değiştirirseniz hangisinin işe yaradığını bilemezsiniz.

---

## 1. Ayarlar nerede durur

| Ne | Nerede | Güncellemede |
|----|--------|--------------|
| Katman, model seti, varsayılan bağlam/KV/örnekleme | `C:\Yonga\modeller\katalog.json` (model paketiyle gelir) | Yeni model paketiyle değişir |
| **Bu bilgisayara özel motor ayarı** | `C:\Yonga\sunucu\motor\yerel-ayar.json` (sizin yazdığınız dosya) | **Korunur** |
| Profil davranışı: düşünme bütçesi, zaman aşımları, istek varsayılanları | Web → Yönetim → Modeller → profil kartı → **Ayarlar** | Veritabanında, korunur |
| Ajanın eforu, adım sınırı | `%USERPROFILE%\.yonga\config.json` ya da `yonga --efor …` | Korunur |

`C:\Yonga` varsayılan sunucu klasörüdür (kurulumda başka bir yer seçildiyse orası).

**Elle düzenlenmeyecek dosyalar:** `sunucu\motor\modeller.ini`, `motor.json`, `plan.json`. Bunları kurulum üretir ve her
`modeller-kur` komutunda yeniden yazar. Elle yapılan değişiklik ilk güncellemede kaybolur. Kalıcı ayar `yerel-ayar.json`'a yazılır.

### 1.1 `yerel-ayar.json`

```json
{
  "bicim": 1,
  "aciklama": "RTX 4000 Ada, 64 GB RAM. Deney 3: ubatch 2048 istem işlemeyi %30 hızlandırdı (12.12.2026)",
  "fitPayiMiB": 768,
  "genel": { "threads": 8 },
  "roller": {
    "ana":   { "baglam": 131072, "ek": { "ubatch-size": 2048, "batch-size": 2048 } },
    "derin": { "baglam": 98304, "kv": "q8_0" },
    "yedek": { "ornekleme": { "temp": 0.7 } }
  }
}
```

Bu örnek bir biçim örneğidir, ölçülmüş bir öneri değildir.

| Alan | Anlamı |
|------|--------|
| `fitPayiMiB` | GPU'da boş bırakılacak pay (MiB), §4.1 |
| `modelsMax`, `bellekPayiMiB` | Router'da aynı anda yüklü sohbet modeli sayısı ve bellek payı. K1.5'te 1 kalmalı |
| `motorPortu` | Motor portlarının ilki: router bu port, embedding +1, rerank +2 (varsayılan 8800). Kurulumda `--motor-portu` |
| `genel` | Bütün sohbet modellerine (ana, hizli, yuksek, derin, yedek) eklenen llama-server ayarları |
| `roller.<rol>.model` | Rolde katalogdaki başka bir model, §5. Dosyaları kurulu olmalı |
| `roller.<rol>.gorsel` | Görsel girdi (mmproj). Model değiştirilince verilmezse kapanır |
| `roller.<rol>.baglam` | Slot başına bağlam (token). Modelin desteklediği en yüksek değeri aşamaz |
| `roller.<rol>.kv` | KV önbellek türü: `f16`, `q8_0`, `q4_0` |
| `roller.<rol>.paralel` | Eşzamanlı istek (slot) sayısı, 1–16 |
| `roller.<rol>.ornekleme` | Sunucu tarafı örnekleme varsayılanları: `temp`, `top-p`, `top-k`, `min-p`, `presence-penalty`, `repeat-penalty` |
| `roller.<rol>.ek` | Ek llama-server ayarları |

- Roller: `ana`, `hizli`, `yuksek`, `derin`, `yedek`, `embedding`, `rerank`. Katmanda olmayan bir rol yazılırsa hata
  verir; `hizli`, `yuksek`, `derin` ve `yedek` `model` verilerek eklenebilir (§5). K0'da derin ayrı bir model
  değildir; derin ayarlarını `ana` altına yazın ya da `"derin": { "model": … }` ile ayrı model verin. Katalogda olmayan
  bir modeli role vermek için: `yonga-kurulum modeller-ekle --model <rol>=<dosya>` ([KURULUM.md §3.1.1](KURULUM.md)).
- `genel` ve `ek` anahtarları llama-server'ın **uzun seçenek adlarıdır, baştaki `--` olmadan**: `"n-cpu-moe": 10`,
  `"ubatch-size": 2048`. Değerler metin, sayı ya da `true`/`false` olabilir. `false` yazılan bayrak eklenmez.
- Kurulumun yönettiği anahtarlar yazılamaz: `model`, `mmproj`, `ctx-size` (yerine `baglam`), `parallel` (yerine
  `paralel`), `host`, `port`, `alias`, `load-on-startup`, `models-*`, `api-key`. Bunlardan biri yazılırsa açık bir hata mesajı çıkar.
- Seçeneklerin tamamı: `C:\Yonga\motor\<sürüm>\llama-server.exe --help`. Yalnızca o sürümde olan seçenekleri kullanın.
  Motor güncellenince adlar değişebilir; günlükte "unknown argument" görürseniz o anahtarı kaldırın.

**Uygulamak için:** `yonga-kurulum modeller-kur` (paket vermeden). Bu komut:

1. Planı yeniden üretir ve günlüğe "Yerel motor ayarı uygulandı" yazar.
2. Motorları yeni plana geçirir. Ana model yeniden yüklenirken birkaç dakika yanıt gelmeyebilir.
3. Gateway'deki bağlam ve eşzamanlılık bilgisini günceller (denetleyici yapar, parola gerekmez).

**Dosya bozuksa** (yazım hatası, yasak anahtar, olmayan rol) plan yazılmaz ve hata mesajı neyin yanlış olduğunu söyler.
Motor eski planla çalışmayı sürdürür. `yonga-kurulum bagimliliklar` da aynı hatayı "modeller" satırında gösterir.

**Geri almak için:** dosyayı silin (ya da adını değiştirin) ve `yonga-kurulum modeller-kur` çalıştırın.

---

## 2. Ölçmeden ayar yapılmaz

### 2.1 Hız

Sunucu PC'nin kendisinde çalıştırın (router yalnızca 127.0.0.1'i dinler):

```
yonga-olcum hiz --hedef http://127.0.0.1:8800 --model ana --baglam 1k,8k,32k,64k --eszamanli 1 --tekrar 3 --cikti C:\olcum
```

- Router'da modeller rol adıyla çağrılır: `--model ana`, `--model derin`, `--model yedek`. Başka bir rolü ölçmek o
  modeli yükler. K1.5'te aynı anda tek model yüklü durur; geçiş birkaç on saniye sürebilir.
- Düşünme kapalı ölçmek için (cmd penceresinde): `--govde "{\"chat_template_kwargs\":{\"enable_thinking\":false}}"`.
- Gateway üzerinden ölçüm (kuyruk ve ağ dahil): `--hedef http://127.0.0.1:8780 --model yonga --anahtar-env YONGA_ANAHTAR`.

Okunacak üç değer:

| Değer | Neyi gösterir | Neye bağlı |
|-------|---------------|------------|
| İlk token süresi | Kullanıcının ilk harfi görene kadar beklediği süre | İstem uzunluğu × istem işleme hızı |
| İstem işleme (token/sn) | Uzun dosya ya da sohbet geçmişinin okunma hızı | GPU hesap gücü; RAM'deki uzmanlar için `ubatch-size` |
| Üretim (token/sn) | Yanıtın akış hızı | Bellek bant genişliği; RAM'deki uzman payı |

Kurallar:

- Ölçüm sırasında sunucuyu kimse kullanmasın.
- Her hücre 3 tekrar; ortanca kullanılır. `hiz` bunu kendisi yapar.
- Önce ve sonra **aynı** komut. Sonuçlar `C:\olcum` altında Markdown ve JSON olarak kalır.

### 2.2 Bellek ve motor günlüğü

```
nvidia-smi --query-gpu=memory.used,memory.total,temperature.gpu,clocks.sm --format=csv -l 2
yonga-kurulum motor gunluk router
```

Motor açılışta günlüğe şunları yazar: `--fit`'in kararı (kaç katman/uzman GPU'da), KV önbellek boyutu (MiB) ve bellek
yetmezse hata. Günlük dosyaları: `C:\Yonga\sunucu\gunluk\motor-router-*.log`.

RTX 4000 Ada tek yuvalı ve üfleyici soğutmalı bir karttır. Uzun ölçümde sıcaklık ve saat hızını izleyin. Saat düşüyorsa
sorun ayarda değil, kasanın hava akışındadır.

### 2.3 Kalite

Hız kazancı kaliteyi düşürmemeli. KV nicemleme, örnekleme ve model değişikliğinde bunu mutlaka denetleyin:

```
yonga-olcum gorev --hedef profil:yonga --tekrar 3 --cikti C:\olcum
yonga-olcum karsilastir C:\olcum\gorev-<önce> C:\olcum\gorev-<sonra> --cikti kiyas.md
```

Görev seti C/C++ gömülü işlerden oluşur: sürücü, ISR, protokol, DSP, inceleme, MISRA, QEMU. Tamamı yerel modelde saatler
sürebilir. Hızlı bir kontrol için `--filtre z1` (kolay görevler) ya da bir alan, ör. `--filtre protokol`. Ayrıntı:
`OLCUM.md`.

---

## 3. RTX 4000 Ada (20 GB) için bellek bütçesi

GPU belleği şunlar arasında paylaşılır:

- modelin GPU'daki kısmı,
- KV önbelleği (bağlam × slot),
- hesap tamponları (`ubatch-size` büyüdükçe büyür),
- `fit` payı,
- ekran bağlıysa Windows masaüstü (0,3–0,8 GB).

K1.5'in modelleri:

| Rol | Model | Dosya | GPU'ya sığar mı |
|-----|-------|-------|-----------------|
| ana (normal) | Qwen3.6-35B-A3B UD-Q4_K_M (MoE, 3B etkin) | ~22,1 GB + mmproj 0,9 GB | **Hayır.** Bir kısım uzman RAM'de kalır (`fit` bunu kendisi yapar) |
| hizli | Qwen3.5-9B Q4_K_M | ~5,7 GB | Evet, 64K bağlamla rahat |
| yuksek | Qwen4-35B-A3B UD-Q4_K_M (MoE, 3B etkin + Engram) | ~35,2 GB (2 parça) + mmproj 0,9 GB | **Hayır.** ~15–19 GB RAM'de kalır [D] |
| derin | Qwen3.6-27B Q4_K_M (yoğun) | ~17 GB | Evet, ama 128K bağlamla sınırda |
| yedek | gpt-oss-20b | ~12 GB | Evet |
| embedding, rerank | Qwen3 0.6B | < 1 GB | İşlemcide (GPU'yu meşgul etmez) |

**Neden 35B-A3B RAM'e taşmasına rağmen hızlı?** MoE modelde her token yalnızca birkaç uzmanı (~3B parametre) kullanır.
RAM'deki uzmanlar her token'da tamamen okunmaz, bu yüzden yavaşlama yoğun bir modelin taşmasından çok daha azdır.
Kullanıcı testinde 35B-A3B bu PC'de takılmadan çalıştı.

**Yoğun 27B'de dikkat:** yoğun modelde her token bütün katmanları kullanır. `fit` bağlama yer açmak için katmanları
işlemciye iterse üretim hızı birkaç kat düşer. Günlükte derin model için "katman işlemcide" görürseniz derin bağlamını
düşürün (ör. 98304 ya da 65536) ya da KV'yi `q8_0`'da tutun.

**Model geçişi:** `modelsMax` 1 olduğundan efor değişince (ya da model seçicide başka model seçilince) yeni model diskten
yüklenir. NVMe diskte 9B birkaç saniye, 17–35 GB birkaç on saniye sürer [D]. Derin efor saatler süren işler içindir;
bu bekleme önemsizdir. Ama kullanıcılar eforları sık değiştiriyorsa bunu yavaşlık olarak görür: o zaman hızlı ve yüksek
eforun kendi modelini kapatın (§5).

**Qwen4 (yüksek):** dosyanın ~20 GB'ı n-gram gömme tablosudur (Engram). Bu tablo her token'da yalnızca birkaç satır
okunur, bu yüzden RAM'de durması hızı az etkilemesi beklenir [D]. llama.cpp'de `-ot per_layer_token_embd=CPU` ile bu
tablo GPU'dan bilerek dışarıda tutulabilir; böylece `fit` GPU'yu uzmanlara ayırır. Bu ayar denenmedi; yalnızca ölçümle
(§7) ve motor sürümü destekliyorsa ekleyin: `"yuksek": { "ek": { "override-tensor": "per_layer_token_embd=CPU" } }`.

**RAM:** 35B-A3B'nin RAM'deki uzmanları, işletim sistemi, Gateway, embedding/rerank ve dosya önbelleği birlikte en az
32 GB ister. Qwen4 yüklüyken RAM'de ~19 GB model kalır: **48 GB+** önerilir, 64 GB rahattır. Çift kanal (iki ya da dört
modül) üretim hızını doğrudan etkiler.

---

## 4. Ayar düğmeleri

### 4.1 `fitPayiMiB` — GPU'da boş bırakılan pay

`fit = on` iken llama.cpp **verilmemiş** ayarları (GPU'daki katman sayısı, işlemcideki uzmanlar) belleğe sığacak biçimde
kendisi seçer ve GPU'da bu kadar MiB boş bırakır. Katalog varsayılanı 512 MiB'dir (llama.cpp'nin kendi varsayılanı 1024).

| Durum | Değer |
|-------|-------|
| Sunucuya ekran bağlı, masaüstü açık | 768–1024 |
| Ekransız sunucu (önerilen kullanım) | 384–512 |
| Yükleme ya da uzun istemde "out of memory" | +256 artırın |

Pay küçüldükçe GPU'ya biraz daha fazla model sığar, ama bellek taşma riski artar. 8 GB'lık kartta 1024 → 256 üretimi
%50 hızlandırmıştı. 20 GB'ta etki daha küçüktür [D].

### 4.2 Bağlam (`baglam`) ve KV türü (`kv`)

- Bağlam, modelin bir istekte görebildiği metin miktarıdır. Ajan büyük bir projede dosyaları okudukça bağlam dolar.
  64K'nın altı büyük işlerde ajanı sık özetlemeye zorlar. K1.5 varsayılanı 128K'dır.
- Bağlam büyüdükçe KV önbelleği büyür ve uzun istemin ilk yanıtı gecikir. Qwen3.6'nın hibrit dikkat yapısında KV
  önbelleği klasik modellere göre küçüktür; gerçek boyutu motor günlüğünde okuyun.
- `kv`: `f16` tam doğruluk; `q8_0` yarı bellek, kayıp neredeyse yok (K1.5 varsayılanı); `q4_0` çeyrek bellek, uzun
  bağlamda kalite kaybı. `q4_0` yalnızca başka çare yoksa ve kalite ölçümüyle birlikte kullanılır.
- Ana model 262.144 token'a kadar destekler. Bellek yetiyorsa 196.608 denenebilir [D].

### 4.3 Eşzamanlılık (`paralel`)

Her slot kendi `baglam` payını alır; bellek slot sayısıyla çarpılır. `paralel: 2` ve `baglam: 65536`, tek slot 131072
ile aynı KV belleğini kullanır, ama iki kişi aynı anda yanıt alır.

- Ekipte aynı anda birden fazla kişi soru soruyorsa ana model için 2 slot × 64K, 1 × 128K'dan iyidir.
- Tek kişi uzun ajan işleri yapıyorsa 1 × 128K.
- Gateway kuyruğu slot sayısını bilir (`modeller-kur` sonrası). Fazla istekler sırada bekler; etkileşimli istekler arka
  plan işlerinin önüne geçer.

### 4.4 MoE uzmanları (35B-A3B, ana)

| Anahtar (`ek`) | Ne yapar | Ne zaman |
|----------------|----------|----------|
| `n-cpu-moe` | İlk N katmanın uzmanlarını işlemcide tutar. Verilince `fit` bu ayara dokunmaz | Bağlama bilerek yer açmak ya da `fit`'in kararını denemek için. Büyük N = az VRAM, yavaş üretim |
| `moe-cache-mib` | İşlemcideki uzmanlar için GPU'da önbellek (MiB). Bu motor sürümünde yeni [D] | Sık kullanılan uzmanlar GPU'da kalır. 1024 ve 2048 ile ölçün |
| `ubatch-size`, `batch-size` | İstem işleme parça boyu (varsayılan 512 / 2048) | Uzmanlar RAM'deyken büyük parça istem işlemeyi hızlandırır. 1024 ve 2048 deneyin; `batch-size` ≥ `ubatch-size` olmalı. Hesap tamponu büyür |
| `threads` (`genel` ya da `ek`) | Üretimde işlemci iş parçacığı | **Fiziksel** çekirdek sayısı. Mantıksal çekirdek sayısı genelde daha kötüdür |
| `threads-batch` | İstem işlemede iş parçacığı | Varsayılan `threads` ile aynıdır. Ayrıca denenebilir |

### 4.5 Diğerleri

| Anahtar | Ne yapar | Öneri |
|---------|----------|-------|
| `cache-ram` | İstem önbelleği RAM'de (MiB) | Kurulum RAM'in sekizde birini yazar (512–16384; 16 GB → 2048, 32 GB → 4096, 64 GB → 8192). Ajan aynı uzun girişi tekrar tekrar gönderir; önbellek onu yeniden işlemekten kurtarır. RAM'i bol ve model RAM'e taşmıyorsa `genel`'de büyütün. llama.cpp'nin kendi varsayılanı (8192) 16 GB RAM'de RAM'in yarısına kadar büyüyebilir |
| `load-mode` | `mmap+mlock`: model RAM'den diske atılmaz [D] | Uzun beklemeden sonra ilk yanıt yavaşsa deneyin. Windows izin vermezse günlükte uyarı çıkar; o zaman kaldırın |
| `spec-type` | Taslak modelsiz hızlandırma (ör. `ngram-mod`) [D] | Kod düzenlemede tekrar eden metin çoktur, işe yarayabilir. Mutlaka hız ve kalite ölçümüyle |
| `flash-attn`, `jinja` | Katalog açık tutar | Değiştirmeyin |
| `reasoning-budget` | Katalog -1 (sınırsız) yazar; bütçeyi Gateway uygular | Değiştirmeyin (§6) |

---

## 5. Bu PC'de rol başına model seçimi

K1.5 varsayılanı (efor başına model):

- **hizli:** Qwen3.5-9B (tamamen GPU'da, en hızlı).
- **ana (normal):** 35B-A3B (akıcı, görsel girdi).
- **yuksek:** Qwen4-35B-A3B (en yeni model, görsel girdi).
- **derin:** yoğun 27B (uzun yonga oturumlarında daha güvenilir).
- **yedek:** gpt-oss-20b (farklı aile; ana çökerse devreye girer).

**Eforun kendi modelini değiştirmek ya da kapatmak.** Rol, ana ile aynı modeli gösterirse ayrı bölüm yazılmaz ve o efor
ana modeli kullanır (model değişimi olmaz):

```json
{ "bicim": 1, "roller": { "yuksek": { "model": "qwen3.6-35b-a3b-q4km" }, "hizli": { "model": "qwen3.6-35b-a3b-q4km" } } }
```

- 32 GB RAM'li PC'de ya da Qwen4 bu motor sürümünde bozuk çıktı veriyorsa `yuksek`'i böyle ana'ya çevirin.
- Katmanında hızlı/yüksek rolü olmayan bir PC'ye (ör. K2) eklemek için `model` verin: `"hizli": { "model":
  "qwen3.5-9b-q4km", "baglam": 32768 }`. Dosyaları kurulu olmalıdır (o modeli içeren model paketi).
- Hangi modelin hangi eforda kullanıldığını `yonga modeller` ya da web sohbetindeki model seçici gösterir.

**Tek seferlik seçim** için `yerel-ayar.json` gerekmez: model seçicide (web sohbet, `yonga ui`), `yonga --model <ad>` ya
da oturumda `/model <ad>` ile seçilen model önce denenir. Düşünme bütçesi ve zaman aşımları yine eforun profilinden gelir.

**35B-A3B'nin bilinen zayıflığı:** çok uzun yonga oturumlarında aynı araç çağrısını tekrar tekrar yapabiliyor (döngü).
Ajan günlüğünde aynı `read_file` ya da `run_command` art arda görülüyorsa sırasıyla şunları deneyin:

1. **Uzun işleri derin eforla verin:** `yonga --efor derin` ya da `yonga is baslat … --efor derin`. Bu yoğun 27B'yi kullanır.
2. **Ana modele tekrar cezası:**
   `"ana": { "ornekleme": { "presence-penalty": 1.0 } }`. Kodda tekrar doğaldır; değer büyüdükçe kod kalitesi düşebilir.
   1,5'i aşmayın ve kalite ölçümü yapın.
3. **Ana modeli 27B yapın.** Dosyaları zaten kurulu, yeni paket gerekmez:
   `"ana": { "model": "qwen3.6-27b-q4km", "baglam": 98304 }`.
   Görsel girdi (datasheet resmi) ve hız kaybedilir. Ana ve derin aynı modeli gösterdiğinde geçişte yine yeniden yükleme olur.

Başka bir model (ör. Qwen3-Coder-Next) yalnızca o modeli içeren bir model paketiyle gelir. Katalogdaki
`alternatifler` notlarına bakın.

---

## 6. Davranış: efor, düşünme bütçesi, örnekleme

### 6.1 Efor ve profiller

| Efor | Profil | K1.5 modeli | Düşünme bütçesi (varsayılan) | İlk yanıt / durma zaman aşımı |
|------|--------|-------------|------------------------------|-------------------------------|
| hızlı | hizli | Qwen3.5-9B | 0 (kapalı) | 300 / 120 sn |
| normal | ajan / sohbet | Qwen3.6-35B-A3B | 4.096 token | 1800 / 600 sn |
| yüksek | yuksek | Qwen4-35B-A3B | 32.768 token, `max_tokens` 65.536 | 1800 / 600 sn |
| derin | derin | Qwen3.6-27B | sınırsız | 3600 / 1800 sn |

Eski istemciler yüksek eforu `ajan`/`sohbet` profiline `x-yonga-efor: yuksek` başlığıyla gönderir; o zaman o profilin
"yüksek" alanları geçerlidir ve ana model kullanılır. Ajan, Gateway'de `yuksek` profili yoksa kendiliğinden bu yola döner.

Sohbet profili: normal 4.096, yüksek 16.384.

Değiştirmek için: Web → Yönetim → Modeller → profil kartı → **Ayarlar**. Alanlar: düşünme bütçesi, yüksek düşünme
bütçesi, ilk yanıt ve durma zaman aşımı, istek varsayılanları (JSON), yüksek efor ekleri (JSON).

- Bütçe aşılınca Gateway modelden düşünmeyi bitirmesini ister. Yanıt kısalır, ama zor işte kalite düşebilir.
- K1.5'te 128K'lık bir istem dakikalar sürebilir. "İlk yanıt zaman aşımı" hatası görürseniz ilgili profilin ilk yanıt
  süresini artırın. Ajanın kendi beklemesi Gateway'inkinden biraz uzundur (`modelIlkYanitSn` "otomatik").

### 6.2 Örnekleme

İki yerde ayarlanır ve adları farklıdır:

| Yer | Etki alanı | Ad biçimi | Örnek |
|-----|------------|-----------|-------|
| `yerel-ayar.json` → `ornekleme` | O modelin bütün istekleri (sunucu varsayılanı) | llama-server: `temp`, `top-p`, `top-k`, `min-p`, `presence-penalty` | `{ "temp": 0.6 }` |
| Profil Ayarları → istek varsayılanları | Yalnızca o profil | OpenAI: `temperature`, `top_p`, `top_k`, `min_p`, `presence_penalty` | `{ "temperature": 0.7, "top_p": 0.8 }` |

İsteğin kendi değeri her zaman önce gelir, sonra profil, sonra sunucu varsayılanı.

- Katalogdaki değerler model kartındaki **düşünme + kod** önerisidir (Qwen3.6: `temp 0.6`, `top-p 0.95`, `top-k 20`,
  `min-p 0`). Qwen4 için üretici düşünme kipinde `temp 1.0`, `top-p 0.95`, `top-k 20`, `presence-penalty 0`
  öneriyor; katalog bunu kullanır.
- Düşünmesiz kip (hizli profili) için Qwen'in model kartı genelde daha yüksek sıcaklık ve daha düşük top-p önerir
  (ör. 0,7 / 0,8). Model kartındaki güncel değeri kullanın [D].
- Kod üretiminde sıcaklığı 0'a indirmek kalıcı çözüm değildir; düşünen modeller düşük sıcaklıkta döngüye girmeye yatkındır.

### 6.3 Ajan

`%USERPROFILE%\.yonga\config.json`:

- `efor`: varsayılan efor.
- `model`: `"otomatik"` (eforun modeli) ya da `yonga modeller`'in listelediği bir ad. Her oturum için `--model` ya da
  `/model` ile de değişir.
- `yuksekProfili`: yüksek eforun Gateway profili (varsayılan `yuksek`).
- `maksAdim` ve `baglamSiniri`: **"otomatik"** bırakın. Ajan gerçek bağlamı Gateway'den öğrenir ve `modeller-kur`
  sonrası güncel değeri alır.

Elle bağlam sınırı yalnızca bilerek kısa tutmak için kullanılır.

---

## 7. RTX 4000 Ada için deney sırası

Başlangıç: K1.5, `yerel-ayar.json` yok. Her deney bir öncekinin en iyi sonucunun üstüne kurulur.

| # | Değişiklik | Bakılacak değer |
|---|------------|-----------------|
| 0 | Temel (katalog olduğu gibi) | Hepsi; günlükte `fit` kararı ve KV boyutu |
| 1 | Ekran bağlı mı? Ona göre `fitPayiMiB` (§4.1) | Üretim, yükleme hatası |
| 2 | `ana.ek.ubatch-size` 1024 → 2048 (`batch-size` aynı) | İstem işleme, ilk token (32K) |
| 3 | `genel.threads` = fiziksel çekirdek | Üretim |
| 4 | `ana.ek.moe-cache-mib` 1024 / 2048 | Üretim |
| 5 | `cache-ram` (§4.5) | Ajan görevinde ikinci ve sonraki adımların ilk token süresi |
| 6 | Bağlam: VRAM kaldıysa ana 196.608; derin yavaşsa 98.304 | VRAM, uzun istem |
| 7 | Birden çok kullanıcı varsa `ana.paralel` 2 + `baglam` 65.536 | `--eszamanli 1,2` ile toplam verim |
| 8 | Seçilen ayarla kalite: `gorev --tekrar 3`, temelle `karsilastir` | Başarı oranı, araç hatası, süre |
| 9 | Yüksek (Qwen4): yükleniyor mu, çıktı düzgün mü (`hiz --hedef profil:yuksek`); bozuksa motor b13111+ | Yükleme hatası, üretim, RAM |
| 10 | Qwen4'te `yuksek.ek.override-tensor` = `per_layer_token_embd=CPU` (§3) | VRAM, üretim |
| 11 | Kalite: `gorev --hedef profil:yuksek` ile `profil:ajan` ve `profil:derin` karşılaştırması | Hangi efor hangi modelle kalsın |

Sonuç tablosu (doldurulacak):

| # | VRAM (GB) | İlk token 8K (sn) | İstem 32K (tok/sn) | Üretim (tok/sn) | Görev başarısı | Not |
|---|-----------|-------------------|--------------------|-----------------|----------------|-----|
| 0 | | | | | | |

### 7.1 İyi ayarı bütün PC'lere taşımak

Aynı ayar bütün RTX 4000 Ada'larda işe yarıyorsa iki yol vardır:

- **`yerel-ayar.json` dosyasını kopyalamak.** Her PC'ye aynı dosya konur, sonra `yonga-kurulum modeller-kur`
  çalıştırılır. `ek` ve `genel` gibi ayarlar yalnızca bu yolla taşınır.
- **Kataloğa işlemek.** Bağlam, KV, `paralel` ve `fitPayiMiB` katmanın kendi alanlarıdır:
  1. Depodaki `packages/kurulum/src/katalog.json` dosyasında K1.5'i güncelleyin; ölçüldüyse `dogrulandi: true`.
  2. Katalogdaki `surum` değerini artırın.
  3. Model paketini yeniden üretin: `npm run paket -- model-paketi --katman K1.5 <model klasörü>`.
  4. Sunucularda `yonga-kurulum modeller-kur <paket>`.

  Uygulama paketi de yeni kataloğu taşır; katman önerisi yeni kurulumlarda doğru çıkar.

---

## 8. Belirti → ayar

| Belirti | Olası neden | Ne yapın |
|---------|-------------|----------|
| Model yüklenmiyor; günlükte "out of memory" | Pay az ya da bağlam büyük | `fitPayiMiB` +256; `baglam` düşürün; `kv: q8_0` |
| Uzun işin ortasında motor çöküyor | Hesap tamponu büyüdü (`ubatch-size`) ya da ısı | `ubatch-size` düşürün; `nvidia-smi` ile sıcaklığa bakın |
| 35B-A3B üretimi beklenenden yavaş | RAM'de çok uzman, iş parçacığı fazla, RAM tek kanal | §4.4; `threads` = fiziksel çekirdek; RAM yerleşimi |
| Derin model çok yavaş | Yoğun model katmanları işlemcide | Derin `baglam` düşürün; günlükte `fit` kararına bakın |
| Uzun istemde ilk yanıt dakikalar sürüyor | İstem işleme sınırı | `ubatch-size` artırın; `cache-ram` artırın; gerekmiyorsa bağlamı düşürün |
| "İlk yanıt zaman aşımı" hatası | Profilin zaman aşımı kısa | Profil Ayarları → ilk yanıt süresi |
| Aynı araç çağrısı tekrar ediyor | 35B-A3B döngüsü | §5 |
| "aynı metni tekrar eden bir döngüye girdi" uyarısı | Küçük modelin (9B) metin döngüsü; ajan cezayla yeniden ister | Sık oluyorsa daha yüksek efor/büyük model; profil varsayılanına `presence_penalty` eklemek kod kalitesini düşürebilir |
| Yanıt yarıda kesiliyor | `max_tokens` ya da bağlam doldu | Profil istek varsayılanında `max_tokens`; `baglam` artırın |
| Efor değişince uzun bekleme | Ana ↔ derin model geçişi (`modelsMax` 1) | Beklenen davranış; §3 |
| `modeller-kur` "yerel-ayar.json: …" hatası veriyor | Dosyada hata | Mesajdaki alanı düzeltin; eski plan çalışmaya devam eder |
| Görev Yöneticisi'nde model süreci (`llama-server`) VRAM kadar "özel bellek" gösteriyor | Windows (WDDM) GPU'ya ayrılan belleği sürecin bellek taahhüdüne yazar; bu çoğunlukla fiziksel RAM değildir | Fiziksel kullanım için "Çalışma kümesi"ne bakın. Taahhüt sınırına yaklaşılıyorsa sayfa dosyasını sistem yönetsin |

---

## 9. İnce ayar (LoRA) — şimdilik yapılmaz

Kısa cevap: önce yukarıdakiler. Gömülü C/C++ işlerinde en büyük kazanç model eğitiminden değil, **araç geri
beslemesinden** gelir (MODELLER.md §6):

- derleyici hatalarının modele geri verilmesi,
- SVD'den üretilmiş register header'ları,
- cppcheck/MISRA,
- QEMU/Renode testleri,
- belge araması (RAG).

İnce ayar ancak `yonga-olcum gorev` sonuçları belirli bir alanda kalıcı bir zayıflık gösterirse düşünülür.

Yapılacaksa:

- **Nerede:** bu sistem çevrimdışıdır. Eğitim internetli ve büyük GPU'lu **ayrı** bir makinede yapılır; sunucuya yalnızca
  çıktı dosyası taşınır.
- **Hangi model:** yoğun 27B daha gerçekçi tabandır. 35B-A3B'nin bf16 LoRA eğitimi araştırma notlarına göre ~74 GB GPU
  belleği ister [D]. MoE modellerde LoRA araçları olgun değildir; LoRA sonrası çok turlu araç çağırmanın bozulduğu
  raporlanmıştır.
- **Veri:** ekibin kendi kodu ve standardı. Düzeltilmiş hatalar (önce/sonra), inceleme yorumları, iç kodlama kuralları.
  Değerlendirme için ayrılan görevler **asla** eğitime girmez; `olcum/gorevler` ile örtüşen veri ayıklanır.
- **Ölçüm:** aynı görev setiyle önce ve sonra `yonga-olcum gorev --tekrar 3`, `karsilastir` ile kıyas. Kazanç yoksa adaptör
  kullanılmaz.
- **Sunucuya almak** [D]:
  1. Adaptörü llama.cpp'nin `convert_lora_to_gguf.py` betiğiyle GGUF'a çevirin. Bu, internetli makinede ve **sunucudaki
     model dosyasıyla aynı taban** ile yapılır.
  2. Adaptörü sunucuya kopyalayın, özetini (SHA-256) not edin.
  3. `"ana": { "ek": { "lora": "C:/Yonga/modeller/lora/adaptor.gguf" } }` yazın ve `yonga-kurulum modeller-kur` çalıştırın.

  Taban model değişirse (yeni model paketi) adaptör geçersiz olur.
