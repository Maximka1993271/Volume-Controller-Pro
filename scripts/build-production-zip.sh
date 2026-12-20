#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_DIR"

command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required" >&2; exit 1; }
if [[ " $* " == *" --minify "* ]]; then
  node -e "import('terser').then(() => process.exit(0)).catch(() => { console.error('Optional Terser minification requested but Terser is not installed.'); process.exit(1); })"
fi
exec node developer/scripts/build-production.mjs "$@"
