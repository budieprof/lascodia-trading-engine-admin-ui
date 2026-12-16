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
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { errorText } from '@features/iam/iam.logic';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type {
  ProbabilityMetrics,
  ResearchStudyTrial,
  TrialComparison,
} from '../../research-studio.types';
import { comparisonVerdict, fmt, pct, signed } from '../../research-studio.logic';

type MetricRow = {
  label: string;
  get: (m: ProbabilityMetrics) => number | null;
  digits: number;
  percent?: boolean;
  lowerIsBetter?: boolean;
};

const METRICS: MetricRow[] = [
  { label: 'Common rows', get: (m) => m.n, digits: 0 },
  { label: 'Base rate', get: (m) => m.baseRate, digits: 2, percent: true },
  { label: 'Brier', get: (m) => m.brier, digits: 5, lowerIsBetter: true },
  { label: 'Baseline Brier', get: (m) => m.baselineBrier, digits: 5 },
  { label: 'Brier skill', get: (m) => m.brierSkill, digits: 2, percent: true },
  { label: 'Log loss', get: (m) => m.logLoss, digits: 4, lowerIsBetter: true },
  { label: 'AUC', get: (m) => m.auc, digits: 3 },
];

/**
 * Paired comparison of ANY two trials of the study (plan §9 `POST /compare`): on their common decisions only,
 * with the rows each has that the other lacks, both metric sets on identical rows, the paired Brier difference
 * with its block-bootstrap interval, and the engine's note. Refused (in the engine's words) across different
 * targets. The control can be pinned as the baseline for later comparisons.
 */
