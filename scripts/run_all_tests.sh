#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== 1. Cocoon Source File Line Limit Check (< 1,000 lines) ==="
python3 scripts/check_line_limits.py

echo "=== 2. License, Provenance & SBOM Compliance Audit ==="
python3 scripts/audit_licenses.py

echo "=== 3. TypeScript Workspace Build ==="
npm run build

echo "=== 4. Word Adapter Tests (safe-docx 0.27.0) ==="
node --test tests/test_word_adapter.test.mjs

echo "=== 5. Website Journey & Accessibility Tests ==="
node --test tests/test_website_journey.mjs

echo "=== 6. Updater, Rollback & Rich TaskCoordinator Tests ==="
node --test tests/test_updater_rollback.mjs

echo "=== 7. Python Policy, Office, Round-Trip Visual, MCP, OCR/Search, Email, Connectors, Inference & E2E Tests ==="
pytest tests/ -v

echo "=== ALL COCOON VERIFICATION CHECKS PASSED ==="
