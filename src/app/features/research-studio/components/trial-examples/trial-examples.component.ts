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

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type { ResearchStudyRevisionSummary, ResearchStudyTrial } from '../../research-studio.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  EXAMPLE_PARTITIONS,
  type ExamplePartition,
  type TrialExampleColumn,
  type TrialExampleRow,
  type TrialExamples,
} from '../../types/examples.types';
import {
  type ExamplesRefusal,
  clampPageSize,
  columnHeader,
  columnTitle,
  exampleCell,
  examplesPager,
  examplesRefusalOfEnvelope,
  examplesRefusalOfError,
  exclusionText,
  isEnsembleTrialKey,
  orderedColumns,
  rowHasPrediction,
  verificationBadge,
  verificationChecks,
} from '../../model/trial-examples';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../studio-pipes';
import { TIMEFRAME_MS } from '../../model/bar-inspector';
import { barOpenOf, resolvedText } from '../../model/studio-format';

/** Where a row leads: its out-of-sample prediction (test rows) or its bar. */
export interface ExampleRowLink {
  rowId: number;
  decisionTimeUtc: string;
  prediction: boolean;
}

const PAGE_SIZES = [25, 50, 100, 200] as const;

/**
 * A model's training examples (plan §1 "Selecting a model opens its training examples"; engine W11d
 * `GET trials/{id}/examples`): the rows one fold's model was fitted, calibrated or tested on — feature values in the
 * model's column order, label / fit target, outcome — REBUILT by the engine from the run's frozen revision and served
 * only when proven (the verification badge lists every check). Fold and partition pickers, the planner's excluded rows
 * with their reasons, paging (≤ 200 rows), withheld (licensed) columns named with their rule, and every refusal in its
 * own state. Each page is a data-access event in the study's history.
 */
