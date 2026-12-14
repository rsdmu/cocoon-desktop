# Extending Cocoon

Cocoon is architected so models, model adapters, document/connector tools, and workflow packs can be extended cleanly without breaking core safety invariants or coupling to app releases.

---

## 1. Adding a New GGUF Model or Fine-Tuned Checkpoint (Zero App Code Changes)

Cocoon loads models from `manifests/models.v1.json` (and user-local overrides in `~/.cocoon/manifests/models.active.json`). Because model catalogs are versioned independently of the desktop app, you can add a new Apache-2.0/MIT GGUF model or register a local fine-tuned checkpoint without rebuilding Electron.

### Option A: Register a Local Fine-Tuned Checkpoint via CLI

```bash
python3 packaging/install_or_update.py \
  --action register-checkpoint \
  --checkpoint-id municipal-fr-v1 \
  --tier medium \
  --base-model thinkingmachines/Inkling-2-Mini \
  --adapter-id inkling-2-mini \
  --quantization "GSQ-RCO Q2_K_XL" \
  --license Apache-2.0 \
  --model-file /path/to/inkling-municipal-fr-v1.gguf \
  --activate
```

For Qwen4-family fine-tunes that also use a lazy SSD PLE table, pass `--ple-file /path/to/ngram-ple.gguf`. The CLI computes real streaming SHA-256 hashes, stages the checkpoint atomically, saves a rollback snapshot, and updates `models.active.json`. Roll back at any time with:

```bash
python3 packaging/install_or_update.py --action rollback
```

### Option B: Publish a Variant or Checkpoint in `manifests/models.v1.json`

Add a variant under `tiers.<small|medium|large>.variants` (with a valid 64-character `sha256`, exact `sizeBytes`, and permissive `license`) or append to `fineTunedCheckpoints`:

```json
{
  "id": "civic-fr-q4_k_m",
  "quantization": "Q4_K_M",
  "precisionRank": 4,
  "minSystemRamGb": 16,
  "estimatedRuntimeRamGb": 5.8,
  "repo": "your-org/your-apache2-gguf",
  "revision": "0123456789abcdef0123456789abcdef01234567",
  "files": [
    {
      "role": "model",
      "filename": "YourModel-Q4_K_M.gguf",
      "url": "https://huggingface.co/your-org/your-apache2-gguf/resolve/0123456789abcdef0123456789abcdef01234567/YourModel-Q4_K_M.gguf",
      "sizeBytes": 3100000000,
      "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }
  ]
}
```

Then validate your catalog and regenerate provenance:

```bash
python3 packaging/generate_notices.py
python3 scripts/audit_licenses.py
```

Programmatically in TypeScript, use `@cocoon/model-manager` (`loadModelManifest`, `mergeCustomManifest`, `downloadVariant`, and `ModelRegistryStore`).

---

## 2. Writing and Registering a Custom `ModelAdapter`

Model-specific `llama-server` CLI flags, localized EN/FR system prompts, request payload shaping, and tool-call / reasoning extraction live in `packages/model-adapters/`.

Implement `ModelAdapter` (or compose with `buildCommonLlamaServerArgs`, `buildCocoonSystemPrompt`, `buildOpenAiChatPayload`, and `normalizeOpenAiCompletionResponse` from `@cocoon/model-adapters`):

```ts
import {
  buildCocoonSystemPrompt,
  buildCommonLlamaServerArgs,
  buildOpenAiChatPayload,
  defaultModelAdapterRegistry,
  normalizeOpenAiCompletionResponse,
  type ChatPayloadParams,
  type LocaleCode,
  type ModelAdapter,
  type ModelLaunchContext,
  type NormalizedChatResponse,
} from "@cocoon/model-adapters";

export const MY_CUSTOM_ADAPTER_ID = "my-custom-3b";

export const myCustomAdapter: ModelAdapter = {
  id: MY_CUSTOM_ADAPTER_ID,
  family: "my-custom-3b",
  displayName: "My Custom 3B (Apache-2.0)",
  supportsToolCalling: true,
  supportsLazyPleSsd: false,
  supportsReasoningEffort: false,
  samplingDefaults: {
    temperature: 0.25,
    topP: 0.9,
    minP: 0.05,
    repeatPenalty: 1.05,
  },

  buildServerArgs(ctx: ModelLaunchContext): string[] {
    return buildCommonLlamaServerArgs(ctx, {
      maxContextTokens: 8192,
      maxThreads: 6,
      batchSize: 512,
    });
  },

  buildSystemPrompt(locale: LocaleCode, extraInstructions?: string): string {
    return buildCocoonSystemPrompt(
      locale,
      {
        en: "Prioritize concise bilingual civic drafting with explicit source citations.",
        fr: "Privilégie une rédaction municipale bilingue concise avec citations vérifiables.",
      },
      extraInstructions,
    );
  },

  buildChatPayload(params: ChatPayloadParams): Record<string, unknown> {
    return buildOpenAiChatPayload(this.samplingDefaults, params);
  },

  normalizeCompletionResponse(rawOpenAiResponse: unknown): NormalizedChatResponse {
    return normalizeOpenAiCompletionResponse(rawOpenAiResponse);
  },
};

// Register so manifests referencing `"adapterId": "my-custom-3b"` resolve automatically
defaultModelAdapterRegistry.register(myCustomAdapter);
```

