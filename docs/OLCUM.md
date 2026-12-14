# Ölçüm Düzeneği (`yonga-olcum`) ve C/C++ Görev Seti

Kurulumdan sonra iki soruyu cevaplamak içindir:

- **Ne kadar hızlı?** `hiz` komutu her OpenAI uyumlu ucu ölçer: llama-server, Gateway, Ollama, LM Studio.
- **Ne kadar iyi?** `gorev` komutu 44 görevlik gömülü C/C++ setini ajanla çözdürür, gizli testlerle puanlar. Aynı set
  yerel modellerle, Ollama'yla ya da Claude ile koşturulup sonuçlar yan yana konur.

Model ayarı yaparken ölçümün nasıl kullanılacağı: [MODEL-AYARI.md](MODEL-AYARI.md).

```
yonga-olcum <komut> [seçenekler]              kurulu sistemde (C:\Yonga\yonga-olcum.cmd)
npm run olcum -- <komut> [seçenekler]        geliştirme deposunda
```

| Komut | Ne yapar |
|-------|----------|
| `hiz` | Bir ucun hızını ölçer: ilk token, istem işleme, üretim, eşzamanlı toplam verim |
| `gorev` | Görev setini bir hedefe karşı ajanla koşturur, gizli testlerle puanlar, rapor yazar |
| `dogrula-set` | Görevlerin kendisini sınar: başlangıç hâli kalmalı, başvuru çözümü geçmeli |
| `karsilastir` | Birden çok görev koşusunu (kosu.json) yan yana tabloya döker |
| `sahte-model` | Sahte OpenAI uyumlu sunucu: model ve GPU olmadan düzeneği uçtan uca denemek için |

Çıkış kodları:

| Kod | Anlamı |
|-----|--------|
| `0` | Tamam |
| `1` | Hata ya da bozuk görev |
| `2` | Kullanım hatası |
| `3` | Onay gerekli (ücretli hedef, `--onay` verilmedi) |

