#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Merge main into a branch that was cut before the one-off Prettier baseline commit (U30, 2026-12-25), without
# hand-resolving formatting conflicts.
#
#   scripts/merge-format-baseline.sh               # merge origin/main
#   scripts/merge-format-baseline.sh origin/main   # same, explicit target
#
# The baseline commit only ran `npm run format` (Prettier over src/**/*.{ts,html,scss,json}), so a branch can skip
# its hunks and run the same command instead:
#   1. merge the commit just BEFORE the baseline (ordinary merge; real conflicts stop the script, resolve, re-run);
#   2. merge the baseline with `-s ours`, then run `npm run format` over the merged tree and commit that as the merge
#      result: format(branch + main) is exactly what merging the reformatted files would have produced;
#   3. merge the target normally.
# The baseline commit's sha is the first entry of the target's .git-blame-ignore-revs.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

TARGET="${1:-origin/main}"
cd "$(git rev-parse --show-toplevel)"

[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "working tree not clean — commit first" >&2; exit 1; }
git fetch -q origin 2>/dev/null || true

FMT="$(git show "$TARGET:.git-blame-ignore-revs" 2>/dev/null | grep -E '^[0-9a-f]{40}$' | head -1 || true)"
[ -n "$FMT" ] || { echo "no format baseline listed in $TARGET:.git-blame-ignore-revs" >&2; exit 1; }

if git merge-base --is-ancestor "$FMT" HEAD; then
  echo "already past the format baseline ${FMT:0:8}; merging $TARGET normally"
  exec git merge --no-edit "$TARGET"
fi

want="$(git show "$FMT:package-lock.json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).packages["node_modules/prettier"].version))')"
have="$(npx --no-install prettier --version)"
[ "$want" = "$have" ] || { echo "installed prettier $have, the baseline used $want — run npm ci first" >&2; exit 1; }

echo "1/3 merging ${FMT:0:8}^ (the commit before the format baseline)"
git merge --no-edit "$FMT^"

echo "2/3 merging the format baseline ${FMT:0:8} by reformatting the merged tree"
git merge -s ours --no-commit "$FMT"
npm run --silent format   # two passes: one Prettier pass is not idempotent on some inline templates
git add -u src
git commit --no-verify -q -m "Merge format baseline ${FMT:0:8} (scripts/merge-format-baseline.sh: -s ours + npm run format)"

echo "3/3 merging $TARGET"
git merge --no-edit "$TARGET"
echo "done — check: git diff $TARGET --stat"
