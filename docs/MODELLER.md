# Model Seçimi, Motorlar ve Yedeklilik (v1.3 — Aralık 2026)

> **v1.2: hedef donanım PC sınıfına indi.** Kurulum artık tek GPU'lu iş istasyonları için **katmanlı model setleri**
> (K0–K4) kullanır; motor llama.cpp'dir ve kurulumla birlikte gelir (§2.1).
>
> **Gerçek hedef:** RTX 4000 Ada (20 GB) → **K1.5**, ana model Qwen3.6-35B-A3B. Kullanıcı testinde bu PC'de takılmadan
> çalıştı.
>
> **v1.3: efor başına model.** K1.5'te her efor farklı boyutta bir modelle çalışır; en yüksek eforlardan biri
> **Qwen4-35B-A3B**'dir. Kullanıcı bir modeli elle de seçebilir (§2.1).
>
> §1 ve §2.2'deki veri merkezi seçenekleri (GLM-5.3, DeepSeek V4, vLLM) çok GPU'lu bir sunucu bütçesi olursa geçerlidir.
> Hız ve bellek ayarı: [MODEL-AYARI.md](MODEL-AYARI.md).

> Kaynak: `research_notes/Çevrimdışı kodlama ajanı model seçimi/` altındaki 7 araştırma notu ve
> [reports/Çevrimdışı kodlama ajanı model seçimi.md](../reports/Çevrimdışı%20kodlama%20ajanı%20model%20seçimi.md) (ayrıntılı gerekçe, kaynaklar, 24 adımlık kontrol listesi).
> Rakamların çoğu üretici beyanıdır ve farklı test düzenekleriyle ölçülmüştür; modeller arası doğrudan kıyas için değil,
> **aday listesini daraltmak** için kullanılmalıdır. Son karar, internet kesilmeden önce kendi donanımınızda ve kendi
> gömülü C++ görev setinizde yapılacak ölçümle verilir (§8). **[D]** = doğrulanmamış / kaynaklar çelişkili.

## 1. Özet karar

