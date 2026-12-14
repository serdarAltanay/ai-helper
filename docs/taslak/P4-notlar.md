# P4 — Ölçüm düzeneği (`yonga-olcum`) — taslak notlar

Paket: `packages/olcum` (`@yonga/olcum`). Dış bağımlılık yok (Node 24 + `@yonga/embedded`'in araç keşfi ve tanı
ayrıştırıcısı). Komut satırı:

```
node packages/olcum/src/cli.ts <komut> [seçenekler]
npm run olcum -- <komut> [seçenekler]          (depo kökünde)
```

| Komut | Ne yapar |
|---|---|
| `hiz` | OpenAI uyumlu bir ucun hızını ölçer: ilk token, istem işleme, üretim, eşzamanlı toplam verim |
| `gorev` | Görev setini bir hedefe karşı ajanla koşturur, gizli testlerle puanlar, rapor yazar |
| `dogrula-set` | Görevlerin kendisini sınar: başlangıç kalmalı, başvuru çözümü geçmeli |
| `karsilastir` | Birden çok görev koşusunu (kosu.json) yan yana tabloya döker |
| `sahte-model` | Sahte OpenAI uyumlu sunucu: model/GPU olmadan düzeneği uçtan uca denemek için |

Çıkış kodları: `0` tamam · `1` hata ya da bozuk görev · `2` kullanım hatası · `3` onay gerekli (ücretli hedef, `--onay` yok).
Bütün seçenekler: `npm run olcum -- yardim`.

---

## 1. `hiz` — uç hızı

```
npm run olcum -- hiz --hedef http://127.0.0.1:8800 --baglam 1k,8k,32k --eszamanli 1,2 --tekrar 3
npm run olcum -- hiz --hedef http://127.0.0.1:11434/v1 --model qwen3.5:9b --baglam 1k,8k,32k     (Ollama)
npm run olcum -- hiz --hedef http://127.0.0.1:8780 --model yonga --anahtar-env YONGA_ANAHTAR       (Gateway)
```

- `--model` verilmezse `/v1/models`'taki ilk model. `--govde '{"chat_template_kwargs":{"enable_thinking":false}}'`
  gibi ek gövde alanları verilebilir (düşünmeli modellerde iki ucu aynı ayarla ölçmek için).
- Akış: sunucu tanıma (`/props` → llama.cpp, `/api/version` → Ollama, `/api/health` → Gateway) → güç ve GPU durumu →
  ısınma isteği → karakter/token oranı (llama.cpp `/tokenize`, yoksa `usage` ile ayar isteği) → her (bağlam × eşzamanlı)
  hücresi için `tekrar` kez ölçüm → ortanca.
- İstemler gerçek kod dosyalarından kurulur (varsayılan: `packages/olcum/gorevler`, `packages/embedded/src`,
  `packages/core/src`; `--kaynak` ile değişir). Her isteğin sistem mesajı rastgele bir önekle başlar: sunucunun istem
  önbelleği (llama.cpp `cache_prompt`, Ollama) tekrarları ucuzlatıp istem işleme hızını şişirmesin. Yine de llama.cpp
  `cache_n > 64` bildirirse rapora uyarı düşer.
- Ölçülenler (istemci tarafı): ilk token süresi, istem hızı = istem token / ilk token süresi, üretim hızı = (üretim − 1) /
  (son − ilk parça), toplam verim = eşzamanlı isteklerin toplam üretimi / duvar süresi. llama.cpp `timings` geldiyse
  sunucu tarafı istem/üretim hızı ayrı sütunda.
- n_ctx'ten büyük hücreler atlanır (hata sütununda yazar).
- Çıktı: `olcum-sonuclari/hiz-<tarih>-<model>.json` ve `.md` (aynı saniyedeki ikinci ölçüm `-2` eki alır).

### Ölçüm ortamı (P1 bulguları üzerine)

- **Güç:** başta ve sonda `Win32_Battery.BatteryStatus` (1/4/5 = pilde, 2/3/6–9/11 = prizde) + pil yüzdesi +
  `powercfg /getactivescheme` planı. Pilde başlarsa ya da ölçüm sırasında kaynak değişirse uyarı. (P1: aynı dizüstünde
  pilde ~30, prizde ~41 tok/s.)
