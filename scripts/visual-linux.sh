#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Run the visual-regression spec (e2e/v2-pages.visual.spec.ts) in Linux, on a Mac, with no hosted CI.
#
# The committed baselines (e2e/__screenshots__/v2-pages.visual.spec.ts/) are Linux renders: macOS font antialiasing
# diffs every page against them, so the spec cannot be checked or refreshed natively on the laptop. This script runs
# it inside the official Playwright image for the repo's Playwright version (Ubuntu 24.04 "noble", the OS the CI jobs
# are pinned to), with the same settings CI uses (CI=1 → 1 worker, 2 retries, list + html reporters).
#
#   scripts/visual-linux.sh            # check: compare against the committed baselines (exit 1 on any diff)
#   scripts/visual-linux.sh check      # same
#   scripts/visual-linux.sh update     # regenerate the baselines (--update-snapshots) — review before committing
#   scripts/visual-linux.sh check --chart  # offline chart-only suite on an isolated server
#   scripts/visual-linux.sh check -g positions   # extra arguments go to `playwright test`
#
# The repo is bind-mounted at /work. node_modules and .angular/cache live in Docker volumes named after this
# checkout, so the Mac's own node_modules is never touched (and never used). `npm ci` re-runs only when
# package-lock.json changes. The npm cache is a shared volume, so a second checkout installs from it.
# On a diff, test-results/ holds <name>-expected / -actual / -diff PNGs; playwright-report/ the HTML report.
#
# Env: VISUAL_PLATFORM (default: Docker's native one, linux/arm64 on Apple silicon; linux/amd64 renders like the
# x86_64 hosted runners but runs under emulation and is far slower), VISUAL_MEMORY (default 10g; ng serve's dev build was OOM-killed at 6g, and on 2026-12-24 — ~5 GB RSS plus Chromium — by the container memory cgroup at 9g mid-run, showing as ERR_CONNECTION_REFUSED on every later page).
# Runs under the laptop's heavy-job lock (/tmp/lascodia-heavy.sh, or VISUAL_HEAVY_WRAPPER) when present: `ng serve`
# + Chromium is heavy.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

MODE="${1:-check}"
case "$MODE" in
  check | update) shift || true ;;
  -h | --help) sed -n '2,23p' "$0"; exit 0 ;;
  -*) MODE=check ;;
  *) echo "usage: $0 [check|update] [playwright args...]" >&2; exit 2 ;;
esac

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"

command -v docker >/dev/null || { echo "docker not found — install/start Docker Desktop" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running" >&2; exit 1; }

PW_VERSION="$(node -p "require('./package-lock.json').packages['node_modules/@playwright/test'].version" 2>/dev/null ||
  sed -n '/"node_modules\/@playwright\/test"/,/version/ s/.*"version": "\([^"]*\)".*/\1/p' package-lock.json | head -1)"
[ -n "$PW_VERSION" ] || { echo "cannot read the @playwright/test version from package-lock.json" >&2; exit 1; }
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"

MEM_BYTES="$(docker info --format '{{.MemTotal}}')"
if [ "${MEM_BYTES:-0}" -lt $((9 * 1024 * 1024 * 1024)) ]; then
  echo "Docker has $((MEM_BYTES / 1024 / 1024)) MiB; ng serve + Chromium needs ~9 GiB — raise it in Docker Desktop" >&2
  exit 1
fi

KEY="$(printf '%s' "$REPO" | shasum | cut -c1-8)"
NM_VOL="lascodia-ui-visual-nm-$KEY"
NG_VOL="lascodia-ui-visual-ngcache-$KEY"
NPM_VOL="lascodia-ui-visual-npm-cache"
PLATFORM_ARGS=()
[ -n "${VISUAL_PLATFORM:-}" ] && PLATFORM_ARGS=(--platform "$VISUAL_PLATFORM")

ISOLATION=()
PW_ARGS=(e2e/v2-pages.visual.spec.ts)
if [ "${1:-}" = --chart ]; then
  shift
  # The chart harness owns a private dev server and blocks unmocked requests.
  # Neither the image nor the package install may reach the network.
  ISOLATION=(--network none --pull never -e npm_config_offline=true -e CHART_VISUAL=1 -e NG_BUILD_MAX_WORKERS=1)
  PW_ARGS=(--config playwright.chart.config.ts e2e/chart-dense.visual.spec.ts)
