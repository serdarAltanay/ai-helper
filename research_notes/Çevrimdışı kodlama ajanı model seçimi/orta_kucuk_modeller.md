# Mid-size and small open-weight coding LLMs (≤~150B total, 1–2 GPUs) for chat, fast sub-tasks, IDE autocomplete and emergency fallback (as of 2 Dec 2026)

Scope note: the research date is 2026-12-02. Unless a line says otherwise, the vendor measured the number. Most vendor tables use their own agent scaffolds, so numbers from different vendors are **not** directly comparable. The biggest trap is SWE-bench Verified vs Pro vs Multilingual, plus harness differences (OpenHands, Claude Code, internal bash+edit scaffold, Terminus-2). Several 2026 vendors (Qwen3.8, Nemotron 3.5) have stopped reporting SWE-bench Verified and report SWE-bench Pro / Terminal-Bench 2.1 / DeepSWE instead.

## Q1. Which models exist with open weights, and how do they score (SWE-bench Verified/Pro, Terminal-Bench, Aider, LiveCodeBench, BFCL/tau)? Who measured?

### Takeaway
On vendor-reported numbers, the Qwen dense 27B line leads the ≤150B tier by a wide margin. Qwen3.6-27B (Apr 2026) reports SWE-bench Verified 77.2 and Terminal-Bench 2.0 59.3. Qwen3.8-27B (Aug 2026) reports SWE-bench Pro 61.7, Terminal-Bench 2.1 73.0 and LiveCodeBench v6 90.3. The 3B-active MoEs are close behind: Qwen3.6-35B-A3B scores 73.4 and Qwen3-Coder-Next 70.6 on SWE-bench Verified. Devstral Small 2 (68.0), gpt-oss-120b (62.4), GLM-4.7-Flash (59.2) and Nemotron 3.5 Lightning (~52) trail. No OpenAI gpt-oss successor exists. Aider Polyglot, MultiPL-E C++ and BFCL are essentially no longer reported for 2026 models.

### Cited Findings

