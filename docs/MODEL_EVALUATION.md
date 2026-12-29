# What was measured of the models

The sizes and their models are in [ARCHITECTURE.md](ARCHITECTURE.md), the computers in [COMPUTERS.md](COMPUTERS.md), and the exact files, each with its hash, in [manifests/models.v1.json](../manifests/models.v1.json).

## The engine and the model alone, 13 December 2026

`llama.cpp b13171`, version 0.2.0 of Cocoon, network off. Each run wrote a short letter in French and called one tool. Cocoon Silk only: Cocoon Wing was not measured this way yet.

| Computer | Start | First word | Read, tokens a second | Written | Memory at its highest |
|---|---:|---:|---:|---:|---:|
| Mac M2 Max, 32 GB, with its graphics part | 4.46 s | 1.67 s | 219.69 | 21.95 | 10.07 GiB |
| Linux on Azure, 4 processors, 16 GB, no graphics card | 9.97 s | 74.06 s | 4.86 | 1.79 | 11.52 GiB |

The whole report of that day, with the two models Cocoon no longer offers: [VM_TEST_REPORT.md](VM_TEST_REPORT.md).

Conversions by `LookAtMyQuant` stay out until their origin and licence are known.

## Measure It Yourself

This command runs the whole of Cocoon instead, on your own cases, and writes one table by size, task and language:

```bash
npm run build
npm run measure -- --cases ~/cases/letters.jsonl --out ~/measured
```

- Each size is asked without its trained file, then with it. A size or a trained file that is not on the computer is said so in the table. `--sizes medium`, `--trained off`, `--tasks email` and `--limit 10` ask for less.
- Stopped halfway, the same command goes on where it was. Once all is answered, it only writes the table again.
- One folder holds the answers of one commit, one computer, one model and one trained file. When one of them changed, the command refuses it: take a new folder.
- The shape of a case, and how the grades of people come in, are at the top of [scripts/measure.mjs](../scripts/measure.mjs).
- Cases and answers stay outside this repository. The command refuses a folder inside it.