@Component({
  selector: 'app-rs-trial-examples',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective, StudioUtcPipe, StudioFoldPipe, StudioRPipe],
  template: `
    <section
      class="mt"
      aria-labelledby="rs-examples-title"
      data-testid="rs-trial-examples"
      id="rs-trial-examples"
      tabindex="-1"
    >
      <h4 id="rs-examples-title">Training examples of {{ trial().key }}</h4>
      @if (ensemble()) {
        <p class="note" role="status" data-testid="rs-ex-ensemble">
          An ensemble blends its members' out-of-sample scores and fits no model on rows of its own:
          open a member's training examples.
        </p>
      } @else {
        <div class="controls" role="group" aria-label="Which rows">
          <label>
            Fold
            <select
              [appSelectValue]="foldValue()"
              (change)="setFold($any($event.target).value)"
              [disabled]="!folds().length"
              data-testid="rs-ex-fold"
            >
              @if (!folds().length) {
                <option value="">first</option>
              }
              @for (f of folds(); track f) {
                <option [value]="f">{{ f | rsFold }}</option>
              }
            </select>
          </label>
          <label>
            Partition
            <select
              [value]="partition()"
              (change)="setPartition($any($event.target).value)"
              data-testid="rs-ex-partition"
            >
              @for (p of partitions; track p) {
                <option [value]="p" [selected]="p === partition()">{{ partitionLabel(p) }}</option>
              }
            </select>
          </label>
          <label class="check">
            <input
              type="checkbox"
              [checked]="excluded()"
              (change)="setExcluded($any($event.target).checked)"
              data-testid="rs-ex-excluded"
            />
            Excluded rows (purged, embargoed, unlabelled)
          </label>
          <label>
            Rows per page
            <select
              [value]="pageSize()"
              (change)="setPageSize($any($event.target).value)"
              data-testid="rs-ex-size"
            >
              @for (n of pageSizes; track n) {
                <option [value]="n" [selected]="n === pageSize()">{{ n }}</option>
              }
            </select>
          </label>
        </div>

        @if (loading()) {
          <p class="state" role="status" aria-live="polite" data-testid="rs-ex-loading">
            Rebuilding fold rows from the run's frozen revision and proving them against what the
            run stored… The first read of a run can take a while; later pages come from the engine's
            cache.
          </p>
        }
        @if (refusal(); as r) {
          <div
            [class]="'state state--' + r.kind"
            role="alert"
            [attr.data-testid]="'rs-ex-refusal-' + r.kind"
          >
            <strong>{{ r.title }}</strong>
            @if (r.proof) {
              <span class="proof" data-testid="rs-ex-failed-proof">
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
          @let v = badge();
          <details class="verify" data-testid="rs-ex-verification">
            <summary [class.ok]="v.ok" [class.bad]="!v.ok">
              {{ v.ok ? '✓' : '✕' }} {{ v.text }}
            </summary>
            @if (v.runtimeChange; as rc) {
              <p class="small runtime-change" data-testid="rs-ex-runtime-change">
                The engine was deployed since this run. Its rows were rebuilt on the newer runtime
                and every content proof held, so they are the rows the run used.
                <span class="runtime"
                  >Run's runtime: <code>{{ rc.run }}</code></span
                >
                <span class="runtime"
                  >This server's runtime: <code>{{ rc.current }}</code></span
                >
              </p>
            }
            <ul>
              @for (c of checks(); track c.label) {
                <li [class.ok]="c.ok">
                  <strong>{{ c.label }}</strong> {{ c.ok ? 'matched' : 'see note' }} —
                  {{ c.detail }}
                </li>
              }
              <li>Rebuilt {{ d.verification.rebuiltAtUtc | rsUtc: 'd MMM y, HH:mm' }}</li>
            </ul>
          </details>
          <dl class="kv" data-testid="rs-ex-summary">
            <dt>Run</dt>
            <dd>
              #{{ d.runId }} ({{ d.runKind }}) ·
              <span data-testid="rs-ex-revision">{{ revisionText() }}</span> · {{ d.featureSet }} ×
              {{ d.learnerId }} ({{ d.learnerType }})
            </dd>
            <dt>Window</dt>
            <dd>
              fit {{ d.window.fitStartUtc | rsUtc: 'd MMM y' }} · calibration
              {{ d.window.calibrationStartUtc | rsUtc: 'd MMM y' }} · test
              {{ d.window.testStartUtc | rsUtc: 'd MMM y' }} →
              {{ d.window.testEndUtc | rsUtc: 'd MMM y' }}
            </dd>
            <dt>Target</dt>
            <dd>
              {{ d.target.targetType }} · {{ d.target.taskType }} · horizon
              {{ d.target.horizonBars }} bars · fit target =
              {{ d.target.fitTarget }}
              @if (d.target.labelsShuffled) {
                · <strong>labels shuffled</strong> (negative control: the fit target is what the
                learner saw)
              }
              @if (classMapText(); as cm) {
                · classes {{ cm }}
              }
            </dd>
            <dt>Weighting</dt>
            <dd>{{ d.sampleWeighting }}</dd>
            <dt>Lookback</dt>
            <dd>{{ d.lookback ?? 'none (one row per decision)' }}</dd>
            <dt>Preprocessing</dt>
            <dd>{{ d.preprocessing ?? 'none' }}</dd>
            <dt>Partition rows</dt>
            <dd>
              {{ d.partitionRows }} {{ partitionLabel(d.partition) }} rows in {{ d.fold | rsFold }}
            </dd>
            <dt>Exclusions</dt>
            <dd>
              fit purged {{ d.exclusions.recomputed.fitPurged }}, calibration purged
              {{ d.exclusions.recomputed.calibrationPurged }}, calibration embargoed
              {{ d.exclusions.recomputed.calibrationEmbargoed }}, test embargoed
              {{ d.exclusions.recomputed.testEmbargoed }}, unlabelled
              {{ d.exclusions.recomputed.unlabelled }}
              @if (d.exclusions.cohortSplitRows) {
                , cohort split {{ d.exclusions.cohortSplitRows }}
              }
              (equal to the run's stored counts)
            </dd>
          </dl>
          @if (d.withheldColumns.length) {
            <ul class="withheld" data-testid="rs-ex-withheld">
              @for (w of d.withheldColumns; track w.name) {
                <li>
                  <strong>{{ w.name }}</strong> withheld — {{ w.reason }}
                </li>
              }
            </ul>
          }
          @if (d.rows.length) {
            <div
              class="scroll rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Trial examples"
            >
              <table class="tbl" data-testid="rs-ex-rows">
                <caption class="sr-only">
                  {{ partitionLabel(d.partition) }}
                  rows of
                  {{ d.fold | rsFold }}{{ d.excluded ? ' excluded by the planner' : '' }}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Decision (UTC)</th>
                    @if (multiSymbol()) {
                      <th scope="col">Symbol</th>
                    }
                    @for (c of columns(); track c.index) {
                      <th
                        scope="col"
                        [title]="columnTitle(c)"
                        [class.withheld-col]="c.withheld"
                        [attr.data-testid]="'rs-ex-col-' + c.index"
                      >
                        {{ columnHeader(c) }}
                        @if (c.withheld) {
                          <span class="tag">withheld</span>
                        }
                      </th>
                    }
                    <th scope="col">Label</th>
                    <th scope="col">Fit target</th>
                    @if (d.target.fitTarget === 'value') {
                      <th scope="col">Target value</th>
                    }
                    <th scope="col">Outcome</th>
                    <th scope="col">Net R</th>
                    <th scope="col">Resolved (UTC; the resolving bar's open → close)</th>
                    @if (d.excluded) {
                      <th scope="col">Excluded because</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (r of d.rows; track r.rowId) {
                    <tr>
                      <th scope="row">
                        <button
                          type="button"
                          class="link"
                          (click)="open(r)"
                          [attr.data-testid]="'rs-ex-row-' + r.rowId"
                          [title]="
                            hasPrediction()
                              ? 'Open its out-of-sample prediction and bar'
                              : 'Open its bar (fit and calibration rows have no out-of-sample prediction)'
                          "
                        >
                          #{{ r.rowId }}
                        </button>
                      </th>
                      <td>{{ r.decisionTimeUtc | rsUtc: 'd MMM y HH:mm' : false }}</td>
                      @if (multiSymbol()) {
                        <td>{{ r.symbol }}</td>
                      }
                      @for (c of columns(); track c.index) {
                        @let cell = cellOf(r, c);
                        @switch (cell.kind) {
                          @case ('withheld') {
                            <td class="withheld-cell" [title]="cell.reason">withheld</td>
                          }
                          @case ('na') {
                            <td class="muted">na</td>
                          }
                          @default {
                            <td>{{ cell.kind === 'value' ? cell.text : '' }}</td>
                          }
                        }
                      }
                      <td>{{ r.label ?? '—' }}</td>
                      <td>{{ r.fitTarget ?? '—' }}</td>
                      @if (d.target.fitTarget === 'value') {
                        <td>{{ r.targetValue ?? '—' }}</td>
                      }
                      <td>{{ r.outcome }}</td>
                      <td>{{ r.netR | rsR }}</td>
                      <td [attr.data-testid]="'rs-ex-resolved-' + r.rowId">
                        {{ resolvedOf(r) }}
                      </td>
                      @if (d.excluded) {
                        <td [attr.data-testid]="'rs-ex-reason-' + r.rowId">
                          {{ exclusionText(r.exclusionReason) }}
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @let pg = pager();
            <nav class="pager" aria-label="Training example pages" data-testid="rs-ex-pager">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="pg.page <= 1 || loading()"
                (click)="goPage(1)"
              >
                First
              </button>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="pg.page <= 1 || loading()"
                (click)="goPage(pg.page - 1)"
                data-testid="rs-ex-prev"
              >
                Previous
              </button>
              <span role="status" data-testid="rs-ex-page"
                >Rows {{ pg.first }}–{{ pg.last }} of {{ pg.total }} · page {{ pg.page }} of
                {{ pg.pages }}</span
              >
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="pg.page >= pg.pages || loading()"
                (click)="goPage(pg.page + 1)"
                data-testid="rs-ex-next"
              >
                Next
              </button>
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="pg.page >= pg.pages || loading()"
                (click)="goPage(pg.pages)"
              >
                Last
              </button>
            </nav>
          } @else {
            <p class="muted small" role="status" data-testid="rs-ex-empty">
              @if (d.excluded) {
                The planner excluded no rows from this partition of {{ d.fold | rsFold }}.
              } @else {
                {{ d.fold | rsFold }} has no {{ partitionLabel(d.partition) }} rows.
              }
            </p>
          }
          <p class="muted small">
            Each page you read is recorded in the study's history (a data-access event).
          </p>
        }
      }
    </section>
  `,
  styles: [
    `
      .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: end;
        margin: 6px 0;
        font-size: 0.8rem;
      }
      .controls label {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .controls .check {
        flex-direction: row;
        align-items: center;
        gap: 4px;
      }
      .state {
        padding: 6px 8px;
        border: 1px solid var(--border);
        border-radius: 6px;
        font-size: 0.85rem;
        margin: 6px 0;
      }
      .state--holdoutSealed,
      .state--rights,
      .state--disabled,
      .state--dataRights {
        border-color: var(--warning, #c80);
      }
      .state--unverified,
      .state--error,
      .state--quarantined,
      .state--dataCorrected,
      .state--notFound {
        border-color: var(--danger, #d33);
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
      .verify summary {
        cursor: pointer;
        font-size: 0.85rem;
      }
      .verify .ok,
      .verify summary.ok {
        color: var(--profit, #1a7f37);
      }
      .verify summary.bad {
        color: var(--loss, #d33);
      }
      .kv {
        display: grid;
        grid-template-columns: max-content 1fr;
        gap: 2px 10px;
        font-size: 0.8rem;
        margin: 6px 0;
      }
      .kv dt {
        color: var(--text-secondary);
      }
      .kv dd {
        margin: 0;
      }
      .scroll {
        overflow-x: auto;
        max-width: 100%;
      }
      .tbl {
        border-collapse: collapse;
        font-size: 0.78rem;
        white-space: nowrap;
      }
      .tbl th,
      .tbl td {
        border-bottom: 1px solid var(--border);
        padding: 2px 6px;
        text-align: left;
      }
      .withheld-col,
      .withheld-cell {
        background: var(--bg-secondary);
        font-style: italic;
      }
      .tag {
        font-size: 0.7rem;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 0 4px;
        margin-left: 4px;
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin-top: 6px;
        font-size: 0.8rem;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font: inherit;
        text-decoration: underline;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.8rem;
      }
      .note {
        font-size: 0.85rem;
      }
      .mt {
        margin-top: 10px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
      section:focus-visible,
      .link:focus-visible {
        outline: 2px solid var(--accent, #0071e3);
      }
    `,
  ],
})
export class TrialExamplesComponent {
  private readonly api = inject(StudioModelsApiService);

