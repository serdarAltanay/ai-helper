# Kalıcı çevrimdışılıkta gömülü C++ ajanını ayakta tutmak

Aralık 2026 itibarıyla tek bir 8-GPU düğüme sığan en güçlü açık ağırlıklı kodlama ajanı **GLM-5.3**'tür. 753B parametreli bir MoE olan model, bağımsız Terminal-Bench 4.0 ölçümünde 41,9 alıyor ve 8×H200 ile 8×B200 üzerinde resmî FP8 tarifiyle vLLM'de çalışıyor. Ancak lisansı MIT değil, MIT'e çok yakın özel bir "GLM-5.3 License"; bu yüzden yazılı hukuk onayı gerekiyor. Kalite olarak yakın duran **MIT lisanslı DeepSeek ailesi** (V4.1-Flash-1017 ya da kurulumu doğrulanmış V4-Pro-0813) doğal yedektir. Kurum yalnızca OSI onaylı lisans kabul ediyorsa birincil model de bu aileden seçilmelidir.

En güçlü açık model olan Kimi K3.1 Pro (67,2) 1,56 TB ağırlığıyla önerilen donanımların hiçbirine sığmıyor. MiniMax M3 ailesi ise ticari olmayan izin ve askerî kullanım yasağı yüzünden elenmeli. 8×H100 ile 4×/8× RTX PRO 6000 seçenekleri GLM-5.3'ü resmî olarak taşıyamıyor; bu donanımlar GLM-5.3-Flash ve DeepSeek V4-Flash sınıfında (ikisi de MIT) kalıyor. Dolayısıyla donanım seçimi hem kalite tavanını hem de bir GPU kaybında hangi modele düşüleceğini doğrudan belirliyor.

Destek rollerinin tamamı Apache/MIT lisanslı modellerle doldurulabiliyor:
- **Sohbet ve görsel girdi:** Qwen3.8-27B
- **Hızlı işler:** düşünmesi kapalı Qwen3.6-35B-A3B
- **Otomatik tamamlama:** Qwen2.5-Coder-7B taban modeli
- **RAG:** Qwen3-Embedding ve Qwen3-Reranker
- **Doküman ayrıştırma:** Docling ve PaddleOCR-VL

GPU sunucuları Linux olmalı, çünkü WSL2 veri merkezi GPU'larında çalışmıyor. Birincil motor vLLM, bağımsız kod tabanına sahip SGLang yedek, tek binary'li llama.cpp ise acil durum motoru olarak kurulmalı.

Gömülü C++ başarımını model seçiminden çok kapalı döngü belirliyor. Etkileşimli emülatör testi geçme oranını %79,9'dan %89,1'e çıkarıyor; büyük MoE'lere LoRA uygulamanın faydasına dair ise kanıt yok. Birden fazla PC tek bir modeli birlikte koşturabilir, ama sıradan Ethernet üzerinde bu hız değil yalnızca kapasite kazandırır. Çok kullanıcılı ölçekleme için doğru desen, bağımsız replikalar ve önlerinde bir gateway'dir.

Kalıcı air-gap'te asıl risk modelin eskimesi değil; sürücü, CUDA, imaj, checkpoint ve parser zincirinin bir halkasının kırılmasıdır. Bu zincir tek bir "platform sürümü" olarak dondurulmalı, aynı SKU'dan yedek GPU tutulmalı ve arşiv SSD yerine HDD/LTO üzerinde birden çok kopya halinde saklanmalıdır.

> **İşaretler:** **[doğrulanmadı]** = yalnızca arama özetinde veya tek bir ikincil kaynakta görülen bilgi. **[ikincil]** = blog veya aggregator kaynaklı sayı. **[çıkarım]** = kaynaklardan türetilen yorum ya da hesap. **[çelişki]** = kaynaklar arasında tutarsızlık. Aksi belirtilmedikçe benchmark sayıları üreticinin kendi beyanıdır.

## Sığan en güçlü model GLM-5.3, en güçlüsü hiçbir aday düğüme sığmıyor

