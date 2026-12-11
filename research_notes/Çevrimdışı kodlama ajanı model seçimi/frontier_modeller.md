# Frontier open-weight LLMs for agentic coding and tool calling (multi-GPU, air-gapped), as of 2 Dec 2026

Scope note: Research date is 2 Dec 2026. Almost all benchmark numbers below are vendor-reported on vendor-chosen harnesses unless marked [AA] (Artificial Analysis), [tbench] (official Terminal-Bench board) or another independent label. By late 2026, vendors had largely stopped reporting SWE-bench Verified, BFCL and tau2-bench. They now report Terminal-Bench 2.1/3.0/4.0, DeepSWE v1.1, NL2Repo, ProgramBench, FrontierSWE, Toolathlon-Verified and MCP-Atlas. As a result, cross-model comparisons on the benchmarks the brief asked for are mostly unavailable for the newest models. Older numbers carry their dates.

GPU memory used for fitting (from recipes): H100 = 80 GB, H200 = 141 GB/GPU ([vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md)), B200 = 180 GB/GPU ([vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md)), RTX PRO 6000 Blackwell = 96 GB. Totals: 8×H100 = 640 GB, 8×H200 = 1,128 GB, 8×B200 = 1,440 GB, 4×RTX PRO 6000 = 384 GB, 8×RTX PRO 6000 = 768 GB.

## 1. Which frontier coding models actually have downloadable open weights (lineup, successors, point releases)?

### Takeaway
As of Dec 2026 the large open-weight coding tier contains GLM-5.3 (Z.ai, Aug 2026, 753B), Kimi K3.1 Pro (Moonshot, Nov 2026, 2.8T), DeepSeek V4-Pro-0813 and V4.1-Flash-1017 (Aug/Oct 2026), MiMo-V2.6-Pro (Xiaomi, Sep 2026, 1.02T), MiniMax M3 / M3.1-Flash (428B), Mistral Large 4 (Oct 2026, ~1T) and Qwen3.8-2.4T-A95B (Aug 2026). No DeepSeek V4.1-Pro weights and no "GLM-5.x-Air" exist. The mid-size sibling in the GLM line is GLM-5.3-Flash (320B/18B, MIT). Kimi K3.1 Pro is the strongest open model on independent Terminal-Bench 4.0, but it does not fit in any proposed single 8-GPU node.