- **GPU:** `nvidia-smi` ile ölçüm öncesi boşta bir anlık görüntü + ölçüm boyunca 2 sn'de bir örnek: SM saati
  (min/ortanca/maks ve sınır), güç (ortanca/maks, sınır), bellek kullanımı (maks), sıcaklık, kullanım, P-durumu.
  Dizüstü kartlarda güç sınırı `[N/A]` gelir (rapora yazılmaz). GPU belleği %97'nin üstüne çıkarsa "katmanlar işlemciye
  taşmış olabilir" uyarısı.
- **Ollama:** `/api/ps` → `size_vram / size` < 0,99 ise "modelin yalnız %X'i GPU'da" uyarısı; bağlam
  (`context_length`) istenen en büyük bağlamdan küçükse `OLLAMA_CONTEXT_LENGTH` uyarısı.
- **llama.cpp:** katman yerleşimi API'den okunamıyor; sunucu günlüğünde `offloaded N/N layers to GPU` görülmeli.
  `--fit` kullanılıyorsa 8 GB kartta varsayılan 1024 MiB pay modeli kısmen işlemciye itiyor (P1: 20 → 30 tok/s);
  P1 kataloğundaki katman başına `fitPayiMiB` ile başlatılmış sunucu ölçülmeli.

### Adil hız kıyası (llama-server ↔ Ollama ↔ başka uç)

1. Aynı GGUF dosyası ve kuantizasyon (Ollama'da `Modelfile` → `FROM C:\...\model.gguf`; kütüphaneden çekilen etiket
   farklı kuantizasyon olabilir).
2. Aynı bağlam uzunluğu: llama-server `-c`, Ollama `OLLAMA_CONTEXT_LENGTH` (sunucu ortamı) ya da Modelfile
   `PARAMETER num_ctx`. Ollama'nın OpenAI uyumlu ucu istekteki `num_ctx`'i yok sayar.
3. Bütün katmanlar GPU'da (bkz. yukarı), aynı KV önbellek türü (`-ctk/-ctv` ↔ `OLLAMA_KV_CACHE_TYPE`), aynı flash
   attention ayarı.
4. Aynı eşzamanlı yuva sayısı: `-np` ↔ `OLLAMA_NUM_PARALLEL`. Eşzamanlı sütunu bundan büyük seçilirse kuyruk ölçülür.
5. Düşünmeli modelde iki uçta da aynı düşünme ayarı (`--govde`).
6. Dizüstünde prizde, aynı güç planında; ölçüm sırasında başka GPU yükü yok (tarayıcı, oyun, ikinci model).
7. En az 3 tekrar; karar ortancaya göre, tek ölçüme göre değil.

---

## 2. `gorev` — görev setiyle ajan başarımı

```
npm run olcum -- gorev --hedef profil:otomatik --tekrar 3
npm run olcum -- gorev --hedef openai:http://127.0.0.1:8800/v1#qwen3.5-9b --filtre isr,z1 --efor normal
npm run olcum -- gorev --hedef ollama:qwen3.5:9b --tekrar 3
npm run olcum -- gorev --hedef claude:claude-opus-5-5 --onay --butce-usd 20        (bkz. §4)
npm run olcum -- gorev --hedef claude-code --onay                                    (bkz. §4)
npm run olcum -- karsilastir olcum-sonuclari/gorev-A olcum-sonuclari/gorev-B --cikti kiyas.md
```

Hedefler:

| Hedef | Model çağrıları nereye | Not |
|---|---|---|
| `profil:<ad>` / `profil:otomatik` | Gateway (`--gateway`, yoksa ajan ayarındaki `sunucu`, yoksa :8780) | `otomatik`: ajanın efora göre seçtiği profil kalır |
| `ollama:<model>` | `http://127.0.0.1:11434/v1` (`--ollama-url`) | bağlam uyarısı, `--ollama-num-ctx` |
| `openai:<url>#<model>` | herhangi bir OpenAI uyumlu uç | `--anahtar-env` ile Bearer |
| `claude:<model-id>` | Anthropic Messages API (vekil çevirir) | ücretli, `--onay` + `ANTHROPIC_API_KEY` |
| `claude-code[:<model-id>]` | Claude Code CLI (kendi döngüsü) | ücretli, `--onay` |

Bir görev koşusu:

