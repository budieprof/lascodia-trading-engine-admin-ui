import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import { type BarInspection, type PredictionState } from '../../model/bar-inspector';
import { fmt } from '../../research-studio.logic';
import {
  type TraceStatus,
  availableAfterDecision,
  inputKindLabel,
  inputUsable,
  isLateAnswer,
  overBudgetText,
  traceForDecision,
  traceUnavailableText,
} from '../../model/target-trace';
import { failureState } from '../../model/panel-state';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type { StudioTiming, TargetInputAvailability, TargetTrace } from '../../types/data.types';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';
import { resolvedText } from '../../model/studio-format';

const PREDICTION_LABEL: Record<PredictionState, string> = {
  scored: 'Scored',
  notLoaded: 'No trial selected',
  unlabelled: 'Abstained — no label',
  missingData: 'Abstained — missing data',
  notInTest: 'No prediction — not a test row',
  embargoed: 'Abstained — embargoed',
  holdout: 'Sealed — holdout',
  notFound: 'No prediction',
};

/**
 * Everything about one decision bar (plan §1 bar inspector, §9 "Inspect a selected bar with its price path, target
 * window, resolution and fold membership"): feature values, the ENGINE's trace of the target (entry, barriers, ATR,
 * resolution bar, path, costs, every input with its availability time — W11c), its fold roles, and the selected trial's
 * prediction or the exact reason for none. The component reads the trace and emits it (`traceLoaded`); the page merges
 * it into the inspection so the chart draws the same engine values. Nothing is reconstructed.
 */
