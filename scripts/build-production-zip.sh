#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

command -v node >/dev/null 2>&1 || { echo "Node.js 20+ is required" >&2; exit 1; }
node -e "import('terser').then(() => process.exit(0)).catch(() => { console.error('Terser is not installed. Run: npm install'); process.exit(1); })"
exec node scripts/build-production.mjs "$@"
