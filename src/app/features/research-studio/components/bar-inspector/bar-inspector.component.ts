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
import { DatePipe } from '@angular/common';

import { TIMEFRAME_MS, type BarInspection, type PredictionState } from '../../model/bar-inspector';
import { fmt, signed } from '../../research-studio.logic';
import {
  ENGINE_TRACE_GAPS,
  type TraceStatus,
  inspectTarget,
  traceForDecision,
} from '../../model/target-trace';
import { failureState } from '../../model/panel-state';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type { TargetTrace } from '../../types/data.types';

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
 * window, resolution and fold membership"): inputs with their source and availability times, the target with its
 * entry, barriers and price path, its fold roles, and the selected trial's prediction or the exact reason for none.
 */
@Component({
  selector: 'app-rs-bar-inspector',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    @let b = inspection();
    <section class="insp" role="region" aria-labelledby="rs-insp-title" tabindex="-1">
      <header class="head">
        <h4 id="rs-insp-title">Bar {{ b.barOpenUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC</h4>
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
        Decision at the bar's close, {{ b.decisionUtc | date: 'd MMM y, HH:mm' : 'UTC' }} UTC
        (confirmed-close clock) · O {{ fmt(b.ohlc.open, 5) }} H {{ fmt(b.ohlc.high, 5) }} L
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
          · {{ pr.trialKey }} · fold {{ (pr.fold ?? 0) + 1 }} · raw {{ fmt(pr.raw, 4) }} ·
          calibrated <strong>{{ fmt(pr.calibrated, 4) }}</strong> ·
          {{ pr.decision === 'take' ? 'take' : 'skip (negative prediction)' }} · label
          {{ pr.label }} ({{ pr.outcome }})
        }
      </p>
      <p class="small">{{ pr.reason }}</p>

      <h5>Inputs</h5>
      <table class="tbl">
        <caption class="sr-only">
          Feature values on this bar, with source and availability times
        </caption>
        <thead>
          <tr>
            <th scope="col">Output</th>
            <th scope="col">Value</th>
            <th scope="col">Sets</th>
            <th scope="col">Source (UTC)</th>
            <th scope="col">Available (UTC)</th>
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
                {{ x.sourceFromUtc | date: 'd MMM HH:mm' : 'UTC' }} –
                {{ x.sourceToUtc | date: 'HH:mm' : 'UTC' }}
              </td>
              <td>{{ x.availableAtUtc | date: 'd MMM HH:mm' : 'UTC' }}</td>
              <td>
                <button type="button" class="link" (click)="openFeature.emit(x.name)">
                  Definition
                </button>
              </td>
            </tr>
          }
        </tbody>
      </table>
      @if (availabilityNote()) {
        <p class="muted small">{{ availabilityNote() }}</p>
      }

      <h5>Target</h5>
      @let t = target();
      <p
        class="small src"
        [class.warn]="t.source === 'reconstruction'"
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
            <strong>Reconstructed in the browser</strong> — {{ t.fallbackReason }}
          }
        }
      </p>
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
              · net {{ signed(t.netR, 3) }}R
            }
          </dd>
        </div>
        @if (t.reason) {
          <div>
            <dt>Reason</dt>
            <dd>{{ t.reason }}</dd>
          </div>
        }
        @if (t.entryPrice !== null) {
          <div>
            <dt>Entry</dt>
            <dd>
              {{ fmt(t.entryPrice, 5) }}
              @if (t.entryUtc) {
                at the open of {{ t.entryUtc | date: 'd MMM HH:mm' : 'UTC' }}
              }
              (ask = bid + spread for a long)
            </dd>
          </div>
        }
        @if (t.profitBarrier !== null) {
          <div>
            <dt>Profit barrier</dt>
            <dd>{{ fmt(t.profitBarrier, 5) }}</dd>
          </div>
        }
        @if (t.stopBarrier !== null) {
          <div>
            <dt>Stop barrier</dt>
            <dd>{{ fmt(t.stopBarrier, 5) }}</dd>
          </div>
        }
        @if (t.eventLevel !== null) {
          <div>
            <dt>Event level</dt>
            <dd>{{ fmt(t.eventLevel, 5) }}</dd>
          </div>
        }
        @if (t.atr !== null) {
          <div>
            <dt>ATR at decision</dt>
            <dd>
              {{ fmt(t.atr, 6) }} <span class="flag">not sent by this engine; reconstructed</span>
            </dd>
          </div>
        }
        <div>
          <dt>Expiry</dt>
          <dd>
            @if (t.expiryUtc) {
              {{ t.expiryUtc | date: 'd MMM HH:mm' : 'UTC' }}
            } @else {
              past the preview window
            }
          </dd>
        </div>
        <div>
          <dt>Final observation</dt>
          <dd>
            @if (t.resolveUtc) {
              {{ t.resolveUtc | date: 'd MMM HH:mm' : 'UTC' }}
              @if (t.resolveIndexProvenance === 'reconstructed') {
                <span class="flag">bar index reconstructed</span>
              }
            } @else {
              —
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
      </dl>
      @if (t.source === 'reconstruction' && t.reconstructionDisagrees) {
        <p class="warn small" role="note">
          The browser's reconstruction ({{ b.target.reconstructedOutcome }}) differs from the
          engine's outcome ({{ b.target.outcome }}): the engine's ATR is warmed inside the warm-up
          bars, the reconstruction only from the preview window. The engine's outcome and net R are
          authoritative; the barrier prices shown are approximate.
        </p>
      }
      <p class="muted small">{{ gaps }}</p>
      @if (t.path.length) {
        <details>
          <summary>
            Price path ({{ t.path.length }} bar{{ t.path.length === 1 ? '' : 's' }},
            {{ t.source === 'engine' ? 'engine' : 'reconstructed'
            }}{{
              t.source === 'reconstruction' && b.target.pathTruncated
                ? ', cut at the preview end'
                : ''
            }})
          </summary>
          <table class="tbl">
            <caption class="sr-only">
              Price path of the target window
            </caption>
            <thead>
              <tr>
                <th scope="col">Bar (UTC)</th>
                <th scope="col">Open</th>
                <th scope="col">High</th>
                <th scope="col">Low</th>
                <th scope="col">Close</th>
                @if (t.source === 'engine') {
                  <th scope="col">Exit high</th>
                  <th scope="col">Exit low</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (p of t.path; track p.openUtc) {
                <tr [class.sel]="isResolveBar(p.openUtc)">
                  <th scope="row">{{ p.openUtc | date: 'd MMM HH:mm' : 'UTC' }}</th>
                  <td>{{ fmt(p.open, 5) }}</td>
                  <td>{{ fmt(p.high, 5) }}</td>
                  <td>{{ fmt(p.low, 5) }}</td>
                  <td>{{ fmt(p.close, 5) }}</td>
                  @if (t.source === 'engine') {
                    <td>{{ fmt(p.exitHigh, 5) }}</td>
                    <td>{{ fmt(p.exitLow, 5) }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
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
        <table class="tbl">
          <caption class="sr-only">
            The bar's role in each fold
          </caption>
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
                <th scope="row">{{ f.fold + 1 }}</th>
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
  readonly signed = signed;
  readonly gaps = ENGINE_TRACE_GAPS;
  readonly inspection = input.required<BarInspection>();
  /** W4: the study and draft the engine trace of the selected bar is read for (`POST target-preview`); 0 = none. */
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly featureSource = input('');
  /** The preview bars and timeframe (to place the engine's final observation on a bar); optional. */
  readonly times = input<readonly string[]>([]);
  readonly step = output<-1 | 1>();
  readonly closed = output<void>();
  readonly openFeature = output<string>();

  private readonly trace = signal<{
    decisionUtc: string;
    trace: TargetTrace | null;
    error: string | null;
  } | null>(null);
  readonly traceStatus = signal<TraceStatus>('idle');
  private sub: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  readonly target = computed(() => {
    const b = this.inspection();
    const tr = this.trace();
    const mine = tr && tr.decisionUtc === b.decisionUtc ? tr : null;
    return inspectTarget(
      b,
      mine?.trace ?? null,
      { times: this.times(), timeframe: this.barTimeframe() },
      mine?.error ?? this.noTraceReason(),
    );
  });

  constructor() {
    // A new selection (or a changed draft) aborts the previous trace call: a late answer never overwrites a newer bar.
    effect(() => {
      const b = this.inspection();
      const id = this.studyId();
      const json = this.studyJson();
      const src = this.featureSource();
      untracked(() => this.requestTrace(b.barOpenUtc, b.decisionUtc, id, json, src));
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

  private requestTrace(
    barOpenUtc: string,
    decisionUtc: string,
    id: number,
    json: string,
    src: string,
  ): void {
    this.cancel();
    if (id <= 0 || !json || !this.auth.hasPermission('studio.edit')) {
      this.traceStatus.set('unavailable');
      return;
    }
    this.traceStatus.set('loading');
    this.timer = setTimeout(() => {
      this.sub = this.dataApi
        .targetPreview(id, { studyJson: json, featureSource: src, fromUtc: barOpenUtc, take: 1 })
        .subscribe({
          next: (r) => {
            if (!r.status || !r.data) {
              this.trace.set({ decisionUtc, trace: null, error: r.message ?? 'refused' });
              this.traceStatus.set('unavailable');
              return;
            }
            const row = traceForDecision(r.data.rows, decisionUtc);
            const err = row
              ? null
              : r.data.rows.length
                ? null
                : (r.data.diagnostics.find((d) => d.severity === 'Error')?.message ??
                  'no row for this decision');
            this.trace.set({ decisionUtc, trace: row ?? r.data.rows[0] ?? null, error: err });
            this.traceStatus.set(row ? 'engine' : 'unavailable');
          },
          error: (e: unknown) => {
            this.trace.set({
              decisionUtc,
              trace: null,
              error: failureState(e, 'the call failed').message,
            });
            this.traceStatus.set('unavailable');
          },
        });
    }, 250);
  }

  /** The bar duration, read off the inspection itself (decision = the bar's close). */
  private readonly barMs = computed(() => {
    const b = this.inspection();
    return Date.parse(b.decisionUtc) - Date.parse(b.barOpenUtc);
  });
  readonly barTimeframe = computed(
    () => Object.entries(TIMEFRAME_MS).find(([, ms]) => ms === this.barMs())?.[0] ?? 'H1',
  );

  /** The path bar the target resolved on (its close, or its open for a gap fill, is the final observation). */
  isResolveBar(openUtc: string): boolean {
    const r = this.target().resolveUtc;
    if (!r) return false;
    const o = Date.parse(openUtc);
    const at = Date.parse(r);
    return o + this.barMs() === at || o === at;
  }

  readonly availabilityNote = computed(() =>
    this.inspection().inputs.some((i) => i.availabilityBasis === 'decisionClock')
      ? 'Availability follows the decision clock (a value is known at its bar’s close): per-input availability times are not sent by this engine; reconstructed.'
      : null,
  );

  predictionLabel(s: PredictionState): string {
    return PREDICTION_LABEL[s];
  }
}
