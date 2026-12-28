# Extending Cocoon

Cocoon is architected so models, model adapters and document tools can be extended cleanly without breaking core safety invariants or coupling to app releases.

---

## 1. Adding a Model

`manifests/models.v1.json` names every model that Cocoon can install, with the address, size and hash of each file. To use another copy of it, start Cocoon with `COCOON_MODELS_MANIFEST=/path/to/models.json`.

Add a variant under `tiers.<medium|large>.variants` (with a valid 64-character `sha256`, exact `sizeBytes`, and permissive `license`):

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

### Option C: Add What a Model Learned (a LoRA File Beside It)

A training that leaves the published model as it is ships as one small GGUF adapter. Add it to the `files` of the version it was trained on, with the role `tuning`:

```json
{
  "role": "tuning",
  "filename": "cocoon-inkling-2-mini-1.gguf",
  "url": "https://huggingface.co/your-org/your-training/resolve/0123456789abcdef0123456789abcdef01234567/cocoon-inkling-2-mini-1.gguf",
  "sizeBytes": 210000000,
  "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

- One such file per version. Another training takes another file name.
- Cocoon installs the model first, then this file, and checks the hash of each. If the second one does not arrive whole, the model works without it.
- The way back in Settings puts it off, an upgrade puts it on again. Neither downloads anything twice.
- To try a file that is in no manifest, start Cocoon with `COCOON_TUNING_PATH=/path/to/file.gguf`. Empty, it starts the model without any.

Programmatically in TypeScript, use `@cocoon/model-manager` (`loadModelManifest`, `downloadVariant` and `ModelRegistryStore`).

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

## 3. Adding a Document Tool

Python tools live in `packages/adapters/office_python/cocoon_adapters/`. The app calls them through `cli.py`; `mcp_server.py` offers them to other programs.

1. Read a file with `policy.resolve_and_check(path)`: it refuses what the person did not allow, links included.
2. Write with `store.write_bytes(path, data, summary=..., expected_sha256=...)`: it locks the file, refuses a stale edit, keeps a copy and returns a receipt.
3. Wrap the text of a document with `UntrustedDataGuard.wrap_untrusted_document(text, source_path=str(path))`.
4. Never send anything from here. What leaves the computer belongs to a connector of the gateway, behind an approval (see [AGENTS.md](../AGENTS.md)).

Add the command to `_build_handlers` in `cli.py` and test both the work and the refusal of a path that was not allowed. Plugins are the other way to add tools: see [PLUGINS.md](PLUGINS.md).

---

## 4. Turning Speech Into Words

`packages/desktop/src/main/services/voice/` starts any program that answers `GET /health` and `POST /v1/audio/transcriptions` (a WAV in `file`, `{"text": …}` back). `manifests/voice.v1.json` names it: the engine of the assistant, with the files of Cohere Transcribe 2 Nano. `COCOON_VOICE_MANIFEST` names another file. When the program is not among those that Cocoon ships, no microphone is shown: in a checkout, give the whole path of a program in a file of your own.

```json
{
  "id": "…", "repo": "…", "revision": "…", "quantization": "…",
  "program": "name-of-the-program",
  "keyName": "THE_VARIABLE_IN_WHICH_IT_READS_ITS_KEY",
  "args": ["--server", "-m", "{model}"],
  "files": [{ "role": "model", "filename": "…", "url": "…", "sizeBytes": 0, "sha256": "…" }]
}
```

- `{model}` in `args` is the file of that role. Cocoon adds `--host 127.0.0.1 --port N`.
- The files come after a yes, are checked by their hash, and stand in `models/voice/` of the data folder. They leave with the app.
- The program must want its key and keep nothing: what it prints is thrown away, the sound is only in memory.

`node tests/gateway/_voice.mjs <folder>` makes a stand-in program and prints the path of its manifest.