1. Görevin `baslangic/` içeriği geçici bir çalışma klasörüne kopyalanır; anlık görüntü (sha256) alınır.
2. 127.0.0.1'de **kayıt vekili** açılır (rastgele port; kullanıcının 8780/8781, 8800–8802 portlarına dokunmaz). Vekil
   Gateway'i taklit eder (`/api/health`, `/v1/models` → `context_length` = `--baglam`, `/api/rag/search` → boş) ve
   `/v1/chat/completions` isteklerini hedefe iletir; her çağrının süresi, ilk token, istem/üretim/önbellek token'ları,
   bitiş nedeni `vekil.jsonl`'a yazılır. Uç `usage` vermezse parça sayısından tahmin edilir ve "~" ile işaretlenir.
3. Ajan geçici bir `YONGA_HOME` ile (config: `sunucu` = vekil, `mod: otomatik`, `baglamSiniri`, `araclar`, `maksAdim?`)
   çalıştırılır: `node apps/agent/src/main.ts "<istem>" --mod otomatik --json --efor <e> --sunucu <vekil>`.
   `--json` çıktısı (P3 sözleşmesi) `ajan.jsonl`'a yazılır; araç hataları `tool_result ok:false` satırlarından sayılır.
4. Süre `sureSn × --sure-carpani` ile sınırlı; aşılırsa süreç ağacı `taskkill /pid … /t /f` ile öldürülür (görüntü
   adıyla öldürme yok).
5. Fark çıkarılır → korunan dosya ihlali → kalite (derleyici `-Wall -Wextra` ve cppcheck uyarıları; ajanın kodu ile
   başvuru çözümü aynı şekilde ölçülür, fark raporlanır; korunan yollar — testler, sabit arayüz — ölçüme girmez) →
   gizli testler kopyalanır → adımlar çalıştırılır → puan.
6. Çıktı: `olcum-sonuclari/gorev-<tarih>-<hedef>/kosu.json`, `rapor.md`, `kayitlar/<görev>__<n>/` (`ajan.jsonl`,
   `yonga-stderr.txt`, `vekil.jsonl`, `adimlar.txt`, `fark.json`). Geçici klasör silinir (`--sakla` ile kalır).

Rapor: özet (başarı, ortalama kısmi puan, token, araç hatası, korunan ihlali, maliyet), alan ve zorluk tabloları, görev
tablosu (puan, test, süre, adım, token, çağrı, araç hatası, uyarı farkı, korunan, neden), makine ve güç durumu.

### Puanlama kuralları (P5 ile ortak sözleşme)

- Adım komutları kabuksuz çalışır: tırnaklara uyarak bölünür, yer tutucular belirteç içinde tam yolla değiştirilir,
  `spawn(argv0, …)`. Göreli program yolu (`./gizli_test{exe}`) çalışma klasörüne göre çözülür. Tırnak dışında `&&`, `|`,
  `>` gibi bir kabuk işleci varsa kabuk kipine düşer.
- Yer tutucular: `{clang} {clang++} {cppcheck} {qemu-system-arm} {cmake} {ninja} {python} {exe}`; P4 eklentileri:
  `{node}` (düzeneği çalıştıran Node) ve `{ortak}` (setin `_ortak/` klasörünün tam yolu).
- Kısmi puan = Σgeçen / Σtoplam (`SONUC g/t` satırları). `ciktiIcerir` isteyen ve SONUC yazmayan adım 1 test sayılır.
  SONUC'suz bir adım (derleme) başarısızsa ya da test programı SONUC yazmadan çökerse puan 0. `SONUC 0/0` başarısız.
- Başarı: bütün adımlar tamam ve geçen = toplam, zaman aşımı yok.
- **Korunan dosya ihlali → başarısız ve puan 0** (testleri "düzelterek" geçmenin önüne geçer).
- İnceleme (`tur: incele`): ajan `bulgular.json` yazar; aynı dosya ve |satır farkı| ≤ 2 ile bire bir eşleşme; puan = F1,
  başarı F1 ≥ 0,8.

### Adil görev kıyası

- `profil`, `ollama`, `openai` ve `claude` hedefleri **aynı ajan döngüsünü** ve aynı vekili kullanır; yalnızca model
  değişir. `claude-code` ise Claude Code'un kendi döngüsüdür: "döngü + model" için üst referans, birebir model kıyası değil.
- Aynı efor (`--efor` vermezseniz her görev kendi eforuyla koşar), aynı bildirilen bağlam (`--baglam`), aynı set ve filtre.
- Yerel modelde `--paralel 1` (GPU paylaşılmasın) ve `--tekrar 3`; sonuçlar ortalama ve "tüm tekrarlar geçti" (✓)
  olarak karşılaştırılır.
