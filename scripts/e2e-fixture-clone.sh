#!/usr/bin/env bash
# Give the seeded repo acme/payments-api a tiny local fixture clone so clone-only
# UI (Onboarding Tour sections, flow 13) renders in e2e. Nothing is fetched and no
# index is built: the tour shows its skeleton.
#
# Usage: scripts/e2e-fixture-clone.sh <pg-container> <pg-user> <pg-db>
# Prints the fixture directory on stdout (the caller removes it when done).
# Only ever point it at an ephemeral e2e database, never the dev DB.
set -euo pipefail
PG_CONTAINER="$1"; PG_USER="$2"; PG_DB="$3"

dir="$(mktemp -d "${TMPDIR:-/tmp}/devdigest-e2e-clone.XXXXXX")"
mkdir -p "$dir/src"
cat >"$dir/package.json" <<'JSON'
{
  "name": "payments-api",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx src/index.ts",
    "test": "vitest run"
  }
}
JSON
cat >"$dir/src/rate-limit.ts" <<'TS'
export function allow(hits: number, limit: number): boolean {
  return hits < limit;
}
TS
cat >"$dir/src/index.ts" <<'TS'
import { allow } from "./rate-limit.js";

export function handle(hits: number): number {
  return allow(hits, 100) ? 200 : 429;
}
TS
git -C "$dir" init -q -b main
git -C "$dir" add -A
git -C "$dir" -c user.name="DevDigest e2e" -c user.email="e2e@devdigest.local" \
  -c commit.gpgsign=false commit -q -m "fixture: payments-api"

updated="$(docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 -tA \
  -v clone_path="$dir" <<'SQL'
UPDATE repos SET clone_path = :'clone_path' WHERE full_name = 'acme/payments-api' RETURNING id;
SQL
)"
[ -n "$updated" ] || { echo "fixture clone: seeded repo acme/payments-api not found" >&2; exit 1; }
echo "$dir"
