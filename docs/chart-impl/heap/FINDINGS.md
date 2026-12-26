# CH-0.sustained heap findings (HEAP track)

25 December 2026 · branch `feat/chart-heap` · app `14030bab` (the `feat/chart-readability` head: Codex's script-key fix `c6db82d2` plus the main merge) · harness `0ad6eee0`

## Verdict

**No application-owned retainer was found. CH-0.sustained stays Open.** Updated 26 December by the quiet control (below): removing every Playwright evaluate and poll from the window changes nothing, the code and trusted growth does not track the repeat-compile count, no function is in a deopt loop, and 60 minutes show no plateau.

The 30-minute gate still fails: retained heap after forced GC rises at all three samples in both flag states. The growth is not in application objects. It splits into three parts, with every byte accounted for in V8's own space statistics:

1. **V8 compiled code and its metadata: about 75%.** This is code space plus trusted space. The tiering compilers (Maglev and Turbofan) keep compiling functions that already exist. The number of functions stays flat.
2. **V8 `dependent_code` weak lists on object shapes: about 14%.** These lists record which optimized code depends on which shape. They grow with code churn.
3. **One fixed Map resize: about 8%.** Angular's `TRACKED_LVIEWS` view registry doubles once, from 4,096 to 8,192 slots. By V8's own table rules this happens once and then stops (proof below).

Application JavaScript objects (objects, closures, strings, numbers and shapes) changed by **+1,536 bytes off and −1,124 bytes on** over 20 minutes. Arrays other than that table changed by +2,132 and −592 bytes. Subscriptions, observers, scheduler jobs, script layers, forming keys, DOM nodes and listeners all returned to baseline in every sample.

No `app-fix(heap):` commit was made because there is nothing in the app to fix. The bar, the measurement, the run length, the GC timing and what is counted are unchanged.

## Method

- **Build.** `ng build --configuration development --source-map=false --output-path tmp/chart-visual`, the same recipe as `scripts/visual-linux.sh` and Codex's runs. It was served by `e2e/support/chart-heap-static.cjs` on a private `127.0.0.1:4390`.
- **Isolation.** `playwright.heap.config.ts` uses the same isolation as `playwright.chart.config.ts`: a proxy to `127.0.0.1:9` with only the static server bypassed. The `chartDenseEngine` mock answers every `localhost:5081` route and socket inside Playwright. No browser touched :8080, app.codiapay.com or the live tunnel.
- **Test.** Unchanged `e2e/chart-sustained.spec.ts` rotating cases: 30 real minutes, a quote every second, a layout switch every 30 seconds with two fresh script keys, and alternating M15 and H1. Each sample is `HeapProfiler.collectGarbage` followed by `Runtime.getHeapUsage().usedSize` at minutes 10, 20 and 30. The only spec change logs the wall time before each forced GC.
- **Attribution, diagnostic only.**
  - `CHART_HEAP_GCTRACE=1` adds `--js-flags=--trace-gc --trace-gc-verbose --trace-gc-ignore-scavenger --trace-opt --trace-deopt`. It prints and does not change allocation. `DEBUG=pw:browser` captures the renderer's stdout.
  - `tools/visual-review/chart-heap-gctrace.mjs` reads V8's per-space `used` figures after the last collection of each forced GC. It also counts tier-up and deoptimization events between samples.
  - `CHART_HEAP_DIAGNOSTICS=1` takes three snapshots per chart run, always after the measurement. `tools/visual-review/chart-heap.mjs` analyses them, and now reports each tracked Map's V8 capacity.
  - `tools/visual-review/chart-heap-math.mjs` models V8's `OrderedHashTable` growth.
  - All six raw snapshots were analysed and then deleted. None is in Git.
- **Scheduling.** Each case ran in its own browser through one `/tmp/lascodia-heavy.sh tmp/heap-long.sh` invocation. Between cases the script stopped whenever a release job was waiting. The first start at 13:50Z was abandoned after 13 seconds for a release gate. The cases ran 15:54–16:24Z (off) and 16:24–16:54Z (on). The empty control waited for releases; see its section.

## Runs

| Run | sha | Flag | Variant | 10 min | 20 min | 30 min | Change | Gate |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| HEAP 1 | app `14030bab`, harness `0ad6eee0` | off | rotating keys, GC trace + snapshots | 47,539,756 | 47,883,144 | 48,196,696 | **+656,940** | failed: monotonic |
| HEAP 2 | same | on | rotating keys, GC trace + snapshots | 48,373,344 | 48,782,916 | 49,153,396 | **+780,052** | failed: monotonic |
| HEAP 3 | same | on traffic | empty-route control | not run | | | | yielded to a release job at 16:54Z and was superseded by the quiet control |
| HEAP 4 | app `14030bab`, harness feat/chart-heap | on | rotating keys, **quiet driver**, GC trace, 60 min | 49,416,596 | 49,787,784 | 50,084,616 | **+668,020** | failed: monotonic |
| Codex | app `c6db82d2` | off / on | rotating keys | 46,216,132 / 47,013,040 | | 46,806,524 / 47,698,136 | +590,392 / +685,096 | failed |
| Codex | app `c6db82d2` | on traffic | empty-route control | 1,270,052 | | 1,280,024 | +9,972 | failed |
| Codex | app `c6db82d2` | off | fixed keys, `--jitless` | 38,424,276 | 37,374,548 | 38,376,300 | −47,976 | passed (interpreter only) |

The HEAP runs completed 1,796 and 1,795 ticks, 62 key pairs (through `mine:226`) and 3,321 and 3,412 requests. All 30 subscription comparisons and the final check passed, with no poll failures. Every sample showed one pane, two series, two script layers, two forming keys, zero warm or resyncing sessions and one realtime observer. DOM nodes stayed at 8,002 off and 8,071 on. JS listeners stayed at 1,168 off and 1,200–1,205 on; the 1,205 sample had two reads in flight. The baseline was one EURUSD price room and six scheduler jobs.

Evidence: [heap-spaces.json](../evidence/heap-spaces.json) (samples, V8 spaces, tier-up counts, snapshot categories, tables, survivors and paths).

## Where the bytes are (minutes 10→30)

V8 `--trace-gc-verbose` after each forced GC. V8 reports in KB, so values are to ±1 KB. Its "All spaces used" matches the gated `usedSize` change within 0.7% off and 3.5% on.

| Space | Off | On | What the snapshot finds there |
| --- | ---: | ---: | --- |
| Code space | +210,944 | +236,544 | `InstructionStream` +211,872 off, +240,672 on |
| Trusted space | +294,912 | +356,352 | Code metadata (Code, deoptimization data, position tables) of the same compilations |
| Old space | +155,648 | +159,744 | `WeakArrayList` +94,124 / +100,744, `TRACKED_LVIEWS` table +57,344 / +57,344, remainder ≈ +4 KB / +2 KB |
| Large object | 0 | 0 | — |
| **All spaces** | **+661,504** | **+752,640** | gated `usedSize`: +656,940 / +780,052 |

V8 snapshot shallow bytes by node type over the same interval:

| Type | Off | On |
| --- | ---: | ---: |
| code (V8 internal: streams, Code, SFI, feedback, WeakArrayList) | +508,452 | +600,048 |
| array | +59,476 | +56,752 |
| object | +844 | −516 |
| closure | +416 | −248 |
| strings (all kinds) | −12 | +132 |
| number | +264 | −240 |
| object shape | +24 | −252 |
| native (Blink, **not** in `usedSize`) | +1,169,296 | +1,182,860 |

### Growing constructors and retaining paths

- **Application constructors: none grow.** All watched app types held one instance per sample: page, host, script engine, display layer, label metrics, loader, scheduler, undo history and replay sessions. There were two `ScriptRenderer`s and nine `ResizeObserver`s. `OperatorSubscriber` and `Subscription` counts were flat.
  - The largest growing named constructor was `Object`: +11 instances, +312 bytes off. It was reached only through the synthetic root.
  - The others were one-instance noise: `Array` +7 (112 bytes, `GENERATED_COMP_IDS → Map.table` of the Lucide icons), Zone `ZoneTask` +2 (112 bytes, an SVG blur listener), `Error` +2 and `Arguments` +2.
- **New objects that survived (absent at 10 min, present at 20 and 30).** Off: 3 objects (56 bytes) and 3 arrays (2,872 bytes). On: 6 objects (148 bytes) and 2 arrays (548 bytes).
  - The largest survivors were rehashed tables of bounded maps: Angular's `AnimationRendererFactory._rendererCache` (1,812 bytes), a `compareTitle` WeakMap and Angular's `handledEventElements` WeakMap (532 bytes).
  - Two to three Lightweight Charts axis-text cache entries survived via `ChartHostComponent.chart → … → rt.Ls → Map.table` (40–60 bytes). That cache evicts its oldest entry at 200; `TextMetrics` read 60/62/64 off and 21/24/26 on.
- **Code.** 161 instruction streams off (276,544 bytes) and 174 on (293,952 bytes) were new at 20 minutes and still alive at 30.
  - Each is owned by a long-lived function: a prototype method or module-scope function, one stream per path.
  - The largest: `ChartHostComponent.scriptLayers → ScriptLayers.prototype.sync → Code → InstructionStream` (14,336), Playwright's `__pwWebSocketBinding … innerSerialize` (12,000), `ChartScriptEngine.prototype.landRun` (10,272) and `PineLayersPrimitive … buildPlot` (8,128), then Angular `writeToDirectiveInput` and Lightweight Charts internals.
  - These are compiled versions of functions that always exist. A growing app collection does not hold them. `BytecodeArray` (one per function) stayed at 8,727 → 8,736 off and 8,824 → 8,840 on.
- **Old-space tables.**
  - `ChartHostComponent.container → … → TRACKED_LVIEWS → Map.table` grew from 57,364 to 114,708 bytes at minute 30 in both runs. The graph edges stayed at 2,122 off and 2,137 on.
  - `system / WeakArrayList` grew by 3,642 → 3,777 off and 3,957 → 4,119 on. These are V8's per-shape `dependent_code` lists and the isolate script list.

## Why each part is not an application retainer

### 1. Compiled code keeps growing because V8 recompiles, not because of the app

Tier-up between samples, from `--trace-opt`:

| Interval | Compiles off (Maglev + Turbofan) | First time for that function | Repeats | Deopts | Code invalidated at GC |
| --- | ---: | ---: | ---: | ---: | ---: |
| warm-up → 10 min | 6,004 | 1,763 | 4,241 | 91 | 358 |
| 10 → 20 min | 4,787 | 231 | 4,556 | 69 | 299 |
| 20 → 30 min | 5,257 | 133 | 5,124 | 44 | 334 |

The flag-on run had the same shape: 1,869 → 221 → 139 first-time compiles, and 3,712 → 4,958 → 4,904 repeats.

- **First-time compilation is dying out** (1,763 → 231 → 133). The set of distinct functions has nearly stopped growing.
- **Repeats are V8's steady state.** About 115 incremental mark-compacts ran in 30 minutes, about one every 16 seconds. Each one invalidates optimized code whose embedded weak objects died ("embedded weak objects cleared", 300–430 per interval). Freshly created closures also re-tier. The most-recompiled functions were rebuilt about 115 times each, matching the GC count. They include Playwright's fake-clock `timerFound`, which has nothing to do with the app.
- **Retained code is slowing down too.** Code space grew +121,856 then +89,088 off, and +122,880 then +113,664 on. Trusted space grew +160,768 then +134,144 off, and +175,104 then +181,248 on. Instruction streams grew 5,766 → 5,818 → 5,844 (+52, +26). The curve flattens, but not within 30 minutes.
- **No interpreter growth.** Codex's `--jitless` control was the same feed without compilers and was not monotonic (−47,976 bytes).

### 2. The `dependent_code` lists follow the same compilation churn

Each optimized compile registers weak dependencies on the shapes it assumed. V8 compacts cleared entries only when a list needs to grow, so the lists ratchet up as long as compilation continues. They hold no application object. Their growth is in step with the code growth and slowing with it: +51,944 then +42,180 bytes off, and +56,584 then +44,160 on.

### 3. The `TRACKED_LVIEWS` resize happens once

Angular registers every live view in a module-level `Map` (`TRACKED_LVIEWS`). The chart page keeps about 2,105–2,137 live views, the same count at every sample; Codex's census found 1,544 of them are Lucide icons. Each layout switch destroys and re-creates about 44 views.

V8's `OrderedHashTable` rules (`chart-heap-math.mjs`, tested in `chart-heap-math.test.mjs`):

- **On insertion into a full table:** rehash at the same capacity if at least half the slots are deleted; otherwise double.
- **On deletion:** shrink when fewer than a quarter of the slots are live.
- **The recorded sizes are exact capacities.** 57,364 bytes is capacity 4,096 and 114,708 bytes is capacity 8,192. The analyzer now prints this as `mapCapacity [4096, 4096, 8192]`.
- **Why it doubles once.** With 2,137 live entries (more than 4,096 / 2), the first time the 4,096 table fills it must double. With about 44 slots used per switch, the free slots run out after about 44 switches, around minute 22. That is why both runs show the step between 20 and 30 minutes.
- **Why it then stops.** At 8,192 slots the next fill has about 6,000 deleted slots, more than half, so V8 rehashes in place. Live entries stay above 2,048, so the table never shrinks either.
- **Simulation.** `chart-heap-math.test.mjs` runs 10,000 simulated switches. Capacity takes only the values 4,096 and 8,192 and ends at 8,192. A registry that really grows keeps doubling, and the test shows that too.

So the table is a one-time +57,344 bytes, sized by a view count that does not grow. It is not a retainer. It happens to land inside the gate's window.

## Quiet control · 26 December

**26 December 2026, coordinator's note:** this control refutes the coordinator's theory that Playwright's polling (`evaluate` and `expect.poll` calls between samples) caused the growth. With none of those calls in the window, the code, trusted and old space grew by the same amounts as in the polled runs.


[heap-quiet.json](../evidence/heap-quiet.json). `e2e/chart-heap-quiet.spec.ts` is the rotating flag-on case with the same mock, feed, layout schedule, checks and samples. One page-side driver, installed before the window, performs each layout switch (`/__heap/next` asks the mock for the next layout) and its checks, and requests each sample through `/__heap/sample`, whose handler runs CDP `HeapProfiler.collectGarbage` + `Runtime.getHeapUsage` while the page waits. Between samples Playwright sends only the 1 Hz quote frame and answers the app's own mocked requests. One run of 60 minutes with samples every 10 minutes (the first three are taken exactly as in the 30-minute gate), `--trace-gc-verbose --trace-opt --trace-deopt`. Wrapped with `LASCODIA_RELEASE=1`, 10:38–11:38Z. 3,596 ticks, 122/122 switches correct, 0 subscription mismatches, 0 poll failures; one pane, two scripts, two forming keys, one observer and 8,069–8,071 DOM nodes at every sample.

| Minute | 10 | 20 | 30 | 40 | 50 | 60 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `usedSize` | 49,416,596 | 49,787,784 | 50,084,616 | 50,289,220 | 50,836,232 | 50,358,032 |
| Change from previous | | +371,188 | +296,832 | +204,604 | +547,012 | −478,200 |
| Code space (trace) | | +103,424 | +105,472 | +26,624 | +120,832 | −63,488 |
| Trusted space | | +158,720 | +177,152 | +23,552 | +130,048 | −28,672 |
| Old space | | +48,128 | +106,496 | +146,432 | +293,888 | +94,208 |
| Repeat compiles | | 4,641 | 5,002 | 4,204 | 4,486 | 4,240 |
| First-time compiles | | 191 | 144 | 97 | 69 | 44 |
| Bailouts | | 61 | 38 | 74 | 34 | 31 |

- **(a) The code and trusted growth does not flatten in the quiet control.** Minutes 10→30: code +208,896, trusted +335,872, old +154,624 bytes, the same as the polled runs (+211/+237 KB, +295/+356 KB, +156/+160 KB). The gated reading grew **+668,020** bytes and was strictly increasing, so the case fails the unchanged bar. Playwright's evaluate and poll traffic is not the cause.
- **(b) The growth does not follow the repeat-compile count.** Repeats stay at 4,200–5,000 per 10 minutes, about 30–36 non-forced mark-compacts per interval, while code + trusted change by +262 K, +283 K, +50 K, +251 K and −92 K. Code space shrinks in the last interval with 4,240 repeats. Re-tiered code replaces code freed at the next GC; it is churn, not accumulation.
- **No deopt loop.** Over 60 minutes the most frequent bailouts are zone.js `_transitionTo` (58, wrong map), Angular `reconcile` (55, insufficient feedback), app `sameValueRow` (24) and `historyOpacity` (15): at most about one a minute, against 120 layout switches. The repeats are driven by GC: `embedded weak objects cleared` marks 272–367 compiled functions per interval for deoptimization, and each top function re-tiers about once or twice per mark-compact (Maglev, then Turbofan).
- **Top re-compiled functions** (10→20 min of a separate 20-minute run with `--log-code`, which maps the trace's SharedFunctionInfo addresses to source; its heap samples are perturbed and not evidence):
  - `pine-chart/model/normalize.ts` `(b) => isObj(b) && typeof b["t"] === "number" …` (56 repeats);
  - Lightweight Charts binary-search comparators `(t2, i) => t2.$n > i` and `< i` (54 each);
  - `overlays/trade-link-renderer.ts` `({ context: ctx }) => {` draw callback (52);
  - `chart/chart-rows.ts` `(b) => Math.floor(b.time / 1e3)` (48);
  - `display/clusters.ts` `(a, b) => a.x - b.x || byTime(a, b)` (48);
  - zone.js `_transitionTo` (39), `display/placement/placement.ts` `offer` (36), `chart/series-sync.ts` `sameValueRow` (29), then Lightweight Charts, Angular and `display/inspector/chart-records.ts` `add3` (27). Each is an arrow function created per call, re-optimized after each GC clears the objects its optimized code embedded. None bails out repeatedly.
- **Old space is the part that keeps rising:** +689,152 bytes over minutes 10→60 (+48 K, +106 K, +146 K, +294 K, +94 K). The 20→30 step includes the one-time `TRACKED_LVIEWS` doubling (+57,344). The rest was not attributed in this run (no snapshots, to keep the window quiet). The renderer also compiled two new scripts per quote frame from Playwright's `routeWebSocket` dispatch (1,202 `__pwWebSocketDispatch` + 1,305 utility wrappers in 20 minutes); Codex's empty route with the same feed grew only +9,972 bytes, so this does not explain the chart's old-space rise.
- **No plateau in 60 minutes.** Gated deltas per 10 minutes are +371 K, +297 K, +205 K, +547 K, −478 K; 10→60 net +941,436 bytes. The 60-minute drop is in `usedSize` only: V8's own "All spaces" figure moved +2 K at that sample. The data do not show growth decaying toward zero, so no JIT-plateau exception is recorded.
- **No app fix.** No app function is in a deopt loop. Hoisting the per-call closures above would cut re-tiering, but code is not the accumulating part over 60 minutes, so that change would not be a targeted fix for the bar.

## Empty-route control

The HEAP empty-route case was not run: the 25 December script yielded to a waiting release job before it. Codex's empty control on `c6db82d2` (+9,972 bytes over 20 minutes, same quote feed and request replay) remains the only empty-route reading. The quiet control below replaces it as the next discriminating test.

## What would and would not close CH-0.sustained

- **The gate, as written, cannot pass on standard Chromium with these code paths.** It requires three samples that are not strictly increasing in 30 minutes. V8 is still settling its compiled code at minute 30, and the Angular table step lands between minutes 20 and 30.
- **Not done, and not proposed:**
  - subtracting code or trusted space;
  - moving the samples;
  - adding extra GCs;
  - running the gate with `--jitless` or other V8 flags;
  - lengthening the warm-up.

  Each of those would change the bar or what is counted.
- **For the owner of the bar (operator decision, not HEAP's):**
  - The heap check could count only application-reachable retention, using the snapshot classification this track built. That changes the measurement, so it needs an explicit owner decision.
  - Alternatively, keep the bar and accept CH-0.sustained as Open with this attribution.
- **App-side options, none of them a retainer fix:**
  - Fewer live views below 2,048, for example fewer icon components, would avoid the one-time table doubling.
  - Less churn of short-lived closures in hot paths would reduce re-tiering.

  Both are optimisations whose effect on the gate is uncertain. They are not leaks and are not done here.

## Risks and limits

- Three samples per run, one run per flag. The trace's space figures have 1 KB resolution.
- Snapshot runs are perturbed slightly after each measurement. The gated value at each sample comes before that sample's snapshot.
- The fixed-key variant was not re-run on `14030bab`. Codex's fixed-key runs on `c6db82d2` (+481,484 off, +563,188 on) show the same categories, and the rotating feed is the stricter case.
- `--trace-opt` names anonymous functions only by their SharedFunctionInfo address, so the most-repeated anonymous closures are not mapped to source.

## Accelerated attribution run · 26 December

[heap-fast.json](../evidence/heap-fast.json). The coordinator asked for this run. It is the same quiet rotating flag-on case and mocks, with all 120 layout switches made one every 3 s. All 122 switch checks passed, with no subscription mismatches or poll failures. Quotes arrived at 1 Hz. Forced GC, a reading and a full snapshot were taken after switches 20, 70 and 120, and again after 2 idle minutes (`CHART_HEAP_SWITCH_MS`, `CHART_HEAP_SNAPSHOT_SAMPLES`). The run lasted 15:18–15:27Z. Each snapshot changes the readings that follow it, so this run attributes bytes and is not the bar.

| Point | Switch 20 | Switch 70 | Switch 120 | +2 min idle |
| --- | ---: | ---: | ---: | ---: |
| `usedSize` | 49,334,380 | 50,752,064 | 49,256,324 | 48,691,396 |
| Snapshot JS bytes (no native) | 47,046,072 | 48,353,932 | 45,886,496 | 46,156,604 |
| Old space (trace) | 33,428,480 | 33,601,536 | 32,321,536 | 32,340,992 |

- **Over 100 switches old space fell by 1.28 MB rather than growing by about 689 KB.** Between switches 70 and 120, V8 flushed the bytecode of about 8,900 functions that had not run recently. That removed 2.99 MB of bytecode, constant pools, boilerplates and feedback metadata. V8 does this on a timer of GC cycles, not per switch. Over 100 rapid switches the old-space growth does not appear, so the growth follows elapsed time, not switches. The time and quote control (no switches, quotes at 10 Hz) is queued as the next run.
- **What grew between switches 20 and 120, by owner** (snapshot self bytes; nothing is subtracted from the gate):
  - V8 compiled code: +1,647,200, nearly all in code and trusted space. Of that, `InstructionStream` +1,028,480 (581 more), `TrustedByteArray` +377,992, `ProtectedFixedArray` +165,576 and `Code` +41,832.
  - Our code: +159,720. Of that, +99,900 is 6,231 small `(object elements)` arrays that appear only in the interval where bytecode was flushed. Only 266 of them are new objects; the rest kept their IDs and were relabelled from `(constant elements)` once their literal's boilerplate was flushed. A further +58,112 is one Map table whose array count did not change; that is the one-time `TRACKED_LVIEWS` doubling measured before. The remaining +1.7 KB is ordinary objects.
  - Angular +2,216, zone.js +300, rxjs 0, Lightweight Charts −100, Playwright page-side +588, strings −32,152.
  - V8 other bookkeeping (feedback vectors, handlers, `dependent_code` lists, maps) +47,456.
  - Native (not in `usedSize`) +1,038,987, mostly DevTools network records (`ResourceData`, `XHRReplayData`), whose count follows the request count.
- **Idle 2 minutes:** code +268,584, our code −2,172, the rest under ±2.3 KB.
- **Nothing in our code grows.** Every page-owned collection kept its size: one pane, two scripts, two forming keys, one observer and 8,071 DOM nodes.
- **Unexplained:** zero inside the snapshots, since every node falls in one category. Against `usedSize` the gap is +1,081,520 bytes from switch 20 to 120 (`usedSize` −78,056, snapshots −1,159,576). That comes from the different accounting and from the earlier snapshots' effect on the later readings.
- The raw snapshots after switch 20 and after the idle minutes are kept outside Git, in `tmp/heap-fast/snap/`, until the coordinator has read this. The middle two were deleted after analysis.

## Time and quote control · 26 December

[heap-still-attrib.json](../evidence/heap-still-attrib.json) and [allocation sampling](../evidence/heap-fast-sampling.json). The control used the same slots, samples and snapshots as the accelerated run (switch counts 20, 70, 120, then 2 idle minutes). It made no layout switches; only the 2 warm-up switches ran. Quotes were sent at 10 Hz. Exit code 0, 1 passed (8.4 min, 15:56–16:04Z). Node pushed 4,879 quotes in 497 s (9.8 per second) and the final quote reached the page. Documents (4), DOM nodes (8,071), panes, scripts, forming keys and observers were unchanged at every sample. Delivery of each quote inside the page was not counted.

| Segment | Run | Quotes | Switches | Old space change | Per minute | Per quote |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 20→70 (no flush) | switching, 1 Hz | 154 | 50 | +173,056 | 67.6 KB | 1,124 B |
| 20→70 (no flush) | still, 10 Hz | 1,517 | 0 | +145,408 | 56.5 KB | 96 B |
| idle 2 min | switching, 1 Hz | 126 | 0 | +19,456 | 9.2 KB | 154 B |
| idle 2 min | still, 10 Hz | 1,204 | 0 | +35,840 | 17.5 KB | 30 B |
| 10→60 min (slow quiet run) | 1 Hz | ≈3,000 | 100 | +689,152 | 13.8 KB | ≈230 B |

- **Both runs repeat the same shape.** Between counts 70 and 120 V8 flushed bytecode in both: old space −1,330,176 bytes in the still run, against −1,280,000 with switches.
- **Quotes are ruled out as the main driver.** Ten times the quotes did not raise the old-space rate in the first segment (56.5 against 67.6 KB a minute). In the idle segment it rose by less than a factor of two: about 8 KB a minute extra for 9 extra quotes a second, roughly 15 bytes a quote.
- **Switches are also ruled out as the old-space driver,** since the rate is similar with none. They do drive compiled code: code kinds grew +1,647,200 bytes with 100 switches and +492,116 without. The `TRACKED_LVIEWS` doubling appears only with switches.
- **The growth follows elapsed time and GC cycles in V8's own bookkeeping.** In the still run's first segment the growth was V8 `(object elements)` +45,356, feedback vectors +7,148, maps +840, and one 49,152-byte array held directly by a global handle whose owner the snapshot does not name.
- **None of our structures grew in either control.** Our objects moved by ±600 bytes. The +99.8 KB of our `(object elements)` sits in the bytecode-flush interval in both runs, with or without switches. That fits the copy-on-write relabelling rather than new arrays.
- **Allocation sampling** (the switching case without snapshots, switches 20→120): 2.0 MB of allocations made in the window were still alive at its end. Of that, 1.06 MB was ours (`chart-records.ts` `add3` 636 KB, `candle-feed.service.ts` `toBar` 103 KB), 424 KB Angular, zone.js and rxjs, and 358 KB Lightweight Charts. These are the current layout's replacements: the snapshots show no net growth for these owners. Angular's `registerLView` allocated exactly 114,708 bytes, the 8,192-entry `TRACKED_LVIEWS` table, which names the code that creates that one-time step.
- **Unproven:**
  - which V8 structures make up the time-driven old-space growth beyond the labels above, including the global-handle array;
  - whether it plateaus over hours, since the bytecode flush swings old space by more than 1 MB either way;
  - per-frame quote delivery at 10 Hz inside the page;
  - each figure comes from one run, with readings after a snapshot disturbed by that snapshot.

## Queue changes · 26 December

- The queued 85-minute run (pid 2958) was cancelled on the coordinator's decision while it was still waiting; it had not started or taken the lock. Its prio marker was removed. All four raw snapshots from the accelerated and still runs were deleted after the evidence was pushed (`9a5393b4`).
- A 4-hour soak (`tools/visual-review/heap-soak/heap-soak.sh`, rule in [SOAK-RULE.md](SOAK-RULE.md), evaluator `tools/visual-review/chart-heap-soak.mjs`) is prepared and **not queued**.
