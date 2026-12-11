# Dağıtık / Çok-Düğümlü LLM Çıkarımı: Birden Fazla PC'de Tek Büyük Model ve Çok Kullanıcılı Ölçekleme (Aralık 2026)

> Araştırma tarihi: 2 Aralık 2026. Kaynak tarihleri her maddede belirtildi. "Doğrulanmamış" ya da "ikincil kaynak" diye işaretlenen sayılar topluluk ölçümleridir; kontrollü benchmark değildir.
> Proje bağlamı: tamamen hava boşluklu (air-gapped) kodlama asistanı, gömülü C++ ekipleri, tek bakım mühendisi, sıradan ofis LAN'ı (1/10/25 GbE), Windows makineler olabilir, NVIDIA GPU'lar (RTX PRO 6000 96GB / RTX 5090 32GB / H100/H200).

---

## 1. Kavramlar: Tensor, Pipeline, Expert ve Data parallelism. Hangisi Ethernet üzerinden makineler arasında çalışır?

### Takeaway
Ağ üzerinden en dayanıklı yöntem **pipeline parallelism (PP)**, yani katmanları makinelere bölmektir. Her token için sadece aşama sınırında küçük bir aktivasyon vektörü gönderilir. Bu yöntem kapasite sağlar, hız sağlamaz. **Tensor parallelism (TP)** her katmanda senkronizasyon (all-reduce) gerektirir. Makineler arasında ancak RDMA/InfiniBand/RoCE gibi düşük gecikmeli bağlantılarla kazanç verir. Düz TCP Ethernet üzerinde vLLM dokümanı bunu açıkça "verimsiz" sayar. **Data parallelism (replika)** ağ gerektirmez ve çok kullanıcılı ölçeklemenin doğru yoludur. MoE'de **expert parallelism (EP)** her forward pass'te tüm rank'ları senkronize eder ve hızlı interconnect ister.

