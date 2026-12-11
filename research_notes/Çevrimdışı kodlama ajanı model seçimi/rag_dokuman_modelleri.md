# RAG ve doküman anlama için açık modeller ve araçlar (air-gapped gömülü C++ kodlama asistanı), Aralık 2026

Araştırma tarihi: 2026-12-02. Kapsam: embedding, reranker, PDF/OCR ayrıştırma, VLM, CMSIS-SVD ve ofis dosyası araçları, vektör veritabanı, C/C++ kod araması.

**Etiketler (her bulguda kullanıldı):**
- **[DOĞRULANDI]**: Bu oturumda birincil kaynaktan (model kartı, resmi repo) okundu.
- **[İKİNCİL]**: Bu oturumda okunan blog, aggregator veya arama özeti. Sayılar kaynaklar arasında tutarsız olabilir.
- **[ÖNCEKİ BİLGİ]**: Model eğitim bilgisinden geliyor (≤ Haziran 2026). URL kanonik kaynaktır ama bu oturumda açılmadı. Kurulumdan önce doğrulanmalı.

Proje bağlamı: Kurulumdan sonra internet hiç yok. Bakımı tek mühendis elle yapacak. Ekipte yüksek uç NVIDIA GPU sunucuları var. MIT/Apache tercih ediliyor; GPL/AGPL "dahili kullanım" notuyla işaretleniyor.

---

## 1. Embedding modelleri (doküman + kod, Türkçe + İngilizce)

### Takeaway
**Birincil öneri: Qwen3-Embedding-8B, ya da hız/VRAM önemliyse 4B.** Apache-2.0 lisanslı, 32K bağlam sunuyor, kodu da kapsıyor, MTEB English v2'de açık modeller arasında hâlâ ilk üçte. Tek model hem dokümanlara hem koda yettiği için tek kişilik bakım açısından en sade seçenek bu.
**Yedek: microsoft/harrier-oss-v1-0.6b.** MIT lisanslı, 32K bağlamlı, 1024 boyutlu. MTEB v2'de 69.0 alıyor ve kartında Türkçe listeleniyor; boyutuna göre çok güçlü bir metin modeli.
**Konservatif yedek: bge-m3.** MIT lisanslı; dense, sparse ve multi-vector çıktıları birlikte veriyor.
**Dışlananlar:** Kod için papr-embed-code-1 (Apache-2.0) ayrıca değerlendirilmeye değer. jina v3/v4/v5, jina-code ve SFR-Embedding-Code **ticari olmayan (NC)** lisanslı olduğu için dışarıda kalmalı. EmbeddingGemma Gemma Terms'e bağlı ve 2K bağlamla sınırlı.