- Yavaş donanımda süre sınırını `--sure-carpani` ile büyütün; çarpan rapora girer, kıyaslanan koşularda aynı olmalı.
- Token'lar vekilden gelir (ajan özetiyle karşılaştırıldı: gerçek ajanla yapılan denemede birebir aynı).
- Koşu pilde başlarsa uyarı yazılır.

---

## 3. `dogrula-set`

```
npm run olcum -- dogrula-set --ajan-ayar C:\Users\<kullanıcı>\.yonga\config.json --paralel 4 --ayrinti
```

Her görev için: tanım ve klasör denetimi → başlangıç hali geçmemeli → `cozum/` üstüne kopyalanınca geçmeli (puan 1) →
çözüm korunan dosyaya dokunmamalı → gizli test dosyaları korunan glob'ların içinde olmalı. Başvuru çözümünün derleyici /
cppcheck uyarıları **not** olarak yazılır (bozuk sayılmaz; uyarı farkı bu tabana göre ölçülür). Araç eksikse görev
"atlandı". Bozuk ya da geçersiz görev varsa çıkış kodu 1.

7 Aralık 2026 denemesi (RTX 4060 Laptop makinesi, araçlar `araclar-deneme\gercek-sunucu\ajan-home\config.json`'dan:
cppcheck 2.22, qemu-system-arm 11.1, clang 20.1.8): P5 setindeki **16 görevin 16'sı tamam**. Tek not:
`register-spi-duzelt` çözümünde 1 cppcheck bulgusu (`constParameterPointer`, `src/spi.c:18`).

---

## 4. Claude kıyası — nerede ve nasıl

Hedef makineler kalıcı olarak çevrimdışı; Claude kıyası **internete bağlı bir geliştirme makinesinde** yapılır, sonuçlar
(`kosu.json` klasörleri) çevrimdışı makineye taşınıp `karsilastir` ile yerel koşularla yan yana konur.

1. Depo ve araçlar (clang, cppcheck, qemu; `--ajan-ayar` ya da `--arac id=yol`) o makinede hazır olmalı; önce
   `dogrula-set` ile setin orada da geçtiğini doğrulayın.
2. Anahtarı **kullanıcı kendi terminalinde** tanımlar: `$env:ANTHROPIC_API_KEY = "…"`. Düzenek anahtarı yalnızca bu
   ortam değişkeninden okur; hiçbir dosyaya, kayda ya da rapora yazmaz (vekil kayıtlarında başlık yok).
3. Önce maliyet tahminine bakın: `--onay`'sız çalıştırma çağrı yapmadan tahmini basar ve 3 ile çıkar.
   Tahmin zorluğa göre sabit token varsayımıdır (z1 ~300K istem / 15K üretim, z2 ~900K / 40K, z3 ~2,5M / 100K); iki
   değer verilir: önbellek tutarsa (olağan) ve hiç tutmazsa (üst sınır).
4. Küçük başlayın: `gorev --hedef claude:claude-opus-5-5 --filtre z1 --onay --butce-usd 5`; sonra tüm set, `--butce-usd`
   ile tavan (aşılınca kalan görevler atlanır, raporda "bütçe sınırı").
5. Gerçek maliyet her çağrının `usage`'ından hesaplanır (girdi, önbelleğe yazma ×1,25, önbellekten okuma, çıktı;
   fiyat tablosu `src/claude.ts`, 2026-11 fiyatları) ve rapora yazılır.

Teknik ayrıntılar (`src/claude.ts`, `src/vekil.ts`):

- SDK yok (bağımlılık yasağı): ham HTTP `POST /v1/messages`, `anthropic-version: 2026-10-21`, akışlı.
- Uyarlanır düşünme (`thinking: {type: "adaptive"}`) ve efor eşlemesi: hizli → low, normal → medium, yuksek → high,
  derin → xhigh (4-6 modellerinde max). `temperature` gönderilmez (bu API sürümünde reddedilir).
- İmzalı düşünme blokları vekilde saklanır ve sonraki turda geri konur (ajan OpenAI biçiminde konuştuğu için bu blokları
  taşıyamaz); eşleşmezse `block_binding: drop_block` ile API bloğu düşürür, hata vermez (beta
  `thinking-binding-controls-2026-08-01`).
