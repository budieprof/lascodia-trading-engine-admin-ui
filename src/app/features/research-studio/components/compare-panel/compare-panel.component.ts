import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { formatUtc } from '../../model/studio-format';
import type { PanelState } from '../../model/panel-state';
import { PanelStateComponent } from '../panel-state/panel-state.component';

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
  /** The unit (or scale) the row's values are in — every number is labelled (kit §7). */
  unit: string;
  get: (m: ProbabilityMetrics) => number | null;
  digits: number;
  percent?: boolean;
  lowerIsBetter?: boolean;
};

const METRICS: MetricRow[] = [
  { label: 'Common rows', unit: 'decisions', get: (m) => m.n, digits: 0 },
  { label: 'Base rate', unit: '% of rows', get: (m) => m.baseRate, digits: 2, percent: true },
  {
    label: 'Brier',
    unit: '0–1, lower is better',
    get: (m) => m.brier,
    digits: 5,
    lowerIsBetter: true,
  },
  { label: 'Baseline Brier', unit: '0–1', get: (m) => m.baselineBrier, digits: 5 },
  {
    label: 'Brier skill',
    unit: '% vs baseline',
    get: (m) => m.brierSkill,
    digits: 2,
    percent: true,
  },
  {
    label: 'Log loss',
    unit: 'nats, lower is better',
    get: (m) => m.logLoss,
    digits: 4,
    lowerIsBetter: true,
  },
  { label: 'AUC', unit: '0–1, 0.5 = chance', get: (m) => m.auc, digits: 3 },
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
  imports: [FormsModule, RouterLink, PanelStateComponent],
  template: `
    @if (ledgerState(); as ls) {
      <!-- The trial ledger's own read: loading / failure are never an empty picker (failure ≠ empty). -->
      @if (ls.status !== 'ready' && ls.status !== 'idle') {
        <app-rs-panel-state
          data-testid="rs-compare-ledger-state"
          [state]="ls"
          loadingText="Loading the trial ledger…"
          emptyText="No trial yet: Freeze & run creates the first trials to compare."
          (retry)="retryLedger.emit()"
        />
      }
    }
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
      <!-- Each side named: which trial, of which run and revision, with which learner and feature set. -->
      <div class="sides" data-testid="rs-compare-sides">
        @for (side of sides(); track side.role) {
          <dl class="side" [attr.aria-label]="side.role + ' trial'">
            <div class="side__role">{{ side.role }}</div>
            <div>
              <dt>Trial</dt>
              <dd>
                <code>#{{ side.id }} {{ side.key }}</code>
              </dd>
            </div>
            @if (side.trial; as t) {
              <div>
                <dt>Run</dt>
                <dd>
                  <a
                    [routerLink]="[]"
                    [queryParams]="{ tab: 'results', run: t.researchStudyRunId, trial: t.id }"
                    queryParamsHandling="merge"
                    [attr.data-testid]="'rs-compare-run-' + side.role"
                    >run #{{ t.researchStudyRunId }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Revision</dt>
                <dd>
                  <a
                    [routerLink]="[]"
                    [queryParams]="{ tab: 'history' }"
                    queryParamsHandling="merge"
                    >revision {{ t.revisionNumber }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Learner</dt>
                <dd
                  >{{ t.learnerId }} <span class="muted small">({{ t.learnerType }})</span></dd
                >
              </div>
              <div>
                <dt>Feature set</dt>
                <dd>
                  <code>{{ t.featureSet }}</code>
                </dd>
              </div>
            } @else {
              <div>
                <dt>Run</dt>
                <dd class="muted">not in the ledger shown</dd>
              </div>
            }
          </dl>
        }
      </div>
      <div class="wrap" tabindex="0" role="region" aria-label="Paired comparison table">
        <table class="tbl">
          <caption class="sr-only"> Both trials on their common decisions </caption>
          <thead>
            <tr>
              <th scope="col">Metric</th>
              <th scope="col">Unit</th>
              <th scope="col" class="num">{{ r.controlKey }} (control)</th>
              <th scope="col" class="num">{{ r.candidateKey }} (candidate)</th>
              <th scope="col" class="num">Difference (candidate − control)</th>
            </tr>
          </thead>
          <tbody>
            @for (m of metrics; track m.label) {
              @let a = m.get(r.control);
              @let b = m.get(r.candidate);
              <tr>
                <th scope="row">{{ m.label }}</th>
                <td class="muted small">{{ m.unit }}</td>
                <td class="num">{{ show(a, m) }}</td>
                <td class="num">{{ show(b, m) }}</td>
                <td class="num">
                  {{ a !== null && b !== null && m.digits > 0 ? signedShow(b - a, m) : '' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <h5>Paired Brier difference (candidate − control; negative = the candidate is better)</h5>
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
        min-width: 0;
      }
      .wrap {
        overflow-x: auto;
        max-width: 100%;
        contain: inline-size;
      }
      .wrap:focus-visible,
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .num {
        text-align: right;
      }
      .tbl thead th {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
        word-break: keep-all;
      }
      .sides {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
        gap: 8px;
        margin: 8px 0;
      }
      .side {
        margin: 0;
        padding: 8px 10px;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 120px), 1fr));
        gap: 4px 12px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        font-size: 12.5px;
      }
      .side__role {
        grid-column: 1 / -1;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .side dt {
        font-size: 10.5px;
        color: var(--text-secondary);
      }
      .side dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      a {
        color: var(--accent);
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
        max-width: min(100%, 360px);
        min-width: 0;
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
export class ComparePanelComponent implements OnInit {
  private readonly api = inject(ResearchStudioApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly signed = signed;
  readonly metrics = METRICS;

  readonly trials = input.required<readonly ResearchStudyTrial[]>();
  /** Preselect a pair (from a run comparison or a "compare with baseline" link); compares at once. */
  readonly request = input<{ controlId: number; candidateId: number } | null>(null);
  readonly pinnedId = input<number | null>(null);
  readonly pin = output<number>();
  /** The trial ledger read's state (the page's), so loading / failure never look like an empty picker. */
  readonly ledgerState = input<PanelState<unknown> | null>(null);
  readonly retryLedger = output<void>();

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

  /** Control and candidate side by side, each with its ledger record when the ledger has it. */
  readonly sides = computed(() => {
    const r = this.result();
    if (!r) return [];
    const byId = (id: number) => this.trials().find((t) => t.id === id) ?? null;
    return [
      { role: 'Control', id: r.controlTrialId, key: r.controlKey, trial: byId(r.controlTrialId) },
      {
        role: 'Candidate',
        id: r.candidateTrialId,
        key: r.candidateKey,
        trial: byId(r.candidateTrialId),
      },
    ];
  });

  /** `?a=&b=` (trial ids) open the comparison a shared link names. */
  ngOnInit(): void {
    if (this.request()) return;
    const q = this.route.snapshot?.queryParamMap;
    const a = Number(q?.get('a'));
    const b = Number(q?.get('b'));
    if (Number.isSafeInteger(a) && a > 0 && Number.isSafeInteger(b) && b > 0 && a !== b) {
      this.controlId.set(a);
      this.candidateId.set(b);
      this.compare();
    }
  }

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
    const skill = t.pooledBrierSkill == null ? '' : ` · skill ${pct(t.pooledBrierSkill, 1)}`;
    return `#${t.id} ${t.key} — run ${t.researchStudyRunId}, rev ${t.revisionNumber}${t.reused ? ' (reused)' : ''}${skill} · ${formatUtc(t.createdAtUtc, 'd MMM y, HH:mm')}`;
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
    const a = this.controlId();
    const b = this.candidateId();
    // The pair is kept in the URL (?a=&b=), so a reload or a shared link shows the same comparison.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { a, b },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.sub = this.api.compare(a, b).subscribe({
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
