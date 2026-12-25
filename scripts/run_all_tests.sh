#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== 1. Cocoon Source File Line Limit Check (< 1,000 lines) ==="
python3 scripts/check_line_limits.py

echo "=== 2. License, Provenance & SBOM Compliance Audit ==="
python3 scripts/audit_licenses.py

echo "=== 3. TypeScript Workspace Build (Packages + Vite Renderer) ==="
npm run build

echo "=== 3b. Code Health, Style, Interface, Harness & Gateway ==="
npm run test:health
npm run test:style
npm run test:ui
npm run test:harness
npm run test:gateway

echo "=== 4. Hardware Detection & Precision Selector Tests ==="
node --test tests/test_hardware_detection.mjs

echo "=== 5. Versioned Model Manager, Verified Download & Rollback Tests ==="
node --test tests/test_model_manager.mjs

echo "=== 6. Model Adapter Tests (Nanbeige4.3 / Inkling-2-Mini / Qwen4 Lazy PLE) ==="
node --test tests/test_model_adapters.mjs

echo "=== 7. Word Adapter Tests (safe-docx 0.27.0) ==="
node --test tests/test_word_adapter.test.mjs
node --test tests/test_word_replace.test.mjs

echo "=== 8. Website Journey & Accessibility Tests ==="
node --test tests/test_website_journey.mjs

echo "=== 9. Updater, Rollback, Streaming, Unified Registry Tests ==="
node --test tests/test_updater_rollback.mjs
node --test tests/test_streaming_and_tool_loop.mjs
node --test tests/test_one_model.mjs
node --test tests/test_registry_sync.mjs

echo "=== 10. Python Runtime Bundlers, Policy, Office, Round-Trip Visual, MCP, Live llama-server b13171, Live GUI & E2E Tests ==="
pytest tests/ -v

echo "=== ALL COCOON VERIFICATION CHECKS PASSED ==="
