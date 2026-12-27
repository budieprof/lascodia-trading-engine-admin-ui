import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import type { Subscription } from 'rxjs';

import { fmt } from '../../research-studio.logic';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import type { TrialDecision } from '../../types/examples.types';
import {
  type ExamplesRefusal,
  examplesRefusal,
  examplesRefusalOfError,
} from '../../model/trial-examples';
import {
  DECISION_BARS_BEFORE,
  type DecisionRef,
  decisionChart,
  decisionChartInspection,
  decisionPrediction,
  decisionTitle,
  decisionVerification,
  foldRoleText,
  foldRows,
} from '../../model/run-decision';
import { resolvedText } from '../../model/studio-format';
import { inputKindLabel } from '../../model/target-trace';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';
import { TargetChartComponent } from '../target-chart/target-chart.component';

/**
 * Review fix (2026-12-16, finding 3): the inspector of ONE run decision — any decision the caller may see, development or
 * final evaluation — read from `GET trials/{id}/decisions/{decisionIndex}`. The engine rebuilds the run's rows from its
 * frozen revision (the training-examples machinery: same access, data rights, holdout seal and proofs), so every number
 * here is the run's own: the bars around the decision, the feature values the model saw, the target trace, the fold roles
 * and the stored prediction. It never re-previews the draft, and a new selection replaces any earlier answer or refusal
 * (nothing stale is left behind).
 */