### Cited Findings
- vLLM'in resmi önerisi: tek düğüm çok GPU'da TP = GPU sayısı. Çok düğümde TP = düğüm başına GPU sayısı, PP = düğüm sayısı. GPU'lar eşit bölünemiyorsa ya da NVLink yoksa (ör. L40S) PP önerilir — [vLLM Parallelism and Scaling docs (footer 15 Eki 2026)](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- vLLM: "Efficient tensor parallelism needs fast inter-node links, preferably InfiniBand." NCCL logunda `[send] via NET/Socket` görünüyorsa iletişim ham TCP üzerinden gidiyordur ve doküman bunu düğümler arası TP için verimsiz sayar. `NET/IB/GDRDMA` ise InfiniBand + GPUDirect RDMA demektir (verimli) — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- Sarathi-Serve makalesi: iki adet 4×A100 düğümünde, 100 Gbps Ethernet üzerinden Falcon-180B çalıştırıldığında, düğümler arası all-reduce yükü yüzünden TP'nin medyan gecikmesi PP'ye göre ~2× yüksek çıktı — [Sarathi-Serve, arXiv 2403.02310](https://arxiv.org/pdf/2403.02310) (arama özetinden alındı, PDF açılıp kontrol edilmedi)
- Karşı örnek (RDMA'lı hızlı bağlantı): Kasım 2026 tarihli bir makale, iki DGX Spark (GB10) arasında **200 GbE RDMA doğrudan bağlantıda** TP=2'nin tek Spark'a göre medyan 1,59× tepe throughput verdiğini, PP=2'nin ise 1,39× verdiğini ölçtü. TP=2, 96 eşleştirilmiş karşılaştırmanın 93'ünde önde. Yüksüz durumda TP=2 token-arası gecikmeyi tek Spark'ın 0,52–0,73 katına indiriyor; PP=2 neredeyse hiç indirmiyor. Yazarlar, daha önceki TCP kampanyası ve NCCL mikrobenchmark'larıyla karşılaştırarak kolektif iletişim yükünün sonucu etkilediğini belirtiyor — [Bhimani et al., "Benchmarking LLM Inference on Desktop-Scale NVIDIA Grace Blackwell Clusters", arXiv 2611.20289, 15 Kas 2026](https://arxiv.org/abs/2611.20289)
- Aynı makale: tek Spark'a sığan modellerde düşük eşzamanlılıkta TP=2 daha iyi, yüksek eşzamanlılıkta **iki bağımsız replika daha yüksek throughput** veriyor. Üretilen token başına GPU enerjisi tek Spark'ta daha düşük. Tek Spark'ta NVFP4'e geçmek, BF16'da ikinci Spark eklemekten daha fazla gecikme kazancı sağlıyor — [arXiv 2611.20289](https://arxiv.org/abs/2611.20289)
- llama.cpp RPC katmanları (layer) düğümlere dağıtır. Jeff Geerling'e göre bu yöntem "ölçeklenir ama verimsizdir", düğüm eklendikçe hız düşer. exo ise RDMA ile TP kullanır ve düğüm eklendikçe hızlanır — [Jeff Geerling, 18 Ara 2025](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5)
- llama.cpp RPC + 10GbE ölçümünde decode yavaşlamasının nedeni olarak her token için ağ gidiş-dönüşü (~0,17 ms) gösterildi. Prefill (prompt işleme) ise ikinci makinenin hesap gücüyle hızlanabiliyor — [kjaiswal/llama-cpp-distributed-benchmarks](https://github.com/kjaiswal/llama-cpp-distributed-benchmarks)
- vLLM data parallel: dense modellerde DP replikaları tamamen bağımsızdır. MoE'de DP+EP kullanıldığında "forward passes must be aligned" kuralı geçerlidir: expert katmanları her forward pass'te senkronize olur, istek almayan rank'lar bile buna katılır — [vLLM Data Parallel Deployment docs](https://docs.vllm.ai/en/latest/serving/data_parallel_deployment.html)
- exo, cihaz kaynaklarına ve bağlantı gecikmesi/bant genişliğine göre "topology-aware auto-parallelism" ile TP ya da pipeline sharding seçer. Kendi verdiği TP hızlanması 2 cihazda 1,8×, 4 cihazda 3,2× (ölçüm detayı verilmemiş) — [exo GitHub](https://github.com/exo-explore/exo)

### Inferences
- **Neden düz Ethernet'te TP yavaş (kaba hesap, kaynak değil, çıkarım):** TP'de her transformer katmanında en az 2 all-reduce yapılır (attention sonrası ve MLP/MoE sonrası). 60 katmanlı bir modelde bu, token başına ~120 senkron ağ turu eder. Her tur TCP üzerinde onlarca-yüzlerce µs sürerse (Geerling'in aktardığı RDMA'sız ~300 µs ile RDMA'lı <50 µs farkı bu ölçekte), sırf gecikme toplamı token başına 10–40 ms'ye çıkar ve decode'u tek haneli/düşük iki haneli tok/s'ye kilitler. Bant genişliği değil **gecikme** belirleyicidir. PP'de ise token başına sadece (aşama sayısı − 1) kez, hidden_size × 2 bayt (ör. 7168 × 2 ≈ 14 KB) aktivasyon gönderilir. 1 GbE bile bunu taşır; maliyet esas olarak hop başına gecikmedir.
- **PP tek kullanıcıda hız kazandırmaz.** Katmanlar sırayla işlendiği için bir token yine tüm katmanlardan geçer, üstüne ağ gecikmesi eklenir. PP'nin faydası (a) modeli sığdırmak, (b) çok eşzamanlı istekte aşamaları paralel doldurarak toplam throughput'u artırmaktır.
- **Ofis LAN'ı (1/10/25 GbE, RDMA'sız TCP) için sıralama:** DP/replika (ağ gerekmez) > PP (kapasite için kabul edilebilir) >> TP/EP (önerilmez). 25/100/200 GbE RoCEv2 NIC'ler ve doğrudan kablo ya da RDMA destekli switch ile TP=2 makul hale gelir (DGX Spark verisi). Bu, 2 düğüm ve Linux için geçerlidir.

### Gaps
- Aynı donanımda TCP 10/25 GbE ile RoCE 25/100 GbE arasında, vLLM TP=2 için doğrudan karşılaştırmalı tok/s tablosu bulunamadı. DGX Spark makalesi TCP kampanyasına atıf yapıyor ama özette mutlak sayı yok.
- Sarathi-Serve sayısı arama özetinden geliyor; PDF açılıp kontrol edilmedi.

---

## 2. Somut araçlar: nasıl yapıyorlar, olgunluk (Aralık 2026) ve Windows desteği

### Takeaway
NVIDIA GPU'lu birden fazla PC'yi tek modelde birleştirmenin pratik yolları üç tane: **vLLM (Ray ya da `--nnodes`, PP düğümler arası)**, **SGLang (`--nnodes`/`--dist-init-addr`)** ve **llama.cpp RPC (`rpc-server` + `--rpc`)**. vLLM/SGLang fiilen Linux araçlarıdır (Windows'ta WSL2 ya da deneysel fork ile). llama.cpp RPC heterojen donanımda en kolay olanı ama resmi olarak "proof-of-concept, güvensiz ve kırılgan". exo Mac'te olgunlaştı, Linux/NVIDIA GPU desteği hâlâ geliştiriliyor. KTransformers çok düğüm değil, tek düğümde CPU+GPU hibrit çözüm. NVIDIA Dynamo veri merkezi ölçeği için tasarlanmış (disaggregated prefill/decode, KV-aware routing).

### Cited Findings
**vLLM**
- Çok düğümde varsayılan çalışma zamanı Ray, tek düğümde multiprocessing. `--distributed-executor-backend mp|ray` ile değiştirilebilir — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- Ray kurulumu: `examples/ray_serving/run_cluster.sh` head düğümde `--head -e VLLM_HOST_IP=...`, worker'larda `--worker` ile çalıştırılır. Kabuk pencereleri açık kalmalı (kapanırsa cluster düşer). Kontrol için `ray status` / `ray list nodes` kullanılır. vllm konteyner içinde çalıştırılır — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- Örnek komut: `vllm serve <model> --tensor-parallel-size 8 --pipeline-parallel-size 2 --distributed-executor-backend ray`. Ray'siz kullanım: head'de `--nnodes 2 --node-rank 0 --master-addr <IP>`, worker'da `--node-rank 1 --headless` — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- Tüm düğümlerde ortam aynı olmalı (model yolu, Python paketleri), konteyner önerilir. Model her düğümde aynı yola önceden indirilmeli ya da paylaşımlı dosya sistemi kullanılmalı. Trafik şifresizdir, bu yüzden özel ağ şarttır. InfiniBand için `--privileged -e NCCL_IB_HCA=mlx5`, GPUDirect RDMA için `IPC_LOCK` ve `/dev/shm` mount gerekir — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- vLLM DP/EP bayrakları: `--data-parallel-size`, `--data-parallel-size-local`, `--data-parallel-address`, `--data-parallel-rpc-port`, `--data-parallel-start-rank`, `--headless`, `--enable-expert-parallel` (tüm düğümlerde verilmeli), `--data-parallel-hybrid-lb`, `--data-parallel-external-lb` (external yalnızca MoE için). Yük dengeleme modları: internal / hybrid / external — [vLLM DP docs](https://docs.vllm.ai/en/latest/serving/data_parallel_deployment.html)
- **Windows:** vLLM resmi olarak yalnızca Linux'u destekler, Windows'ta WSL2 ile çalışır — [CSDN/GitCode özeti](https://gitcode.csdn.net/69f804b554b52172bc71b739.html) (ikincil kaynak). Docker Model Runner, Aralık 2025'te WSL2 backend üzerinden Windows'ta vLLM desteği ekledi (Docker Desktop 4.54+, compute capability ≥ 8.0) — [Docker blog](https://www.docker.com/blog/docker-model-runner-vllm-windows). Topluluk fork'u SystemPanic/vllm-windows, Windows'ta "NCCL + Tensor/Pipeline parallelism" desteğini deneysel olarak listeliyor (v0.22.1 notları) — [SystemPanic/vllm-windows releases](https://github.com/SystemPanic/vllm-windows/releases) (doğrulanmadı). Native Windows build'inde FlashInfer ve FlashAttention 3/4 gibi kernel'ler eksik — [Hackernoon](https://hackernoon.com/how-to-run-vllm-natively-on-windows)

**SGLang**
- Çok düğüm bayrakları: `--nnodes`, `--node-rank`, `--dist-init-addr <ilk_düğüm_IP>:<port>`, `--tp`. Örnek: Llama 3.1 405B FP16, 2 düğüm, `--tp 16`. Her düğümde aynı komut çalıştırılır, yalnızca `--node-rank` değişir. SLURM örneği de var. DeepSeek için ayrı dokümana yönlendiriyor. Sayfada ağ gereksinimi, PD disaggregation ve Windows'tan söz edilmiyor — [SGLang multi-node docs](https://docs.sglang.io/references/multi_node_deployment/multi_node.html)

**llama.cpp RPC**
- Uzak makinelerde `-DGGML_RPC=ON` ile derlenmiş `rpc-server` (ggml-rpc-server) çalıştırılır. Ana makinede `llama-server --rpc host1:50052,host2:50052` kullanılır. Ağırlıklar ve KV cache varsayılan olarak cihazların boş belleğiyle orantılı dağıtılır, `--tensor-split` ile elle ayarlanabilir. `-c` uzak tarafta yerel tensor cache açar, büyük modellerde yükleme süresini ciddi kısaltır — [llama.cpp RPC README](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)
- Uyarı: "proof-of-concept development stage", kırılgan ve güvensiz. "Never run the RPC server on an open network or in a sensitive environment!" — [llama.cpp RPC README](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)
- Opsiyonel RDMA: Linux'ta `libibverbs` üzerinden RoCEv2 NIC'ler, macOS 26.2+ üzerinde Thunderbolt 5 RDMA. El sıkışmada müzakere edilir, desteklenmezse TCP'ye düşer. RDMA noktadan noktaya çalışır. `GGML_RPC_NO_RDMA` TCP'yi zorlar. README Windows hakkında bilgi vermiyor — [llama.cpp RPC README](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)

**exo (exo-explore)**
- Apache-2.0. Ana platform macOS/Apple silicon (MLX). **Linux şu an yalnızca CPU'da çalışıyor**, GPU desteği "under development". `mlx-cuda12/13` extra'ları listelenmiş ama CUDA GPU desteği teyitli değil. Windows'tan söz edilmiyor. Mac ile Linux birbirine katılamıyor, karışık sürümler desteklenmiyor. API: OpenAI Chat Completions, Claude Messages, OpenAI Responses, Ollama (port 52415). Aynı ağdaki cihazları otomatik keşfediyor, bazı ofis ağları keşfi engelleyebilir — [exo GitHub](https://github.com/exo-explore/exo)
- RDMA over Thunderbolt 5 için macOS 26.2+, Recovery'de `rdma_ctl enable`, her cihazın diğer her cihaza bağlı olması (full mesh) ve birebir aynı OS build'i gerekiyor — [exo GitHub](https://github.com/exo-explore/exo); [Jeff Geerling](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5)
- Geerling (Ara 2025): yazılım prerelease'ti. RDMA bozulduğunda Ansible ile cluster çapında hızlı reboot gerekti, exo en az bir testte modeli yükleyemedi. Geliştiricilerin bir dönem pasif kalması nedeniyle exo'ya güven konusunda çekincesi var — [Jeff Geerling](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5)

**distributed-llama (b4rtaz)**
- Ethernet üzerinden senkronize edilen tensor parallelism kullanıyor. Linux, macOS, Windows ve ARM/x86_64 AVX2 CPU'ları destekliyor. Düğüm sayısı yalnızca 2^n olabiliyor (1, 2, 4, ...) — [distributed-llama README](https://raw.githubusercontent.com/b4rtaz/distributed-llama/main/README.md)
- 2025 tarihli bir Siemens/TUM sunumuna göre llama.cpp'de cihaz eklemek throughput'u değiştirmezken distributed-llama'da artırıyor (slaytlar seyrek) — [Buschmann talk 2025](https://www.ce.cit.tum.de/fileadmin/w00cgn/cm/mir-2025/talks/2025-buschmann-talk.pdf)

**KTransformers (kvcache-ai)**
- Aralık 2026 durumu: inference **kt-kernel** ile (Intel AMX / AVX512 / AVX2 CPU kernel'leri, NUMA-aware MoE bellek yönetimi, sıcak expert'ler GPU'da, soğuklar CPU'da). SGLang entegrasyonu 10 Eki 2025'te geldi. Desteklenen modeller: DeepSeek V3/R1/V4-Flash, Kimi K2/K2-Thinking/K2.5/K2.6, Qwen3MoE/Qwen3-Next, GLM-5/5.2/5.3-flash, MiniMax M2.1/M2.5/M3. Son haberler: 15 Eki 2026 DeepSeek-V4-Flash LoRA, 26 Ağu 2026 GLM-5.3-flash. Çok eşzamanlılık (balance-serve) 2 Nis 2025'te eklendi. **Multi-node'dan söz edilmiyor.** Windows için son kayıt 9 Ağu 2024 "Support windows native", daha yeni bir teyit yok — [KTransformers GitHub](https://github.com/kvcache-ai/ktransformers)

**NVIDIA Dynamo**
- v1.0.0 "first major release". v1.3.0 GA 20 Tem 2026: bağımsız seçim servisi, KV indexer ve topology-aware routing gibi router genişletmeleri — [Dynamo v1.0.0 notes](https://docs.nvidia.com/dynamo/latest/reference/releases/v1-0-0.md); [Dynamo v1.3.0 notes](https://docs.nvidia.com/dynamo/zh-CN/latest/reference/releases/v1-3-0)
- Disaggregated serving, prefill ve decode aşamalarını ayrı GPU/düğümlere ayırır. NVIDIA'nın kendisi bunun her istek için en etkili çözüm olmayabileceğini belirtiyor. 30× gibi kazanç iddiaları GB200 NVL72 rack'lerinden geliyor — [NVIDIA Dynamo tanıtım blogu](https://developer.nvidia.com/blog/introducing-nvidia-dynamo-a-low-latency-distributed-inference-framework-for-scaling-reasoning-ai-models)

### Inferences
- **Olgunluk sıralaması (bizim senaryo için, çıkarım):**
  - Üretim kalitesi, Linux: vLLM ve SGLang (çok düğüm PP/TP/DP/EP). Ama ofis Ethernet'inde PP dışındaki modlar verimsiz.
  - "Çalışıyor ama PoC": llama.cpp RPC. Heterojen GPU, kolay kurulum, TCP. Ama güvenlik uyarısı var ve decode yavaşlıyor.
  - Mac'e özgü: exo. NVIDIA/Windows ortamı için uygun değil (Linux = CPU-only).
  - Niş/hobi: distributed-llama (CPU, 2^n düğüm).
  - Tek düğüm hibrit: KTransformers ve llama.cpp `-ot`. Çok düğüm değil ama büyük MoE'yi tek makineye sığdırmanın en pratik yolu.
  - Veri merkezi ölçeği: Dynamo, LMCache. Tek mühendisin bakacağı 2–4 makinelik air-gapped kurulum için operasyonel yükü muhtemelen fazla.
- **Windows gerçekliği:** NCCL tabanlı çok düğüm (vLLM/SGLang) Windows'ta resmi olarak yok, WSL2 içinde ağ ve GPU yönetimi ek karmaşıklık getiriyor. Makineler Windows kalacaksa çok düğüm için gerçekçi tek seçenek llama.cpp RPC (TCP). En sağlıklı yol ise GPU sunucularını Linux'a geçirmek.
- **Air-gapped bakım:** Ray + konteyner + çok düğümde aynı ortam, tek mühendis için tekrarlanabilir ama kırılgan bir yapı. Her güncellemede tüm düğümlerin imajları senkron tutulmalı.

### Gaps
- **Petals:** Bu oturumda araştırılmadı. Eğitim bilgime göre (doğrulanmadı) internet üzerinden gönüllü sürü (swarm) için tasarlanmıştı ve geliştirmesi 2023 sonrası durgun. Air-gapped ofis için uygun görünmüyor ama 2026 durumu teyit edilmedi.
- **LMCache:** Bu oturumda araştırılmadı (KV cache paylaşımı/offload). Küçük kurulumdaki faydası belirsiz.
- **SGLang:** PP desteği, DP-attention ve EP'nin çok düğümde Ethernet ile çalışması ve Windows desteği bu oturumda resmi dokümandan teyit edilemedi (multi-node sayfası bunları kapsamıyor).
- **llama.cpp RPC Windows:** README Windows'tan söz etmiyor. llama.cpp'nin genel olarak Windows'ta native çalıştığı yaygın biliniyor ama `rpc-server`'ın Windows release binary'lerinde bulunduğu bu oturumda teyit edilmedi.
- **Dynamo:** Windows desteği ve 2–4 düğümlük küçük kurulum için minimum gereksinimleri bulunamadı.

---

## 3. Ölçülmüş performans: 2–4 makineye bölünmüş modeller (10/25/40/100 GbE, Thunderbolt)

### Takeaway
Mevcut ölçümler tutarlı bir tablo çiziyor. **TCP üzerinden katman bölme (llama.cpp RPC), decode hızını tek düğüme göre ~%25–50 düşürüyor, düğüm eklendikçe daha da düşürüyor.** RDMA'lı TP ise (exo/Thunderbolt 5, DGX Spark/200GbE) hızlanma sağlıyor. Yani "kapasite için kabul edilebilir yavaşlama" ile "hız kazancı" arasındaki fark RDMA'dır.

### Cited Findings
- **llama.cpp RPC, 10GbE doğrudan kablo (iperf 9,41 Gbps), M2 Ultra 128GB + DGX Spark:**
  - Qwen2.5-72B Q4_K_M: tek düğüm 11,1 tok/s decode → RPC ile 5,9 tok/s (−%47). Prefill 28,2 → 29,5.
  - Qwen2.5-7B: decode 91,8 → 52,7, prefill 76,1 → 317,7.
  - Yazarın sonucu: RPC hız değil kapasite içindir, tek makineye sığan model yerel kalmalı.
  - Tahmin (ölçüm değil): Qwen3-235B-A22B (~132 GB) için ~5–8 tok/s.
  - Kaynak: [kjaiswal/llama-cpp-distributed-benchmarks](https://github.com/kjaiswal/llama-cpp-distributed-benchmarks) (tarih/commit belirtilmemiş)
- **2× RTX 3090:** tek makinede ~50 tok/s, iki makineye bölünüp 10GbE RPC ile ~37 tok/s (r/LocalLLaMA kullanıcısı, ikincil aktarım, kontrollü değil). Aynı rehber 10GbE'yi çok düğüm için "minimum viable" sayıyor ve bazı RPC konfigürasyonlarında 10GbE üstünde getirinin azaldığını aktarıyor — [fungies.io 2026 rehberi](https://fungies.io/multi-node-local-llm-inference-guide-2026/) (doğrulanmamış, ikincil)
- **4× Mac Studio M3 Ultra, Thunderbolt 5 (Jeff Geerling, Ara 2025):**
  - exo + RDMA: Qwen3-235B ~32 tok/s, Kimi K2 Thinking (1T, 32B aktif) ~30 tok/s.
  - RDMA bellek erişim gecikmesini ~300 µs'den <50 µs'ye indiriyor. Thunderbolt'un gerçek throughput'u ~50–60 Gbps.
  - llama.cpp testleri 2,5 GbE ile yapıldı.
  - Yazar QSFP'nin TB5'ten daha iyi olacağını söylüyor.
  - Kaynak: [Jeff Geerling](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5)
- **Aynı testin düğüm başına ayrıntıları (ikincil kaynaklardan, birincil grafiklerden teyit edilmedi):**
  - Qwen3-235B: 1 düğümde llama.cpp 20,4 / exo 19,5 tok/s. 4 düğümde llama.cpp 15,2'ye düşüyor, exo+RDMA 31,9'a çıkıyor.
  - DeepSeek V3.1 671B: exo 1 düğümde 21,1 → 4 düğümde 32,5. llama.cpp 4 düğümde 14,6.
  - Kimi K2 Thinking: exo 4 düğümde 28,3. 2 düğümde exo+RDMA 21,6.
  - Kaynaklar: [ifeng](https://tech.ifeng.com/c/8pJOoKa1vdj); [Snackonai](https://www.snackonai.com/p/exo-a-distributed-inference-engine-runs-a-trillion-parameter-model-on-a-thunderbolt-cable); [Gigazine](https://wbgsv0a.gigazine.net/gsc_news/en/20251222-mac-rdma-over-thunderbolt-1-5tb)
- Creative Strategies: 4× M3 Ultra (~40K $) ile Kimi K2 Thinking ~25 tok/s, TTFT ~2000 ms, tepe güç <450 W — [Creative Strategies](https://creativestrategies.com/research/running-a-1t-parameter-model-on-a-40k-mac-studio-cluster/)
- **DGX Spark ×2, 200 GbE RDMA, vLLM (Kas 2026):** TP=2 medyan 1,59×, PP=2 1,39× tepe throughput. TP=2 yüksüz token-arası gecikmeyi 0,52–0,73× seviyesine indiriyor. Model aralığı 8B–235B, eşzamanlılık 1–64 — [arXiv 2611.20289](https://arxiv.org/abs/2611.20289)
- exo kendi README'sinde TP ile 2 cihazda 1,8×, 4 cihazda 3,2× hızlanma iddia ediyor (metodoloji yok) — [exo GitHub](https://github.com/exo-explore/exo)

**NIC/switch gereksinimleri (kaynaklı kısımlar)**
- vLLM InfiniBand örneği `NCCL_IB_HCA=mlx5` kullanıyor (Mellanox/NVIDIA ConnectX ailesi), GPUDirect RDMA için `IPC_LOCK` + `/dev/shm` gerekiyor — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- llama.cpp RPC RDMA: Linux'ta RoCEv2 destekli NIC + `libibverbs` — [llama.cpp RPC README](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)

### Inferences
- **10/25 GbE TCP ile 2 makinede PP/RPC için beklenti (çıkarım):** decode, tek düğüm hızının (sığabilseydi) kabaca %50–75'i. Prefill bazen hızlanabilir. 3–4 makineye çıkınca TCP'de her hop gecikme eklediği için verim daha da düşer (Geerling'de llama.cpp 1→4 düğümde 20,4 → 15,2).
- **Bant genişliği değil gecikme önemli.** 1 GbE'den 10 GbE'ye geçiş belirgin fark yaratır (özellikle prefill ve model yükleme için). 10 → 25/40 GbE TCP'nin decode'a etkisi sınırlıdır. Asıl sıçrama RDMA'dır (RoCEv2 ConnectX-6/7 sınıfı NIC, mümkünse switch'siz doğrudan DAC kablo ya da PFC/ECN ayarlı, RoCE destekli bir switch).
- **2 düğüm için pratik donanım önerisi (çıkarım):** iki adet RoCEv2 destekli 100/200 GbE NIC (ConnectX-6 Dx/ConnectX-7 sınıfı) ve QSFP DAC ile doğrudan bağlantı. Böylece switch gerekmez. 3+ düğümde RoCE uyumlu switch gerekir ve bu tek mühendis için yapılandırma yükü ekler (lossless Ethernet ayarları).
- Bu ölçümlerin çoğu Apple/Grace Blackwell unified memory sistemlerinden geliyor. RTX PRO 6000/H100 gibi PCIe GPU'lu PC'lerde, TCP üzerinden NCCL ile benzer bir ölçüm bulunamadı.

### Gaps
- RTX PRO 6000 / RTX 5090 / H100 PCIe ile 2–4 PC'ye bölünmüş 300B–750B MoE modeli için, vLLM PP ya da llama.cpp RPC kullanılarak 10/25 GbE'de ölçülmüş güvenilir bir tok/s raporu bulunamadı.
- Bir "dual-workstation" raporu (2,5 GbE'de 72B Q4_K_M ~16,8 tok/s decode; 1 Gbps'den yükseltince prefill 145 tok/s) arama özetinde göründü ama hangi kaynağa ait olduğu net değil: [balpars.com](https://balpars.com/posts/one-model-two-machines/) ya da [duonary.com](https://duonary.com/blog/distributed-llama-cpp-rpc-multi-gpu-nodes/). Doğrulanmadı.
- 40/100 GbE TCP ile 10 GbE TCP'yi aynı donanımda karşılaştıran bir llama.cpp RPC ölçümü bulunamadı.

---

## 4. Çok düğümden kaçınan alternatifler: tek büyük düğüm, MoE expert'lerini sistem RAM'ine offload, daha düşük quantization

### Takeaway
Ofis LAN'ında ve olası Windows ortamında, 300B–1T MoE modeller için **tek güçlü düğüm + büyük DDR5 RAM + expert offload (KTransformers ya da llama.cpp/ik_llama.cpp `-ot exps=CPU`)**, çok PC'yi Ethernet'le birleştirmekten genelde daha hızlı, daha basit ve daha bakımı kolay. 1T parametreli Kimi K2.6 bile 2× RTX PRO 6000 ve 768 GB DDR5 ile tek makinede ~18–21 tok/s decode veriyor. Bu, 4 Mac'lik RDMA cluster'ına yakın ve TCP RPC cluster'ından iyi.

### Cited Findings
- **Kimi K2.6 (1T MoE), tek makine:** EPYC 9175F + 768 GB DDR5-6400 + 2× RTX PRO 6000 Blackwell Max-Q 96GB, ik_llama.cpp.
  - IQ3_K (460 GiB): TG ~20,9 tok/s, PP cold 223–377 tok/s.
  - Q4_X (544 GiB): TG ~18,6, PP 567.
  - Tüm expert'ler CPU'dayken (`--cpu-moe`): TG 18,9 / PP 185.
  - Mainline llama.cpp Q4_X: TG 15,4 (ve tool-call parse hatası, 22 Nis 2026).
  - 14.707 tokenlik uzun üretim 19,57 tok/s'de sabit kaldı.
  - Tek RTX PRO 6000 referansı (HF tartışması): TG ik_llama.cpp 18,85, mainline 16,03.
  - Kaynak: [loftllc.dev Kimi-K2.6 benchmark](https://loftllc.dev/en/docs/tech/llm-research/kimi-k2-6-local-inference-benchmark/)
- **Tek RTX PRO 6000 + MiniMax:** 27 katmanı CPU'ya vermek 5,7 tok/s, `-ot exps=CPU` ile yalnızca expert'leri CPU'ya vermek 16,7 tok/s — [localllm.in](https://localllm.in/blog/best-local-llms-96gb-vram) (arama özeti)
- Unsloth (Kimi K2.5): ~256 GB RAM ile ~10 tok/s beklenebilir. ~360 GB toplam GPU belleği varsa `-ot ".ffn_.*_exps.=CPU"` kaldırılmalı — [Unsloth Kimi K2.5 rehberi](https://unsloth.ai/docs/models/tutorials/kimi-k2.5) (arama özeti)
- **KTransformers:**
  - Kimi-K2 Q4_K_M, tek soket CPU + tek tüketici GPU: ~10 TPS, ~600 GB DRAM. Çift soket NUMA ile ~14 TPS (Temmuz 2025) — [KTransformers Kimi-K2 doc](https://github.com/kvcache-ai/ktransformers/blob/main/doc/en/Kimi-K2.md)
  - DeepSeek V3/R1: 24 GB VRAM + 382 GB DRAM ile çalışıyor (Şub 2025).
  - DeepSeek-R1-0528 FP8, 8×L20 + Xeon 6454S, 8 eşzamanlı istekte: toplam 227,85 tok/s, çıktı 87,58 tok/s.
  - Kaynak: [KTransformers GitHub](https://github.com/kvcache-ai/ktransformers)
- Üçüncü taraf deploy rehberi: Kimi-K2-Thinking, 8× L20 + 2× Xeon 6454S, 37 eşzamanlı istekte prefill 577,74 / decode 45,91 tok/s (toplam) — [HF mirror deploy_guidance](https://huggingface.co/volvetech/Kimi-K2-Thinking/blob/main/docs/deploy_guidance.md) (ayna kopya, doğrulanmadı)
- DGX Spark makalesi: tek Spark'ta NVFP4'e geçmek, ikinci Spark eklemekten daha fazla gecikme kazancı sağlıyor. Yani daha düşük precision, ikinci düğümden daha değerli olabiliyor — [arXiv 2611.20289](https://arxiv.org/abs/2611.20289)

### Inferences
- **Bellek hesabı (kaba, çıkarım):** Ölçülen dosya boyutları: Kimi 1T için IQ3_K ≈ 460 GiB, Q4_X ≈ 544 GiB. Buradan ~4 bit civarında 1B parametre başına ~0,5–0,55 GB çıkıyor. Buna göre:
  - 300B MoE @ ~4 bit ≈ 160–180 GB → 2× RTX PRO 6000 (192 GB) sınırda sığar, ya da 1× RTX PRO 6000 + 128–256 GB RAM offload.
  - 670–750B MoE @ ~4 bit ≈ 370–420 GB → 4× RTX PRO 6000 (384 GB) sınırda (KV cache için yer az), ya da 1–2× RTX PRO 6000 + 512–768 GB DDR5 offload.
  - 1T MoE @ 3–4 bit ≈ 460–550 GB → 2× RTX PRO 6000 + 768 GB DDR5 (ölçülmüş ~19–21 tok/s).
- **Offload'da decode hızını büyük ölçüde CPU bellek bant genişliği belirler.** Bu yüzden çok kanallı sunucu platformu (EPYC 12 kanal DDR5 ya da Xeon 8 kanal + AMX) masaüstü platformdan (2 kanal) belirgin şekilde iyidir. Masaüstü RTX 5090 PC'leri bu iş için zayıftır. Bu bir çıkarımdır; kaynak, "All-CPU experts limited decode speed" diyerek dolaylı olarak destekliyor.
- **Bu yolun bedeli:** (a) prefill, tam GPU'ya göre yavaş (yüzlerce tok/s). Uzun bağlamlı kodlama ajanı promptlarında TTFT saniyeler-onlarca saniye sürebilir. (b) llama.cpp tabanlı offload, vLLM kadar yüksek eşzamanlı throughput sağlamaz. KTransformers + SGLang çok eşzamanlılığı destekliyor ama Windows desteği belirsiz.
- **Tek düğüm, çok düğümden daha basit:** bir makine, bir süreç, bir model dosyası, ağ yapılandırması yok. Tek mühendisli air-gapped bakım için bu belirleyici bir avantaj.

### Gaps
- DeepSeek V3.x/V4 ya da GLM-5 için RTX PRO 6000 + EPYC DDR5 offload ile ölçülmüş güncel tok/s bulunamadı (yalnızca Kimi K2.x ve MiniMax).
- KTransformers'ın 2026 sürümlerinde Windows native desteğinin sürüp sürmediği teyit edilemedi (son kayıt Ağu 2024).
- Offload modunda eşzamanlı 5–20 kullanıcı altında toplam throughput'un nasıl ölçeklendiğine dair tek düğüm ölçümü (L20 sunucuları dışında) bulunamadı.

---

## 5. Çok kullanıcıya ölçekleme: replikalar, gateway, farklı modeller ve "multithread"in LLM serving'deki anlamı

### Takeaway
Çok kullanıcı için doğru desen, modeli makineler arasında bölmek değil, **her makinede (ya da GPU grubunda) bağımsız bir replika çalıştırıp önüne bir OpenAI-uyumlu gateway/load balancer (ör. LiteLLM) koymaktır.** Tek bir sunucu içinde "çok iş parçacıklı" çalışma, **continuous batching** ile sağlanır: llama.cpp'de `-np` slotları, vLLM'de `--max-num-seqs`. Eşzamanlılığın gerçek sınırı KV cache belleğidir.

### Cited Findings
- **llama.cpp server:**
  - `-np, --parallel N` = sunucu slot sayısı (varsayılan −1 = auto).
  - `-cb, --cont-batching` varsayılan olarak açık ("continuous batching (a.k.a dynamic batching)").
  - `-kvu, --kv-unified` tüm diziler için tek paylaşımlı KV tamponu kullanır (slot sayısı auto ise varsayılan açık).
  - `--kv-unified-per-slot N` slot başına bağlam limiti koyar.
  - Diğer özellikler: `--slot-prompt-similarity` (slot seçimi için prompt benzerliği), `/slots` izleme, `/health` (yüklenirken 503, hazırken 200; API key gerektirmez), `--metrics` (Prometheus).
  - Özellik listesinde "Parallel decoding with multi-user support" var.
  - Uyarı: `cache_prompt` batch boyutuna bağlı olarak deterministik olmayan sonuç verebilir.
  - Kaynak: [llama.cpp server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- **vLLM:** başlangıçta logladığı "GPU KV cache size" ve "Maximum concurrency" değerleri throughput ihtiyacıyla karşılaştırılmalı — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html). `--max-num-seqs` her DP rank'ı için ayrı uygulanır. Internal LB, istekleri her engine'in running/waiting kuyruğuna göre dağıtır. Hybrid LB'de her düğümün kendi API sunucusu olur ve önünde upstream bir balancer durur — [vLLM DP docs](https://docs.vllm.ai/en/latest/serving/data_parallel_deployment.html)
- **LiteLLM Router/Proxy:**
  - Aynı `model_name` altındaki deployment'lar bir grup oluşturur.
  - Stratejiler: `simple-shuffle` (varsayılan, üretimde önerilen; `weight`, `rpm`/`tpm` ile ağırlıklandırılabilir), `least-busy` (en az uçuştaki istek), `latency-based-routing`, `usage-based` (Redis gerektirir, üretimde önerilmez).
  - `order` ile öncelik/yedek katmanı tanımlanır. `num_retries`, `allowed_fails` + `cooldown_time` (varsayılan 5 s) ile hatalı deployment geçici olarak rotasyondan çıkar ve süre dolunca geri döner.
  - `max_parallel_requests` deployment başına eşzamanlılık sınırı koyar, aşılırsa kuyruklamadan anında 429 döner.
  - Health check ayrı bir sayfada anlatılıyor.
  - Kaynak: [LiteLLM routing docs](https://docs.litellm.ai/docs/routing)
- DGX Spark çalışması: tek düğüme sığan modellerde yüksek eşzamanlılıkta **replikasyon**, TP=2'den daha yüksek throughput veriyor — [arXiv 2611.20289](https://arxiv.org/abs/2611.20289)
- NVIDIA Dynamo v1.3 KV-aware routing (KV örtüşmesi + yük izleme ile istek yönlendirme) sunuyor — [Dynamo v1.3.0](https://docs.nvidia.com/dynamo/zh-CN/latest/reference/releases/v1-3-0)
- vLLM `--data-parallel-hybrid-lb` / `--data-parallel-external-lb` seçenekleri dış router ile entegrasyon için tasarlanmış (external yalnızca MoE için) — [vLLM DP docs](https://docs.vllm.ai/en/latest/serving/data_parallel_deployment.html)

### Inferences
- **"Multithread" yanlış anlaşılması:** LLM serving'de CPU thread sayısı eşzamanlı kullanıcı sayısını belirlemez. Belirleyici olan, GPU'nun tek forward pass'te birden çok dizinin token'ını birlikte işlemesidir (continuous batching). Decode belleğe bağlı (memory-bound) olduğu için 1 kullanıcıdan 8–16 kullanıcıya çıkmak toplam tok/s'yi kat kat artırır, kullanıcı başı hız ise biraz düşer.
- **Kapasite planlaması:** eşzamanlılık × bağlam uzunluğu × KV boyutu ≤ boş VRAM. Kodlama ajanları uzun bağlam kullandığı için (64–128K) KV cache, eşzamanlı kullanıcı sayısını model ağırlıklarından daha çok sınırlar. llama.cpp'de `-c` toplam bağlamdır ve slotlar arasında paylaşılır; `--kv-unified-per-slot` ile slot başına limit konabilir.
- **Önerilen mimari (çıkarım):**
  - **Büyük düğüm:** ağır ajan modeli (ör. büyük MoE, vLLM ya da llama.cpp/KTransformers).
  - **Diğer makineler:** küçük ya da orta "chat/autocomplete" modelinin bağımsız replikaları (her biri kendi GPU'sunda, llama.cpp `-np 4–8` ya da vLLM).
  - **Önde tek LiteLLM proxy:** model adlarına göre yönlendirme, `least-busy` ya da `simple-shuffle`, `allowed_fails`/`cooldown` ile otomatik devreden çıkarma, `/health` kontrolü.
  - Bu yapı ağda yalnızca HTTP trafiği taşır. 1 GbE yeterlidir ve Windows ile Linux karışık çalışabilir.
- **Air-gapped bağlam:** LiteLLM, vLLM ve llama.cpp offline kurulabilir. Ama Python bağımlılık ağaçları (vLLM, LiteLLM) için wheel/konteyner imajlarının önceden paketlenmesi gerekir. llama.cpp'nin tek binary olması bakım açısından avantajlı.

### Gaps
- LiteLLM'in "Health Check Routing" sayfası okunmadı (aktif health-check aralıkları ve davranışı). Alternatif gateway'ler (vLLM production-stack router, llama-swap, nginx/HAProxy, Envoy AI Gateway) bu oturumda araştırılmadı.
- RTX PRO 6000 üzerinde vLLM ile 30B–120B sınıfı bir kodlama modelinin eşzamanlılık 1/8/32'de ölçülmüş tok/s değeri bu oturumda toplanmadı.

---

## 6. Pratik öneri matrisi (bizim durum için)

### Takeaway
Ofis LAN'ı + olası Windows + tek bakım mühendisi + air-gapped koşullarında **varsayılan öneri: tek büyük modeli birden fazla PC'ye bölmeyin.** Büyük modeli tek bir güçlü Linux düğümünde (çoklu RTX PRO 6000 + büyük DDR5 RAM + MoE offload ya da uygun quantization) çalıştırın, diğer makineleri bağımsız replikalar ya da ikincil modeller için kullanın, önüne gateway koyun. Çok düğüm yalnızca "model hiçbir tek makineye sığmıyor ve bütçe tek büyük makineye yetmiyor" durumunda, tercihen RoCE ile ve Linux'ta düşünülmeli.

### Cited Findings
- RPC/katman bölme kapasite içindir, hız için değil; sığan model yerel kalmalı — [kjaiswal benchmarks](https://github.com/kjaiswal/llama-cpp-distributed-benchmarks)
- llama.cpp RPC: PoC, güvensiz, hassas ortamda açık ağda çalıştırılmamalı — [llama.cpp RPC README](https://github.com/ggml-org/llama.cpp/blob/master/tools/rpc/README.md)
- Düğümler arası verimli TP, InfiniBand/GPUDirect RDMA ister. NET/Socket (TCP) verimsizdir — [vLLM docs](https://docs.vllm.ai/en/latest/serving/parallelism_scaling.html)
- Tek makinede 2× RTX PRO 6000 + 768 GB DDR5 ile 1T MoE ~19–21 tok/s — [loftllc.dev](https://loftllc.dev/en/docs/tech/llm-research/kimi-k2-6-local-inference-benchmark/)
- 4 Mac (RDMA TB5) ile 1T MoE ~25–30 tok/s. TCP RPC ise düğüm eklendikçe yavaşlıyor — [Jeff Geerling](https://jeffgeerling.com/blog/2025/15-tb-vram-on-mac-studio-rdma-over-thunderbolt-5); [Creative Strategies](https://creativestrategies.com/research/running-a-1t-parameter-model-on-a-40k-mac-studio-cluster/)
- Yüksek eşzamanlılıkta replikasyon, iki düğüme bölmekten iyi — [arXiv 2611.20289](https://arxiv.org/abs/2611.20289)
- exo'nun Linux'ta yalnızca CPU ile çalışması NVIDIA ortamında kullanımını engelliyor — [exo GitHub](https://github.com/exo-explore/exo)

### Inferences
Aşağıdaki matris yukarıdaki kaynaklardan türetilmiş bir **çıkarımdır**. Rakamlar kaba tahmindir ve pilot ölçümle doğrulanmalıdır.

| Elimizdeki donanım | Hedef model | Önerilen yaklaşım | Beklenti / not |
|---|---|---|---|
| 1 sunucu: 2–4× RTX PRO 6000 (192–384 GB VRAM) + 512–768 GB DDR5 (EPYC/Xeon, çok kanal), Linux | 300B–1T MoE | Tek düğüm. Sığıyorsa vLLM/SGLang TP=GPU sayısı. Sığmıyorsa ik_llama.cpp/llama.cpp `-ot exps=CPU` ya da KTransformers(+SGLang) ile expert offload | 1T @ ~3–4 bit: ~18–21 tok/s tek akış (ölçülmüş). 300B'lık model tamamen VRAM'de çok daha hızlı. **En önerilen yol.** |
| 2–4 ayrı Windows iş istasyonu, her biri 1× RTX PRO 6000 veya RTX 5090, 1/10 GbE | Büyük MoE tek parça | **Bölmeyin.** Her makinede orta boy (≤ VRAM'e sığan, ör. 30B–120B sınıfı) kodlama modeli replikası + LiteLLM gateway. Büyük model için ayrı bir sunucu alın | HTTP trafiği, 1 GbE yeter, Windows native llama.cpp ile çalışır |
| Aynı Windows makineler ama büyük modeli "mutlaka" denemek | 235B–400B MoE (Q3–Q4) | llama.cpp RPC (`rpc-server` + `--rpc`, `-c` cache), en az 10 GbE, izole VLAN/doğrudan kablo | Decode, sığsaydı alınacak hızın ~%50–75'i. PoC kararlılığı, güvenlik uyarısı. Pilot/deneme için uygun, üretim için önerilmez |
| 2 Linux sunucu, her birinde 4–8× GPU, **RoCEv2 100/200 GbE** (ConnectX sınıfı, doğrudan DAC) | Tek düğüme sığmayan model | vLLM/SGLang: düğüm içi TP + düğümler arası PP (vLLM önerisi). RDMA doğrulanırsa TP=2 de denenebilir | NCCL logunda `NET/IB` ya da GDRDMA görülmeli. Tek mühendis için en karmaşık seçenek |
| 2 Linux sunucu, sadece 10/25 GbE TCP | Tek düğüme sığmayan model | vLLM PP=2 (TP yalnızca düğüm içinde). TP'yi düğümler arası yaymayın | PP tek akışı hızlandırmaz. Çok kullanıcıda throughput'u korur |
| Birden çok makine, model her birine sığıyor | Herhangi | Data parallel / bağımsız replikalar + LiteLLM (`least-busy`, `allowed_fails`, `cooldown_time`) | Ağ gereksinimi yok. Lineer ölçeklenme. Arıza izolasyonu |
| H100/H200 8-GPU NVLink sunucu (1 adet) | 671B–1T FP8/INT4 | Tek düğüm vLLM/SGLang TP=8 (gerekiyorsa DP-attention + EP düğüm içinde) | Çok düğüme hiç gerek yok. Birden fazla varsa replikasyon |

Ek pratik notlar (çıkarım):
- **İşletim sistemi:** Büyük model düğümü Linux olmalı (vLLM/SGLang/NCCL/RoCE desteği, KTransformers). Windows'ta kalınacaksa yalnızca llama.cpp ailesi gerçekçi.
- **Ağ:** çok düğüme gidilecekse 10 GbE alt sınır, RoCEv2 asıl hedef. 2 düğümde switch'siz doğrudan bağlantı en basit RDMA yolu.
- **Güvenlik (air-gapped olsa bile):** RPC/Ray/NCCL trafiği şifresiz ve kimlik doğrulamasız. Ayrı VLAN ya da doğrudan kablo kullanılmalı.
- **Bakım:** Çok düğümde her güncelleme tüm düğümlerde aynı imaj/sürümü gerektirir (vLLM ve exo bunu açıkça istiyor). Tek düğüm + replikalar modelinde her makine bağımsız güncellenebilir.

### Gaps
- PCIe RTX PRO 6000 düğümleri arasında RoCE ile vLLM TP/PP'nin gerçek ölçümleri bulunamadı. Matrisin RoCE satırı DGX Spark ve Mac verilerinden genelleniyor.
- Hedef modellerin (ör. DeepSeek V4, GLM-5.x, Kimi K2.6, Qwen3.5 MoE) tam boyut/quant tabloları bu notun kapsamı dışında. Model seçimi notlarıyla birlikte değerlendirilmeli.