@Component({
  selector: 'app-rs-bar-inspector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, StudioFoldPipe, StudioRPipe],
  template: `
    @let b = inspection();
    <section class="insp" role="region" aria-labelledby="rs-insp-title" tabindex="-1">
      <header class="head">
        <h4 id="rs-insp-title">Bar {{ b.barOpenUtc | rsUtc: 'd MMM y, HH:mm' }}</h4>
        <div class="nav" role="group" aria-label="Move between bars">
          <button type="button" class="btn" (click)="step.emit(-1)" aria-label="Previous bar">
            ←
          </button>
          <button type="button" class="btn" (click)="step.emit(1)" aria-label="Next bar">→</button>
          <button
            type="button"
            class="btn"
            (click)="closed.emit()"
            aria-label="Close the inspector"
          >
            ×
          </button>
        </div>
      </header>
      <p class="muted small">
        Decision at the bar's close, {{ b.decisionUtc | rsUtc: 'd MMM y, HH:mm' }} (confirmed-close
        clock) · O {{ fmt(b.ohlc.open, 5) }} H {{ fmt(b.ohlc.high, 5) }} L
        {{ fmt(b.ohlc.low, 5) }} C {{ fmt(b.ohlc.close, 5) }}
      </p>

      <h5>Prediction</h5>
      @let pr = b.prediction;
      <p
        [class]="'pred pred--' + pr.state + (pr.decision === 'skip' ? ' pred--negative' : '')"
        role="status"
      >
        <strong>{{ predictionLabel(pr.state) }}</strong>
        @if (pr.state === 'scored') {
          · {{ pr.trialKey }} · {{ pr.fold | rsFold }} · raw {{ fmt(pr.raw, 4) }} · calibrated
          <strong>{{ fmt(pr.calibrated, 4) }}</strong> ·
          {{ pr.decision === 'take' ? 'take' : 'skip (negative prediction)' }} · label
          {{ pr.label }} ({{ pr.outcome }})
        }
      </p>
      <p class="small">{{ pr.reason }}</p>

      <h5>Feature values</h5>
      <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Feature values on this bar">
        <table class="tbl">
          <caption class="sr-only"> Feature values on this bar </caption>
          <thead>
            <tr>
              <th scope="col">Output</th>
              <th scope="col">Value</th>
              <th scope="col">Sets</th>
              <th scope="col"><span class="sr-only">Definition</span></th>
            </tr>
          </thead>
          <tbody>
            @for (x of b.inputs; track x.name) {
              <tr>
                <th scope="row">
                  <code>{{ x.name }}</code>
                </th>
                <td>
                  @if (x.value === null) {
                    <span class="na">na (missing)</span>
                  } @else {
                    {{ fmt(x.value, 6) }}
                  }
                </td>
                <td>{{ x.sets.join(', ') || '—' }}</td>
                <td>
                  <button type="button" class="link" (click)="openFeature.emit(x.name)">
                    Definition
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <h5>Target</h5>
      @let t = b.target;
      <p
        class="small src"
        [class.warn]="t.source !== 'engine' && traceStatus() !== 'loading'"
        role="status"
        data-testid="rs-insp-trace-source"
      >
        @switch (traceStatus()) {
          @case ('loading') {
            Reading the engine's trace of this decision…
          }
          @case ('engine') {
            <strong>Engine trace</strong> (target preview of this decision) — authoritative.
          }
          @default {
            {{ unavailableText() }}
          }
        }
      </p>
      @if (overBudget(); as ob) {
        <p class="small warn" role="status" data-testid="rs-insp-over-budget">{{ ob }}</p>
      }
      <dl class="kv">
        <div>
          <dt>Outcome</dt>
          <dd>
            {{ t.outcome }}
            @if (t.label !== null) {
              · label {{ t.label }}
            }
            @if (t.className) {
              ({{ t.className }})
            }
            @if (t.value !== null) {
              · value {{ fmt(t.value, 4) }}
            }
            @if (t.netR !== null) {
              · net {{ t.netR | rsR: 3 }}
            }
          </dd>
        </div>
        @if (t.reason) {
          <div>
            <dt>Reason</dt>
            <dd>{{ t.reason }}</dd>
          </div>
        } @else if (t.unlabelledReason) {
          <div>
            <dt>No label</dt>
            <dd>{{ t.unlabelledReason }}</dd>
          </div>
        }
        @if (t.source === 'engine') {
          <div>
            <dt>Entry</dt>
            <dd>
              {{ t.entryPrice === null ? '—' : fmt(t.entryPrice, 5) }}
              @if (t.entryUtc) {
                at the open of {{ t.entryUtc | rsUtc: 'd MMM HH:mm' }}
              }
            </dd>
          </div>
          @if (t.profitPrice !== null) {
            <div>
              <dt>Profit barrier</dt>
              <dd>{{ fmt(t.profitPrice, 5) }}</dd>
            </div>
          }
          @if (t.stopPrice !== null) {
            <div>
              <dt>Stop barrier</dt>
              <dd>{{ fmt(t.stopPrice, 5) }}</dd>
            </div>
          }
          @if (t.eventLevel !== null) {
            <div>
              <dt>Event level</dt>
              <dd>{{ fmt(t.eventLevel, 5) }}</dd>
            </div>
          }
          <div>
            <dt>ATR at decision</dt>
            <dd data-testid="rs-insp-atr">{{ t.atr === null ? '—' : fmt(t.atr, 6) }}</dd>
          </div>
          <div>
            <dt>Expiry</dt>
            <dd>
              @if (t.expiryUtc) {
                {{ t.expiryUtc | rsUtc: 'd MMM HH:mm' }}
              } @else {
                —
              }
            </dd>
          </div>
          <div>
            <dt>Resolved on</dt>
            <dd data-testid="rs-insp-resolve">
              @if (t.resolveBarOpenUtc) {
                {{ resolvedText(t.resolveBarOpenUtc, t.resolveUtc) }}
                @if (t.resolveIndex === null) {
                  (outside the preview window)
                }
              } @else {
                not resolved
                @if (t.resolveUtc) {
                  · final observation {{ t.resolveUtc | rsUtc: 'd MMM HH:mm' }}
                }
              }
            </dd>
          </div>
          @if (t.costs; as c) {
            <div>
              <dt>Costs (R)</dt>
              <dd>
                spread {{ fmt(c.entrySpread, 4) }} · slippage {{ fmt(c.slippage, 4) }} · commission
                {{ fmt(c.commission, 4) }} · financing {{ fmt(c.financing, 4) }}
              </dd>
            </div>
          }
        }
      </dl>
      @if (t.inputs.length) {
        <h5>Inputs and their availability</h5>
        <div
          class="rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Inspected decision inputs"
        >
          <table class="tbl" data-testid="rs-insp-inputs">
            <caption class="sr-only">
              Every input this decision could read, with the instant it became available (engine
              trace)
            </caption>
            <thead>
              <tr>
                <th scope="col">Input</th>
                <th scope="col">Kind</th>
                <th scope="col">Feed</th>
                <th scope="col">Event (UTC)</th>
                <th scope="col">Available (UTC)</th>
                <th scope="col">Age</th>
                <th scope="col">State</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              @for (x of t.inputs; track x.kind + x.input) {
                <tr [class.na-row]="!usable(x)">
                  <th scope="row">
                    <code>{{ x.input }}</code>
                  </th>
                  <td>{{ kindLabel(x.kind) }}</td>
                  <td>{{ x.feed ?? '—' }}</td>
                  <td>{{ x.eventTimeUtc ? (x.eventTimeUtc | rsUtc: 'd MMM HH:mm') : '—' }}</td>
                  <td>
                    {{ x.availableAtUtc ? (x.availableAtUtc | rsUtc: 'd MMM HH:mm') : '—' }}
                    @if (late(x)) {
                      <span class="flag" role="alert">after the decision</span>
                    }
                  </td>
                  <td>{{ x.ageMinutes === null ? '—' : fmt(x.ageMinutes, 1) + ' min' }}</td>
                  <td>{{ x.state }}</td>
                  <td>{{ x.value === null ? '—' : fmt(x.value, 6) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (t.path.length) {
        <details>
          <summary>
            Price path ({{ t.path.length }} bar{{ t.path.length === 1 ? '' : 's' }}, engine)
          </summary>
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Price path of the target window"
          >
            <table class="tbl">
              <caption class="sr-only"> Price path of the target window </caption>
              <thead>
                <tr>
                  <th scope="col">Bar (UTC)</th>
                  <th scope="col">Open</th>
                  <th scope="col">High</th>
                  <th scope="col">Low</th>
                  <th scope="col">Close</th>
                  <th scope="col">Exit high</th>
                  <th scope="col">Exit low</th>
                </tr>
              </thead>
              <tbody>
                @for (p of t.path; track p.openUtc) {
                  <tr [class.sel]="p.openUtc === t.resolveBarOpenUtc">
                    <th scope="row">{{ p.openUtc | rsUtc: 'd MMM HH:mm' }}</th>
                    <td>{{ fmt(p.open, 5) }}</td>
                    <td>{{ fmt(p.high, 5) }}</td>
                    <td>{{ fmt(p.low, 5) }}</td>
                    <td>{{ fmt(p.close, 5) }}</td>
                    <td>{{ fmt(p.exitHigh, 5) }}</td>
                    <td>{{ fmt(p.exitLow, 5) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </details>
      }

      <h5>Fold membership</h5>
      @if (b.inHoldout) {
        <p class="small">In the reserved holdout: never read during development.</p>
      }
      @if (b.outsideFolds && !b.inHoldout) {
        <p class="small">
          In no fold window (before the first fit window or after the last test window).
        </p>
      }
      @if (b.folds.length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Bar role by fold">
          <table class="tbl">
            <caption class="sr-only"> The bar's role in each fold </caption>
            <thead>
              <tr>
                <th scope="col">Fold</th>
                <th scope="col">Role</th>
                <th scope="col">Counts?</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              @for (f of b.folds; track f.fold) {
                <tr>
                  <th scope="row">{{ f.fold | rsFold: 'n' }}</th>
                  <td>{{ f.role }}</td>
                  <td>
                    {{
                      f.exclusion === null
                        ? 'yes'
                        : f.exclusion === 'indeterminate'
                          ? 'cannot tell here'
                          : 'no — ' + f.exclusion
                    }}
                  </td>
                  <td>{{ f.detail }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: [
    `
      .insp {
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 10px;
        font-size: 0.84rem;
      }
      .insp:focus {
        outline: none;
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      h4 {
        margin: 0;
        font-size: 0.95rem;
      }
      h5 {
        margin: 10px 0 4px;
        font-size: 0.85rem;
      }
      .nav {
        display: flex;
        gap: 4px;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 2px 8px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        min-width: 32px;
        min-height: 28px;
      }
      .btn:focus-visible,
      .link:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .warn {
        color: var(--warning, #ff9500);
      }
      .flag {
        font-size: 0.72rem;
        color: var(--warning, #ff9500);
        border: 1px dashed currentColor;
        border-radius: 4px;
        padding: 0 4px;
        margin-left: 4px;
      }
      .src {
        margin: 0 0 4px;
      }
      .na {
        color: var(--warning, #ff9500);
        font-style: italic;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 2px 6px;
        border-bottom: 1px solid var(--border);
        vertical-align: top;
      }
      .tbl tr.na-row {
        color: var(--text-tertiary);
      }
      .tbl tr.sel {
        background: color-mix(in srgb, var(--accent, #0071e3) 12%, transparent);
      }
      .kv {
        display: grid;
        gap: 2px;
        margin: 0;
      }
      .kv div {
        display: grid;
        grid-template-columns: 9rem 1fr;
        gap: 6px;
      }
      .kv dt {
        color: var(--text-tertiary);
      }
      .kv dd {
        margin: 0;
      }
      .pred {
        padding: 4px 8px;
        border-radius: 6px;
        border: 1px solid var(--border);
        margin: 0;
      }
      .pred--scored {
        border-color: var(--profit);
      }
      .pred--negative {
        border-color: var(--text-tertiary);
      }
      .pred--missingData,
      .pred--unlabelled,
      .pred--embargoed {
        border-color: var(--warning, #ff9500);
        border-style: dashed;
      }
      .pred--holdout {
        border-color: #f59e0b;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.78rem;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class BarInspectorComponent {
  private readonly dataApi = inject(StudioDataApiService);
  private readonly auth = inject(AuthService);
  readonly fmt = fmt;
  readonly resolvedText = resolvedText;
  readonly kindLabel = inputKindLabel;
  readonly usable = inputUsable;
  readonly inspection = input.required<BarInspection>();
  /** The study and draft the engine trace of the selected bar is read for (`POST target-preview`); 0 = none. */
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly featureSource = input('');
  /** The editor's draft version (echoed by the engine: a late answer for an older draft is dropped). */
  readonly draftVersion = input<number | null>(null);
  /**
   * The preview chart's program start and load start (review fix 2026-12-16): the trace runs the feature program from the
   * SAME first bar, so its feature values equal the chart's (stateful indicators depend on where history starts).
   */
  readonly historyFromUtc = input<string | null>(null);
  readonly dataFromUtc = input<string | null>(null);
  readonly step = output<-1 | 1>();
  readonly closed = output<void>();
  readonly openFeature = output<string>();
  /** The engine trace of the inspected decision (null while none): the page merges it into the inspection. */
  readonly traceLoaded = output<TargetTrace | null>();

  readonly traceStatus = signal<TraceStatus>('idle');
  private readonly traceError = signal<string | null>(null);
  private readonly timing = signal<StudioTiming | null>(null);
  private sub: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** What identifies one trace request: the decision and the draft it is read for (not the inspection object). */
  private readonly requestKey = computed(() => {
    const b = this.inspection();
    return JSON.stringify([
      b.barOpenUtc,
      b.decisionUtc,
      this.studyId(),
      this.studyJson(),
      this.featureSource(),
      this.draftVersion(),
      this.historyFromUtc(),
      this.dataFromUtc(),
    ]);
  });

  readonly unavailableText = computed(() =>
    traceUnavailableText(this.traceError() ?? this.noTraceReason()),
  );
  readonly overBudget = computed(() => overBudgetText(this.timing(), 'The trace'));

  constructor() {
    // A new selection (or a changed draft) aborts the previous trace call: a late answer never overwrites a newer bar.
    effect(() => {
      this.requestKey();
      untracked(() => {
        const b = this.inspection();
        this.requestTrace(b.barOpenUtc, b.decisionUtc);
      });
    });
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  private noTraceReason(): string | null {
    if (this.studyId() <= 0) return 'no study context';
    if (!this.auth.hasPermission('studio.edit'))
      return 'reading the engine trace needs studio.edit';
    return null;
  }

  private cancel(): void {
    this.sub?.unsubscribe();
    this.sub = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private settle(status: TraceStatus, trace: TargetTrace | null, error: string | null): void {
    this.traceError.set(error);
    this.traceStatus.set(status);
    this.traceLoaded.emit(trace);
  }

  private requestTrace(barOpenUtc: string, decisionUtc: string): void {
    this.cancel();
    const id = this.studyId();
    const json = this.studyJson();
    if (id <= 0 || !json || !this.auth.hasPermission('studio.edit')) {
      this.settle('unavailable', null, null);
      return;
    }
    this.traceStatus.set('loading');
    this.traceError.set(null);
    const draftVersion = this.draftVersion();
    const aligned = alignedHistory(this.historyFromUtc(), this.dataFromUtc(), barOpenUtc);
    this.timer = setTimeout(() => {
      this.sub = this.dataApi
        .targetPreview(id, {
          studyJson: json,
          featureSource: this.featureSource(),
          fromUtc: barOpenUtc,
          take: 1,
          draftVersion,
          ...aligned,
        })
        .subscribe({
          next: (r) => {
            if (!r.status || !r.data) {
              this.settle('unavailable', null, r.message ?? 'refused');
              return;
            }
            if (draftVersion != null && isLateAnswer(r.data.draftVersion, draftVersion)) return;
            this.timing.set(r.data.timing ?? null);
            const row = traceForDecision(r.data.rows, decisionUtc);
            if (row) this.settle('engine', row, null);
            else
              this.settle(
                'unavailable',
                null,
                r.data.diagnostics.find((d) => d.severity === 'Error')?.message ??
                  'no row for this decision',
              );
          },
          error: (e: unknown) =>
            this.settle('unavailable', null, failureState(e, 'the call failed').message),
        });
    }, 250);
  }

  late(x: TargetInputAvailability): boolean {
    return availableAfterDecision(x, this.inspection().decisionUtc);
  }

  predictionLabel(s: PredictionState): string {
    return PREDICTION_LABEL[s];
  }
}

/**
 * The history start to send with a trace request: the preview's, when it starts strictly before the inspected bar (the engine
 * refuses a history start at or after `fromUtc`); otherwise none (the engine's own warm-up — values may then differ and the
 * inspector says which source each number comes from).
 */
export function alignedHistory(
  historyFromUtc: string | null,
  dataFromUtc: string | null,
  barOpenUtc: string,
): { historyFromUtc?: string; dataFromUtc?: string } {
  if (!historyFromUtc || Date.parse(historyFromUtc) >= Date.parse(barOpenUtc)) return {};
  const data =
    dataFromUtc && Date.parse(dataFromUtc) <= Date.parse(historyFromUtc) ? dataFromUtc : undefined;
  return data ? { historyFromUtc, dataFromUtc: data } : { historyFromUtc };
}
