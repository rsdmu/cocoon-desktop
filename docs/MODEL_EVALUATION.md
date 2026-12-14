# Cocoon Model Evaluation Report (v0.2.0 — Multi-Tier GGUF + Lazy PLE SSD)

**Date**: 2026-12-13  
**Primary Runtime**: `llama.cpp b13171` (`llama-server`, MIT) with Goose `v1.63.0` (`Apache-2.0`) orchestration  
**Host (Mac Reference)**: Apple M2 Max (`arm64`, 12 CPU cores, 32 GB Unified RAM, NVMe SSD, macOS)  
**Manifest**: [manifests/models.v1.json](../manifests/models.v1.json) (versioned & decoupled from app releases)

## Official Local GGUF Tiers & Higher-Precision Ladders (All Apache-2.0)

| Tier | RAM Target | Default Checkpoint | Higher-Precision Upgrades (When RAM Permits) | Lazy SSD PLE |
|---|---:|---|---|---|
| **Small** | 8 GB | `Nanbeige4.3-3B-Q4_K_M.gguf` (`2.79 GB`) | `Q6_K` (`>= 12 GB`), `Q8_0` (`>= 14 GB`) | No |
| **Medium** | 16 GB | `Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf` (`9.79 GB`, 26.4B MoE) | `IQ3_XXS` (`>= 20 GB`), `IQ3_S` (`>= 22 GB`), `UD-Q4_K_M` (`>= 28 GB`) | No |
| **Large** | 24 GB+ | `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf` (`15.54 GB`) + `Qwen4-35B-A3B-ngram-Q8_0.gguf` (`21.76 GB`) | `IQ3_S` (`>= 32 GB`), `UD-IQ4_XS` (`>= 40 GB`), `UD-Q4_K_M` (`>= 48 GB`) | **Yes (`--ple`, `--lazy-mode on`)** |

## Live Measured Benchmarks on `llama.cpp b13171` (macOS Apple Silicon & CPU Fallback)

All runs executed strictly offline (`--offline`, `--jinja`, `--cache-prompt`, `--fit on`), passing built-in pre-flight memory checks (`@cocoon/hardware`), **French office drafting**, and **native OpenAI structured tool calling (`word_create`)**:

| Tier / Model | Mode | Cold Startup | TTFT | Prompt Eval | Generation | Peak RSS | French Draft | Tool Calling |
|---|---|---:|---:|---:|---:|---:|---|---|
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | **CPU fallback (`-ngl 0`)** | 2.84 s | 4.08 s | 99.27 tok/s | **18.01 tok/s** | 5.45 GiB | PASS | PASS (`word_create`) |
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | **Metal (`-ngl 99`)** | 0.61 s | 0.81 s | 508.68 tok/s | **52.20 tok/s** | 3.58 GiB | PASS | PASS (`word_create`) |
| **Medium: Inkling-2-Mini (`GSQ-RCO Q2_K_XL`)** | **Metal (`-ngl 99`)** | 4.46 s | 1.67 s | 219.69 tok/s | **21.95 tok/s** | 10.07 GiB | PASS | PASS (`word_create`) |
| **Large: Qwen4-35B-A3B (`GSQ-RCO IQ3_XXS` + 21.76 GB PLE SSD)** | **Metal (`--ple`, `--lazy-mode on`)** | 9.30 s | 0.80 s | 457.71 tok/s | **50.67 tok/s** | **10.75 GiB** | PASS | PASS (`word_create`) |

### Key Engineering Findings
1. **Qwen4 Lazy PLE from SSD Verified Empirically**: Passing `--ple Qwen4-35B-A3B-ngram-Q8_0.gguf --lazy-mode on` keeps the 21.76 GB n-gram embedding table memory-mapped on SSD rather than resident in RAM/VRAM — holding peak process RSS to **10.75 GiB** while delivering **50.67 tok/s** and **0.80 s TTFT**.
2. **CPU Fallback Verified**: Forced CPU mode (`-ngl 0`) and automatic GPU-OOM-to-CPU fallback both run cleanly on `llama-server b13171`, hitting **18.01 tok/s** on `Nanbeige4.3-3B Q4_K_M`.
3. **French & Structured Tool Calling**: All three Apache-2.0 tiers passed French office communication drafting and native OpenAI tool-calling (`word_create`) via `@cocoon/model-adapters`. For `Nanbeige4.3-3B`, disabling verbose thinking (`enable_thinking: false`) keeps everyday drafts and tool calls snappy within 8 GB bounds.
4. **Excluded Alternatives**: `LookAtMyQuant` community quants remain excluded from default manifests pending independent provenance/license verification. `Inkling-2-Mini` (`thinkingmachines/Inkling-2-Mini` and `ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF`) is verified **Apache-2.0**.
5. **Cross-Platform Azure VM Qualification**: Multi-capacity Linux and Windows CPU VM benchmarks will be appended in [docs/VM_TEST_REPORT.md](VM_TEST_REPORT.md) upon Azure VM test completion.