Profil başına **birincil → yedek → acil durum** zinciri (Gateway'deki "Modeller" sekmesinde kurulur). Zincirdeki
modeller **farklı model ailelerinden** ve mümkünse **farklı makinelerden** seçilir; böylece bir ailenin şablon/ayrıştırıcı
hatası ya da bir makinenin arızası sistemi durdurmaz.

| Profil | Birincil | Yedek | Acil durum |
|--------|----------|-------|------------|
| `ajan` | **GLM-5.3** (Z.ai) — büyük düğüm | **Qwen3.8-27B** — yardımcı düğüm | **Qwen3.6-27B GGUF** — llama.cpp; ikizi gpt-oss-120b (farklı aile) |
| `sohbet` | **Qwen3.8-27B** — yardımcı düğüm | GLM-5.3 — büyük düğüm | llama.cpp acil durum modeli |
| `hizli` | **Qwen3.6-35B-A3B** (düşünme kapalı) | Qwen3.8-27B | — |
| `embedding` | **Qwen3-Embedding-4B/8B** | bge-m3 (CPU'da da çalışır) | — |
| reranker | Qwen3-Reranker-4B (0.6B hız için) | bge-reranker-v2-m3 | — |
| otomatik tamamlama (IDE) | Qwen2.5-Coder-7B base (FIM, Q8_0) — llama.vscode + llama.cpp | Qwen2.5-Coder-1.5B (CPU) | — |
| doküman görseli (datasheet sayfası) | Qwen3.8-27B (yerleşik görsel) | Qwen3.6-27B | — |
| PDF ayrıştırma | Docling (MIT) + PaddleOCR-VL-1.6 (Apache-2.0) | GLM-OCR (MIT) | — |

**Soğuk yedek (arşivde, test edilmiş yapılandırmasıyla, gerekince yüklenir):**
- **DeepSeek ailesi (MIT, farklı aile):** V4-Pro-0813 veya V4.1-Flash-1017 (büyük düğüm), V4-Flash-0731 (8×H100 / RTX PRO 6000).
  8×H200'de GLM-5.3 ile aynı anda sığmaz; ajan zincirine **sırayla** yüklenir.
- **GLM-5.3-Flash** (MIT): bir GPU kaybında TP4 ile yarım düğüme sığar (§2).
- **Gemma 4 31B / 26B-A4B** (Apache-2.0, farklı aile): Qwen şablon/ayrıştırıcı sorununda sohbet ve hızlı profillerin ikizi.
- **gpt-oss-120b / 20b, Devstral Small 2:** llama.cpp acil durum ikizleri.

**Neden bu set:**
- GLM-5.3, tek 8-GPU düğüme sığan en güçlü açık modeldir (bağımsız ölçüm: Terminal-Bench 4.0 ≈ 41.9, tbench.ai 41.82%). Lisansı
  kurum içi kullanımı serbest bırakır, ama MIT değil özel bir lisanstır → **yazılı hukuk onayı** gerekir (§3).
- **Kurum yalnızca OSI onaylı lisans kabul ediyorsa** roller yer değiştirir: DeepSeek (MIT) birincil, GLM-5.3-Flash (MIT) yedek.
  GLM-5.2 (MIT, GLM-5.3 ile aynı taban) da aday; ancak resmî FP8 deposu doğrulanmadı ve BF16 hâli ~1.5 TB **[D]**.
- Acil ajanda Qwen3.6-27B seçildi çünkü GGUF dosyaları ve llama.cpp tool-call desteği doğrulanmış; Qwen3.8-27B için resmî GGUF
  boyutları bulunamadı (mimari aynı olduğundan büyük olasılıkla çalışır **[D]**).
- Qwen3.8-27B yoğun (dense) bir modeldir, Apache-2.0 lisanslıdır, görsel girdi alır ve tek GPU'da çalışır. Gömülü alandaki kapalı döngü bir çalışmada (ESP32/QEMU, Ekim 2026) yoğun 27B Qwen, aynı ailenin 35B-A3B MoE'sinden belirgin biçimde iyiydi (%60 / %80'e karşı %26.7). Bu yüzden acil durum ve sohbet için MoE yerine yoğun model tercih edildi.
- gpt-oss farklı bir ailedir (OpenAI, Apache-2.0), yaklaşık 63–65 GB'tır ve tek 80 GB GPU'ya sığar. Qwen tarafında bir şablon/ayrıştırıcı sorunu çıkarsa devreye girer.

## 2. Donanım katmanına göre

### 2.1 PC sınıfı katmanlar (kurulumun kullandığı)

Kurulum GPU belleğini ve RAM'i okuyup katman önerir: `yonga-kurulum donanim`. Katmanlar ve modeller veri olarak
`packages/kurulum/src/katalog.json` dosyasındadır; model paketiyle sunucuya gider. Değerler başlangıç önerisidir;
hedef PC'de ölçülüp katalogda `dogrulandi: true` yapılır.

**Roller** (Gateway profilleri bunlara bağlanır):

| Rol | Görevi | Bağlı profiller (efor) |
|-----|--------|-----------------|
| ana | Günlük ajan ve sohbet; görsel girdi | `sohbet`, `ajan` (normal); kendi modeli olmayan eforlar da ana'ya gider |
| hizli | Hızlı eforun kendi (küçük) modeli; isteğe bağlı | `hizli` (yoksa ana model, düşünme kapalı) |
| yuksek | Yüksek eforun kendi (güçlü) modeli; isteğe bağlı | `yuksek` (yoksa ana model, uzun düşünme) |
| derin | Saatler süren işler; en güçlü ya da en güvenilir model, sınırsız düşünme | `derin` |
| yedek | Farklı model ailesi; ana çökerse devreye girer | Zincirde ana'dan sonra |

Eforun kendi modeli yanıt vermezse zincirde ana modele düşülür. Aynı model iki rolde geçerse tek kez yüklenir.

Embedding ve rerank işlemcide ayrı küçük süreçlerdir; belge araması GPU'daki modeli boşaltmaz.

| Katman | Donanım | ana | derin | yedek | Durum |
|--------|---------|-----|-------|-------|-------|
| K0 | 8 GB GPU, 16 GB RAM (geliştirici dizüstü) | Qwen3.5-9B Q4_K_M, 32K | = ana | — | Ölçüldü |
| K1 | 16 GB GPU, 64 GB RAM | Qwen3.6-27B IQ4_XS, 64K | Qwen3-Coder-Next 80B-A3B Q4_K_M, 256K | gpt-oss-20b | **[D]** |
| **K1.5** | **20 GB GPU (RTX 4000 Ada), 32 GB+ RAM (Qwen4 için 48 GB+)** | **Qwen3.6-35B-A3B UD-Q4_K_M, 128K** (+ hızlı: Qwen3.5-9B, yüksek: Qwen4-35B-A3B) | **Qwen3.6-27B Q4_K_M, 128K** | **gpt-oss-20b** | Kullanıcı testi (ölçüm bekliyor) |
| K2 | 24 GB GPU, 64–96 GB RAM (RTX 3090/4090) | Qwen3.6-27B Q4_K_M, 128K | Qwen3-Coder-Next 80B-A3B, 256K | gpt-oss-20b | **[D]** |
| K3 | 32 GB GPU, 128 GB RAM (RTX 5090) | Qwen3.6-27B Q6_K, 128K | gpt-oss-120b | gpt-oss-20b | **[D]** |
| K4 | 96 GB GPU (RTX PRO 6000), 256 GB+ RAM | Qwen3.6-27B Q8_0, 256K × 2 eşzamanlı | Qwen3-Coder-Next 80B-A3B, 256K | gpt-oss-120b | **[D]** |

Bütün katmanlarda KV önbelleği `q8_0`'dır. K4 dışındaki katmanlarda aynı anda tek sohbet modeli yüklüdür (`modelsMax` 1);
K4'te iki model aynı anda yüklü kalır.

**K1.5 — efor başına model (RTX 4000 Ada, 20 GB):**

| Efor | Model | Boyut | GPU'ya sığar mı | Neden |
|------|-------|-------|-----------------|-------|
| hızlı | Qwen3.5-9B Q4_K_M, 64K | 5.7 GB | Tamamen | Saniyeler içinde yanıt; soru-cevap, küçük düzeltme. Model değişimi birkaç saniye. |
| normal | Qwen3.6-35B-A3B UD-Q4_K_M, 128K | 22 GB | ~3 GB RAM'de | Bu PC'de akıcı çalıştığı görüldü; görsel girdi. Açılışta yüklü olan budur. |
| yüksek | **Qwen4-35B-A3B** UD-Q4_K_M, 128K | 35 GB (2 parça) | ~15–19 GB RAM'de | En yeni Qwen; zor hata ve tasarım. Görsel girdi. |
| derin | Qwen3.6-27B Q4_K_M (yoğun), 128K | 17 GB | Neredeyse | Uzun ajan döngüsünde en güvenilir (§1); saatler süren iş. |

Hepsi model seçicide (web sohbet, `yonga ui`, `yonga --model`, `/model`) elle de seçilebilir: seçilen model önce
denenir, eforun düşünme ve zaman aşımı ayarları yine eforun profilinden gelir.

- **Ana — 35B-A3B MoE.** Her token yalnızca ~3B parametre kullanır. 22 GB'lık dosya GPU'ya tam sığmaz; uzmanların bir
  kısmı RAM'de kalır (`--fit` bunu kendisi ayarlar). Buna rağmen hızlıdır ve görsel girdi alır (datasheet sayfası).
- **Derin — yoğun 27B.** Gömülü kapalı döngü çalışmasında yoğun 27B, 35B-A3B'den belirgin biçimde iyiydi (§1).
  35B-A3B'nin çok uzun yonga oturumlarında aynı araç çağrısını tekrarlama eğilimi raporlanmıştır. Uzun işler derin
  eforla bu modele gider.
- **Yedek — gpt-oss-20b.** Farklı aile ve şablon; Qwen tarafında bir şablon/ayrıştırıcı sorunu çıkarsa devreye girer.
- **Yüksek — Qwen4-35B-A3B.** Aralık 2026'da çıkan ilk Qwen4 açık ağırlığı (Apache-2.0). 35B toplam / 3B etkin MoE,
  ayrıca 20B parametrelik n-gram gömme tablosu ("Engram") taşır; bu yüzden Q4 dosyası 35 GB'tır. Yerel bağlam 1M token,
  görsel girdi var. Üretici DeepSWE 61.8 ve Terminal-Bench 4.1 21.2 bildiriyor; SWE-bench Verified ve Qwen3.6 ile
  doğrudan kıyas yayımlanmadı **[D]**. Bu yüzden normal efor şimdilik kanıtlanmış 3.6'da kalır; Qwen4 hedef PC'de
  ölçüldükten sonra ana role alınabilir (kataloğun `alternatifler` alanı).
  - llama.cpp desteği 3 Aralık'ta eklendi (mimari adı `qwen4exp`, PR #33626). Paketteki **b13007** bu modeli yükleyip
    doğru yanıt verdi (geliştirici dizüstü, yalnızca CPU, 11 Aralık 2026). GPU'da ve uzun bağlamda hedef PC'de
    denenmedi; çıktı bozulursa motor **b13111+** ile güncellenir (qwen4exp düzeltmesi).
  - Hugging Face deposundaki `Engram/` ve `MTP/` klasörleri isteğe bağlıdır; kurulum yalnızca `UD-Q4_K_M`'nin iki
    parçasını ve `mmproj-F16.gguf`'u kullanır.
- **Efor değiştirmek model değiştirebilir.** Aynı anda tek sohbet modeli yüklü kalır (`modelsMax` 1); başka eforun
  modeli istenince önceki boşaltılır (9B birkaç saniye, 27B/35B 30–90 sn). Gateway bu sırada istekleri kuyrukta
  bekletir; derin iş sürerken gelen sohbet isteği iş bitene kadar bekler. Sık efor değiştiriliyorsa hızlı ve yüksek
  eforun kendi modeli `yerel-ayar.json` ile kapatılabilir ([MODEL-AYARI.md §5](MODEL-AYARI.md#5-bu-pcde-rol-başına-model-seçimi)).
- **RAM.** Qwen4 yüklüyken ~19 GB RAM'de kalır; işletim sistemi, Gateway ve embedding ile birlikte **48 GB+ RAM**
  önerilir. 32 GB'lık PC'de yüksek eforun modeli ana'ya çevrilir.
- **Alternatifler** (kataloğun `alternatifler` alanı):
  - Derin rolde Qwen3-Coder-Next. 64 GB+ RAM ister; ayrı model paketiyle gelir.
  - Ana rolde de 27B. Kalite için; dosyaları zaten kuruludur, `yerel-ayar.json` ile seçilir
    ([MODEL-AYARI.md §5](MODEL-AYARI.md#5-bu-pcde-rol-başına-model-seçimi)).

**Kesin olmayanlar:**

- 35B-A3B dosyasının tam boyutu ve SHA-256'sı katalogda yaklaşık/boştur; model paketi üretilirken dosyadan hesaplanır.
  Qwen4 dosyalarının boyutu ve SHA-256'sı Hugging Face'ten alınıp kataloğa yazıldı (paket üretimi ve kurulum denetler).
- Qwen4'ün örnekleme ayarı üreticinin düşünme kipi önerisidir (temp 1.0, top-p 0.95, top-k 20, presence 0); kodlama
  için ayrı bir öneri yayımlanmadı **[D]**.
- Kaynaklar: [Qwen/Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B),
  [unsloth/Qwen4-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF),
  [llama.cpp PR #33626](https://github.com/ggml-org/llama.cpp/pull/33626).
- K1.5'in bağlam, `fit` payı ve hız değerleri hedef PC'de `yonga-olcum` ile ölçülmedi. Ölçüm sırası:
  [MODEL-AYARI.md §7](MODEL-AYARI.md#7-rtx-4000-ada-için-deney-sırası).

### 2.2 Veri merkezi seçenekleri (çok GPU'lu sunucu bütçesi olursa)

Donanım FLOPS'a göre değil **bozulma yoluna** göre seçilir: bir GPU kaybedildiğinde hangi modele düşüleceği, kalite tavanı
kadar önemlidir. Sıralama: **8×B200 en geniş marj** (fazladan 312 GB, GPU kaybında aynı aileyi sürdürür) → 8×H200 (aynı
birincil, bozulmuş modda bir alt sınıfa düşer) → 8×H100 / RTX PRO 6000 (frontier sınıfını resmî olarak taşımaz).

| Donanım (toplam bellek) | Ajan birincil | Yedek ajan (farklı aile) | Bir GPU kaybında | Notlar |
|-------------------------|---------------|--------------------------|------------------|--------|
| **8×B200** (1.440 GB) — önerilen | GLM-5.3 FP8, vLLM TP8, FP8 KV, 1M bağlam | DeepSeek V4.1-Flash-1017; motor desteği doğrulanmazsa V4-Pro-0813 | GLM-5.3 NVFP4 TP4 (465 / 720 GB) **[çıkarım]** | NVFP4 yeniden paketleri ek lisans taşır (§3); V4.1-Flash boyutu **[D]** |
| **8×H200** (1.128 GB) | GLM-5.3 FP8, vLLM TP8 (resmî tek düğüm) | DeepSeek V4-Pro-0813 (Dynamo'da 1M bağlamla doğrulanmış) | GLM-5.3-Flash FP8 TP4 (≈330 / 564 GB) | NVFP4 yok; iki büyük aile aynı anda sığmaz |
| **8×H100** (640 GB) | GLM-5.3-Flash FP8 (MIT), TP8 | DeepSeek V4-Flash-0731, soğuk geçiş | DeepSeek V4-Flash TP4 | GLM-5.3 ve V4-Pro sığmaz |
| **8×RTX PRO 6000** (768 GB) | Burn-in geçerse GLM-5.3 NVFP4 TP8; geçmezse GLM-5.3-Flash TP4 **ve** DeepSeek V4-Flash-0731 TP4 eşzamanlı | İkili kurulumda yedek sürekli açık | Kalan 4 GPU'da tek aile | SM120'de NVFP4 **[D]**; NVLink yok; doğrulanmış tek büyük tarif DS V4-Flash TP8+EP |
| **4×RTX PRO 6000** (384 GB) | GLM-5.3-Flash NVFP4 (204 GB) TP4 **[D]** | DeepSeek V4-Flash-0731, soğuk geçiş | Qwen3.8-27B / Qwen3.6-27B tek GPU | Frontier sınıfı yok |
| Tek GPU 80–96 GB | Qwen3.8-27B BF16 / Qwen3-Coder-Next | gpt-oss-120b | — | Acil durum donanımı |
| Tek GPU 24–32 GB | Qwen3.6-27B Q4_K_M (~17 GB) | Devstral Small 2 / gpt-oss-20b | — | Acil durum donanımı |

**Önerilen fiziksel düzen:** 1 büyük düğüm + 1 **yardımcı düğüm** (2–3×RTX PRO 6000 sınıfı; sohbet, hızlı, otomatik tamamlama,
embedding, reranker ve OCR; büyük düğüm çöktüğünde acil ajan donanımı) + **aynı SKU'dan soğuk yedek GPU'lar**. Bütçe yoksa
bu roller büyük düğümden 1–2 GPU ayrılarak karşılanabilir, ama bu 8×H200'de GLM-5.3 FP8'i imkânsız kılar. Tüm büyük modeller
seyrek dikkat kullandığı için 128K bağlamda KV önbelleği küçüktür; asıl kısıt ağırlık boyutudur.

## 3. Lisans durumu

| Durum | Modeller |
|-------|----------|
| **Temiz (MIT / Apache-2.0)** | GLM-5.2, GLM-5.3-Flash, GLM-4.7-Flash, DeepSeek V4 ailesi, MiMo-V2.6-Pro, tüm Qwen3.6, Qwen3.8-27B, Qwen3-Coder, Qwen3-Embedding/Reranker, gpt-oss, Devstral Small 2, Mistral Small 4, Gemma 4 (artık Apache-2.0), bge-m3, Docling, PaddleOCR-VL |
| **Özel; kurum içi kullanım serbest ama yazılı hukuk onayı gerekli** | GLM-5.3 ("GLM-5.3 License": MIT benzeri; tek ek şart, 10 milyar $ üstü gelirle model barındırma hizmeti satanlar için güvenlik incelemesi), Kimi K3 (kurum içi muaf) |
| **Hukuki inceleme gerekli** | NVIDIA Open Model Agreement (NVFP4 yeniden paketleri), OpenMDW-1.1 (Nemotron 3.5, Laguna), MinerU (Apache tabanlı + ek şartlar) |
| **Elendi** | MiniMax M3 (ticari olmayan kullanım izni; ticari kullanım için atıf + bildirim/izin; askeri kullanım yasak), Devstral 2 (gelir sınırlı "modified MIT"), Qwen3.8-Flash-Next ve Qwen3.8-2.4T (Qwen Community/özel lisans), Codestral, jina embedding/reranker (ticari değil), marker (GPL kodu + OpenRAIL ağırlıklar) |

**Lisans aile bazında değil checkpoint bazında değerlendirilir.** GLM-5.2 MIT iken GLM-5.3 özel lisanslıdır; aynı ağırlığın
NVFP4 yeniden paketi ise üstüne NVIDIA'nın lisansını ekler. Bu yüzden her checkpoint'in `LICENSE` dosyası **revision hash'iyle
birlikte** arşivlenir ve hukuk onayı o hash'e bağlanır. Qwen2.5-Coder'da lisans boyuta göre değişebilir: 7B ve 1.5B Apache-2.0,
diğer boyutlar (ör. 3B) ayrıca kontrol edilmeli **[D]**. Arşivde MiniMax, Codestral ya da NC lisanslı hiçbir artefakt bulunmamalı.

Kimi K3/K3.1 Pro en güçlü açık modeldir (TB 4.0 ≈ 67.2) ama 2.8T parametredir (~1.56 TB); 8×B300 veya 32×H200 ister — önerilen
donanımların hiçbirine sığmaz.

## 4. Çıkarım motorları

**PC sınıfında (kurulumun kullandığı) motor llama.cpp'dir.** Sürüm b13007, Windows CUDA 12.4 derlemesi; motor paketiyle
gelir ve denetleyicinin yönetimindedir.

| Süreç | Port | İçerik |
|-------|-----:|--------|
| Router | 8800 | Sohbet modelleri ana/derin/yedek; istek gelince yükler/boşaltır. Ayarlar `--models-preset` INI'sinde |
| Embedding | 8801 | Ayrı küçük süreç |
| Rerank | 8802 | Ayrı küçük süreç |

Neden llama.cpp:

- Windows'ta yerel, tek ikili dosya; Docker ve WSL gerekmez.
- MoE uzmanlarını RAM'e taşıyabildiği için büyük modelleri tek GPU'da çalıştırabilir.

Sürüm dondurulur; router ön ayar biçimi llama.cpp'de "henüz kararlı değil" olarak işaretlidir. Ayarlar:
[MODEL-AYARI.md](MODEL-AYARI.md).

Aşağıdaki tablo çok GPU'lu veri merkezi kurulumu içindir:

| Rol | Motor | Neden |
|-----|-------|-------|
| Birincil | **vLLM**, Docker imajı sabit sürüm | En geniş model desteği, tool-call ayrıştırıcıları, sürekli toplu işleme |
| Sıcak yedek | **SGLang** | Aynı modelleri farklı kod tabanıyla çalıştırır (`--tool-call-parser` karşılıkları mevcut) |
| Acil durum | **llama.cpp** (`llama-server --jinja`) + küçük model GGUF | Tek ikili dosya, Windows/Linux, CPU'ya taşma; şablon GGUF içinde taşınır. **Not:** DeepSeek V4, GLM-5.3, MiniMax M3 için upstream desteği yok → yalnızca Qwen/gpt-oss ile |

**İşletim sistemi:** GPU düğümleri **Ubuntu LTS + Docker**. Veri merkezi GPU'ları WSL2'de çalışmaz (WDDM gerektirir);
CUDA forward-compat yalnızca Linux'ta.

**vLLM ayrıştırıcı bayrakları (doğrulanmalı):**

| Model | Bayraklar | Min. vLLM |
|-------|-----------|-----------|
| GLM-5.x | `--tool-call-parser glm47 --reasoning-parser glm47` (reasoning için `glm45` diyen kaynak da var **[D]**) | 0.24 |
| DeepSeek V4 | `--tokenizer-mode deepseek_v4 --tool-call-parser deepseek_v4 --reasoning-parser deepseek_v4` | 0.25 |
| Qwen3.6 / 3.8 | `--tool-call-parser qwen3_coder --reasoning-parser qwen3` | 0.17 |
| gpt-oss | `--tool-call-parser openai --reasoning-parser openai_gptoss` (yalnızca `tool_choice=auto`) | — |
| Devstral Small 2 | `--tool-call-parser mistral` (`mistral_common` ≥ 1.8.6) | — |

**Bilinen riskler:** DeepSeek'in kendi XML araç formatında (DSML) vLLM ayrıştırıcı hataları; Qwen3-Coder'da araç çağrısının
düz metinde kalması (#22975); gpt-oss'ta HarmonyError; Kimi K3'te SGLang akış hataları; prefix caching ile CPU RAM büyümesi
(#28726). vLLM neredeyse her sürümde uyumsuz değişiklik yapıyor (v0.34: yalnızca CUDA 13.0 / R580+ sürücü) → **sürüm dondurulur**.
Ajan istemcisi (Faz 2), düşünen modellerde önceki turun `reasoning_content` alanını geri göndermeyi doğru yapmalı; her
(motor, sürüm, checkpoint, şablon) dörtlüsü akış dahil tool-call duman testiyle doğrulanır.

**Gateway:** raporda LiteLLM + nginx önerilir. Bu projede bu işi kendi Gateway'imiz yapar (profil zinciri, sağlık kontrolü,
yedeğe geçiş, IP izin listesi, denetim kaydı) → ek bağımlılık yok. nginx/HAProxy yalnızca TLS veya ikinci Gateway önünde
yük dengeleme gerekirse eklenir.

**Çevrimdışı ayarlar:** `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, `VLLM_NO_USAGE_STATS=1`, `DO_NOT_TRACK=1`,
`VLLM_HAS_FLASHINFER_CUBIN=1`, gpt-oss için `TIKTOKEN_ENCODINGS_BASE` (tiktoken dosyaları yerelde). `torch.compile`/FlashInfer
önbellekleri aynı donanımda ısıtılıp kopyalanır. Kabul testi Docker `--network none` ile yapılır. Güvenlik duvarında DROP yerine
REJECT (DROP her engellenen çağrıda ~10 sn takılmaya yol açar). `trust_remote_code` kullanılmaz; yalnızca safetensors.

### 4.1 Geliştirici dizüstünde deneme (8 GB GPU) — yalnızca hat testi

Üretim modelleri sığmadığında tüm hattı (Gateway profilleri, RAG, ajan araçları) gerçek modellerle denemek için.
**Kalite ölçümü değildir:** 9B model teknik ayrıntıda yanılır (ör. STM32F4 BRR'yi kaynaksız "23" verdi; RAG ile doğru yanıtladı)
ve araç çıktısını özetlerken sayıları/kategorileri karıştırabilir. Denendi: 5 Aralık 2026, RTX 4060 Laptop 8 GB, 16 GB RAM, Windows 11.

| Rol (Gateway profili) | Dosya | Çalışma |
|-----------------------|-------|---------|
| sohbet / ajan / hizli | `unsloth/Qwen3.5-9B-GGUF` → `Qwen3.5-9B-Q4_K_M.gguf` (5.7 GB) + `mmproj-F16.gguf` (0.9 GB) | GPU, `-ngl 99 -c 32768 -np 1 -fa on`, KV `q8_0` |
| embedding | `Qwen/Qwen3-Embedding-0.6B-GGUF` → `Qwen3-Embedding-0.6B-Q8_0.gguf` (1024 boyut) | CPU, `--embedding --pooling last` |
| rerank | `ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF` → `qwen3-reranker-0.6b-q8_0.gguf` | CPU, `--reranking` |

- **Motor:** llama.cpp `b13007`, `win-cuda-12.4-x64` + `cudart` aynı klasörde. Sürücü CUDA 13.3'ü desteklediği için 13.5
  derlemesi seçilmedi. Hepsi `--host 127.0.0.1`, ayrı portlarda (8800/8801/8802); Gateway'de üç model sunucusu, beş zincir.
- **Düşünme:** Qwen3.5-9B şablonunda varsayılan kapalı, ama llama-server (`--reasoning auto`) açıyor ve model çok uzun
  düşünüyor ("2+2" için 600+ token). Tek sunucu üç profile hizmet ettiği için `--reasoning-budget 1024` verildi. Üretimde
  `hizli` profilinin düşünmesi sunucu tarafında kapatılır.
- **Ölçüm:** üretim ~41 tok/s, istem işleme ~1300 tok/s; düşünmeli sohbet yanıtı 25–30 sn, araç çağrısı ~4 sn, RAG araması
  (anahtar kelime + vektör + rerank) 0.3–0.8 sn; ajan turu (cppcheck MISRA + QEMU) 55 sn. GPU belleği 7.8 / 8.2 GB.
- **Görsel girdi** yalnızca `/v1` ucuyla (OpenAI biçimi `image_url`) kullanılabilir; web arayüzü ve doküman hattı henüz görsel
  göndermiyor. Gerekmiyorsa `--mmproj` verilmez (~0.9 GB GPU belleği boşalır).
- Türkçe metni Git Bash'teki `curl -d` ile göndermeyin (konsol kod sayfası UTF-8 değil → llama-server 400 döner); JSON'u
  dosyadan ya da Node ile gönderin.

## 5. Birden fazla PC / çok kullanıcı

- **Tek modeli birden fazla PC'ye bölmek mümkün ama önerilmez.** Sıradan Ethernet'te katman bölme (pipeline parallel) yalnızca
  sığdırır, hızlandırmaz: llama.cpp RPC ile 72B Q4, 10GbE üzerinde 11.1 → 5.9 tok/s (%−47). Tensor parallel makineler arası
  RDMA/InfiniBand ister. llama.cpp RPC kendi belgesinde "kavram kanıtı, güvensiz ve kırılgan" olarak tanımlanır.
- **Alternatif:** tek makinede büyük sistem RAM'i + MoE uzmanlarını RAM'e taşıma (2×RTX PRO 6000 + EPYC + 768 GB DDR5 ile
  1T parametreli MoE ≈ 18–21 tok/s **[D]**) — her TCP kümesinden hızlı ve bakımı basit.
- **Çok kullanıcı:** motorlar istekleri sürekli toplu işler (vLLM `--max-num-seqs`, llama.cpp `-np`). Sınır KV önbellek belleğidir.
  Daha fazla kullanıcı için **bağımsız kopyalar** çalıştırılır ve Gateway zincirine eklenir.

## 6. Gömülü C++ uzmanlığı nasıl sağlanır

1. **Araç geri beslemesi en büyük etkiye sahip:** derleyici hatalarının modele geri verilmesi sözdizimi hatalarını tek turda
   %34.1'den %3.2'ye indirdi. Simülasyonda (Renode/QEMU) etkileşimli çalışma zamanı testi geçme oranını %79.9'dan %89.1'e
   çıkardı (model başına +4.9 ile +14.7 puan); yalnızca pasif gözlem +0.9 puan. Hafif bir model zengin bir kapalı döngüyle,
   döngüsüz frontier modele çok daha düşük maliyetle yaklaşır → bütçenin bir kısmı GPU yerine simülasyon/test altyapısına ayrılmalı.
2. **Bilinen hata türleri:** uydurma register/HAL API'leri (ESP32 vakalarının ~%42'sinde sürüm uyumsuz API), ters pin
   polaritesi/eşik mantığı, yanlış register/bit maskesi, DMA, ISR eşzamanlılığı. LLM çıktısı MISRA'ya güvenilir biçimde uymaz.
3. **Karşı önlemler:** register bilgisi ezberden değil **SVD'den üretilmiş header'lardan veya bir araçtan**
   (`svd_lookup(peripheral, register)`) alınır; derleyici bu header'larla kodu kabul etmezse cevap geçersizdir. SVD + vendor
   header birincil gerçek kaynak, datasheet PDF'i ikincil açıklama kaynağıdır (SVD'ler de hatalı olabilir; çelişkide üç kaynak
   yan yana gösterilir). Çapraz derleme + clang-tidy + cppcheck (MISRA eklentisi) + host birim testleri + Renode/QEMU zorunlu
   döngüde; sistem istemine gömülü kurallar.
4. **İnce ayar şimdilik yapılmaz.** Büyük MoE modellerde fayda kanıtı yok; MoE için QLoRA önerilmiyor, MoE LoRA adaptörlerinin
   vLLM'de yüklenememesi ve LoRA sonrası çok turlu araç çağırmanın bozulması raporlanmış. Önce iç değerlendirme kazanç gösterirse.

## 7. Yedeklilik ve uzun vadeli bakım

- **Arıza beklentisi:** Llama 3 eğitiminde 16 bin H100'de 54 günde 419 kesinti; %30 arızalı GPU, %17 HBM bellek. Kaba çıkarım:
  tam yükte GPU başına yılda ~%6 arıza olayı → **aynı SKU'dan en az 1–2 soğuk yedek GPU**, sunucu başına yedek PSU/fan.
- **Sürücü ömrü:** NVIDIA uzun destekli dallar (LTSB) 3 yıl, üretim dalları 1 yıl destek alır (R580 LTSB bitişi Haziran 2028 **[D]**).
  Yeni nesil yedek GPU yeni CUDA/çatı sürümü ister → yedekler aynı SKU olmalı ve tüm platform ("sürücü + CUDA + imaj + model")
  tek bir dondurulmuş sürüm olarak arşivlenmeli.
- **Arşiv ortamı:** güç verilmeden saklanan SSD'ler veri kaybeder (JEDEC: kurumsal ~3 ay @40°C, istemci ~1 yıl @30°C).
  Soğuk arşiv **HDD veya LTO**, en az iki kopya, SHA256 manifesti, 5 yılda bir ortam yenileme. Çalışan depolamada ZFS benzeri
  sağlama toplamlı dosya sistemi.
- **Model başına arşivlenecekler:** safetensors ağırlıklar, `config.json`, tokenizer dosyaları, `chat_template` (jinja),
  `generation_config.json`, özel token listesi, motor sürümü + çalıştırma komutu + ayrıştırıcı bayrakları, GGUF varyantı,
  kuantizasyon bilgisi, SHA256.
- **Yazılım:** Docker imajları (`docker save`), pip wheelhouse, npm önbelleği, apt aynası (aptly snapshot), NVIDIA sürücü +
  container toolkit paketleri, "altın imaj" ve geri yükleme prosedürü.

## 8. İnternet kesilmeden önce kontrol listesi

Özet liste aşağıda. Kabul ölçütleriyle birlikte **24 adımlık ayrıntılı liste** raporun "Kesintiden önce 24 adımlık kontrol
listesi" bölümündedir (lisans envanteri, GGUF + llama.cpp commit'i, imzalı SHA256SUMS, `platform-2026.12` dondurma, gelecek GPU
arşivi, gömülü araç zinciri, 72 saatlik soak testi, GPU çıkarma tatbikatı, chrony/PKI, DCGM izleme, ikinci kişiyle DR denemesi).

- [ ] Lisans envanteri: her checkpoint'in `LICENSE` dosyası revision hash'iyle; GLM-5.3 ve diğer özel lisanslar için yazılı hukuk onayı.
- [ ] Donanım kesinleşti; büyük düğümde GLM-5.3 (veya katmanına uygun model) gerçek bağlam uzunluğunda yük testi geçti.
- [ ] 30–50 görevlik **iç gömülü C++ değerlendirme seti** hazır (register sürücüsü, RTOS, iç depolardan hata→yama, enjekte
      edilmiş hatalar, mimari soruları, port etme); otomatik puanlama: çapraz derleme → host testleri → Renode/QEMU → statik analiz.
- [ ] Tüm aday modeller bu setle **kendi donanımında** ölçüldü; araç çağırma regresyon testi (`bfcl-eval`, sürüm sabit) geçti.
- [ ] Seçilen + soğuk yedek modellerin tüm dosyaları (§7) iki ayrı ortamda, SHA256 ile.
- [ ] vLLM, SGLang imajları ve llama.cpp ikilileri; `--network none` kabul testi geçti; önbellekler ısıtıldı.
- [ ] NVIDIA sürücü, CUDA, container toolkit, işletim sistemi paket aynası.
- [ ] Yedek GPU/PSU/fan/disk stokta.
- [ ] Bu depo + `node_modules` + Node 24.11 kurulum dosyası; `npm run build` çevrimdışı doğrulandı.
- [ ] Referans dokümanlar: datasheet'ler, referans kılavuzlar, CMSIS-SVD paketleri, cppreference çevrimdışı arşivi, AUTOSAR C++14.
- [ ] Gateway zincirleri kuruldu; her sunucu tek tek kapatılarak yedeğe geçiş denendi.
- [ ] Bakım kılavuzu (runbook) basılı ve dijital kopya.

## 9. Açık belirsizlikler

- C/C++'a özel ayrı skor yayımlanmış büyük model yok (2026'da üreticiler SWE-bench Verified, BFCL, tau2 bildirmeyi bıraktı).
- Bağımsız Artificial Analysis rakamları ikincil bir siteden (7 Kas 2026) alındı.
- GLM-5.3 FP8, DeepSeek V4-Flash/V4.1-Flash ve MiMo FP8 dosya boyutları doğrulanmadı.
- vLLM ayrıştırıcı hatalarının güncel düzeltme durumu doğrulanmadı.
- SM120 (RTX PRO 6000) üzerinde NVFP4 desteği doğrulanmadı.
- Qwen3.8-27B için resmî GGUF boyutları ve llama.cpp tool-call davranışı doğrulanmadı.
- GLM-5.2'nin resmî FP8 deposu doğrulanmadı.
- SVD'den üretilen header'ların register halüsinasyonunu ne kadar azalttığını ölçen yayımlanmış çalışma yok (çıkarım).

## 10. Görsel üretimi (metinden görsel)

Sohbetteki **Görsel** kipi, tarifinden görsel üretir. Dil modeliyle aynı GPU'yu paylaşır; ayrı bir sunucu gerekmez.

| | |
|---|---|
| Model | **Z-Image Turbo** (6B, damıtılmış: 8 adımda sonuç), GGUF Q4_K — 3,9 GB |
| Metin kodlayıcı | Qwen3-4B-Instruct-2507 Q4_K_M — 2,5 GB |
| Görüntü çözücü (VAE) | FLUX.1-schnell `ae.safetensors` — 0,3 GB |
| Lisans | Üçü de Apache-2.0 |
| Motor | stable-diffusion.cpp `master-1278-f5917dd`, Vulkan derlemesi (MIT). Motor paketinde `motor\<sürüm>\gorsel\sd-cli.exe` |
| Model klasörü | `<model klasörü>\z-image-turbo-q4k\` (üç dosya; katalogda SHA-256 ile) |

**Ölçüm (RTX 4060 Laptop 8 GB, 16 GB RAM, 20.12.2026):** 1024×1024, 8 adım, model yükleme dahil **~65 sn**. Dil modeli
(Qwen3.5-9B) GPU'yu doldurduğu için üretim süresince boşaltılır ve hemen ardından yeniden yüklenir; o arada gelen sohbet
istekleri sırada bekler.

**Nasıl çalışır (Gateway):** her istek `sd-cli`'yi ayrı süreç olarak çalıştırır; aynı anda tek görsel üretilir.
GPU'da `gerekenVramMiB` (6500 MiB) kadar boş yer yoksa aynı bilgisayardaki router'ın kuyruğunda özel yer alınır,
çalışan istekler bitince modeller boşaltılır, görsel üretilir, modeller arka planda yeniden yüklenir. Bellek yetmezse
(OOM) kullanıcıya açık bir hata döner. 20 GB'lık RTX 4000 Ada'da da sohbet modeli `--fit` ile GPU'yu doldurduğu için
aynı yol izlenir (ölçülmedi).

**İstem:** kullanıcı Türkçe yazabilir. "İstemi iyileştir" açıksa dil modeli tarifi ayrıntılı bir İngilizce isteme
çevirir (Z-Image'ın metin kodlayıcısı İngilizcede daha iyi); kapalıysa tarif olduğu gibi gider. Kullanılan istem
yanıtta gösterilir.

**Neden bu model:** 8 GB kartta 1024×1024'ü bir dakikada üreten, ticari kullanıma açık (Apache-2.0) ve
stable-diffusion.cpp'nin desteklediği en güçlü seçenek. FLUX.1-schnell (12B, Apache-2.0) aynı kartta belirgin biçimde
yavaş ve daha çok bellek ister; FLUX.1-dev ve SDXL-Turbo'nun lisansları ticari kullanıma kapalıdır.

**Kapatma:** dosyalar yoksa görsel üretimi kendiliğinden kapalıdır (sohbet etkilenmez; düğme gerekçeyi gösterir).
Dosyalar varken kapatmak için `<kurulum>\sunucu\motor\yerel-ayar.json`'a `"gorselUretim": false` yazıp
`yonga-kurulum modeller-kur` çalıştırın. Çok kullanıcılı sunucuda, görsel üretiminin sohbet modelini bir dakika
boşaltması istenmiyorsa bu önerilir.
