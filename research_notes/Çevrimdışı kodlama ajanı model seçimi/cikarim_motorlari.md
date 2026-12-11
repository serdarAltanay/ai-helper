# Çıkarım motorları (inference engines): tek düğüm, araç çağırma, GPU sunucu OS'i ve çevrimdışı kurulum (Aralık 2026)

> Kapsam: Tek düğümlü (single-node) motorlar. Çok düğümlü dağıtım başka araştırmacıda. Tarih: 2026-12-02.
> Bağlam: Tamamen air-gapped, bir mühendisin yıllarca elle bakacağı, gömülü C++ ekipleri için kodlama ajanı; OpenAI uyumlu streaming tool calling ve 128K+ bağlam şart. GPU sunucuları H100/H200/B200 veya RTX PRO 6000 Blackwell 96GB (karar verilmedi).
> Uyarı: Aşağıdaki sürüm tarihlerinin bir kısmı ikincil kaynaklardan (blog/aggregator). Bunlar "(ikincil)" diye işaretlendi. GitHub sürüm sayfası yıl göstermiyor; 2026 olduğu bağlamdan çıkarıldı.

## 1. Motor manzarası: güncel sürümler, aday model desteği, tool-call/reasoning parser'lar, streaming güvenilirliği ve bilinen hatalar

### Takeaway
Aralık 2026 itibarıyla aday modellerin **hepsi** (DeepSeek V4, GLM-5.x, MiniMax M3, Qwen3.6, gpt-oss, Kimi K3) için resmi vLLM recipe'leri ve SGLang cookbook'ları var. Ancak parser adları motor ve sürüme göre değişiyor, ve iki motorda da streaming tool-call hataları belgelenmiş. llama.cpp upstream'i büyük yeni MoE modellerin (DeepSeek V4, MiniMax M3, GLM-5.x) çoğunu yalnızca fork'larda destekliyor. TensorRT-LLM 1.3.0, DeepSeek V4 ve Kimi K3'ü yalnızca Blackwell'de destekliyor. Kimi K3 (2.8T parametre) gerçekçi olarak tek düğüme sığmıyor; istisna B300/GB300 sınıfı 8 GPU.

### Cited Findings