**Qwen3.6-35B-A3B (Alibaba Qwen, Apr 2026, Apache-2.0)**
- Vendor table: SWE-bench Verified 73.4, SWE-bench Multilingual 67.2, SWE-bench Pro 49.5, Terminal-Bench 2.0 51.5, LiveCodeBench v6 80.4, TAU3-Bench 67.2, MCPMark 37.0, MCP-Atlas 62.8, Tool Decathlon 26.9, NL2Repo 29.4 — [HF Qwen/Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B)
- The same table, measured by Qwen, puts the older dense Qwen3.5-27B ahead on SWE-bench Verified (75.0) and SWE-bench Pro (51.2). It also lists Gemma4-31B at SWE-V 52.0 / TB2.0 42.9 and Gemma4-26B-A4B at SWE-V 17.4 / TB2.0 34.2. These Gemma numbers come from Qwen's scaffold, not Google. — [HF Qwen/Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B)
- Harness: SWE-bench used an internal scaffold (bash + file-edit tools) at temp 1.0, top_p 0.95, 200K context. Terminal-Bench 2.0 used Harbor/Terminus-2 with a 3h timeout, averaged over 5 runs. — [HF Qwen/Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)
- Artificial Analysis "small open models (4B–40B)" page, Progress Index v1: Qwen3.6 35B A3B (Reasoning) = 260. The leaders are Inkling 2 Mini at 300, Nanbeige4.3-33B at 299 and Qwen3.8 27B (xhigh) at 298. Page is undated. — [Artificial Analysis small models](https://artificialanalysis.ai/models/open-source/small)

**Qwen3.6-27B (dense, Apr 2026, Apache-2.0)**
- Vendor table: SWE-bench Verified 77.2, SWE-bench Pro 53.5, SWE-bench Multilingual 71.3, Terminal-Bench 2.0 59.3, SkillsBench 48.2, NL2Repo 36.2, LiveCodeBench v6 83.9, GPQA-D 87.8. In the same table, Claude 4.5 Opus scores SWE-V 80.9 / TB2.0 59.3 and Qwen3.5-397B-A17B scores 76.2 / 52.5. — [HF Qwen/Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)

**Qwen3.8-27B (dense, Aug 2026, Apache-2.0) — the newest strong small model**
- Vendor table (Claude Code harness for SWE-type benchmarks, temp 1.0, 256K ctx): Terminal-Bench 2.1 (Terminus) 73.0 vs 63.4 for Qwen3.6-27B. SWE-bench Pro 61.7 vs 53.5. NL2Repo 42.3. DeepSWE 1.1 42.2. LiveCodeBench v6 90.3. IFBench 79.5. Comparison columns: Qwen3.7-Plus, Muse Glimmer-30B, and "Opus4.6 Max" at TB2.1 78.2 / SWE-Pro 53.4. SWE-bench Verified, BFCL and tau2 are **not reported**. — [HF Qwen/Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B)
- SWE-bench Multilingual 73.8 for Qwen3.8-27B (from the Flash-Next card's comparison column) — [HF Qwen/Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next)
- Release: README lists Qwen3.8-27B on 2026-08-14 and Qwen3.8-2.4T-A95B on 2026-08-12 — [QwenLM/Qwen3.8 README](https://raw.githubusercontent.com/QwenLM/Qwen3.8/main/README.md)
- Artificial Analysis Intelligence Index v5: Qwen3.8 27B (xhigh) = 20, tied with Nanbeige4.3-33B. AA says Claude Haiku 5.5 at 36 beats every open-weights model. — [AA Inkling 2 article / index notes](https://artificialanalysis.ai/articles/thinking-machines-releases-inkling-2-small-highest-scoring-open-weights-model-outside-of-chinia-upon-weights-release-it); [Cybernews on AA v5](https://cybernews.com/ai-news/artificial-analysis-leaderboard-update-open-weight-ai-ranking-hit/)

**Qwen3.8-Flash-Next (Aug 2026; Qwen Community License — see Q2; ~180B total so slightly over the tier)**
- Vendor table: SWE-bench Pro 62.5, SWE-bench Multilingual 81.0, DeepSWE 1.1 58.7, NL2Repo 48.1, LiveCodeBench v6 91.9. SWE-V and Terminal-Bench are not reported. — [HF Qwen/Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next)

**Qwen3-Coder-Next (80B-A3B, released ~2026-02-03, Apache-2.0, non-thinking coder)**
- Model card: SWE-bench Verified 70.6, SWE-bench Pro 44.3, SWE-bench Multilingual 64.3, Terminal-Bench 2.0 36.2. The asterisks and scaffold are not explained on the card. — [HF Qwen/Qwen3-Coder-Next](https://huggingface.co/Qwen/Qwen3-Coder-Next)
- CONFLICTS: secondary coverage says 70.6 was measured with SWE-Agent and lists Multilingual as 62.8. Together AI lists 74.2% SWE-V "w/ SWE-Agent". — [Together AI model page](https://together.ai/models/qwen3-coder-next); tech report [arXiv 2603.00729](https://arxiv.org/abs/2603.00729)

**Qwen3-Coder-30B-A3B-Instruct (2025, Apache-2.0)** — the model card has no benchmark numbers and refers readers to the blog. — [HF Qwen/Qwen3-Coder-30B-A3B-Instruct](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct)

**OpenAI gpt-oss-120b / gpt-oss-20b (5 Aug 2025, Apache-2.0)**
- Published figures: SWE-bench Verified 62.4 (120b) / 60.7 (20b) at high reasoning; Aider Polyglot 44.4 / 34.2. The source is NVIDIA's reproduction of OpenAI's table. I did not verify these directly in OpenAI's PDF. — [NVIDIA NIM gpt-oss-120b](https://docs.api.nvidia.com/nim/reference/openai-gpt-oss-120b); [OpenAI model card PDF](https://cdn.openai.com/pdf/419b6906-9da6-406c-a19d-1bb078ac7637/oai_gpt-oss_model_card.pdf)
- OpenAI's launch blog gives only qualitative claims: 120b reaches "near-parity" with o4-mini and 20b is similar to o3-mini. — [OpenAI: Introducing gpt-oss](https://openai.com/index/introducing-gpt-oss/)
- **No successor found.** Secondary sources through Nov 2026 report only gpt-oss-safeguard (Oct 2025, a policy classifier) as a follow-up. One outlier claims "gpt-oss-8b / 20b-a3b / 120b-a12b on 9 Jun 2026", which contradicts all other sources and should be treated as unreliable. — [aiera.blog](https://aiera.blog/openai-open-weight-model-release-date/); [presenc.ai tracker](https://presenc.ai/research/gpt-oss-adoption-tracker-2026)
- On a third-party table, Nemotron 3 Super's model card shows GPT-OSS-120B at 41.9 on SWE-Bench (OpenHands). That is much lower than OpenAI's 62.4, which shows how much harness matters. — [NVIDIA NIM Nemotron 3 Super](https://docs.api.nvidia.com/nim/reference/nvidia-nemotron-3-super-120b-a12b)

**Mistral Devstral Small 2 (24B dense) / Devstral 2 (123B dense) — 9 Dec 2025**
- Devstral Small 2 scores 68.0% on SWE-bench Verified, 55.7% on SWE-bench Multilingual and 22.5% on Terminal-Bench 2. Devstral 2 scores 72.2% / 61.3% / 32.6%. — [HF Devstral-Small-2-24B-Instruct-2512](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512); [Mistral announcement](https://mistral.ai/news/devstral-2-vibe-cli/)
- Mistral's human eval (via Cline): Devstral 2 vs DeepSeek V3.2 = 42.8% win / 28.6% loss. Claude Sonnet 4.5 was "significantly preferred" over Devstral 2. — [Mistral announcement](https://mistral.ai/news/devstral-2-vibe-cli/)
- **Mistral Small 4** (119B MoE, 6B active, 16 Mar 2026, Apache-2.0) "consolidates" Magistral, Devstral and Pixtral into one model. Mistral reports only LiveCodeBench, claiming it beats GPT-OSS-120B while producing 20% less output. No SWE-bench or Terminal-Bench numbers are published. — [Mistral Small 4](https://mistral.ai/news/mistral-small-4/). VentureBeat says Qwen3.5-122B and Qwen3-Next-80B beat it on LiveCodeBench. — [VentureBeat](https://venturebeat.com/technology/mistrals-small-4-consolidates-reasoning-vision-and-coding-into-one-model-at)

**Z.ai GLM**
- GLM-4.7-Flash (30B-A3B, ~Jan 19–20 2026, MIT): SWE-bench Verified 59.2, τ²-Bench 79.5, BrowseComp 42.8, LCB v6 64.0, AIME25 91.6. Z.ai's comparison columns: Qwen3-30B-A3B-Thinking-2507 at SWE-V 22.0 and GPT-OSS-20B at SWE-V 34.0. — [HF zai-org/GLM-4.7-Flash](https://huggingface.co/zai-org/GLM-4.7-Flash); release date [llm-stats](https://llm-stats.com/models/glm-4.7-flash)
- GLM-5.3-Flash (Aug 2026, MIT) is **320B total / 18B active**, so it is OUT of the ≤150B tier. Its FP8 weights are ~306 GiB. DataCamp reports Terminal-Bench 2.1 84.3 and DeepSWE 63.4, which I could not verify. Context is given as 1M by one source and 256K by another (conflict). — [Featherless](https://featherless.ai/blog/glm-5-3-flash-is-live-on-featherless); [RITS summary](https://rits.shanghai.nyu.edu/ai/glm-5-3-flash-320b-multimodal-moe/); [DataCamp](https://www.datacamp.com/blog/glm-5-3-flash)
- I found no evidence that a "GLM-5 Air" or "GLM-5.x-Air" in this size class exists (search only).

**NVIDIA Nemotron**
- Nemotron 3.5 Lightning (30B-A3B, HF 11 Aug 2026), NVIDIA NeMo harness, BF16 / NVFP4: SWE-bench Verified 51.56 / 52.80, SWE-bench Multilingual 39.33 / 36.47, Terminal-Bench 2.1 24.58 / 23.46, IFBench 71.88 / 72.88, τ³-bench (Banking) 9.28 / 9.48. — [HF NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4)
- Nemotron 3.5 Super (120B-A12B, multimodal, page dated 14 Oct 2026): SWE-bench Pro 51.78%. Terminal-Bench 2.1 goes from 62.7% to 71.9% with parallel agents plus self-verification. DeepSWE pass@1 is 10.4% after agentic mid-training. — [NVIDIA research page](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/)
- The tech report reportedly says SWE-bench Verified under the Codex harness rose from 48.4% to 61.8%. This came from a search snippet and I did not verify it. — [Nemotron 3.5 tech report PDF](https://research.nvidia.com/labs/nemotron/files/NVIDIA-Nemotron-3.5-Super-and-Lightning-Technical-Report.pdf)
- Nemotron 3 Super (120B-A12B, Mar 2026): SWE-Bench 60.47% (OpenHands), 59.20% (OpenCode) and 53.73% (Codex). Same model, different harness: about 7 points of spread. — [NVIDIA cookbook](https://docs.nvidia.com/nemotron/0.1.0/usage-cookbook/Nemotron-3-Super/OpenScaffoldingResources/README.html); [NIM card](https://docs.api.nvidia.com/nim/reference/nvidia-nemotron-3-super-120b-a12b)

**Google Gemma 4 (2026, Apache-2.0)**
- Google model card: LiveCodeBench v6 80.0% (31B), 77.1% (26B A4B), 72.0% (12B). Codeforces ELO 2150 / 1718 / 1659. Tau2 (avg of 3) 76.9% / 68.2% / 69.0%. Google does not report SWE-bench, Terminal-Bench or BFCL. — [Gemma 4 model card](https://gemma.ai/models/gemma-4/model-card/)
- Qwen-measured SWE-V numbers (Gemma4-31B 52.0, 26B-A4B 17.4) appear above. They suggest Gemma 4 is much weaker as an agentic SWE model than as a chat or reasoning model. — [HF Qwen/Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B)

**Other 2026 small/mid open models found**
- Poolside **Laguna XS 2.1**: 33B total / 3B active, 256K context, OpenMDW-1.1, released ~2 Jul 2026, weights in BF16 / FP8 / NVFP4 / INT4. — [Poolside blog](https://poolside.ai/blog/introducing-laguna-xs-2-1); [NVIDIA NIM](https://docs.api.nvidia.com/nim/reference/poolside-laguna-xs-2-1)
- Poolside **Laguna S 2.1**: reported as a 118B open-weight coding model (Aug 2026). I did not verify its specs or benchmarks. — [TheNextWeb](https://thenextweb.com/news/poolside-laguna-s-2-1-open-weight-coding-model); [HPCwire](https://hpcwire.com/aiwire/2026/08/24/poolside-launches-laguna-s-2-1-open-weight-coding-model)
- Thinking Machines **Inkling 2 Mini** ("open weights looped transformer"): AA Intelligence Index 20; 26B total / 5.4B active, 1M context per AA. License not confirmed. Inkling 2 Small is 594B, so out of tier, and launched proprietary with an Apache-2.0 weights release "planned (date unconfirmed)". — [AA article](https://artificialanalysis.ai/articles/thinking-machines-releases-inkling-2-small-highest-scoring-open-weights-model-outside-of-chinia-upon-weights-release-it); [AA small models](https://artificialanalysis.ai/models/open-source/small)
- **Nanbeige4.3-33B** (dense, 524K context): AA Index 20 (= Qwen3.8 27B xhigh). License not checked. — [AA small models](https://artificialanalysis.ai/models/open-source/small)
- Also on the AA small page but not researched further: K2 Horizon 32B / MoVA 36B-A4B (IFM), Muse Glimmer 30B (Meta, 131K) and G9v3-39A5B. — [AA small models](https://artificialanalysis.ai/models/open-source/small)
- IBM **Granite 4.1** (Apache-2.0): dense 3B / 8B / 30B. IBM claims the 8B matches the Granite 4.0 32B MoE. — [IBM Research blog](https://research.ibm.com/blog/granite-4-1-ai-foundation-models). An IBM Granite page shows a table labelled "granite-4.2" with SWE-bench Verified 47.67 (8B) and 57.00 (30B). It is unclear whether this is a 4.1 or 4.2 result (unverified). — [IBM Granite](https://www.ibm.com/granite)
- ByteDance **Seed-OSS-36B-Instruct** (Apache-2.0): SWE-bench Verified 56 (OpenHands), 47 (AgentLess 4×10), self-reported (2025). — [GitHub ByteDance-Seed/seed-oss](https://github.com/ByteDance-Seed/seed-oss)
- ByteDance Seed-Coder-8B (2025) has a FIM training format in its paper. Its license and FIM scores were not confirmed. — [arXiv 2506.03524](https://arxiv.org/abs/2506.03524)
- Microsoft **Phi**: I found no Phi-5 or 2026 Phi release. The latest found was Phi-4 / Phi-4-reasoning (2025, MIT). — [The Decoder: Phi-4 MIT](https://the-decoder.com/microsoft-releases-full-phi-4-model-with-weights-under-mit-license/)

### Inferences
- For an embedded-C++ team, Qwen3.8-27B and Qwen3.6-27B look like the strongest models that fit on one GPU, with all the caveats of self-reported numbers. Qwen3.8-27B was not measured on SWE-bench Verified, so it cannot be compared directly with Devstral, gpt-oss or GLM. Use SWE-bench Pro / Multilingual / LiveCodeBench as the bridge: 3.8-27B > 3.6-27B on every shared metric.
- Gemma 4's Apache-2.0 license makes it eligible, but Qwen's own measurements of its agentic SWE ability are weak. It fits better as a chat/vision or fast model than as an agent fallback. Its SWE numbers come from a competitor's scaffold, so verify them locally.
- Harness spread is large: Nemotron 3 Super varies by 7 points across OpenHands, OpenCode and Codex, and gpt-oss-120b scores 41.9 on NVIDIA's table vs 62.4 on OpenAI's. Run an in-house C/C++ eval with the actual agent harness before choosing.
- For "different family" diversity in the emergency tier, the realistic non-Qwen candidates are:
  - gpt-oss-120b/20b (OpenAI, Apache)
  - Devstral Small 2 (Mistral, Apache)
  - GLM-4.7-Flash (Z.ai, MIT)
  - Nemotron 3.5 Lightning/Super (NVIDIA, OpenMDW)
  - Laguna XS 2.1 (Poolside, OpenMDW)
  - Gemma 4 (Google, Apache)

### Gaps
- **Aider Polyglot:** only gpt-oss has a figure (44.4 / 34.2, third-party reproduction). I found no 2026 Aider Polyglot results for Qwen3.6/3.8, Devstral 2, GLM-4.7-Flash, Nemotron 3.5 or Gemma 4; vendors have stopped reporting it.
- **MultiPL-E C++:** no vendor in this tier reports it for 2026 models. C++-specific evidence must come from an in-house eval.
- **BFCL:** not reported on any of the model cards fetched. Tau2 is reported only by Gemma 4 and GLM-4.7-Flash. Qwen reports TAU3 and Nemotron reports τ³-Banking.
- **Independent replications:** I found no independent SWE-bench replication for Qwen3.8-27B, Qwen3.6-27B, Nemotron 3.5 Lightning (DataCamp says none existed when it wrote) or Laguna XS 2.1.
- **Other gaps:** Laguna S 2.1 specs, Inkling 2 Mini license, Nanbeige4.3 license, and Qwen3.8-27B's Artificial Analysis Coding Index were not retrieved.

## Q2. License and key restrictions per model

### Takeaway
Most strong candidates are Apache-2.0: all Qwen3.6, Qwen3.8-27B, Qwen3-Coder-30B/Next, gpt-oss, Devstral Small 2, Mistral Small 4, Gemma 4, Granite 4.1 and Seed-OSS. GLM-4.7-Flash and GLM-5.3-Flash are MIT. The exceptions:
- **Devstral 2 (123B):** "modified MIT" with a revenue cap.
- **Qwen3.8-Flash-Next:** Qwen Community License 1.0 (custom; reported MaaS / "AI Work Assistant" clause).
- **Qwen3.8-2.4T:** custom license.
- **Nemotron 3.5 family and Laguna XS 2.1:** OpenMDW-1.1, a Linux Foundation permissive model license that was submitted to OSI in Aug 2026 with no decision found.
- **Codestral:** non-production / commercial license, so not FOSS.

### Cited Findings
- Qwen3.6-35B-A3B: apache-2.0 — [HF](https://huggingface.co/Qwen/Qwen3.6-35B-A3B). Qwen3.6-27B: apache-2.0 — [HF](https://huggingface.co/Qwen/Qwen3.6-27B)
- Qwen3.8-27B: apache-2.0 — [HF](https://huggingface.co/Qwen/Qwen3.8-27B). eWeek reports "Qwen3.8-27B under Apache 2.0 as Max model adds licensing limits". — [eWeek](https://www.eweek.com/news/alibaba-qwen3-8-27b-license-apac-china/)
- Qwen3.8-2.4T-A95B open weights ship under a custom licence, not Apache. — [RITS summary](https://rits.shanghai.nyu.edu/ai/qwen3-8-2-4t-a95b-alibaba-open-weights-its-max-tier-flagship/)
- Qwen3.8-Flash-Next: license field "qwen-community-1.0". — [HF](https://huggingface.co/Qwen/Qwen3.8-Flash-Next)
  - Commentary says organizations running "Model as a Service" or "AI Work Assistant" products on the weights need a separate arrangement. This is secondary and I did not verify it against the license text. — [TheNextWeb](https://thenextweb.com/news/qwen38-flash-next-qwen4-architecture-open-licence-ai-act)
  - NVIDIA's NVFP4 re-quant is additionally under the NVIDIA Open Model License. — [HF nvidia/Qwen3.8-Flash-Next-NVFP4](https://huggingface.co/nvidia/Qwen3.8-Flash-Next-NVFP4)
- Qwen3-Coder-Next: apache-2.0 — [HF](https://huggingface.co/Qwen/Qwen3-Coder-Next). Qwen3-Coder-30B-A3B: apache-2.0 — [HF](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct)
- gpt-oss-120b/20b: Apache 2.0, described on HF as permissive with "no copyleft restrictions". — [HF openai/gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b); [OpenAI blog](https://openai.com/index/introducing-gpt-oss/)
- Devstral Small 2: Apache 2.0 — [HF](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512). Devstral 2 (123B): "modified MIT" — [Mistral](https://mistral.ai/news/devstral-2-vibe-cli/)
  - VentureBeat quotes the license as barring use by companies with more than $20M monthly consolidated revenue. Mistral's announcement page did not show this term to me. — [VentureBeat](https://venturebeat.com/ai/mistral-launches-powerful-devstral-2-coding-model-including-open-source)
- Mistral Small 4 (119B-A6B): Apache 2.0 — [Mistral](https://mistral.ai/news/mistral-small-4/)
- GLM-4.7-Flash: MIT — [HF](https://huggingface.co/zai-org/GLM-4.7-Flash). GLM-5.3-Flash: MIT — [Featherless](https://featherless.ai/blog/glm-5-3-flash-is-live-on-featherless)
- **Gemma 4: Apache 2.0.** This is a change from Gemma 3's custom "Gemma Terms of Use", so the brief's assumption that "Gemma license is not OSI" no longer holds for Gemma 4. — [Gemma 4 model card](https://gemma.ai/models/gemma-4/model-card/); [Google blog](https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/)
- Nemotron 3.5 Lightning: OpenMDW License Agreement v1.1, "ready for commercial use". — [HF](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4)
- Nemotron 3.5 Super: an Ollama listing carries the OpenMDW-1.1 text. I found no primary HF card to confirm it. — [Ollama blob](https://ollama.com/library/nemotron-3.5-super:120b-a12b/blobs/8a0c5e232551)
- The earlier Nemotron 3 Super (Mar 2026) is under the **NVIDIA Nemotron Open Model License**, a different and custom license. — [NIM card](https://docs.api.nvidia.com/nim/reference/nvidia-nemotron-3-super-120b-a12b)
- OpenMDW-1.1:
  - Released by the Linux Foundation on 28 May 2026. NVIDIA "plans to adopt" it for Cosmos, Isaac GR00T, Ising and Nemotron. — [LF press release](https://www.linuxfoundation.org/press/linux-foundation-releases-openmdw-1.1-nvidia-adopts-openmdw-for-cosmos-isaac-gr00t-ising-and-nemotron-ai-model-families)
  - It grants a royalty-free license over copyright, patent, database and trade-secret rights. Notice retention is required only when redistributing the materials, and outputs are not restricted. — [HF blog: Why we built OpenMDW](https://huggingface.co/blog/linuxfoundation/openmdw)
  - In 1.1, the termination clause also covers patent and copyright suits.
  - Submitted to OSI license-review in Aug 2026; I found no decision. — [OSI license-review](https://lists.opensource.org/pipermail/license-review_lists.opensource.org/2026-August/006125.html)
- Laguna XS 2.1: OpenMDW-1.1, plus OpenRouter notes Poolside's Acceptable Use Policy. The predecessor Laguna XS.2 was Apache-2.0. — [Poolside blog](https://poolside.ai/blog/introducing-laguna-xs-2-1)
- Granite 4.1: Apache 2.0 — [IBM Research](https://research.ibm.com/blog/granite-4-1-ai-foundation-models). Seed-OSS-36B: Apache-2.0 — [GitHub](https://github.com/ByteDance-Seed/seed-oss). Phi-4: MIT — [The Decoder](https://the-decoder.com/microsoft-releases-full-phi-4-model-with-weights-under-mit-license/)
- Codestral 25.08: a third-party listing says Mistral Non-Production License (MNPL-0.1), with production use requiring a commercial license. I did not verify this on Mistral's own license page. — [guptadeepak listing](https://guptadeepak.com/ai-models/mistral/codestral/); [Mistral docs](https://docs.mistral.ai/models/codestral-25-08)

### Inferences
- Under a strict "MIT/Apache preferred, FOSS hard requirement" policy:
  - **Clean (Apache/MIT):** Qwen3.6-27B, Qwen3.6-35B-A3B, Qwen3.8-27B, Qwen3-Coder-Next, Qwen3-Coder-30B-A3B, gpt-oss-120b/20b, Devstral Small 2, Mistral Small 4, GLM-4.7-Flash, Gemma 4, Granite 4.1, Seed-OSS-36B.
  - **Needs legal review:** OpenMDW-1.1 (Nemotron 3.5, Laguna XS 2.1). It is permissive in spirit but not (yet) OSI-approved.
  - **Exclude or flag:** Devstral 2 (modified MIT with revenue cap), Qwen3.8-Flash-Next (Qwen Community License), Codestral (MNPL/commercial) and Nemotron 3 Super (NVIDIA Open Model License).
- An internal, air-gapped tool for engineers is probably not "MaaS". Even so, the Qwen Community License is not OSI-style FOSS and fails the stated hard requirement.

### Gaps
- I did not read the full text of the Devstral 2 modified-MIT license or the Qwen Community License 1.0. The revenue-cap and MaaS clauses are secondary quotes.
- The Nemotron 3.5 Super license is not confirmed from an NVIDIA HF repo.
- OSI's decision on OpenMDW-1.1 was not found.

## Q3. Architecture facts: total/active params, context, thinking toggle, vision

### Takeaway
2026 Qwen models (3.6 / 3.8 / Coder-Next) use a hybrid Gated DeltaNet + Gated Attention design, where only every 4th layer is full attention. That makes the KV cache unusually small, which matters for 128K context on one GPU. Most 2026 general models are vision-capable, and thinking is on by default with an `enable_thinking` switch. The coder-specialised Qwen3-Coder models are non-thinking only.

### Cited Findings

| Model | Total / active | Context | Thinking | Vision | Source |
|---|---|---|---|---|---|
| Qwen3.6-35B-A3B | 35B / 3B; 40 layers hybrid DeltaNet+Attention; 256 experts (8 routed + 1 shared); MTP | 262,144 native, YaRN to 1,010,000; keep ≥128K for thinking | On by default; `chat_template_kwargs {"enable_thinking": false}`; `preserve_thinking`; no /think soft switch | Image + video | [HF](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) |
| Qwen3.6-27B | 27B dense (HF lists 28B); 64 layers = 16×(3×DeltaNet + 1×Attention); attention 24 Q / 4 KV heads, head dim 256; MTP | 262,144, YaRN to 1.01M | Same as above | Image + video | [HF](https://huggingface.co/Qwen/Qwen3.6-27B) |
| Qwen3.8-27B | 27B dense, 64-layer hybrid DeltaNet / Gated Attention | 262,144, YaRN to 1M | On by default; `enable_thinking`; `reasoning_effort` xhigh (default) / medium / low; `preserve_thinking` on by default | Native image + video | [HF](https://huggingface.co/Qwen/Qwen3.8-27B) |
| Qwen3.8-Flash-Next | Backbone 125B / 6B active + 51B n-gram embedding + 4B MTP (180B in safetensors) | 262,144, YaRN to 1M | `enable_thinking`, `reasoning_effort`, `preserve_thinking` | Yes | [HF](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) |
| Qwen3-Coder-Next | 80B / 3B; 48 layers = 12×(3×DeltaNet→MoE + 1×Attention→MoE); 512 experts, 10 active + 1 shared; attention 16 Q / 2 KV heads, head dim 256 | 262,144 | Non-thinking only | No | [HF](https://huggingface.co/Qwen/Qwen3-Coder-Next) |
| Qwen3-Coder-30B-A3B | 30.5B / 3.3B; 48 layers, 128 experts (8 active), GQA 32 Q / 4 KV | 262,144, YaRN to 1M | Non-thinking only | No | [HF](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct) |
| gpt-oss-120b | 117B / 5.1B; 36 layers; 128 experts (4 active); alternating dense + banded attention; GQA group 8 | 128K | Reasoning effort low / medium / high via system prompt ("Reasoning: high"); not switchable off | No | [OpenAI](https://openai.com/index/introducing-gpt-oss/); [HF](https://huggingface.co/openai/gpt-oss-120b) |
| gpt-oss-20b | 21B / 3.6B; 24 layers; 32 experts (4 active) | 128K | Same as 120b | No | [OpenAI](https://openai.com/index/introducing-gpt-oss/) |
| Devstral Small 2 | 24B dense | 256K | Not described | Yes (image input) | [HF](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512) |
| Devstral 2 | 123B dense | 256K | Not described | Not stated | [Mistral](https://mistral.ai/news/devstral-2-vibe-cli/) |
| Mistral Small 4 | 119B / 6B active (8B incl. embeddings); 128 experts, 4 active | 256K | `reasoning_effort` "none" / "high" | Yes | [Mistral](https://mistral.ai/news/mistral-small-4/) |
| GLM-4.7-Flash | 30B-A3B (HF lists 31B) | Not stated on card (max new tokens 131,072) | "Preserved Thinking" for agentic tasks; reasoning parser glm45 | No | [HF](https://huggingface.co/zai-org/GLM-4.7-Flash) |
| Nemotron 3.5 Lightning | 30B / 3B; hybrid Mamba-2 + MoE + some attention; MTP | Up to 1M | `enable_thinking` (on by default) | Text only | [HF](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4) |
| Nemotron 3.5 Super | 120B / 12B, same hybrid family | Up to 1M | Reasoning-off / regular / medium effort, plus budget control | Images + video | [NVIDIA](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/) |
| Gemma 4 | E2B, E4B, 12B dense, 26B-A4B (25.2B total / 3.8B active, 128 experts with 8 active + 1 shared), 31B dense (30.7B) | 128K (E2B/E4B); 256K (12B, 26B-A4B, 31B) | `<|think|>` token in system prompt | All take image / video; audio on E2B / E4B / 12B only | [Gemma 4 card](https://gemma.ai/models/gemma-4/model-card/) |
| Laguna XS 2.1 | 33B / 3B | 256K | Not checked | Not checked | [Poolside](https://poolside.ai/blog/introducing-laguna-xs-2-1) |

### Inferences
- **KV cache per token**, my calculation from the card layouts (BF16 KV; FP8 KV halves it):
  - **Qwen3.6-27B / Qwen3.8-27B:** 16 full-attention layers × 2 (K,V) × 4 KV heads × 256 dim × 2 B ≈ 64 KiB/token. That is ≈4 GiB at 64K and ≈8 GiB at 128K, plus a small fixed DeltaNet state per sequence. Assumption: Qwen3.8-27B keeps the 3.6-27B attention config. The card says 64-layer hybrid, but I did not see head counts.
  - **Qwen3-Coder-Next:** 12 attention layers × 2 × 2 KV × 256 × 2 B ≈ 24 KiB/token, so ≈3 GiB at 128K.
  - **Qwen3.6-35B-A3B:** assuming the same 3:1 layout (10 attention layers, 2 KV heads × 256) ≈ 20 KiB/token, so ≈2.5 GiB at 128K.
  - **Qwen3-Coder-30B-A3B (classic full attention):** 48 layers × 2 × 4 KV × head dim 128 (assumed) × 2 B ≈ 96 KiB/token, so ≈12 GiB at 128K.
  - These are estimates to be validated on the target runtime. llama.cpp / vLLM overheads and the recurrent-state handling of DeltaNet / Mamba layers add memory.
- gpt-oss has no thinking-off mode (only effort levels), while Qwen3.6 / 3.8 / Gemma 4 / Nemotron do. A "fast" model for titles and compaction should be either non-thinking (Qwen3-Coder) or have thinking disabled per request.
- Vision (screenshots of scopes, datasheet images, schematics) is available in Qwen3.6 / 3.8, Devstral Small 2, Mistral Small 4, Gemma 4 and Nemotron 3.5 Super, but not in Qwen3-Coder, gpt-oss, GLM-4.7-Flash or Nemotron 3.5 Lightning.

### Gaps
- I did not fetch the exact Qwen3.6-35B-A3B layer pattern or the Qwen3.8-27B head counts; the KV numbers above are inferences.
- GLM-4.7-Flash's native context length is not stated on its HF card.
- Thinking controls for Devstral Small 2 / Devstral 2 and Laguna XS 2.1 were not checked.

## Q4. Sizes on disk (BF16 / FP8 / INT4 / GGUF), throughput, VRAM for 64K–128K

### Takeaway
On a single 24–32 GB GPU, the dense 27B Qwen models at Q4_K_M (≈16.5–18 GB) and Qwen3.6-35B-A3B at UD-Q4_K_M (22.1 GB) fit with 64K+ context. That works because their hybrid attention makes the KV cache tiny. On a single 80–96 GB GPU, gpt-oss-120b (~63–65 GB, native MXFP4) or Qwen3-Coder-Next (Q4_K_M 48.5 GB) fit with long context. Qwen3.6-27B or Qwen3.8-27B in BF16 (~54–56 GB) also fit. Hard throughput numbers on H100 or RTX PRO 6000 are scarce.

### Cited Findings
- **Qwen3.6-35B-A3B GGUF (Unsloth):** UD-Q4_K_S 20.9 GB, UD-Q4_K_M 22.1 GB, UD-Q4_K_XL 22.4 GB, UD-Q5_K_M 26.5 GB, UD-Q6_K 29.3 GB, Q8_0 36.9 GB, BF16 69.4 GB. Unsloth recommends keeping ≥128K context to preserve thinking. — [HF unsloth/Qwen3.6-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF)
- **Qwen3.6-27B GGUF Q4_K_M:** 17.98 GB (bartowski) and 16.6 GB (mradermacher). AtomicChat lists Q4_K_M 16.5 GB and UD-Q4_K_XL 17.5 GB. A 24 GB GPU is described as comfortable for Q4_K_M. — [bartowski](https://huggingface.co/bartowski/Qwen_Qwen3.6-27B-GGUF); [mradermacher](https://huggingface.co/mradermacher/Qwen3.6-27B-GGUF)
- **Qwen3.6-27B checkpoint** is BF16 at 28B params. The official vLLM example uses TP=8 at 262K, and MTP speculative decoding is supported (`qwen3_next_mtp`, 2 tokens). — [HF Qwen/Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B)
- **Qwen3-Coder-Next GGUF (Unsloth):** Q4_K_M 48.5 GB, UD-Q4_K_XL 49.6 GB, Q5_K_M 56.8 GB, Q6_K 65.6 GB, Q8_0 84.8 GB, BF16 159 GB. Unsloth recommends more than 45 GB of combined RAM + VRAM for 4-bit, more than 30 GB for 2-bit XL, and dropping to 32K context on OOM. — [HF unsloth/Qwen3-Coder-Next-GGUF](https://huggingface.co/unsloth/Qwen3-Coder-Next-GGUF)
- An official Qwen3-Coder-Next-FP8 and an official Qwen3-Coder-Next-GGUF exist. The vLLM / SGLang examples use TP=2. — [QwenLM/Qwen3-Coder GitHub](https://github.com/QwenLM/Qwen3-Coder); [HF](https://huggingface.co/Qwen/Qwen3-Coder-Next)
- **gpt-oss-120b GGUF (Unsloth):** essentially flat across quant names because the MoE weights are already MXFP4. Q4_K_M 62.8 GB, Q8_0 63.4 GB, F16 65.4 GB. The model "fits into a single H100". — [HF unsloth/gpt-oss-120b-GGUF](https://huggingface.co/unsloth/gpt-oss-120b-GGUF)
- gpt-oss-120b runs within 80 GB and gpt-oss-20b within 16 GB, both natively MXFP4. — [OpenAI](https://openai.com/index/introducing-gpt-oss/)
- **Devstral Small 2** ships as FP8 (F8_E4M3 tensors). Mistral says it runs on a single RTX 4090 or a 32 GB Mac. The vLLM example uses TP=2. Community llama.cpp GGUFs needed PR #17945. — [HF](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512)
- **Devstral 2** needs ≥4 H100-class GPUs. — [Mistral](https://mistral.ai/news/devstral-2-vibe-cli/)
- **Mistral Small 4** minimum is 4× H100, 2× H200 or 1× DGX B200, so it does NOT fit the 1–2 GPU budget in BF16. NVFP4 and EAGLE-drafter variants exist on HF. — [Mistral](https://mistral.ai/news/mistral-small-4/); [HF NVFP4 listing](https://dell.huggingface.co/models/mistralai/Mistral-Small-4-119B-2603-NVFP4)
- **Nemotron 3.5 Lightning** recipes:
  - 1× H100/H200 via W4A16 (no FP4 tensor cores on Hopper); 1× DGX Spark; Ampere A100 80GB via W4A16.
  - RTX 5090 marked "confirm" (no published recipe).
  - Ollama context tiers: under 24 GB → 4K; 24–48 GB → 32K; 48 GB+ → 256K.
  - Official GGUF (Q4_K_M example). NVFP4 is called the official deployment checkpoint.
  - — [HF](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4)
- **Nemotron 3.5 Super:**
  - NVFP4 gives 2.43× the throughput of BF16 and retains 99.62% median accuracy.
  - On one GB200 it reaches up to 4,856 output tok/s/GPU at ≥50 tok/s/user.
  - NVIDIA claims 2.34× the throughput of Qwen3.5-122B-A10B and 1.90× that of Qwen3.8-Flash-Next.
  - Validated on A100 / H100 / B200 / GB200 / DGX Spark / RTX.
  - — [NVIDIA](https://research.nvidia.com/labs/nemotron/Nemotron-3.5-Super-and-Lightning/)
- **RTX 5090 (32 GB), Qwen3.6-35B-A3B, llama.cpp b8870 (2026-04-21):**
  - UD-Q4_K_M (20.6 GB): pp512 2,892 tok/s, tg128 183 tok/s. UD-Q5_K_S: pp512 3,293, tg128 180.
  - When VRAM overflowed because Ollama still had a model loaded, generation collapsed to 18 tok/s (CPU fallback).
  - — [Zenn RTX 5090 bench](https://zenn.dev/toki_mwc/articles/rtx5090-qwen36-35b-a3b-llmacpp-bench?locale=en)
- **RTX 4090 estimates** from an aggregator (±20%, not measured): Qwen3.6-35B-A3B Q4_K_M ≈151 tok/s vs Qwen3.5-27B Q4_K_M ≈38 tok/s. On RTX 5090 it lists Qwen3.5-27B Q4_K_M ≈67 tok/s. — [llmrun.dev](https://llmrun.dev/compare/qwen-qwen3-5-27b-vs-qwen-qwen3-6-35b-a3b)
- An NVIDIA forum claim of "Qwen3.6 27B NVFP4 100+ tok/s on single RTX 5090" is unverified. — [NVIDIA forum](https://forums.developer.nvidia.com/t/qwen3-6-27b-is-out/367503)
- **Laguna XS 2.1** weights come in BF16 / FP8 / NVFP4 / INT4 and are said to run on a 36 GB Mac. — [Poolside](https://poolside.ai/blog/introducing-laguna-xs-2-1)

### Inferences
- **Emergency single 80–96 GB GPU (H100 80 GB / RTX PRO 6000 96 GB):**
  - **gpt-oss-120b:** ~63–65 GB weights plus a modest KV cache. Alternating banded attention keeps long-context memory reasonable. Different family from Qwen, Apache.
  - **Qwen3-Coder-Next:** Q4_K_M 48.5 GB plus ~3 GiB KV at 128K. The FP8 checkpoint (~80 GB+) will not fit on 80 GB and is tight on 96 GB.
  - **Qwen3.6-27B / Qwen3.8-27B:** BF16 ~55 GB plus ~8 GiB KV at 128K fits on 80 GB. FP8 is ~28 GB.
  - **Qwen3.6-35B-A3B:** BF16 69.4 GB fits on 96 GB; use FP8 / Q8 on 80 GB.
- **Emergency single 24–32 GB GPU (RTX 4090 / 5090):**
  - **Qwen3.6-27B or Qwen3.8-27B Q4_K_M** (16.5–18 GB) plus ~4–8 GiB KV for 64K–128K. 128K on 24 GB is tight; Q8 KV or a smaller context helps.
  - **Qwen3.6-35B-A3B UD-Q4_K_M** (22.1 GB) fits 32 GB with long context; tight on 24 GB.
  - **gpt-oss-20b** (16 GB class) as a different-family option.
  - **Devstral Small 2** (Mistral) and **GLM-4.7-Flash** (Z.ai) at Q4 as further different-family options.
- The 3B-active MoEs are roughly 3–5× faster at generation than the dense 27B on the same consumer GPU (183 vs ~38–67 tok/s class figures). That favors the MoE as the chat / fast model and the dense 27B as the quality / agent model.
- RTX PRO 6000 (Blackwell, 96 GB) supports native FP4. H100 does not (W4A16 path), which affects NVFP4-first releases such as Nemotron 3.5.

### Gaps
- I found no measured single-H100 or RTX PRO 6000 tok/s for Qwen3.6/3.8-27B, Qwen3-Coder-Next or gpt-oss-120b in this research pass.
- No official Qwen3.8-27B GGUF sizes were found. They should be similar to Qwen3.6-27B since the architecture is the same, but that is not verified.
- No measured VRAM-vs-context tables were found; the KV figures in Q3 are calculations.
- Disk sizes were not retrieved for Devstral Small 2 GGUF, GLM-4.7-Flash GGUF, Nemotron 3.5 Super NVFP4, Gemma 4 quant or Laguna XS 2.1.

## Q5. Tool-calling reliability and chat-template issues in practice

### Takeaway
Every family has real-world parser and template friction, and versions matter.
- **Qwen3.6-35B-A3B:** malformed tool calls and reasoning loops in long agent sessions (vLLM, OpenCode). One practitioner prefers Qwen3.5-27B for reliability.
- **Qwen3-Coder-Next:** looping and tool-parsing bugs in llama.cpp, fixed in Feb 2026 (re-download GGUF and update llama.cpp).
- **gpt-oss:** requires the "harmony" format, and many vLLM HarmonyError / parallel-tool-call issues are version-dependent.
- **Devstral Small 2:** needs `mistral_common` ≥1.8.6 and the `mistral` parser.
Pin versions offline and run an internal tool-calling soak test, because no fixes can be pulled after deployment.

### Cited Findings
- **Qwen3.6 / 3.8 serving flags:** vLLM `--reasoning-parser qwen3 --enable-auto-tool-choice --tool-call-parser qwen3_coder`; SGLang `--reasoning-parser qwen3 --tool-call-parser qwen3_coder`. vLLM ≥0.19.0 and SGLang ≥0.5.10 for 3.6-27B. — [HF Qwen3.6-27B](https://huggingface.co/Qwen/Qwen3.6-27B); [Qwen3.8 README](https://raw.githubusercontent.com/QwenLM/Qwen3.8/main/README.md)
- **Qwen3.6-35B-A3B on vLLM 0.19.1** (Transformers 5.5.4; RTX 4090 + 3090):
  - Best config (`qwen3.5-enhanced.jinja` + `qwen3_xml` parser + OpenCode 1.4.18) survived ~111K tokens / ~13 min before "improper tool calling" ended the session.
  - Official template + `qwen3_coder` died at 6.5 min. Official template + `qwen3_xml` died at 1 min, with tool calls inside the thinking block.
  - Reasoning loops happened far more often than on Qwen3.5-27B, which regularly passed 130K tokens.
  - The author's default for reliability-first agents is Qwen3.5-27B-FP8, and he advises against `qwen3_coder` for demanding traces despite the official docs.
  - — [allanchan339 blog, Apr 2026](https://allanchan339.github.io/bug-fixes/2026/04/20/Qwen36-35B-A3B-tool-calling.html)
- **Unsloth Qwen3.6-35B-A3B GGUF updates:** "developer" role support so it works in Codex / OpenCode, and more reliable parsing of nested tool-call objects (undated on the page). — [HF unsloth/Qwen3.6-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF)
- **Qwen3-Coder-Next:** a llama.cpp bug caused looping and poor output (GGUFs updated 4 Feb). Tool calling improved after the llama.cpp parsing fix (19 Feb). — [HF unsloth/Qwen3-Coder-Next-GGUF](https://huggingface.co/unsloth/Qwen3-Coder-Next-GGUF)
- **Qwen3-Coder** uses a "specially designed function call format" with a dedicated parser in SGLang / vLLM, and works with Qwen Code, Cline and Claude Code. Special tokens changed to match Qwen3 ("use the new tokenizer"). — [QwenLM/Qwen3-Coder](https://github.com/QwenLM/Qwen3-Coder)
- **gpt-oss:**
  - Must be used with the harmony response format or "it will not work correctly". — [HF openai/gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b)
  - Reported problems: `HarmonyError: unexpected tokens remaining in message header` with auto tool choice in vLLM, parallel tool calling not working on some commits, and streaming appearing stuck. Fixes have landed in newer vLLM releases or via `generation_config.json` updates. — [NVIDIA forum: Tool Calling gpt-oss](https://forums.developer.nvidia.com/t/tool-calling-gpt-oss-20b-and-120b/341611); [HF discussion](https://huggingface.co/openai/gpt-oss-120b/discussions/151)
  - Raw harmony tokens are sometimes leaked into agent output (LangChain). — [LangChain forum](https://forum.langchain.com/t/harmony-response-format-sometimes-outputted-when-using-gpt-oss-120b-as-an-agent/2554.md)
  - Fireworks says its harmony tokenizer fix improved tool-calling results and argues OpenAI under-reported them. — [Fireworks blog](https://fireworks.ai/blog/gpt-oss-tool-calling-fireworks?rp=6)
  - Roo Code works with `tool_choice: "auto"` on a DGX Spark + vLLM setup. — [NVIDIA forum: DGX Spark + Roo Code](https://forums.developer.nvidia.com/t/dgx-spark-gpt-oss-120b-runtime-with-reliable-tools-strict-support-for-roo-code/355686)
- **Devstral Small 2:** vLLM with `--tool-call-parser mistral --enable-auto-tool-choice`, `mistral_common` ≥1.8.6, temperature 0.15. SGLang needs transformers 5.0.0rc. llama.cpp GGUFs need PR #17945. — [HF](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512)
- **GLM-4.7-Flash:** `--tool-call-parser glm47 --reasoning-parser glm45`. At release it was supported only on vLLM / SGLang main or nightly branches. Use "Preserved Thinking" for multi-turn agentic tasks. — [HF](https://huggingface.co/zai-org/GLM-4.7-Flash)
- **Nemotron 3.5 Lightning:** tool parser `qwen3_coder`; reasoning parser `nemotron_v3` (vLLM) / `nemotron_3` (SGLang). For coding agents, set `force_nonempty_content: True` in `chat_template_kwargs`. Pinned images: vLLM v0.27.1, TRT-LLM 1.3.0rc24. — [HF](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Lightning-30B-A3B-NVFP4)
- **Gemma 4:** native function calling. Thinking is toggled by the `<|think|>` system-prompt token. — [Gemma 4 card](https://gemma.ai/models/gemma-4/model-card/)

### Inferences
- The chat template, tool parser and runtime version are as important as the model. Mirror the exact HF repo revision (including chat_template.jinja and generation_config.json), the runtime container versions and any fixed GGUFs at deployment time. Keep a known-good "golden" config per model.
- For the emergency agent, prefer models with long-session reliability reports. The dense Qwen 27B line is favored over the 35B-A3B MoE for agent loops. Pairing a non-Qwen family as backup (gpt-oss-120b with harmony, or Devstral Small 2 with the mistral parser) hedges against a Qwen-template-specific failure mode.
- The `qwen3_coder` parser is reused by Nemotron 3.5 Lightning, so one parser stack covers two families.

### Gaps
- I found no systematic, independent tool-calling reliability benchmark (BFCL v4 or similar) for 2026 small models.
- No long-session reliability reports were found for Qwen3.8-27B, Qwen3.6-27B, Nemotron 3.5 or Laguna XS 2.1.
- I could not access r/LocalLLaMA threads directly; reports here come from blogs and forums.

## Q6. Offline FIM autocomplete in VS Code (Continue, Tabby, llama.vscode)

### Takeaway
The most practical air-gapped option is **llama.vscode** (official ggml-org) against a llama.cpp `llama-server` on the model server. It has FIM presets keyed to VRAM: Qwen 1.5B / 3B / 7B, and a 30B preset for more than 64 GB. **Continue** also works, with Qwen2.5-Coder 1.5B / 7B recommended for autocomplete. Qwen2.5-Coder base models remain the community default for FIM. Qwen3-Coder officially supports FIM in "every version", but Continue had prompt-format issues with Qwen3-Coder-Next. Codestral is the best-known FIM specialist but is not FOSS.

### Cited Findings
- **llama.vscode:**
  - Provides FIM completion (Tab to accept, Shift+Tab for first line, Ctrl+Right for next word), chat and a "Llama Agent" with MCP tools.
  - It needs llama.cpp `llama-server`, installable on Windows via `winget install llama.cpp`.
  - FIM presets: `--fim-qwen-30b-default` (>64 GB VRAM), `--fim-qwen-7b-default` (>16 GB), `--fim-qwen-3b-default` (<16 GB), `--fim-qwen-1.5b-default` (<8 GB). CPU-only uses Qwen2.5-Coder 1.5B / 0.5B Q8_0.
  - Features: ring context from open and edited files, speculative FIM, and `--cache-reuse` smart context reuse.
  - — [GitHub ggml-org/llama.vscode](https://github.com/ggml-org/llama.vscode)
- **Qwen3-Coder FIM:** supported "in every version of Qwen3-Coder" with `<|fim_prefix|>…<|fim_suffix|>…<|fim_middle|>`. The README example wraps it in the chat template with a "code completion assistant" system message and a specific EOS token list. — [QwenLM/Qwen3-Coder](https://github.com/QwenLM/Qwen3-Coder)
- **Continue:**
  - Recommends Qwen2.5-Coder 1.5B and 7B (Ollama) for local autocomplete. Says most SOTA autocomplete models are ≤10B, and general chat models are not trained on the FIM format.
  - Thinking models are not recommended, or should have thinking disabled.
  - Tunables: `debounceDelay`, `maxPromptTokens`, `modelTimeout`, `maxSuffixPercentage`, `onlyMyCode`.
  - — [Continue autocomplete docs](https://docs.continue.dev/customize/deep-dives/autocomplete)
- **Continue + Qwen3-Coder-Next:** a March 2026 user report says FIM output came wrapped in Markdown fences, so the stop token fired early; a custom autocomplete template was the workaround. This is from a search summary of a Bilibili post, low confidence. — [Bilibili](https://www.bilibili.com/read/cv47113733)
- **Community guides (2026)** still call Qwen2.5-Coder-7B-base the FIM reference and 1.5B-base the best for small machines. These are secondary blog sources. — [localaimaster](https://localaimaster.com/blog/best-local-autocomplete-models); [insiderllm](https://insiderllm.com/guides/replace-github-copilot-local-llms-vscode/)
- **Tabby:** self-hosted; a 2026 guide recommends Qwen2.5-Coder-7B for teams. Air-gapped model provisioning and the current model registry were not confirmed from official docs. — [DEV: Tabby review 2026](https://dev.to/jovan_chan_9500711396d4e6/tabby-review-2026-self-hosted-code-completion-for-teams-3a4a)
- **Codestral:** Mistral positions it as an FIM specialist; Codestral 25.01 reported 85.9% average HumanEvalFIM. — [Mistral Codestral 25.01](https://mistral.ai/news/codestral-2501). The license is non-production / commercial per a third-party listing (unverified), so it fails the FOSS requirement. — [listing](https://guptadeepak.com/ai-models/mistral/codestral/)
- **Seed-Coder-8B** has an FIM format in its paper, but no FIM scores or license were confirmed. — [arXiv 2506.03524](https://arxiv.org/abs/2506.03524)

### Inferences
- Recommended air-gapped setup:
  - **Model:** Qwen2.5-Coder-7B (base, Apache-2.0) at Q8_0 on llama-server on a model-server GPU. If more than 64 GB VRAM is free, use the `--fim-qwen-30b-default` preset; it is most likely Qwen3-Coder-30B-A3B (unverified). Keep a 1.5B or 3B variant as a CPU / low-VRAM fallback.
  - **Client:** llama.vscode on Windows clients pointing to the remote server endpoint. Continue (`roles: [autocomplete]`) is the alternative if the team already uses Continue for chat.
- Do not use thinking models (Qwen3.6 / 3.8, gpt-oss, Nemotron) for FIM. Latency budgets are around 150–250 ms and those models are not FIM-trained.
- Because llama.vscode can auto-download models from HF, offline deployments must pre-stage the GGUFs and use explicit local paths or presets with a cached model directory.

### Gaps
- I found no FIM benchmark (HumanEval-FIM, SAFIM, RepoBench) for Qwen3-Coder-30B-A3B or Qwen3-Coder-Next versus Qwen2.5-Coder.
- The exact model behind the `--fim-qwen-30b-default` preset was not confirmed.
- Remote-endpoint configuration for llama.vscode is in the wiki, which I did not fetch.
- The current Tabby model registry and air-gap procedure were not verified from official docs.

## Q7. Role fit: chat, fast, autocomplete, emergency (synthesis input)

### Takeaway
Apache/MIT candidates only. The mix is Qwen for primary quality, at least one non-Qwen family (gpt-oss, Devstral Small 2 or GLM-4.7-Flash) for emergency diversity, and Qwen2.5-Coder or Qwen3-Coder for FIM.
- **Chat/review:** Qwen3.8-27B (or Qwen3.6-27B).
- **Fast:** Qwen3.6-35B-A3B with thinking off, or Qwen3-Coder-30B-A3B. Gemma 4 26B-A4B and Nemotron 3.5 Lightning (OpenMDW) are alternatives.
- **Autocomplete:** Qwen2.5-Coder-7B or 1.5B base, or a Qwen3-Coder FIM model via llama.vscode.
- **Emergency 80–96 GB:** gpt-oss-120b (different family) or Qwen3-Coder-Next / Qwen3.8-27B BF16.
- **Emergency 24–32 GB:** Qwen3.8-27B or Qwen3.6-27B Q4_K_M. Devstral Small 2 or gpt-oss-20b is the different-family backup.

### Cited Findings
- Qwen3.8-27B tops the AA 4B–40B open-model page (Progress Index 298 at xhigh), ties at AA Intelligence Index v5 = 20 with Nanbeige4.3-33B, and is Apache-2.0. — [AA small](https://artificialanalysis.ai/models/open-source/small); [HF](https://huggingface.co/Qwen/Qwen3.8-27B)
- Qwen3.6-35B-A3B runs at ~180 tok/s generation on an RTX 5090 at Q4 / Q5 and has a non-thinking mode (temp 0.7, top_p 0.8). — [Zenn](https://zenn.dev/toki_mwc/articles/rtx5090-qwen36-35b-a3b-llmacpp-bench?locale=en); [HF](https://huggingface.co/Qwen/Qwen3.6-35B-A3B)
- Qwen3-Coder-30B-A3B and Qwen3-Coder-Next are non-thinking-only, which avoids reasoning-token overhead for summarization and title tasks. — [HF Coder-30B](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct); [HF Coder-Next](https://huggingface.co/Qwen/Qwen3-Coder-Next)
- gpt-oss-120b fits a single 80 GB GPU (~63–65 GB GGUF), is Apache-2.0, scores SWE-V 62.4 per OpenAI as reproduced by NVIDIA, and has no successor yet. — [OpenAI](https://openai.com/index/introducing-gpt-oss/); [Unsloth GGUF](https://huggingface.co/unsloth/gpt-oss-120b-GGUF); [NVIDIA NIM](https://docs.api.nvidia.com/nim/reference/openai-gpt-oss-120b)
- Devstral Small 2: 24B, Apache-2.0, SWE-V 68.0, runs on a single RTX 4090, has vision. — [HF](https://huggingface.co/mistralai/Devstral-Small-2-24B-Instruct-2512)
- GLM-4.7-Flash: 30B-A3B, MIT, SWE-V 59.2, τ² 79.5. — [HF](https://huggingface.co/zai-org/GLM-4.7-Flash)

### Inferences
- **Chat / code review (interactive):** Qwen3.8-27B with `reasoning_effort` medium/low for latency and xhigh for deep review. Serve on 1 GPU in FP8 or BF16 with MTP speculative decoding. Qwen3.6-27B is a fallback with more field reports. If the faster MoE is preferred, Qwen3.6-35B-A3B is good for chat but showed long-session tool failures.
- **Fast model (summaries, compaction, titles):**
  - Qwen3.6-35B-A3B with `enable_thinking: false`, or Qwen3-Coder-30B-A3B (non-thinking only, lighter template).
  - Different-family alternatives: Gemma 4 26B-A4B (Apache, 3.8B active, LCB 77.1) or Nemotron 3.5 Lightning (OpenMDW; license review needed).
  - gpt-oss-20b is weaker here because reasoning cannot be fully disabled.
- **Autocomplete:** Qwen2.5-Coder-7B-base (FIM-trained, Apache) via llama.vscode or Continue. Optionally evaluate Qwen3-Coder-30B-A3B FIM if more than 64 GB is spare.
- **Emergency agent:**
  - **Single 80–96 GB:** Qwen3-Coder-Next Q4_K_M or Qwen3.8-27B BF16/FP8 (best quality), plus gpt-oss-120b MXFP4 as the family-diverse twin.
  - **Single 24–32 GB:** Qwen3.8-27B / Qwen3.6-27B Q4_K_M with 64K context. Devstral Small 2 (Mistral) is the family-diverse twin; it fits a 4090 and has SWE-V 68.0.
- Excluded from the 1–2 GPU tier:
  - Mistral Small 4 (needs 4× H100 in BF16; NVFP4 untested here)
  - Devstral 2 (needs 4× H100; the license is not clean)
  - GLM-5.3-Flash (320B)
  - Qwen3.8-Flash-Next (custom license, 180B)

### Gaps
- None of these role assignments has been validated on embedded-C++ workloads. An in-house eval (C/C++ build+test tasks, MISRA-style review, cross-compile toolchains) is required before final selection.
- Real latency and throughput on the team's actual model servers (H100 / RTX PRO 6000) were not found in public sources.
