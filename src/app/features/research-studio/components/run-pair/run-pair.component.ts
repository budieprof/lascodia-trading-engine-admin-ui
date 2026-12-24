import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { RkFactGridComponent, utcStamp, type RkFact } from '@shared/components/research-kit';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchStudyRun } from '../../research-studio.types';
import type { RunComparison } from '../../types/run-compare.types';
import {
  isComparableRun,
  runCompareData,
  runCompareLevel,
  runCompareMethod,
  runCompareMetric,
  runCompareRefusal,
  runCompareRows,
  runPairRows,
} from '../../model/editor-followups';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import type { ResponseData } from '@core/api/api.types';

type Side = 'a' | 'b';

/**
 * Two finished runs compared (study-editor follow-up 2026-12-23; gaps round 2). Pick run A and run B from this study's
 * ended runs; each is read with `GET runs/{id}` for context (facts per side, what each read and how it ran). The
 * comparison itself is the ENGINE's — `GET studies/{id}/runs/compare?a=&b=`: candidates aligned by trial key, the
 * per-row loss on the rows both runs scored, B − A with the seeded moving-block bootstrap, Holm across the candidates
 * and Bonferroni intervals, shown with its units. When the runs read different data the engine refuses, and the
 * refusal is said in words with each differing input. The pair is the page's to keep in the URL (`?runA=&runB=`).
 * Read only.
 */