@Component({
  selector: 'app-rs-run-decision',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, StudioFoldPipe, StudioRPipe, TargetChartComponent],
  template: `
    <section class="insp" tabindex="-1" aria-labelledby="rs-rd-title" data-testid="rs-run-decision">
      <header class="head">
        <h4 id="rs-rd-title">
          Decision {{ decisionRef().decisionTimeUtc ?? '' | rsUtc: 'd MMM y, HH:mm' }}
          <span class="muted small">(row #{{ decisionRef().decisionIndex }})</span>
        </h4>
        <button
          type="button"
          class="btn"
          (click)="closed.emit()"
          aria-label="Close the decision inspector"
        >
          ×
        </button>
      </header>

      @if (loading()) {
        <p class="muted small" role="status" aria-live="polite" data-testid="rs-rd-loading">
          Rebuilding the run's rows from its frozen revision and proving them against what the run
          stored… The first read of a run can take a while; later decisions come from the engine's
          cache.
        </p>
      }
      @if (refusal(); as r) {
        <div class="state" role="alert" [attr.data-testid]="'rs-rd-refusal-' + r.kind">
          <strong>{{ r.kind === 'error' ? 'Could not open this decision' : r.title }}</strong>
          @if (r.proof) {
            <span class="proof" data-testid="rs-rd-failed-proof">
              Failed proof: <strong>{{ r.proofLabel }}</strong></span
            >
          }
          <span> — {{ r.message }}</span>
          @if (r.kind !== 'rights' && r.kind !== 'notFound' && r.kind !== 'ensemble') {
            <button type="button" class="btn btn-sm" (click)="load()">Retry</button>
          }
        </div>
      }

      @if (data(); as d) {
        <p class="small" data-testid="rs-rd-title">{{ title() }}</p>
        <p class="small">
          Decision at the bar's close, {{ d.decisionTimeUtc | rsUtc: 'd MMM y, HH:mm' }} (bar
          opening {{ d.barOpenUtc | rsUtc: 'd MMM y, HH:mm' }}).
          @if (d.runKind === 'FinalEvaluation') {
            <span class="tag">Final evaluation (holdout, spent)</span>
          }
        </p>
        @let v = verification();
        <p class="small" [class.ok]="v.ok" [class.bad]="!v.ok" data-testid="rs-rd-verification">
          {{ v.ok ? '✓' : '✕' }} {{ v.text }}
        </p>
        @if (v.runtimeChange; as rc) {
          <p class="small runtime-change" data-testid="rs-rd-runtime-change">
            <span class="runtime"
              >Run's runtime: <code>{{ rc.run }}</code></span
            >
            <span class="runtime"
              >This server's runtime: <code>{{ rc.current }}</code></span
            >
          </p>
        }

        @if (chart(); as c) {
          <app-rs-target-chart
            [preview]="c"
            [selected]="d.decisionBarPosition"
            [inspection]="chartInspection()"
            height="300px"
            ariaLabel="The run's bars around the decision (BID), entry, barriers and resolution"
          />
        }
        @if (d.barsWithheldReason) {
          <p class="small warn">Bars withheld: {{ d.barsWithheldReason }}</p>
        } @else if (d.barsNote) {
          <p class="small muted">{{ d.barsNote }}</p>
        }

        <h5>Prediction</h5>
        @let p = prediction();
        <p class="small" data-testid="rs-rd-prediction">
          @if (p.state === 'scored') {
            <strong>Scored</strong> · {{ d.trialKey }} · {{ p.fold | rsFold }} · raw
            {{ fmt(p.raw, 4) }} · calibrated <strong>{{ fmt(p.calibrated, 4) }}</strong> ·
            {{
              p.decision === 'take'
                ? 'take'
                : p.decision === 'skip'
                  ? 'skip (negative prediction)'
                  : 'abstain'
            }}
            · label {{ p.label ?? '—' }} ({{ p.outcome }})
          } @else {
            <strong>No prediction</strong>
          }
        </p>
        <p class="small muted">{{ p.reason }}</p>

        <h5>Feature values the model saw</h5>
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Feature values table">
          <table class="tbl" data-testid="rs-rd-features">
            <thead>
              <tr>
                <th scope="col">Column</th>
                <th scope="col">Value</th>
                <th scope="col">Sets</th>
              </tr>
            </thead>
            <tbody>
              @for (f of d.features; track f.name) {
                <tr>
                  <th scope="row">{{ f.name }}</th>
                  <td>
                    @if (f.withheld) {
                      <span class="na" [title]="f.withheldReason ?? ''"
                        >withheld — {{ f.withheldReason }}</span
                      >
                    } @else if (f.value === null) {
                      <span class="na">na</span>
                    } @else {
                      {{ fmt(f.value, 6) }}
                    }
                  </td>
                  <td>{{ f.sets.join(', ') || '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <h5>Target</h5>
        @if (d.trace; as t) {
          <dl class="kv small" data-testid="rs-rd-target">
            <dt>Outcome</dt>
            <dd>
              {{ t.outcome }} · label {{ t.label ?? '—'
              }}{{ t.className ? ' (' + t.className + ')' : '' }} · net {{ t.netR | rsR }}
            </dd>
            <dt>Reason</dt>
            <dd>{{ t.reason }}</dd>
            @if (t.entryPrice !== null) {
              <dt>Entry</dt>
              <dd>
                {{ fmt(t.entryPrice, 5) }} at the open of
                {{ t.earliestEntryUtc | rsUtc: 'd MMM HH:mm' }}
              </dd>
            }
            @if (t.profitBarrier !== null) {
              <dt>Profit barrier</dt>
              <dd>{{ fmt(t.profitBarrier, 5) }}</dd>
            }
            @if (t.stopBarrier !== null) {
              <dt>Stop barrier</dt>
              <dd>{{ fmt(t.stopBarrier, 5) }}</dd>
            }
            @if (t.atr !== null && t.atr !== undefined) {
              <dt>ATR at decision</dt>
              <dd>{{ fmt(t.atr, 6) }}</dd>
            }
            <dt>Resolved</dt>
            <dd>{{ resolved() }}</dd>
          </dl>
          @if (d.traceNote) {
            <p class="small" [class.warn]="d.traceMatchesRunLabel === false">{{ d.traceNote }}</p>
          }
          @if (t.inputs?.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Decision inputs table"
            >
              <table class="tbl" data-testid="rs-rd-inputs">
                <caption class="small">
                  Every input this decision could read, with the instant it became available (UTC)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Input</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Available</th>
                    <th scope="col">State</th>
                    <th scope="col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of t.inputs; track x.kind + x.input) {
                    <tr>
                      <th scope="row">
                        <code>{{ x.input }}</code>
                      </th>
                      <td>{{ kindLabel(x.kind) }}</td>
                      <td>{{ x.availableAtUtc | rsUtc: 'd MMM HH:mm' : false }}</td>
                      <td>{{ x.state }}</td>
                      <td>{{ x.value === null ? '—' : fmt(x.value, 6) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        } @else {
          <p class="small muted">The engine returned no target trace for this decision.</p>
        }

        <h5>Fold membership</h5>
        @let fr = folds();
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Fold membership table">
          <table class="tbl" data-testid="rs-rd-folds">
            <thead>
              <tr>
                <th scope="col">Fold</th>
                <th scope="col">Role</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              @for (f of fr.rows; track f.fold) {
                <tr>
                  <th scope="row">{{ f.fold | rsFold: 'n' }}</th>
                  <td>{{ f.role }}</td>
                  <td>{{ roleText(f) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (fr.outside) {
          <p class="small muted">Outside the window of {{ fr.outside }} other fold(s).</p>
        }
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
        min-width: 0;
        max-width: 100%;
      }
      .proof {
        display: block;
        margin: 2px 0;
      }
      .runtime-change {
        margin: 4px 0;
        overflow-wrap: anywhere;
      }
      .runtime-change .runtime {
        display: block;
      }
      .runtime-change code {
        overflow-wrap: anywhere;
        word-break: break-all;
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
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
      .warn {
        color: var(--warning, #ff9500);
      }
      .ok {
        color: var(--profit, #16a34a);
      }
      .bad {
        color: var(--loss, #dc2626);
      }
      .na {
        color: var(--warning, #ff9500);
        font-style: italic;
      }
      .tag {
        border: 1px solid var(--border);
        border-radius: 4px;
        padding: 0 4px;
        margin-left: 4px;
      }
      .state {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 8px;
        margin: 6px 0;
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
      }
      .kv {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 10px;
        margin: 0;
      }
      .kv dt {
        color: var(--text-tertiary);
      }
      .kv dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class RunDecisionComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly fmt = fmt;
  readonly kindLabel = inputKindLabel;
  readonly roleText = foldRoleText;

  /** The decision to open (a new value aborts the previous read and clears its answer or refusal). */
  readonly decisionRef = input.required<DecisionRef>();
  /** The study's target horizon (marks the horizon end on the chart); null = not marked. */
  readonly horizonBars = input<number | null>(null);
  readonly closed = output<void>();

  readonly data = signal<TrialDecision | null>(null);
  readonly refusal = signal<ExamplesRefusal | null>(null);
  readonly loading = signal(false);
  private sub: Subscription | null = null;

  readonly title = computed(() => {
    const d = this.data();
    return d ? decisionTitle(d) : '';
  });
  readonly chart = computed(() => {
    const d = this.data();
    return d ? decisionChart(d) : null;
  });
  readonly chartInspection = computed(() => {
    const d = this.data();
    return d ? decisionChartInspection(d, this.horizonBars()) : null;
  });
  readonly prediction = computed(() => decisionPrediction(this.data()!));
  readonly verification = computed(() => decisionVerification(this.data()!));
  readonly folds = computed(() => foldRows(this.data()!));
  readonly resolved = computed(() => {
    const t = this.data()?.trace;
    return resolvedText(t?.resolveBarOpenUtc ?? null, t?.finalObservationUtc ?? null);
  });

  constructor() {
    effect(() => {
      const ref = this.decisionRef();
      untracked(() => this.load(ref));
    });
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  load(ref: DecisionRef = this.decisionRef()): void {
    this.sub?.unsubscribe();
    this.data.set(null);
    this.refusal.set(null);
    this.loading.set(true);
    this.sub = this.api
      .trialDecision(ref.trialId, ref.decisionIndex, { barsBefore: DECISION_BARS_BEFORE })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          if (r.status && r.data) {
            this.data.set(r.data);
            queueMicrotask(() => this.host.nativeElement.querySelector('section')?.focus());
          } else this.refusal.set(examplesRefusal(r.responseCode ?? null, r.message ?? null));
        },
        error: (e: unknown) => {
          this.loading.set(false);
          this.refusal.set(examplesRefusalOfError(e));
        },
      });
  }
}
