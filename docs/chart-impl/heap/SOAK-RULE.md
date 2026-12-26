# HEAP soak pass rule (written 26 December 2026, before the run)

**Question:** does the time-driven retained-heap growth level off?

**The bar this rule is taken from.** `CH-0.sustained` in `docs/CHARTING_IMPLEMENTATION_PLAN.md` §6.6: "subscriptions return to baseline; no monotonic heap growth over 3 samples". The samples are `Runtime.getHeapUsage().usedSize` after CDP `HeapProfiler.collectGarbage`, 10 minutes apart. The soak applies that same test unchanged. It counts the same bytes, takes no bytes out and adds no tolerance.

## Run

- `tools/visual-review/heap-soak/heap-soak.sh`, the `e2e/chart-heap-quiet.spec.ts` rotating flag-on case.
- Mocks only, bundled Chromium, 1440×900 at DPR 2.
- 240 minutes. Quotes at 1 Hz, counted inside the page. A layout switch every 30 s with two fresh script keys, alternating H1 and M15.
- A forced GC and a `usedSize` reading every 10 minutes, 24 readings in all.
- No snapshot until after the 240-minute reading. V8 space statistics are logged with no per-compile tracing.

## Validity (all must hold, or the run is INVALID and decides nothing)

1. All 24 readings are present, at 10, 20 … 240 minutes.
2. In every 10-minute interval the page received 600 quote frames, ±5%, by its own WebSocket count.
3. The document count is the same at every reading (no reload). No mock poll failures.

## Pass rule: "levels off"

1. **Subscriptions:** every layout switch check passes and every subscription comparison returns to baseline, as in the 30-minute bar.
2. **Readings:** apply the bar's test to every window of three consecutive readings in the last hour: (180, 190, 200), (190, 200, 210), (200, 210, 220), (210, 220, 230) and (220, 230, 240). **No window may be strictly increasing.** One rising window means DOES NOT LEVEL OFF.

`tools/visual-review/chart-heap-soak.mjs` evaluates this rule and nothing else. It also reports, without changing the verdict:

- the (10, 20, 30) window, which is the CH-0.sustained bar itself;
- the per-interval deltas;
- the first-hour and last-hour least-squares slopes;
- the net change.

## What a pass does and does not mean

- **LEVELS OFF** means the growth is bounded by the bar's own test once the run has settled. It does **not** make CH-0.sustained Met. That exit is still the 30-minute observation and its three readings at 10, 20 and 30 minutes, which keeps failing.
- A pass is evidence for the owner of the bar. Changing the bar to a settled-window test would be an owner decision, recorded as such.
- **DOES NOT LEVEL OFF** leaves CH-0.sustained Open with the growth still attributed to V8's own bookkeeping and no app retainer found.