@Component({
  selector: 'app-rs-run-pair',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, NgTemplateOutlet, RouterLink, RkFactGridComponent, PanelStateComponent],
  template: `
    <div class="pick" role="group" aria-label="Choose two finished runs">
      <label class="field">
        <span>Run A (control)</span>
        <select
          class="input"
          [ngModel]="aId()"
          (ngModelChange)="choose('a', $event)"
          data-testid="rs-rp-a"
        >
          <option [ngValue]="null">— choose —</option>
          @for (r of choices(); track r.id) {
            <option [ngValue]="r.id">{{ optionText(r) }}</option>
          }
        </select>
      </label>
      <button
        type="button"
        class="btn btn-sm"
        (click)="swap()"
        [disabled]="!aId() && !bId()"
        data-testid="rs-rp-swap"
      >
        Swap A and B
      </button>
      <label class="field">
        <span>Run B (candidate)</span>
        <select
          class="input"
          [ngModel]="bId()"
          (ngModelChange)="choose('b', $event)"
          data-testid="rs-rp-b"
        >
          <option [ngValue]="null">— choose —</option>
          @for (r of choices(); track r.id) {
            <option [ngValue]="r.id">{{ optionText(r) }}</option>
          }
        </select>
      </label>
    </div>

    @if (choices().length < 2) {
      <p class="empty" role="status" data-testid="rs-rp-too-few">
        @if (choices().length === 0) {
          No run of this study has finished yet. A completed (or cancelled) run appears here.
        } @else {
          One run of this study has finished. A second completed run can be compared with it.
        }
      </p>
    } @else if (aId() && aId() === bId()) {
      <p class="empty" role="status" data-testid="rs-rp-same">Choose two different runs.</p>
    }

    <app-rs-panel-state
      data-testid="rs-rp-a-state"
      [state]="aState()"
      loadingText="Reading run A…"
      (retry)="load('a')"
    />
    <app-rs-panel-state
      data-testid="rs-rp-b-state"
      [state]="bState()"
      loadingText="Reading run B…"
      (retry)="load('b')"
    />

    @if (pair(); as p) {
      <div class="sides" data-testid="rs-rp-result">
        @for (side of sides; track side) {
          @let r = side === 'a' ? p.a : p.b;
          <section
            class="side"
            [attr.aria-labelledby]="'rs-rp-' + side + '-title'"
            [attr.data-testid]="'rs-rp-side-' + side"
          >
            <h4 [id]="'rs-rp-' + side + '-title'">
              {{ side === 'a' ? 'A' : 'B' }} · run #{{ r.id }}
              <a
                class="link small"
                [routerLink]="['/research-studio', studyId()]"
                [queryParams]="{ tab: 'results', run: r.id }"
                [attr.data-testid]="'rs-rp-open-' + side"
                >Open run #{{ r.id }}</a
              >
            </h4>
            <rk-fact-grid [facts]="facts(r)" [columns]="2" />
          </section>
        }
      </div>

      <!-- Gaps round 2: what each run read and how it ran (context). No pooled per-run figure is differenced here. -->
      <h4 class="mt">What each run read and how it ran</h4>
      <div class="wrap" tabindex="0" role="region" aria-label="Run A and run B table">
        <table class="tbl" data-testid="rs-rp-table">
          <caption class="sr-only">
            Run #{{
              p.a.id
            }}
            against run #{{
              p.b.id
            }}: what each read and how it ran, B minus A
          </caption>
          <thead>
            <tr>
              <th scope="col">Figure (unit)</th>
              <th scope="col" class="num">A · run #{{ p.a.id }}</th>
              <th scope="col" class="num">B · run #{{ p.b.id }}</th>
              <th scope="col" class="num">B − A</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.label) {
              <tr>
                <th scope="row">
                  {{ row.label }}
                  @if (row.unit) {
                    <span class="muted">({{ row.unit }})</span>
                  }
                </th>
                <td class="num">{{ row.a }}</td>
                <td class="num">{{ row.b }}</td>
                <td class="num">{{ row.diff }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }

    <!-- Gaps round 2: the ENGINE's comparison (GET studies/{id}/runs/compare): candidates aligned by trial key, the per-row
         loss on the rows BOTH runs scored, differenced B − A with the seeded block bootstrap, Holm-adjusted. Refused,
         with the differing inputs named, when the runs read different data. -->
    @if (aId() && bId() && aId() !== bId()) {
      <section class="mt" aria-labelledby="rs-rp-cmp-title" data-testid="rs-rp-compare">
        <h4 id="rs-rp-cmp-title">Paired comparison on the rows both runs scored</h4>
        @if (refusal(); as f) {
          <div class="note" role="alert" data-testid="rs-rp-refused">
            <strong>{{ f.headline }}</strong>
            @if (f.reasons.length) {
              <ul class="list">
                @for (r of f.reasons; track $index) {
                  <li>{{ r }}</li>
                }
              </ul>
            }
            <p class="small">
              @if (f.differentData) {
                A paired difference is only meaningful on the same rows of the same data, so the
                engine gives none. Each run's own results stay in Runs &amp; results.
              }
              <span class="muted">Engine: {{ f.engine }}</span>
            </p>
            <button
              type="button"
              class="btn btn-sm"
              (click)="loadCompare()"
              data-testid="rs-rp-compare-retry"
            >
              Ask again
            </button>
          </div>
          @if (refusedData().length) {
            <ng-container *ngTemplateOutlet="dataTable; context: { $implicit: refusedData() }" />
          }
        } @else {
          <app-rs-panel-state
            data-testid="rs-rp-compare-state"
            [state]="cmpState()"
            loadingText="The engine is comparing the two runs on their common rows…"
            (retry)="loadCompare()"
          />
        }
        @if (cmp(); as c) {
          <p class="small muted" data-testid="rs-rp-method">{{ method() }}</p>
          <ng-container *ngTemplateOutlet="dataTable; context: { $implicit: cmpData() }" />
          <div
            class="wrap mt"
            tabindex="0"
            role="region"
            aria-label="Candidates of run A and run B table"
          >
            <table class="tbl" data-testid="rs-rp-candidates">
              <caption class="sr-only">
                Candidates of both runs aligned by key, compared on their common rows, B minus A
              </caption>
              <thead>
                <tr>
                  <th scope="col">Candidate</th>
                  <th scope="col" class="num">Common rows (rows)</th>
                  <th scope="col" class="num">Only in A / only in B (rows)</th>
                  <th scope="col" class="num">{{ metric().label }} A ({{ metric().unit }})</th>
                  <th scope="col" class="num">{{ metric().label }} B ({{ metric().unit }})</th>
                  <th scope="col" class="num">B − A (lower is better)</th>
                  <th scope="col" class="num">Interval of B − A ({{ level() }})</th>
                  <th scope="col" class="num">p</th>
                  <th scope="col" class="num">Holm p</th>
                  <th scope="col">Verdict</th>
                  <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (d of cmpRows(); track d.key) {
                  <tr [attr.data-testid]="'rs-rp-cmp-' + d.key">
                    <th scope="row">
                      <code>{{ d.key }}</code>
                    </th>
                    <td class="num">{{ d.commonRows.toLocaleString('en-GB') }}</td>
                    <td class="num">
                      {{ d.rowsOnlyInA.toLocaleString('en-GB') }} /
                      {{ d.rowsOnlyInB.toLocaleString('en-GB') }}
                    </td>
                    <td class="num">{{ d.a }}</td>
                    <td class="num">{{ d.b }}</td>
                    <td
                      class="num"
                      [class.better]="d.tone === 'ok'"
                      [class.worse]="d.tone === 'bad'"
                    >
                      {{ d.diff }}
                    </td>
                    <td class="num">{{ d.interval }}</td>
                    <td class="num">{{ d.p }}</td>
                    <td class="num">{{ d.holm }}</td>
                    <td>
                      {{ d.verdict }}
                      @if (d.note) {
                        <span class="muted small"> — {{ d.note }}</span>
                      }
                    </td>
                    <td>
                      @if (trialPair(d.key); as tp) {
                        <button
                          type="button"
                          class="link"
                          [attr.data-testid]="'rs-rp-paired-' + d.key"
                          (click)="compareTrials.emit(tp)"
                        >
                          Paired compare
                        </button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="11" class="muted">The two runs have no candidate in common.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (c.onlyInA.length || c.onlyInB.length) {
            <p class="small" data-testid="rs-rp-only">
              Not compared (in one run only):
              @if (c.onlyInA.length) {
                A only — {{ c.onlyInA.join(', ') }}.
              }
              @if (c.onlyInB.length) {
                B only — {{ c.onlyInB.join(', ') }}.
              }
            </p>
          }
          <p class="muted small">
            The engine's figures: B − A of the mean per-row loss on the rows both runs scored
            (negative = B better), its bootstrap interval and p-values; a verdict only where Holm
            keeps it. “Paired compare” opens two candidates' comparison on the decisions both made.
            Read {{ cmpReadAt() }}.
          </p>
        }
      </section>
    }

    <ng-template #dataTable let-rows>
      <div class="wrap mt" tabindex="0" role="region" aria-label="Data both runs read table">
        <table class="tbl" data-testid="rs-rp-data">
          <caption class="sr-only">
            Each shared data input and whether the two runs read the same bytes
          </caption>
          <thead>
            <tr>
              <th scope="col">Shared input</th>
              <th scope="col">Run A read (hash)</th>
              <th scope="col">Run B read (hash)</th>
              <th scope="col">Same data</th>
            </tr>
          </thead>
          <tbody>
            @for (d of rows; track d.what) {
              <tr>
                <th scope="row">{{ d.what }}</th>
                <td class="mono" [attr.title]="d.hashA">{{ d.a }}</td>
                <td class="mono" [attr.title]="d.hashB">{{ d.b }}</td>
                <td [class.worse]="!d.same">{{ d.same ? 'same' : 'differs' }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="4" class="muted">No shared data input is recorded for both runs.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </ng-template>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        font-size: 13px;
      }
      .pick {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
        align-items: flex-end;
        margin-bottom: 8px;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1 1 220px;
        max-width: 360px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .input {
        height: 28px;
        min-width: 0;
        max-width: 100%;
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 0 6px;
        background: var(--bg-primary, transparent);
        color: var(--text-primary);
        font: inherit;
        font-size: 13px;
      }
      .btn {
        height: 28px;
        padding: 0 10px;
        border: 1px solid var(--border);
        border-radius: 6px;
        background: transparent;
        color: var(--text-primary);
        cursor: pointer;
        font: inherit;
        font-size: 12px;
      }
      .btn:disabled {
        border-style: dashed;
        color: var(--text-tertiary);
        cursor: not-allowed;
      }
      .btn:focus-visible,
      .input:focus-visible,
      .link:focus-visible,
      .wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .empty {
        margin: 6px 0;
        padding: 8px 12px;
        border: 1px dashed var(--rk-hairline-strong, var(--border));
        border-radius: 8px;
        color: var(--text-secondary);
      }
      .sides {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: 12px;
        margin: 8px 0;
      }
      .side {
        min-width: 0;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        padding: 8px 10px;
      }
      h4 {
        margin: 0 0 6px;
        font-size: 13px;
        font-weight: 600;
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: baseline;
      }
      .mt {
        margin-top: 12px;
      }
      .note {
        margin: 6px 0;
        padding: 6px 10px;
        border-left: 3px solid var(--rk-tone-warn, var(--warning, #b26a00));
        background: color-mix(in srgb, var(--rk-tone-warn, #b26a00) 8%, transparent);
        border-radius: 4px;
      }
      .wrap {
        overflow-x: auto;
        max-width: 100%;
        contain: inline-size;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-variant-numeric: tabular-nums;
        font-size: 12.5px;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 4px 8px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
        vertical-align: top;
      }
      .tbl thead th {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-secondary);
        word-break: keep-all;
      }
      .num {
        text-align: right !important;
        white-space: nowrap;
      }
      .better {
        color: var(--rk-tone-ok, var(--profit));
      }
      .worse {
        color: var(--rk-tone-bad, var(--loss));
      }
      .tag {
        font-size: 11px;
        border: 1px solid var(--border);
        border-radius: 999px;
        padding: 0 6px;
        margin-left: 4px;
        color: var(--text-secondary);
      }
      .link {
        background: none;
        border: 0;
        padding: 0;
        color: var(--accent);
        cursor: pointer;
        font: inherit;
        text-decoration: underline;
      }
      .small {
        font-size: 12px;
        font-weight: 400;
      }
      .list {
        margin: 4px 0;
        padding-left: 18px;
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        word-break: break-all;
      }
      .muted {
        color: var(--text-secondary);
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
export class RunPairComponent {
  private readonly api = inject(ResearchStudioApiService);

  readonly studyId = input(0);
  /** The study's runs (the list rows; each side is read in full on choice). */
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  /** The pair from the URL (`?runA=&runB=`); null = pick the two newest finished runs. */
  readonly initialA = input<number | null>(null);
  readonly initialB = input<number | null>(null);
  /** The pair changed: the page keeps it in the URL. */
  readonly pairChanged = output<{ a: number | null; b: number | null }>();
  /** Open the paired comparison of two candidates (the Compare tab's trial comparison). */
  readonly compareTrials = output<{ controlId: number; candidateId: number }>();

  readonly sides: readonly Side[] = ['a', 'b'];

  readonly aId = signal<number | null>(null);
  readonly bId = signal<number | null>(null);
  readonly aState = signal<PanelState<ResearchStudyRun>>(IDLE);
  readonly bState = signal<PanelState<ResearchStudyRun>>(IDLE);
  private readonly readAtIso = signal<string | null>(null);
  readonly readAt = computed(() => (this.readAtIso() ? utcStamp(this.readAtIso()!) : 'not yet'));
  private subs: Record<Side, Subscription | null> = { a: null, b: null };
  private seeded = false;

  /** Ended runs that carry results, newest first as the engine lists them. */
  readonly choices = computed(() => this.runs().filter(isComparableRun));

  readonly pair = computed(() => {
    const a = this.aState().data;
    const b = this.bState().data;
    return a && b && a.id !== b.id ? { a, b } : null;
  });
  readonly rows = computed(() => {
    const p = this.pair();
    return p ? runPairRows(p.a, p.b) : [];
  });

  /** The engine's comparison of the pair (null until it answers, and on a refusal). */
  readonly cmpState = signal<PanelState<RunComparison>>(IDLE);
  /** A refusal of the engine (different data, a run not completed, a final evaluation, …), said in words. */
  readonly refusal = signal<ReturnType<typeof runCompareRefusal> | null>(null);
  private readonly refusedDataRaw = signal<RunComparison['data']>([]);
  readonly refusedData = computed(() => runCompareData(this.refusedDataRaw()));
  private readonly cmpReadAtIso = signal<string | null>(null);
  readonly cmpReadAt = computed(() =>
    this.cmpReadAtIso() ? utcStamp(this.cmpReadAtIso()!) : 'not yet',
  );
  private cmpSub: Subscription | null = null;

  readonly cmp = computed(() => this.cmpState().data);
  readonly cmpRows = computed(() => {
    const c = this.cmp();
    return c ? runCompareRows(c) : [];
  });
  readonly cmpData = computed(() => runCompareData(this.cmp()?.data ?? []));
  readonly metric = computed(() => runCompareMetric(this.cmp()?.metric ?? ''));
  readonly level = computed(() => {
    const c = this.cmp();
    return c ? runCompareLevel(c) : '';
  });
  readonly method = computed(() => {
    const c = this.cmp();
    return c ? runCompareMethod(c) : '';
  });

  constructor() {
    // Seed once the runs are known: the URL's pair, else the two newest finished runs (B = newest).
    effect(() => {
      const list = this.choices();
      const ia = this.initialA();
      const ib = this.initialB();
      untracked(() => {
        if (this.seeded || !this.runs().length) return;
        this.seeded = true;
        const a = ia ?? (ib == null ? (list[1]?.id ?? null) : null);
        const b = ib ?? (ia == null ? (list[0]?.id ?? null) : null);
        this.aId.set(a);
        this.bId.set(b);
        this.load('a');
        this.load('b');
        this.loadCompare();
        if (a || b) this.pairChanged.emit({ a, b });
      });
    });
  }

  optionText(r: ResearchStudyRun): string {
    const when = r.completedAtUtc ? utcStamp(r.completedAtUtc) : 'end time not recorded';
    return `#${r.id} · R${r.revisionNumber} · ${r.status.toLowerCase()} ${when}`;
  }

  choose(side: Side, id: number | null): void {
    (side === 'a' ? this.aId : this.bId).set(id);
    this.load(side);
    this.loadCompare();
    this.pairChanged.emit({ a: this.aId(), b: this.bId() });
  }

  swap(): void {
    const a = this.aId();
    const sa = this.aState();
    this.aId.set(this.bId());
    this.aState.set(this.bState());
    this.bId.set(a);
    this.bState.set(sa);
    // B − A flips: the engine compares the swapped pair (its bootstrap is seeded, so the figures mirror).
    this.loadCompare();
    this.pairChanged.emit({ a: this.aId(), b: this.bId() });
  }

  load(side: Side): void {
    const id = side === 'a' ? this.aId() : this.bId();
    const state = side === 'a' ? this.aState : this.bState;
    this.subs[side]?.unsubscribe();
    if (!id) {
      state.set(IDLE);
      return;
    }
    // The run already read for the other side is reused (same record).
    const other = side === 'a' ? this.bState().data : this.aState().data;
    if (other?.id === id) {
      state.set({ status: 'ready', data: other, message: null });
      return;
    }
    state.set(LOADING);
    this.subs[side] = this.api.run(id).subscribe({
      next: (r) => {
        state.set(envelopeState(r, `Run #${id} could not be read.`, () => false));
        this.readAtIso.set(new Date().toISOString());
      },
      error: (e: unknown) => state.set(failureState(e, `Run #${id} could not be read.`)),
    });
  }

  /**
   * Asks the engine to compare the pair on their common rows. A `status:false` answer is a refusal (its words, and on
   * different data each differing input); a transport failure is the panel's error state with Retry.
   */
  loadCompare(): void {
    this.cmpSub?.unsubscribe();
    this.refusal.set(null);
    this.refusedDataRaw.set([]);
    const a = this.aId();
    const b = this.bId();
    if (!a || !b || a === b) {
      this.cmpState.set(IDLE);
      return;
    }
    this.cmpState.set(LOADING);
    this.cmpSub = this.api.compareRuns(this.studyId(), a, b).subscribe({
      next: (r) => {
        this.cmpReadAtIso.set(new Date().toISOString());
        if (r && r.status === false && r.responseCode === '-11') {
          this.refuse(r.message, r.data ?? null);
          return;
        }
        this.cmpState.set(
          envelopeState(r, 'The engine could not compare the two runs.', () => false),
        );
      },
      error: (e: unknown) => {
        // A refusal sent with an HTTP error status still carries the envelope (and its data).
        const body =
          e instanceof HttpErrorResponse
            ? (e.error as Partial<ResponseData<RunComparison>> | null)
            : null;
        if (body && body.status === false && body.responseCode === '-11') {
          this.refuse(body.message ?? null, body.data ?? null);
          return;
        }
        this.cmpState.set(failureState(e, 'The engine could not compare the two runs.'));
      },
    });
  }

  private refuse(message: string | null | undefined, data: RunComparison | null): void {
    this.cmpState.set(IDLE);
    this.refusal.set(runCompareRefusal(message, data));
    this.refusedDataRaw.set(data && Array.isArray(data.data) ? data.data : []);
  }

  /** The two runs' trials of one candidate key (from the per-run reads), for the trial comparison; null when either is missing. */
  trialPair(key: string): { controlId: number; candidateId: number } | null {
    const p = this.pair();
    const ta = p?.a.trials.find((t) => t.key === key);
    const tb = p?.b.trials.find((t) => t.key === key);
    return ta && tb ? { controlId: ta.id, candidateId: tb.id } : null;
  }

  facts(r: ResearchStudyRun): RkFact[] {
    const ds = r.summary?.dataset;
    return [
      { label: 'Revision', value: `R${r.revisionNumber}` },
      { label: 'Status', value: r.status },
      { label: 'Market', value: ds ? `${ds.symbol} ${ds.timeframe}` : null, empty: 'not recorded' },
      {
        label: 'Data window (UTC)',
        value:
          ds?.firstBarUtc && ds?.lastBarUtc
            ? `${utcStamp(ds.firstBarUtc, false)} → ${utcStamp(ds.lastBarUtc, false)}`
            : null,
        empty: 'not recorded',
      },
      { label: 'Queued (UTC)', value: utcStamp(r.queuedAtUtc), aside: r.queuedBy || undefined },
      {
        label: 'Completed (UTC)',
        value: r.completedAtUtc ? utcStamp(r.completedAtUtc) : null,
        empty: 'not recorded',
      },
    ];
  }
}