### Cited Findings
**Z.ai GLM-5.x**
- GLM-5 (Feb 2026) is described in the paper "GLM-5: from Vibe Coding to Agentic Engineering" (arXiv 2602.15763, published 17 Feb) — [HF GLM-5.3-BF16](https://huggingface.co/zai-org/GLM-5.3-BF16).
- GLM-5.2: 753B, MIT, collection updated 16 Jun 2026, and the model card carries the banner "A newer version of this model is available: zai-org/GLM-5.3-BF16" — [HF GLM-5.2](https://huggingface.co/zai-org/GLM-5.2). A secondary source says an official FP8 repo `zai-org/GLM-5.2-FP8` also exists and that BF16 is about 1.5 TB — [morphllm](https://www.morphllm.com/glm-5-2). Not confirmed on the HF card, which lists only BF16.
- GLM-5.3: same base as GLM-5.2 ("every gain comes from post-training"), 753B, license "glm-5.3" — [HF GLM-5.3-BF16](https://huggingface.co/zai-org/GLM-5.3-BF16). The NVIDIA card gives an HF release date of 08/27/2026 for zai-org/GLM-5.3 — [NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4). The FP8 checkpoint is `zai-org/GLM-5.3` (default) and BF16 is `zai-org/GLM-5.3-BF16` — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
- GLM-5.3-Flash: 320B total / 18B active, newly trained base, "the first natively multimodal model in the GLM-5 series", MIT — [HF GLM-5.3-Flash](https://huggingface.co/zai-org/GLM-5.3-Flash).
- No "GLM-5.3-Air" was found. Search returned only GLM-5.3-Flash and community NVFP4/FP8 repacks — [search: incoai/GLM-5.3-NVFP4 etc.](https://huggingface.co/incoai/GLM-5.3-NVFP4).

**DeepSeek V4 / V4.1**
- V4 Preview (Pro 1.6T/49B, Flash 284B/13B, 1M context, MIT) was released 2026/04/24 — [HF DeepSeek-V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro); dates from [DeepSeek API news 2026-09-10](https://api-docs.deepseek.com/news/news260910).
- V4-Pro GA = `DeepSeek-V4-Pro-0813` (2026/08/13), MIT, "superseding the DeepSeek-V4-Pro (Preview)", with an attached DSpark speculative-decoding module — [HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813). V4-Flash GA = `DeepSeek-V4-Flash-0731` — [HF V4-Pro-0813 benchmark table](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813).
- V4-Flash-Vision-Exp was released 2026/08/21 and is now retired from the API — [DeepSeek API news](https://api-docs.deepseek.com/news/news260910). An HF repo exists (it has a discussion thread) — [HF V4-Flash-Vision-Exp discussion](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-Vision-Exp/discussions/13).
- V4.1-Flash (2026/09/10) is a "552B-parameter MoE with a new Causal Encoder–Decoder architecture", with 8B active for input and 16B for output and native vision. Weights are on HF. V4-Flash and V4-Flash-Vision-Exp are retired. API `deepseek-v4-pro` routes to V4.1-Flash "until V4.1-Pro launches" — [DeepSeek API news](https://api-docs.deepseek.com/news/news260910).
- V4.1-Flash-1017 (2026/10/17) is a "minor update" with gains in coding/agentic tasks, MIT — [HF V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017).
- No V4.1-Pro weights exist as of the latest reports. DeepSeek gives no date — [TheNextWeb](https://thenextweb.com/news/deepseek-v4-1-flash-launch-v4-pro-retired-price-cut); [DeepSeek API news](https://api-docs.deepseek.com/news/news260910).

**Moonshot Kimi**
- Kimi K2.7 Code: 1T/32B, built on K2.6, Modified MIT — [HF Kimi-K2.7-Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code). Announced around 12–15 Jun 2026 — [Gigazine](https://gigazine.net/gsc_news/en/20260615-kimi-k2-7-code).
- Kimi K3: 2.8T/104B. Full open weights went on HF on 27 Jul 2026 (API launched 16 Jul) — [Quartz](https://qz.com/moonshot-ai-kimi-k3-open-weights-download-072726); specs from [GitHub Kimi-K3](https://github.com/MoonshotAI/Kimi-K3).
- Kimi K3.1 Pro: post-trained from K3, repo `moonshotai/Kimi-K3.1-Pro` — [HF Kimi-K3.1-Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro). Weights published 4 Nov 2026, as promised at the 23 Oct launch. Some outlets say 5 Nov — [TechNode](https://technode.com/2026/11/05/moonshot-ai-releases-kimi-k3-1-pro-model-weights/).
- No "Kimi K2.6/K3" coding-specific successor other than K2.7 Code was found.

**MiniMax**
- MiniMax M3: ~428B total / ~23B active, 1M context, multimodal. The technical report arXiv 2606.13392 is dated 11 Jun. The card carries the banner "a newer version, MiniMax-M3.1-Flash, is available" — [HF MiniMax-M3](https://huggingface.co/MiniMaxAI/MiniMax-M3).
- MiniMax M3.1-Flash: launched 19 Oct 2026, weights on HF 23 Oct 2026, 428B/23B — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights) (secondary).

**Alibaba Qwen**
- Qwen3.8-2.4T-A95B (BF16) and -FP8 were published on HF around 12 Aug 2026. They are text-only. Vision, non-thinking mode and the 1M default context are API-only (Qwen3.8-Max) — [AI Bacon summary of the model card](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html).
- Qwen3.8-27B is a dense, natively multimodal model with 262K context, Apache 2.0 — [Qwen on X](https://x.com/Alibaba_Qwen/status/2088280182356611304). Qwen3.8-Flash-Next is a new-architecture open model — [Qwen blog](https://qwen.ai/blog?id=qwen3.8-flash-next). Its license was not verified.
- No Qwen3-Coder-480B successor with "Coder" in its name was found in the 3.8 generation — [search summary; AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html).

**Others**
- Xiaomi MiMo-V2.6-Pro-RL: 1.02T/42B, MIT, 1M context — [HF MiMo-V2.6-Pro-RL](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL). Release was around 21–22 Sep 2026 (sources conflict) — [TimesofAI](https://www.timesofai.com/news/xiaomi-mimo-v2-6-pro-open-weights/). A MiMo-V2.6-Flash-RL also exists — [same](https://www.timesofai.com/news/xiaomi-mimo-v2-6-pro-open-weights/).
- Mistral Large 4 (`mistralai/Mistral-Large-4-1T-A52B`, plus an NVFP4 repo) had weights on HF on 29 Oct 2026 — [FourWeekMBA](https://fourweekmba.com/ai-mistral-releases-large-4-weights-but-hosts-need-a-licence/); [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026).
- Devstral 2 123B (Dec 2025) is still the latest Devstral on HF. Its card has no "newer version" notice — [HF Devstral-2-123B-Instruct-2512](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).
- Other open models in AA's November 2026 coding ranking include StepFun "Step 5 Preview", Ant "Ling 3.1 Flash 1019", "Muse Spark Open", Reflection "Beam 1.0" and Nanbeige4.3-33B — [GPUwerk, 7 Nov 2026](https://gpuwerk.com/blog/best-open-weight-coding-models/).

### Inferences
- Shortlist for a single 8-GPU node:
  - GLM-5.3: FP8 on 8×H200/8×B200; NVFP4 on Blackwell.
  - DeepSeek V4-Pro-0813: 8×H200/B200.
  - DeepSeek V4.1-Flash-1017: size unverified, likely 8×H200/B200.
  - MiMo-V2.6-Pro: FP8 ≈1 TB, so 8×B200 is comfortable and 8×H200 is tight.
  - Mistral Large 4: NVFP4 on Blackwell.
  - GLM-5.3-Flash: fits nearly everything.
- Kimi K3/K3.1 Pro and Qwen3.8-2.4T are out of reach for all proposed configs (see Q5).
- Families for the primary/backup split: Z.ai (GLM), DeepSeek, Xiaomi (MiMo), Mistral, Moonshot (Kimi K2.7 Code). Licensing removes or weakens MiniMax and Qwen-2.4T (see Q3).

### Gaps
- Nothing was found on a NVIDIA Nemotron large (Ultra) 2026 coding release, a gpt-oss successor, Meituan LongCat 2026, or Ant Ling/Ring licenses and sizes beyond the AA ranking row. These were not searched in depth because of the tool budget.
- Whether a Devstral 3 exists was not verified. No search result mentioned it.
- The exact HF repo name and license of Qwen3.8-Flash-Next were not verified.

## 2. Coding / agentic / tool-calling benchmark scores, and who measured them

### Takeaway
On independent Artificial Analysis Terminal-Bench 4.0 runs (Nov 2026), Kimi K3.1 Pro (67.2) leads by a wide margin. GLM-5.3 (41.9) is next, then MiMo-V2.6-Pro (34.8), DeepSeek V4.1-Flash-1017 (33.8), Step 5 Preview (33.3) and GLM-5.3-Flash (32.8). The last SWE-bench Verified/Multilingual numbers come from the April 2026 generation, where every frontier open model sits around 80% Verified and 73–77% Multilingual. No C/C++-specific subset scores were found for any model. Vendor scores and AA scores differ by up to ~12 points.

### Cited Findings
**Independent (Artificial Analysis runs, read 7 Nov 2026, via GPUwerk; secondary aggregation of AA data)** — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/)

| Model | TB 4.0 [AA] | FrontierCode 2.0 [AA] | AA Coding Agent Index v2.0 |
|---|---|---|---|
| Kimi K3.1 Pro | 67.2 | 25.5 | not yet listed |
| GLM-5.3 (max) | 41.9 | 21.6 | 48.9 (OpenCode) |
| MiMo-V2.6-Pro | 34.8 | 24.0 | n/a |
| DeepSeek V4.1-Flash-1017 (max) | 33.8 | 28.5 | 46.3 (DeepSeek agent); 47.3 in Codex |
| Step 5 Preview | 33.3 | 12.0 | 43.1 (Claude Code) |
| GLM-5.3-Flash | 32.8 | 17.6 | n/a |
| Ling 3.1 Flash 1019 | 32.8 | 17.0 | n/a |
| MiniMax-M3.1-Flash | 25.8 | 20.8 | n/a |
| Qwen3.8-Flash-Next | 25.3 | n/a | n/a |
| Mistral Large 4 (high) | 24.7 | 15.0 | 35.4 (Mistral Vibe) |

- Official tbench.ai board (TB 4.0): GLM-5.3 scored 41.82% in Claude Code at max effort (dated 14 Aug). GLM-5.3-Flash scored 35.76% with reasoning off — [GPUwerk citing tbench.ai](https://gpuwerk.com/blog/best-open-weight-coding-models/).
- GPUwerk calls the swebench.com, Aider and LiveCodeBench leaderboards "stale" as of Nov 2026 — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
- Conflict on Mistral Large 4: Mistral claims "AA Coding Agent Index 48%" and TB 4.0 41% (vendor) — [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026). GPUwerk lists AA values of 35.4 and 24.7 — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).

**SWE-bench Verified / Pro / Multilingual — April 2026 generation (vendor table on DeepSeek-V4 card, dated Apr 2026)** — [HF DeepSeek-V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro)

| Benchmark | DS-V4-Pro Max | K2.6 Thinking | GLM-5.1 Thinking | Opus-4.6 Max |
|---|---|---|---|---|
| SWE-bench Verified | 80.6 | 80.2 | – | 80.8 |
| SWE-bench Pro | 55.4 | 58.6 | 58.4 | 57.3 |
| SWE Multilingual | 76.2 | 76.7 | 73.3 | 77.5 |
| Terminal-Bench 2.0 | 67.9 | 66.7 | 63.5 | 65.4 |
| LiveCodeBench | 93.5 | 89.6 | – | 88.8 |
| MCPAtlas Public | 73.6 | 66.6 | 71.8 | 73.8 |
| Toolathlon | 51.8 | 50.0 | 40.7 | 47.2 |

- GLM-5 (Feb 2026) scored 77.8 on SWE-bench Verified — [search summary citing morphllm](https://www.morphllm.com/glm-5-2) (secondary).
- MiniMax M3 (vendor): SWE-bench Verified 80.5, SWE-bench Pro 59 — [HF MiniMax-M3](https://huggingface.co/MiniMaxAI/MiniMax-M3).
- Devstral 2 123B (vendor, Dec 2025): SWE-bench Verified 72.2%, SWE-bench Multilingual 61.3%, Terminal-Bench 2 32.6% — [HF Devstral 2](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).
- Qwen3.8-2.4T (vendor): SWE-bench Pro 67.7, TerminalBench 86.6, Deep SWE 1.1 56.6. SWE-bench Verified is not reported — [AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html).

**GLM-5.2 (vendor, Jun 2026)** — [HF GLM-5.2](https://huggingface.co/zai-org/GLM-5.2)
- SWE-bench Pro 62.1 (OpenHands, temperature 1, 400K context), against GLM-5.1 58.4, Opus 4.8 69.2 and GPT-5.5 58.6.
- TB 2.1: 81.0 (Terminus-2), 82.7 (best harness).
- NL2Repo 48.9, DeepSWE 46.2, MCP-Atlas 76.8, Tool-Decathlon 48.2.
- No SWE-bench Verified, BFCL, tau2 or LiveCodeBench numbers.

**GLM-5.3 (vendor, Aug 2026)** — [HF GLM-5.3-BF16](https://huggingface.co/zai-org/GLM-5.3-BF16)
- TB 2.1: 88.2; TB 3.0: 28.3.
- DeepSWE v1.1 66.9, NL2Repo 58.0, FrontierSWE 78.1, SWE-Marathon 42.5.
- Toolathlon-Verified 73.0, AutomationBench 48.2, CyberGym 84.5.
- Claims "50% improvement over GLM-5.2" on internal Z.ai Code Bench.
- No SWE-bench numbers.
- NVIDIA measurement (FP8 vs NVFP4): LiveCodeBench v6 52.95 / 53.55, TB 2.1 85.67 / 86.80 — [NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4).

**DeepSeek (vendor)**
- V4-Pro-0813: TB 2.1 87.9, DeepSWE 62.7, NL2Repo 61.5, Toolathlon-Verified 74.1 — [HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813).
- V4-Flash-0731: TB 2.1 82.7, DeepSWE 54.4 — [same](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813).
- V4.1-Flash: TB 2.1 90.6, TB 4.0 31.2, DeepSWE 74.2, NL2Repo 64.0. With mini-SWE the TB 2.1 score is 90.3, versus 88.0 in Claude Code and 84.1 in Codex — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash).
- V4.1-Flash-1017: TB 4.0 42.3 (Claude Code harness), DeepSWE v1.1 77.0, NL2Repo 68.2, ProgramBench 29.1 — [HF V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017).
- No SWE-bench, LiveCodeBench or BFCL numbers for V4.1.

**Kimi (vendor)**
- K3: TB 2.1 88.3, DeepSWE 67.5, FrontierSWE 81.2, MCP-Atlas 84.2, Toolathlon-Verified 76.5, τ³-Banking 33.4. No SWE-bench numbers — [GitHub Kimi-K3](https://github.com/MoonshotAI/Kimi-K3).
- K3.1 Pro: TB 4.0 65.7, DeepSWE v1.1 75.5, SWE-Marathon 51.7, Program Bench 31.5 — [HF K3.1 Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro).
- K2.7 Code: Kimi Code Bench v2 62.0 (K2.6 was 50.9), MCP Atlas 76.0, MCP Mark Verified 81.1, Deep SWE 30.53. No SWE-bench or TB numbers — [HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code).

**Others (vendor)**
- MiMo-V2.6-Pro: TB 2.1 89.9, TB 4.0 34.9, DeepSWE 71.9, Toolathlon-Verified 76.9 — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL).
- MiniMax M3.1-Flash: DeepSWE 73.7%. AA-Omniscience shows a 93% hallucination rate — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights).

**Cross-vendor conflicts on the same benchmark**
- Kimi K3 on TB 4.0 is shown as 12.6 by DeepSeek — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). K3.1 Pro scores 65.7 (vendor) / 67.2 (AA). This is a different checkpoint, so it is an apparent huge jump from K3 to K3.1, not a contradiction.
- GLM-5.2 on TB 2.1 is listed as 81.0 (Terminus-2) on its own card and 82.7 on Kimi's card, which uses the best-harness number.

**SWE-bench Pro V2 (Scale, independent)**
- arXiv 2610.24206 (16 Oct 2026, rev. 11 Nov): 480 of 731 tasks were repaired or retired, leaving 642 public tasks plus a 51-task Hard split. "Frontier agents resolve up to 99.4%." Per-model open-weight scores are not in the abstract — [arXiv](https://arxiv.org/abs/2610.24206).
- Aggregators say GLM-5.3 and Kimi K3 have no entry on the main SWE-bench Pro boards — [Morph](https://www.morphllm.com/swe-bench-pro) (secondary).

### Inferences
- For an embedded C++ team, the most relevant independent signals are AA TB 4.0 and the Coding Agent Index. GLM-5.3 is the strongest open model that fits a single 8×H200/B200 node. DeepSeek V4.1-Flash-1017 and MiMo-V2.6-Pro are close behind on AA, and V4.1-Flash-1017 leads AA's FrontierCode 2.0 among open models (28.5).
- Vendor TB 2.1 numbers (82–91) are saturated and not discriminative. TB 4.0, DeepSWE v1.1 and NL2Repo separate models better.
- Harness matters by several points: DeepSeek's TB 2.1 ranges from 84.1 (Codex) to 90.6 (DSH Minimal) — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). The team should run an in-house C++ eval with the chosen agent harness rather than trust headline numbers.

### Gaps
- No per-language (C/C++) results from SWE-bench Multilingual or Multi-SWE-bench were found for any 2026 model.
- No BFCL v4 or tau2-bench scores were found for GLM-5.3, K3.x, V4.1 or MiMo-V2.6. Vendors switched to Toolathlon, MCP-Atlas, MCPMark and τ³-Banking.
- Aider Polyglot: no 2026 results found. GPUwerk calls that leaderboard stale.
- Vals.ai results were not retrieved.
- AA numbers come via a secondary site (GPUwerk), because artificialanalysis.ai was not fetched directly. They should be re-checked on AA.

## 3. Licenses: exact names, key restrictions, and whether internal on-prem company use is permitted

### Takeaway
Pure MIT applies to GLM-5.2, GLM-5.3-Flash, all DeepSeek V4/V4.1 releases and MiMo-V2.6-Pro. GLM-5.3 uses a MIT-like "GLM-5.3 License" whose only extra clause (a security review) applies to MaaS providers above $10B revenue, so it is effectively MIT for internal use. Kimi K3/K3.1 and Qwen3.8-2.4T have custom licenses that explicitly exempt internal use. Mistral Large 4 is modified MIT, with MaaS needing a separate license. MiniMax M3/M3.1 is the problem case: the grant is non-commercial only, commercial use needs a "Built with MiniMax M3" display plus notice or authorization, and the license has a "military purpose" ban. That is a serious risk for embedded/defense-adjacent teams.

### Cited Findings
- **GLM-5.2**: MIT — [HF GLM-5.2](https://huggingface.co/zai-org/GLM-5.2).
- **GLM-5.3**: "GLM-5.3 License", (c) 2026 Z.AI — [GLM-5.3 LICENSE](https://huggingface.co/zai-org/GLM-5.3-BF16/blob/main/LICENSE).
  - Grants the right to "deal in the Software without restriction" (use, copy, modify, distribute, sell, fine-tune).
  - Conditions: keep the copyright/permission notice and comply with law.
  - Only extra clause: if you operate "Model as a Service" for third parties and your affiliates' "aggregate revenue exceeds 10 billion US dollars" in 12 months, you must pass a Z.AI security review before commercial use.
  - No display requirement, no use bans, no MAU threshold.
  - Internal use does not trigger the MaaS clause.
- **GLM-5.3-Flash**: MIT — [HF GLM-5.3-Flash](https://huggingface.co/zai-org/GLM-5.3-Flash).
- **NVIDIA GLM-5.3-NVFP4**: NVIDIA Open Model Agreement plus the GLM-5.3 License (not overridden) — [NVIDIA card](https://huggingface.co/nvidia/GLM-5.3-NVFP4).
- **DeepSeek V4 Preview / V4-Pro-0813 / V4.1-Flash / V4.1-Flash-1017**: MIT License for both repository and weights — [V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro), [V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813), [V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash), [V4.1-Flash-1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017).
- **Kimi K3**: "Kimi K3 License" covering code and weights — [GitHub Kimi-K3](https://github.com/MoonshotAI/Kimi-K3); terms from [LICENSE](https://raw.githubusercontent.com/MoonshotAI/Kimi-K3/main/LICENSE):
  - Grant: MIT-like use, modify, distribute, sell and fine-tune, with the notice kept.
  - §2 MaaS: if the licensee runs a MaaS business and aggregate revenue exceeds $20M in 12 months, a separate agreement with Moonshot is required.
  - §3 Display: products with >100M MAU or >$20M monthly revenue must prominently show "Kimi K3".
  - §4(a): §§2–3 do not apply to "internal use" that does not make the Software, outputs or capabilities available to third parties.
  - Conclusion: internal on-prem use is explicitly permitted.
- **Kimi K3.1 Pro**: "Kimi K3.1 Pro License" — [HF K3.1 Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro). Reported to have the same $20M MaaS clause — [TechNode](https://technode.com/2026/11/05/moonshot-ai-releases-kimi-k3-1-pro-model-weights/). The full text was not read.
- **Kimi K2.7 Code**: "Modified MIT License". The card does not describe the modification — [HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code).
- **MiniMax M3**: "MINIMAX COMMUNITY LICENSE" — [M3 LICENSE](https://huggingface.co/MiniMaxAI/MiniMax-M3/blob/main/LICENSE).
  - The grant is only "for non-commercial purposes".
  - Commercial use (including deploying modified/fine-tuned versions "for any commercial purpose") requires prominently displaying "Built with MiniMax M3".
  - It also requires either a one-time notice email (≤$20M yearly revenue) or prior written authorization (>$20M).
  - The appendix bans use to "support any military purpose", among other things.
  - There is no explicit internal-use exemption, so internal company use is ambiguous.
- **MiniMax M3.1-Flash**: same MiniMax Community License; attribution still reads "Built with MiniMax M3" — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights) (secondary).
- **Qwen3.8-2.4T-A95B**: "Qwen3.8-Max License" (not Apache) — [AI Bacon, summarizing the LICENSE](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html):
  - Display requirement above 100M MAU or $20M monthly revenue.
  - A separate Alibaba license is needed if you offer "Model as a Service" or "AI Work Assistant (AI-assisted coding or office productivity)" with aggregate revenue >$50M in 12 months.
  - Internal use is carved out if nothing is made available to third parties.
- **Qwen3.8-27B**: Apache 2.0 — [Qwen on X](https://x.com/Alibaba_Qwen/status/2088280182356611304).
- **MiMo-V2.6-Pro-RL**: MIT — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL). Reportedly no revenue or MaaS carve-outs — [TimesofAI search summary](https://www.timesofai.com/news/xiaomi-mimo-v2-6-pro-open-weights/).
- **Mistral Large 4**: "Mistral Ecosystem Open-Weight License" (modified MIT). MaaS businesses need a separate commercial license. Internal use and fine-tuning are allowed per a secondary summary. Revenue thresholds were not stated — [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026); [FourWeekMBA](https://fourweekmba.com/ai-mistral-releases-large-4-weights-but-hosts-need-a-licence/).
- **Devstral 2 123B**: "Modified MIT License". The card gives no thresholds — [HF Devstral 2](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).

### Inferences
- Under a strict "free and open source, MIT/Apache preferred" rule, the clean candidates are:
  - DeepSeek (MIT)
  - GLM-5.2 / GLM-5.3-Flash (MIT)
  - GLM-5.3 (MIT text plus a MaaS clause that can never apply to internal use)
  - MiMo-V2.6-Pro (MIT)
- Kimi K3.x and Qwen3.8-2.4T are acceptable for internal use under their exemptions, but they are not OSI licenses.
- MiniMax should be excluded. The non-commercial default and the military ban are incompatible with a company's internal engineering use without written clarification from MiniMax, especially in embedded/defense supply chains.
- For an air-gapped site, archive the exact LICENSE file and revision hash with each downloaded checkpoint, because the license names change per point release (GLM-5.2 MIT → GLM-5.3 custom).

### Gaps
- Full license texts were not read for Kimi K3.1 Pro, Kimi K2.7 Code (Modified MIT), Mistral Large 4, Devstral 2 or Qwen3.8-Max. Their terms come from secondary summaries.
- No license was verified for Step 5, Ling 3.1, Qwen3.8-Flash-Next or GLM-5.3 FP8 (assumed to be the same GLM-5.3 License).
- Background knowledge, not verified in this session: the K2-series Modified MIT adds a "Kimi K2" UI display requirement above 100M MAU / $20M monthly revenue, and the Devstral 2 Modified MIT excludes very large-revenue companies. Verify both against the LICENSE files.

## 4. Architecture, total/active parameters, context, and thinking-mode control

### Takeaway
Every frontier model here is a sparse MoE with some form of sparse or compressed attention, a 1M context (256K for K2.7 Code, 262K native for Qwen3.8) and a thinking mode. Thinking can be switched off fully only in DeepSeek V4 (non-think mode) and MiniMax M3 (`thinking: disabled`). GLM-5.3, Kimi K3.x/K2.7 and Qwen3.8-2.4T force thinking on and only expose effort levels.

### Cited Findings
- **GLM-5.2 / 5.3**: 753B total (`glm_moe_dsa`, MoE + DSA sparse attention, IndexShare reuses the indexer across every 4 sparse-attention layers, MTP layer), 1M context — [HF GLM-5.2](https://huggingface.co/zai-org/GLM-5.2).
  - Active params: ~40B (NVIDIA card) or 39B (vLLM recipe, which also gives ~743B total) — [NVIDIA](https://huggingface.co/nvidia/GLM-5.3-NVFP4); [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
  - GLM-5.3 thinking: `reasoning_effort` low/high/max (default max); `clear_thinking` defaults to false — [HF GLM-5.3-BF16](https://huggingface.co/zai-org/GLM-5.3-BF16).
  - "Thinking is always on" — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
- **GLM-5.3-Flash**: 320B/18B, hybrid sparse + linear attention, mHC, multimodal; same reasoning_effort/clear_thinking controls — [HF](https://huggingface.co/zai-org/GLM-5.3-Flash).
- **DeepSeek V4-Pro / V4-Flash**: 1.6T/49B and 284B/13B, 1M context — [HF V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro).
  - Architecture: hybrid CSA (Compressed Sparse Attention) + HCA (Heavily Compressed Attention), mHC. At 1M context, V4-Pro needs 10% of V3.2's KV cache.
  - Three modes: Non-think, Think High, and Think Max (recommended ≥384K context).
  - V4-Pro-0813 shows 1.7T on HF and offers reasoning effort low/high/max with 384K max output — [HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813).
- **DeepSeek V4.1-Flash / -1017**: 552B backbone plus Engram conditional memory 196B (HF metadata 763B), 8B active (prefill) / 16B (decode), 384 routed + 1 shared expert with 6 active, 1M context — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash).
  - Architecture: 40-layer Causal Encoder-Decoder, CSA2 sparse attention, global KV of 890 bytes/token with FP4 KV cache, native vision.
  - Reasoning effort is an integer from 1 to 100.
- **Kimi K3**: 2.8T/104B — [GitHub Kimi-K3](https://github.com/MoonshotAI/Kimi-K3).
  - 93 layers (69 Kimi Delta Attention + 24 Gated MLA), 896 experts with 16 active and 2 shared, 1,048,576 context, MoonViT-V2 vision.
  - Thinking always on, `reasoning_effort` low/high/max (default max), "preserved thinking history".
- **Kimi K3.1 Pro**: same size; the 24 full-attention layers become Gated DSA; same effort levels — [HF K3.1 Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro).
- **Kimi K2.7 Code**: 1T/32B, 61 layers, MLA, 384 experts with 8 active, 256K context. Thinking is forced on, `preserve_thinking` cannot be disabled, and there is no instant mode — [HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code).
- **MiniMax M3**: ~428B/~23B, MiniMax Sparse Attention (MSA), 1M context, text+image+video. `thinking` = enabled/adaptive/disabled — [HF M3](https://huggingface.co/MiniMaxAI/MiniMax-M3).
- **Qwen3.8-2.4T-A95B**: 2.4T/95B, 92 layers, 512 experts, 262,144 native context (extensible to 1,010,000). Thinking is mandatory, with effort low/medium/xhigh — [AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html).
- **MiMo-V2.6-Pro**: 1.02T/42B, 70 layers (60 sliding-window with window 128, plus 10 global), 384 experts with 8 active, 1M context. Thinking toggle not stated — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL).
- **Mistral Large 4**: ~1T total, 49B active (52B including embeddings), 128 experts with 4 active, 1M context, image input. Reasoning low/medium/high, with high as default per the page — [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026). One secondary summary instead gives the active parameters as "about 49B" — [search summary](https://fourweekmba.com/ai-mistral-releases-large-4-weights-but-hosts-need-a-licence/).
- **Devstral 2**: 123B (safetensors metadata 125B), 256K context — [HF](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).

### Inferences
- For latency-sensitive tool calls in an IDE agent, DeepSeek (non-think, or effort 1–100) and MiniMax (thinking disabled) give the finest control. GLM-5.3 and Kimi can only lower effort ("low"), and every response still pays for reasoning tokens.
- All "preserved/interleaved thinking" models (Kimi K3.x/K2.7, GLM-5.3 with clear_thinking=false) require the agent harness to send `reasoning_content` back each turn. The Windows-client agent must support this.

### Gaps
- MiMo-V2.6-Pro's thinking toggle is not documented.
- Mistral Large 4's default reasoning level was stated inconsistently on the secondary page.

## 5. Weight formats, on-disk sizes, and GPU fit at ~128K context (8×H100, 8×H200, 8×B200, 4×/8× RTX PRO 6000)

### Takeaway
- **8×H200 and 8×B200** comfortably run GLM-5.3 FP8 (official vLLM configs, B200 at full 1M context) and DeepSeek V4-Pro-0813 (832 GiB; 8×H200 at full 1M context per NVIDIA Dynamo).
- **8×H100 (640 GB)** cannot hold GLM-5.3 FP8 or DeepSeek V4-Pro. It realistically means GLM-5.3-Flash FP8, DeepSeek V4-Flash, or a community INT4 GLM-5.3.
- **8×RTX PRO 6000 (768 GB)** fits GLM-5.3 NVFP4 (465 GB), if SM120 NVFP4 kernels are confirmed, but not DeepSeek V4-Pro.
- **4×RTX PRO 6000 (384 GB)** is limited to GLM-5.3-Flash NVFP4 (204 GB) or FP8, DeepSeek V4-Flash, or Devstral 2.
- **Kimi K3/K3.1 Pro** (MXFP4, 1.56 TB) needs 8×B300 or multi-node, and **Qwen3.8-2.4T** (4.89 TB BF16) fits none of the proposed configs.

### Cited Findings
- **GLM-5.3**: official FP8 repo `zai-org/GLM-5.3` and BF16 repo `zai-org/GLM-5.3-BF16`. BF16 "needs multi-node deployment" — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
  - Validated configs: 8×H200 FP8 (single node); 8×B200 FP8 + FP8 KV at full 1M context (`--max-num-seqs 32`); 8×B300 FP8; 8×B200/B300 NVFP4 (`Inferact/GLM-5.3-NVFP4`, Blackwell only) — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
  - H100 is "listed as option only; no details" — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
  - NVFP4 checkpoint is ~465 GB — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
  - NVIDIA's NVFP4 (modelopt, MoE linear layers only) was tested on B300 with TP8; it cuts memory ~1.66× vs FP8, with near-identical accuracy — [NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4).
  - A community FP8 repack "runs natively on Hopper (H100/H200) in vLLM" — [search: JANGQ-AI/GLM-5.3-FP8](https://huggingface.co/JANGQ-AI/GLM-5.3-FP8).
  - Smallest GGUF (UD-IQ1_S) is 216.7 GB — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
  - GLM-5.2 BF16 is ~1.5 TB — [morphllm](https://www.morphllm.com/glm-5-2).
- **GLM-5.3-Flash**: tensors BF16/F8_E4M3, 321B — [HF](https://huggingface.co/zai-org/GLM-5.3-Flash). NVIDIA NVFP4 build is 204.4 GB; UD-Q2_K_XL GGUF is 108.7 GB — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
- **DeepSeek V4-Pro / V4-Flash (preview)**: FP4 (MoE experts) + FP8 (most other params) mixed — [HF V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro).
  - V4-Pro preview FP8 checkpoint is ~865 GB. On 8×H200 aggregated it is capped at max_model_len 86,016 by HBM. On B200 the NVFP4 checkpoint runs on 8 GPUs with full 1M context — [NVIDIA Dynamo V4-Pro recipe](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro) (search summary of versioned pages).
- **DeepSeek V4-Pro-0813**: ~832 GiB, with MXFP4 routed experts and a required FP8 KV cache — [NVIDIA Dynamo V4-Pro-0813](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813).
  - 8×H200 aggregated reaches 1,048,576 context, and GPU KV holds ~3.1M tokens.
  - 8×GB200 (2 nodes, MNNVL) also works.
  - Speculative decoding is disabled on H200 because it "caused a large regression".
  - First load takes 15–20 min.
  - The vendor card shows a 4×GB300 example with DP4 + expert-parallel — [HF V4-Pro-0813](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro-0813).
- **DeepSeek V4.1-Flash / -1017**: tensor types BF16/F32/F8_E4M3/I8; file size not stated. FP4 is used for the KV cache (890 B/token global KV) — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). KV needs 1/4 the HBM of the previous generation — [DeepSeek news](https://api-docs.deepseek.com/news/news260910). Smallest GGUF (UD-IQ1_S) is 233.0 GB — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
- **Kimi K3 / K3.1 Pro**: MXFP4 weights / MXFP8 activations via QAT — [GitHub K3](https://github.com/MoonshotAI/Kimi-K3).
  - Total download is ~1.56 TB in 96 safetensors files — [braindetox](https://braindetox.kr/en/posts/kimi_k3_1_pro_weights_released.html); GPUwerk gives 1,561.3 GB — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
  - vLLM recipe: single-node 8×B300, TP8, 1M context, image `vllm/vllm-openai:kimi-k3` ("CUDA 13 only") — [recipes.vllm.ai Kimi-K3](https://recipes.vllm.ai/moonshotai/Kimi-K3.md).
  - The Dynamo listing shows 32×H200 (TP8×PP4) for one replica — [NVIDIA Dynamo Kimi-K3](https://docs.nvidia.com/dynamo/latest/recipes/kimi-k3).
  - Moonshot recommends supernode configurations of 64+ accelerators — [Quartz search summary](https://qz.com/moonshot-ai-kimi-k3-open-weights-download-072726).
- **Kimi K2.7 Code**: uses "the same native int4 quantization method" as K2-Thinking; tensors BF16/F32/I32 — [HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code).
- **MiniMax M3**: MXFP8 checkpoint is 451.5 GB, KV 61,440 B/token — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights).
- **MiniMax M3.1-Flash**: NVFP4 routed experts with MXFP8 shared experts, 252.4 GB (250.1 GB in vLLM accounting), KV 34,560 B/token; vLLM ran 76 concurrent 256K sequences on 4×B300 — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights).
- **Qwen3.8-2.4T**: BF16 4.89 TB (213 shards); official FP8 (block-128); Q8_0 GGUF 2.6 TB; UD-IQ1_S 508 GB — [AI Bacon](https://aibacon.net/posts/qwen3-8-2-4t-a95b-open-weights-custom-license-not-apache.html).
- **MiMo-V2.6-Pro**: FP8 tagged (F8_E4M3) — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL).
  - The vLLM example uses TP8; the SGLang example uses 2 nodes with TP16/DP2/EP16 — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL).
  - "Smallest practical build" is 566.0 GB (format unspecified) — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).
- **Mistral Large 4**: full checkpoint plus an official `-NVFP4` repo (Blackwell). The page estimates ~2 TB at 16-bit; the example uses TP8 — [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026).
- **Devstral 2**: FP8 (F8_E4M3) instruct weights; vLLM example with TP8 — [HF](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).

### Inferences
Fit matrix (my estimates). Weight sizes come from the cited findings where available; "≈" marks values computed as params × bytes per param. "Fit" means weights plus at least ~100 GB left for a 128K-context KV cache and batching across 8 GPUs.

| Model / format | Weights | 8×H100 (640) | 8×H200 (1128) | 8×B200 (1440) | 4×RTX PRO 6000 (384) | 8×RTX PRO 6000 (768) |
|---|---|---|---|---|---|---|
| GLM-5.3 FP8 (official) | ≈760–800 GB | No | Yes (official) | Yes, 1M ctx (official) | No | No |
| GLM-5.3 NVFP4 | 465 GB | No (NVFP4 needs Blackwell) | n/a | Yes (official recipe) | No | Probably (SM120 kernel support unverified) |
| GLM-5.3 INT4 AWQ/GPTQ (community) | ≈400–430 GB | Likely | Yes | Yes | No | Likely |
| GLM-5.3-Flash FP8 / NVFP4 | ≈330 GB / 204 GB | Yes / n/a | Yes | Yes | Tight (FP8) / Yes (NVFP4) | Yes |
| DeepSeek V4-Pro-0813 | 832 GiB ≈ 893 GB | No | Yes, 1M ctx (Dynamo) | Yes | No | No |
| DeepSeek V4-Flash-0731 (FP4+FP8) | ≈150–170 GB (unverified) | Yes | Yes | Yes | Yes | Yes |
| DeepSeek V4.1-Flash-1017 (FP8 + Engram) | unknown (≈763B params, FP8 tagged) | Uncertain | Likely | Yes | Only with Engram/CPU offload (unverified) | Uncertain |
| Kimi K3 / K3.1 Pro (MXFP4) | 1.56 TB | No | No (needs 32×H200 per Dynamo) | No (1.44 TB < 1.56 TB) | No | No |
| Kimi K2.7 Code (INT4) | ≈595 GB (unverified) | No/marginal | Yes | Yes | No | Tight |
| MiniMax M3 MXFP8 / M3.1-Flash NVFP4 | 451.5 / 252.4 GB | Yes (M3 FP8) | Yes | Yes | M3.1 NVFP4 only | Yes |
| Qwen3.8-2.4T FP8 | ≈2.45 TB | No | No | No | No | No |
| MiMo-V2.6-Pro FP8 | ≈1.02 TB | No | Tight (little KV) | Yes | No | No |
| Mistral Large 4 NVFP4 | ≈0.55 TB | No | n/a | Yes | No | Possibly |
| Devstral 2 123B FP8 | ≈125 GB | Yes | Yes | Yes | Yes | Yes |

- KV cache at 128K is small for these sparse/compressed-attention models:
  - DeepSeek V4.1-Flash: 890 B/token × 131K ≈ 0.12 GB per sequence.
  - MiniMax M3.1-Flash: 34,560 B/token × 131K ≈ 4.5 GB per sequence.
  - The binding constraint is weights, not KV. The exception is high concurrency on 8×H100.
- RTX PRO 6000 has no NVLink, so tensor-parallel decode over PCIe on 8 GPUs will be noticeably slower than HGX. Expert parallelism plus pipeline parallelism may be preferable. None of the official recipes cover RTX PRO 6000.
- Air-gapped operations:
  - Pin exact container images with required features: vLLM ≥0.29.0 including PR #62424 for GLM-5.3 ([vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md)); CUDA 13-only image for Kimi K3.
  - Mirror tokenizers and encoders. DeepSeek ships the Python `encoding` folder and the `deepseek-recipe` Rust library.
  - Mirror DSpark/MTP drafter weights.

### Gaps
- Exact on-disk sizes of the GLM-5.3 FP8, DeepSeek V4-Flash-0731 and V4.1-Flash(-1017), and MiMo FP8 checkpoints were not verified.
- Whether DeepSeek V4.1's Engram memory (196B) can be offloaded to host RAM in vLLM/SGLang was not verified.
- No official community AWQ/GPTQ INT4 releases for GLM-5.3 or DeepSeek V4 were verified; only NVFP4/FP8/GGUF repacks were seen.
- NVFP4/MXFP4 kernel support on RTX PRO 6000 (SM120) in vLLM/SGLang was not verified. All official NVFP4 validation is on B200/B300 (SM100/SM103).
- No measured 128K-context throughput numbers were found for any proposed config except DeepSeek V4-Pro-0813 on 8×H200: 69.45 tok/s/GPU at 8 concurrency, 403 ms TTFT p50 at 64K input — [Dynamo](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813).

## 6. Chat template and tool-call format peculiarities (parsers)

### Takeaway
GLM uses its own XML-like tool-call format: parser `glm47` in vLLM, reasoning parser `glm47` (vLLM) or `glm45` (SGLang). DeepSeek V4/V4.1 ships no Jinja chat template and uses the "DSML" special-token XML format, which needs DeepSeek's encoding code or the engines' built-in parser. Kimi K3.x requires full assistant messages (with `reasoning_content` and `tool_calls`) to be echoed back. MiMo uses a `mimo` parser and Mistral a `mistral` parser.

### Cited Findings
- **GLM-5.3 (vLLM)**: `--tokenizer-mode glm5_next --tool-call-parser glm47 --enable-auto-tool-choice --reasoning-parser glm47`, with `VLLM_USE_RUST_FRONTEND=1`. Older builds don't recognize `glm5_next` — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
- **GLM-5.3 (SGLang, NVIDIA)**: `--tool-call-parser glm47 --reasoning-parser glm45` — [NVIDIA GLM-5.3-NVFP4](https://huggingface.co/nvidia/GLM-5.3-NVFP4).
- **DeepSeek V4/V4.1**: "This release does not include a Jinja-format chat template". Use `encoding/encoding.py` (`encode_messages`, `parse_message_from_completion_text`) or the `deepseek-recipe` Rust library for Messages, Chat Completions and Responses API formats — [HF V4.1-Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash); [HF V4-Pro](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro).
- **DeepSeek V4 DSML format**: the opener is `<｜DSML｜tool_calls>` with `<｜DSML｜invoke ...>` blocks and `</parameter>` terminators — [vLLM PR #55954](https://github.com/vllm-project/vllm/pull/55954); [vLLM issue #52846](https://github.com/vllm-project/vllm/issues/52846).
- **Kimi K3 / K3.1**: "pass back the complete assistant message, including `reasoning_content` and `tool_calls`" — [HF K3.1 Pro](https://huggingface.co/moonshotai/Kimi-K3.1-Pro); [GitHub K3](https://github.com/MoonshotAI/Kimi-K3).
  - Tool-call IDs are message-scoped and repeat across turns; vLLM is unaffected — [vLLM issue #50295](https://github.com/vllm-project/vllm/issues/50295).
- **Kimi K2.7 Code**: interleaved thinking and multi-step tool calls follow the K2-Thinking design. Requires transformers ≥4.57.1, <5.0.0 — [HF K2.7 Code](https://huggingface.co/moonshotai/Kimi-K2.7-Code).
- **MiMo-V2.6-Pro**: `--reasoning-parser mimo --tool-call-parser mimo --enable-auto-tool-choice` — [HF MiMo](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Pro-RL).
- **Mistral Large 4**: `--tool-call-parser mistral --reasoning-parser mistral --enable-auto-tool-choice`, image `vllm/vllm-openai:mistral-large-4` — [DevelopersDigest](https://www.developersdigest.tech/blog/mistral-large-4-weights-huggingface-vllm-license-2026).
- **Devstral 2**: `--tool-call-parser mistral`, `mistral_common >= 1.8.6` — [HF Devstral 2](https://huggingface.co/mistralai/Devstral-2-123B-Instruct-2512).
- **MiniMax M3**: the card names no parser or format — [HF M3](https://huggingface.co/MiniMaxAI/MiniMax-M3).

### Inferences
- In an air-gapped deployment the parser lives in the serving engine. The pinned vLLM/SGLang build therefore fixes tool-call correctness until the next manual update, so pick a build after the bug fixes listed in Q7.
- Kimi, GLM and DeepSeek all need reasoning content round-tripped. Verify that the Windows-side agent harness (Claude-Code-like, OpenCode, Cline, etc.) preserves `reasoning_content` over the OpenAI-compatible API.

### Gaps
- The exact GLM tool-call XML grammar (`<tool_call>` / `<arg_key>` / `<arg_value>` in GLM-4.5+) is background knowledge and was not verified on the GLM-5.3 template in this session.
- MiniMax M3's tool-call format and parser name are not documented on the card.

## 7. Known weaknesses and stability issues reported by self-hosters

### Takeaway
The main self-hosting risks are tool-call parser bugs in vLLM:
- DeepSeek DSML: missing opener at long context, malformed or truncated blocks, O(n²) non-streaming parse, buffered long string args.
- GLM-5.x: truncated calls reported as `finish_reason: tool_calls`; structured-output `required` tool calls lost.
- DeepSeek V4-Flash: reasoning loops during tool calling.

Most were fixed or patched by later vLLM releases, so the pinned engine version matters a lot. Quantization sensitivity appears low for official NVFP4 GLM-5.3. MiniMax M3.1-Flash has a very high measured hallucination rate.

### Cited Findings
- **DeepSeek V4.1 tool parser**: "drops malformed DSML blocks and emits invalid/empty args on truncation" — [vLLM #62051](https://github.com/vllm-project/vllm/issues/62051).
- **DeepSeek V4**: at long context the model intermittently omits the `<｜DSML｜tool_calls>` opener while still emitting `<｜DSML｜invoke>`. A fix PR parses calls without the wrapper — [vLLM PR #55954](https://github.com/vllm-project/vllm/pull/55954).
- **DeepSeek V4**: long string tool arguments are buffered until `</parameter>` and not streamed — [vLLM #52846](https://github.com/vllm-project/vllm/issues/52846).
- **DeepSeek DSML non-streaming parse()** re-converts arguments per chunk (O(n²)), "blocking the API server event loop for minutes" — [vLLM #67988](https://github.com/vllm-project/vllm/issues/67988).
- **DeepSeek-V4-Flash-0731**: users report "reasoning loops especially during tool calling". One user fixed it on vLLM 0.26 with a patched PR (50843) and saw no more garbage tokens, though the cause is uncertain — [HF discussion #39](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-0731/discussions/39).
- **DeepSeek-V4-Flash-Vision-Exp** under SGLang/vLLM: "Tool call Error: invalid arguments: missing required property" — [HF discussion #13](https://huggingface.co/deepseek-ai/DeepSeek-V4-Flash-Vision-Exp/discussions/13).
- **DeepSeek V4-Pro-0813 operations**: speculative decoding regressed on H200; a small `max_tokens` can leave `content` empty because reasoning consumes the budget; TTFT at 1M context is minutes — [Dynamo recipe](https://docs.nvidia.com/dynamo/latest/recipes/deepseek-v4-pro-0813).
- **GLM-4.7/5.x**: structured output skips the `<tool_call>` that implicitly ends reasoning, so `required`/named tool calls are lost — [vLLM #59608](https://github.com/vllm-project/vllm/issues/59608).
- **GLM-5.3**: when output is truncated mid-call, the parser emits an empty or partial call with `finish_reason: "tool_calls"` instead of `length`. Separately, with GLM-5.3-Flash under `glm45`/`glm47` parsers, quoted marker text in plain output can become a spurious tool call — [vLLM #64326](https://github.com/vllm-project/vllm/issues/64326) (search summary; issue status not verified).
- **GLM-5.3**: synthetic benchmarks under-report speed because MTP acceptance is often low. FP8 performance requires DeepGEMM — [vLLM recipe](https://recipes.vllm.ai/zai-org/GLM-5.3.md).
- **GLM-5.3 NVFP4 vs FP8**: accuracy is equal or slightly better on 8 benchmarks (e.g., TB 2.1 86.80 vs 85.67), suggesting low quantization sensitivity for the official NVIDIA NVFP4 build — [NVIDIA](https://huggingface.co/nvidia/GLM-5.3-NVFP4).
- **MiniMax M3.1-Flash**: AA-Omniscience shows a 93% hallucination rate, ~180M output tokens consumed on the Intelligence Index (verbose), and "third-party quantizations may differ" per its card — [OrcaRouter](https://www.orcarouter.ai/blog/minimax-m3-1-flash-open-weights).
- **Kimi K3**: the only parser issue found is tool-call ID scoping, which does not affect vLLM — [vLLM #50295](https://github.com/vllm-project/vllm/issues/50295).
- **AA vs vendor gap**: vendor-reported numbers differ from AA's runs by up to ~12 points — [GPUwerk](https://gpuwerk.com/blog/best-open-weight-coding-models/).

### Inferences
- DeepSeek has the longest list of tool-call parsing problems (DSML). As a backup it is viable only on a recent vLLM/SGLang build that includes the DSML fixes, and with streaming enabled to avoid the O(n²) non-streaming path.
- GLM's main risk is truncation handling. Set a generous `max_tokens` (reasoning at effort "max" is long), and make the client treat empty tool calls as errors.
- Because the system will never be updated online, run a burn-in of the exact image, model revision and agent harness on in-house C++ tasks before the air-gap. Record parser and version pins.

### Gaps
- Fix status (merged/released version) of the vLLM issues above was not verified.
- No r/LocalLLaMA reports were retrieved for GLM-5.3, K3.1 or MiMo-V2.6 (looping, language mixing, quantization), because of the tool budget.
- No quantization-sensitivity data for DeepSeek V4.x or Kimi INT4/MXFP4 under further community quantization (GGUF Q4_K_M) was found.
- MiMo-V2.6-Pro and Mistral Large 4 self-hosting issue reports were not searched.
