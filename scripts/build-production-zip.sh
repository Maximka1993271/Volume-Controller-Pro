#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_DIR"

command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required" >&2; exit 1; }
if [[ " $* " != *" --no-minify "* ]]; then
  node -e "import('terser').then(() => process.exit(0)).catch(() => { console.error('Terser is not installed. Run: npm install, or pass --no-minify for an offline package.'); process.exit(1); })"
fi
exec node developer/scripts/build-production.mjs "$@"