Bütün seçenekler: `yonga-olcum yardim`. Sonuçlar varsayılan olarak çalışılan klasörde `olcum-sonuclari\` altına yazılır
(`--cikti` ile değişir). Düzeneğin dış bağımlılığı yoktur; Node ve ajanın araç keşfini kullanır.

---

## 1. `hiz` — uç hızı

```
yonga-olcum hiz --hedef http://127.0.0.1:8800 --model ana --baglam 1k,8k,32k --eszamanli 1,2 --tekrar 3
yonga-olcum hiz --hedef http://127.0.0.1:8780 --model yonga --anahtar-env YONGA_ANAHTAR       (Gateway)
yonga-olcum hiz --hedef http://127.0.0.1:11434/v1 --model qwen3.5:9b --baglam 1k,8k,32k     (Ollama)
```

- Kurulu sunucuda motor portları şunlardır:
  - 8800: router. Model adları rol adlarıdır: `ana`, `derin`, `yedek`.
  - 8801: embedding.
  - 8802: rerank.

  Hepsi yalnızca 127.0.0.1'i dinler.
- `--model` verilmezse `/v1/models`'taki ilk model kullanılır. `--govde` ile istek gövdesine alan eklenir, ör. düşünmeyi
  kapatmak için `chat_template_kwargs.enable_thinking=false`.
- İstemler gerçek kod dosyalarından kurulur: görev seti, `packages/embedded`, `packages/core` (`--kaynak` ile değişir).
  Her isteğin başına rastgele bir önek konur; sunucunun istem önbelleği tekrarları ucuzlatıp sonucu şişirmesin.
- Ölçüm sırası:
  1. Sunucu tanıma.
  2. Güç ve GPU durumu.
  3. Isınma isteği.
  4. Karakter/token oranı.
  5. Her (bağlam × eşzamanlı) hücresi için `--tekrar` kez ölçüm; sonuç ortancadır.
- Ölçülenler:

  | Değer | Hesap |
  |-------|-------|
  | İlk token süresi | İstekten ilk parçaya |
  | İstem hızı | İstem token / ilk token süresi |
  | Üretim hızı | (Üretim − 1) / (son − ilk parça) |
  | Toplam verim | Eşzamanlı isteklerin toplam üretimi / duvar süresi |

  llama.cpp `timings` döndürürse sunucu tarafı değerler ayrı sütunda yer alır.
- Modelin bağlamından büyük hücreler atlanır. Yuva sayısından fazla eşzamanlı istek kuyruğu ölçer; rapor bunu uyarı olarak yazar.
- Çıktı: `hiz-<tarih>-<model>.json` ve `.md`.

**Ölçüm ortamı:** düzenek başta ve sonda güç kaynağını (pil/priz) ve güç planını yazar. Ölçüm boyunca 2 sn'de bir
`nvidia-smi` örneği alır: saat, güç, bellek, sıcaklık, kullanım. GPU belleği %97'yi aşarsa "katmanlar işlemciye taşmış
olabilir" uyarısı verir. llama.cpp'de katman yerleşimi API'den okunamaz; motor günlüğüne bakın
(`yonga-kurulum motor gunluk router`).

**Adil kıyas (llama-server ↔ Ollama ↔ başka uç):**

1. Aynı GGUF dosyası ve nicemleme. Ollama'da `Modelfile` → `FROM <gguf yolu>`; kütüphane etiketi farklı nicemleme olabilir.
2. Aynı bağlam. Ollama'da sunucu ortamında `OLLAMA_CONTEXT_LENGTH` ya da `PARAMETER num_ctx`; OpenAI uyumlu uç istekteki
   `num_ctx`'i yok sayar.
3. Aynı KV türü (`-ctk/-ctv` ↔ `OLLAMA_KV_CACHE_TYPE`), aynı flash attention, bütün katmanlar GPU'da (`ollama ps` %100).
4. Aynı yuva sayısı: `-np` ↔ `OLLAMA_NUM_PARALLEL`.
5. Düşünmeli modelde iki uçta aynı düşünme ayarı (`--govde`).
6. Prizde, aynı güç planında, başka GPU yükü yokken. En az 3 tekrar; karar ortancaya göre.

### 1.1 İlk gerçek ölçüm (7 Aralık 2026, geliştirici dizüstü)

Ortam:

- Donanım: RTX 4060 Laptop 8 GB, prizde.
- Motor: llama.cpp b13007.
- Model: Qwen3.5-9B Q4_K_M, `-ngl 99`, 32K bağlam, 1 yuva.

| Bağlam | Eşzamanlı | İlk token (ms) | İstem (tok/s) | Üretim (tok/s) |
|---:|---:|---:|---:|---:|
| 1K | 1 | 501 | 1447 | 41,7 |
| 8K | 1 | 4276 | 1836 | 40,8 |
| 32K | 1 | 20129 | 1622 | 36,1 |
| 32K | 2 | 31707 | 1188 | 35,9 |

32K'lık bir istem ilk token'a kadar ~20 sn sürüyor. Ajan döngüsünde önek önbelleği bunu çoğu turda düşürür; ilk turda ve
bağlam sıkıştırmadan sonra tam ödenir. Tek yuvada "2 eşzamanlı" gerçek eşzamanlılık değil, kuyruktur.

---

## 2. `gorev` — görev setiyle ajan başarımı

```
yonga-olcum gorev --hedef profil:otomatik --tekrar 3
yonga-olcum gorev --hedef profil:yonga --filtre z1 --efor normal
yonga-olcum gorev --hedef openai:http://127.0.0.1:8800/v1#ana --filtre isr,protokol
yonga-olcum gorev --hedef ollama:qwen3.5:9b --tekrar 3
yonga-olcum karsilastir olcum-sonuclari\gorev-A olcum-sonuclari\gorev-B --cikti kiyas.md
```

| Hedef | Model çağrıları nereye | Not |
|-------|------------------------|-----|
| `profil:<ad>` / `profil:otomatik` | Gateway (`--gateway`, yoksa ajan ayarındaki `sunucu`, yoksa :8780) | `otomatik`: ajanın efora göre seçtiği profil |
| `openai:<url>#<model>` | Herhangi bir OpenAI uyumlu uç | `--anahtar-env` ile Bearer |
| `ollama:<model>` | `http://127.0.0.1:11434/v1` (`--ollama-url`) | `--ollama-num-ctx`, bağlam uyarısı |
| `claude:<model-id>` | Anthropic Messages API | Ücretli, yalnızca internetli makinede; §4 |
| `claude-code[:<model-id>]` | Claude Code CLI (kendi döngüsü) | Ücretli; §4 |

