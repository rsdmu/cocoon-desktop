#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

echo "=== 1. Cocoon Source File Line Limit Check (< 1,000 lines) ==="
python3 scripts/check_line_limits.py

echo "=== 2. TypeScript Workspace Build ==="
npm run build

echo "=== 3. Word Adapter Tests (safe-docx 0.27.0) ==="
node --test tests/test_word_adapter.test.mjs

echo "=== 4. Website Journey & Accessibility Tests ==="
node --test tests/test_website_journey.mjs

echo "=== 5. Python Policy, Office, OCR/Search, Email, Connectors, Inference & E2E Tests ==="
pytest tests/ -v

echo "=== ALL COCOON VERIFICATION CHECKS PASSED ==="
