# LLM'lerin C/C++ ve Gömülü Sistem Yazılımı Başarımı ve Gömülü C++ Ajanını Güçlendiren Teknikler (Aralık 2026 itibarıyla)

> Araştırma tarihi: 2026-12-02. Kaynaklar 2023–Kasım 2026 arası. "[DOĞRULANMADI]" etiketi yalnızca arama özeti / ikincil sayfa üzerinden görülen ya da çapraz kontrol edilemeyen bilgileri işaretler. Bazı 2026 sonu makalelerinde geçen model adları (ör. "GPT-6 Luna", "Muse Glimmer 30B") bu araştırmada bağımsız olarak doğrulanamadı.

## 1. C/C++'a özgü benchmark'lar: hangi açık modeller C/C++ bölümlerinde önde?

### Takeaway
C ve C++, çok dilli issue-çözme benchmark'larında sürekli olarak en zor diller arasında. Ancak 2026 sonu itibarıyla **açık ağırlıklı modeller için yayımlanmış, güvenilir, C/C++'a özel bir sıralama bulunamadı**: güncel leaderboard'lar çoğunlukla toplam skor veriyor ve bu skorlar çoğu zaman üreticinin kendi beyanı. Model seçimi için C/C++ bölümüne dayanmak yerine dahili değerlendirme şart.

