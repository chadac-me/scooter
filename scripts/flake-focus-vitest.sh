#!/usr/bin/env bash
# Run a `flake-runner: vitest` focused flake check (see the `flake-focus` job in
# .github/workflows/ci.yml): FLAKE_SPECS ×FLAKE_REPEAT under vitest, filtered by
# `-t FLAKE_PATTERN` unless FLAKE_MODE=contention, merged into one Playwright-shaped
# report at $1 for scripts/flake-focus-report.mjs. Runs from the current directory,
# so the control can call it from a worktree of the base commit.
#
# Exits 1 when any repetition failed, like the Playwright steps it stands in for.
set -uo pipefail

out="$1"
here="$(cd "$(dirname "$0")" && pwd)"
runs="$(mktemp -d)"
filter=()
[[ "${FLAKE_MODE:-targeted}" == targeted ]] && filter=(-t "$FLAKE_PATTERN")

rc=0
for i in $(seq 1 "$FLAKE_REPEAT"); do
  echo "::group::vitest repetition $i/$FLAKE_REPEAT"
  # shellcheck disable=SC2086  # FLAKE_SPECS is a sanitised, space-separated list.
  npx vitest run $FLAKE_SPECS "${filter[@]}" \
    --reporter=default --reporter=json --outputFile.json="$runs/run-$i.json" || rc=1
  echo "::endgroup::"
done

node "$here/vitest-flake-report.mjs" "$runs"/run-*.json >"$out"
exit "$rc"
