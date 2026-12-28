# Cocoon Model Evaluation Report (v0.2.0 — Multi-Tier GGUF + Lazy PLE SSD)

**Date**: 2026-12-13  
**Primary Runtime**: `llama.cpp b13171` (`llama-server`, MIT)  
**Host (Mac Reference)**: Apple M2 Max (`arm64`, 12 CPU cores, 32 GB Unified RAM, NVMe SSD, macOS)  
**Manifest**: [manifests/models.v1.json](../manifests/models.v1.json) (versioned & decoupled from app releases)

## Official Local GGUF Tiers & Higher-Precision Ladders (All Apache-2.0)

| Tier | RAM Target | Default Checkpoint | Higher-Precision Upgrades (When RAM Permits) | Lazy SSD PLE |
|---|---:|---|---|---|
| **Small** | 8 GB | `Nanbeige4.3-3B-Q4_K_M.gguf` (`2.79 GB`) | `Q6_K` (`>= 12 GB`), `Q8_0` (`>= 14 GB`) | No |
| **Medium** | 16 GB | `Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf` (`9.79 GB`, 26.4B MoE) | `IQ3_XXS` (`>= 20 GB`), `IQ3_S` (`>= 22 GB`), `UD-Q4_K_M` (`>= 28 GB`) | No |
| **Large** | 24 GB+ | `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf` (`15.54 GB`) + `Qwen4-35B-A3B-ngram-Q8_0.gguf` (`21.76 GB`) | `IQ3_S` (`>= 32 GB`), `UD-IQ4_XS` (`>= 40 GB`), `UD-Q4_K_M` (`>= 48 GB`) | **Yes (`--ple`, `--lazy-mode on`)** |

## Live Measured Benchmarks on `llama.cpp b13171` (macOS, Linux & Windows CPU)

All runs executed strictly offline (`--offline`, `--jinja`, `--cache-prompt`, `--fit on`), passing built-in pre-flight memory checks (`@cocoon/hardware`), **French office drafting**, and **native OpenAI structured tool calling (`word_create`)**:

| Tier / Model | Machine & Mode | Cold Startup | TTFT | Prompt Eval | Generation | Peak RSS | French Draft | Tool Calling |
|---|---|---:|---:|---:|---:|---:|---|---|
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | Mac M2 Max — **CPU fallback (`-ngl 0`)** | 2.84 s | 4.08 s | 99.27 tok/s | **18.01 tok/s** | 5.45 GiB | PASS | PASS (`word_create`) |
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | Mac M2 Max — **Metal (`-ngl 99`)** | 0.61 s | 0.81 s | 508.68 tok/s | **52.20 tok/s** | 3.58 GiB | PASS | PASS (`word_create`) |
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | Azure Linux 8 GB (2 vCPU Xeon — **CPU**) | 6.35 s | 63.24 s | 6.40 tok/s | **1.41 tok/s** | **4.78 GiB** | PASS | PASS (`word_create`) |
| **Small: Nanbeige4.3-3B (`Q4_K_M`)** | Azure Windows 16 GB (4 vCPU Xeon — **CPU**) | 7.80 s | 46.92 s | 8.65 tok/s | **1.44 tok/s** | **4.40 GiB** | PASS | PASS (`word_create`) |
| **Medium: Inkling-2-Mini (`GSQ-RCO Q2_K_XL`)** | Mac M2 Max — **Metal (`-ngl 99`)** | 4.46 s | 1.67 s | 219.69 tok/s | **21.95 tok/s** | 10.07 GiB | PASS | PASS (`word_create`) |
| **Medium: Inkling-2-Mini (`GSQ-RCO Q2_K_XL`)** | Azure Linux 16 GB (4 vCPU Xeon — **CPU**) | 9.97 s | 74.06 s | 4.86 tok/s | **1.79 tok/s** | **11.52 GiB** | PASS | PASS (`word_create`) |
| **Large: Qwen4-35B-A3B (`GSQ-RCO IQ3_XXS` + PLE SSD)** | Mac M2 Max — **Metal (`--ple`, `--lazy-mode on`)** | 9.30 s | 0.80 s | 457.71 tok/s | **50.67 tok/s** | **10.75 GiB** | PASS | PASS (`word_create`) |
| **Large: Qwen4-35B-A3B (`GSQ-RCO IQ3_XXS` + PLE SSD)** | Azure Linux 32 GB (8 vCPU Xeon — **CPU + PLE**) | 21.69 s | 21.04 s | 17.12 tok/s | **5.14 tok/s** | **25.67 GiB** | PASS | PASS (`word_create`) |

### Key Engineering Findings
1. **Qwen4 Lazy PLE from SSD Verified Empirically on Both macOS & Linux CPU**: Passing `--ple Qwen4-35B-A3B-ngram-Q8_0.gguf --lazy-mode on` keeps the 21.76 GB n-gram embedding table memory-mapped on SSD rather than resident in RAM/VRAM — holding peak process RSS to **10.75 GiB** (50.67 tok/s Metal) on macOS and **25.67 GiB** (5.14 tok/s CPU-only, 11.63 GiB below the 37.30 GB combined disk size) on an 8-vCPU Linux Xeon VM.
2. **CPU Fallback Verified on macOS, Linux & Windows**: Forced CPU mode (`-ngl 0`) and automatic CPU fallback on headless GPU-less VMs run cleanly across `llama-server` / `llama-server.exe` (`llama.cpp b13171`).
3. **French & Structured Tool Calling**: All three Apache-2.0 tiers passed French office communication drafting and native OpenAI tool-calling (`word_create`) via `@cocoon/model-adapters` across macOS, Linux, and Windows.
4. **Excluded Alternatives**: `LookAtMyQuant` community quants remain excluded from default manifests pending independent provenance/license verification. `Inkling-2-Mini` (`thinkingmachines/Inkling-2-Mini` and `ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF`) is verified **Apache-2.0**.
5. **Full Cross-Platform Azure VM Report**: See [docs/VM_TEST_REPORT.md](VM_TEST_REPORT.md) for all 4 Azure VM runs, flaw guards, offline bundle checks, and the 8 cross-platform bugs caught and fixed.

## Measure It Yourself

The figures above came from a short check of the engine alone. This command runs the whole of Cocoon instead, on your own cases, and writes one table by size, task and language:

```bash
npm run build
npm run measure -- --cases ~/cases/letters.jsonl --out ~/measured
```

- Each size is asked without its trained file, then with it. A size or a trained file that is not on the computer is said so in the table. `--sizes medium`, `--trained off`, `--tasks email` and `--limit 10` ask for less.
- Stopped halfway, the same command goes on where it was. Once all is answered, it only writes the table again.
- One folder holds the answers of one commit, one computer, one model and one trained file. When one of them changed, the command refuses it: take a new folder.
- The shape of a case, and how the grades of people come in, are at the top of [scripts/measure.mjs](../scripts/measure.mjs).
- Cases and answers stay outside this repository. The command refuses a folder inside it.