**vLLM: güncel sürümler (GitHub releases)**
- **v0.34.0 (16 Kas):** Varsayılan CUDA build'i 13.0. Model Runner V1 kaldırıldı; `VLLM_USE_V2_MODEL_RUNNER=0` artık başlangıçta hata veriyor. "Extensible KV cache" varsayılan açık. Varsayılan block size 64, `gpu_memory_utilization` varsayılanı 1.0 oldu. Extensible KV cache açıkken bazı H200 modellerinde concurrency 128'de token başına decode gecikmesi %6–18 artıyor. Yeni modeller: MiniMax-M3.1-Flash. GLM-5.3/5.3-Flash hızlandı; GB300'de Kimi-K3 decode opsiyonel. Docker: `vllm/vllm-openai:v0.34.0` — [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **v0.33.0 (2 Kas):** PyTorch 2.14.0, Triton 3.8.0. CUDA 12.9 bırakıldı, yalnızca CUDA 13.0 kaldı. Kimi-K3 için KDA kernel'leri ve online quantization geldi. Generation duraklatılmışken gelen istekler artık HTTP 503 alıyor. Medusa ve MLP speculator kaldırıldı — [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **v0.32.0 (18 Eki):** Python 3.10 bırakıldı. Checkpoint'in response template'ini okuyan `hf` tool ve reasoning parser'ları eklendi. CORS origin'leri varsayılan olarak kısıtlandı. `max_tokens` artık bağlam penceresinden ayrılmıyor. FlashInfer önceden derlenmiş kernel'leri için `vllm download-kernels` eklendi. Tokenizer/processor'lar yerel snapshot'tan yükleniyor — [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **Daha önceki sürümler (ikincil):**
  - v0.23.0'da reasoning ve tool-call parsing tek `Parser.parse()` arayüzünde birleşti.
  - v0.24.0 yeni bir streaming parser motoru getirdi: GLM-4.7/5.1/5.2 parser'ları ve Chat Completions + Responses API için tool calling "strict mode".
  - v0.25.0 DeepSeek V4 parser'ını yeni motora taşıdı ve Kimi k2.5/2.6/2.7 parser'ı ekledi.
  - Kaynak: [newreleases.io v0.24.0](https://newreleases.io/project/github/vllm-project/vllm/release/v0.24.0), [freedom.tech v0.25.0](https://freedom.tech/posts/2026-07-11-vllm-0-25-0/), [alphasignal v0.23.0](https://alphasignal.ai/news/vllm-v0-23-0-ships-deepseek-v4-production-hardening-and-56-throughput-boost). Yalnızca ikincil kaynaklar; resmi notlarla doğrulanmadı.
- **vLLM tool calling dokümanı (latest, 25 Kas 2026):**
  - `--enable-auto-tool-choice` zorunlu; parser yalnızca bu bayrakla yükleniyor.
  - Parser yüklenmemişse named/required `tool_choice` HTTP 400 döner.
  - Strict mode yalnızca `strict: true` olan araçlara ya da `--tool-strict-level` ile uygulanıyor. `VLLM_ENFORCE_STRICT_TOOL_CALLING=false` structural tag'leri kapatıyor.
  - Doküman streaming davranışını yalnızca `hf` parser için ayrıntılandırıyor: her çağrı bölgesi parse edilince bütün olarak yayılıyor, parse edilemeyenler düşürülüyor.
  - Not: Bu sayfa DeepSeek V4, GLM-5.x, Kimi K3, MiniMax M3 ve Qwen3.5/3.6 parser'larını listelemiyor. Bunlar recipe sayfalarında.
  - Kaynak: [vLLM Tool Calling docs](https://docs.vllm.ai/en/latest/features/tool_calling/)

**Model başına parser bayrakları (vLLM / SGLang)**

| Model | vLLM bayrakları | Min vLLM | SGLang bayrakları | Kaynak |
|---|---|---|---|---|
| DeepSeek V4 Flash (284B toplam / 13B aktif) | `--tokenizer-mode deepseek_v4 --tool-call-parser deepseek_v4 --reasoning-parser deepseek_v4 --enable-auto-tool-choice`, ayrıca `--kv-cache-dtype fp8 --block-size 256 --enable-expert-parallel -tp 8` | 0.25.0 (recipe Docker imajı v0.28.0) | `--tool-call-parser deepseekv4` (SGLang v0.5.12'de eklendi) | [vLLM recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md), [SGLang v0.5.12](https://github.com/sgl-project/sglang/releases/tag/v0.5.12), [SGLang DS-V4 cookbook](https://docs.sglang.io/cookbook/autoregressive/DeepSeek/DeepSeek-V4) |
| GLM-5 / 5.1 (~744B MoE, 202,752 bağlam) | `--tool-call-parser glm47 --reasoning-parser glm47 --enable-auto-tool-choice --chat-template-content-format=string`; MTP için `--speculative-config.method mtp`, 3 token | glm47 reasoning parser için 0.24.0 | `--tool-call-parser glm47 --reasoning-parser glm45`; GLM-5.3'te `auto` → `glm47` | [vLLM GLM-5.1 recipe](https://recipes.vllm.ai/zai-org/GLM-5.1.md), [SGLang GLM-5](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5), [SGLang GLM-5.3](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3) |
| MiniMax M3 (427B / 26B, multimodal) | `--tool-call-parser minimax_m3 --reasoning-parser minimax_m3 --enable-auto-tool-choice` (Rust grammar'lı parser) | 0.24.0 (M3.1-Flash için 0.33.0) | `auto` veya `minimax-m3` | [vLLM search/recipe](https://recipes.vllm.ai/MiniMaxAI/MiniMax-M3.md), [vLLM MiniMax index](https://recipes.vllm.ai/MiniMaxAI), [SGLang M3](https://docs.sglang.io/cookbook/autoregressive/MiniMax/MiniMax-M3) |
| Qwen3.6 (27B dense, 35B-A3B MoE) | `--tool-call-parser qwen3_coder --reasoning-parser qwen3 --enable-auto-tool-choice` | 0.17.0 | (doğrulanmadı) | [vLLM Qwen3.6-35B-A3B recipe](https://recipes.vllm.ai/Qwen/Qwen3.6-35B-A3B.md), [vLLM Qwen index](https://recipes.vllm.ai/Qwen) |
| gpt-oss-120b/20b (MXFP4) | `--tool-call-parser openai --reasoning-parser openai_gptoss --enable-auto-tool-choice`; Chat Completions'ta yalnızca `tool_choice="auto"` | 0.10.1 | (doğrulanmadı) | [vLLM gpt-oss recipe](https://recipes.vllm.ai/openai/gpt-oss-120b) |
| Kimi K3 (2.8T toplam, 896 expert'ten 16'sı aktif, MXFP4) | v0.33.0 KDA kernel'leri; recipe sayfası bu oturumda okunmadı | ? | `--tool-call-parser kimi_k3 --reasoning-parser kimi_k3` | [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3), [vLLM Releases](https://github.com/vllm-project/vllm/releases) |

**Model ve parser notları**
- GLM-5 reasoning parser'ı için kaynaklar çelişiyor. vLLM recipe'i `glm47` kullanıyor; eski vLLM GLM5 doküman sayfası ve GLM-5.1-FP8 JSON config'i `glm45` diyor — [vLLM GLM-5.1 recipe](https://recipes.vllm.ai/zai-org/GLM-5.1.md), [vLLM GLM5 docs](https://docs.vllm.ai/projects/recipes/en/latest/GLM/GLM5.html), [GLM-5.1-FP8 JSON](https://recipes.vllm.ai/zai-org/GLM-5.1-FP8.json)
- GLM-5.1 recipe'inde iki sorun var. En iyi doğruluk için 0.19.0 stable önerilirken, glm47 reasoning parser'ı 0.24.0 istiyor; bu bir iç çelişki. Ayrıca "tool calling + MTP birlikte" için latest main gerekiyor — [vLLM GLM-5.1 recipe](https://recipes.vllm.ai/zai-org/GLM-5.1.md)
- vLLM dokümanı Qwen3-Coder (480B/30B) için `qwen3_xml` listeliyor. Qwen3.5/3.6 recipe'leri ise `qwen3_coder` kullanıyor — [vLLM Tool Calling docs](https://docs.vllm.ai/en/latest/features/tool_calling/), [Qwen3.6 recipe](https://recipes.vllm.ai/Qwen/Qwen3.6-35B-A3B.md)
- Qwen3.5'te `hermes` parser'ı 400 hatası verdi. Qwen3.6'da da önerilen vLLM tool-calling ayarının başarısız olduğu, gömülü chat template'in ise çalıştığı bildirildi — [NVIDIA forum](https://forums.developer.nvidia.com/t/vllm-returns-400-error-for-tool_choice-auto-when-called-from-openclaw-qwen3-5-35b-on-nvidia-spark-gb10/362784), [HF discussion](https://huggingface.co/Qwen/Qwen3.6-35B-A3B/discussions/30)
- Qwen3.8 ailesi de mevcut: Qwen3.8-27B dense ve Qwen3.8-Flash-Next (176B/6B, min vLLM 0.30.0). Bunlar adaylardan daha yeni — [vLLM Qwen index](https://recipes.vllm.ai/Qwen)
- Qwen3-Coder-Next recipe indeksinde yok — [vLLM Qwen index](https://recipes.vllm.ai/Qwen)
- Bir vllm-ascend build'inde `KeyError: 'invalid tool call parser: deepseek_v4'` görüldü. Parser adlarının sürüme bağlı olduğunu gösteriyor — [vllm-ascend #8997](https://github.com/vllm-project/vllm-ascend/issues/8997)
- DeepSeek V4 Flash 0731 checkpoint'inde MTP başlığı yok, dolayısıyla `method: mtp` kullanılmamalı; DSpark draft kullanılıyor — [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)

**Streaming tool-call hataları (SGLang)**
- Kimi K3: `kimi_k3` parser'ı tool-call argümanlarını stream etmiyor; çağrının tamamı kapanış token'ına kadar tamponlanıyor. Uzun çağrılarda stream dakikalarca sessiz kalıyor — [SGLang #45697](https://github.com/sgl-project/sglang/issues/45697)
- Kimi K3: İstekte araç tanımlı değilse ham XML tool-call içeriği `content`'e sızıyor — [SGLang #39583](https://github.com/sgl-project/sglang/issues/39583)
- MiniMax M3: Chat template yüklenemezse `auto` parser'ı yalnızca bir uyarı vererek kapanıyordu. PR #40930 ile M3 fallback tablosuna eklendi — [SGLang PR #40930](https://github.com/sgl-project/sglang/pull/40930)
- DeepSeek V4: `--tool-call-parser deepseekv4` verilmezse model DSML ile prompt'lanıyor ve blok `content` olarak olduğu gibi istemciye dönüyor — [SGLang PR #34050](https://github.com/sgl-project/sglang/pull/34050)
- GLM-5.1: `glm47` parser'ının GLM5.1 tool-call formatını tanımadığı raporlandı — [SGLang #22922](https://github.com/sgl-project/sglang/issues/22922)
- SGLang v0.5.21'de GLM-5.3 ve GLM-5.3-Flash parser'ları varsayılan açık — [SGLang changelog (safety db)](https://data.safetycli.com/packages/pypi/sglang/changelog?page=1)

**Kimi K3 donanım gerçekliği (SGLang cookbook)**
- Recipe'ler: B300 1×8, B200 2×8, H200 2×8, H100 4×8 (32 GPU). RTX PRO 6000 geçmiyor.
- Yalnızca B300 1×8 hücreleri doğrulanmış; diğerleri "Final Verification In Progress". Doğruluk yeniden ölçülmemiş.
- Recipe'ler `kimi-k3` branch'inde doğrulanmış; NVFP4 için `lmsysorg/sglang:dev-dev-kimi-k3-nvfp4` imajı gerekiyor. Yani henüz stable bir sürüm yok.
- Kaynak: [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3)

**TensorRT-LLM**
- v1.3.0, 20 Kas 2026'da yayımlandı; DeepSeek-V4, Kimi K3 ve MiniMax-M3 desteği Blackwell ve Rubin'de. Explicit `trtllm-serve` bayrakları artık YAML değerlerini eziyor — [TRT-LLM releases](https://github.com/NVIDIA/TensorRT-LLM/releases), [v1.3.0](https://github.com/NVIDIA/TensorRT-LLM/releases/tag/v1.3.0)
- DeepSeek-V4 ve Kimi K3 yalnızca Blackwell'de (SM100+). Desteklenen modeller listesinde GLM-5, 5.2 ve 5.3 de var — [TRT-LLM supported models](https://nvidia.github.io/TensorRT-LLM/models/supported-models.html)
- Otomatik tool/reasoning parser seçimi ile GLM-4.7/GLM-5 tool parser'ları eklendi. Sonradan GLM/Kimi tool parsing ve "son streamed tool call'u koruma" düzeltmeleri geldi; hangi sürümde olduğu net değil — [TRT-LLM release notes](https://github.com/NVIDIA/TensorRT-LLM/blob/main/docs/source/release-notes.md)
- 1.3.0, 30 release candidate'ten sonra çıktı ve 13 breaking change içeriyor (ikincil) — [dev.to](https://dev.to/wolfsea2357/tensorrt-llm-130-is-final-after-30-release-candidates-the-13-breaking-changes-to-audit-before-57nm)

**llama.cpp / llama-server**
- **DeepSeek V4:** Upstream'de resmi destek yok. V4 GGUF'ları fork gerektiriyor (cchuter, ssweens, antirez fork'ları); upstream'de WIP tartışması açık — [HF discussion](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash/discussions/24), [llama.cpp Discussion #22376](https://github.com/ggml-org/llama.cpp/discussions/22376), [teamblobfish GGUF](https://huggingface.co/teamblobfish/DeepSeek-V4-Flash-GGUF)
- **Tool calling:** `--jinja` ile çalışıyor, ancak chat template'i gömülmemiş GGUF'lar V4 tool-call işaretlerini üretmeyen varsayılan template'e düşüyor — [Blob Blog](https://blog.teamblobfish.com/posts/deepseek-v4-flash-llama-cpp/)
- **Fork hatası:** Bir fork'ta DSML parser'ı parametreleri yalnızca belirli sırayla kabul ediyordu; opencode araçları hiç çalıştırmıyordu (sonradan düzeltildi) — [alesha-pro/llama.cpp](https://github.com/alesha-pro/llama.cpp)
- **MiniMax M3 ve GLM-5.3-Flash:** Fork/branch build gerekiyor (DataCamp tutorial, unsloth fork, neurall fork) — [DataCamp](https://www.datacamp.com/tutorial/how-to-run-minimax-m3-locally), [unsloth fork](https://github.com/unslothai/llama.cpp/releases), [neurall fork](https://github.com/neurall/llama.cpp/releases/tag/release-b11287-756d9b6)
- **Qwen3.6:** GGUF'u mevcut (unsloth Qwen3.6-27B-MTP-GGUF) — [HF mirror](https://dell.huggingface.co/models/unsloth/Qwen3.6-27B-MTP-GGUF)
- **Sürüm numarası:** Kaynaklar çelişiyor. Wikipedia 26 Kas 2026 tarihli 1.1.0 stable sürümünü listeliyor; developersdigest 15 Eki 2026 tarihli v0.7.0'ı. GitHub releases sayfası bu oturumda zaman aşımına uğradı — [Wikipedia](https://en.wikipedia.org/wiki/Llama.cpp), [developersdigest](https://www.developersdigest.tech/local-models/runtimes/llama-cpp)
- **llama-server özellikleri:** Continuous batching, paralel slot'lar, OpenAI uyumlu API, Prometheus metrikleri ve slot izleme endpoint'i (ikincil) — [dev.to karşılaştırma](https://dev.to/thurmon_demich/ollama-vs-llamacpp-vs-vllm-which-should-you-use-in-2026-10gp)

**Diğer motorlar (kısa)**
- **KTransformers:** CPU-GPU hibrit; SGLang'a backend olarak entegre. DeepSeek V4 Flash'ta MXFP4 expert'leri CPU ile GPU arasında bölüyor. MiniMax-M3 ve GLM-5.2 için "Day-0" KT+SGLang desteği var — [KTransformers releases](https://github.com/kvcache-ai/ktransformers/releases), [DS-V4-Flash doc](https://raw.githubusercontent.com/kvcache-ai/ktransformers/main/doc/en/DeepSeek-V4-Flash.md)
- **SGLang SSD expert pack:** LMSYS'in Ağustos 2026 yazısı, text-only Kimi-K3'ü tek RTX 5090 (32 GB) + 32 GB RAM üzerinde çalıştırıyor. Bu bir throughput değil, "çalışıyor mu" gösterimi — [LMSYS blog](https://lmsys.org/blog/2026-08-29-sglang-ssd-expert-pack/)
- **LMDeploy:** v0.12.3; README GLM-5 ve Qwen3.5 listeliyor. 2026'da PyPI depolama kotası yüzünden wheel yükleme bir süre durdu. DeepSeek V4, Qwen3.6 ve tool-calling ayrıntısı bulunamadı — [LMDeploy README](https://raw.githubusercontent.com/InternLM/lmdeploy/main/README.md)
- **Ollama:** Red Hat benchmark'ında (Ağu 2025, Ollama 0.9.2 / vLLM 0.9.1) Ollama'nın throughput'u eşzamanlılıkla düz kalırken vLLM'inki ölçekleniyor — [Red Hat](https://developers.redhat.com/articles/2025/08/08/ollama-vs-vllm-deep-dive-performance-benchmarking)

### Inferences
- **Kimi K3 aday listesinden fiilen düşüyor.** H100'de 32, H200'de 16 GPU gerekiyor; tek 8-GPU düğüme yalnızca B300/GB300 sınıfında sığıyor ve o da yalnızca branch/dev imajla. Ayrıca SGLang streaming tool-call hatası, kodlama ajanının uzun `write_file` gibi çağrılarında UX'i bozar.
- **Tek düğüm için en gerçekçi adaylar:**
  - DeepSeek V4 Flash: ~167 GB FP8; 8×RTX PRO 6000 üzerinde TP8+EP doğrulanmış.
  - MiniMax M3: NVFP4 ~257 GB, FP8 ~513 GB.
  - GLM-5.1 FP8: 8×H200.
  - Qwen3.6-27B / 35B-A3B ve gpt-oss-120b: tek GPU.
  - DeepSeek V4 Pro ve GLM-5.x BF16 çok düğüm gerektirir (diğer araştırmacının kapsamı).
- **Parser adı = (motor, motor sürümü, checkpoint, chat template) dörtlüsünün fonksiyonu.** Air-gapped ortamda bu dörtlü birlikte dondurulmalı ve streaming tool-call regresyon testiyle kabul edilmeli. vLLM ve SGLang arasında parser adları farklı: `deepseek_v4` / `deepseekv4`, `minimax_m3` / `minimax-m3`.
- **TensorRT-LLM tek bakımcı için ağır.** DS-V4 ve Kimi K3 yalnızca Blackwell'de, 30 RC ve 13 breaking change var. H100/H200 seçilirse aday modellerin bir kısmında hiç kullanılamaz; birincil olarak önerilmez.
- **llama.cpp büyük yeni MoE'lerde yalnızca fork'larla çalışıyor.** "Yıllarca bakım" senaryosunda fork bağımlılığı risk. Ancak Qwen3.6 / gpt-oss gibi upstream'in desteklediği orta boy modeller için mükemmel bir "acil durum / degrade mod" motoru.

### Gaps
- vLLM'in Kimi K3, GLM-5.2/5.3 ve DeepSeek V4 Pro recipe sayfaları okunmadı; tam bayrak listeleri bu oturumda doğrulanmadı.
- SGLang'ın gpt-oss ve Qwen3.6 parser adları bu oturumda doğrulanmadı. Eğitim bilgisine göre muhtemelen gpt-oss için `gpt-oss`, Qwen3.6 için `qwen3_coder` + `qwen3`; doğrulanmalı.
- SGLang'ın son sürüm numarası ve tarihi (Kasım 2026) bulunamadı; v0.5.21 changelog'u tarihsiz.
- ExLlamaV3 ve LM Studio için 2026 kaynağı bulunamadı. LM Studio bir masaüstü GUI uygulaması; air-gapped sunucu servisi için uygun değil (çıkarım, doğrulanmadı).
- vLLM'de DeepSeek V4, GLM-5 ve MiniMax M3 streaming tool-call hatalarına özgü GitHub issue taraması yapılamadı; yalnızca SGLang tarafında bulundu. Bu, vLLM'de hata olmadığı anlamına gelmez.
- DeepSeek V4 Pro'nun parametre sayısı ve tek düğüm uygunluğu bu oturumda doğrulanmadı.

## 2. Nicemleme (FP8/NVFP4/MXFP4/AWQ/GGUF), KV-cache nicemleme, prefix caching, spekülatif kod çözme/MTP ve çok kullanıcılı throughput

### Takeaway
vLLM ve SGLang, aday modeller için FP8, NVFP4 ve MXFP4 checkpoint'lerini, FP8 KV cache'i ve MTP/DSpark tabanlı spekülatif kod çözmeyi destekliyor. Ancak birçok kombinasyon donanıma özgü: NVFP4 Blackwell'e, bazı kernel'ler SM100'e bağlı ve RTX PRO 6000 (SM120) bazı hızlı yollardan dışlanıyor. GGUF yalnızca llama.cpp/KTransformers dünyasında olgun. Multi-user throughput'ta continuous batching'li vLLM/SGLang, Ollama'yı açık farkla geçiyor.

### Cited Findings
- **DeepSeek V4 Flash checkpoint'leri:**
  - Base checkpoint'te MoE expert'leri FP4, geri kalanı FP8. NVFP4 varyantı NVIDIA ModelOpt re-quant (Blackwell).
  - RTX PRO 6000 (8×96 GB, SM120): 0731 TP8+EP ile çalışıyor, spekülatif kod çözmesiz doğrulanmış. DSpark için nightly imaj ve özel bir FlashInfer build'i gerekiyor.
  - SM120, SM100'ün FP4 indexer cache'ini ve `deep_gemm_mega_moe`'yu kullanamıyor.
  - Kaynak: [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)
- **MiniMax M3 boyutları:** BF16 1025G, MXFP8/INT8 ~513G, NVFP4/MXFP4 257G. M3.1-Flash: FP8 533G, NVFP4 285G — [vLLM MiniMax index](https://recipes.vllm.ai/MiniMaxAI)
- **Qwen3.6 boyutları:** 27B: BF16 65G, FP8 33G, NVFP4 27G. 35B-A3B: FP8 42G, NVFP4 21G — [vLLM Qwen index](https://recipes.vllm.ai/Qwen)
- **gpt-oss:** Varsayılan MXFP4. Blackwell'de FlashInfer MXFP4+MXFP8 MoE; v0.28.0+ ile FlashInfer TRTLLM MXFP4 yolu otomatik seçiliyor. Hopper'da `--kv-cache-dtype` ve FlashInfer MoE bayrakları olmadan çalıştırılıyor. RTX PRO 6000/SM120 recipe'te anılmıyor ("Ampere, Ada, RTX 5090 desteği devam eden iş") — [vLLM gpt-oss recipe](https://recipes.vllm.ai/openai/gpt-oss-120b)
- **KV cache nicemleme:**
  - v0.32.0: NVFP4 KV cache SM8x, SM12x ve SM90'a genişletildi. SM90'da `fp8_ds_mla` GLM-5.3-Flash'a %31'e kadar daha fazla çıktı throughput'u veriyor. GLM-5.3, SM100'de varsayılan olarak FP8 KV cache kullanıyor.
  - v0.33.0: GLM-5.3-Flash varsayılan FP8 KV cache.
  - Kaynak: [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **Prefix caching:** Kimi K3 cookbook 1M bağlamı prefix caching ile destekliyor — [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3). Bir vLLM kullanıcısı CPU RAM büyümesinin yalnızca prefix caching kapatılınca durduğunu bildirdi; bkz. bölüm 5 — [vLLM #28726](https://github.com/vllm-project/vllm/issues/28726)
- **Spekülatif kod çözme:**
  - v0.34.0: Suffix decoding Model Runner V2'de; `register_speculative_method` plugin API'si; draft KV cache hedefin dtype'ını takip ediyor.
  - v0.33.0: Lookahead block hash'leri varsayılan açık; MTP draft'ları Transformers backend'inde çalışıyor.
  - v0.32.0: Birleşik DeepSeek V4 + MTP drafting.
  - Kaynak: [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **DeepSeek V4 Flash 0731 DSpark:** 7 spekülatif token, `draft_sample_method: probabilistic` — [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)
- **SGLang Kimi K3:** DSPARK (7 token) ve DFLASH (yalnızca Blackwell). Hız rakamları `SGLANG_SIMULATE_ACC_LEN=4.5` ile simüle edilmiş, ölçülmüş acceptance değil — [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3)
- **GLM-5.1:** MTP için `--speculative-config.method mtp` ve 3 token; tool calling ile birlikte latest main gerekiyor — [vLLM GLM-5.1 recipe](https://recipes.vllm.ai/zai-org/GLM-5.1.md)
- **v0.34.0 kaldırmaları:** `fp_quant` checkpoint'leri artık yüklenmiyor; Marlin W4A8 kaldırıldı, yerine `--quantization humming` geldi — [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **Throughput:** Ollama'nın throughput'u eşzamanlılıkla düz kalıyor, vLLM'inki ölçekleniyor (Red Hat, 2025) — [Red Hat](https://developers.redhat.com/articles/2025/08/08/ollama-vs-vllm-deep-dive-performance-benchmarking). Bir 2026 testi 8 eşzamanlı istekte 371.63 tok/s'ye karşı 10.86 tok/s raporladı (ikincil; rakamlar kaynaklar arasında değişiyor) — [Hostinger via search](https://www.hostinger.com/ca/tutorials/?p=152545)

### Inferences
- **RTX PRO 6000 seçilirse:** "Recipe'te doğrulanmış" kombinasyonlar az; DeepSeek V4 Flash 0731 spekülatif kod çözmesiz doğrulanmış. Spekülatif kod çözme ve FP4 hızlı yolları SM100 (B200/B300) lehine. GPU seçiminde bu, B200 için bir artı; ancak maliyet bu araştırmanın kapsamı dışında.
- **Hopper (H100/H200) seçilirse:** NVFP4 yok. FP8 checkpoint'ler kullanılır (MXFP4 expert'ler Hopper'da FP8'e düşürülüyor; v0.33.0 Humming notu). Bellek bütçesi buna göre hesaplanmalı.
- **Kodlama ajanı iş yükü** (uzun sistem prompt'u + tekrarlanan repo bağlamı) prefix caching'den çok fayda görür. Ancak bellek sızıntısı raporları nedeniyle uzun süreli testte izlenmeli.
- **GGUF yolu** yalnızca llama.cpp'yi yedek/degrade mod olarak kullanırken anlamlı; ana yol FP8/NVFP4 safetensors olmalı.

### Gaps
- Aday modeller için eşzamanlı kullanıcı sayısına göre ölçülmüş (ör. 10–50 kullanıcı, 128K bağlam) tek düğüm throughput benchmark'ı bulunamadı.
- AWQ'nun 2026'daki durumu (aday modeller için AWQ checkpoint'i var mı) araştırılamadı.
- MiniMax M3 / GLM-5.x için RTX PRO 6000 (SM120) doğrulaması bulunamadı.

## 3. GPU sunucuları için Windows mu Linux mu?

### Takeaway
**GPU sunucuları Linux (Ubuntu LTS) olmalı.** vLLM, SGLang ve TensorRT-LLM resmi olarak yalnızca Linux'u destekliyor. Belirleyici bulgu: NVIDIA'nın CUDA on WSL kılavuzu, WSL2'de GPU hızlandırmanın **WDDM modu gerektirdiğini ve veri merkezi GPU'larında (H100/H200/B200) bulunmadığını** söylüyor. Yani bu GPU'larla WSL2 seçeneği yok. CUDA forward compatibility de yalnızca Linux'ta. Native Windows vLLM build'leri topluluk fork'ları; upstream'in gerisinde ve tek bakımcıya bağımlı.

### Cited Findings
- vLLM docs: "vLLM does not support Windows natively". Gerekli OS Linux; Windows kullanıcıları için WSL ya da topluluk fork'ları öneriliyor — [vLLM GPU install](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)
- **CUDA on WSL User Guide (v13.5, 2 Kas 2026):**
  - GPU hızlandırma WDDM modu gerektiriyor; "TCC modundaki RTX GPU'larda veya veri merkezi GPU'larında mevcut değil".
  - Pinned system memory sınırlı.
  - Docker'da yalnızca `--gpus all` destekleniyor; GPU indeksi seçilemiyor.
  - NVML eksik: GPU kullanımı ve aktif süreç sorguları yok; ECC/persistence ayarı yok.
  - Unified memory tam değil.
  - WSL içine Linux sürücüsü kurulmamalı.
  - Kaynak: [NVIDIA CUDA on WSL](https://docs.nvidia.com/cuda/wsl-user-guide/index.html)
- **CUDA forward compatibility:** Yalnızca Linux dağıtımları (Ubuntu/Debian, RHEL, SLES…) listeleniyor, Windows yok. GPU'lar: veri merkezi GPU'ları ve "select NGC Server Ready SKUs of RTX cards"; GeForce yok — [NVIDIA Forward Compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/forward-compatibility.html)
- **Topluluk native Windows build'leri:**
  - SystemPanic/vllm-windows: bir kaynağa göre 30 Nis 2026 tarihli v0.20.0, NCCL ve TP/PP'li ilk native Windows sürümü.
  - aivrar/vllm-windows-build: vLLM 0.33.0 (Python 3.13, CUDA 13.0) wheel'i; "No WSL or Docker", deneysel özellikler.
  - devnen/vllm-windows: SystemPanic 0.19.0 üzerine üç Windows'a özgü yama (Gloo için CPU-relay, Qwen3 reasoning parser, wildcard model adı).
  - Kaynaklar: [fazm.ai özet](https://fazm.ai/t/vllm-windows-support-2026), [aivrar/vllm-windows-build](https://github.com/aivrar/vllm-windows-build), [devnen/vllm-windows](https://github.com/devnen/vllm-windows), [dasroot](https://dasroot.net/posts/2026/05/run-vllm-natively-windows-without-wsl/)
- **WSL2 performansı:** NVIDIA, büyük iş yüklerinde native'e yakın (Blender'da %1 içinde, en kötü kısa-kernel durumunda ≥%90) diyor — [NVIDIA blog](https://developer.nvidia.com/blog/leveling-up-cuda-performance-on-wsl2-with-new-enhancements). Bir blog, WSL2'nin native Linux'tan ~1 GB fazla VRAM tükettiğini raporladı (tek kaynak, ikincil) — [zenvanriel](https://zenvanriel.com/ai-engineer-blog/wsl2-falls-short-local-ai-development)
- **WSL2'de vLLM sleep mode:** Kullanıcı sorusu var; yanıt otoriter değil — [discuss.vllm.ai](https://discuss.vllm.ai/t/window10-wsl2-vllm/2735.md)
- **Docker Model Runner:** Docker, Model Runner'ın Windows'ta vLLM desteklediğini duyurdu. İçerik bu oturumda alınamadı (fetch engellendi); ayrıntılar doğrulanmadı — [Docker blog](https://www.docker.com/blog/docker-model-runner-vllm-windows)
- **llama.cpp Windows:** CUDA 13.5 (`win-cuda-13.5-x64`) ve eski sürücüler için CUDA 12.4 zip build'leri var (14 Kas 2026 tarihli build; ikincil) — [freakyjolly](https://freakyjolly.com/install-llama-cpp/), [mitsuharu builder PR](https://github.com/mitsuharu/llama.cpp-windows-gpu-builder/pull/23)
- **Kimi K3 cookbook:** Yalnızca Linux tabanlı `lmsysorg/sglang` imajları ve `uv pip` kurulumu veriyor — [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3)

### Inferences
- **H100/H200/B200 seçilirse** Windows'ta seçenekler yalnızca native topluluk fork'u (vLLM) veya llama.cpp. WSL2 bu GPU'larda çalışmaz. Bu, Windows kararını fiilen kapatıyor.
- **RTX PRO 6000 Blackwell (workstation)** WDDM'de çalışabildiği için WSL2 teorik olarak mümkün. Ancak:
  - Pinned memory sınırı ve NVML eksikliği izleme ile kararlılığı zayıflatır.
  - Docker'da GPU seçilemez.
  - SGLang ve TRT-LLM Windows'ta yok.
  - Topluluk vLLM fork'ları upstream'in birkaç sürüm gerisinde (ör. 0.19/0.20 tabanlı fork'lar). DeepSeek V4 (min 0.25.0) ve MiniMax M3 (min 0.24.0) bu fork'larda muhtemelen çalışmaz.
  - "Server Edition" kartların WDDM/TCC/MCDM varsayılanı doğrulanmadı.
- **Şirketin Windows ortamı korunabilir.** İstemciler (IDE, ajan, gateway) Windows'ta kalır; GPU sunucuları "appliance" gibi Ubuntu LTS + Docker ile yönetilir. Bakımcının Linux bilgisi gereksinimi bir eğitim/runbook maliyetidir, ama Windows yolunun teknik riskinden çok daha düşüktür.
- **Forward compatibility Linux'ta.** Yıllarca güncellenmeyecek bir sistemde, ileride daha yeni CUDA isteyen bir motor imajını eski sürücüde çalıştırmanın tek resmi yolu cuda-compat. Bu da Linux lehine bir argüman.

### Gaps
- Docker Model Runner'ın Windows'ta vLLM'i nasıl çalıştırdığı (muhtemelen WSL2 üzerinden) ve çoklu GPU/tool calling desteği doğrulanamadı.
- WSL2'de çoklu GPU tensor parallel (NCCL) için benchmark veya hata raporu bulunamadı.
- RTX PRO 6000 Blackwell Server Edition'ın sürücü modu (WDDM/TCC/MCDM) ve NGC Server Ready listesinde olup olmadığı doğrulanmadı. Forward compat uygunluğu için önemli.
- SGLang'ın Windows desteği hakkında birincil kaynak bulunamadı. Linux-only varsayımı eğitim bilgisine dayanıyor.

## 4. Çevrimdışı kurulum, sürüm sabitleme ve "eve telefon eden" / ilk çalıştırmada indirme ya da JIT derleme yapan bileşenler

### Takeaway
vLLM tamamen çevrimdışı çalıştırılabilir. Bunun için resmi Docker imajı (`vllm/vllm-openai:vX`) internetli bir hazırlık makinesinde şu adımlarla "pişirilmeli":
- Model `hf download` ile ve sabit revision ile indirilir.
- FlashInfer kernel'leri `vllm download-kernels` ile önceden kurulur (v0.32.0+; v0.34.0 CUDA imajında Dockerfile'da zaten kurulu).
- torch.compile cache'i aynı donanımda ısıtılıp kopyalanır.
- gpt-oss için tiktoken dosyaları `TIKTOKEN_ENCODINGS_BASE` ile yerelleştirilir.

Çalışma zamanında `HF_HUB_OFFLINE=1`, `VLLM_NO_USAGE_STATS=1`, `VLLM_HAS_FLASHINFER_CUBIN=1` ve `--enable-offline-docs` ayarlanmalı, ve `--network none` ile kabul testi yapılmalı. CUDA 13 imajları R580+ sürücü istiyor.

### Cited Findings
- **Resmi doküman:** Her vLLM kurulumu veya yükseltmesinden sonra `vllm download-kernels` çalıştırılmalı. Yoksa kernel'ler başlangıçta derleniyor; Hopper ve Blackwell'de birkaç dakika ekliyor — [vLLM GPU install](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)
- **CUDA 13 Docker imajları:** "R580 or newer driver" gerekiyor; compatibility mode R535/R570 host sürücülerini destekliyor. Wheel'ler için CUDA sürümünde çelişki var: doküman (8 Eki 2026) varsayılanı CUDA 12.9 diyor, v0.33.0 sürüm notu ise 12.9'un bırakıldığını ve yalnızca 13.0 kaldığını söylüyor — [vLLM GPU install](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/); çelişki: [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **Yeni ortam şartı:** vLLM'in derlenmiş kernel'leri başka CUDA/PyTorch build'leriyle ikili uyumsuz olabilir; temiz bir Python ortamı kullanılmalı — [vLLM GPU install](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)
- **flashinfer-jit-cache:** PyPI'da yayımlanmadı; CUDA'ya özgü indeksten geliyor (offline wheelhouse için aynalanmalı). Boyutu ~0.97 GB. Kernel sürümü FlashInfer sürümüne kilitli; uyuşmazsa import reddediliyor — [Unsloth PR #17063](https://github.com/unslothai/unsloth/pull/17063), [FlashInfer install](https://docs.flashinfer.ai/installation.html)
- **Particula Tech air-gap kılavuzu (5 Ağu 2026, güncelleme 25 Kas 2026; vLLM v0.26.0 snapshot'ı; tek üçüncü taraf kaynak)** — [particula.tech](https://particula.tech/blog/vllm-air-gapped-offline-deployment)
  - **Env değişkenleri:**
    - `HF_HUB_OFFLINE=1`: cache-only; eksik dosyada hata. `TRANSFORMERS_OFFLINE` artık legacy alias.
    - `HF_HUB_DISABLE_TELEMETRY=1`, `HF_HUB_DISABLE_UPDATE_CHECK=1`.
    - Symlink'siz kopya için `HF_HUB_DISABLE_SYMLINKS=1`.
    - `VLLM_NO_USAGE_STATS=1`, `VLLM_DO_NOT_TRACK=1` veya `DO_NOT_TRACK=1`; usage stats varsayılan olarak `https://stats.vllm.ai`'ye gidiyor.
    - `VLLM_HAS_FLASHINFER_CUBIN=1`: FlashInfer'in NVIDIA artifactory probe'unu (5 sn timeout'lu GET) atlıyor. Probe başarısız olursa vLLM TRTLLM attention'ı kullanmayı bırakıyor.
  - **Bayraklar:**
    - `--enable-offline-docs`: yoksa `/docs` Swagger'ı CDN'den çekiyor.
    - `--trust-remote-code`: modelleme kodunu çekiyor; kaçınılmalı veya kod vendor'lanmalı.
    - `--revision`: Hub revision'ını sabitliyor.
  - **Kopyalanacak cache'ler:**
    - `$HF_HOME/hub`, `$HF_HOME/xet`, `$HF_HOME/assets`.
    - `~/.cache/vllm` (`VLLM_CACHE_ROOT`, `torch_compile_cache` dahil; hedefle aynı donanımda ısıtılmalı).
    - `~/.config/vllm`.
  - **İlk offline çalıştırmada bilinen hatalar:**
    - Yerel yol verilse bile bazı modellerde inference sırasında Hub çağrısı (Gemma issue #39039, `HF_HUB_OFFLINE=1` ile crash).
    - Native olmayan `model_type` için `AutoConfig.from_pretrained` çağrısı.
    - Firewall DROP kuralında her engellenen çağrı ~10 sn takılıyor; REJECT'te anında hata veriyor.
    - İstek içindeki medya URL'leri çalışma zamanında çekiliyor.
  - **Test kapısı:** Önce `docker run --network none` + `--load-format dummy`, sonra tam ağırlıkla `--network none`.
  - **Güvenlik:** CVE-2026-22778 (CVSS 9.8, kritik RCE), vLLM 0.8.3–0.14.0'ı etkiliyor; 0.14.1'de düzeltildi.
- **gpt-oss / tiktoken:** Harmony tokenizer'ı tiktoken vocab dosyasını OpenAI CDN'inden indiriyor ve offline'da başarısız oluyor. Çözüm: dosyaları önceden indirip `TIKTOKEN_ENCODINGS_BASE` ile göstermek — [vLLM gpt-oss recipe](https://recipes.vllm.ai/openai/gpt-oss-120b), [Ray docs](https://docs.ray.io/en/master/_collections/serve/tutorials/deployment-serve-llm/gpt-oss/README.html), [NVIDIA forum](https://forums.developer.nvidia.com/t/issue-with-run-gpt-oss-120b-in-vllm/346224/12). Bir blog, tiktoken'ın dosyaları SHA1 hash adıyla cache'lediğini ve `o200k_base` hash'ini veriyor; tek kaynak, doğrulanmadı — [ai-muninn](https://ai-muninn.com/en/blog/part2-gpt-oss-120b-serve-script)
- **DeepSeek V4 ve `--trust-remote-code`:** Recipe komutu `--trust-remote-code` kullanıyor. `--tokenizer-mode deepseek_v4` yerleşik encoding'i uyguluyor, yardımcı script gerekmiyor — [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)
- **Kimi K3:** `--trust-remote-code` ve özel branch/dev imajları kullanıyor — [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3)
- **CUDA forward compat:**
  - Paket adı `cuda-compat-<major>-<minor>`; `/usr/local/cuda-X.Y/compat/` altına kuruluyor ve `LD_LIBRARY_PATH` gerektiriyor.
  - Base sürücü minimumları: `cuda-compat-13-x` için r580+, 12.x için r525+.
  - Yalnızca Linux; veri merkezi GPU'ları ve NGC Server Ready RTX SKU'ları.
  - Daha yeni sürücülerde compat paketi desteklenmiyor.
  - Hata kodları: 803 (`CUDA_ERROR_SYSTEM_DRIVER_MISMATCH`) ve 804.
  - Kaynak: [NVIDIA Forward Compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/forward-compatibility.html)
- **Docker etiketleri:** `vllm/vllm-openai:v<version>` etiketli imajlar var (v0.32.0'da CUDA 12.9 ve Ubuntu 24.04 varyantları da vardı); v0.33.0+'da `vllm/vllm` alias'ı da yayımlanıyor — [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **llama.cpp Windows:** Önceden derlenmiş zip'ler (CUDA DLL'leriyle) var. NVIDIA'nın playbook'u CUDA 13.4 DLL'lerini ayrıca indirmeyi tarif ediyor — [build.nvidia.com](https://build.nvidia.com/playbooks/running-llamacpp), [freakyjolly](https://freakyjolly.com/install-llama-cpp/)

### Inferences
- **Önerilen offline paket (Linux).** Her motor sürümü için bir "release bundle":
  - `docker save` ile kaydedilmiş resmi imaj tar'ı ve SHA256 özeti. FlashInfer kernel'leri içinde mi kontrol edilmeli; v0.34.0+ CUDA imajında kurulu, eski imajda `vllm download-kernels` katmanı eklenmeli.
  - HF snapshot dizini (`--local-dir`, sabit revision, `hub` + `xet` + `assets`).
  - Isıtılmış `~/.cache/vllm` (torch_compile_cache), tiktoken dosyaları ve chat template dosyası.
  - Systemd / docker-compose dosyaları ve bir kabul test script'i (streaming tool-call senaryoları dahil).
- **Sürücü sabitleme.** Sürücü seçimi imaj seçimini kısıtlar. CUDA 13 imajları R580+ istiyor; yıllarca sürücü güncellenmeyecekse ilk kurulumda seçilen hedef motor sürümlerini destekleyen bir veri merkezi sürücü dalı kurulmalı. İleride daha yeni CUDA isteyen bir imaj gelirse cuda-compat (yalnızca Linux) devreye girer. NVIDIA LTSB/production branch politikası bu oturumda doğrulanmadı.
- **İstemci tarafı.** Ajan/IDE istemcilerinin istek içinde URL (görsel vb.) göndermemesi gerekir; aksi halde çalışma zamanı egress denemesi olur. Firewall REJECT kuralı DROP'tan iyidir (10 sn takılmalar yerine anında hata).
- **`--trust-remote-code` gerektiren modeller** (DeepSeek V4, Kimi K3), kodun HF snapshot'ta bulunduğundan ve versiyonlandığından emin olunarak çalıştırılmalı.
- **"Wheelhouse" (pip) yolu** Docker'a göre daha kırılgan: torch, triton, flashinfer-cubin, flashinfer-jit-cache (PyPI dışı indeks) ve CUDA'ya bağlı wheel'ler. Tek bakımcı için Docker imajı + `docker load` önerilir.

### Gaps
- Triton kernel cache'i (`~/.triton`) ve CUDA graph yakalamanın offline davranışı için birincil kaynak bulunamadı. CUDA graph'lar her başlangıçta yeniden yakalanır ve ağ gerektirmez (eğitim bilgisi, doğrulanmadı).
- SGLang'ın offline/air-gapped gereksinimleri (ör. ilk çalıştırmada JIT/DeepGEMM derlemesi, kernel indirmeleri) araştırılamadı.
- tiktoken cache anahtarının tam biçimi (dosya içeriği mi, URL'nin SHA1'i mi) ve openai-harmony Rust kütüphanesinin hangi env değişkenini okuduğu doğrulanamadı.
- NVIDIA'nın 2026 veri merkezi sürücü dalları (R580 LTSB mi, R590/R600 mü) ve destek süreleri bulunamadı.

## 5. Operasyon: sağlık endpoint'leri, graceful restart, bellek sızıntıları, önerilen kararlı sürümler, servis olarak çalıştırma

### Takeaway
vLLM her iki haftada bir breaking change içeren sürümler çıkarıyor (V1 runner'ın kaldırılması, `gpu_memory_utilization` varsayılanı, CORS, `max_tokens` semantiği). Bu yüzden air-gapped bir sistemde **tek bir sürümü dondurup** yalnızca test edilmiş paketlerle güncellemek şart. Belgelenmiş bellek sızıntıları özellikle prefix caching, multimodal ve disaggregated (NIXL/UCX) yollarda görülüyor. Uzun süreli soak testi ve planlı periyodik yeniden başlatma (watchdog) önerilir.

### Cited Findings
- **Breaking change'ler:**
  - v0.34.0: Model Runner V1 kaldırıldı; `gpu_memory_utilization` varsayılanı 1.0 (kullanıcıların bunu ayarlamayı bırakması öneriliyor); extensible KV cache warmup sonrası boş belleğe göre boyutlanıyor; bazı H200 modellerinde %6–18 decode gecikme artışı.
  - v0.33.0: Generation duraklatılmışken gelen istekler HTTP 503 alıyor.
  - v0.32.0: CORS varsayılan kısıtlı; `max_tokens` bağlamdan ayrılmıyor; Responses API reasoning stream event adları değişti.
  - Kaynak: [vLLM Releases](https://github.com/vllm-project/vllm/releases)
- **Bellek sızıntıları:**
  - vLLM issue #28726 (Qwen2-VL-2b): istek yokken bile CPU RAM artıyor; yalnızca prefix caching kapatılınca stabil — [vLLM #28726](https://github.com/vllm-project/vllm/issues/28726)
  - Mistral (Ocak 2026): NIXL/UCX ile disaggregated prefill/decode'da dakikada ~400 MB sistem belleği sızıntısı; UCX hook'larına kadar izlendi — [Mistral blog](https://mistral.ai/news/debugging-memory-leak-in-vllm)
  - GLM4.5V'de bellek sızıntısı; o dönemde çözüm V0'a dönmekti (eski thread) — [discuss.vllm.ai](https://discuss.vllm.ai/t/glm4-5-v-memory-leak-on-inference/1471)
  - Akademik bir 36 saatlik karşılaştırma vLLM'de sürekli bellek kayması (drift) raporluyor — [arXiv 2606.11916](https://arxiv.org/html/2606.11916)
- **Sürüm önerileri:**
  - GLM-5.1 recipe'i en iyi doğruluk için 0.19.0 stable öneriyor, glm47 reasoning parser'ı ise ≥0.24.0 istiyor (iç çelişki) — [vLLM GLM-5.1 recipe](https://recipes.vllm.ai/zai-org/GLM-5.1.md)
  - DeepSeek V4 Flash 0731 bir kullanıcıda 4×H100'de v0.26.0 ile çalıştı, v0.27.0 ile çalışmadı — [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)
- **llama-server:** Prometheus metrikleri ve slot izleme endpoint'i var (ikincil) — [dev.to](https://dev.to/thurmon_demich/ollama-vs-llamacpp-vs-vllm-which-should-you-use-in-2026-10gp)
- **Güvenlik:** CVE-2026-22778 (RCE, 0.8.3–0.14.0) — [particula.tech](https://particula.tech/blog/vllm-air-gapped-offline-deployment). Sentinelone veritabanında 2026 tarihli başka bir vLLM CVE'si listeleniyor (CVE-2026-94627); içeriği okunmadı — [SentinelOne](https://www.sentinelone.com/vulnerability-database/cve-2026-94627/)

### Inferences
- **Servis olarak çalıştırma (Linux):**
  - Docker container'ı `--restart unless-stopped` veya bir systemd unit'i (`docker run` sarmalayıcı, `Restart=always`) ile çalıştırılır.
  - Sağlık kontrolü için `/health` ve `/v1/models` yoklanır; Prometheus `/metrics` scrape edilir (endpoint adları doğrulanmadı, bkz. Gaps).
  - CPU RAM / VRAM trendi izlenir. Bellek sızıntısı riskine karşı bakım penceresinde haftalık planlı restart iyi bir pratik.
- **Graceful restart:** v0.33.0'daki "duraklatılmışken 503" davranışı, önüne bir gateway/load balancer konduğunda (bölüm 6) yedek motora yönlendirmeyi kolaylaştırır.
- **Sürüm seçimi önerisi:** En son sürüm (v0.34.0) değil; seçilen model(ler) için recipe'in doğruladığı ve en az bir yama sürümü çıkmış bir vLLM sürümü dondurulmalı. Örnek: DeepSeek V4 Flash 0731 için recipe imajı v0.28.0. Yeni sürüme geçiş yalnızca aynı donanımlı bir hazırlık sisteminde 72 saatlik soak + tool-call regresyon testinden sonra yapılmalı.
- **Windows service:** Windows yolu seçilmeyeceği için yalnızca llama.cpp için anlamlı. `llama-server.exe` NSSM/WinSW gibi bir sarmalayıcıyla servis yapılabilir (genel bilgi, doğrulanmadı).

### Gaps
- vLLM v0.34'te `/health`, `/ping`, `/metrics`, `/v1/models` endpoint'lerinin kesin listesi ve "sleep mode / pause-resume" API'leri bu oturumda birincil kaynaktan doğrulanmadı.
- vLLM ve SGLang'ın SIGTERM'de uçuştaki istekleri boşaltma (drain) davranışı bulunamadı.
- SGLang için bellek sızıntısı ve uzun süreli kararlılık raporları araştırılamadı.
- #28726 ve NIXL sızıntısının güncel durumu (kapandı mı) doğrulanmadı.

## 6. OpenAI uyumlu yönlendiriciler / ağ geçitleri (LiteLLM lisansı, vLLM router, SGLang router)

### Takeaway
LiteLLM'in çekirdek proxy'si ve SDK'sı MIT lisanslı ve ücretsiz self-host edilebiliyor. Ancak 5 kullanıcıdan fazla SSO, audit log, SCIM, JWT auth, gelişmiş RBAC ve resmi "air-gapped deployment" Enterprise (ticari lisans) özellikleri olarak listeleniyor. vLLM ve SGLang'ın kendi router'ları bu oturumda yeterince araştırılamadı.

### Cited Findings
- LiteLLM'in açık kaynak gateway'i ücretsiz self-host edilebiliyor; Enterprise katmanı governance, güvenlik ve destek ekliyor. Air-gapped dağıtım Enterprise özelliği olarak listeleniyor, ama aynı sayfa açık kaynak katmanını "self-hosted · air-gap available" diye etiketliyor (belirsiz) — [LiteLLM pricing](https://www.litellm.ai/pricing), [LiteLLM enterprise](https://www.litellm.ai/enterprise)
- SSO 5 kullanıcıya kadar ücretsiz, sonrası Enterprise lisans anahtarı gerektiriyor; audit log, SCIM, JWT auth ve gelişmiş RBAC Enterprise — [LiteLLM Enterprise docs](https://docs.litellm.ai/docs/enterprise)
- Çekirdek MIT, enterprise özellikleri ayrı ticari lisans altında (ikincil; rakip firma kaynağı, taraflı olabilir) — [TrueFoundry review](https://www.truefoundry.com/blog/a-detailed-litellm-review-features-pricing-pros-and-cons-2026)
- "vLLM Semantic Router" vLLM'den ayrı bir proje; yük altında bellek sızıntısı issue'su var (#2222) — [goodfirstissue](https://goodfirstissue.org/vllm-project/semantic-router/issues/2222)

### Inferences
- **Birincil/yedek motor geçişi** (ör. vLLM düşerse SGLang'a veya llama.cpp degrade moduna) için bir gateway gerekli. Air-gapped ortamda LiteLLM'in MIT çekirdeğiyle fallback/retry routing yapılabilir. LiteLLM'in ileride "phone-home" yapan bir lisans kontrolü olup olmadığı ayrıca doğrulanmalı.
- **Kimlik doğrulama:** Şirketin Windows/AD ortamında SSO istenirse ve kullanıcı sayısı 5'i aşarsa LiteLLM Enterprise lisansı gerekir. Alternatif: gateway'de basit API key + reverse proxy (nginx) ile AD dışı yetkilendirme.
- **Basit gerekim:** Yalnızca 2 backend arasında sağlık kontrollü failover gerekiyorsa nginx/HAProxy gibi bir L7 proxy de yeterli olabilir. Bu, tek bakımcı için daha az hareketli parça demek.

### Gaps
- vLLM'in kendi router'ı (vLLM production-stack router / "vllm-router") ve SGLang router'ı (sgl-router / model gateway) için 2026 durumu, lisansı ve tool-call streaming geçirgenliği araştırılamadı.
- LiteLLM proxy'nin offline çalışırken dış çağrı yapıp yapmadığı (telemetri, model fiyat listesi indirme vb.) doğrulanmadı.

## 7. Öneri sentezi: birincil motor, yedek motor ve GPU sunucu OS'i

### Takeaway
- **OS:** Ubuntu LTS (Linux) + Docker.
- **Birincil motor:** vLLM, sabitlenmiş resmi Docker imajıyla.
- **Sıcak yedek motor:** SGLang, aynı modelle ve sabitlenmiş imajla.
- **Soğuk / degrade yedek:** llama.cpp `llama-server`, daha küçük ve upstream'in desteklediği bir modelle (Qwen3.6-27B/35B-A3B veya gpt-oss-120b). Gerekirse Windows'ta da çalışabilir.
- **TensorRT-LLM** yalnızca B200 seçilirse ve ek performans gerekirse değerlendirilmeli; tek bakımcı için birincil olarak önerilmez.

### Cited Findings
- **vLLM:**
  - Aday modellerin hepsi için resmi recipe'ler var: DeepSeek V4 Flash, GLM-5.1, MiniMax M3, Qwen3.6, gpt-oss — [recipes.vllm.ai](https://recipes.vllm.ai/)
  - DeepSeek V4 Flash için 8×RTX PRO 6000'de doğrulanmış komut var — [vLLM DS-V4-Flash recipe](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)
  - Sürümlü Docker imajları (`vllm/vllm-openai:vX`) ve offline için `vllm download-kernels` var — [vLLM Releases](https://github.com/vllm-project/vllm/releases), [vLLM GPU install](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)
- **SGLang:** DeepSeek V4 (`deepseekv4`), GLM-5 (`glm47`), MiniMax M3 (`minimax-m3`) ve Kimi K3 (`kimi_k3`) için cookbook ve parser'lar var. Kimi K3 ve DeepSeek V4 için streaming / parser hataları belgelenmiş — [SGLang Kimi-K3](https://docs.sglang.io/cookbook/autoregressive/Moonshotai/Kimi-K3), [SGLang #45697](https://github.com/sgl-project/sglang/issues/45697), [SGLang PR #34050](https://github.com/sgl-project/sglang/pull/34050)
- **TensorRT-LLM:** DeepSeek V4 ve Kimi K3 yalnızca Blackwell'de; 1.3.0, 30 RC sonrası 13 breaking change ile çıktı — [TRT-LLM supported models](https://nvidia.github.io/TensorRT-LLM/models/supported-models.html), [dev.to](https://dev.to/wolfsea2357/tensorrt-llm-130-is-final-after-30-release-candidates-the-13-breaking-changes-to-audit-before-57nm)
- **llama.cpp:** DeepSeek V4, MiniMax M3 ve GLM-5.3-Flash için fork gerekiyor; Windows CUDA build'leri hazır — [HF discussion](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash/discussions/24), [DataCamp](https://www.datacamp.com/tutorial/how-to-run-minimax-m3-locally), [freakyjolly](https://freakyjolly.com/install-llama-cpp/)
- **WSL2 / Windows:** WSL2 veri merkezi GPU'larında yok; forward compat yalnızca Linux'ta — [NVIDIA CUDA on WSL](https://docs.nvidia.com/cuda/wsl-user-guide/index.html), [NVIDIA Forward Compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/forward-compatibility.html)

### Inferences
- **Neden vLLM birincil:**
  - En geniş model ve donanım kapsamı (RTX PRO 6000 doğrulaması dahil).
  - En olgun offline belgeleri (download-kernels, offline-docs, usage stats kapatma).
  - Her parser için resmi, sürümlü recipe'ler.
  - OpenAI uyumlu API'de strict tool calling.
  - Topluluk büyüklüğü; tek bakımcının sorun çözmesini kolaylaştırır.
- **Neden SGLang yedek:**
  - Aynı modelleri bağımsız bir kod tabanı ve bağımsız parser implementasyonlarıyla çalıştırır. Bir vLLM regresyonu (ör. parser veya sürüm hatası) SGLang'ı büyük olasılıkla etkilemez; gerçek bir "redundancy" sağlar.
  - Aynı Docker/Linux operasyon modeli.
  - Dezavantaj: parser adları farklı ve bazı streaming hataları var. Kabul testleri her iki motor için ayrı koşulmalı.
- **Neden llama.cpp üçüncü katman:**
  - Tek statik binary ve GGUF dosyası; sıfır Python bağımlılığı.
  - Windows'ta native CUDA build'i var.
  - Ana motor ve gateway çökse bile bir mühendis iş istasyonunda dahi ayağa kaldırılabilir.
  - Ancak büyük adaylar için upstream desteği yok; bu yüzden degrade modda daha küçük bir model kullanılmalı.
- **Model önerisine etkisi (bu araştırmanın kapsamı değil, ama motor açısından):**
  - Motor tarafında en az riskli tek düğüm adayları DeepSeek V4 Flash, MiniMax M3 (NVFP4/FP8), Qwen3.6 ve gpt-oss-120b. Hem vLLM hem SGLang desteği ve recipe'leri var.
  - GLM-5.1 FP8 8×H200 gerektiriyor; recipe'te sürüm çelişkileri var.
  - Kimi K3 tek düğüm için uygun değil.
- **OS gerekçesi özet:**
  1. Resmi motor desteği yalnızca Linux.
  2. WSL2 H100/H200/B200'de çalışmıyor.
  3. Forward compat yalnızca Linux'ta.
  4. Windows fork'ları upstream'in gerisinde ve DeepSeek V4 / MiniMax M3 için gereken minimum sürümleri karşılamıyor olabilir.
  5. Docker imajı `save`/`load` ile tam sabitleme Linux'ta doğal.

### Gaps
- vLLM ile SGLang arasında aynı model ve aynı donanımda streaming tool-call doğruluk karşılaştırması (ör. BFCL veya ajan benchmark'ı) bulunamadı. Kabul testiyle yerinde ölçülmeli.
- "Recommended stable version" listesi hiçbir motor için resmi olarak yayımlanmış değil (bulunamadı). vLLM'de LTS sürüm kavramı yok gibi görünüyor; doğrulanmadı.