### Cited Findings
**Liderlik tabloları (Kasım 2026):**
- MTEB English v2 **Retrieval** alt skoru (nDCG@10, 10 veri seti), sayfa 14 Kasım 2026'da güncellenmiş:
  - Yuan Embedding 2.0 En: 70.7 (açık ağırlık)
  - Ingot 8B R3: 70 (açık ağırlık işaretli değil)
  - **Qwen3-Embedding-8B: 69.4** (4096 boyut, 33K token)
  - Geevec 1.0: 68.8
  - **Qwen3-Embedding-4B: 68.5** (2560 boyut)
  - Seed1.5: 67.5
  - QZhou-Embedding: 67.1 (3584 boyut)
  - Jasper Token Compression 600M: 66.2
  - LGAI Embedding Preview: 66.2
  - Gemini Embedding 001: 64.4 (yalnızca API, 2K bağlam)

  Sayfa lisansları ve kod skorlarını vermiyor. [İKİNCİL] — [modelmenu.dev MTEB](https://modelmenu.dev/benchmarks/mteb)
- 14 Ekim 2026 anlık görüntüsüne göre MTEB English v2 genel ortalamasında açık ağırlıklı modellerin başında QZhou-Embedding (75.97) ve Qwen3-Embedding-8B (75.23) var; ikisi de Apache-2.0 olarak bildiriliyor. [İKİNCİL; arama özeti, sayfa açılmadı] — [getaight.ai (Kasım 2026)](https://getaight.ai/blog/best-embedding-models/), [presenc.ai](https://presenc.ai/research/best-open-weight-embedding-models-2026)
- MTEB **Multilingual** v2'de lider microsoft/harrier-oss-v1-27b (74.27, MIT); 5 Kasım 2026 itibarıyla da zirvede bildiriliyor. [İKİNCİL] — [getaight.ai](https://getaight.ai/blog/best-embedding-models/), [supermemory.ai](https://supermemory.ai/blog/best-open-source-embedding-models-benchmarked-and-ranked/)

**harrier-oss-v1 (Microsoft, Nisan 2026):**
- Üç boyut var: 270M, 0.6B ve 27B. Boyutlar sırasıyla 640, 1024 ve 5376; hepsi 32,768 token alıyor. MTEB v2 skorları 66.5, 69.0 ve 74.3. Mimari decoder-only; last-token pooling ve L2 normalizasyon kullanıyor. Lisans MIT. [DOĞRULANDI] — [HF: harrier-oss-v1-27b](https://huggingface.co/microsoft/harrier-oss-v1-27b), [HF: harrier-oss-v1-0.6b](https://huggingface.co/microsoft/harrier-oss-v1-0.6b)
- 0.6B kartı:
  - Lisans MIT, "qwen3" etiketi taşıyor, ancak base model açıkça yazılmamış.
  - Kartta 40'tan fazla dil sayılıyor ve **Türkçe listede var**; etiket "94 languages" diyor.
  - **Sorgulara tek cümlelik görev talimatı eklemek zorunlu**; eklenmezse performans düşüyor. Dokümanlar talimatsız gömülüyor.
  - Sentence-Transformers ile yükleniyor. Kartta kod retrieval skoru ve vLLM notu yok.

  [DOĞRULANDI] — [HF: harrier-oss-v1-0.6b](https://huggingface.co/microsoft/harrier-oss-v1-0.6b)
- Microsoft Labs 94 dil diyor, LiteRT dönüşüm sayfası "100+" diyor; yani dil sayısı kaynaklar arasında tutarsız. [İKİNCİL] — [Microsoft Labs](https://labs.ai.azure.com/projects/harrier-oss-v1/), [Bing blog, Nisan 2026](https://blogs.bing.com/search/April-2026/Microsoft-Open-Sources-Industry-Leading-Embedding-Model), [litert-community](https://huggingface.co/litert-community/harrier-oss-v1-0.6b)

**Qwen3-Embedding (Haziran 2025):**
- 0.6B, 4B ve 8B boyutları var; lisans Apache-2.0, bağlam 32K. MRL ile boyut seçilebiliyor (8B'de 4096'ya kadar). Talimat duyarlı (instruction-aware) ve programlama dilleri dahil 100'den fazla dili destekliyor. Kartta MMTEB 70.58 ve MTEB-Code ≈80.7 (8B) yazıyor. [ÖNCEKİ BİLGİ] — [HF: Qwen3-Embedding-8B](https://huggingface.co/Qwen/Qwen3-Embedding-8B)

**Diğer adaylar:**
- **bge-m3:** MIT, 568M (XLM-R tabanlı), 8192 token. Dense, sparse ve ColBERT çıktılarını tek modelde veriyor; 100'den fazla dil. [ÖNCEKİ BİLGİ] — [HF: BAAI/bge-m3](https://huggingface.co/BAAI/bge-m3)
- **Snowflake arctic-embed-l-v2.0:** Apache-2.0, yaklaşık 568M, çok dilli, 8192 token. [ÖNCEKİ BİLGİ] — [HF: Snowflake/snowflake-arctic-embed-l-v2.0](https://huggingface.co/Snowflake/snowflake-arctic-embed-l-v2.0)
- **nomic-embed-text-v2-moe:** Apache-2.0 ve çok dilli, ancak bağlamı yalnızca 512 token, yani uzun tablolar için kısa. **nomic-embed-code** 7B ve Apache-2.0. [ÖNCEKİ BİLGİ] — [HF: nomic-ai](https://huggingface.co/nomic-ai)
- **jina-embeddings-v5-text:**
  - small modelin lisansı **CC-BY-NC-4.0** (ticari olmayan); Qwen3-0.6B-Base tabanlı.
  - nano model EuroBERT-210m tabanlı; lisans metni arama snippet'inde kesik çıktı.

  [İKİNCİL] — [jina.ai v5-text-small](https://jina.ai/en-US/models/jina-embeddings-v5-text-small/), [HF v5-text-nano](https://huggingface.co/jinaai/jina-embeddings-v5-text-nano), [arXiv 2602.15547](https://arxiv.org/abs/2602.15547)
- **jina-embeddings-v3, v4 ve jina-code-embeddings:** CC-BY-NC-4.0. v4 ayrıca Qwen2.5-VL-3B tabanlı. [ÖNCEKİ BİLGİ] — [HF: jinaai](https://huggingface.co/jinaai)
- **EmbeddingGemma-300m:** MTEB Code v1'de 68.76 alıyor; 768 boyut, 2K bağlam; lisansı gated (Gemma). [İKİNCİL] — [xerj.org code embeddings 2026](https://xerj.org/compare/best-embedding-model-for-code-2026)
- **Gemma Terms of Use** (son değişiklik 1 Nisan 2026): "Model Derivatives" tanımı, Gemma'nın ara temsilleriyle distilasyonu ve sentetik veriyle eğitimi de kapsıyor. Gemma çıktıları ise türev sayılmıyor. [İKİNCİL; arama özeti] — [Gemma Terms](https://ai.google.dev/gemma/terms)

**Koda özel embedding'ler:**
- **papr-embed-code-1** (4B ve 0.6B, Apache-2.0). Satıcı dört MTEB kod tablosunun hepsinde (Code, CoIR, RTEB Code, CodeRAG) birinci olduğunu iddia ediyor. CoIR ortalaması 0.6B'de 77.19, 4B'de 80.13. [İKİNCİL, satıcı iddiası] — [papr.ai blog](https://www.papr.ai/blog/introducing-papr-embed-schema-native)
- Qdrant'ın bağımsız incelemesine göre:
  - papr-embed-code-1, Qwen3-Embedding'in kod retrieval üzerine ince ayarlanmış hâli.
  - Modelin CoIR eğitim verisinin büyük kısmıyla eğitildiği model kartında yazıyor; yani CoIR skoru kısmen in-domain.
  - Yine de görülmemiş kod üzerinde iki boyut da base modeli geçiyor.

  [İKİNCİL] — [Qdrant blog](https://qdrant.tech/blog/papr-embed-code/)
- Diğer kod modellerinin CoIR skorları:
  - SFR-Embedding-Code 2B: 67.4; lisans **CC BY-NC 4.0**.
  - jina-code-embeddings-0.5b: 73.94 (Jina'nın kendi tablosu).
  - CodeXEmbed 7B: 2024–25 döneminde CoIR SOTA'sıydı.

  [İKİNCİL] — [xerj.org](https://xerj.org/compare/best-embedding-model-for-code-2026), [CodeXEmbed arXiv](https://arxiv.org/pdf/2411.12644)

### Inferences
- **harrier lisans riski:** 27B ve 270M modellerinin boyutları (5376 ve 640), Gemma 3 27B ve Gemma 3 270M'in gizli katman boyutlarıyla birebir aynı. Bu yüzden bu iki modelin Gemma tabanlı olması kuvvetle muhtemel. Kartta MIT yazsa da Gemma Terms'in "Model Derivatives" maddesi uygulanabilir. 0.6B ise "qwen3" etiketi taşıyor ve 1024 boyutu Qwen3-0.6B ile uyumlu, dolayısıyla daha temiz görünüyor. **Doğrulanmamış çıkarım: 27B ve 270M'i kullanmadan önce config.json'daki `architectures` alanına bakın.**
- **Tek model stratejisi:** Qwen3-Embedding-8B hem doküman hem kod için yeterli. Tek model, tek indeks şeması, tek güncelleme döngüsü demek. BF16'da yaklaşık 16 GB VRAM gerekir (ÖNCEKİ BİLGİ'ye dayalı tahmin). MRL ile 1024 boyuta indirerek depolamayı 4 kat küçültmek mümkün.
- **Uzun bağlam gerekli:** Datasheet'lerde register tabloları uzun olabiliyor. Bu yüzden 32K bağlamlı modeller (Qwen3-Embedding, harrier) tercih edilmeli; EmbeddingGemma (2K) ve nomic v2 (512) parçalama stratejisini zorlar.
- **Türkçe kalitesi doğrulanmalı:** Türkçeye özgü MTEB alt skoru bulunamadı. Seçimden önce ekip içinden 50–100 sorguluk TR/EN bir değerlendirme seti hazırlanmalı (iç dokümanlar ve kodlama standardı).
- **Model değişimi yeniden indeksleme ister:** İndeks metadata'sına embedding modelinin adı, hash'i ve boyutu yazılmalı. Model değişince otomatik olarak yeniden indeksleme tetiklenmeli.
- **papr-embed-code-1:** Apache-2.0 olduğu için kod indeksi için ikinci aday olabilir. Ancak benchmark avantajı kısmen eğitim verisi örtüşmesinden geliyor; C/C++ üzerinde iç değerlendirme şart.

### Gaps
- Canlı HF MTEB leaderboard açılmadı. Skorlar Ekim–Kasım 2026 tarihli ikincil kaynaklardan.
- "Qwen3.5-Embedding" veya benzeri bir halef model ayrıca aranmadı; varlığı doğrulanamadı.
- Embedding modellerinin C/C++'a özgü kod retrieval skorları hiçbir kaynakta yok.
- harrier'ın kod performansı ve 0.6B'nin tam base modeli doğrulanamadı.
- EmbeddingGemma ve jina v5 nano için lisans metni doğrudan okunmadı.

---

## 2. Reranker'lar

### Takeaway
**Birincil öneri: Qwen3-Reranker-4B.** Apache-2.0 lisanslı ve 32K bağlamlı (bağlam bilgisi ÖNCEKİ BİLGİ'den). Düşük gecikme gerekiyorsa 0.6B kullanılabilir. Qwen3-Embedding ile aynı aileden olduğu için talimat formatı ve tokenizer ortak.
**Yedek: bge-reranker-v2-m3.** Apache-2.0, yaklaşık 568M, olgun ve her yerde destekleniyor. Ancak kod reranking'de belirgin şekilde zayıf.
**Alternatif: mxbai-rerank-large-v2** (Apache-2.0, ÖNCEKİ BİLGİ).
**Kaçınılacaklar:** jina-reranker-v3, Zerank 2 ve Contextual v2, çünkü lisansları ticari olmayan (NC).

### Cited Findings
- Qwen3-Reranker ile bge-reranker-v2-m3'ün ikisi de Apache-2.0. Kaynaklara göre birçok güçlü açık reranker ise **ticari olmayan lisanslı**: Zerank 2, Jina Reranker v3 ve Contextual v2. [İKİNCİL] — [futureagi.com 2026](https://futureagi.com/blog/best-rerankers-for-rag-2026/), [xerj.org rerankers 2026](https://xerj.org/compare/best-reranker-models-2026)
- **BEIR nDCG@10 skorları** kurulum farkı yüzünden kaynaktan kaynağa değişiyor. [İKİNCİL] — [xerj.org](https://xerj.org/compare/best-reranker-models-2026), [mixpeek](https://mixpeek.com/curated-lists/best-rerankers), [Querit-Reranker arXiv 2606.19037](https://arxiv.org/pdf/2606.19037)

  | Model | Ortak tablo | Ayrı makale |
  |---|---|---|
  | jina-reranker-v3 | 61.94 | – |
  | mxbai-rerank-large-v2 | 61.44 | – |
  | Qwen3-Reranker-4B | 61.16 | 59.92 |
  | Qwen3-Reranker-8B | – | 61.81 |
  | bge-reranker-v2-m3 | 51.8 / 55.48 / 56.51 (kaynağa göre) | 56.42 |

- Qwen3-Reranker 0.6B ile 8B arasında boyutlarda geliyor. bge-reranker-v2-m3 yaklaşık 0.6B ve bir kaynak onu "eskiyen bir baseline" olarak niteliyor. [İKİNCİL] — [futureagi.com](https://futureagi.com/blog/best-rerankers-for-rag-2026/)
- **Kod reranking (MTEB-Code), Qwen'in kendi tablosu:** [ÖNCEKİ BİLGİ] — [HF: Qwen3-Reranker-4B](https://huggingface.co/Qwen/Qwen3-Reranker-4B)

  | Model | MTEB-Code |
  |---|---|
  | Qwen3-Reranker-0.6B | ≈73.4 |
  | Qwen3-Reranker-4B | ≈81.2 |
  | Qwen3-Reranker-8B | ≈81.2 |
  | bge-reranker-v2-m3 | ≈41.4 |

- 2026'da yeni reranker makaleleri de çıktı: Querit-Reranker, Lychee-Reranker ve Yuanbao-Reranker (Kasım 2026). Lisansları ve ağırlık durumları incelenmedi. — [Querit](https://arxiv.org/pdf/2606.19037), [Lychee](https://arxiv.org/pdf/2606.22807), [Yuanbao](https://arxiv.org/pdf/2611.10405)

### Inferences
- **Kod sorgularında bge-reranker-v2-m3 yetersiz kalır.** C/C++ kod araması için Qwen3-Reranker 4B veya 0.6B tercih edilmeli. bge-reranker-v2-m3 yalnızca metin dokümanları için yedek olarak düşünülmeli.
- **Önerilen akış:** hibrit arama ile yaklaşık 50–100 aday toplanır, Qwen3-Reranker-4B ile sıralanır, ilk 5–10 sonuç LLM'e verilir. 4B reranker tek bir GPU'da embedding modeliyle birlikte rahatça sığar (tahmin).
- **Ölçüm farkları:** BEIR'deki 3–5 puanlık farklar kurulum farkına çok duyarlı. Asıl karar iç değerlendirme setiyle verilmeli.

### Gaps
- Qwen3-Reranker kart skorları bu oturumda yeniden doğrulanmadı.
- mxbai-rerank-v2'nin lisansı ve Türkçe performansı doğrulanmadı.
- 2026'da çıkan yeni Qwen tabanlı rerankerların (örneğin Qwen3.5 tabanlı) varlığı aranmadı.

---

## 3. Doküman ayrıştırma / OCR (teknik PDF, tablo, diyagram)

### Takeaway
**Birincil öneri: iki katmanlı bir pipeline.**
1. **Docling (MIT)** çatı görevi görür. PDF, DOCX, XLSX, PPTX ve HTML'i tek arayüzle okur, TableFormer ile tablo yapısını çıkarır ve offline model dizini desteği resmi olarak belgelenmiş.
2. **PaddleOCR-VL-1.6 (Apache-2.0, 0.9B)** zor sayfalar ve karmaşık tablolar için kullanılır. OmniDocBench v1.6'da yaklaşık 96.3 ile adlandırılan modeller arasında birinci.

**Yedekler:**
- **GLM-OCR (MIT, 0.9B):** 95.22 skorla en temiz lisanslı alternatif.
- **MinerU 4.x / MinerU2.5-Pro (95.75):** Lisansı AGPL'den Apache tabanlı özel bir lisansa geçti; ek koşulları var.

**Kaçınılacaklar:**
- marker ve Chandra: GPL kod ve OpenRAIL-M ağırlık kısıtları.
- Nougat: akademik makalelere odaklı; ağırlıkları NC (ÖNCEKİ BİLGİ).

### Cited Findings
**OmniDocBench v1.6 skorları:**

| Model | Skor | Not |
|---|---|---|
| PaddleOCR-VL-1.6 | 96.33 (arXiv) / 96.34 (Roboflow) | |
| MinerU2.5-Pro (1.2B) | 95.75 | |
| GLM-OCR (0.9B) | 95.22 | Lansmanda v1.5'te 94.62 ile birinciydi |
| MinerU-2.5 (eski) | 93.04 | |
| dots.ocr | 90.77 | |
| DeepSeek-OCR 2 | 90.25 | v1.5'te 91.09 |

[İKİNCİL; arXiv'deki tablo "resmi leaderboard'dan alıntı" diyor] — [PaddleOCR-VL-1.6 arXiv 2606.03264](https://arxiv.org/pdf/2606.03264), [Roboflow, 3 Ağustos 2026](https://roboflow.com/blog/best-open-source-ocr-models)

- Daha yeni girişler de var: OXR-1.0 (97.03), TeleOCR (96.91) ve OvisOCR2 (96.47). Bu skorlar resmi leaderboard'da doğrulanamadı. [İKİNCİL] — [Koncile](https://www.koncile.ai/en/ressources/10-open-source-ocr-tools-you-should-know-about), [Docsumo](https://www.docsumo.com/blog/best-ocr-models), [OvisOCR3 arXiv](https://arxiv.org/pdf/2610.33066)

**Model ayrıntıları:**
- **PaddleOCR-VL-1.6:** 0.9B, Apache-2.0. PP-DocLayoutV3 ile iki aşamalı çalışıyor. Tablo, formül, grafik ve okuma sırasını çıkarıyor; 109 dil destekliyor ve düşük hesaplama gücü istiyor. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)
- **GLM-OCR:** MIT lisanslı; içinde gelen PP-DocLayoutV3 Apache-2.0. Karmaşık tablo, formül, kod ve mühür için tasarlanmış. Tek replika ve tek eşzamanlılıkla PDF'te yaklaşık 1.86 sayfa/sn, görüntüde 0.67 görüntü/sn işliyor. **Yalnızca 8 dil** destekliyor ve self-hosting belgelenmiş. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)
- **MinerU2.5-Pro:** 1.2B. Lisansı "Apache-2.0 + ek şartlar": çevrimiçi hizmetler MinerU kullanımını belirtmek zorunda, belirli eşiklerin üstünde ticari lisans gerekebiliyor. Tabloları HTML, formülleri LaTeX olarak veriyor; çıktı Markdown ve JSON. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)
- **MinerU lisans metni:** README'de "MinerU Open Source License, based on Apache 2.0 with additional conditions" yazıyor. [DOĞRULANDI] — [GitHub: opendatalab/MinerU](https://github.com/opendatalab/MinerU)
  - 3.1.0 sürümüyle AGPLv3'ten bu lisansa geçildi. [İKİNCİL] — [trending mirror](https://trending8.vercel.app/repo/opendatalab/MinerU)
  - Ek koşullar aylık 100 milyonu aşan aktif kullanıcıya ya da aylık 20 milyon doları aşan gelire sahip şirketler için. Geçişin yaklaşık Haziran 2026'da olduğu söyleniyor. [İKİNCİL, tek kaynak] — [Qiita](https://qiita.com/kai_kou/items/5895061d4aed6d7b2864)
- **MinerU 4.x (güncel 4.3):** [DOĞRULANDI] — [GitHub: opendatalab/MinerU](https://github.com/opendatalab/MinerU)
  - Kalite katmanları flash, basic, standard ve advanced; motorlar ONNX, PyTorch, llama.cpp, vLLM, LMDeploy ve MLX.
  - Offline kurulum için `mineru-kit models download --tier <tier>` ve `mineru-kit models verify --tier <tier>` komutları var. basic yaklaşık 0.8 GB (ONNX), standard ve advanced yaklaşık 2 GB.
  - Native Windows destekleniyor. Windows'ta vLLM için WSL2 içinde `mineru[full]` kurmak gerekiyor.
  - `full` paketi Volta veya üstü bir NVIDIA GPU ile en az 8 GB VRAM, 16 GB bellek ve yaklaşık 5 GB ek disk istiyor.
- **dots.mocr:** Yaklaşık 3B, "MIT + ek şartlar". olmOCR-Bench'te 83.9 alıyor. **Grafik ve diyagramlardan SVG üretebiliyor**; 100'den fazla dil destekliyor. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)
- **Chandra OCR 2:** olmOCR-bench'te 85.8. Lisansı değiştirilmiş OpenRAIL-M, ticari kullanım kısıtlı. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)

**Docling offline kullanımı:** [DOĞRULANDI, resmi doküman arama özeti] — [Docling advanced options](https://docling-project.github.io/docling/usage/advanced_options/)
- Varsayılan modeller `docling-tools models download` ile indiriliyor. Hedef dizin `-o/--output-dir` ile seçiliyor; `--all`, `--asr` ve `download-hf-repo` seçenekleri de var.
- İndirilen dizin üç yoldan biriyle gösteriliyor: `artifacts_path` pipeline seçeneği, `--artifacts-path` CLI parametresi ya da `DOCLING_ARTIFACTS_PATH` ortam değişkeni.
- Varsayılan konumun `~/.cache/docling/models/` (yaklaşık 1.2 GB) olduğu söyleniyor. [İKİNCİL, doğrulanmadı] — [github.com/tatsath/docling](https://github.com/tatsath/docling)
- Docling'in `HF_HUB_OFFLINE`'ı desteklediğine dair resmi bir kaynak bulunamadı.

**Docling, marker ve diğerleri (önceki bilgi):**
- **Docling:** MIT lisanslı. Layout modeli (Heron) ve TableFormer kullanıyor; isteğe bağlı VLM pipeline'ında granite-docling-258M (Apache-2.0) var. EasyOCR, RapidOCR ve Tesseract OCR motorlarını destekliyor. [ÖNCEKİ BİLGİ] — [GitHub: docling-project/docling](https://github.com/docling-project/docling)
- **marker:** Kodu GPL-3.0. Ağırlıkları değiştirilmiş AI Pubs OpenRAIL-M lisanslı (gelir eşiği altındaki kullanıma serbest). [ÖNCEKİ BİLGİ] — [GitHub: datalab-to/marker](https://github.com/datalab-to/marker)
- **olmOCR 2:** Apache-2.0, 7B, Qwen2.5-VL tabanlı. Ağırlıklı olarak İngilizce metni doğrusallaştırmaya yönelik. [ÖNCEKİ BİLGİ] — [GitHub: allenai/olmocr](https://github.com/allenai/olmocr)
- **DeepSeek-OCR:** MIT, yaklaşık 3B. [ÖNCEKİ BİLGİ] — [GitHub: deepseek-ai/DeepSeek-OCR](https://github.com/deepseek-ai/DeepSeek-OCR)
- **Nougat:** Kod MIT, ağırlıklar CC-BY-NC. arXiv tarzı akademik makaleler için tasarlandı. [ÖNCEKİ BİLGİ] — [GitHub: facebookresearch/nougat](https://github.com/facebookresearch/nougat)

### Inferences
- **OmniDocBench gömülü dokümanlarını temsil etmiyor.** İçeriği ağırlıkla akademik makale, ders kitabı, rapor ve gazete. MCU datasheet ve reference manual'lardaki birleşik hücreli register tabloları, bit-field kutu diyagramları ve pin tabloları buna dahil değil. Bu yüzden 30–50 sayfalık bir iç test seti hazırlanmalı. Örneğin STM32, NXP ve TI reference manual'larından register tabloları, pinout ve elektriksel karakteristik tabloları seçilebilir; ardından Docling, PaddleOCR-VL ve GLM-OCR karşılaştırılmalı.
- **Dijital PDF'lerde OCR'a gerek yok.** Üretici datasheet'lerinin çoğunda metin katmanı var. Bu durumda Docling'in metin çıkarma ve TableFormer yolu OCR'sız çalışır ve hex adresleri, register adlarını **birebir** korur. VLM tabanlı OCR yalnızca taranmış veya bozuk sayfalara uygulanmalı, çünkü VLM-OCR'ın hex değerlerde halüsinasyon riski var. Register değerleri SVD ile çapraz doğrulanmalı (bkz. bölüm 5).
- **Tüm parser'lar ilk çalıştırmada model indirir.** Offline kurulum prosedürü şöyle olmalı:
  1. İnternete bağlı bir hazırlık makinesinde wheel'ler (`pip download`) ve model dizinleri indirilir.
  2. `docling-tools models download -o <dir>` ve `mineru-kit models download` çalıştırılır.
  3. HF modelleri için `huggingface-cli download` kullanılır.
  4. `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1` ve `DOCLING_ARTIFACTS_PATH` ayarlanır.
  5. **Ağ kapalı** bir VM'de uçtan uca test edilir, sonra air-gap'e aktarılır.
- **Lisans sıralaması** (temizden kısıtlıya): Docling (MIT), GLM-OCR (MIT), PaddleOCR-VL (Apache), DeepSeek-OCR (MIT, ÖNCEKİ), dots.mocr (MIT + şartlar), MinerU (Apache + şartlar), marker ve Chandra (kısıtlı). Dahili kullanımda MinerU'nun eşikleri pratikte sorun çıkarmaz, yine de LICENSE.md okunmalı.
- **Türkçe dokümanlar:** GLM-OCR'ın 8 dili Türkçeyi kapsamıyor olabilir, ancak bu doğrulanmadı. Türkçe dokümanlar zaten büyük ihtimalle DOCX formatında olduğu için OCR'a gerek kalmaz.
- **Diyagramdan SVG:** dots.mocr'ın bu yeteneği blok diyagramlar için ilginç, ancak lisans şartları ve gerçek doğruluğu bilinmiyor.

### Gaps
- Resmi OmniDocBench leaderboard sayfası açılmadı. Skorlar arXiv ve bloglardan; 96.33 ile 96.34 gibi küçük tutarsızlıklar var.
- Bu modellerin register tablosu veya timing diyagramı üzerinde ölçüldüğü bir benchmark bulunamadı.
- Şu lisanslar bu oturumda doğrulanmadı: GOT-OCR2.0, DeepSeek-OCR 2 ve PaddleOCR-VL-1.6'nın HF kartı.
- PaddleOCR-VL'nin PaddlePaddle'a bağımlı olup olmadığı ve vLLM backend'inin offline kurulum karmaşıklığı incelenmedi.
- MinerU LICENSE.md'nin tam metni okunamadı; eşikler tek bir blogdan.

---

## 4. Sayfa görüntüleri için vision-language modeller (register tablosu, timing diyagramı, blok diyagram)

### Takeaway
**Birincil öneri: Qwen3.6-27B (dense) veya Qwen3.6-35B-A3B (MoE, yaklaşık 3B aktif).** İkisi de Apache-2.0, doğal olarak multimodal, 262K bağlamlı ve OCRBench'te yaklaşık 89–90 alıyor. Ana kodlama LLM'i zaten Qwen3.5/3.6 ailesindense **ayrı bir VLM kurmaya gerek kalmaz**.
**Yedekler:**
- **Qwen3-VL-32B / 30B-A3B** (Apache-2.0, ÖNCEKİ BİLGİ).
- **GLM-4.6V / 4.5V** (MIT, ÖNCEKİ BİLGİ).
- **DeepSeek-V4-Flash-Vision-Exp** (MIT, yaklaşık 305B MoE): deneysel ve doğrulanmamış; yalnızca çok GPU'lu bir kurulum varsa düşünülmeli.

### Cited Findings
**Qwen3.6-27B model kartı:** [DOĞRULANDI] — [HF: Qwen/Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)
- Apache-2.0, 27B (BF16'da 28B). Gated DeltaNet ile Gated Attention karışık bir mimari; 64 katman.
- Bağlam yerel olarak 262,144 token, YaRN ile 1,010,000 tokena çıkıyor. Görüntü ve video girdisi alıyor.
- Belge ve grafik skorları:

  | Model | OCRBench | CC-OCR | CharXiv (RQ) |
  |---|---|---|---|
  | **Qwen3.6-27B** | 89.4 | 81.2 | 78.4 |
  | Qwen3.6-35B-A3B | 90.0 | 81.9 | 78.0 |
  | Qwen3.5-27B | 89.4 | 81.0 | 79.5 |
  | Gemma4-31B | 86.1 | 75.7 | 67.9 |

- Dağıtım: vLLM ≥0.19.0, SGLang ≥0.5.10. vLLM'de `--language-model-only` parametresi vision encoder'ı atlıyor. Kart düşünme yeteneği için en az 128K bağlam öneriyor.
- Sayfada daha yeni bir "Qwen3.8-27B" anılıyor. Bu doğrulanmadı.
- DocVQA, ChartQA ve OmniDocBench kartta yok.

**Qwen3.5:**
- Lansman yazısına göre amiral gemisi Qwen3.5-397B-A17B OCRBench'te 93.1, OmniDocBench1.5'te 90.8 alıyor. Seri Şubat 2026'da çıktı. [DOĞRULANDI, arama özeti] — [qwen.ai Qwen3.5 blog](https://qwen.ai/blog?id=qwen3.5), [Wikipedia: Qwen](https://en.wikipedia.org/wiki/Qwen)
- Qwen3.5 küçük boyutları 0.8B, 2B, 9B ve 35B-A3B; hepsi Apache-2.0. Tablo ve grafik yorumlayıp yapılandırılmış çıktı verebiliyor. Qwen3.6-35B-A3B kartı da Apache-2.0. [İKİNCİL] — [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models), [HF: Qwen3.6-35B-A3B README](https://huggingface.co/Qwen/Qwen3.6-35B-A3B/raw/main/README.md)

**Diğer aileler:**
- **DeepSeek-V4-Flash-Vision-Exp:** Ağırlıkları 31 Ağustos 2026'da, API lansmanından 10 gün sonra MIT lisansıyla yayımlandı. Yaklaşık 305B parametreli bir MoE. DeepSeek-V4 Preview (24 Nisan 2026) ise lansmanda yalnızca metin modeliydi. [İKİNCİL, aggregator, doğrulanmadı] — [computingforgeeks](https://computingforgeeks.com/open-source-llm-comparison/), [digitalapplied](https://www.digitalapplied.com/blog/open-weight-announcement-to-weights-gap-ledger)
- **GLM-5V:** Açık ağırlıklı bir sürümü bulunamadı. GLM-5V-Turbo yıl boyunca yalnızca API olarak sunuldu. [İKİNCİL] — [developersdigest](https://www.developersdigest.tech/blog/glm-5-2-vs-deepseek-v4-vs-qwen3-open-weights-coding-showdown), [Wikipedia: Z.ai](https://en.wikipedia.org/wiki/Z.ai)
- **MiniCPM-V:** "MiniCPM-V 5" bulunamadı. Bir tabloda MiniCPM-V 4.7 (35B-A3B) listeleniyor. InternVL4 için hiç sonuç çıkmadı. [İKİNCİL] — [computingforgeeks](https://computingforgeeks.com/open-source-llm-comparison/)
- **Qwen3-VL:** Ailenin tamamı (2B, 4B, 8B, 32B, 30B-A3B, 235B-A22B) Apache-2.0 ve DocVQA'da yaklaşık 95'in üstünde. [ÖNCEKİ BİLGİ] — [HF: Qwen3-VL koleksiyonu](https://huggingface.co/collections/Qwen/qwen3-vl)
- **GLM-4.5V:** MIT, 106B-A12B. **GLM-4.6V:** MIT; 106B ve 9B "Flash" sürümleri var. [ÖNCEKİ BİLGİ] — [HF: zai-org](https://huggingface.co/zai-org)
- **MiniCPM-V 4.5:** 8B. Lisansı MiniCPM Model License; ticari kullanım için kayıt gerekiyor. [ÖNCEKİ BİLGİ] — [GitHub: OpenBMB/MiniCPM-V](https://github.com/OpenBMB/MiniCPM-V)

### Inferences
- **Az model, az bakım.** Qwen3.5 ve 3.6 doğal olarak multimodal. Ana ajan modeli bu ailedense, sayfa görüntüsünü doğrudan aynı modele vermek tek kişilik bakım için en sade çözüm. Ana model yalnızca metin modeliyse (örneğin DeepSeek V4 ya da GLM-5.x), Qwen3.6-35B-A3B ayrı bir "vision tool" servisi olarak verimli çalışır; yaklaşık 3B aktif parametresi var.
- **Timing ve blok diyagramlar:** VLM'in ürettiği açıklama "VLM yorumu, doğrulanmamış" etiketiyle caption olarak indekslenmeli. Orijinal görüntü (sayfa ve bbox) de saklanmalı ki ajan gerektiğinde görüntüyü yeniden VLM'e verebilsin. Timing parametrelerinin sayısal değerleri (tSU, tH vb.) diyagram yerine neredeyse her zaman ilgili tablodan alınmalı.
- **Register değerleri:** VLM'den gelen register adresi ve bit alanı bilgisi SVD/header ile çapraz kontrol edilmeden koda yazılmamalı.
- **Görsel doküman retrieval:** ColPali/ColQwen gibi sayfa-görüntüsü embedding'leri bir seçenek. Ancak ek bir indeks ve model getiriyorlar; metin tabanlı pipeline yeterli kalitedeyse gereksiz.

### Gaps
- Qwen3.6 için DocVQA, ChartQA ve InfoVQA resmi skorları bulunamadı.
- Hiçbir VLM benchmark'ı timing diyagramı veya register bit-field diyagramı içermiyor.
- Qwen3.8'in varlığı, DeepSeek-V4-Flash-Vision-Exp'in birincil kartı ve GLM-4.6V ile InternVL3.5'in lisansları bu oturumda doğrulanmadı.
- ColPali/ColQwen'in 2026 durumu ve lisansı araştırılmadı.

---

## 5. CMSIS-SVD ve register haritaları; DOCX/XLSX/PPTX okuma ve DOCX/PDF üretme araçları

### Takeaway
**Register bilgisinde tek doğru kaynak SVD dosyası ve üretici header'ları olmalı.** SVD'yi ayrıştırıp register başına bir Markdown/JSON parçası üretin ve bunu PDF'ten çıkan metinden daha yüksek öncelikle indeksleyin.
- **Okuma:** Docling, python-docx, openpyxl ve python-pptx (hepsi MIT).
- **Yazma:** pandoc (GPL-2.0+, ayrı bir CLI olarak çalıştırılırsa dahili kullanımda sorun yok) ve reference.docx şablonu.
- **PDF:** Typst (Apache-2.0) veya TeX Live; yedek olarak WeasyPrint (BSD).
- **Diyagram:** Mermaid (MIT), Graphviz (EPL), WaveDrom (MIT, timing diyagramları için).
- **Bu bölümdeki bulguların tamamı ÖNCEKİ BİLGİ; bu oturumda doğrulanmadı.**

### Cited Findings
**SVD araçları:**
- **cmsis-svd Python paketi:** Apache-2.0. SVD'yi ayrıştırıp peripheral, register ve field nesnelerine çeviriyor; derived-from çözümlemesi de yapıyor. Üretici SVD'lerinin derlendiği bir veri reposu da var. [ÖNCEKİ BİLGİ] — [GitHub: cmsis-svd/cmsis-svd](https://github.com/cmsis-svd/cmsis-svd), [cmsis-svd-data](https://github.com/cmsis-svd/cmsis-svd-data)
- **svdtools:** MIT/Apache-2.0. SVD'lere YAML patch uygulayıp hataları düzeltiyor; rust-embedded ekosisteminde kullanılıyor. **svd2rust** ve **svd-parser** (Rust) da aynı ekosistemden. [ÖNCEKİ BİLGİ] — [GitHub: rust-embedded/svdtools](https://github.com/rust-embedded/svdtools)
- **Arm SVDConv:** CMSIS-Toolbox'ın parçası; SVD'yi doğruluyor ve header üretiyor (Apache-2.0). [ÖNCEKİ BİLGİ] — [GitHub: Open-CMSIS-Pack/devtools](https://github.com/Open-CMSIS-Pack/devtools)

**Okuma araçları:**
- python-docx, openpyxl ve python-pptx: MIT. [ÖNCEKİ BİLGİ] — [python-docx](https://github.com/python-openxml/python-docx), [python-pptx](https://github.com/scanny/python-pptx), [openpyxl](https://foss.heptapod.net/openpyxl/openpyxl)
- mammoth (DOCX'ten HTML/Markdown'a): BSD-2. [ÖNCEKİ BİLGİ] — [GitHub: mwilliamson/python-mammoth](https://github.com/mwilliamson/python-mammoth)
- SheetJS Community Edition: Apache-2.0, ancak paket npm yerine kendi CDN'inden dağıtılıyor; offline kurulumda tarball'ın elle alınması gerekiyor. [ÖNCEKİ BİLGİ] — [SheetJS docs](https://docs.sheetjs.com/)

**Yazma ve PDF araçları:**
- pandoc: GPL-2.0-or-later. Markdown'ı DOCX'e çevirirken `--reference-doc` ile kurumsal şablon kullanılabiliyor. Typst, LaTeX ve WeasyPrint PDF motorlarını destekliyor. [ÖNCEKİ BİLGİ] — [GitHub: jgm/pandoc](https://github.com/jgm/pandoc)
- Typst: Apache-2.0, tek binary, hızlı. [ÖNCEKİ BİLGİ] — [GitHub: typst/typst](https://github.com/typst/typst)
- WeasyPrint: BSD-3. [ÖNCEKİ BİLGİ] — [GitHub: Kozea/WeasyPrint](https://github.com/Kozea/WeasyPrint)
- wkhtmltopdf: LGPL-3.0; repo Ocak 2023'te arşivlendi, yani bakımsız. [ÖNCEKİ BİLGİ] — [GitHub: wkhtmltopdf](https://github.com/wkhtmltopdf/wkhtmltopdf)
- LibreOffice headless (DOCX'ten PDF'e, MPL-2.0) Word çıktısının sadakati için yedek seçenek. [ÖNCEKİ BİLGİ] — [LibreOffice](https://www.libreoffice.org/about-us/licenses)

**Dokümantasyon ve diyagram araçları:**
- Doxygen: GPL-2.0; ürettiği çıktı GPL kapsamında değil. [ÖNCEKİ BİLGİ] — [GitHub: doxygen/doxygen](https://github.com/doxygen/doxygen)
- Mermaid: MIT. Not: mermaid-cli headless Chromium gerektiriyor, offline paketlemede bunu hesaba katın. [ÖNCEKİ BİLGİ] — [GitHub: mermaid-js](https://github.com/mermaid-js/mermaid)
- Graphviz: EPL. [ÖNCEKİ BİLGİ] — [graphviz.org](https://graphviz.org/license/)
- PlantUML: GPL'in yanı sıra MIT, Apache, EPL ve LGPL sürümleri de var; Java gerektiriyor. [ÖNCEKİ BİLGİ] — [plantuml.com](https://plantuml.com/download)
- WaveDrom: MIT. Dijital timing diyagramlarını JSON'dan SVG olarak çiziyor. [ÖNCEKİ BİLGİ] — [GitHub: wavedrom](https://github.com/wavedrom/wavedrom)

### Inferences
- **SVD ground-truth indeksi:** Her register için bir "register kartı" üretilmeli; ad, adres, offset, reset değeri, erişim tipi ve alanlar (bit aralığı, açıklama, enum değerleri) içermeli. Bu kartlar ayrı bir koleksiyona konmalı ve hibrit aramada üst sıraya alınmalı. RM PDF'inden çıkan açıklama paragrafları ise karta `peripheral/register` anahtarıyla bağlanmalı.
- **SVD hatalı olabilir:** Üretici SVD'lerinde hata sık görülüyor; svdtools patch'lerinin varlığı bunu gösteriyor. Çelişki durumunda ajan SVD, header ve RM'deki değerleri yan yana göstermeli.
- **Lisanslar:** pandoc ve Doxygen'in GPL olması dahili ve ayrı süreç (CLI) kullanımında pratik bir sorun yaratmaz. Ancak kod içine bağlanmamaları (link edilmemeleri) gerekir.
- **Ajanın doküman yazma akışı:** Ajan Markdown ve diyagram kaynak kodu (Mermaid, WaveDrom, Graphviz) üretir. Ardından pandoc ve reference.docx ile DOCX, Typst ile PDF elde edilir. Diyagramlar offline render edilip PNG/SVG olarak gömülür.

### Gaps
- Bu bölümdeki lisans ve özellik bilgileri bu oturumda **doğrulanmadı**, tümü eğitim bilgisinden. Kurulum listesine girmeden önce her reponun LICENSE dosyası kontrol edilmeli.
- pandoc'un Typst ile tablo ve görüntü sadakati, ayrıca Türkçe karakter ve font gömme, test edilmedi.
- Mermaid'in Chromium'a bağlı olmadan nasıl render edileceği (mermaid-rs vb.) araştırılmadı.

---

## 6. Offline çalışan, bakımı kolay vektör veritabanları

### Takeaway
**Birincil öneri: LanceDB.** Apache-2.0 lisanslı (ÖNCEKİ BİLGİ) ve gömülü (in-process) çalışıyor; ayrı servis yok, veri dosya dizininde duruyor. Tam metin araması ve vektörü hibrit olarak destekliyor.
**Minimalist alternatif: SQLite + FTS5 + sqlite-vec.** Tek dosya, sıfır bağımlılık; ancak gelişmiş ANN indeksi yok.
**Servis gerekiyorsa yedek: Qdrant.** Apache-2.0, tek binary ya da Docker; in-process kullanım için Qdrant Edge de var.
- **pgvector** yalnızca Postgres zaten kullanılıyorsa anlamlı.

### Cited Findings
- **sqlite-vec:** Bağımlılığı olmayan bir SQLite C eklentisi; virtual table ile vektör araması yapıyor. Gelişmiş indeks tipleri ve GPU desteği yok. [İKİNCİL] — [Actian karşılaştırma](https://www.actian.com/blog/developer/comparing-embedded-vector-databases/), [aloa.co](https://aloa.co/ai/comparisons/vector-database-comparison/best-embedded-vector-databases)
- Mart 2026 tarihli bir makaleye göre sqlite-vec exact search throughput'unda Qdrant ve pgvector'u geçiyor. Ancak yazar rakip bir ürünün sahibi, yani çıkar çatışması var. [İKİNCİL] — [SQLRite paper (docs.rs)](https://docs.rs/crate/sqlrite/latest/source/papers/sqlrite_arxiv/main.pdf)
- **LanceDB:** In-process çalışıyor; Python, JS/Node ve Rust'ı birinci sınıf destekleyen tek gömülü vektör veritabanı. Mimarisi object-store'a göre optimize edilmiş, ama lokal diskte de çalışıyor. Ölçümlerde disk tabanlı olduğu için RAM'den tasarruf edip gecikmeden ödün veriyor (p95 yaklaşık 22 ms). [İKİNCİL] — [encore.dev (Kasım 2026)](https://encore.dev/articles/best-vector-databases), [Actian](https://www.actian.com/blog/developer/comparing-embedded-vector-databases/)
- **Qdrant:** Standart kurulumda ayrı bir servis olarak çalışıyor ve Docker en hızlı yerel kurulum yolu. In-process seçenek olarak Qdrant Edge var. [İKİNCİL] — [encore.dev 2026](https://encore.dev/articles/best-vector-databases-2026), [dev.to pgvector vs Chroma vs Qdrant](https://dev.to/jovan_chan_9500711396d4e6/pgvector-vs-chroma-vs-qdrant-for-local-rag-2026-4laa)
- **pgvector:** Kaynakların özetiyle, "pgvector tek veritabanı demek; Qdrant iki veritabanı ve aralarında senkronizasyon mantığı demek". [İKİNCİL] — [encore.dev pgvector vs qdrant](https://encore.dev/resources/pgvector-vs-qdrant)
- Aranan kaynaklarda bu araçlar için Windows'a özgü bir test bulunamadı. [İKİNCİL] — (yukarıdaki arama sonuçları)
- **Lisanslar:** [ÖNCEKİ BİLGİ]
  - sqlite-vec: MIT ve Apache-2.0 çift lisans; henüz 1.0 öncesi (v0.1.x). — [GitHub: asg017/sqlite-vec](https://github.com/asg017/sqlite-vec)
  - LanceDB: Apache-2.0. — [GitHub: lancedb/lancedb](https://github.com/lancedb/lancedb)
  - Qdrant: Apache-2.0; GitHub release'lerinde Windows binary'si var. — [GitHub: qdrant/qdrant](https://github.com/qdrant/qdrant)
  - pgvector: PostgreSQL License. — [GitHub: pgvector/pgvector](https://github.com/pgvector/pgvector)
  - Chroma: Apache-2.0. — [GitHub: chroma-core/chroma](https://github.com/chroma-core/chroma)

### Inferences
- **Ölçek tahmini:** Birkaç bin sayfalık datasheet/RM ve birkaç milyon satır C/C++ kod, yaklaşık 10^5 ile 10^6 parça (chunk) eder. Bu ölçek gömülü bir veritabanının rahatça kaldırabileceği seviyede. Birkaç yüz bine kadar parça (1024 boyut) sqlite-vec'in brute-force aramasıyla bile kabul edilebilir gecikmede kalır. Bu bir tahmin, ölçülmeli.
- **Tek bakımcı için avantaj:** Gömülü çözümlerde (LanceDB, sqlite-vec) servis, port, Docker ya da kimlik doğrulama yok. Yedekleme dosya kopyalamaktan ibaret ve air-gap'e taşıması kolay. Qdrant ise çok kullanıcılı eşzamanlı erişim, snapshot ve sparse vektör (BM25/SPLADE) desteği isteniyorsa iyi bir yedek.
- **Hibrit arama:** BM25 (FTS5, Tantivy ya da LanceDB FTS) ile vektör sonuçları RRF ile birleştirilmeli, ardından reranker uygulanmalı. Bu katmanın en kritik parçası, register adları ve makrolar gibi tam eşleşme gerektiren terimleri kaçırmamak.
- **Chroma:** Geçmişte API ve depolama formatında sık kırıcı değişiklikler yaptı (ÖNCEKİ BİLGİ, doğrulanmadı). Elle güncellenen bir air-gap ortamında daha az tercih edilir.

### Gaps
- LanceDB ve sqlite-vec'in 2026 sürüm durumu (1.0 oldu mu), ayrıca Windows wheel ve binary desteği bu oturumda doğrulanmadı.
- Qdrant Edge'in lisansı ve olgunluğu incelenmedi.
- Bu ölçek ve donanımda bağımsız bir benchmark bulunamadı.

---

## 7. C/C++ depoları için kod farkındalıklı retrieval

### Takeaway
**Önerilen mimari dört katmanlı:**
1. **Sembol ve tam eşleşme katmanı:** clangd indeksi ve universal-ctags, ayrıca ripgrep veya Zoekt.
2. **BM25 katmanı.**
3. **Vektör katmanı:** tree-sitter-cpp ile fonksiyon/sınıf düzeyinde parçalama, embedding olarak Qwen3-Embedding veya papr-embed-code-1.
4. **Füzyon:** RRF ile birleştirme ve Qwen3-Reranker ile sıralama.

Gömülü C/C++'ta makrolar, register isimleri ve üretilmiş header'lar nedeniyle **leksikal ve sembol araması embedding'den daha önemli**.

### Cited Findings
- **Kod embedding benchmark'ları:** Aggregate benchmark'lar (CoIR, MTEB Code) C++'a özgü değil; C++ performansı doğrulanmamış. Kendi C++ korpusunuzda değerlendirme önerilir. [İKİNCİL] — [xerj.org](https://xerj.org/compare/best-embedding-model-for-code-2026), [Qdrant blog](https://qdrant.tech/blog/papr-embed-code/)
- Kod embedding'lerinin işlevsel niyeti ve gerçekleme sadakatini nasıl temsil ettiğine dair Ekim 2026 tarihli bir makale var; ayrıntıları okunmadı. — [arXiv 2610.39519](https://arxiv.org/pdf/2610.39519)
- **tree-sitter ve tree-sitter-cpp:** MIT. Hata toleranslı ve artımlı (incremental) parse yapıyor; fonksiyon, sınıf ve namespace sınırlarını çıkarıyor. [ÖNCEKİ BİLGİ] — [GitHub: tree-sitter/tree-sitter-cpp](https://github.com/tree-sitter/tree-sitter-cpp)
- **clangd:** Apache-2.0 WITH LLVM-exception.
  - `compile_commands.json` ile semantik indeks oluşturuyor: tanım/referans, çağrı hiyerarşisi, tip hiyerarşisi.
  - `clangd-indexer` ile statik bir indeks dosyası üretilip `--index-file` ile, ya da remote-index sunucusu üzerinden paylaşılabiliyor.

  [ÖNCEKİ BİLGİ] — [clangd.llvm.org](https://clangd.llvm.org/design/indexing), [clangd remote index](https://clangd.llvm.org/guides/remote-index)
- **universal-ctags:** GPL-2.0. [ÖNCEKİ BİLGİ] — [GitHub: universal-ctags/ctags](https://github.com/universal-ctags/ctags)
- **Zoekt** (trigram kod arama): Apache-2.0. [ÖNCEKİ BİLGİ] — [GitHub: sourcegraph/zoekt](https://github.com/sourcegraph/zoekt)
- **ripgrep:** MIT/Unlicense. **Tantivy** (BM25): MIT. **SQLite FTS5:** public domain. [ÖNCEKİ BİLGİ] — [ripgrep](https://github.com/BurntSushi/ripgrep), [tantivy](https://github.com/quickwit-oss/tantivy), [sqlite.org/fts5](https://www.sqlite.org/fts5.html)

### Inferences
- **Parçalama:** Her fonksiyon veya metot bir parça olmalı. Parçaya bağlam başlığı olarak dosya yolu, namespace, sınıf adı, fonksiyon imzası ve önündeki Doxygen yorumu eklenmeli. Uzun fonksiyonlar kayan pencereyle bölünmeli. Header'lardaki `#define` blokları ve register struct'ları ayrı parçalar olarak indekslenmeli.
- **clangd'nin değeri:** Embedding'in veremediği kesin bilgiyi veriyor: "bu fonksiyonu kim çağırıyor", "bu makro nerede tanımlı". Ajana araç (tool) olarak sunulması, RAG'e koymaktan daha değerli. Çapraz derleme (arm-none-eabi) projelerinde `compile_commands.json`, CMake veya Bear ile üretilmeli. Clang gcc'ye özgü bayrakları tanımıyorsa `.clangd` dosyasında `CompileFlags: Remove` ayarı gerekir.
- **Sorgu yönlendirme:** Tanımlayıcıya benzeyen sorgular (`RCC_APB1ENR`, `HAL_UART_Transmit`) önce leksikal ve sembol katmanına gitmeli. Doğal dil sorgularında ("UART DMA ile nasıl gönderilir") vektör ve reranker katmanı öne çıkmalı.
- **Artımlı indeksleme:** Git commit hash'ine bağlı, artımlı bir yeniden indeksleme yapılmalı. tree-sitter'ın artımlı parse yeteneği ve dosya hash'leri sayesinde yalnızca değişen dosyalar yeniden gömülür.
- **Lisans:** universal-ctags'in GPL olması, ayrı bir CLI olarak kullanıldığında dahili araç için sorun değil.

### Gaps
- C/C++'a özgü kod retrieval benchmark'ı (CoIR'in C/C++ alt kümesi vb.) bulunamadı.
- clangd'nin büyük (10M+ satır), çoklu hedefli gömülü depolarda indeksleme süresi ve bellek kullanımına dair kaynak incelenmedi.
- Bu bölümdeki araç lisansları bu oturumda doğrulanmadı (ÖNCEKİ BİLGİ).
