import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';

import type { BarInspection, PredictionState } from '../../model/bar-inspector';
import { fmt, signed } from '../../research-studio.logic';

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
      @let t = b.target;
      <dl class="kv">
        <div>
          <dt>Outcome</dt>
          <dd>
            {{ t.outcome }}
            @if (t.label !== null) {
              · label {{ t.label }}
            }
            @if (t.netR !== null) {
              · net {{ signed(t.netR, 3) }}R
            }
          </dd>
        </div>
        @if (t.unlabelledReason) {
          <div>
            <dt>Why no label</dt>
            <dd>{{ t.unlabelledReason }}</dd>
          </div>
        }
        @if (t.entryPrice !== null) {
          <div>
            <dt>Entry</dt>
            <dd>
              {{ fmt(t.entryPrice, 5) }} at the open of
              {{ t.entryUtc | date: 'd MMM HH:mm' : 'UTC' }} (ask = bid + spread for a long)
            </dd>
          </div>
        }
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
        @if (t.atr !== null) {
          <div>
            <dt>ATR at decision</dt>
            <dd>{{ fmt(t.atr, 6) }}</dd>
          </div>
        }
        <div>
          <dt>Window</dt>
          <dd>
            @if (t.horizonEndUtc) {
              to {{ t.horizonEndUtc | date: 'd MMM HH:mm' : 'UTC' }}
            } @else {
              past the preview window
            }
          </dd>
        </div>
        <div>
          <dt>Resolution</dt>
          <dd>
            @if (t.resolveUtc) {
              {{ t.resolveUtc | date: 'd MMM HH:mm' : 'UTC' }} at {{ fmt(t.exitPrice, 5) }}
            } @else {
              —
            }
          </dd>
        </div>
      </dl>
      @if (t.matchesEngine === false) {
        <p class="warn small" role="note">
          The browser's reconstruction ({{ t.reconstructedOutcome }}) differs from the engine's
          outcome ({{ t.outcome }}): the engine's ATR is warmed inside the warm-up bars, the
          reconstruction only from the preview window. The engine's outcome and net R are
          authoritative; the barrier prices shown are approximate.
        </p>
      } @else if (t.matchesEngine) {
        <p class="muted small">
          Barrier prices reconstructed with the engine's rules; they reproduce the engine's outcome.
        </p>
      }
      @if (t.path.length) {
        <details>
          <summary>
            Price path ({{ t.path.length }} bar{{ t.path.length === 1 ? '' : 's'
            }}{{ t.pathTruncated ? ', cut at the preview end' : '' }})
          </summary>
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Bar (UTC)</th>
                <th scope="col">Open</th>
                <th scope="col">High</th>
                <th scope="col">Low</th>
                <th scope="col">Close</th>
              </tr>
            </thead>
            <tbody>
              @for (p of t.path; track p.index) {
                <tr [class.sel]="p.index === t.resolveIndex">
                  <th scope="row">{{ p.openUtc | date: 'd MMM HH:mm' : 'UTC' }}</th>
                  <td>{{ fmt(p.open, 5) }}</td>
                  <td>{{ fmt(p.high, 5) }}</td>
                  <td>{{ fmt(p.low, 5) }}</td>
                  <td>{{ fmt(p.close, 5) }}</td>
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
  readonly fmt = fmt;
  readonly signed = signed;
  readonly inspection = input.required<BarInspection>();
  /** W4: the study and draft the engine trace of the selected bar is read for (`POST target-preview`); 0 = none. */
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly step = output<-1 | 1>();
  readonly closed = output<void>();
  readonly openFeature = output<string>();

  readonly availabilityNote = computed(() =>
    this.inspection().inputs.some((i) => i.availabilityBasis === 'decisionClock')
      ? 'Availability follows the decision clock (a value is known at its bar’s close). Per-input availability for other feeds arrives with the engine’s data builder.'
      : null,
  );

  predictionLabel(s: PredictionState): string {
    return PREDICTION_LABEL[s];
  }
}