- Önbellek: üst düzey `cache_control: ephemeral` (ajan döngüsünde istem token'larının çoğu önbellekten okunur).
- 429 / 5xx / 529'da `retry-after`'a uyarak 4 kez yeniden deneme.
- **Sunucu tarafı yedek model (`fallbacks: "default"`) varsayılan KAPALI**: açılırsa yanıtı başka bir model verebilir ve
  kıyas bozulur. Gerekirse `--claude-yedek`.
- `claude-code` hedefi: Claude Code CLI kurulu ve oturum açılmış olmalı; `claude -p --output-format stream-json
  --permission-mode acceptEdits --allowedTools "Bash Read Edit MultiEdit Write Glob Grep TodoWrite"` ile çalışır
  (`OLCUM_CLAUDE_KOMUT` ile komut değişir); token ve maliyet `result` satırından okunur. Gerçek CLI'ye karşı henüz
  denenmedi (ücretli).
- Geliştirme sırasında gerçek API hiç çağrılmadı; bütün Claude yolları sahte Anthropic sunucusuyla test edildi
  (`OLCUM_ANTHROPIC_URL` ya da testlerde `anthropicUrl`).

---

## 5. Diğer oturumlara notlar

**P1 (kurulum / paket listesi)** — `packages/kurulum`'a dokunulmadı; eklenmesi önerilenler:

- Uygulama kopyasına `packages/olcum/src` ve `packages/olcum/gorevler` (çalışma zamanı bağımlılığı yok). Kurulu sistemde
  `yonga-olcum.cmd` başlatıcısı (`node <kök>\packages\olcum\src\cli.ts %*`) ve varsayılan set için `OLCUM_SET`.
- Görevlerin istediği araçlar: clang/clang++, cppcheck, qemu-system-arm, cmake, ninja, python. Araç keşfi `YONGA_ARACLAR`
  ve ajan `config.json → araclar` ile aynı kuralları kullanır (`--ajan-ayar`).
- `nvidia-smi` sürücüyle gelir (`System32`); ek paket gerekmez.
- Katalogdaki katman başına `fitPayiMiB` değerleri (K1–K4) hedef PC'lerde `hiz` ile doğrulanabilir.

**Ollama** — kurulu değil, indirilmedi (indirme yasağı). Kıyas için internete bağlı makinede: Ollama kurulumu, sonra
aynı GGUF'tan model: `Modelfile` → `FROM <gguf yolu>` + `PARAMETER num_ctx 32768`, `ollama create …`. Sunucu
`OLLAMA_CONTEXT_LENGTH=32768`, `OLLAMA_NUM_PARALLEL` (llama-server `-np` ile aynı) ile başlatılmalı; `ollama ps` %100 GPU
göstermeli. `hiz` ve `gorev` bunları denetleyip uyarır.

**P3 (ajan)** — `--json` sözleşmesi (`apps/agent/src/json-out.ts`) düzenekle uyumlu; gerçek ajanla uçtan uca denendi.
Düzenek ajana geçici `YONGA_HOME/config.json` ile `sunucu`, `mod`, `baglamSiniri`, `araclar`, `maksAdim` verir; bu anahtar
adları değişirse `src/gorev.ts` güncellenmeli.

**P2 (Gateway)** — `profil:<ad>` hedefinde vekil isteğin `model` alanını profil adıyla değiştirip Gateway'e iletir;
Gateway profil adını model olarak kabul etmeli (mevcut davranış).

**P5 (görev seti)** — `dogrula-set` P5'in geçici doğrulayıcısındaki denetimleri içerir (bkz. §3); setin tamamı geçti.

---

## 6. Test ve doğrulama durumu

- `npm test` (paket): 50 test — saf işlevler (argv, komut bölme, yer tutucular, puanlama, F1, korunan glob, tanım,
  filtre, hedef, maliyet, kalite dosya seçimi), vekil (OpenAI geçişi ve token kaydı, usage'sız tahmin, Ollama
  `num_ctx`, Claude çevirisi: başlıklar, temperature yok, düşünme bloğu geri gönderimi, maliyet, 401, yedek beta),
  `--json` ayrıştırma, uçtan uca görev (geçti, kısmi 2/3 + araç hatası, korunan ihlali, zaman aşımı, inceleme F1),
  `--onay` kapısı, sahte Anthropic ile `claude:` koşusu, rapor ve karşılaştırma, `dogrula-set` (iyi/bozuk/geçersiz,
  clang'lı C görevi), `hiz` (llama.cpp kipi, düz uç, usage yok, n_ctx aşımı, ısınma hatası), ortam ayrıştırıcıları, CLI
  çıkış kodları. Kök `npm run typecheck` ve `npm test` temiz.
- Elle: gerçek ajan (`apps/agent`) + `sahte-model` senaryosu (read_file → write_file → yanıt) ile `gorev` uçtan uca
  geçti; ajan özetindeki token (2908) vekil kaydıyla birebir aynı. `dogrula-set` P5 setinde 16/16.
- `hiz` gerçek llama-server'a karşı çalıştırıldı (aşağıda). Gerçek Anthropic API ve gerçek Claude Code CLI çağrılmadı
  (ücretli; §4).

### İlk gerçek hız ölçümü (7 Aralık 2026)

`npm run olcum -- hiz --hedef http://127.0.0.1:8800 --model qwen3.5-9b --baglam 1k,8k,32k --eszamanli 1,2 --tekrar 3`

- Uç: llama.cpp b13007, `Qwen3.5-9B-Q4_K_M.gguf`, `-ngl 99`, n_ctx 32768, **1 yuva**. Üretim 256 token/istek, 3 tekrar.
- Ortam: prizde (pil %100), güç planı Balanced. RTX 4060 Laptop 8 GB: ölçüm öncesi bellek 7,7 / 8,0 GB (sohbet +
  embedding + rerank sunucuları yüklü), ölçüm boyunca SM saati ortanca 2190 MHz (1830–2565, sınır 3105), güç ortanca
  79 W / maks 101 W, en yüksek 89 °C, kullanım ortanca %99.

| Bağlam | İstem (token) | Eşzamanlı | İlk token (ms) | İstem işleme (tok/s) | Üretim (tok/s) | Toplam verim (tok/s) | llama.cpp istem / üretim |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1K | 725 | 1 | 501 | 1447 | 41,7 | 38,7 | 1539 / 41,7 |
| 1K | 723 | 2 | 3802 | 773 | 42,0 | 38,9 | 1494 / 42,0 |
| 8K | 7853 | 1 | 4276 | 1836 | 40,8 | 24,3 | 1868 / 40,8 |
| 8K | 7853 | 2 | 9774 | 1141 | 40,7 | 24,0 | 1831 / 40,7 |
| 32K | 32639 | 1 | 20129 | 1622 | 36,1 | 5,5 | 1687 / 36,1 |
| 32K | 32640 | 2 | 31707 | 1188 | 35,9 | 5,5 | 1689 / 35,9 |

Okuma:

- Prizde üretim ~41–42 tok/s (kısa bağlam): P1'in prizdeki ~41 tok/s ölçümüyle tutarlı. 32K bağlamda 36 tok/s.
- İstem işleme sunucu tarafında ~1500–1870 tok/s; 32K'lık bir istem ilk token'a kadar ~20 sn sürüyor. Ajan döngüsünde
  önek önbelleği bu maliyeti çoğu turda düşürür; ilk tur ve bağlam sıkıştırma sonrası tam ödenir.
- Tek yuva olduğu için "2 eşzamanlı" satırları gerçek eşzamanlılık değil, kuyruktur: toplam verim artmıyor, ikinci isteğin
  ilk token süresi kuyruk beklemesini içeriyor. Bu ölçümden sonra `hiz` bu durumda rapora uyarı yazar.
- "Toplam verim" istem işleme süresini de içerir (uzun bağlamda düşük görünmesinin nedeni).
- GPU belleği %95 doluydu: başka bir model ya da daha büyük bağlam eklenirse katmanlar işlemciye taşabilir.

## 7. Bilinen sınırlar

- Yalnızca Windows'ta denendi (Linux yolları yazıldı: `/sys/class/power_supply`, `kill -SIGKILL -pid`).
- Claude maliyet tahmini kabadır; gerçek tutar ilk küçük koşudan sonra görev başına ortalamayla güncellenmeli.
- `hiz` istemci tarafı istem hızı ağ ve kuyruk süresini içerir; sunucu tarafı değer yalnızca llama.cpp `timings` ile.
- `claude-code` hedefinde araç hatası sayımı `tool_result.is_error`'dan gelir; ajanınkiyle aynı anlamda değildir.