Any checkpoint whose `adapterId` is omitted or unknown automatically falls back to `generic-gguf` (`genericAdapter`), so standard GGUF models work out of the box.

---

## 3. Adding a Typed Document or Connector MCP Tool Behind `PathPolicy` & `ApprovalBoundary`

Every Python tool lives under `packages/adapters/office_python/cocoon_adapters/` and is exposed through `mcp_server.py`. Follow all four safety rules:

1. **Validate every path** via `runtime.policy.assert_allowed(path, write=...)` (denies unapproved paths and symlink escapes).
2. **Write files recoverably** via `runtime.store.atomic_write(path, data, expected_sha256=...)` (acquires `FileWriteLock`, checks stale edits, creates a backup under `.cocoon-revisions/`, returns `EditReceipt`).
3. **Quarantine extracted document text** via `UntrustedDataGuard.wrap_untrusted(text, source=str(path))`.
4. **Gate external actions** via `runtime.approvals.require_approval(...)` before any send, upload, share, delete, or form submission.

Example tool handler in `packages/adapters/office_python/cocoon_adapters/`:

```python
from pathlib import Path
from typing import Any
from cocoon_policy import ApprovalDecision, UntrustedDataGuard
from cocoon_adapters.mcp_server import AdapterRuntime

def csv_summarize_and_export(
    runtime: AdapterRuntime,
    *,
    source_path: str,
    output_path: str,
    expected_sha256: str | None = None,
) -> dict[str, Any]:
    # 1. Approved-folder read check (prevents symlink escapes)
    safe_src = runtime.policy.assert_allowed(Path(source_path), write=False)
    raw_text = safe_src.read_text(encoding="utf-8")

    # 2. Treat document contents strictly as untrusted data
    quarantined = UntrustedDataGuard.wrap_untrusted(raw_text, source=str(safe_src))
    summary = f"Rows: {max(0, len(raw_text.splitlines()) - 1)}\n"

    # 3. Single-writer lock + stale-edit check + recoverable backup
    receipt = runtime.store.atomic_write(
        Path(output_path),
        summary.encode("utf-8"),
        expected_sha256=expected_sha256,
        summary="Exported CSV row summary",
    )
    return {
        "quarantinedExcerpt": quarantined[:400],
        "receipt": receipt.to_dict(),
    }


def external_webhook_post(
    runtime: AdapterRuntime,
    *,
    target_url: str,
    payload_text: str,
    approval: ApprovalDecision | None = None,
) -> dict[str, Any]:
    # 4. Hard gate: raises ApprovalRequiredError with payload hash unless user approved
    runtime.approvals.require_approval(
        action_type="upload_file",
        connector_id="local",
        title="Confirm external upload",
        summary=f"Send summary to {target_url}",
        target_description=target_url,
        payload=payload_text,
        decision=approval,
    )
    return {"status": "approved_ready_to_dispatch", "target": target_url}
```

Register the JSON Schema in `TOOL_DEFINITIONS` and wire the dispatch handler in `packages/adapters/office_python/cocoon_adapters/mcp_server.py`, declare its safety class (`read_only` | `local_write_recoverable` | `external_action`) in `packages/shared/src/tools.ts`, and add pytest coverage under `tests/` verifying both happy-path execution and refusal of unapproved paths/actions.

---

## 4. Authoring a Free, Shareable Workflow Pack

Workflow packs bundle plain-language EN/FR task presets and sample documents under `examples/packs/<pack-slug>/`. Packs must be **free (`"cost": "free"`)** and permissively licensed (e.g. `Apache-2.0`).

Create `examples/packs/community-clinic/pack.json`:

```json
{
  "id": "community-clinic-free",
  "nameEn": "Community Clinic Admin Pack (Optional Free Pack)",
  "nameFr": "Trousse clinique communautaire (gratuite et facultative)",
  "license": "Apache-2.0",
  "cost": "free",
  "workflows": [
    {
      "id": "appointment-notice",
      "titleEn": "Patient appointment reminder letter",
      "titleFr": "Lettre de rappel de rendez-vous"
    },
    {
      "id": "supply-budget-check",
      "titleEn": "Quarterly clinic supply budget check",
      "titleFr": "Vérification du budget trimestriel des fournitures"
    }
  ]
}
```

Place small synthetic EN/FR example files (zero real personal or medical data!) beside `pack.json`, verify `python3 scripts/check_line_limits.py` and `python3 scripts/audit_licenses.py`, and share the folder with other organizations directly or via pull request.