Aralık 2026'da büyük açık ağırlıklı kodlama katmanında yedi aile öne çıkıyor:
- **Z.ai GLM-5.3:** HF yayını 27 Ağustos 2026; 753B toplam, ~39–40B aktif parametre; MoE ve DSA seyrek dikkat; 1M bağlam. GLM-5.2 ile aynı tabanı kullanıyor ve kazancın tamamı post-training'den geliyor ([HF GLM-5.3](https://huggingface.co/zai-org/GLM-5.3-BF16); [NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4)).
- **DeepSeek:** genel erişim sürümleri V4-Pro-0813 (1,6T/49B) ve yeni Causal Encoder–Decoder mimarisiyle gelen **V4.1-Flash-1017**. İkincisinde 552B omurgaya 196B'lık Engram koşullu belleği ekleniyor; prefill'de 8B, decode'da 16B parametre aktif; yerel görsel girdi destekleniyor ([HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813); [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash)). V4.1-Pro ağırlıkları yayımlanmadı ve DeepSeek bir tarih vermiyor ([DeepSeek API haberleri](https://api-docs.deepseek.com/news/news260910)).
- **Moonshot Kimi K3.1 Pro:** 2,8T/104B. Ağırlıklar 4 Kasım'da yayımlandı; bazı haberler 5 Kasım diyor **[çelişki]** ([TechNode](https://technode.com/2026/11/05/moonshot-ai-releases-kimi-k3-1-pro-model-weights/)).
- **Xiaomi MiMo-V2.6-Pro:** 1,02T/42B ([HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL)).
- **MiniMax M3 / M3.1-Flash:** ~428B/~23B ([HF MiniMax-M3](https://huggingface.co/MiniMaxAI/MiniMax-M3)). Bir motor notu bu değeri 427B/26B olarak veriyor **[çelişki]**.
- **Mistral Large 4:** ~1T.
- **Qwen3.8-2.4T-A95B.**

"GLM-5.x-Air" diye bir model yok. GLM ailesinin orta boy üyesi GLM-5.3-Flash (320B/18B, MIT); serinin ilk yerel multimodal modeli de bu ([HF GLM-5.3-Flash](https://huggingface.co/zai-org/GLM-5.3-Flash)).

Bu modelleri karşılaştırmak zor. Üreticiler 2026'da SWE-bench Verified, BFCL ve tau2 raporlamayı büyük ölçüde bıraktı; bunun yerine kendi seçtikleri harness'larla Terminal-Bench 2.1/4.0, DeepSWE ve NL2Repo sonuçları yayımlıyorlar. Üretici beyanı ile Artificial Analysis (AA) ölçümü arasında **12 puana varan fark** görülüyor ([GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/)). Bu yüzden aşağıdaki tablo bağımsız AA koşularını esas alıyor. Ancak sayılar AA'nın kendi sitesinden değil, GPUwerk'in 7 Kasım 2026 tarihli derlemesinden geliyor; AA üzerinde yeniden kontrol edilmeleri gerekiyor **[ikincil]**.

| Model | Toplam / aktif | Lisans | TB 4.0 [AA] | FrontierCode 2.0 [AA] | AA Coding Agent Index | Ağırlık boyutu |
|---|---|---|---|---|---|---|
| Kimi K3.1 Pro | 2,8T / 104B | Özel (Kimi K3.1 Pro License) | **67,2** | 25,5 | listelenmemiş | 1,56 TB (MXFP4) |
| GLM-5.3 (max) | 753B / ~40B | Özel (GLM-5.3 License) | **41,9** | 21,6 | **48,9** (OpenCode) | FP8 ≈760–800 GB [çıkarım]; NVFP4 465 GB |
| MiMo-V2.6-Pro | 1,02T / 42B | MIT | 34,8 | 24,0 | – | FP8 ≈1,02 TB [çıkarım] |
| DeepSeek V4.1-Flash-1017 (max) | 552B + 196B Engram | MIT | 33,8 | **28,5** | 46,3 (kendi ajanı); 47,3 (Codex) | bilinmiyor (~763B parametre, FP8 etiketli) |
| GLM-5.3-Flash | 320B / 18B | MIT | 32,8 | 17,6 | – | NVFP4 204 GB; FP8 ≈330 GB |
| MiniMax-M3.1-Flash | 428B / 23B | MiniMax Community (hariç) | 25,8 | 20,8 | – | NVFP4 252–285 GB [çelişki] |
| Mistral Large 4 (high) | ~1T / 49B | Özel (Mistral Ecosystem) | 24,7 | 15,0 | 35,4 | NVFP4 ≈0,55 TB [çıkarım] |

Tablonun ilk satırı projenin temel ikilemini özetliyor. **Kimi K3.1 Pro** 25 puan farkla önde, ama MXFP4 ağırlıkları 1,56 TB tutuyor. Bu, en büyük aday olan 8×B200'ün toplam 1.440 GB belleğinden bile fazla. NVIDIA Dynamo tek bir replika için 32×H200 listeliyor; vLLM tarifi ise tek düğüm olarak yalnızca 8×B300'ü gösteriyor ([Dynamo Kimi-K3](https://docs.nvidia.com/dynamo/latest/recipes/kimi-k3); [vLLM Kimi-K3](https://recipes.vllm.ai/moonshotai/Kimi-K3.md)). Qwen3.8-2.4T ise BF16'da 4,89 TB ile tamamen erişim dışı ([AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html)).

Sığan modeller arasında GLM-5.3, TB 4.0'da 8 puan önde. DeepSeek V4.1-Flash-1017 ise FrontierCode 2.0'da açık modellerin en yüksek skoruna sahip ve Coding Agent Index'te GLM-5.3'ün 1,6–2,6 puan gerisinde. Bu yakınlık, birini birincil diğerini yedek yapmayı ucuz kılıyor.

İki uyarı daha var. Mistral Large 4 için üretici "AA Coding Agent Index %48, TB 4.0 %41" diyor; GPUwerk'in aktardığı AA değerleri ise 35,4 ve 24,7 **[çelişki]** ([DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026); [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/)). Harness etkisi de büyük: DeepSeek V4.1-Flash'ın TB 2.1 skoru Codex'te 84,1, DeepSeek'in kendi minimal harness'ında ise 90,6 ([HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash)). Bu nedenle model seçimi, kullanılacak istemci ajanıyla birlikte kurum içinde ölçülmelidir.

Donanım uygunluğunu belirleyen ağırlık boyutudur. Bu modellerin seyrek ve sıkıştırılmış dikkat mekanizmaları 128K bağlamda KV önbelleğini küçük tutuyor. Örneğin V4.1-Flash'ta FP4 KV ile token başına 890 bayt gerekiyor; bu da 128K'lık bir oturum için yaklaşık 0,12 GB eder ([HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash)). Seçeneklerin toplam GPU belleği şöyle: 8×H100 640 GB, 8×H200 1.128 GB, 8×B200 1.440 GB, 4×RTX PRO 6000 384 GB, 8×RTX PRO 6000 768 GB ([vLLM GLM-5.3 tarifi](https://recipes.vllm.ai/zai-org/GLM-5.3.md)).

vLLM'in GLM-5.3 tarifi şu yapılandırmaları doğruluyor ([vLLM GLM-5.3 tarifi](https://recipes.vllm.ai/zai-org/GLM-5.3.md)):
- 8×H200'de FP8, tek düğüm.
- 8×B200'de FP8 ağırlık ve FP8 KV ile **tam 1M bağlam** (`--max-num-seqs 32`).
- 8×B200/B300'de NVFP4 (~465 GB).

H100 ise tarifte "yalnızca seçenek olarak, ayrıntısız" geçiyor. NVIDIA'nın NVFP4 sürümü belleği FP8'e göre ~1,66 kat azaltırken doğruluğu koruyor; TB 2.1'de NVFP4 86,80, FP8 85,67 alıyor ([NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4)).

DeepSeek V4-Pro-0813 yaklaşık 832 GiB tutuyor; expert'leri MXFP4 ve FP8 KV zorunlu. NVIDIA Dynamo bu modeli 8×H200'de 1.048.576 bağlamla ve ~3,1M token GPU KV kapasitesiyle doğrulamış. İlk yükleme 15–20 dakika sürüyor. Spekülatif kod çözme H200'de "büyük regresyona" yol açtığı için kapalı tutuluyor ([Dynamo V4-Pro-0813](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813)).

| Model / format | Ağırlık | 8×H100 | 8×H200 | 8×B200 | 4×RTX PRO 6000 | 8×RTX PRO 6000 |
|---|---|---|---|---|---|---|
| GLM-5.3 FP8 (resmî) | ≈760–800 GB [çıkarım] | Hayır | Evet (resmî) | Evet, 1M bağlam (resmî) | Hayır | Hayır |
| GLM-5.3 NVFP4 | 465 GB | Hayır (Blackwell gerekir) | – | Evet (resmî) | Hayır | Muhtemel (SM120 çekirdekleri doğrulanmadı) |
| GLM-5.3-Flash FP8 / NVFP4 | ≈330 / 204 GB | Evet / – | Evet | Evet | FP8 sıkışık / NVFP4 evet [SM120 doğrulanmadı] | Evet |
| DeepSeek V4-Pro-0813 | 832 GiB ≈ 893 GB | Hayır | Evet, 1M (Dynamo) | Evet | Hayır | Hayır |
| DeepSeek V4.1-Flash-1017 | bilinmiyor | Belirsiz | Muhtemel | Evet | Yalnızca offload ile [doğrulanmadı] | Belirsiz |
| DeepSeek V4-Flash-0731 | ≈150–170 GB [doğrulanmadı] | Evet | Evet | Evet | Evet | Evet (TP8+EP doğrulanmış) |
| MiMo-V2.6-Pro FP8 | ≈1,02 TB | Hayır | Sıkışık | Evet | Hayır | Hayır |
| Kimi K3 / K3.1 Pro | 1,56 TB | Hayır | Hayır | Hayır | Hayır | Hayır |

Seçimde operasyonel farklar da belirleyici:
- **GLM-5.3:** düşünme her zaman açık; yalnızca `reasoning_effort` low/high/max arasında seçim yapılabiliyor (varsayılan max). `clear_thinking=false` varsayılanı yüzünden istemci her turda `reasoning_content`'i geri göndermek zorunda ([HF GLM-5.3](https://huggingface.co/zai-org/GLM-5.3-BF16)).
- **DeepSeek:** V4'te düşünmesiz mod var; V4.1'de düşünme eforu 1–100 arası bir tamsayıyla ayarlanıyor. Ancak DeepSeek Jinja chat template'i yayımlamıyor. Araç çağrıları "DSML" adlı özel token formatında; bunları çözmek için motorun yerleşik parser'ı ya da DeepSeek'in `encoding` kodu gerekiyor ([HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash)).

Bu nedenle Windows'taki ajan istemcisinin (OpenCode, Cline vb.) reasoning içeriğini OpenAI uyumlu API üzerinden koruyup korumadığı kesintiden önce test edilmeli **[çıkarım]**.

Kendi sunucusunda bu modelleri çalıştıranların raporladığı riskler ağırlıkla parser kaynaklı:
- **DeepSeek DSML parser'ı:** uzun bağlamda açılış etiketi atlanmış çağrıları kaçırıyordu ([vLLM PR #55954](https://github.com/vllm-project/vllm/pull/55954)). Çıktı kesildiğinde bozuk blokları düşürüp boş argüman üretiyor ([vLLM #62051](https://github.com/vllm-project/vllm/issues/62051)). Streaming kapalıyken O(n²) ayrıştırma yüzünden API olay döngüsünü "dakikalarca" kilitleyebiliyor ([vLLM #67988](https://github.com/vllm-project/vllm/issues/67988)).
- **DeepSeek V4-Flash-0731:** araç çağrıları sırasında akıl yürütme döngüleri bildirildi ([HF tartışma #39](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-0731/discussions/39)).
- **GLM-5.3:** çıktı bir çağrının ortasında kesildiğinde parser `finish_reason: "tool_calls"` ile boş ya da kısmi bir çağrı üretiyor; issue'nun durumu doğrulanmadı ([vLLM #64326](https://github.com/vllm-project/vllm/issues/64326)). Yapılandırılmış çıktı modu da zorunlu (`required`) araç çağrılarını kaybedebiliyor ([vLLM #59608](https://github.com/vllm-project/vllm/issues/59608)).
- **MiniMax M3.1-Flash:** AA-Omniscience'ta %93 halüsinasyon oranı gösteriyor ([OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights)).

Bu düzeltmelerin hangi motor sürümünde yayımlandığı doğrulanmadı. Bu yüzden sabitlenecek motor sürümü, model seçimi kadar önemli.

## Lisans süzgeci MiniMax'i eliyor, GLM-5.3 ve Kimi'yi işaretliyor

Katı bir "ücretsiz ve açık kaynak" kuralı altında temiz adaylar şunlar:
- **MIT:** tüm DeepSeek V4/V4.1 sürümleri, hem depo hem ağırlıklar ([HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813); [HF V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017)); GLM-5.2, GLM-5.3-Flash ve GLM-4.7-Flash ([HF GLM-5.2](https://huggingface.co/zai-org/GLM-5.2); [HF GLM-4.7-Flash](https://huggingface.co/zai-org/GLM-4.7-Flash)); MiMo-V2.6-Pro ([HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL)).
- **Apache-2.0:** Qwen3.6 ve Qwen3.8-27B ile Qwen3-Coder ailesi ([HF Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B); [HF Qwen3-Coder-Next](https://huggingface.co/Qwen/Qwen3-Coder-Next)); gpt-oss-120b/20b ([HF gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b)); Devstral Small 2 ve Mistral Small 4 ([HF Devstral Small 2](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512); [Mistral Small 4](https://mistral.ai/news/mistral-small-4/)); Gemma 4.

Gemma 4'ün **Apache 2.0**'a geçmesi önemli bir değişiklik. Gemma 3'ün özel "Gemma Terms of Use" lisansı bu nesil için geçerli değil ([Gemma 4 model kartı](https://gemma.ai/models/gemma-4/model-card/)).

İkinci grup ücretsiz ve dahili kullanıma açık, ama **OSI onaylı olmayan özel lisanslardan** oluşuyor. Her biri ayrı hukuk onayı istiyor:
- **GLM-5.3 License:** MIT metnine tek bir madde ekliyor. Üçüncü taraflara "Model as a Service" sunan ve bağlı şirketleriyle birlikte 12 ayda 10 milyar doları aşan gelire sahip kuruluşlar, ticari kullanımdan önce Z.AI güvenlik incelemesinden geçmek zorunda. Gösterim zorunluluğu, kullanım yasağı ya da kullanıcı sayısı eşiği yok; dahili kullanım bu maddeyi tetiklemiyor ([GLM-5.3 LICENSE](https://huggingface.co/zai-org/GLM-5.3-BF16/blob/main/LICENSE)). Aynı ailede lisansın nokta sürümle değiştiğine dikkat: GLM-5.2 MIT, GLM-5.3 özel lisanslı.
- **Kimi K3 License:** yıllık 20 milyon doları aşan MaaS işletmeleri için ayrı anlaşma istiyor. 100M aylık aktif kullanıcıyı ya da aylık 20 milyon dolar geliri aşan ürünlerde "Kimi K3" ibaresinin gösterilmesini şart koşuyor. §4(a), üçüncü taraflara açılmayan dahili kullanımı açıkça bu şartlardan muaf tutuyor ([Kimi K3 LICENSE](https://raw.githubusercontent.com/MoonshotAI/Kimi-K3/main/LICENSE)). K3.1 Pro'nun lisans metni okunmadı; aynı MaaS maddesini taşıdığı bildiriliyor **[ikincil]** ([TechNode](https://technode.com/2026/11/05/moonshot-ai-releases-kimi-k3-1-pro-model-weights/)).
- **Qwen3.8-Max License (2.4T model):** 100M aylık kullanıcı / aylık 20 milyon dolar gösterim eşiği içeriyor. "AI Work Assistant (AI destekli kodlama)" ürünleri için 50 milyon doları aşan gelirde ayrı lisans istiyor. Dahili kullanımı muaf tutuyor ([AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html)).
- **Qwen3.8-Flash-Next:** "qwen-community-1.0" lisanslı ([HF Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next)).
- **Mistral Large 4:** "Mistral Ecosystem Open-Weight License"; MaaS için ayrı ticari lisans istiyor **[ikincil]** ([FourWeekMBA](https://fourweekmba.com/ai-mistral-releases-large-4-weights-but-hosts-need-a-licence/)).
- **Devstral 2 (123B):** "modified MIT". VentureBeat'e göre aylık geliri 20 milyon doları aşan şirketleri dışlıyor **[doğrulanmadı]** ([VentureBeat](https://venturebeat.com/ai/mistral-launches-powerful-devstral-2-coding-model-including-open-source)).
- **Kimi K2.7 Code:** "Modified MIT"; değişikliğin içeriği model kartında açıklanmıyor ([HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code)).
- **OpenMDW-1.1:** Nemotron 3.5 ailesi ile Laguna XS 2.1'in kullandığı, Linux Foundation'ın izin verici model lisansı. Ağustos 2026'da OSI incelemesine sunuldu; bir karar bulunamadı ([LF duyurusu](https://www.linuxfoundation.org/press/linux-foundation-releases-openmdw-1.1-nvidia-adopts-openmdw-for-cosmos-isaac-gr00t-ising-and-nemotron-ai-model-families); [OSI license-review](https://lists.opensource.org/pipermail/license-review_lists.opensource.org/2026-August/006125.html)).

Üçüncü grup elenmeli:
- **MiniMax Community License:** izni yalnızca "ticari olmayan amaçlar" için veriyor. Ticari kullanımda "Built with MiniMax M3" ibaresi ile birlikte bildirim ya da yazılı izin istiyor. Ekinde "herhangi bir askerî amacı desteklemeyi" yasaklıyor ve açık bir dahili kullanım muafiyeti içermiyor ([MiniMax-M3 LICENSE](https://huggingface.co/MiniMaxAI/MiniMax-M3/blob/main/LICENSE)). Gömülü ya da savunma tedarik zincirine yakın bir ekip için bu belirsizlik kabul edilemez.
- **Codestral:** Mistral Non-Production License **[doğrulanmadı]** ([liste](https://guptadeepak.com/ai-models/mistral/codestral/)).
- **Ticari olmayan embedding/reranker modelleri:** jina-embeddings v3/v4/v5 ve jina-reranker-v3 (CC-BY-NC), SFR-Embedding-Code (CC BY-NC), Zerank 2 ve Contextual v2 ([futureagi](https://futureagi.com/blog/best-rerankers-for-rag-2026/); [jina](https://jina.ai/en-US/models/jina-embeddings-v5-text-small/)).
- **OCR modelleri:** marker (GPL kod ve OpenRAIL-M ağırlık) ile Chandra (değiştirilmiş OpenRAIL-M) ([Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)).

Gözden kaçabilecek iki tuzak daha var:
- **Nicemlenmiş yeniden paketler lisans katmanı ekleyebilir.** NVIDIA'nın GLM-5.3-NVFP4 sürümü "NVIDIA Open Model Agreement + GLM-5.3 License" altında ([NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4)).
- **harrier-oss-v1'in 27B ve 270M boyutları.** Bu modellerin gizli katman boyutları Gemma 3 ile birebir aynı. Yani MIT etiketine rağmen Gemma Terms'in "Model Derivatives" maddesine tabi olabilirler **[çıkarım]** ([HF harrier-0.6b](https://huggingface.co/microsoft/harrier-oss-v1-0.6b); [Gemma Terms](https://ai.google.dev/gemma/terms)).

Araç tarafında iki durum öne çıkıyor. LiteLLM'in çekirdeği MIT, ama 5 kullanıcıyı aşan SSO, audit log, SCIM, JWT ve gelişmiş RBAC ticari Enterprise sürümünde ([LiteLLM Enterprise](https://docs.litellm.ai/docs/enterprise)). MinerU ise AGPLv3'ten "Apache 2.0 + ek koşullar" lisansına geçti ([GitHub MinerU](https://github.com/opendatalab/MinerU)).

| Lisans sınıfı | Modeller / araçlar | Dahili on-prem kullanım | Karar |
|---|---|---|---|
| MIT | DeepSeek V4/V4.1 (tümü), GLM-5.2, GLM-5.3-Flash, GLM-4.7-Flash, MiMo-V2.6-Pro, GLM-OCR, Docling, harrier-oss-v1-0.6b | Serbest | Temiz |
| Apache-2.0 | Qwen3.6/3.8-27B, Qwen3.6-35B-A3B, Qwen3-Coder (Next/30B), gpt-oss, Devstral Small 2, Mistral Small 4, Gemma 4, PaddleOCR-VL-1.6, Qwen3-Embedding/Reranker [doğrulanmadı] | Serbest | Temiz |
| Özel, MIT benzeri | GLM-5.3 License; NVIDIA Open Model Agreement (yeniden paketler) | Serbest (MaaS maddesi tetiklenmez) | Hukuk onayıyla kullanılabilir |
| Özel, gelir/kullanıcı eşikli | Kimi K3/K3.1 Pro, Qwen3.8-Max, Qwen Community 1.0, Mistral Ecosystem, Devstral 2 ve Kimi K2.7 Code "modified MIT" | Çoğunda açık muafiyet var; bazılarının metni okunmadı | İşaretlenmeli, birincil yapılmamalı |
| İzin verici, OSI kararı bekleniyor | OpenMDW-1.1 (Nemotron 3.5, Laguna XS 2.1) | Serbest görünüyor | Hukuk incelemesi gerekli |
| Ticari olmayan / kısıtlı | MiniMax Community, Codestral MNPL, jina (CC-BY-NC), SFR-Embedding-Code, Zerank 2, Contextual v2, Nougat, marker, Chandra | Belirsiz ya da yasak | Hariç |

## Yardımcı roller Apache lisanslı tek bir Qwen çekirdeğinde toplanabilir

**Sohbet, kod inceleme ve görsel girdi.** Bu rol için lisansı temiz en güçlü aday **Qwen3.8-27B**: yoğun (dense) 27B, Ağustos 2026, Apache-2.0, 262K bağlam, yerel görüntü ve video girdisi. Üretici tablosunda Terminal-Bench 2.1'de 73,0, SWE-bench Pro'da 61,7 ve LiveCodeBench v6'da 90,3 alıyor. SWE-bench Verified, BFCL ve tau2 raporlanmıyor ([HF Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B)). AA'nın 4B–40B açık model sayfasında 298 ile üst kümede. Lider Inkling 2 Mini (300); onun ve Nanbeige4.3'ün lisansı doğrulanmadı ([AA small](https://artificialanalysis.ai/models/open-source/small)). Önceki nesil Qwen3.6-27B SWE-bench Verified'da 77,2 bildiriyor ve daha fazla saha raporuna sahip ([HF Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)). Gömülü alandaki en güçlü yerel kanıt da bu yoğun 27B çizgisinden geliyor.

Hibrit Gated DeltaNet mimarisinde dört katmandan yalnızca biri tam dikkat kullanıyor. Bu yüzden KV önbelleği token başına ~64 KiB, yani 128K'da ~8 GiB civarında kalıyor **[çıkarım]**. BF16 ağırlıklar (~55 GB) tek bir 80–96 GB GPU'ya sığıyor.

Ana ajan GLM-5.3 yalnızca metin işliyor. Bu yüzden datasheet ekran görüntüleri ve diyagramlar için ayrı bir VLM kurmak yerine bu sohbet modelini görsel servis olarak kullanmak bakımı sadeleştirir. Görsel başarımı da yeterli: Qwen3.6-27B OCRBench'te 89,4, CC-OCR'da 81,2 alırken Gemma4-31B 86,1 ve 75,7'de kalıyor ([HF Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)).

**Hızlı model (başlık, özet, bağlam sıkıştırma).** Bu rolde ölçüt düşük gecikme ve düşünmenin kapatılabilmesi. **Qwen3.6-35B-A3B** (3B aktif, Apache-2.0) `enable_thinking: false` ile çalışabiliyor. RTX 5090'da Q4/Q5 nicemlemeyle ~180 token/s üretim ölçülmüş ([Zenn](https://zenn.dev/toki_mwc/articles/rtx5090-qwen36-35b-a3b-llmacpp-bench?locale=en)).

Ancak model uzun ajan oturumlarında güvenilir değil. Bir uygulayıcının en iyi yapılandırması ~111K token / 13 dakika sonra "hatalı araç çağrısı" ile çöktü. Resmî template ile `qwen3_coder` parser'ı 6,5 dakikada düştü. Aynı yazar güvenilirlik için yoğun 27B modeli öneriyor ([allanchan339](https://allanchan339.github.io/bug-fixes/2026/04/20/Qwen36-35B-A3B-tool-calling.html)). Bu yüzden 35B-A3B yalnızca ajan dışı hızlı işlere atanmalı.

Daha sade bir alternatif, yalnızca düşünmesiz çalışan **Qwen3-Coder-30B-A3B** ([HF](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct)). Farklı bir aileden yedek olarak Gemma 4 26B-A4B (Apache-2.0, LiveCodeBench v6 77,1) kullanılabilir ([Gemma 4 kartı](https://gemma.ai/models/gemma-4/model-card/)). gpt-oss'ta düşünme tamamen kapatılamadığı için bu rolde zayıf kalıyor ([OpenAI](https://openai.com/index/introducing-gpt-oss/)).

**Otomatik tamamlama (FIM).** Bu ayrı bir problem. Düşünen sohbet modelleri FIM formatında eğitilmediği için uygun değil. Continue de güncel tamamlama modellerinin çoğunun ≤10B olduğunu ve düşünme modellerinin önerilmediğini belirtiyor ([Continue](https://docs.continue.dev/customize/deep-dives/autocomplete)).

En pratik air-gap çözümü, ggml-org'un resmî **llama.vscode** uzantısını model sunucusundaki `llama-server`'a bağlamak. Uzantı VRAM'e göre Qwen 1.5B/3B/7B/30B FIM preset'leri, ring context ve `--cache-reuse` sunuyor ([llama.vscode](https://github.com/ggml-org/llama.vscode)). Topluluk referansı hâlâ **Qwen2.5-Coder-7B base** (Q8_0); CPU ya da düşük VRAM için yedek 1.5B **[ikincil]** ([localaimaster](https://localaimaster.com/blog/best-local-autocomplete-models)). Qwen3-Coder ailesi "her sürümde" FIM'i destekliyor ([QwenLM/Qwen3-Coder](https://github.com/QwenLM/Qwen3-Coder)). Ancak Continue + Qwen3-Coder-Next ikilisinde çıktının Markdown çitine sarıldığına dair düşük güvenilirlikli bir rapor var **[doğrulanmadı]** ([Bilibili](https://www.bilibili.com/read/cv47113733)). En bilinen FIM uzmanı Codestral (HumanEvalFIM ortalaması %85,9), ama FOSS değil ([Mistral Codestral](https://mistral.ai/news/codestral-2501)).

İki uyarı var:
- llama.vscode modelleri HF'den otomatik indirebildiği için GGUF dosyaları önceden yerel bir yola konmalı.
- Preset'lerin kullandığı her model boyutunun lisansı ayrı ayrı okunmalı. Qwen2.5 ailesinde bazı boyutların farklı lisans taşıdığı bilinir (eğitim bilgisi, bu araştırmada doğrulanmadı); 3B preset'i bu açıdan özellikle kontrol edilmeli. 30B preset'in hangi modeli kullandığı da doğrulanmadı.

**RAG: embedding ve reranker.** Tek model stratejisi bakımı en sade tutar.
- **Qwen3-Embedding-8B (veya 4B):** MTEB English v2 retrieval alt skorunda 69,4 (4B: 68,5) ile açık modeller arasında ilk üçte **[ikincil]** ([modelmenu](https://modelmenu.dev/benchmarks/mteb)). Apache-2.0 lisansı, 32K bağlamı ve programlama dillerini kapsadığı bilgisi model kartından yeniden doğrulanmadı ([HF Qwen3-Embedding-8B](https://huggingface.co/Qwen/Qwen3-Embedding-8B)).
- **harrier-oss-v1-0.6b (yedek):** MIT, 32K bağlam, MTEB v2'de 69,0; kartında Türkçe listeleniyor. Sorgulara tek cümlelik bir görev talimatı eklemek zorunlu ([HF harrier](https://huggingface.co/microsoft/harrier-oss-v1-0.6b)).
- **bge-m3 (muhafazakâr yedek):** MIT.
- **Qwen3-Reranker-4B (reranker):** Apache-2.0. Qwen'in kendi tablosunda MTEB-Code'da ~81,2 alırken bge-reranker-v2-m3 ~41,4'te kalıyor **[doğrulanmadı]** ([HF Qwen3-Reranker-4B](https://huggingface.co/Qwen/Qwen3-Reranker-4B)). BEIR'de fark daha küçük: 61,16'ya karşı kaynağa göre 51,8–56,5 ([xerj](https://xerj.org/compare/best-reranker-models-2026)).

Türkçeye özgü bir MTEB alt skoru bulunamadı. Bu yüzden 50–100 sorguluk bir Türkçe/İngilizce iç değerlendirme seti hazırlanmalı.

**Doküman ayrıştırma.** Çatı görevini **Docling** (MIT) üstlenir. `docling-tools models download` ve `DOCLING_ARTIFACTS_PATH` ile resmî olarak çevrimdışı çalışabiliyor ([Docling](https://docling-project.github.io/docling/usage/advanced_options/)). Taranmış ya da karmaşık sayfalar için **PaddleOCR-VL-1.6** (0,9B, Apache-2.0) OmniDocBench v1.6'da 96,33 ile birinci; bir kaynak 96,34 veriyor. Yedeği **GLM-OCR** (MIT, 95,22), ancak yalnızca 8 dili destekliyor ([arXiv 2606.03264](https://arxiv.org/pdf/2606.03264); [Roboflow](https://roboflow.com/blog/best-open-source-ocr-models)).

OmniDocBench ağırlıkla akademik makale ve raporlardan oluşuyor; MCU referans kılavuzlarının birleşik hücreli register tablolarını temsil etmiyor. Ayrıca üretici datasheet'lerinin çoğu metin katmanı taşıdığı için OCR'a gerek kalmıyor. VLM tabanlı OCR'ın hex değerlerde halüsinasyon riski olduğu için register değerleri her zaman SVD ile çapraz doğrulanmalı **[çıkarım]**.

**Vektör veritabanı ve kod araması.** Tek bakımcı için servis gerektirmeyen gömülü çözümler uygun: **LanceDB** (in-process, tam metin ve vektörde hibrit arama) ya da SQLite FTS5 + sqlite-vec. Çok kullanıcılı eşzamanlı erişim gerekirse Qdrant **[ikincil]** ([encore.dev](https://encore.dev/articles/best-vector-databases); [Actian](https://www.actian.com/blog/developer/comparing-embedded-vector-databases/)).

C/C++ kodunda ise leksikal ve sembol araması embedding'den önce gelir, çünkü makrolar, register adları ve üretilmiş header'lar tam eşleşme ister. Birinci katman clangd indeksi, universal-ctags ve ripgrep/Zoekt olmalı. İkinci katman tree-sitter-cpp ile fonksiyon düzeyinde parçalama, embedding, RRF füzyonu ve reranker'dan oluşmalı **[çıkarım]** ([clangd indeksleme](https://clangd.llvm.org/design/indexing)).

## Linux üzerinde üç bağımsız motor: vLLM birincil, SGLang yedek, llama.cpp acil

İşletim sistemi sorusu teknik olarak kapanmış durumda: GPU sunucuları Linux (Ubuntu LTS + Docker) olmalı, Windows yalnızca istemcide kalmalı. Gerekçeler:
- vLLM "Windows'u yerel olarak desteklemiyor" ([vLLM kurulum](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)).
- NVIDIA'nın 2 Kasım 2026 tarihli CUDA on WSL kılavuzuna göre WSL2'de GPU hızlandırma WDDM modu gerektiriyor ve bu mod **"veri merkezi GPU'larında mevcut değil"**. Ayrıca NVML eksik ve Docker'da GPU indeksi seçilemiyor ([CUDA on WSL](https://docs.nvidia.com/cuda/wsl-user-guide/index.html)).
- Eski sürücüde yeni CUDA çalıştırmayı sağlayan forward compatibility paketi yalnızca Linux'ta çalışıyor; yalnızca veri merkezi GPU'larını ve seçili "NGC Server Ready" RTX SKU'larını kapsıyor ([Forward Compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/forward-compatibility.html)). RTX PRO 6000'in bu listede olup olmadığı doğrulanmadı.
- Windows'a özgü topluluk vLLM fork'ları 0.19–0.20 tabanlı; DeepSeek V4'ün gerektirdiği 0.25.0'ın gerisinde ([devnen/vllm-windows](https://github.com/devnen/vllm-windows); [fazm.ai](https://fazm.ai/t/vllm-windows-support-2026)).

Şirketin Windows ortamı yine de korunuyor: IDE, CLI ajanı ve web sohbet istemcileri Windows'ta kalıyor; GPU sunucuları birer cihaz (appliance) gibi yönetiliyor **[çıkarım]**.

**vLLM birincil motor olmalı.** Tüm aday modeller için sürümlü resmî tarifleri, RTX PRO 6000 dahil donanım doğrulamaları ve en olgun çevrimdışı belgeleri var ([recipes.vllm.ai](https://recipes.vllm.ai/)). Bedeli hızlı değişim ([vLLM sürümleri](https://github.com/vllm-project/vllm/releases)):
- v0.34.0 (16 Kasım) Model Runner V1'i kaldırdı ve `gpu_memory_utilization` varsayılanını 1.0 yaptı. Yeni "extensible KV cache", bazı H200 modellerinde 128 eşzamanlı istekte decode gecikmesini %6–18 artırdı.
- v0.33.0 CUDA 12.9 desteğini bıraktı.
- v0.32.0 CORS davranışını ve `max_tokens` semantiğini değiştirdi.

Model bazında sürüm ve bayrak gereksinimleri:
- **GLM-5.3:** en az v0.29.0 + PR #62424; `--tokenizer-mode glm5_next --tool-call-parser glm47 --reasoning-parser glm47 --enable-auto-tool-choice` ve `VLLM_USE_RUST_FRONTEND=1` ([vLLM GLM-5.3](https://recipes.vllm.ai/zai-org/GLM-5.3.md)).
- **DeepSeek V4:** en az 0.25.0; `--tokenizer-mode deepseek_v4 --tool-call-parser deepseek_v4 --reasoning-parser deepseek_v4` ([DS-V4-Flash tarifi](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)).
- **Qwen3.6/3.8:** `qwen3_coder` + `qwen3` parser'ları ([Qwen3.6 tarifi](https://recipes.vllm.ai/Qwen/Qwen3.6-35B-A3B.md)).
- **gpt-oss:** `openai` + `openai_gptoss` parser'ları; Chat Completions'ta yalnızca `tool_choice="auto"` destekleniyor ([gpt-oss tarifi](https://recipes.vllm.ai/openai/gpt-oss-120b)).

Sürüm hassasiyetine bir örnek: bir kullanıcıda DeepSeek V4-Flash-0731, 4×H100 üzerinde v0.26.0 ile çalışırken v0.27.0 ile çalışmadı ([DS-V4-Flash tarifi](https://recipes.vllm.ai/deepseek-ai/DeepSeek-V4-Flash.md)). Pratik kural şu: en yeni sürüm değil, seçilen modeller için tarifin doğruladığı ve en az bir yama sürümü almış bir sürüm dondurulmalı **[çıkarım]**.

**SGLang sıcak yedek motor.** Aynı modelleri bağımsız bir kod tabanı ve bağımsız parser implementasyonlarıyla çalıştırdığı için bir vLLM regresyonu onu büyük olasılıkla etkilemez **[çıkarım]**. Parser adları vLLM'den farklı: DeepSeek için `deepseekv4` (v0.5.12'de eklendi); GLM-5.3 için `glm47` tool parser'ı ve `glm45` reasoning parser'ı. v0.5.21'de GLM-5.3 parser'ları varsayılan olarak açık ([SGLang v0.5.12](https://github.com/sgl-project/sglang/releases/tag/v0.5.12); [SGLang GLM-5.3](https://docs.sglang.io/cookbook/autoregressive/GLM/GLM-5.3); [SGLang changelog](https://data.safetycli.com/packages/pypi/sglang/changelog?page=1)).

SGLang'ın kendi hataları da var. `deepseekv4` parser'ı verilmezse DSML blokları doğrudan `content` alanında dönüyor ([SGLang PR #34050](https://github.com/sgl-project/sglang/pull/34050)). GLM-5.1'de `glm47` parser'ının formatı tanımadığı raporlandı ([SGLang #22922](https://github.com/sgl-project/sglang/issues/22922)). SGLang'ın çevrimdışı JIT/DeepGEMM gereksinimleri araştırılamadı; bu nokta kesinti öncesi ağsız testte özellikle doğrulanmalı. DeepSeek V4.1'in yeni mimarisinin hangi vLLM/SGLang sürümünden itibaren desteklendiği de bu araştırmada doğrulanmadı.

**llama.cpp üçüncü katman.** Tek statik binary, Python bağımlılığı yok ve Windows için hazır CUDA build'leri var ([freakyjolly](https://freakyjolly.com/install-llama-cpp/)). GGUF dosyası chat template'i kendi içinde taşıyor; bozuk bir template `gguf-new-metadata` ile ağırlıklar yeniden dönüştürülmeden düzeltilebiliyor ([gguf-new-metadata](https://dyn.manpages.debian.org/unstable/python3-gguf/gguf-new-metadata.1)). Zayıflığı şu: büyük yeni MoE'ler (DeepSeek V4, MiniMax M3, GLM-5.3-Flash) upstream'de değil, yalnızca fork'larda destekleniyor ([llama.cpp #22376](https://github.com/ggml-org/llama.cpp/discussions/22376); [DataCamp](https://www.datacamp.com/tutorial/how-to-run-minimax-m3-locally)). Bu yüzden acil durum katmanı, upstream'in desteklediği Qwen3.6 ve gpt-oss gibi orta boy modellerle kurulmalı.

Diğer iki motor bu rollere uygun değil:
- **TensorRT-LLM:** 1.3.0 (20 Kasım) DeepSeek V4 ve Kimi K3'ü yalnızca Blackwell'de destekliyor ve 30 release candidate'ten sonra 13 kırıcı değişiklikle çıktı **[ikincil]**. Tek bakımcı için birincil motor olarak önerilmez ([TRT-LLM modeller](https://nvidia.github.io/TensorRT-LLM/models/supported-models.html); [dev.to](https://dev.to/wolfsea2357/tensorrt-llm-130-is-final-after-30-release-candidates-the-13-breaking-changes-to-audit-before-57nm)).
- **Ollama:** eşzamanlılık arttıkça throughput'u sabit kalıyor, vLLM'inki ise ölçekleniyor. Bu yüzden çok kullanıcılı sunucu olarak uygun değil ([Red Hat](https://developers.redhat.com/articles/2025/08/08/ollama-vs-vllm-deep-dive-performance-benchmarking)).

**Çevrimdışı çalışma için gizli ağ çağrılarını kapatmak gerekiyor.**
- `HF_HUB_OFFLINE=1` Hub'a hiç HTTP çağrısı yapılmamasını sağlıyor ([HF ortam değişkenleri](https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables)).
- Tek bir üçüncü taraf kaynağa göre **[ikincil]** ([particula.tech](https://particula.tech/blog/vllm-air-gapped-offline-deployment)):
  - vLLM kullanım istatistiklerini varsayılan olarak stats.vllm.ai'ye gönderiyor; `VLLM_NO_USAGE_STATS=1` ile kapanıyor.
  - FlashInfer 5 saniyelik bir NVIDIA artifactory yoklaması yapıyor; yoklama başarısız olursa TRTLLM attention'ı kullanmayı bırakıyor. `VLLM_HAS_FLASHINFER_CUBIN=1` bunu atlıyor.
  - `/docs` sayfası Swagger'ı CDN'den çekiyor; `--enable-offline-docs` ile önleniyor.
  - Güvenlik duvarında DROP kuralına takılan her çağrı ~10 saniye bekliyor, REJECT ise anında hata veriyor.
- Çekirdekler (kernel) `vllm download-kernels` ile önceden kurulmazsa başlangıçta birkaç dakika içinde derleniyor ([vLLM kurulum](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)).
- `flashinfer-jit-cache` PyPI'da değil, ayrı bir indeksten geliyor (~0,97 GB) ([FlashInfer](https://docs.flashinfer.ai/installation.html)).
- gpt-oss'un harmony tokenizer'ı tiktoken dosyalarını OpenAI CDN'inden indirmeye çalışıyor; `TIKTOKEN_ENCODINGS_BASE` ile yerel kopyaya yönlendirilmeli ([gpt-oss tarifi](https://recipes.vllm.ai/openai/gpt-oss-120b)).
- CUDA 13 Docker imajları R580 veya daha yeni bir sürücü istiyor ([vLLM kurulum](https://docs.vllm.ai/en/stable/getting_started/installation/gpu/)).

Uzun süreli işletimde iki bellek sorunu raporlandı: prefix caching açıkken CPU RAM'in sürekli büyümesi ([vLLM #28726](https://github.com/vllm-project/vllm/issues/28726)) ve disaggregated NIXL/UCX yolunda dakikada ~400 MB sızıntı ([Mistral](https://mistral.ai/news/debugging-memory-leak-in-vllm)). Bu yüzden 72 saatlik bir soak testi ve haftalık planlı yeniden başlatma makul **[çıkarım]**.

**Gateway.** **LiteLLM**'in MIT çekirdeği temel ihtiyaçları karşılıyor ([LiteLLM routing](https://docs.litellm.ai/docs/routing)):
- Aynı `model_name` altındaki deployment'ları tek grupta topluyor.
- `simple-shuffle` ve `least-busy` yönlendirme stratejileri sunuyor.
- `order` ile yedek katmanı tanımlanabiliyor.
- `allowed_fails` + `cooldown_time` ile arızalı arka ucu geçici olarak devreden çıkarıyor.
- `max_parallel_requests` aşıldığında kuyruğa almadan 429 döndürüyor.

Sınırlamaları da var. Audit log ve 5 kullanıcıyı aşan SSO Enterprise sürümünde. Fiyat sayfası air-gap desteğini hem Enterprise özelliği hem açık kaynak katmanı için anıyor **[çelişki]** ([LiteLLM pricing](https://www.litellm.ai/pricing)). Çevrimdışıyken dış çağrı yapıp yapmadığı da doğrulanmadı. Yalnızca iki arka uç arasında sağlık kontrollü geçiş gerekiyorsa nginx ya da HAProxy daha az hareketli parça demek. Denetim kaydı her durumda gateway önünde kurumun kendi loglamasıyla tutulmalı.

## Yedeklilik dört eksende çeşitlenmeli: aile, motor, kuantizasyon, donanım

"Birincil + yedek + acil" düzeninde model, motor ve aile çeşitlendirmesini anlatan yayımlanmış bir savunma ya da banka vaka çalışması bulunamadı. NVIDIA NIM ve Red Hat'in referans akışları yalnızca iki fazlı bir deseni tarif ediyor: bağlı makinede hazırla, fiziksel olarak aktar, yerel registry'ye yükle, çevrimdışı servis et **[doğrulanmadı]** ([NVIDIA NIM air-gap](https://docs.nvidia.com/nim/large-language-models/2.1.5/deployment/air-gap-deployment.html)).

Çeşitlendirmenin gerekliliği ise sahadaki arıza biçimlerinden kanıtlanıyor:
- Qwen3-Coder'da araç çağrıları zaman zaman parse edilmeden düz `content` alanında kalıyor. Yani HTTP 200 dönerken ajan sessizce hiçbir şey yapmıyor ([vLLM #22975](https://github.com/vllm-project/vllm/issues/22975)).
- Yanlış parser seçimi (`hermes`) tüm tool calling'i 400 hatasıyla düşürüyor ([NVIDIA forum](https://forums.developer.nvidia.com/t/vllm-returns-400-error-for-tool-choice-auto-when-called-from-openclaw-qwen3-5-35b-on-nvidia-spark-gb10/362784)).
- Tek bir parser PR'ı aynı testte bir modelin skorunu %80'den %83'e çıkarırken diğer bir modelinkini düşürüyor **[doğrulanmadı]** ([NVIDIA forum](https://forums.developer.nvidia.com/t/qwen3-5-tool-calling-finally-fixed-possibly/366451?page=3)).

Bu hataların hepsi belirli bir aile, template, parser ve motor sürümü kombinasyonuna özgü. Bu yüzden yedek model farklı bir tokenizer, farklı bir chat template ve farklı bir tool-call formatı taşımalı.

| Katman | Model (aile, tool-call formatı) | Format | Motor | Donanım | Ne zaman devreye girer |
|---|---|---|---|---|---|
| Birincil ajan | GLM-5.3 (Z.ai, GLM XML) | FP8, resmî | vLLM (dondurulmuş) | Ana 8-GPU düğüm | Varsayılan |
| Motor yedeği | Aynı GLM-5.3 ağırlıkları | FP8 | SGLang (dondurulmuş) | Ana düğüm | vLLM sürüm/parser hatası |
| Aile yedeği | DeepSeek V4.1-Flash-1017 / V4-Pro-0813 (DeepSeek, DSML) | Resmî FP8/MXFP4 | SGLang veya vLLM | Aynı düğümde soğuk geçiş ya da ikinci düğüm | GLM'e özgü kalite/template arızası |
| Bozulmuş mod | GLM-5.3 NVFP4 (B200) veya GLM-5.3-Flash / DeepSeek V4-Flash (MIT) | NVFP4/FP8 | vLLM | Bir GPU'sunu kaybetmiş ana düğüm (TP4) | GPU arızası |
| Acil ajan | Qwen3.6-27B (Qwen) + gpt-oss-120b (OpenAI, harmony) | GGUF Q4_K_M–Q8_0 / MXFP4 | llama.cpp (statik) | Yardımcı düğüm ya da tek GPU'lu iş istasyonu | Ana düğüm ya da Python yığını tamamen çöktüğünde |
| Son çare | Aynı GGUF dosyaları | GGUF | llama.cpp CPU modu | Herhangi bir sunucu | GPU'ların hiçbiri kullanılamazken |

Kuantizasyon çeşitliliği aynı zamanda donanım yedekliliği demek. FP8 Hopper ve sonrasını, NVFP4 Blackwell'i gerektiriyor; GGUF ise eski ya da küçük GPU'larda ve CPU'da da çalışıyor **[çıkarım]**.

En az fark edilen risk tensor parallel (TP) boyutu. 8 GPU'lu bir düğümde tek GPU kaybedilince TP8 başlatılamıyor ve TP4'e inmek gerekiyor. GLM-5.3 FP8 (~760–800 GB) 4×H200'ün 564 GB'ına sığmıyor; NVFP4 sürümü (465 GB) ise 4×B200'ün 720 GB'ına sığıyor. Yani B200 seçilirse birincil aile bir GPU kaybında NVFP4 ile hayatta kalabiliyor; H200'de ise bozulmuş mod GLM-5.3-Flash'a düşüyor **[çıkarım; TP4 yapılandırmaları resmî tariflerde doğrulanmadı]**. vLLM dokümanı GPU'lar eşit bölünemediğinde pipeline parallelism öneriyor ([vLLM paralellik](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)). Dolayısıyla TP8, TP4, TP2×PP ve tek GPU GGUF başlatma betikleri kesintiden önce gerçek donanımda test edilip arşivlenmeli.

Yönlendirme stratejisi de aile farkını hesaba katmalı. Tool-call formatları ve reasoning içerik kuralları farklı olduğu için bir ajan oturumunun ortasında aile değiştirmek riskli. Gateway yönlendirmeyi oturum başında yapmalı ve CLI ajanı hangi modelin aktif olduğunu açıkça göstermeli. Ayrıca her 5 dakikada bir birincil, yedek ve acil modellere küçük bir sohbet ile bir tool-call içeren sentetik canary istekleri gönderilmeli **[çıkarım]**.

Bir de kapasite gerçeği var. Aynı 8×H200 düğümüne GLM-5.3 FP8 ile DeepSeek V4-Pro-0813 birlikte sığmıyor. Bu yüzden tek düğümlü kurulumda yedek aile "sıcak" değil, test edilmiş bir soğuk geçiş oluyor; V4-Pro-0813'ün ilk yüklemesi 15–20 dakika sürüyor ([Dynamo V4-Pro-0813](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813)). Her zaman açık bir yedeklilik ancak ikinci bir donanımla, yani bir yardımcı düğümle sağlanabilir.

## Gömülü C++ ustalığı modelden değil kapalı döngüden geliyor

Açık modeller için güvenilir, C/C++'a özel bir sıralama yok:
- SWE-bench Multilingual yalnızca 30 C ve 12 C++ görevi içeriyor; resmî analizde en düşük çözme oranı C/C++'ta **[doğrulanmadı]** ([swebench.com](https://swebench.com/multilingual)).
- Multi-SWE-bench'in 2025 sonuçlarında C++'ta en iyi kapalı model %14,73'te, en iyi açık model DeepSeek-V3 %7,75'te kaldı. Zor C++ yamaları ortalama 11,1 dosyaya yayılıyordu ([arXiv 2504.02605](https://arxiv.org/html/2504.02605v1)).
- Bu benchmark'lardaki depolar (fmt, nlohmann/json, simdjson, zstd) masaüstü kütüphane kodu; register, ISR, RTOS ve HAL işlerini temsil etmiyor.

Gömülüye özgü yeni benchmark'ların hepsi aynı sonuca varıyor: **derlenen kod doğru kod değil**. EmbedGym'de (Kasım 2026, 598 emülatör görevi) yalnızca derleme geri bildirimi alan ajanların firmware'i %99,7 oranında derlendi, ama %19,9'u çalışma zamanında başarısız oldu ([arXiv 2611.21845](https://arxiv.org/html/2611.21845)).

Açık modellerdeki en somut gömülü kanıt yoğun 27B Qwen çizgisinden geliyor. Ekim 2026'da yayımlanan kapalı döngü ESP32/QEMU çalışmasında modeller tek bir RTX 4090'da 4-bit GGUF ile koşturuldu. **Qwen3.5-27B (yoğun) %60** başarı alırken aynı ailenin **35B-A3B MoE modeli %26,7'de** kaldı; gpt-5.4 ise %93,3 aldı ([arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)).

Aynı çalışma maliyeti de ölçüyor. Yerel 27B model bir koşuda ortalama **6,90M token ve 109 araç çağrısı** harcadı; gpt-5.4'te bu değerler 0,42M ve 35,5. Koşu başına süre 26,2 dakika. Yazarlar hücre başına 15 koşunun yalnızca "betimsel bir eğilim" verdiğini kabul ediyor; 27B için Wilson %95 güven aralığı 35,7–80,2 ([arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)). 2025'te EmbedBench'in Arduino ayarlarında tüm modeller içinde en iyisi DeepSeek-R1'di (%55,6) ([arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)).

GLM-5.x, DeepSeek V4, Kimi ya da MiniMax gibi büyük açık MoE'leri kapsayan bir gömülü benchmark yok; bu durum kurum içi değerlendirmeyi zorunlu kılıyor. Çalışmalardan iki ders çıkıyor **[çıkarım]**: gömülü ajan işlerinde aktif parametre sayısı önemli görünüyor, ve yerel modeller frontier modellere göre 10–16 kat fazla token harcadığı için çıkarım kapasitesi buna göre boyutlandırılmalı.

Hata biçimleri iyi belgelenmiş:
- **EmbedGym:** etkileşimli testin düzelttiği hataların %33,0'ı ters eşik ya da pin polaritesi, %27,2'si yanlış register, bitmask veya ölçekleme gibi çevre birimi sürücü hataları ([arXiv 2611.21845](https://arxiv.org/html/2611.21845)).
- **EmbedBench:** ESP32 vakalarının %41,9'u eksik header'lardan ve belirtilen ESP-IDF sürümüyle uyumsuz API'lerden kaynaklanan sözdizimi hatası içeriyor ([arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)).
- **EmbedEval:** en zayıf kategoriler DMA, ISR eşzamanlılığı ve threading; Haiku 4.5'te DMA başarısı %8. Listelenen hata desenleri arasında "platformlar arası halüsinasyon" ve "eksik güvenlik koruyucuları" var ([EmbedEval](https://github.com/Ecro/embedeval)).
- **MISRA:** LLM'ler henüz güvenilir değil. Beş LLM'in MISRA C++:2008 analizinde hedef ihlallerin tamamını tutarlı biçimde gideren tek model ChatGPT oldu ([arXiv 2506.23535](https://arxiv.org/abs/2506.23535)). Bir METU tezi, en az ihlal üreten modelin sık sık bozuk kod ürettiği bir "uyum paradoksu" buldu **[doğrulanmadı]** ([METU](https://open.metu.edu.tr/bitstream/handle/11511/118338/Comparative%20Analysis%20Of%20The%20Commonly%20Used%20Code%20Generated%20By%20Large%20Language%20Models%20For%20MISRA%20C%20Compliance.pdf)). Bu yüzden statik uyum skoru tek başına kalite ölçütü yapılmamalı.

Kanıtın en güçlü olduğu teknik **kapalı döngü çalışma zamanı geri bildirimi**:
- Derleme hatalarını tek bir onarım turunda modele geri beslemek sözdizimi hatalarını %34,1'den %3,2'ye indirdi ([arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)).
- EmbedGym'de geçme oranı yalnızca derlemeyle %79,9, pasif çalışma zamanı gözlemiyle %80,8, **etkileşimli donanım testiyle (girdi değiştirme, buton basma, durum inceleme) %89,1** oldu. Ayrıca "hafif modeller EmbedGym ile, frontier modellerin EmbedGym'siz başarısına 30–70 kat düşük maliyetle ulaştı" ([arXiv 2611.21845](https://arxiv.org/html/2611.21845)).
- Geri bildirimin kalitesi zayıf modelleri daha çok etkiliyor. Ayrıntılı test geri bildirimi Qwen3.5-35B-A3B'ye +6, 27B'ye +3, gpt-5.4'e 0 başarılı koşu kazandırdı ([arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)).

Air-gap'te model büyüklüğü sınırlı olduğuna göre, yatırımın önemli kısmı Renode/QEMU senaryo testlerine gitmeli **[çıkarım]**.

Register halüsinasyonuna karşı en sağlam savunma, register bilgisini modelin ezberinden değil CMSIS-SVD'den üretilmiş header'dan ya da bir `svd_lookup` aracından almasıdır. SVDConv, SVD dosyasını şemaya göre doğrulayıp header üretiyor. Ancak SVD'deki hatalar çıktıya taşınıyor; bu yüzden çelişki olduğunda SVD, header ve referans kılavuz yan yana gösterilmeli ([SVDConv](https://open-cmsis-pack.github.io/svd-spec/main/svd_SVDConv_pg.html); [amosnier/ecg](https://github.com/amosnier/ecg)). clangd için compile_commands.json ile çalışan MCP köprüleri mevcut ([clangd-mcp-server](https://glama.ai/mcp/servers/felipeerias/clangd-mcp-server)), ama etkilerini ölçen bir C++ çalışması yok.

Fine-tuning bu sıralamada sona geliyor. Gömülü veriyle sürekli ön-eğitim küçük modelde işe yarıyor: H2LooP, OLMo-3-7B'yi 23,5B token gömülü "depo–datasheet" verisiyle eğitti. Alan içi perplexity %70,4 düştü ve model token doğruluğunda Claude Opus 4.6 ile Qwen3-Coder-30B'yi 8 kategoride geçti ([arXiv 2603.11139](https://arxiv.org/abs/2603.11139)). Ancak büyük MoE ajan modellerinde gömülüye özel LoRA'nın ajan başarısını artırdığına dair kanıt bulunamadı. Bilinen sorunlar:
- Unsloth MoE'de 4-bit QLoRA yerine bf16 LoRA öneriyor; bu, 35B-A3B için bile ~74 GB VRAM demek ([Unsloth MoE](https://unsloth.ai/docs/basics/faster-moe); [Unsloth Qwen3.5](https://unsloth.ai/docs/de/modelle/qwen3.5/fine-tune)).
- MoE LoRA adapter'larının vLLM'e yüklenemediğine dair anekdotlar var ([NVIDIA forum](https://forums.developer.nvidia.com/t/anyone-have-a-solution-for-lora-training-of-recent-moe-models-like-qwen3-5-35b-a3b-or-gemma-4-26b-a4b-and-successfully-running-in-vllm/366223)).
- Tek turlu tool-call verisiyle yapılan bir LoRA, çok turlu BFCL'de %10–22'ye çöktü ([NVIDIA forum](https://forums.developer.nvidia.com/t/help-fine-tuned-qwen3-8b-for-tool-calling-single-turn-is-95-but-multi-turn-bfcl-is-stuck-at-10-22-out-of-ideas/373441)).
- torchtune'un geliştirmesi 2025'te sona erdi ([torchtune](https://raw.githubusercontent.com/meta-pytorch/torchtune/main/README.md)).

Gerçekçi iki fine-tune senaryosu kalıyor: otomatik tamamlama rolündeki küçük yoğun modele kurum kodu ve datasheet'lerle sürekli ön-eğitim uygulamak, ya da ajanın derleme/test aşamasını geçmiş kendi trajektorileriyle, regresyon kontrolü altında SFT yapmak **[çıkarım]**.

Pratik reçete şu **[çıkarım]**:
1. `arm-none-eabi-gcc -Wall -Wextra -Werror` ile cross-compile.
2. Host tarafında birim testleri (GoogleTest/Unity/CppUTest + HAL mock'ları).
3. Renode veya QEMU'da gizli test vektörlü senaryo testleri.
4. clang-tidy/cppcheck, yalnızca bu işlevsel testlerle birlikte.
5. Mümkünse sınırlı donanım-döngüde (HIL) test.

Aynı katmanlar kurum içi değerlendirme setinin de iskeletini oluşturuyor: L0 statik analiz, L1 derleme ve map dosyası kontrolleri, L2 host testleri, L3 emülatör senaryoları, L4 test setinin mutasyonla doğrulanması. EmbedEval bu yapıyı Apache-2.0 lisansla sunuyor ([EmbedEval](https://github.com/Ecro/embedeval)).

Değerlendirme seti şu görev türlerinden oluşmalı **[çıkarım]**:
- SVD'si verilmiş register seviyesi sürücü yazımı.
- FreeRTOS/Zephyr görevleri.
- Geçmiş commit'lerden üretilmiş issue→yama görevleri.
- Kasıtlı enjekte edilmiş volatile, ISR ve DMA hataları.
- Platform göçü.

Her model aynı ajan iskeleti ve aynı token bütçesiyle en az 3 tekrar koşmalı. Wilson güven aralığı ile token ve süre maliyeti raporlanmalı; kuantizasyon (FP8 ve GGUF) ayrı bir değişken olarak test edilmeli.

## Ethernet'te model bölmek hız değil yalnızca kapasite kazandırır

Kısa cevap: evet, aynı ağdaki birden fazla PC/sunucu tek bir modeli birlikte koşturabilir. Linux'ta vLLM ve SGLang çok düğümü resmî olarak destekliyor. vLLM'in önerisi, düğüm içinde TP'yi GPU sayısına, düğümler arasında PP'yi düğüm sayısına eşitlemek. llama.cpp de `rpc-server` + `--rpc` ile heterojen makinelere katman dağıtabiliyor ([vLLM paralellik](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html); [SGLang multi-node](https://docs.sglang.io/references/multi_node_deployment/multi_node.html); [llama.cpp RPC](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)).

Ama sıradan ofis Ethernet'inde (1/10/25 GbE, TCP) bu yalnızca kapasite kazandırır:
- **Tensor parallelism** her katmanda all-reduce gerektiriyor. vLLM dokümanı NCCL logunda `NET/Socket` görünmesini düğümler arası TP için açıkça "verimsiz" sayıyor ve InfiniBand/GPUDirect RDMA öneriyor ([vLLM paralellik](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)). Sarathi-Serve makalesinde 100 Gbps Ethernet üzerinden TP'nin medyan gecikmesi PP'nin yaklaşık 2 katı çıktı **[doğrulanmadı]** ([arXiv 2403.02310](https://arxiv.org/pdf/2403.02310)).
- **Pipeline parallelism** token başına yalnızca aşama sınırında küçük bir aktivasyon gönderdiği için TCP'ye dayanıklı, ama tek kullanıcıyı hızlandırmıyor.

Ölçümler tutarlı:
- llama.cpp RPC ile 10 GbE doğrudan kabloda Qwen2.5-72B Q4_K_M'nin decode hızı tek düğümdeki 11,1 token/s'den **5,9 token/s'ye (−%47)** düştü; prefill ise ikinci makinenin hesap gücüyle hafifçe hızlandı ([kjaiswal](https://github.com/kjaiswal/llama-cpp-distributed-benchmarks)).
- Jeff Geerling'in testinde llama.cpp 1 düğümden 4 düğüme çıkınca Qwen3-235B 20,4'ten 15,2 token/s'ye geriledi; RDMA kullanan exo ise 31,9'a çıktı **[ikincil]** ([ifeng](https://tech.ifeng.com/c/8pJOoKa1vdj); [Geerling](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5)).

Farkı RDMA yaratıyor. İki DGX Spark arasında 200 GbE RDMA doğrudan bağlantıda TP=2 tek düğüme göre medyan **1,59×**, PP=2 ise 1,39× tepe throughput verdi. Ancak tek düğüme sığan modellerde yüksek eşzamanlılıkta **iki bağımsız replika, TP=2'den daha yüksek throughput** sağladı; tek düğümde NVFP4'e geçmek de ikinci düğüm eklemekten daha fazla gecikme kazancı getirdi ([arXiv 2611.20289](https://arxiv.org/abs/2611.20289)). PCIe RTX PRO 6000 veya H100 düğümleri arasında RoCE ile ölçülmüş bir vLLM sonucu bulunamadı; bu bölümdeki değerlendirme DGX Spark ve Mac verilerinden genelleniyor.

Araçların olgunluğu ve Windows gerçekliği seçenekleri daraltıyor:
- llama.cpp RPC README'si kendini "proof-of-concept" olarak tanımlıyor ve RPC sunucusunun açık ağda ya da hassas ortamda asla çalıştırılmamasını söylüyor ([llama.cpp RPC](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)).
- exo Linux'ta yalnızca CPU üzerinde çalışıyor ([exo](https://github.com/exo-explore/exo)).
- KTransformers çok düğümden söz etmiyor ([KTransformers](https://github.com/kvcache-ai/ktransformers)).
- NCCL tabanlı vLLM/SGLang çok düğüm kurulumu Windows'ta resmî olarak yok.
- Çok düğümde trafik şifresiz olduğu için ayrı bir VLAN ya da doğrudan kablo şart; her güncellemede tüm düğümlerin imajları senkron tutulmalı ([vLLM paralellik](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)).

Tek bakımcı için daha iyi alternatif, tek bir güçlü Linux düğümü kurmak ve gerekirse MoE expert'lerini sistem RAM'ine boşaltmak. 2× RTX PRO 6000 + 768 GB DDR5-6400 + EPYC 9175F ile 1T parametreli Kimi K2.6, ik_llama.cpp'de ~18,6–20,9 token/s decode verdi. Bu, 4 Mac'lik RDMA kümesine yakın ve TCP RPC kümesinden iyi ([loftllc.dev](https://loftllc.dev/en/docs/tech/llm-research/kimi-k2-6-local-inference-benchmark/)). Bedeli prefill'in yüzlerce token/s'de kalması (IQ3_K'da soğuk başlangıçta 223–377 token/s). Uzun bağlamlı ajan promptlarında ilk token süresi onlarca saniyeye çıkabilir; ayrıca büyük yeni MoE'ler için llama.cpp fork'larına bağımlı kalınır **[çıkarım]**.

Çok kullanıcılı ölçeklemenin anahtarı "multithread" değil, **continuous batching**. GPU tek bir forward pass'te birden çok dizinin token'ını birlikte işliyor. Decode belleğe bağlı olduğu için 1 kullanıcıdan 8–16 kullanıcıya çıkmak toplam throughput'u kat kat artırırken kullanıcı başına hızı yalnızca biraz düşürüyor **[çıkarım]**. llama-server'da bu `-np` slotları ve varsayılan açık `--cont-batching` ile, vLLM'de `--max-num-seqs` ile yönetiliyor. vLLM başlangıçta "GPU KV cache size" ve "Maximum concurrency" değerlerini logluyor ([llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md); [vLLM paralellik](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)).

Gerçek sınır KV belleği: eşzamanlılık × bağlam uzunluğu × token başına KV ≤ boş VRAM. Birkaç somut veri noktası:
- DeepSeek V4-Pro-0813'ün 8×H200'deki ~3,1M token KV kapasitesi kabaca 23–24 eşzamanlı 128K oturuma karşılık geliyor **[çıkarım]**.
- Aynı yapılandırmada 8 eşzamanlı istekte GPU başına 69,45 token/s ve 64K girdide p50 TTFT 403 ms ölçülmüş ([Dynamo V4-Pro-0813](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813)).
- GLM-5.3'ün 8×B200 tarifi 1M bağlamda `--max-num-seqs 32` kullanıyor ([vLLM GLM-5.3](https://recipes.vllm.ai/zai-org/GLM-5.3.md)).

Doğru mimari, modeli makinelere bölmek değil; her makinede (veya GPU grubunda) bağımsız bir replika çalıştırıp önüne LiteLLM gibi bir gateway koymak. Bu yapıda ağda yalnızca HTTP trafiği taşınır ve 1 GbE yeterli olur. Windows makineler de llama.cpp ile orta boy replikalar çalıştırarak havuza katılabilir **[çıkarım]**.

## Kalıcı air-gap'in asıl düşmanı donmuş yazılım yığını ve medya ömrü

Arşivlemenin birimi "ağırlık dosyası" değil. Sabitlenmiş commit'teki depo, motorun çalışma anında çektiği her şey, GGUF dönüşümleri, başlatma notları ve hash manifesti birlikte arşivlenmeli **[çıkarım]**. İki tuzak var: `HF_HUB_OFFLINE` önbellekte dosya yoksa hata veriyor ve önbellekteki dosya için bile sürüm kontrolü amacıyla HTTP isteği yapıyor. Ayrıca Linux'ta oluşturulan HF önbellek symlink'leri Windows'ta gezilemeyebiliyor ([HF ortam değişkenleri](https://huggingface.co/docs/huggingface_hub/package_reference/environment_variables)).

Her model için ayrı bir klasör şunları içermeli:
- safetensors dosyaları, `config.json`, `generation_config.json`, tokenizer dosyaları, `chat_template.jinja`, LICENSE ve model kartı.
- `trust_remote_code` gerekiyorsa okunup incelenmiş `.py` dosyaları.
- tiktoken dosyaları, MTP/DSpark drafter ağırlıkları ve DeepSeek'in `encoding` klasörü.
- Q8_0/Q5_K_M/Q4_K_M GGUF dosyaları ve bunları üreten llama.cpp commit'i.
- Tam başlatma komutunu ve bilinen parser hatalarını içeren bir `SERVE.md`.
- Değerlendirme baz çizgisi.
- İmzalı `SHA256SUMS` dosyası.

Remote code ciddi bir risk. Transformers güvenlik politikası remote code dosyalarının "her zaman" doğrulanmasını ve revision sabitlenmesini öneriyor ([SECURITY.md](https://raw.githubusercontent.com/huggingface/transformers/main/SECURITY.md)). CERT VU#456290'a göre Transformers 4.57.0–5.16.1 uzak Python dosyalarını onay kontrolünden önce diske yazıyordu ([CERT](https://kb.cert.org/vuls/id/456290)). CVE-2026-5241 ise `trust_remote_code=False` iken bile güvenilmeyen bir config'in okunabildiğini gösteriyor ([Rapid7](https://www.rapid7.com/db/vulnerabilities/cve-2026-5241/)). Bu yüzden yalnızca safetensors ve GGUF kabul edilmeli. Pickle formatı (`.bin/.pt/.ckpt`) tasarım gereği kod çalıştırıyor; PyTorch dönüştürme aracının kendisinde de keyfi kod çalıştırma bulgusu var ([HF safetensors denetimi](https://huggingface.co/blog/safetensors-security-audit)).

En kritik uzun vadeli kısıt NVIDIA sürücü dalı:
- Production Branch 1 yıl, Long Term Support Branch (LTSB) 3 yıl boyunca "makul çaba" ile hata ve güvenlik güncellemesi alıyor ([NVIDIA Driver Lifecycle](https://docs.nvidia.com/datacenter/tesla/drivers/driver-lifecycle.html)).
- Arama özetine göre R580 LTSB'nin destek sonu Haziran 2028 **[doğrulanmadı]** ([NVIDIA Datacenter Drivers](https://docs.nvidia.com/datacenter/tesla/drivers/latest/pdf/NVIDIA_Datacenter_Drivers.pdf)).
- CUDA 13.x en az 580 sürücü istiyor ([CUDA Minor Version](https://docs.nvidia.com/deploy/cuda-compatibility/620/minor-version-compatibility.html)).

Air-gap'te destek sonu "çalıştığı sürece dokunma" anlamına geliyor. Bu yüzden asıl kural şu: sürücü, kernel, CUDA, Container Toolkit ve motor imajları tek bir donmuş "platform sürümü" (ör. `platform-2026.12`) olarak arşivlenmeli ve parça parça güncellenmemeli **[çıkarım]**.

Yeni nesil GPU daha yeni CUDA ve framework sürümleri istiyor. Blackwell için CUDA 12.8 ve PyTorch 2.7.0+ gerekti; eski binary'ler "no kernel image" hatası verdi ([CUDA 12.8.1](https://docs.nvidia.com/cuda/archive/12.8.1/cuda-toolkit-release-notes/index.html); [PyTorch forum](https://discuss.pytorch.org/t/pytorch-support-for-sm120/216099)). Henüz çıkmamış bir nesil için sürücü arşivlenemez. Sonuç olarak yedek GPU'lar **aynı SKU'dan** alınmalı. Yine de kesintiden önce en yeni sürücü, CUDA, PyTorch ve vLLM paketleri ile llama.cpp kaynak kodu, derleme araç zinciriyle birlikte arşive konmalı; çünkü kaynaktan derleme yeni bir `CMAKE_CUDA_ARCHITECTURES` değeriyle yeniden yapılabilir **[çıkarım]**.

Yazılım tedariki için olgun açık araçlar mevcut:
- `pip download` + `--no-index --find-links`; setuptools ve wheel ayrıca indirilmeli ([pip](https://pip.pypa.io/en/stable/cli/pip_download/); [Python Discourse](https://discuss.python.org/t/pip-download-doesnt-download-all-dependencies-setuptools-and-wheel-are-missing/56824)).
- Proxy'si kaldırılmış Verdaccio ([Verdaccio](https://www.verdaccio.org/docs/linking-remote-registry)).
- aptly snapshot'ları ([aptly](https://manpages.ubuntu.com/manpages/noble/man1/aptly.1.html)).
- `docker save/load` + yerel registry ([DGX air-gap](https://docs.nvidia.com/dgx/dgx-rhel8-install-guide/installing-on-air-gapped-system.html)).

Depolama medyasının ömrü sanıldığından kısa:
- JEDEC JESD218'e göre güç verilmeden saklanan client SSD 30°C'de ~1 yıl, enterprise SSD 40°C'de yalnızca ~3 ay veri tutma için spesifiye ediliyor ([JEDEC/FMS 2011](https://files.futurememorystorage.com/proceedings/2011/20110810_T1B_Cox.pdf)).
- Dell de 3 aydan uzun kapalı kalan enterprise sistemlerde SSD/NVMe arızası görülebileceğini söylüyor ([Dell KB](https://www.dell.com/support/kbdoc/en-ca/000198930/)).
- LTO için üretici iddiası 30 yıla kadar, muhafazakâr tahminler 5–10 yıl. Fujifilm yaklaşık 5 yılda bir medya ve sistem yenilemesi öneriyor **[doğrulanmadı]** ([TechTarget](https://www.techtarget.com/searchdatabackup/answer/How-to-estimate-the-lifespan-of-backup-tape-media); [Fujifilm](https://page-datastorage-na.fujifilm.com/rs/511-LVI-950/images/GuideToTapeStorageForBusiness.pdf)).

Uygulanabilir strateji şu **[çıkarım]**: canlı depoda ZFS mirror/RAIDZ2 ve aylık scrub; ikinci sunucuda bağımsız bir kopya; iki fiziksel konumda güç verilmeden saklanan HDD ve/veya LTO; yılda bir `sha256sum -c` doğrulaması; yaklaşık 5 yılda bir medya göçü.

Donanım arızası istatistikleri yedek parça sayısını belirliyor. Meta'nın Llama 3 eğitiminde 16.384 H100 üzerinde 54 günde 419 beklenmeyen kesinti yaşandı. En büyük kalemler arızalı GPU (148) ve HBM3 bellek (72); güç kaynağı yalnızca 3 ([arXiv 2407.21783](https://arxiv.org/html/2407.21783)). Tablonun yüzdeleri kendi içinde tutarsız **[çelişki]**.

Bu veriden kaba bir ekstrapolasyonla, tam yükte GPU başına yılda ~%6 "arızalı GPU" olayı ve 8 GPU'lu bir sunucuda yılda ~0,9 GPU kaynaklı kesinti çıkıyor. Ancak bunlar eğitim yükü altındaki iş kesintileri, kalıcı donanım ölümü değil **[çıkarım]**. NCSA Delta çalışması ise H100'de düzeltilemeyen ECC hataları arasındaki ortalama sürenin A100'e göre 3,2 kat kısa olduğunu buldu ([arXiv 2503.11901](https://arxiv.org/html/2503.11901v4)).

Bu verilerden şu yedek parça listesi çıkıyor **[çıkarım]**: aynı SKU'dan en az 2 (tercihen %10–15 oranında) soğuk yedek GPU; her PSU modelinden 2 yedek; fan, NVMe, DIMM ve NIC yedekleri; mümkünse tam bir yedek şasi. GPU'lar DCGM üzerinden ECC ve row-remap açısından izlenmeli. SXM tabanlı 8-GPU sunucularda tek GPU arızasının baseboard değişimi gerektirebileceği, PCIe kartlarda ise tek kartın değiştirilebileceği düşünülüyor; bu karşılaştırma kaynakla doğrulanmadı.

İnternetsiz operasyonun geri kalanı disiplin meselesi:
- **Zaman senkronizasyonu:** Red Hat'in izole ağ deseni doğrudan uygulanabilir: `local stratum` + `orphan` ile birbirini senkronlayan iki chrony sunucusu **[doğrulanmadı]** ([RHEL chrony](https://docs.redhat.com/en/documentation/red_hat_enterprise_linux/10/html/configuring_time_synchronization/using-chrony); [NTP orphan](https://www.eecis.udel.edu/~mills/ntp/html/orphan.html)). TLS ve log korelasyonu buna bağlı.
- **İzleme:** tamamen yerel olmalı: Prometheus, DCGM exporter, Grafana, Alertmanager **[çıkarım]**.
- **Runbook'lar:** ikinci bir kişinin uygulayabileceği netlikte yazılmalı ve kâğıt kopyaları tutulmalı **[çıkarım]**.
- **Tatbikatlar:** üç ayda bir "birincil düğümü kapat, yedeğe geç"; yılda bir "golden image'dan sıfır sunucuya geri yükle" tatbikatı yapılmalı **[çıkarım]**.

Güvenlikte air-gap tehdit modelini değiştiriyor ama ortadan kaldırmıyor: prompt injection'ın kaynağı artık iç depolar, README'ler ve USB ile gelen içerik. NVIDIA AI Red Team, kodlama ajanları için kontrolü prompt filtrelemeye değil izolasyona dayandırıyor ([NVIDIA AI Red Team](https://developer.nvidia.com/blog/practical-security-guidance-for-sandboxing-agentic-workflows-and-managing-execution-risk)):
- Çalışma alanı dışına yazma işletim sistemi düzeyinde engellenmeli.
- Ajan konfigürasyon dosyaları ajanın değiştirmesine kapatılmalı.
- Paylaşımlı kernel'li konteyner yerine VM/microVM kullanılmalı.
- "Allow-once / run-many" yeterli bir kontrol sayılmamalı.

Windows istemcide bu, ajan komutlarını Hyper-V/WSL2 VM'inde ya da ayrı bir Linux "ajan çalışma sunucusunda" koşturmak demek **[çıkarım]**.

Son halka, yıllar sonra USB ile gelecek bir modelin "neye göre daha iyi" olduğunu söyleyebilecek çevrimdışı değerlendirme düzeni. `bfcl-eval` yerel vLLM/SGLang ile tamamen çevrimdışı çalışıyor; leaderboard sonuçlarını yeniden üretmek için sürümün sabitlenmesi (`bfcl-eval==2025.8.25`) öneriliyor ([PyPI bfcl-eval](https://pypi.org/project/bfcl-eval/); [BFCL](https://gorilla.cs.berkeley.edu/leaderboard.html)). Bunun üzerine şunlar eklenmeli **[çıkarım]**:
- Kurumun kendi ajan araç şemalarıyla 100–300 senaryoluk bir tool-call regresyon seti.
- Gömülü C++ değerlendirme seti.
- Performans ölçümleri.

Tüm aile, motor ve kuantizasyon kombinasyonlarının baz çizgisi kesintiden önce alınmalı. Gelen her artefakt şu hattan geçmeli: karantina → hash kontrolü → pickle reddi → remote code incelemesi → duman testi → regresyon → canary → üretim.

## Önerilen set: 8×B200 en geniş, 8×H100 en dar marjı veriyor

Aşağıdaki öneriler yukarıdaki kanıtlardan türetilmiş çıkarımlar; her biri kesinti öncesinde burn-in ile doğrulanmalı.

Tüm öneriler, ana düğüme ek olarak 2–3× RTX PRO 6000 sınıfı bir **yardımcı düğüm** varsayıyor. Bu düğüm sohbet, hızlı model, FIM, embedding, reranker ve OCR servislerini taşıyor; ana düğüm çöktüğünde de acil ajan donanımı oluyor. Bütçe yoksa bu roller ana düğümden 1–2 GPU ayrılarak karşılanabilir, ancak bu, 8×H200'de GLM-5.3 FP8'i imkânsız kılar.

Donanım sıralaması net:
- **8×B200:** GLM-5.3'ü resmî tarifle tam 1M bağlamda taşıyan, bir GPU kaybında NVFP4 ile aynı aileyi sürdürebilen ve Blackwell'e özgü hızlı yollara erişebilen tek seçenek.
- **8×H200:** aynı birincil modeli taşıyor, ama bozulmuş modda bir alt sınıfa düşüyor.
- **8×H100 ve RTX PRO 6000:** frontier sınıfını resmî olarak taşıyamıyor.

| Donanım (toplam bellek) | Birincil ajan | Yedek ajan (farklı aile) | Bir GPU kaybında | Kritik uyarılar |
|---|---|---|---|---|
| **8×B200** (1.440 GB) | GLM-5.3 FP8 (`zai-org/GLM-5.3`), vLLM TP8, FP8 KV, 1M bağlam, `--max-num-seqs 32` | DeepSeek V4.1-Flash-1017 (MIT); motor desteği doğrulanmazsa V4-Pro-0813 ya da MiMo-V2.6-Pro (MIT) | GLM-5.3 NVFP4 TP4 (465 / 720 GB) [çıkarım] | NVFP4 yeniden paketleri ek lisans taşıyor; V4.1-Flash'ın boyutu doğrulanmadı; TRT-LLM yalnızca opsiyonel |
| **8×H200** (1.128 GB) | GLM-5.3 FP8, vLLM TP8 (resmî tek düğüm) | DeepSeek V4-Pro-0813 (MIT; Dynamo'da 1M bağlamla doğrulanmış); alternatif V4.1-Flash-1017 | GLM-5.3-Flash FP8 TP4 (≈330 / 564 GB) | NVFP4 yok; spekülatif decode H200'de kapalı; iki büyük aile aynı anda sığmıyor |
| **8×H100** (640 GB) | GLM-5.3-Flash FP8 (MIT), vLLM TP8 | DeepSeek V4-Flash-0731 (MIT), soğuk geçiş | DeepSeek V4-Flash TP4 | GLM-5.3 ve V4-Pro sığmıyor; tarifte H100 "yalnızca seçenek"; Hopper'da MXFP4 expert'ler FP8'e açılıyor [doğrulanmadı] |
| **8×RTX PRO 6000** (768 GB) | Burn-in geçerse GLM-5.3 NVFP4 TP8; geçmezse GLM-5.3-Flash TP4 + DeepSeek V4-Flash-0731 TP4 eşzamanlı | İkili kurulumda yedek zaten sürekli açık | Kalan 4 GPU'da tek aile | SM120'de NVFP4 doğrulanmadı; NVLink yok; doğrulanmış tek büyük model tarifi DS V4-Flash TP8+EP (spekülatif decode'suz) |
| **4×RTX PRO 6000** (384 GB) | GLM-5.3-Flash NVFP4 (204 GB) TP4 [SM120 doğrulanmalı] | DeepSeek V4-Flash-0731 (MIT), soğuk geçiş | Qwen3.8-27B / Qwen3.6-27B tek GPU | Frontier sınıfı yok; büyük MoE için RAM offload fork'lara bağımlı |

Lisans politikası yalnızca OSI onaylı lisansları kabul ediyorsa B200 ve H200 satırlarında roller yer değiştirir: DeepSeek (MIT) birincil, GLM-5.3-Flash (MIT) yedek olur. GLM-5.3 ile aynı tabanı paylaşan GLM-5.2 (MIT) da bir aday. Ancak GLM-5.2'nin resmî FP8 deposunun varlığı HF kartında doğrulanmadı ve BF16 sürümü ~1,5 TB tutuyor ([morphllm](https://www.morphllm.com/glm-5-2)). Listede olmayan 8×B300 ise vLLM tarifine göre Kimi K3 ailesini tek düğümde taşıyabilen tek sınıf ([vLLM Kimi-K3](https://recipes.vllm.ai/moonshotai/Kimi-K3.md)).

| Rol | Birincil | Yedek | Lisans | Motor / yer |
|---|---|---|---|---|
| Sohbet, inceleme, görsel | Qwen3.8-27B (BF16/FP8) | Qwen3.6-27B; Gemma 4 31B (farklı aile) | Apache-2.0 | vLLM, yardımcı düğüm |
| Hızlı (özet, başlık, compaction) | Qwen3.6-35B-A3B, düşünme kapalı | Qwen3-Coder-30B-A3B; Gemma 4 26B-A4B | Apache-2.0 | vLLM |
| FIM tamamlama | Qwen2.5-Coder-7B base, Q8_0 | Qwen2.5-Coder-1.5B (CPU); Qwen3-Coder-30B-A3B FIM | Apache-2.0 (her boyut ayrıca kontrol edilmeli) | llama-server + llama.vscode |
| Embedding | Qwen3-Embedding-8B (veya 4B) | harrier-oss-v1-0.6b; bge-m3 | Apache-2.0 [doğrulanmadı]; MIT; MIT | vLLM / sentence-transformers |
| Reranker | Qwen3-Reranker-4B | bge-reranker-v2-m3 (yalnızca metin) | Apache-2.0 | Embedding ile aynı GPU |
| Doküman | Docling + PaddleOCR-VL-1.6 | GLM-OCR | MIT; Apache-2.0; MIT | Yardımcı düğüm |
| Vektör ve kod araması | LanceDB + clangd/ctags/ripgrep | SQLite FTS5 + sqlite-vec; Qdrant | Apache-2.0; MIT/Apache; Apache-2.0 | Gömülü |
| Acil ajan | Qwen3.6-27B GGUF | gpt-oss-120b (MXFP4, harmony); Devstral Small 2 | Apache-2.0 | llama.cpp |
| Gateway | LiteLLM (MIT çekirdek) + kendi audit log'u | nginx/HAProxy | MIT | Linux |
| Sunucu işletim sistemi | Ubuntu LTS + Docker, vLLM | SGLang; llama.cpp | – | – |

## Kesintiden önce 24 adımlık kontrol listesi

| # | Alan | Yapılacak | Kabul ölçütü |
|---|---|---|---|
| 1 | Lisans | Her checkpoint'in LICENSE dosyasını revision hash'iyle birlikte arşivle; GLM-5.3 License, NVIDIA Open Model Agreement, OpenMDW ve diğer özel lisanslar için yazılı hukuk onayı al | İmzalı lisans envanteri var; arşivde MiniMax, Codestral ya da NC lisanslı hiçbir artefakt yok |
| 2 | Model seçimi | Kesinti tarihine en yakın sürümleri son kez tara (ör. DeepSeek V4.1-Pro ağırlıkları, yeni nokta sürümler) | Seçim, kurum içi değerlendirme sonuçlarıyla gerekçelendirilmiş |
| 3 | Model arşivi | Her model için sabit commit'te tüm depoyu, chat template'i, generation_config'i, tokenizer'ı ve model kartını; drafter/MTP/DSpark ağırlıklarını, DeepSeek `encoding` klasörünü ve tiktoken dosyalarını al | `HF_HUB_OFFLINE=1` ile yerel yoldan soğuk başlatma başarılı |
| 4 | GGUF | Acil durum modelleri için Q8_0/Q5_K_M/Q4_K_M dosyalarını, bunları üreten llama.cpp commit'ini, imatrix'i ve harici `.jinja` dosyasını sakla | llama-server ile tool-call duman testi geçiyor |
| 5 | Bütünlük | Tüm dosyalar için imzalı SHA256SUMS ve bir ana manifest oluştur; imza anahtarını çevrimdışı yedekle | `sha256sum -c` temiz |
| 6 | Motor imajları | vLLM ve SGLang'ın dondurulmuş sürümlerini `docker save` ile kaydet; FlashInfer kernel'lerinin dahil olduğunu ve torch_compile_cache'in aynı donanımda ısıtıldığını doğrula | `docker run --network none` önce `--load-format dummy` ile, sonra tam ağırlıkla başlıyor |
| 7 | llama.cpp | Statik binary'leri (Linux + Windows CUDA), kaynak kodu ve CMake/gcc/CUDA toolkit'i arşivle | Ağsız bir makinede kaynaktan derleme tekrarlanabiliyor |
| 8 | Platform | Sürücüyü (R580 LTSB ya da seçilen dal), kernel'i, CUDA'yı, Container Toolkit'i ve cuda-compat paketlerini tek bir `platform-2026.12` olarak dondur | Golden image'dan kurulan sunucu ilk denemede servis veriyor |
| 9 | Gelecek GPU | En yeni sürücü, CUDA, PyTorch ve vLLM paketlerini ayrı bir arşive koy | Envanterde sürüm ve tarih notu var |
| 10 | Yazılım depoları | pip wheelhouse (`--require-hashes`, setuptools/wheel dahil), proxy'si kaldırılmış Verdaccio, aptly snapshot + GPG anahtarı, registry:2, Windows MSU paketleri, VS Code + `.vsix` uzantıları hazırla | Temiz bir VM'de ağsız kurulum tamamlanıyor |
| 11 | RAG ve doküman | `docling-tools models download` çalıştır; PaddleOCR-VL'yi ve embedding/reranker depolarını indir; `DOCLING_ARTIFACTS_PATH`'i ayarla | Örnek bir datasheet ağsız VM'de uçtan uca indeksleniyor |
| 12 | Gömülü araç zinciri | arm-none-eabi-gcc, clang/clangd/clang-tidy, cppcheck, Renode, QEMU, CMSIS-SVD/pack'ler, proje sürümlerine sabitlenmiş vendor SDK/HAL'ler, test çatıları ve EmbedEval'i arşivle | Örnek proje ağsız ortamda cross-compile + Renode testinden geçiyor |
| 13 | Çevrimdışı ayarlar | `HF_HUB_OFFLINE=1`, `VLLM_NO_USAGE_STATS=1`, `VLLM_HAS_FLASHINFER_CUBIN=1`, `--enable-offline-docs` ve tiktoken yolunu ayarla; güvenlik duvarında REJECT kullan | Dışarıya bağlantı denemesi logu boş |
| 14 | Tool-call regresyonu | Her (motor, sürüm, checkpoint, template) dörtlüsü için streaming dahil duman testi, sabit sürümlü BFCL ve kurum şemalarıyla 100–300 senaryo koş; kesilmede boş tool-call oluşup oluşmadığını kontrol et | Baz çizgisi arşivde; kabul eşikleri belirlenmiş |
| 15 | Gömülü değerlendirme | L0–L4 katmanlı seti her aile ve kuantizasyon için en az 3 tekrarla koş; Wilson güven aralığı ile token ve süre maliyetini raporla | Sonuçlar model klasörlerinin `eval/` dizininde |
| 16 | Soak testi | 72 saatlik yük altında bellek kaymasını ve prefix caching etkisini izle | Haftalık yeniden başlatma planı runbook'ta |
| 17 | Bozulmuş mod | TP8/TP4/TP2×PP ve tek GPU GGUF başlatma betiklerini gerçek donanımda test et | Bir GPU çıkarılarak yapılan tatbikatta yedek yapılandırma ayağa kalkıyor |
| 18 | Gateway ve istemci | LiteLLM/nginx yapılandırmasını, sağlık kontrolünü, canary isteklerini ve kendi audit log'unu kur; Windows ajan istemcisinde `reasoning_content` geri gönderimini doğrula | Oturum başı yönlendirme ve failover tatbikatı başarılı |
| 19 | Ajan güvenliği | Ajan komutlarını VM/sandbox içinde çalıştır; konfigürasyonu salt okunur yap; kurumsal denylist tanımla; yalnızca safetensors/GGUF kabul et | Kırmızı takım denemesi kayıt altında |
| 20 | Donanım yedekleri | Aynı SKU'dan en az 2 (tercihen %10–15) GPU ile PSU, fan, NVMe, DIMM ve NIC yedekleri al; mümkünse yedek şasi; hepsini aynı firmware'e getir | Her yedek parça kesinti öncesinde takılıp test edilmiş |
| 21 | Depolama | ZFS mirror/RAIDZ2 + ikinci sunucu + iki konumda güç verilmeden saklanan HDD/LTO kur; arşiv için SSD'ye güvenme | Yıllık doğrulama ve 5 yıllık medya göçü takvimde |
| 22 | Zaman ve PKI | İki chrony sunucusu (`local stratum` + `orphan`) kur; çevrimdışı kök CA oluşturup GPO ile dağıt | Saat kayması ve sertifika bitiş alarmları çalışıyor |
| 23 | İzleme | Prometheus + DCGM exporter (ECC, row remap, XID) + Grafana + Alertmanager ve yerel bir alarm kanalı kur | Yapay bir arıza alarmı tetikliyor |
| 24 | Runbook ve DR | Runbook'ları kâğıda ve çevrimdışı wiki'ye yaz; golden image + autoinstall/Ansible ve USB içeri alma hattını hazırla | İkinci bir kişi runbook'la tam geri yüklemeyi yapabiliyor |

## Sonuç

Kalıcı air-gap'te kalite tavanı kesinti anında donar ve GLM-5.3 ya da DeepSeek ağırlıkları yıllar içinde iyileşmez. Yıllar boyunca iyileştirilebilen tek katman ortamdır: Renode/QEMU senaryoları, SVD araçları, clangd entegrasyonu ve kurum içi değerlendirme seti. Üstelik bu katmanı tek mühendis çevrimdışıyken genişletebilir. Kanıtlar da aynı yönü gösteriyor: hafif bir model zengin bir kapalı döngüyle, onsuz çalışan frontier modelin başarısına çok daha düşük maliyetle ulaşabiliyor. Bu yüzden bütçenin bir kısmını bir kademe daha büyük GPU yerine simülasyon ve test altyapısına ayırmak, uzun vadede daha yüksek getiri sağlar.

İkinci ders, donanımın FLOPS'a değil bozulma yoluna göre seçilmesi gerektiği. 8×B200'ün 8×H200'e göre fazladan 312 GB belleği, aynı model ailesinin bir GPU kaybından sonra da çalışmaya devam edip edemeyeceğini belirliyor. Üçüncü ders, lisansın aile bazında değil checkpoint bazında değerlendirilmesi gerektiği. GLM-5.2 MIT iken GLM-5.3 özel lisanslı; NVFP4 yeniden paketleri ise yeni bir lisans katmanı ekliyor. Hukuk onayı bu yüzden revision hash'ine bağlanmalı. Son olarak, en güçlü açık modelin (Kimi K3.1 Pro) önerilen düğümlerin hiçbirine sığmaması, açık modellerle tek düğüme kurulabilen modeller arasındaki farkın gerçek darboğaz olduğunu gösteriyor. Gelecekte USB ile gelecek her model, ancak bugün arşivlenen değerlendirme düzeni sayesinde bilinçli biçimde benimsenebilir.