### Cited Findings
- **Multi-SWE-bench (Nisan 2025, ByteDance)**: C için 128 örnek var (zstd 29, jq 17, ponyc 82), C++ için 129 (Catch2 12, fmt 41, nlohmann/json 55, simdjson 20, cpp-httplib 1). — [Multi-SWE-bench paper (arXiv 2504.02605)](https://arxiv.org/html/2504.02605v1)
- Aynı makalede (2025 başı modelleri) C/C++ çözme oranları çok düşük. C++'ta en iyi sonuç Claude-3.7-Sonnet + OpenHands ile %14.73. Açık modellerde C++'ta DeepSeek-V3 %7.75 (SWE-agent/OpenHands), DeepSeek-R1 %6.20 (SWE-agent), Qwen2.5-72B-Instruct en fazla %2.33. C'de açık modellerin en iyisi DeepSeek-V3 %3.13. — [arXiv 2504.02605, Tablo 4](https://arxiv.org/html/2504.02605v1)
- Makaleye göre C/C++'ta bazı modellerin zorlanmasının nedeni "manuel bellek yönetimi ve karmaşık derleme hatları". Yamalar zorluk arttıkça çok dosyaya yayılıyor: C++'ta değiştirilen ortalama dosya sayısı kolay/orta/zor için 2.2 / 3.3 / 11.1. — [arXiv 2504.02605](https://arxiv.org/html/2504.02605v1)
- **SWE-bench Multilingual**: yalnızca 30 C ve 12 C++ görevi içeriyor. Resmî analize göre (Claude 3.7 Sonnet + SWE-agent, toplam yaklaşık %43) en yüksek çözme oranı Rust'ta, **en düşüğü C/C++'ta**. Bu analiz açık bir modelle yapılmadı. — [swebench.com/multilingual](https://swebench.com/multilingual) (arama özeti üzerinden)
- **Multi-SWE-bench, 2026 toplam skorları (açık ağırlıklı)**: llm-stats'te MiniMax M2.7 %52.7, M2.5 %51.3, M2.1 %49.4. Listede yalnızca 6 model var ve **hepsi kendi beyanı (self-reported), 0'ı doğrulanmış**. BenchLM de (Temmuz 2026) MiniMax M2.7'yi %52.7 ile açık ağırlıklı model olarak listeliyor. Bu skorlar C/C++ bölümü değil, toplam. — [llm-stats](https://llm-stats.com/benchmarks/multi-swe-bench); [BenchLM](https://benchlm.ai/benchmarks/multiswebench) [DOĞRULANMADI: arama özeti]
- **SWE-Bench ProMax** (büyük ölçekli çok dilli refactoring, arXiv 2608.09802, 2026): arama özetine göre C++'ta en iyi model Qwen3.5 (%54.5); Python'da (%48.3) ve C'de (%75.0) en iyisi GPT-5.2. — [arXiv 2608.09802](https://arxiv.org/pdf/2608.09802) [DOĞRULANMADI: PDF okunamadı, sayılar yalnızca arama özetinden]
- **SWE-MeM** (arXiv 2606.28434): Qwen3-Coder-30B-A3B'nin SWE-bench Multilingual toplam skoru bellek yönetimi tekniğiyle %35.3'ten %40.7'ye çıkıyor (dil kırılımı yok). — [arXiv 2606.28434](https://arxiv.org/pdf/2606.28434) [DOĞRULANMADI: arama özeti]

### Inferences
- C++ örnek sayıları küçük (SWE-bench Multilingual'da 12 C++ görevi). Bu kadar az görevde iki model arasındaki birkaç puanlık fark istatistiksel olarak anlamsız; C/C++ alt kümesine dayanarak model sıralamak riskli.
- Multi-SWE-bench'in C/C++ depoları (fmt, json, simdjson, zstd, jq) masaüstü/kütüphane kodu. Bunlar gömülü işlerin (register, ISR, RTOS, HAL) iyi bir temsilcisi değil. Bu benchmark'larda yüksek skor genel C++ yetkinliğini gösterir, ama gömülü doğruluğu garanti etmez.
- Açık modeller arasında genel agentic kodlamada MiniMax M2.x, Qwen3.5 ailesi ve (başka çalışmalarda) GLM/Kimi/DeepSeek öne çıkıyor. Bunları C/C++ için kısa listeye almak makul, ama nihai seçim dahili gömülü değerlendirmeyle yapılmalı.

### Gaps
- **Aider Polyglot C++ alt kümesi**: Aider leaderboard'u dil bazında kırılım yayımlamıyor gibi görünüyor; bu oturumda C++'a özel bir Aider sonucu bulunamadı.
- **MultiPL-E C++**: 2025–2026 açık modelleri için güncel MultiPL-E C++ skorları bu araştırmada toplanamadı. Benchmark doygunluğa yakın olduğundan ayırt edici gücü de düşük olabilir (çıkarım).
- GLM-5, Kimi K2.x, DeepSeek V3.2/V4, Qwen3.5-397B gibi 2026 açık modelleri için Multi-SWE-bench C/C++ dil kırılımı bulunamadı (multi-swe-bench.github.io içeriği çekilemedi).

## 2. Gömülü sistemlere özgü benchmark'lar ve makaleler (model bazında sonuçlarla)

### Takeaway
2025–2026'da gömülü alana özel benchmark'lar hızla çoğaldı (EmbedAgent/EmbedBench, EmbedEval, EmbedGym, kapalı döngü ESP32 değerlendirmesi, Embedded Arena). Hepsinde ortak bulgu şu: **derlenen kod doğru kod demek değil.** Simülasyon veya donanımla çalışma zamanı geri bildirimi başarıyı belirgin biçimde artırıyor. Açık modellerde 2025'te DeepSeek-R1, 2026'daki yerel testlerde ise yoğun (dense) Qwen3.5-27B öne çıkıyor. Yine de en iyi kapalı modellerin gerisindeler.

### Cited Findings
- **EmbedAgent / EmbedBench** (arXiv 2506.11003, Haziran 2025; ICSE 2026'ya kabul edildi): 3 platformda (Arduino Uno, ESP32, Raspberry Pi Pico) 9 elektronik bileşen üzerine 126 vaka. Değerlendirme Wokwi simülatöründe yapılıyor ve üç rol taklit ediliyor: programcı, mimar (devre tasarımı), entegratör (platform göçü). — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2); [ICSE 2026](https://conf.researchr.org/details/icse-2026/icse-2026-research-track/260/EmbedAgent-Benchmarking-Large-Language-Models-in-Embedded-System-Development)
- EmbedBench pass@1 (%). Sütunlar: Ayar 1 / Ayar 2 (Arduino C++) / Arduino→ESP32 (ESP-IDF) / Arduino→Pico (MicroPython):
  - DeepSeek-R1: 55.6 / 50.0 / 21.4 / 60.3 (Arduino ayarlarında **tüm modeller içinde en iyisi**)
  - Claude 3.7 Sonnet (Thinking): 48.4 / 48.4 / 29.4 / 73.8
  - o3-mini: 47.6 / 38.9 / 16.7 / 61.9
  - QwQ-32B: 39.7 / 50.0 / 4.0 / 52.4
  - DeepSeek-V3: 37.3 / 25.4 / 2.4 / 46.8
  - DeepSeek-R1-Distill-Llama-70B: 35.7 / 23.8 / 0.0 / 11.1
  - Llama-3.3-70B: 32.5 / 21.4 / 0.0 / 23.0
  - DeepSeek-R1-Distill-Qwen-32B: 27.0 / 11.1 / 3.2 / 27.8
  - Qwen2.5-32B-Instruct: 25.4 / 23.8 / 3.2 / 33.3
  - StarCoder2-15B: 11.1 / 2.4 / 0.0 / 4.0
  
  — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- EmbedBench'te ESP-IDF göçü tüm modeller için en zor görev. ESP32 vakalarının yaklaşık %41.9'unda (504 vakanın 211'i) sözdizimi hatası var: eksik header'lar ve belirtilen ESP-IDF sürümüyle uyumsuz API'ler. — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- **Kapalı döngü değerlendirme** (arXiv 2610.11447, 8 Ekim 2026; *Journal of Systems Architecture* 179, 2026): QEMU'da çalışan ESP32 firmware'i ve deterministik Python "plant" modelleri kullanılıyor. 5 görev × 4 senaryo × 3 tekrar. Yerel modeller GGUF 4-bit, llama.cpp ile tek RTX 4090 üzerinde koşuyor. "realistic_self_verify" (birincil senaryo) başarı oranları:
  - gpt-5.4: %93.3
  - gpt-5.4-mini: %53.3
  - **Qwen3.5-27B (dense): %60**
  - Qwen3.5-35B-A3B (MoE): %26.7
  - Qwen3.5-9B: %13.3
  - Qwen3.5-4B: %13.3
  - Qwen3.5-2B: %0
  
  "oracle_full" (ayrıntılı gizli test geri bildirimi) senaryosunda Qwen3.5-27B %80'e, 35B-A3B %66.7'ye çıkıyor. — [arXiv 2610.11447](https://arxiv.org/html/2610.11447v1); [ScienceDirect](https://www.sciencedirect.com/science/article/pii/S1383762126002559)
- Aynı çalışmada maliyet ve verimlilik: realistic senaryoda bir koşu başına ortalama token / araç çağrısı gpt-5.4 için 0.42M / 35.5, Qwen3.5-27B için **6.90M / 109**, 35B-A3B için 4.40M / 92.5. Yerel 27B koşu başına ortalama 26.2 dakika sürdü ve havuzlanmış sonuçta 38/60 (%63.3) geçti. Yazarlar hücre başına yalnızca 15 koşu olduğunu, 27B ile gpt-5.4-mini farkının güven aralıkları içinde kaldığını belirtiyor. — [arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)
- **EmbedEval** (GitHub Ecro/embedeval, Apache-2.0, son leaderboard girdisi 2026-09-08): 267 vaka (219 açık, 48 gizli). Ağırlıklı olarak Zephyr (yaklaşık %81); ESP-IDF 5, STM32 HAL + FreeRTOS 5, Linux kernel 8, Yocto 8 vaka. Doğrulama katmanları: L0 statik desen, L1 derleme (west/idf.py/arm-gcc), L2 native_sim'de çalışma zamanı, L3 alan sezgileri, L4 kontrollerin mutasyon testi. Skorlar yalnızca Claude modelleri için verilmiş: Sonnet 4.6 %68.0, Sonnet 5 %67.0, Opus 5 %61.8, Haiku 4.5 %56.9. **Açık model sonucu yok.** — [EmbedEval GitHub](https://github.com/Ecro/embedeval)
- **EmbedGym** (arXiv 2611.21845, Kasım 2026): emülatörde 598 görev, 6 MCU-framework çifti (ATmega328P/2560 Arduino, ESP32-S3 Arduino ve ESP-IDF, nRF52840 Arduino ve Zephyr). Kullanılan emülatörler: AVR için avr8js, ESP32-S3 için özelleştirilmiş QEMU, nRF52840 için **Renode**. 41 çevre birimi modeli var. Yalnızca derleme geri bildirimi alan ajanların firmware'i %99.7 oranında derlenmesine rağmen %19.9'u çalışma zamanında başarısız oldu (bazı hedeflerde %73'e kadar). Etkileşimli donanım testi pass oranını model başına +4.9 ile +14.7 puan artırdı. "Hafif modeller EmbedGym ile, frontier modellerin EmbedGym'siz başarısına 30–70 kat düşük maliyetle ulaştı." — [arXiv 2611.21845](https://arxiv.org/html/2611.21845); [ArXivSignals](https://arxivsignals.io/papers/2611.21845) [Model adları (GPT-6 Luna, Muse Glimmer 30B vb.) bağımsız doğrulanamadı; açık modeller (Qwen/DeepSeek/GLM) değerlendirilmemiş]
- **Embedded Arena** (arXiv 2606.16190; UW, UCSD, Northeastern): gerçek MCU'larda (MAX78000, STM32N6, ESP32) donanım-döngüde (HIL) model ve firmware optimizasyonu. MAX78000 nesne algılamada skor-only geri bildirimle hiçbir model başarılı dağıtım yapamadı. HIL geri bildirimiyle Gemini 3.1 Pro %18.03, Claude Opus 4.7 %16.93 mAP aldı; uzman insan referansı %14.15. Açık model değerlendirilmemiş. — [Embedded Arena](https://ubicomplab.github.io/embedded-arena/)
- **H2LooP Spark Preview** (arXiv 2603.11139, Mart 2026): OLMo-3-7B üzerinde gömülü kod için sürekli ön-eğitim (CPT) yapılmış: BF16 LoRA, rank 512, 8×H100. Veri 117 üreticiden yaklaşık 100B ham token "depo–datasheet" çifti; bunun 13 alana ayrılmış 23.5B tokenlık kürate kısmı kullanılmış. Alan içi perplexity %70.4 düştü. 7B model, token doğruluğu metriğinde Claude Opus 4.6 ve Qwen3-Coder-30B'yi 8 kategoride geçti. Bir özet sayfasına göre genel modeller "register adlarını sıklıkla halüsinasyonla uyduruyor". — [arXiv 2603.11139](https://arxiv.org/abs/2603.11139); [alphaXiv özeti](https://www.alphaxiv.org/overview/2603.11139)
- **Englhardt vd. 2023** (arXiv 2307.03817): GPT-4, 50 denemenin %66'sında işlevsel I2C arayüzü üretti. Register seviyesi sürücü ve LoRa iletişim kodu da üretebildi. — [arXiv 2307.03817](https://arxiv.org/html/2307.03817v1) [arama özeti]
- arXiv 2502.18905, STM32F407 için GPIO HAL kodunu RAG ve AST analiziyle üretiyor. — [arXiv 2502.18905](https://arxiv.org/html/2502.18905) [DOĞRULANMADI: yalnızca arama özeti]

### Inferences
- **Açık modeller içinde gömülüde en güçlü kanıt**: 2025'te DeepSeek-R1 (EmbedBench'te kapalı modelleri geçti); 2026'da yerel/tek GPU sınıfında Qwen3.5-27B dense. Kapalı döngü çalışmasında aynı ailedeki MoE 35B-A3B (3B aktif) dense 27B'nin belirgin gerisinde kaldı. Gömülü ajan işlerinde aktif parametre sayısı önemli görünüyor.
- Yerel modeller aynı işi frontier modellere göre yaklaşık 10–16 kat daha fazla token ve 3 kat daha fazla araç çağrısıyla yapıyor. Air-gapped kurulumda çıkarım altyapısının (throughput, bağlam uzunluğu) bu yüke göre boyutlandırılması gerekir.
- Hiçbir 2026 gömülü benchmark'ı büyük açık MoE modellerini (GLM-5.x, Kimi K2.x, DeepSeek V3.2/V4, Qwen3.5-397B, MiniMax M2.x) kapsamıyor. Bu, dahili değerlendirmeyi zorunlu kılıyor.
- Benchmark'lar ağırlıkla Arduino/ESP32/Zephyr odaklı. ARM Cortex-M + CMSIS/STM32 HAL + register seviyesi kod için doğrudan kanıt sınırlı (EmbedEval'de yalnızca 5 STM32 vakası var).

### Gaps
- STM32/NXP/TI Cortex-M register seviyesi görevlerde açık modellerin karşılaştırmalı sonucu bulunamadı.
- Cortex-A / gömülü Linux (Yocto, aygıt sürücüsü) için açık model karşılaştırması bulunamadı (EmbedEval'de 8+8 vaka var ama açık model skoru yok).
- RTOS (FreeRTOS/Zephyr) concurrency görevlerinde açık model bazında sonuç bulunamadı.

## 3. Gömülü C++'ta bilinen hata modları ve azaltımları

### Takeaway
En sık görülen hatalar: (a) sürüme veya platforma uymayan API ve register **halüsinasyonu**, (b) derlenip yanlış çalışan kod (pin polaritesi, eşik mantığı, bus protokolü, zamanlama), (c) ISR/concurrency/DMA güvenliği, (d) "mutlu yol" yanlılığı ve eksik güvenlik koruyucuları. Derleyici geri bildirimi sözdizimi ve API hatalarını büyük ölçüde temizliyor. Davranış hataları ise ancak simülasyon/HIL ve testlerle yakalanıyor.

### Cited Findings
- EmbedBench'te 7-segment display hataları (yanlış segment/voltaj değerleri) Ayar 1'deki 116 hatanın 48'ini oluşturuyor; push-button debounce hataları 108 hatanın 43'ünü. DeepSeek-R1, 7-segment görevinde akıl yürütmesinin yaklaşık %42.8'ini ikili gösterimlere harcıyor ("overthinking"). — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- ESP-IDF sürüm uyumsuzluğu ve eksik header'lar ESP32 vakalarının yaklaşık %41.9'unu etkiliyor. — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- EmbedEval'de en zayıf kategoriler **dma, isr-concurrency** (ISR güvenliği, volatile, bariyerler) ve **threading**. Haiku 4.5'te dma başarısı %8. Listelenen hata desenleri: happy-path bias, semantic mismatch, resource imbalance, order violation (başlatma/sıra hataları), **cross-platform hallucination**, missing safety guards. — [EmbedEval](https://github.com/Ecro/embedeval)
- EmbedGym'de etkileşimli testin düzelttiği hataların dağılımı (309 görev): ters eşik/pin polaritesi %33.0, çevre birimi sürücü hataları (**yanlış register, bitmask, ölçekleme**) %27.2, çok turlu runtime hata ayıklama %25.6, seri olmayan durumlar (LCD/LED/PWM) %14.2. Hâlâ başarısız olan 501 görevde: ajan kendi simülatör çıktısında hatayı gördü ama gözden kaçırdı (%43.1), yalnızca normal girdileri test etti (%34.9), adım/bütçe bitti (%18.8). — [arXiv 2611.21845](https://arxiv.org/html/2611.21845)
- LLM üretimi firmware'de bulunanlar: buffer overflow (CWE-120), race condition (CWE-362), kaçırılan deadline'lar, QEMU'da kilitlenme, API halüsinasyonu, donanım spesifikasyonunun yanlış okunması. Başarısız derlemelerin yaklaşık %60'ı eksik bağlamdan, %40'ı mantık hatasından (yanlış imza, hatalı senkronizasyon) kaynaklanıyor. — [arXiv 2509.09970](https://arxiv.org/html/2509.09970v1)
- 2024 tarihli bir çalışma API halüsinasyonu ve donanım spesifikasyonu karışıklığını bulgular arasında sayıyor. — [arXiv 2509.09970 (literatür özeti)](https://arxiv.org/pdf/2509.09970v1) [arama özeti]
- **MISRA uyumu**: arXiv 2506.23535'te beş LLM'in MISRA C++:2008 checksum kodu PC-lint Plus ile analiz edildi. Hedeflenen tüm kural ihlallerini tutarlı biçimde gideren yalnızca ChatGPT oldu; yazar LLM'lerin "tam MISRA uyumlu kod için henüz güvenilir olmadığı" sonucuna varıyor. — [arXiv 2506.23535](https://arxiv.org/abs/2506.23535)
- METU tezi (Öztop, Ocak 2026): CRC16/COBS üzerinde MISRA C:2012 (PC-lint Plus) ile işlevsel testler birlikte uygulandı. Bulunan "compliance paradox": en az ihlali üreten model (Claude) sık sık bozuk kod üretti. — [METU açık arşiv](https://open.metu.edu.tr/bitstream/handle/11511/118338/Comparative%20Analysis%20Of%20The%20Commonly%20Used%20Code%20Generated%20By%20Large%20Language%20Models%20For%20MISRA%20C%20Compliance.pdf) [arama özeti]
- arXiv 2610.35982: özel desen denetleyicilerle ölçülen uyumun "MISRA/AUTOSAR uyumu ya da işlevsel doğruluk değil" olduğunu, standarda vekil bir ölçütün standart sağlanmadan optimize edilebileceğini vurguluyor. — [arXiv 2610.35982](https://arxiv.org/pdf/2610.35982) [arama özeti]
- **Azaltım (derleyici geri bildirimi)**: EmbedBench'te derleme hatalarının modele geri beslenmesi Arduino→ESP32 başarısını %21.4'ten %27.8'e çıkardı; sözdizimi hataları **tek onarım turunda %34.1'den %3.2'ye** düştü. — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- **Azaltım (retrieval)**: R1-Retrieval (DeepSeek-V3 çıktısının bağlam olarak verilmesi) Arduino Ayar 1'i %55.6'dan %65.1'e çıkardı. — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)

### Inferences
- Hata modu → azaltım eşlemesi (kaynaklardan sentez):
  - Register/HAL API halüsinasyonu → SVD/CMSIS device header ve vendor HAL kaynağı üzerinde RAG + cross-compile ile hızlı geri bildirim.
  - Sürüm uyumsuzluğu → proje SDK sürümüne sabitlenmiş header/dokümantasyon indeksi.
  - volatile/ISR/DMA güvenliği → sistem promptunda kurallar + clang-tidy/cppcheck kontrolleri + host testinde concurrency senaryoları.
  - Pin polaritesi/zamanlama → Renode/QEMU senaryo testleri ve girdi varyasyonu (sınır değerleri).
  - "Mutlu yol" yanlılığı → ajana edge-case test üretmesini zorunlu kılan profil.
- MISRA araç skorunu tek başına ödül veya kalite kriteri yapmak yanıltıcı. Statik uyum her zaman işlevsel testlerle birlikte ölçülmeli.
- Dinamik bellek tahsisi (heap kullanımı) için özel bir LLM çalışması bulunamadı. Linker map / `-fno-exceptions -fno-rtti` / `malloc` sembol kontrolü gibi derleme sonrası kontroller mantıklı bir azaltım (çıkarım, doğrudan kanıt yok).

### Gaps
- Cortex-M'ye özgü hataların (NVIC öncelikleri, clock tree / peripheral clock enable sırası, `volatile` eksikliği) LLM'lerde ne sıklıkla görüldüğüne dair nicel bir çalışma bulunamadı.
- cppcheck'in MISRA addon'u ile LLM kodu değerlendiren yayımlanmış bir çalışma bulunamadı (mevcut çalışmalar PC-lint Plus kullanıyor).

## 4. Kanıtı olan teknikler: araç-temelli döngüler, simülasyon, RAG, clangd/LSP

### Takeaway
En güçlü kanıt **kapalı döngü çalışma zamanı geri bildirimi** için var: emülatör (QEMU/Renode) veya HIL üzerinde test vektörleri ve gözlemlenebilir donanım durumu. Bu, derleyici geri bildiriminin üzerine ek kazanç sağlıyor ve zayıf modelleri güçlü modellere yaklaştırıyor. Derleyici döngüsü ucuz ve sözdizimi/API hatalarında çok etkili. Statik analiz döngüsünün güvenlik metriklerini iyileştirdiğine dair kanıt var ama metodolojisi zayıf. SVD/datasheet RAG ve clangd-MCP için doğrudan ölçüm yok, yalnızca dolaylı kanıt ve olgun araçlar var.

### Cited Findings
- **Derleyici döngüsü**: tek onarım turu sözdizimi hatalarını %34.1'den %3.2'ye indirdi. — [arXiv 2506.11003](https://arxiv.org/html/2506.11003v2)
- **Çalışma zamanı/HIL döngüsü**: EmbedGym'de yalnızca derleme alan ajanların pass oranı %79.9, pasif runtime gözlemiyle %80.8, **etkileşimli donanım testiyle (girdi değiştirme, buton basma, durum inceleme) %89.1**. Pasif gözlem neredeyse hiç kazanç sağlamadı (+0.9). Kazancı etkileşim getiriyor. — [arXiv 2611.21845](https://arxiv.org/html/2611.21845)
- EmbedGym'de Renode (nRF52840) ve özelleştirilmiş QEMU (ESP32-S3) kullanıldı, GPIO/ADC/PWM/bus callback'leri eklendi. Çevre birimi modelleri, datasheet ve sürücü kütüphanelerinden çok ajanlı bir iş akışıyla sentezlendi. — [arXiv 2611.21845](https://arxiv.org/html/2611.21845)
- Kapalı döngü ESP32/QEMU çalışmasında geri bildirimin kalitesi zayıf modelleri daha çok etkiledi. "oracle_full" geri bildirim, realistic senaryoya göre Qwen3.5-35B-A3B'ye +6, 9B'ye +5, 27B'ye +3 koşu kazandırdı; gpt-5.4'e 0. Görünür öz-doğrulama araçları tek başına sınırlı etki yaptı. — [arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)
- Embedded Arena'da donanım geri bildirimi olmadan (yalnızca dokümantasyon veya yalnızca skor) frontier modeller neredeyse hiç başarılı dağıtım yapamadı. HIL ile 3 iterasyon içinde ilk başarılı dağıtım, 7 iterasyon içinde insan uzmanı geçen sonuçlar elde edildi. — [Embedded Arena](https://ubicomplab.github.io/embedded-arena/)
- **Statik analiz + RTOS emülasyonu**: FreeRTOS/QEMU + Cppcheck + Clang Static Analyzer + zamanlama ölçümü + LLM yama döngüsü (GPT-4) ile güvenlik açığı giderme oranı %67.3'ten %92.4'e, WCET 12.8 ms'den 8.6 ms'ye, jitter 345 µs'den 195 µs'ye iyileşti. Ancak makale örnek sayısını ve ground truth'u raporlamıyor; doğrulama yalnızca QEMU'da yapılmış. — [arXiv 2509.09970](https://arxiv.org/html/2509.09970v1)
- **Firmware birim testi**: AMD openSIL için çok ajanlı LLM hattı, build logları ve kapsam (coverage) geri bildirimiyle unit test üretip onarıyor ("library-aware doubles"). — [arXiv 2606.19725](https://arxiv.org/pdf/2606.19725) [arama özeti]
- **Datasheet → register çıkarımı**: FlexEmu, MCU dokümantasyonundan register/alan/taban adresi çıkarmak için LLM kullanıyor. Halüsinasyonları öz-tutarlılık ve çakışan alan kontrolleriyle yakalıyor ("öz-tutarlı olduğunda LLM yanıtları genellikle güvenilir"). — [FlexEmu, arXiv 2509.07615](https://arxiv.org/pdf/2509.07615)
- **CMSIS-SVD** Cortex-M çevre birimlerinin bellek eşlemeli register'larını tanımlayan resmî format. SVDConv, SVD dosyasının şemaya göre tutarlılığını, doğruluğunu ve eksiksizliğini kontrol ediyor ve device header üretiyor. — [CMSIS SVD spec – SVDConv](https://open-cmsis-pack.github.io/svd-spec/main/svd_SVDConv_pg.html). SVD'den üretilen kod yalnızca kaynak SVD kadar iyi; SVD hataları çıktıya taşınıyor. — [amosnier/ecg](https://github.com/amosnier/ecg). Açık SVD derlemesi: [posborne/cmsis-svd](https://github.com/posborne/cmsis-svd)
- **H2LooP/SpecMap**: datasheet ile kaynak kodu eşleyerek oluşturulan "depo–datasheet çifti" verisi, 7B modelde gömülü kod tamamlama doğruluğunu belirgin biçimde artırdı. — [arXiv 2603.11139](https://arxiv.org/abs/2603.11139)
- **clangd/LSP için MCP sunucuları**: felipeerias/clangd-mcp-server (clangd ile JSON-RPC/stdio köprüsü; compile_commands.json gerektiriyor; CMake, GN veya Bear ile üretilebiliyor), schuay/clangd-mcp (deneysel, 9 araç), Clangaroo (Tree-sitter + clangd), mcp-cpp-server (Rust, clangd 20+). Hepsi derleme veritabanına dayanıyor. — [glama: felipeerias/clangd-mcp-server](https://glama.ai/mcp/servers/felipeerias/clangd-mcp-server); [mcp-cpp-server](https://docs.rs/mcp-cpp-server); [Clangaroo](https://mcpservers.org/servers/jasondk/clangaroo)

### Inferences
- Önerilen ajan döngüsü (kanıt yoğunluğuna göre sıralı):
  1. arm-none-eabi-gcc / clang cross-compile, `-Wall -Wextra -Werror` (ucuz, hızlı; sözdizimi/API hatalarını temizler).
  2. Host-side birim testleri (GoogleTest / Unity / CppUTest) ve HAL mock'ları.
  3. Renode (Cortex-M ve STM32/nRF desteği güçlü) ya da QEMU üzerinde senaryo testleri: girdi enjeksiyonu, GPIO/UART gözlemi, zamanlama kontrolü.
  4. clang-tidy + cppcheck (+ MISRA addon veya kurum içi kural seti) yalnızca işlevsel testlerle birlikte.
  5. Mümkünse sınırlı HIL (debug probe + test fixture).
- Zayıf/küçük modelde kazanç, çevrenin zenginliğinden geliyor (EmbedGym ve kapalı döngü çalışmalarının ortak bulgusu). Air-gapped kurulumda model büyüklüğü sınırlıysa yatırımın önemli kısmı simülasyon/test altyapısına gitmeli.
- Register halüsinasyonuna en sağlam savunma, LLM'nin register bilgisini **ezberden değil, SVD'den üretilmiş header veya araçtan** alması. Örnek araç: `svd_lookup(peripheral, register)`. Doğrulama da derleyicinin bu header'larla kodu kabul etmesine bağlanmalı. Bunun etkisini ölçen yayımlanmış bir çalışma bulunamadı (çıkarım).
- Cross-compile projelerinde clangd'nin doğru çalışması için compile_commands.json ve arm-none-eabi-gcc için `--query-driver` ayarı gerekir (genel clangd bilgisi; bu oturumda kaynakla doğrulanmadı).
- Datasheet PDF'lerinden tablo/register çıkarımı hataya açık (FlexEmu bulgusu). Mümkünse SVD + vendor header birincil gerçek kaynak, PDF RAG ikincil açıklama kaynağı olarak kullanılmalı.

### Gaps
- SVD/datasheet RAG'in açık modellerde register halüsinasyonunu ne kadar azalttığını ölçen kontrollü bir deney bulunamadı.
- clangd/LSP navigasyonunun mimari analiz veya issue çözme başarısına nicel etkisini ölçen bir C++ çalışması bulunamadı.
- Gömülü bağlamda "sistem promptu profilleri" (ör. MISRA modu, ISR modu) için yayımlanmış bir değerlendirme bulunamadı.
- Memfault Interrupt / Embedded.com kaynakları bu oturumda taranamadı.

## 5. Fine-tuning: büyük MoE modellerde LoRA/QLoRA kurum içi gömülü kodla değer mi? Çevrimdışı araçlar, lisanslar, donanım, riskler

### Takeaway
Alan-özel sürekli ön-eğitimin (CPT/LoRA) küçük modellerde gömülü kod tamamlamayı belirgin biçimde iyileştirdiğine dair kanıt var (H2LooP, 7B). **Büyük MoE ajan modellerinde gömülü-özel LoRA'nın ajan başarısını artırdığına dair kanıt bulunamadı.** Pratik riskler belgelenmiş: MoE'de QLoRA desteği zayıf, bf16 LoRA'nın VRAM ihtiyacı yüksek, MoE LoRA adapter'larının vLLM'e yüklenmesinde sorunlar var, çok turlu tool-call yeteneği unutulabiliyor. Öncelik araç/RAG/simülasyon altyapısında olmalı; fine-tuning ancak dahili eval ile ölçülebilir kazanç görülürse ikinci adım.

### Cited Findings
- H2LooP Spark: OLMo-3-7B, BF16 LoRA (r=512, rank-stabilized) ile 23.5B token gömülü veri üzerinde CPT; 8×H100. Alan içi perplexity %70.4, held-out depo perplexity %66.1 düştü. Token doğruluğunda Claude Opus 4.6 ve Qwen3-Coder-30B'yi 8 kategoride geçti. Makale CC BY-NC-SA 4.0 lisanslı; checkpoint Hugging Face'te ama model lisansı sayfada belirtilmemiş. — [arXiv 2603.11139](https://arxiv.org/abs/2603.11139)
- Unsloth, MoE modelleri (gpt-oss, Qwen3 30B/235B/Coder, DeepSeek, GLM 4.6/4.7/Flash) için hızlı eğitim sunuyor. Ancak MoE'de 4-bit QLoRA yerine **bf16 LoRA** öneriyor (bitsandbytes MoE'yi iyi desteklemiyor); router katmanı eğitimi kararlılık için varsayılan olarak kapalı. — [Unsloth – Faster MoE](https://unsloth.ai/docs/basics/faster-moe)
- Unsloth'un Qwen3.5 rehberine göre Qwen3.5-35B-A3B için bf16 LoRA yaklaşık **74 GB VRAM** gerektiriyor; Qwen3.5'te QLoRA önerilmiyor. — [Unsloth Qwen3.5 fine-tune](https://unsloth.ai/docs/de/modelle/qwen3.5/fine-tune)
- Topluluk raporu (anekdot): Unsloth ile Qwen3.5-35B-A3B ve Gemma-4 MoE üzerinde eğitilen LoRA adapter'ları, fused expert tensör formatı uyumsuzluğu nedeniyle vLLM'e yüklenemedi. — [NVIDIA Developer Forum](https://forums.developer.nvidia.com/t/anyone-have-a-solution-for-lora-training-of-recent-moe-models-like-qwen3-5-35b-a3b-or-gemma-4-26b-a4b-and-successfully-running-in-vllm/366223)
- Topluluk raporu (anekdot): Qwen3-8B'de tek turlu function-calling verisiyle yapılan LoRA, tek turda %92–97'ye ulaştı ama çok turlu BFCL'de %10–22'de kaldı. Neden olarak veri setinde "tool-result → devam" örneklerinin olmaması gösteriliyor. — [NVIDIA Developer Forum](https://forums.developer.nvidia.com/t/help-fine-tuned-qwen3-8b-for-tool-calling-single-turn-is-95-but-multi-turn-bfcl-is-stuck-at-10-22-out-of-ideas/373441)
- MoE transformer'larda unutma üzerine Şubat 2026 makalesi: çok başlı yönlendirme (MH-MoE), Qwen3-0.6B ve 8B üzerinde LoRAMoE/EWC/GEM'e göre daha az unutma sağladı; 8B'de unutma daha hafifti. — [arXiv 2602.12587](https://arxiv.org/pdf/2602.12587)
- Sentetik verinin ajanların beceri çağırma yeteneğinde unutmaya yol açabildiğini inceleyen 2026 çalışması. — [arXiv 2609.10750](https://arxiv.org/pdf/2609.10750) [yalnızca başlık/arama özeti]
- **torchtune**: README'ye göre geliştirme 2025'te sonlandırıldı (son sürüm v0.6.1, 7 Nisan 2025). Yeni projeler için uygun değil. — [torchtune README](https://raw.githubusercontent.com/meta-pytorch/torchtune/main/README.md); [EveryDev](https://www.everydev.ai/tools/torchtune)

### Inferences
- **Kurum içi kodla LoRA, büyük MoE ajan modelinde düşük öncelikli.** Gerekçeler: (a) ajan başarısı ağırlıkla araç geri bildiriminden geliyor; (b) büyük MoE'lerde bf16 LoRA çok GPU'lu ve ağır (35B-A3B için bile yaklaşık 74 GB; 200B+ MoE'lerde çok daha fazla); (c) tool-call formatının ve çok turlu davranışın bozulma riski; (d) adapter'ın sunucu tarafına (vLLM/llama.cpp) taşınmasında uyumsuzluk riski. Bilgi enjeksiyonu (register, iç API) için RAG/araç daha güvenli ve güncellenebilir.
- Fine-tuning yapılacaksa daha mantıklı senaryolar: (1) küçük bir dense modelde (7B–32B) gömülü kod CPT'si (H2LooP örneği) ile tamamlama veya yardımcı model; (2) ajanın kendi başarılı trajektorilerinden (derleme/test geçmiş, çok turlu tool-call içeren) SFT/rejection sampling, genel kodlama ve tool-call verisiyle karıştırılarak ve dahili eval ile regresyon kontrolüyle.
- Lisanslar ve araç durumu (bu oturumda birincil kaynakla doğrulanmadı; arka plan bilgisi): Unsloth, Axolotl, LLaMA-Factory ve ms-swift Apache-2.0; torchtune BSD-3 (bakımı bitti). Hepsi wheel/konteyner olarak önceden indirilip çevrimdışı çalıştırılabilir. Kurulumdan önce lisanslar ve çevrimdışı bağımlılıklar (HF cache, tokenizer, CUDA wheel'leri) doğrulanmalı.

### Gaps
- Büyük açık MoE modellerde (GLM, Qwen3.5-397B, DeepSeek, Kimi, MiniMax) gömülü-özel LoRA'nın SWE tarzı ajan görevlerine etkisini ölçen bir çalışma bulunamadı.
- Axolotl, LLaMA-Factory ve ms-swift'in 2026 sürümlerinin MoE LoRA desteği ve lisansları bu oturumda birincil kaynaktan doğrulanamadı.
- Fine-tuning'in tool-call şablonlarını (ör. Qwen/GLM özel formatları) nasıl etkilediğine dair kontrollü bir çalışma bulunamadı (yalnızca anekdot var).

## 6. Hava boşluklu (air-gapped) kurulumdan önce dahili gömülü C++ değerlendirme seti nasıl kurulur?

### Takeaway
Açık benchmark'lar, otomatik puanlamalı çok katmanlı bir değerlendirme için hazır şablon sunuyor. Kullanılabilecek yapılar: EmbedEval'in L0–L4 katmanları, EmbedGym'in gizli zamanlı test vektörleri, kapalı döngü çalışmasının senaryoları (one-shot, öz-doğrulama, CI red/green), Multi-SWE-bench'in issue→yama→test yapısı. Kurum içi görevler bu yapılarla, cross-compile + host test + Renode/QEMU üzerinde tamamen çevrimdışı puanlanabilir. İstatistiksel anlamlılık için yeterli görev ve tekrar sayısı kritik.

### Cited Findings
- EmbedEval katmanları: L0 statik desen kontrolü, L1 derleme (west/idf.py/arm-gcc, Docker ya da yerel), L2 native_sim'de çalışma zamanı (10 s timeout), L3 alan sezgileri, L4 kontrollerin kendisinin mutasyon testi. Repo Apache-2.0; 48 vakalık gizli held-out set kontaminasyona karşı tutuluyor. — [EmbedEval](https://github.com/Ecro/embedeval)
- EmbedGym puanlaması: gizli zamanlı test vektörleri; görevler datasheet ve sürücü kütüphanelerinden çok ajanlı bir iş akışıyla sentezleniyor. Her koşu 100 adım ve 1 $ token bütçesiyle sınırlı. — [arXiv 2611.21845](https://arxiv.org/html/2611.21845)
- Kapalı döngü çalışması: 4 senaryo (oneshot_blind, realistic_self_verify, ci_red_green, oracle_full). Sonuç etiketleri PASS / HOST (host test hatası) / INT (QEMU entegrasyon hatası) / NONE (gönderim yok). Wilson %95 güven aralığı raporlanıyor (ör. Qwen3.5-27B için %60 [35.7, 80.2]). Yazarlar hücre başına 15 koşunun yalnızca "betimsel eğilim" verdiğini kabul ediyor. — [arXiv 2610.11447](https://arxiv.org/html/2610.11447v1)
- Multi-SWE-bench yapısı: gerçek depolardan issue + test ile doğrulanmış yamalar; zorluk seviyeleri ve dokunulan dosya sayısı raporlanıyor. — [arXiv 2504.02605](https://arxiv.org/html/2504.02605v1)
- Vekil metrik uyarısı: desen denetleyicileri optimize edilebilir ama standart sağlanmamış olabilir. — [arXiv 2610.35982](https://arxiv.org/pdf/2610.35982) [arama özeti]

### Inferences
- **Görev tipleri** (projenin ihtiyaçlarına göre önerilen karışım):
  1. Register seviyesi sürücü yazımı (SVD/header verilir; ör. UART/SPI/I2C/TIM/DMA init + ISR). Puanlama: cross-compile + Renode senaryo testi.
  2. HAL/RTOS görevleri (FreeRTOS/Zephyr task, kuyruk, ISR→task bildirimi). Puanlama: host test + QEMU/Renode + zamanlama assertion'ları.
  3. Kurum içi depolardan "issue→yama" görevleri: geçmiş commit'leri geri alıp test ile doğrulama (Multi-SWE-bench tarzı).
  4. Hata bulma/onarım: kasıtlı enjekte edilmiş volatile, ISR yarış, DMA cache/hizalama, başlatma sırası hataları (EmbedEval'in zayıf kategorileri).
  5. Mimari analiz ve dokümantasyon: "X modülünün bağımlılıkları / çağrı grafiği" gibi soruları clangd çıktısı ve altın cevapla karşılaştırma; datasheet'ten register/bit alanı soruları (SVD'yi ground truth olarak kullanan otomatik kontrol).
  6. Platform göçü (ör. STM32 HAL → LL veya Cortex-M → Cortex-A/Linux userspace). EmbedBench'te en zor kategori bu.
- **Otomatik puanlama hattı**: L0 statik (clang-tidy/cppcheck, uyarı sayısı ayrı raporlanır), L1 `arm-none-eabi-gcc -Werror` + link + map dosyası kontrolleri (heap/`malloc` yok, boyut bütçesi), L2 host unit test (GoogleTest/Unity/CppUTest), L3 Renode/QEMU senaryo testleri (gizli test vektörleri, sınır değerleri), L4 test setinin kendisini mutasyonla doğrulama.
- **Deney tasarımı**: her modeli aynı ajan iskeleti, aynı araç seti ve aynı token/adım bütçesiyle koşturmak. En az 3 tekrar; güven aralığı (Wilson) raporu; token/süre/araç çağrısı maliyetini kaydetmek (yerel modeller 10 kat üzeri token tüketebiliyor). Gizli held-out alt küme tutmak. Kantizasyon düzeyini (ör. 4-bit GGUF ve FP8) ayrı bir değişken olarak test etmek.
- Değerlendirme seti, açık benchmark'lardan (EmbedEval Apache-2.0, EmbedBench) alınan vakalarla kurum içi görevlerin karışımı olabilir. Hepsi Docker imajı, toolchain, Renode ve SVD paketleriyle birlikte air-gap öncesi arşivlenmeli.

### Gaps
- Cortex-M register görevleri için hazır, açık lisanslı ve Renode tabanlı bir benchmark bulunamadı. Bu, kurum içinde oluşturulmalı.
- Model seçiminde ne kadar görev ve tekrarın yeterli olduğuna dair gömülü alana özel bir güç analizi bulunamadı.
