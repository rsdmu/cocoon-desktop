# Notes on the specification

The specification is `specs/Cocoon_Universal_Spec_2026-12-13.md` (0.3), outside this repository. It replaces the municipal draft of November 2026: no payment, no licence key, no onboarding for cities only. The municipal tasks are a free, optional pack (`examples/packs/municipal-quebec/`).

- Provenance and licences: `docs/MANIFESTS.json`, from which `NOTICE` and `docs/sbom.cdx.json` are generated.
- Measurements: `docs/MODEL_EVALUATION.md` and `docs/VM_TEST_REPORT.md`.
- Left out of the default files: LookAtMyQuant builds (provenance not verified), Jina (CC-BY-NC-4.0) and Gemma embedding models (refused by `local_search.py`).
- Goose was removed on 2026-12-24: `llama-server` and Cocoon's own code do all it was used for, and it was a second engine to ship, sign and audit.
