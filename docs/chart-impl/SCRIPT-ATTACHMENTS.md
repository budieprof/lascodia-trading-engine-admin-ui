# Script attachments · integration handoff

The [closing review](OPERATOR.md#closing-review-of-the-script-attachments-27-december-2026) accepted all 15 code commits through `31900ff7` as one set. The previous 38 commits through `2d99c4f6` ship separately. The existing `chart-readability` switch, its default and the workspace schema are unchanged.

## What owns a script

Each pane has an ordered list. A library key identifies the script. A process-wide increasing number identifies one occurrence across Settings, candle changes and first success. Removal drops the row. Replacing, re-adding or restoring a removed script allocates a new number. A layout change retires the previous rows, subscriptions, held results and queued work.

`MainScriptAttachments` supplies the page, engine, Settings, replay and Undo with projections of the same rows. Each row owns its accepted definition, inputs, display, strategy properties, reader, result, proposed change, failure and retry as applicable. Its state is current, reading, calculating or failed. A pending editor Update targets an existing number. Until success its accepted definition survives. A new addition, including an editor script with no target, enters the layout only on success. A competing strategy leaves the incumbent in the layout until then.

Each linked row owns its execution state. Copies of a row share its confirmation and retry object under the same number and grant. A copied library item by itself carries no permission. Neither the number nor the confirmation is serialized.

## What stays outside the row

- **Candle availability** belongs to the chart. `waitingPine` identifies the outstanding candle request and reader grant for a synthetic first bar. Only accepted candles can release work. An individual script can still wait for its first replay close.
- **Replay sessions** own the engine session, stepping and cancellation. A session handle cannot restore a removed attachment. A late answer has to match the live number, requested version, generation and calculation context.
- **Saved text** belongs to one shared entry per saved id, reader and grant. Main, linked panes and Undo share its one outstanding read. A newer save supersedes the answer for every consumer. An echo preserves the effective text revision. A verified change and change back advances it. Loss of the reader or grant invalidates private answers.
- **Focus results** belong to the departing candles. `focusResults` captures the accepted results at entry and refreshes them before leaving that series. The current list determines what comes back. A removed script cannot return from this cache. Return, layout replacement and destruction release it.
- **Held panes** belong to the split controller. A refusal can replace a detached pane and copy its scripts. Save and reconnect notifications use the current `focusPanels` so the actual returning row receives verification. The page keeps no duplicate list.

## Return and reuse

Changes to membership, order, inputs, display and properties survive Focus, including additions on another symbol. An unfinished Update leaves the accepted definition and the editor text intact. A failed addition keeps its error. A pending addition starts once after render when eligible. Return itself starts zero synchronous calculations.

Reuse requires matching definition, effective revision, inputs, properties, symbol, interval, chart basis, live or replay state, last closed candle, reader and uninterrupted grant. Current display settings apply over the result. A tick rewind within the same closed boundary can reuse Pine output. The full information cut still limits what is visible. A rewind across a close hides the later result. The history watcher extends a short window once. A refused Return clears the candles before resolving the replay position. See the [request counts and controls](SCRIPT-ATTACHMENTS-5.md#counts-to-preserve).

## Accepted commits in branch order

| Commit | Change |
| --- | --- |
| `1ca20f67` | Numbered linked rows and confirmations |
| `e06012fa` | Detached retry and serialization tests |
| `7835d8d5` | Ordered main list and read-only projections |
| `b2d3c1a1` | Additions, replacement order and accepted definitions across series changes |
| `0af27ebd` | Shared saved text and one outstanding read |
| `e26ff95c` | Reader ownership of saved reads and Undo without candles |
| `10ba6143` | Refusal and retry of failed reads |
| `939797a4` | Row state, result context and shared Reload reads |
| `30461de9` | Concurrent calculation and confirmation |
| `283250b3` | Retirement of history when the reader changes |
| `64126c92` | Shared verification before Undo and Redo |
| `f86d4d72` | Verified calculations and restored inputs during pending reads |
| `3e63a9de` | Focus result reuse and reconciliation against the current list |
| `9b6c871f` | Refused candle cleanup before replay restoration |
| `31900ff7` | Script history, held pane notifications and pending additions during Reload and Focus |

## Regression evidence

The following test names are in `chart-analysis-page.runs.spec.ts`. The [individual handoffs](REPORT.md) record the prior failures and controls.

| Case | Test |
| --- | --- |
| 26 · same-series re-addition | `follows only the new attachment saved inside same-series Focus` |
| 27 · switch and change membership | `returns the surviving script attachments and layout after a Focus symbol switch` |
| 28 · unread save | `keeps a live indicator running after an unread same-series Focus save` |
| 29 · pending strategy | `preserves a returning strategy through a second Focus before its first result` |
| 30 · layout replacement | `retires the Focus return point and old lookups when applying the next layout` |
| 31 · failed editor Update | `keeps the loaded … copy as fallback until Update succeeds` |
| 32 · a read lands in a second Focus, a newer save arrives, pane inputs change or main fails | `never runs a superseded detached answer after the second Return` failed in both cases on `b2d3c1a1`. [Step 3](READY-SCRIPT-ATTACHMENTS-3.md) used three reads including setup, zero older results and one newest calculation for changed inputs. |
| Detached retry and reused keys | `keeps detached retry ownership on one numbered row without scheduling work` and `does not hand a Focus read to a new attachment reusing the panel item` |
| Reader or grant change | `retires a shared save when the %s changes during a main-only refusal` |
| Rewind, first close and request bounds | `keeps saved revisions behind the restored replay head after Focus`, `does not reuse a live result for replay before the first candle closes at Return` and `never sends a live Pine run before the first replay close` |

## Open risks

- Only the `rerun` mark distinguishes an interrupted rerun from a fresh addition with the same key and inputs. Keep the matching-input and busy reselection controls together.
- If Reload fails while Undo waits for a saved script, the row stays paused until a successful Reload. Its message still says it is reading.
- U185 remains open in the engine. Keep the shared replay restriction for unknown source or raw text containing `request`, `security` or `import`.
- The [refused Return tests](READY-SCRIPT-ATTACHMENTS-51.md) reload after at least one close. The first-tick permission-loss test stops at Return. Check Reload before the first close too. With empty bars the bar cursor defaults to one and the discarded recording no longer supplies a tick clock.
- No browser, picture or sustained memory run covers this set yet.

## Combined run for the integrator

Use `31900ff7` or later. Run the production build, both type checks and the full unit suite. The [last targeted run](READY-SCRIPT-ATTACHMENTS-49-50-52-53.md#tests) passed 2,215 cases across 13 files. Include those files and the changed dock spec. Paths start at `src/app/features/chart-analysis/`.

| Directory | Required specs |
| --- | --- |
| `pages/chart-analysis-page/` | `chart-analysis-page.runs.spec.ts`, `chart-analysis-page.route.spec.ts`, `chart-analysis-page.editor.spec.ts`, `chart-analysis-page.strategy.spec.ts`, `chart-analysis-page.dock.spec.ts`, `chart-undo-controller.spec.ts`, `chart-linked-charts.spec.ts`, `chart-secondary-recovery.spec.ts`, `saved-script-entries.spec.ts` |
| `compare/` | `split-panels.spec.ts`, `split-panel-recovery.spec.ts` |
| `scripts/` | `script-changes.spec.ts` |
| `workspace/` | `chart-panels.spec.ts`, `workspace-sync.service.spec.ts` |

Use mocked engine traffic for these browser journeys.

1. Add, change, remove, Undo and Redo a script. Repeat in Focus on a different symbol and Return.
2. Save from another tab during Focus and during Reload.
3. Lose candle access in Focus, Return and Reload in bar and tick replay. Include a spread through the same sequence.
4. Share a script across two linked charts and refuse candle access to one.

Check one calculation per eligible change, zero candles or Pine requests beyond the replay position and zero order requests in every journey. Check the keyboard path, accessibility, chart pictures, page size and the behaviour with `chart-readability` off.
