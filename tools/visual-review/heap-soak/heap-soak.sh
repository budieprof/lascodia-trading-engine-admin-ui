#!/usr/bin/env bash
# HEAP 4-hour soak (coordinator 26 Dec): does the time-driven growth level off?
# Quiet rotating flag-on case, mocks only, bundled Chromium, quotes 1 Hz counted in
# the page, a layout switch every 30 s, forced GC + usedSize every 10 min, one
# heap snapshot only after the last reading. Rule: docs/chart-impl/heap/SOAK-RULE.md.
# NOT queued. Run either under the lock (/tmp/lascodia-heavy.sh tools/visual-review/heap-soak/heap-soak.sh)
# or, if the coordinator overrides OPERATOR.md's long-run rule, outside it with nice.
set -u
cd "$(dirname "$0")/../../.."
MIN=${HEAP_SOAK_MINUTES:-240}
B=tmp/heap-soak; mkdir -p $B; rm -rf $B/run
log() { echo "$* $(date -u +%FT%TZ)" >> $B/progress.log; }
free_gb() { df -g /System/Volumes/Data | awk 'NR==2{print $4}'; }
free_pct() { memory_pressure 2>/dev/null | awk -F': ' '/free percentage/{gsub("%","",$2); print $2+0}'; }
log "start head $(git rev-parse --short=8 HEAD) minutes $MIN disk $(free_gb)G mem free $(free_pct)%"
[ "$(free_gb)" -ge 14 ] || { log "abort: under 14 GB disk"; exit 75; }
[ "$(free_pct)" -ge 30 ] || { log "abort: under 30% free memory"; exit 75; }
env CHART_SUSTAINED=1 CHART_HEAP_MINUTES=$MIN CHART_HEAP_SOAK=1 CHART_HEAP_COUNT_QUOTES=1 \
  CHART_HEAP_GCTRACE=spaces CHART_HEAP_SNAPSHOTS=$MIN CHART_HEAP_MIN_FREE_GB=14 DEBUG=pw:browser \
  node_modules/.bin/playwright test --config playwright.heap.config.ts --output $B/run \
  -g 'heap quiet harness rotating scripts flag on for 30 minutes' --reporter=list > $B/run.log 2>&1 &
PW=$!
# Watchdog: memory use of the run every minute; stop it (never anything else)
# if free memory stays under 15% for 3 minutes or disk falls under 10 GB.
low=0
while kill -0 $PW 2>/dev/null; do
  sleep 60
  rss=$(ps -A -o rss=,command= | grep -E 'ms-playwright|playwright test|chart-heap-static' | grep -v grep | awk '{s+=$1} END {print int(s/1024)}')
  fp=$(free_pct); fg=$(free_gb)
  echo "$(date -u +%FT%TZ) rssMB=$rss memFree=$fp% diskGB=$fg" >> $B/resources.log
  if [ "${fp:-100}" -lt 15 ]; then low=$((low+1)); else low=0; fi
  if [ $low -ge 3 ] || [ "${fg:-99}" -lt 10 ]; then log "watchdog stop: memFree $fp% disk ${fg}G"; pkill -TERM -P $PW; kill $PW; break; fi
done
wait $PW; log "playwright exit $?"
node tools/visual-review/chart-heap-gctrace.mjs --samples=$((MIN/10)) $B/run.log > $B/run.gctrace.json 2>> $B/progress.log
node tools/visual-review/chart-heap-soak.mjs $B/run.log > $B/verdict.json 2>> $B/progress.log
log "verdict $(python3 -c "import json;print(json.load(open('$B/verdict.json'))['verdict'])" 2>/dev/null)"
gzip -f $B/run.log
log done
