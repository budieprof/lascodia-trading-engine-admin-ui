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
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { RkFactGridComponent, utcStamp, type RkFact } from '@shared/components/research-kit';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import { fmt, pct, signed } from '../../research-studio.logic';
import type { ResearchStudyRun } from '../../research-studio.types';
import {
  isComparableRun,
  runPairCaution,
  runPairDeltas,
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

type Side = 'a' | 'b';

/**
 * Two finished runs side by side (study-editor follow-up 2026-12-23). Pick run A and run B from this study's ended runs
 * (Completed, or Cancelled with its finished trials); each is read with `GET runs/{id}` — the same record Runs & results
 * opens — and shown as facts per side, a Metric | A | B | B − A table and the candidates paired by key with a link to
 * their paired comparison on common rows. The pair is the page's to keep in the URL (`?runA=&runB=`). Read only.
 */
@Component({
  selector: 'app-rs-run-pair',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, RkFactGridComponent, PanelStateComponent],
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

      @if (caution(); as c) {
        <p class="note" role="note" data-testid="rs-rp-caution">▲ {{ c }}</p>
      }

      <div class="wrap" tabindex="0" role="region" aria-label="Run A and run B table">
        <table class="tbl" data-testid="rs-rp-table">
          <caption class="sr-only">
            Run #{{
              p.a.id
            }}
            against run #{{
              p.b.id
            }}, B minus A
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
                <td
                  class="num"
                  [class.better]="row.tone === 'ok'"
                  [class.worse]="row.tone === 'bad'"
                >
                  {{ row.diff }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <h4 class="mt">Candidates, paired by key</h4>
      <div class="wrap" tabindex="0" role="region" aria-label="Candidates of run A and run B table">
        <table class="tbl" data-testid="rs-rp-candidates">
          <caption class="sr-only">
            Candidates of both runs paired by key, B minus A
          </caption>
          <thead>
            <tr>
              <th scope="col">Candidate</th>
              <th scope="col" class="num">Brier, 0–1 (A → B)</th>
              <th scope="col" class="num">Δ Brier (lower is better)</th>
              <th scope="col" class="num">Skill, % vs baseline (A → B)</th>
              <th scope="col" class="num">Δ skill (pp)</th>
              <th scope="col" class="num">Δ AUC</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (d of deltas(); track d.key) {
              <tr>
                <th scope="row">
                  <code>{{ d.key }}</code>
                  @if (d.reused) {
                    <span class="tag">same fit</span>
                  }
                </th>
                <td class="num">
                  {{ d.baseline ? fmt(d.baseline.pooledBrier, 5) : 'not in A' }} →
                  {{ d.current ? fmt(d.current.pooledBrier, 5) : 'not in B' }}
                </td>
                <td class="num" [class]="'num ' + tone(d.brierDelta, true)">
                  {{ signed(d.brierDelta, 5) }}
                </td>
                <td class="num">
                  {{ d.baseline ? pct(d.baseline.pooledBrierSkill, 2) : '—' }} →
                  {{ d.current ? pct(d.current.pooledBrierSkill, 2) : '—' }}
                </td>
                <td class="num" [class]="'num ' + tone(d.skillDelta, false)">
                  {{ ppText(d.skillDelta) }}
                </td>
                <td class="num">{{ signed(d.aucDelta, 3) }}</td>
                <td>
                  @if (d.baseline && d.current) {
                    <button
                      type="button"
                      class="link"
                      [attr.data-testid]="'rs-rp-paired-' + d.key"
                      (click)="
                        compareTrials.emit({ controlId: d.baseline.id, candidateId: d.current.id })
                      "
                    >
                      Paired compare
                    </button>
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="muted">Neither run has a candidate.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="muted small">
        B − A; for Brier, negative is better. These are each run's own pooled figures: they are not
        computed on common rows. “Paired compare” scores two candidates on the decisions both made.
        Read {{ readAt() }}.
      </p>
    }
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

  readonly fmt = fmt;
  readonly pct = pct;
  readonly signed = signed;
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
  readonly deltas = computed(() => {
    const p = this.pair();
    return p ? runPairDeltas(p.a, p.b) : [];
  });
  readonly caution = computed(() => {
    const p = this.pair();
    return p ? runPairCaution(p.a, p.b) : null;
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
    this.pairChanged.emit({ a: this.aId(), b: this.bId() });
  }

  swap(): void {
    const a = this.aId();
    const sa = this.aState();
    this.aId.set(this.bId());
    this.aState.set(this.bState());
    this.bId.set(a);
    this.bState.set(sa);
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

  ppText(d: number | null): string {
    if (d === null) return '—';
    const v = d * 100;
    return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(2)} pp`;
  }

  tone(d: number | null, lowerIsBetter: boolean): string {
    if (d == null || d === 0) return '';
    return (lowerIsBetter ? d < 0 : d > 0) ? 'better' : 'worse';
  }
}