@Component({
  selector: 'app-rs-compare-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <div class="pick" role="group" aria-label="Choose two trials">
      <label>
        Control (baseline)
        <select class="input" [ngModel]="controlId()" (ngModelChange)="controlId.set(+$event)">
          <option [ngValue]="0" disabled>Choose a trial</option>
          @for (t of trials(); track t.id) {
            <option [ngValue]="t.id">{{ optionLabel(t) }}</option>
          }
        </select>
      </label>
      <button type="button" class="btn" (click)="swap()" aria-label="Swap control and candidate">
        ⇄
      </button>
      <label>
        Candidate
        <select class="input" [ngModel]="candidateId()" (ngModelChange)="candidateId.set(+$event)">
          <option [ngValue]="0" disabled>Choose a trial</option>
          @for (t of trials(); track t.id) {
            <option [ngValue]="t.id">{{ optionLabel(t) }}</option>
          }
        </select>
      </label>
      <button
        type="button"
        class="btn btn-primary"
        [disabled]="!canCompare() || loading()"
        (click)="compare()"
      >
        {{ loading() ? 'Comparing…' : 'Compare' }}
      </button>
      @if (pinnedId() !== controlId() && controlId()) {
        <button type="button" class="link" (click)="pin.emit(controlId())">
          Pin the control as baseline
        </button>
      } @else if (pinnedId() && pinnedId() === controlId()) {
        <span class="muted small">Pinned baseline</span>
      }
    </div>
    @if (error()) {
      <p class="err" role="alert">{{ error() }}</p>
    }
    @if (result(); as r) {
      @let v = verdict();
      <p [class]="'verdict verdict--' + v.verdict" role="status">{{ v.text }}</p>
      <p class="muted small">
        {{ r.commonRows }} common decisions (matched by symbol and time) ·
        {{ r.controlOnlyRows }} only in the control · {{ r.candidateOnlyRows }} only in the
        candidate — those are excluded from every figure below.
      </p>
      <table class="tbl">
        <caption class="sr-only">
          Both trials on their common decisions
        </caption>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">{{ r.controlKey }} (control)</th>
            <th scope="col">{{ r.candidateKey }} (candidate)</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          @for (m of metrics; track m.label) {
            @let a = m.get(r.control);
            @let b = m.get(r.candidate);
            <tr>
              <th scope="row">{{ m.label }}</th>
              <td>{{ show(a, m) }}</td>
              <td>{{ show(b, m) }}</td>
              <td>{{ a !== null && b !== null && m.digits > 0 ? signedShow(b - a, m) : '' }}</td>
            </tr>
          }
        </tbody>
      </table>
      <h5>Paired Brier difference (candidate − control)</h5>
      <p>
        Pooled {{ signed(r.brierDelta.pooledDelta, 5) }} · mean per fold
        {{ signed(r.brierDelta.meanFoldDelta, 5) }} · 95% CI [{{ signed(r.brierDelta.ciLow, 5) }},
        {{ signed(r.brierDelta.ciHigh, 5) }}] · {{ r.brierDelta.foldsImproved }} of
        {{ r.brierDelta.folds }} folds improved · blocks of {{ r.brierDelta.blockBars }} bars,
        {{ r.brierDelta.resamples }} resamples.
      </p>
      <p class="muted small">{{ r.note }}</p>
    } @else if (!error()) {
      <p class="muted">
        Choose two trials of this study (any runs, any revisions) to compare them on the decisions
        they share.
      </p>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .pick {
        display: flex;
        gap: 8px;
        align-items: flex-end;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }
      .pick label {
        display: flex;
        flex-direction: column;
        font-size: 0.82rem;
        gap: 2px;
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 8px;
        background: transparent;
        color: inherit;
        max-width: 360px;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 10px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .btn-primary {
        background: var(--accent, #0071e3);
        color: var(--accent-contrast, #fff);
        border-color: transparent;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.82rem;
      }
      .muted {
        color: var(--text-tertiary);
        font-size: 0.85rem;
      }
      .small {
        font-size: 0.78rem;
      }
      .err {
        color: var(--loss);
      }
      h5 {
        margin: 10px 0 4px;
        font-size: 0.85rem;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.82rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 3px 6px;
        border-bottom: 1px solid var(--border);
      }
      .verdict--better {
        color: var(--profit);
      }
      .verdict--worse {
        color: var(--loss);
      }
      .verdict--inconclusive,
      .verdict--unavailable {
        color: var(--text-tertiary);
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
export class ComparePanelComponent {
  private readonly api = inject(ResearchStudioApiService);
  private readonly date = new DatePipe('en-GB');
  readonly signed = signed;
  readonly metrics = METRICS;

  readonly trials = input.required<readonly ResearchStudyTrial[]>();
  /** Preselect a pair (from a run comparison or a "compare with baseline" link); compares at once. */
  readonly request = input<{ controlId: number; candidateId: number } | null>(null);
  readonly pinnedId = input<number | null>(null);
  readonly pin = output<number>();

  readonly controlId = signal(0);
  readonly candidateId = signal(0);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<TrialComparison | null>(null);
  private sub: Subscription | null = null;

  readonly canCompare = computed(
    () => this.controlId() > 0 && this.candidateId() > 0 && this.controlId() !== this.candidateId(),
  );
  readonly verdict = computed(() => {
    const r = this.result();
    if (!r) return { verdict: 'unavailable' as const, text: '' };
    return comparisonVerdict({
      learnerId: '',
      controlSet: r.controlKey,
      candidateSet: r.candidateKey,
      brierDelta: r.brierDelta,
    });
  });

  constructor() {
    effect(() => {
      const req = this.request();
      const pinned = this.pinnedId();
      untracked(() => {
        if (req) {
          this.controlId.set(req.controlId);
          this.candidateId.set(req.candidateId);
          this.compare();
        } else if (pinned && !this.controlId()) {
          this.controlId.set(pinned);
        }
      });
    });
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  optionLabel(t: ResearchStudyTrial): string {
    return `#${t.id} ${t.key} — run ${t.researchStudyRunId}, rev ${t.revisionNumber}${t.reused ? ' (reused)' : ''} · ${this.date.transform(t.createdAtUtc, 'd MMM HH:mm') ?? ''}`;
  }

  swap(): void {
    const c = this.controlId();
    this.controlId.set(this.candidateId());
    this.candidateId.set(c);
    if (this.result()) this.compare();
  }

  compare(): void {
    if (!this.canCompare()) return;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.sub = this.api.compare(this.controlId(), this.candidateId()).subscribe({
      next: (r) => {
        this.loading.set(false);
        if (r.status && r.data) this.result.set(r.data);
        else {
          this.result.set(null);
          this.error.set(r.message ?? 'The trials could not be compared.');
        }
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(errorText(e, 'The trials could not be compared.'));
      },
    });
  }

  show(v: number | null, m: MetricRow): string {
    if (v == null) return '—';
    return m.percent ? pct(v, m.digits) : m.digits === 0 ? String(v) : fmt(v, m.digits);
  }

  signedShow(d: number, m: MetricRow): string {
    return m.percent ? `${d > 0 ? '+' : ''}${(d * 100).toFixed(m.digits)} pp` : signed(d, m.digits);
  }
}
