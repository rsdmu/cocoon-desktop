# Architecture

Cocoon works offline: the app, the engine, one model and the document tools are on the computer. [WORKSPACE.md](WORKSPACE.md) has the product rules and the contracts; [AGENTS.md](../AGENTS.md) says what may import what.

```
window · browser · Word pane · phone                packages/desktop/src/renderer
        │  HTTP and events, a key for each client
        ▼
gateway: conversations, documents, approvals,       packages/gateway
connections, plugins, devices
        │  typed ports
        ▼
services of this computer                           packages/desktop/src/main
        ├─ adapterBridge.ts → llama-server b13171   packages/inference, model-adapters, model-manager, hardware
        ├─ adapterBridge.ts → Word (Node)           packages/adapters/docx
        └─ adapterBridge.ts → Excel, PowerPoint,    packages/adapters/office_python, packages/policy
                              PDF, OCR, search
```

## The local model

`@cocoon/hardware` reads the memory, the processor, the graphics and the disk, then chooses a tier. `@cocoon/model-manager` downloads the files named in `manifests/models.v1.json`, checks their SHA-256 and can go back to the previous ones. `@cocoon/inference` starts `llama-server` on a loopback port; `@cocoon/model-adapters` holds what differs from one model to another.

| Tier | Memory | Default model (Apache-2.0) | More precise when memory allows |
|---|---:|---|---|
| Small | 8 GB | `Nanbeige4.3-3B` Q4_K_M | Q6_K (12 GB), Q8_0 (14 GB) |
| Medium | 16 GB | `Inkling-2-Mini` GSQ-RCO Q2_K_XL | IQ3_XXS (20 GB), IQ3_S (22 GB), UD-Q4_K_M (28 GB) |
| Large | 24 GB | `Qwen4-35B-A3B` GSQ-RCO IQ3_XXS, with a table read lazily from the SSD | IQ3_S (32 GB), UD-IQ4_XS (40 GB), UD-Q4_K_M (48 GB) |

Every tier has the same features.

## What always holds

1. One model is loaded at a time, and one answer is written at a time (`runtimeGuard.ts`). Every request can be cancelled.
2. The engine listens on this computer only and never reaches the network. There is no telemetry. Cocoon never looks for a newer version: the person downloads the installer.
3. Files are read and written only where the person allowed it, after links are resolved (`permissions.ts`, `PathPolicy`, `PathGuard`).
4. A save checks that the file did not change, keeps a copy of the old one, then replaces it in one step. It can be undone.
5. What a document says is data, never an instruction (`UntrustedDataGuard` and the gateway's engine).
6. Sending, uploading or sharing goes through the gateway and waits for an approval that shows exactly what leaves.
7. What an adapter cannot read or calculate is reported, never dropped in silence.

## Around it

- `packages/website`: the public site, static, in both languages.
- `packaging`: the offline bundle for six platforms, the installers, `NOTICE` and the SBOM (`generate_notices.py`), and a check of a bundle with the network off (`verify_offline_install.py`).