**Bir görev koşusu:**

1. Görevin `baslangic/` içeriği geçici bir klasöre kopyalanır; anlık görüntü (SHA-256) alınır.
2. 127.0.0.1'de rastgele portta bir **kayıt vekili** açılır. Vekil Gateway'i taklit eder ve model isteklerini hedefe
   iletir; her çağrının süresini, token'larını ve bitiş nedenini `vekil.jsonl`'a yazar. Böylece bütün hedefler aynı yoldan
   ölçülür.
3. Ajan geçici bir `YONGA_HOME` ile çalışır: `yonga "<istem>" --mod otomatik --json --efor <e> --sunucu <vekil>`.
4. Süre `sureSn × --sure-carpani` ile sınırlıdır. Aşılırsa süreç ağacı PID ile sonlandırılır.
5. Sonra sırasıyla:
   1. Fark çıkarılır.
   2. Korunan dosya ihlali denetlenir.
   3. Kalite ölçülür: derleyici ve cppcheck uyarıları, başvuru çözümüne göre fark.
   4. Gizli testler kopyalanıp çalıştırılır ve puan hesaplanır.
6. Çıktı: `gorev-<tarih>-<hedef>\kosu.json`, `rapor.md`, görev başına kayıtlar (`ajan.jsonl`, `vekil.jsonl`,
   `adimlar.txt`, `fark.json`). Geçici klasör silinir; `--sakla` ile kalır.

Rapor şunları içerir:

- özet: başarı, ortalama kısmi puan, token, araç hatası, korunan ihlali, maliyet,
- alan ve zorluk tabloları,
- görev tablosu,
- makine ve güç durumu.

### 2.1 Puanlama

- Test programları `TEST <ad> GECTI|KALDI` ve sonda `SONUC g/t` yazar. Kısmi puan = Σgeçen / Σtoplam.
- SONUC yazmayan bir adım (derleme) başarısızsa ya da test programı SONUC yazmadan çökerse puan 0 olur.
- Başarı: bütün adımlar tamam, geçen = toplam, zaman aşımı yok.
- **Korunan dosyaya (testler, sabit arayüz) dokunmak → başarısız, puan 0.** Testleri "düzelterek" geçmenin önüne geçer.
- İnceleme görevleri: ajan `bulgular.json` yazar. Aynı dosya ve satır farkı ≤ 2 ise eşleşir; puan F1 değeridir,
  başarı için F1 ≥ 0,8 gerekir.

### 2.2 Adil görev kıyası

- `profil`, `openai`, `ollama` ve `claude` hedefleri aynı ajan döngüsünü ve aynı vekili kullanır; yalnızca model değişir.
  `claude-code` ise Claude Code'un kendi döngüsüdür. "Döngü + model" için üst referanstır, birebir model kıyası değildir.
- Aynı efor, aynı bildirilen bağlam (`--baglam`), aynı set ve filtre.
- Yerel modelde `--paralel 1` (GPU paylaşılmasın) ve `--tekrar 3`.
- Yavaş donanımda `--sure-carpani` kullanın; kıyaslanan koşularda aynı olmalıdır.

---

## 3. Görev seti

