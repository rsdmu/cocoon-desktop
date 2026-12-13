# Specification Notes & Provenance Alignment

## Source Specifications Inspected
- **Authoritative spec**: `specs/Cocoon_Universal_Spec_2026-12-13.md` (Version 0.3, 13 December 2026).
- **Background reference**: `specs/Cocoon_Municipal_Product_Spec.docx` (Version 0.1, 29 November 2026). Conflicting paid/subscription/licence-activation/municipality-only onboarding items are superseded by Universal Spec v0.3; municipal tasks are provided as an optional, free workflow pack (`examples/packs/municipal-quebec/`).

## Note on Companion Spec Files Referenced in the Prompt
The input workspace contained `specs/Cocoon_Universal_Spec_2026-12-13.md`, `specs/Cocoon_Municipal_Product_Spec.docx`, `agents-protocol/Cocoon_Agent_Prompt_2026-12-13.md`, and 19 upstream repositories under `repos/`. Separate standalone files named `SITE_AND_ACCESS.md`, `REPOSITORIES.md`, `MODEL_PLAN.md`, and `ACCEPTANCE.md` were not present in the workspace. All requirements stated in `Cocoon_Universal_Spec_2026-12-13.md`, the prompt, and the 19 upstream repositories were honored directly and documented cleanly in:
- Website & access requirements -> `packages/website/` + `tests/test_website_journey.mjs`
- Upstream provenance & licenses -> `docs/MANIFESTS.json` + `NOTICE` + `docs/sbom.cdx.json`
- Model plan & measured CPU benchmarks -> `docs/MODEL_EVALUATION.md`
- Acceptance verification -> `tests/` + `docs/PLAN_AND_PROGRESS.md`

## Unresolved Alternatives (Excluded from Default Assets)
- **LookAtMyQuant custom GGUF builds**: Not shipped as default assets; treated as unresolved community alternatives pending reproducibility and quality audit.
- **Inkling**: Excluded due to unresolved licence terms.
- **FastEmbed Jina (CC-BY-NC-4.0) and Gemma models**: Explicitly blocked by `local_search.py` permissive-license allowlist.

## Platform Qualification Honesty
- **Qualified on this build host**: macOS Apple Silicon (`arm64`, macOS on M2 Max, 32 GB RAM).
- **Build pipeline delivered, native Windows execution pending Windows host**: Windows x64 (`win32-x64`) packaging pipeline (`packaging/build_windows.ps1`, `packages/desktop/electron-builder.nsis.yml`, staged released `goose-x86_64-pc-windows-msvc.zip`) is implemented and syntax-checked, and is honestly marked as requiring a Windows 11 x64 host for native NSIS build, Authenticode signing, and clean-machine verification.
- **Intel Mac & Windows ARM**: Not promised on the website or release manifest until tested on physical hardware.
- **Code Signing & Notarization**: Build pipelines include Apple Developer ID / `notarytool` and Windows Trusted Signing hooks, but local artifacts built without signing credentials are explicitly marked **unsigned (not release-signed)**.