  readonly trial = input.required<ResearchStudyTrial>();
  /**
   * The study's revisions (the page already has them): the examples DTO names its revision by id only
   * (`revisionId`), so the revision NUMBER people see everywhere else is looked up here.
   */
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);
  /**
   * The study's timeframe: the DTO's `resolveTimeUtc` is the CLOSE of the resolving bar, and its open (what the bar
   * inspector shows first) is that close minus one bar.
   */
  readonly timeframe = input<string | null>(null);
  /** A row → its prediction (test rows) or its bar. */
  readonly openRow = output<ExampleRowLink>();

  readonly partitions = EXAMPLE_PARTITIONS;
  readonly pageSizes = PAGE_SIZES;
  readonly columnHeader = columnHeader;
  readonly columnTitle = columnTitle;
  readonly exclusionText = exclusionText;

  /** The same sentence as the bar inspector: the resolving bar's open → its close (= `resolveTimeUtc`), UTC. */
  resolvedOf(r: TrialExampleRow): string {
    if (!r.resolveTimeUtc) return '—';
    // The engine's own open of the resolving bar; derived from the close and the bar length only for an old answer.
    const open =
      r.resolveBarOpenUtc !== undefined
        ? r.resolveBarOpenUtc
        : barOpenOf(r.resolveTimeUtc, this.barMs());
    return resolvedText(open, r.resolveTimeUtc);
  }

  readonly fold = signal<number | null>(null);
  readonly partition = signal<ExamplePartition>('fit');
  readonly excluded = signal(false);
  readonly page = signal(1);
  readonly pageSize = signal(50);

  readonly data = signal<TrialExamples | null>(null);
  readonly loading = signal(false);
  readonly refusal = signal<ExamplesRefusal | null>(null);
  private sub: Subscription | null = null;

  readonly ensemble = computed(() => isEnsembleTrialKey(this.trial().key));
  readonly folds = computed(() => this.data()?.folds ?? []);
  /** "revision 2 (id #3)" — the number from the study's revisions; the id alone, said so, when it is not listed. */
  readonly revisionText = computed(() => {
    const d = this.data();
    if (!d) return '';
    if (d.revisionNumber != null) return `revision ${d.revisionNumber}`;
    // Old answers name the revision by id only: look the number up in the study's revisions.
    const rev = this.revisions().find((r) => r.id === d.revisionId);
    return rev
      ? `revision ${rev.revisionNumber}`
      : `revision id #${d.revisionId} (its number is not in this study's revision list)`;
  });
  private readonly barMs = computed(() => {
    const tf = this.timeframe();
    return tf ? (TIMEFRAME_MS[tf] ?? null) : null;
  });
  readonly foldValue = computed(() => String(this.fold() ?? this.data()?.fold ?? ''));
  readonly columns = computed(() => orderedColumns(this.data()?.columns ?? []));
  readonly multiSymbol = computed(
    () => new Set((this.data()?.rows ?? []).map((r) => r.symbol)).size > 1,
  );
  readonly hasPrediction = computed(() =>
    rowHasPrediction(this.data()?.partition ?? this.partition()),
  );
  readonly badge = computed(() => verificationBadge(this.data()!.verification));
  readonly checks = computed(() =>
    this.data() ? verificationChecks(this.data()!.verification) : [],
  );
  readonly pager = computed(() => {
    const d = this.data();
    return examplesPager(
      d?.pager ?? { currentPage: 1, itemCountPerPage: this.pageSize(), totalItemCount: 0 },
      d?.rows.length ?? 0,
    );
  });
  readonly classMapText = computed(() => {
    const m = this.data()?.target.classMap;
    return m
      ? Object.entries(m)
          .map(([k, v]) => `${k} = ${v}`)
          .join(', ')
      : null;
  });

  constructor() {
    effect(() => {
      const trialId = this.trial().id;
      untracked(() => {
        if (trialId <= 0) return;
        this.fold.set(null);
        this.partition.set('fit');
        this.excluded.set(false);
        this.page.set(1);
        this.data.set(null);
        this.load();
      });
    });
    inject(DestroyRef).onDestroy(() => this.sub?.unsubscribe());
  }

  partitionLabel(p: string): string {
    return p === 'calibration' ? 'calibration' : p === 'test' ? 'test (out-of-sample)' : 'fit';
  }

  cellOf(row: TrialExampleRow, col: TrialExampleColumn) {
    return exampleCell(row, col);
  }

  setFold(v: string): void {
    const n = Number(v);
    this.fold.set(Number.isInteger(n) ? n : null);
    this.page.set(1);
    this.load();
  }

  setPartition(v: string): void {
    this.partition.set(
      (EXAMPLE_PARTITIONS as readonly string[]).includes(v) ? (v as ExamplePartition) : 'fit',
    );
    this.page.set(1);
    this.load();
  }

  setExcluded(on: boolean): void {
    this.excluded.set(on);
    this.page.set(1);
    this.load();
  }

  setPageSize(v: string): void {
    this.pageSize.set(clampPageSize(Number(v)));
    this.page.set(1);
    this.load();
  }

  goPage(p: number): void {
    this.page.set(Math.max(1, p));
    this.load();
  }

  open(r: TrialExampleRow): void {
    this.openRow.emit({
      rowId: r.rowId,
      decisionTimeUtc: r.decisionTimeUtc,
      prediction: this.hasPrediction(),
    });
  }

  /** Reads the current page; a newer request aborts the previous one (a cold rebuild can take a while). */
  load(): void {
    if (this.ensemble()) return;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.refusal.set(null);
    this.sub = this.api
      .trialExamples(this.trial().id, {
        fold: this.fold(),
        partition: this.partition(),
        excluded: this.excluded(),
        currentPage: this.page(),
        itemCountPerPage: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          const refused = examplesRefusalOfEnvelope(res);
          if (refused) {
            this.refusal.set(refused);
            this.data.set(null);
            return;
          }
          this.data.set(res.data);
          if (this.fold() === null) this.fold.set(res.data!.fold);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          this.data.set(null);
          this.refusal.set(examplesRefusalOfError(e));
        },
      });
  }
}