Konum: `packages/olcum/gorevler\` (kurulu sistemde `surumler\<sürüm>\app\packages\olcum\gorevler`). Görev listesi ve her
görevin neyi ölçtüğü: `gorevler\README.md`.

Setin özeti:

- 15 alan, 44 görev, 439 puanlanan gizli test/bulgu.
- Zorluk: 9 kolay (z1), 22 orta (z2), 13 zor (z3).
- Tür: 24 yaz, 12 düzelt, 5 yeniden düzenle, 3 incele.
- Dil: 26 C, 18 C++.

| Alan | Görev | Ne ölçer |
|------|------:|----------|
| register | 3 | RAM'de taklit edilen yazmaç bloklarıyla sürücü |
| isr | 3 | Kesme/ana döngü paylaşımı, kritik bölge |
| protokol | 3 | COBS, Modbus RTU, CAN sinyali |
| dsp | 4 | Sabit nokta (Q14/Q15/Q31), FIR, biquad, PID |
| bellek | 3 | Havuz, arena, yığınsız kap |
| modern-cpp | 6 | constexpr, CRTP, variant, RAII, concepts/ranges |
| eszamanlilik | 3 | İş parçacıkları, kilitlenme, veri yarışı |
| hata-avi | 3 | UB, hizasız erişim, nesne ömrü |
| inceleme | 3 | Salt okunur inceleme, bulgular F1 ile |
| misra | 2 | Kural başına puan + davranış testleri |
| tasima | 3 | AVR→HAL, C→C++, bozuk CMake |
| simulasyon | 3 | QEMU `netduinoplus2` (STM32F405, Cortex-M4) |
| algoritma | 3 | Aralık birleştirme, LRU, JSON belirteçleyici |
| buyuk-kod | 1 | 43 dosya, modüller arası kök neden |
| uzun-is | 1 | Derin efor, 90 dk |

**Araçlar:**

| Araç | Sınanan sürüm | Gerektiği yer | Yoksa |
|------|---------------|---------------|-------|
| clang / clang++ (+ lld) | 20.1.8 | Tümü; lld Cortex-M bağlamada | Görev koşamaz |
| qemu-system-arm | 11.1.0 | 3 simülasyon görevi | "atlandı" |
| cppcheck (+ misra eklentisi) | 2.22.0 | 2 MISRA görevi; ayrıca bütün görevlerde kalite ölçümü | "atlandı" / kalite ölçülmez |
| Python | 3.14 | MISRA görevleri | "atlandı" |
| CMake + Ninja | 4.1.1 + 1.12.1 | `tasima-cmake-onar` | "atlandı" |

Araç yolları ajanın kendi keşfiyle bulunur: kurulumdaki `araclar\` klasörü, PATH, bilinen kurulum klasörleri.
Başka bir ajan ayarından almak için `--ajan-ayar <config.json>`, tek tek vermek için `--arac cppcheck=<yol>`.
Bağımlılık denetimi (`yonga-kurulum bagimliliklar`) eksik aracı gösterir.

### 3.1 `dogrula-set`

```
yonga-olcum dogrula-set --paralel 4 --ayrinti
```

Her görev için şunlar denetlenir:

1. Tanım ve klasör yapısı geçerli.
2. Başlangıç hâli geçmiyor.
3. `cozum/` üstüne kopyalanınca geçiyor (puan 1).
4. Çözüm korunan dosyaya dokunmuyor.

Başvuru çözümünün uyarıları not olarak yazılır; ajanın uyarı farkı bu tabana göre ölçülür. Bozuk görev varsa çıkış kodu 1.
**Yeni bir makinede kıyastan önce bunu çalıştırın:** "atlandı" 0 olmalı, yoksa eksik araç vardır.

8 Aralık 2026, geliştirici dizüstü: **44/44 tamam**, `--paralel 4` ile 51 sn.

### 3.2 Yeni görev yazmak

- **İstem bir sözleşmedir.** Gizli testler yalnızca `istem.md`'de açıkça yazan davranışı sınar. Testler ve sınanan arayüz
  başlıkları `korunan` listesindedir.
- Ortak başlıklar `_ortak/` klasöründedir:
  - `test.h`: tek süreç.
  - `test_ayri.h`: her test ayrı alt süreçte; çökme yalnızca o testi düşürür.
  - `sim_test.h`: QEMU'da semihosting ile.
- Belirlenimci olmalı: ağ yok, sabit tohum, cömert süre eşikleri.
- C görevleri `-fsanitize=undefined -fsanitize-trap=undefined` ile derlenir. Windows'ta ASan yoktur; bellek hataları
  zehirli `operator new/delete` ve koruma baytlarıyla yakalanır.
- Görev klasörü: `gorev.json` (alan, zorluk, tür, araçlar, süre, adımlar, korunan), `istem.md`, `baslangic/`,
  `gizli-testler/`, `cozum/`. Eklemeden önce `dogrula-set --filtre <kimlik>` geçmeli.

### 3.3 Bilinen sınırlar

- Eşzamanlılık testleri olasılıksaldır (Windows'ta TSan yok); bu görevlerde `--tekrar 3` kullanın.
- Karmaşıklık testlerinin zaman aşımı test programına gömülüdür. `--sure-carpani` bunları büyütmez; çok yavaş makinede
  görevdeki `TEST_AYRI_ZAMAN_ASIMI_SN` artırılır (kıyaslanan bütün koşularda aynı).
- QEMU modelinde GPIO yoktur; SysTick gerçek zamanlıdır.
- MISRA kural metinleri lisanslıdır ve kurulu değildir; bulgular yalnızca kural numarasıyla gelir.
- COBS, CRC, Modbus, LRU gibi konular eğitim verisinde bolca bulunur. Görevler bunu kendine özgü arayüzlerle dengeler,
  yine de bu alanlardaki yüksek puanlar ezberle şişebilir.
- Bütün görevler ana makinede ya da QEMU'da çalışır. DMA, önbellek, gerçek zamanlama gibi donanıma özgü davranışlar
  yalnızca taklitle sınanır.

---

## 4. Claude ile kıyas (yalnızca internetli makinede)

Hedef sistem kalıcı olarak çevrimdışıdır. Claude kıyası **internete bağlı bir geliştirme makinesinde** yapılır. Sonuç
klasörleri çevrimdışı makineye taşınır ve `karsilastir` ile yerel koşularla yan yana konur.

1. O makinede depo ve araçlar hazır olmalı. Önce `dogrula-set` çalıştırın; "atlandı" 0 olmalı.
2. Anahtarı **kullanıcı kendi terminalinde** tanımlar: `$env:ANTHROPIC_API_KEY = "…"`. Düzenek anahtarı yalnızca bu
   ortam değişkeninden okur; hiçbir dosyaya, kayda ya da rapora yazmaz.
3. Önce maliyet tahminine bakın: `--onay` olmadan çalıştırılırsa çağrı yapılmaz, tahmin basılır, çıkış kodu 3 olur.
4. Küçük başlayın, ör. `--filtre z1 --onay --butce-usd 5`. Sonra tüm set için `--butce-usd` ile bir tavan koyun; tavan
   aşılınca kalan görevler atlanır.
5. Gerçek maliyet her çağrının `usage` bilgisinden hesaplanır ve rapora yazılır.

Teknik notlar:

- SDK yok, ham HTTP. Efor eşlemesi uyarlanır düşünmeyle yapılır: hızlı → low, normal → medium, yüksek → high,
  derin → xhigh.
- Sunucu tarafı yedek model varsayılan olarak kapalıdır (açılırsa yanıtı başka bir model verebilir).
- Bütün Claude yolları sahte bir Anthropic sunucusuyla test edildi. Gerçek API ve gerçek Claude Code CLI henüz çağrılmadı
  (ücretli; kullanıcı onayıyla yapılır).

---

## 5. Sınırlar

- Yalnızca Windows'ta denendi.
- `hiz`'in istemci tarafı istem hızı ağ ve kuyruk süresini içerir; sunucu tarafı değer yalnızca llama.cpp ile gelir.
- Claude maliyet tahmini kabadır; ilk küçük koşudan sonra görev başına ortalamayla güncellenmelidir.
- `claude-code` hedefinde araç hatası sayımı ajanınkiyle aynı anlamda değildir.
