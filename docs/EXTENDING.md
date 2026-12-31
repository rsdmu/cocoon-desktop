# Extending Cocoon

## 1. Adding a model

`manifests/models.v1.json` names every model that Cocoon can install, with the address, size and hash of each file. To use another copy of it, start Cocoon with `COCOON_MODELS_MANIFEST=/path/to/models.json`.

Add a variant under `tiers.<small|medium|large>.variants` (with a valid 64-character `sha256`, exact `sizeBytes`, and permissive `license`):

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

Then write the notices again and check the licences:

```bash
python3 packaging/generate_notices.py
python3 scripts/audit_licenses.py
```

### What a model learned (a LoRA file beside it)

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

## 2. Another kind of model

What differs between models is in `packages/model-adapters/src`: the arguments of `llama-server`, the numbers of the sampling, how thinking is asked for. The prompts are not there: they are the same for all, in `packages/gateway/src/engine`. An unknown model takes `genericAdapter`, and most GGUF files need nothing more.

If yours does, write its adapter beside `inklingAdapter.ts`:

```ts
import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import { buildCommonLlamaServerArgs, buildOpenAiChatPayload } from "./genericAdapter.js";
import type { ModelAdapter } from "./types.js";

export const myAdapter: ModelAdapter = {
  id: "my-model",
  family: "my-model",
  buildServerArgs: (ctx) => buildCommonLlamaServerArgs(ctx, { maxContextTokens: 32_768, reasoningFormat: "deepseek" }),
  buildChatPayload: (params) => buildOpenAiChatPayload(params, { temperature: 0.6, topP: 0.95 }),
  normalizeCompletionResponse: normalizeOpenAiCompletionResponse,
};
```

Register it in the constructor of `registry.ts`, and give its `id` as `adapterId` in the manifest and in `MODEL_TIERS` (`packages/shared/src/tiers.ts`).

## 3. Adding a document tool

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