fi
[ "$MODE" = update ] && PW_ARGS+=(--update-snapshots)
PW_ARGS+=("$@")

echo "▸ $MODE · $IMAGE ${VISUAL_PLATFORM:-(native platform)} · repo $REPO"

# Inside the container: install (if the lockfile changed), then run the spec. Plain `npm ci` cannot remove a volume
# mount point, so the volume is emptied first and npm ci fills it.
INNER='set -euo pipefail
echo "node $(node -v) · npm $(npm -v) · $(uname -m) · $(. /etc/os-release; echo "$PRETTY_NAME")"
LOCK_SUM="$(sha256sum package-lock.json | cut -d" " -f1)-$(node -v)-$(uname -m)"
if [ "$(cat node_modules/.visual-linux-lock 2>/dev/null)" != "$LOCK_SUM" ]; then
  echo "▸ npm ci (Linux node_modules volume)"
  find node_modules -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  npm ci --no-audit --no-fund
  echo "$LOCK_SUM" > node_modules/.visual-linux-lock
fi
if [ "${CHART_VISUAL:-}" = 1 ]; then
  exec node_modules/.bin/playwright test "$@"
fi
# The same `npm start` the config'"'"'s webServer would run, started here because a cold webpack dev build in the
# container takes longer than its 120 s timeout; E2E_BASE_URL then tells playwright.config.ts not to start one.
echo "▸ npm start (ng serve :4200, log in test-results/visual-linux-ng-serve.log)"
mkdir -p test-results
npm start > test-results/visual-linux-ng-serve.log 2>&1 &
NG_PID=$!
trap "kill $NG_PID 2>/dev/null || true" EXIT
for _ in $(seq 1 180); do
  curl -fs -m 60 -o /dev/null http://localhost:4200/ && break
  kill -0 $NG_PID 2>/dev/null || { tail -40 test-results/visual-linux-ng-serve.log; echo "ng serve exited" >&2; exit 1; }
  sleep 5
done
curl -fsS -m 60 -o /dev/null http://localhost:4200/ || { tail -40 test-results/visual-linux-ng-serve.log; echo "ng serve not up after 15 min" >&2; exit 1; }
echo "▸ npx playwright test $*"
E2E_BASE_URL=http://localhost:4200 npx playwright test "$@"'

# NODE_OPTIONS: node sizes its default heap from the container'"'"'s memory (~1/4), smaller than on a 16 GB Mac or CI
# runner — the Angular compiler worker died of JS heap OOM without it.
RUN=(docker run --rm --init --ipc=host ${ISOLATION[@]+"${ISOLATION[@]}"} ${PLATFORM_ARGS[@]+"${PLATFORM_ARGS[@]}"} --memory "${VISUAL_MEMORY:-10g}"
  -e CI=1 -e NG_CLI_ANALYTICS=false -e npm_config_update_notifier=false -e NODE_OPTIONS=--max-old-space-size=4096
  -v "$REPO:/work" -v "$NM_VOL:/work/node_modules" -v "$NG_VOL:/work/.angular/cache" -v "$NPM_VOL:/root/.npm"
  -w /work "$IMAGE" bash -c "$INNER" visual-linux "${PW_ARGS[@]}")

if [ "${#ISOLATION[@]}" -gt 0 ]; then
  # Compile natively to avoid exhausting the VM on Angular. Linux owns all
  # browser rendering and snapshot comparison. Keep both under the same lock.
  RUN=(bash -ec '
    NG_BUILD_MAX_WORKERS=2 NG_CLI_ANALYTICS=false npm_config_offline=true node_modules/.bin/ng build \
      --configuration development --source-map=false --output-path tmp/chart-visual
    exec "$@"
  ' chart-visual "${RUN[@]}")
fi

HEAVY="${VISUAL_HEAVY_WRAPPER:-/tmp/lascodia-heavy.sh}"   # any wrapper of the same lock
if [ -x "$HEAVY" ]; then
  "$HEAVY" "${RUN[@]}"
else
  "${RUN[@]}"
fi
