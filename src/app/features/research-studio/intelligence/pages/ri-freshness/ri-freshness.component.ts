import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import {
  freshnessLabel,
  freshnessTone,
  heatmapRows,
  monthKeys,
  monthWindow,
  parseSymbols,
  spentBy,
  type HeatCell,
  type HeatRow,
} from '../../model/ri-logic';
import { RiLedgerWritesComponent } from '../../components/ri-ledger-writes/ri-ledger-writes.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiExposureApiService } from '../../services/ri-api.service';
import {
  OUTCOME_FAMILIES_V1,
  type FreshnessReport,
  type ResearchExposure,
  type ResearchTrialRegistration,
} from '../../types/ri.types';

const TIMEFRAMES = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'] as const;
const PAGE = 50;

interface InstrumentState {
  symbol: string;
  state: PanelState<FreshnessReport>;
}

interface Drill {
  symbol: string;
  timeframe: string;
  family: string;
  month: string;
  cell: HeatCell;
}

/** `YYYY-MM` of a date (UTC). */
function monthOf(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The first instant of a `YYYY-MM` month (UTC), or of the month after it (`after`). */
export function monthStartIso(month: string, after = false): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + (after ? 1 : 0);
  if (mo < 0 || mo > 12) return null;
  return new Date(Date.UTC(y, mo, 1)).toISOString();
}

/** The state glyph: a non-colour cue beside the tone (U / D / S). */
export function stateGlyph(state: string): string {
  return state === 'Spent' ? 'S' : state === 'DevelopmentUsed' ? 'D' : 'U';
}

/**
 * Freshness (plan FR-02/FR-03, §4.1; engine wave A1): how much unseen history is left, per instrument × outcome family ×
 * timeframe × calendar month — Untouched / Development used (n trials, own + inherited from overlapping families and
 * timeframes) / Spent (a confirmation, an evaluated holdout or the trial limit). One `GET freshness` per instrument; a cell
 * drills to the exposure rows charged to that exact family and month (who looked, for what purpose, registered or not);
 * "who spent what" lists the spenders; a registration is looked up by id with the rows declared against it. Live through
 * `researchFreshnessChanged`.
 */
@Component({
  selector: 'app-ri-freshness',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiLedgerWritesComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      .grid th[scope='row'] {
        white-space: nowrap;
      }
      .grid td {
        padding: 1px;
        text-align: center;
      }
      .cell {
        display: inline-block;
        min-width: 2.4rem;
        padding: 2px 3px;
        border-radius: 4px;
        border: 1px solid var(--border);
        font: inherit;
        font-size: 0.72rem;
        cursor: pointer;
        background: transparent;
        color: inherit;
      }
      .cell--ok {
        background: color-mix(in srgb, var(--profit, #1a7f37) 10%, transparent);
      }
      .cell--warn {
        background: color-mix(in srgb, var(--warning, #9a5b00) 22%, transparent);
        border-style: dashed;
      }
      .cell--bad {
        background: color-mix(in srgb, var(--loss, #c62828) 30%, transparent);
        border-width: 2px;
        font-weight: 700;
      }
      .cell--sel {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 1px;
      }
      .month {
        writing-mode: vertical-rl;
        transform: rotate(180deg);
        font-weight: 400;
        font-size: 0.7rem;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        font-size: 0.78rem;
        margin: 4px 0;
      }
      .live {
        min-height: 1.2em;
      }
    `,
  ],
  template: `
    <div class="panel__head">
      <h2>Freshness — unseen history</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="muted small">
      Every look at market outcomes — backtests, walk-forwards, optimizations, Studio runs and
      reads, notebooks, LLM replays, external trials — is charged to the months and outcome family
      it touched. Confirmation is refused on
      <strong>Spent</strong> history; development use is never refused.
    </p>

    <form class="filters" (ngSubmit)="apply()" aria-label="Freshness window">
      <label>
        Instruments
        <input
          class="input"
          name="symbols"
          [ngModel]="symbolsText()"
          (ngModelChange)="symbolsText.set($event)"
          placeholder="EURUSD, GBPUSD"
          data-testid="ri-freshness-symbols"
        />
      </label>
      <label>
        From (month)
        <input
          class="input"
          type="month"
          name="from"
          [ngModel]="fromMonth()"
          (ngModelChange)="fromMonth.set($event)"
          data-testid="ri-freshness-from"
        />
      </label>
      <label>
        To (month, included)
        <input
          class="input"
          type="month"
          name="to"
          [ngModel]="toMonth()"
          (ngModelChange)="toMonth.set($event)"
          data-testid="ri-freshness-to"
        />
      </label>
      <label>
        Timeframe
        <select
          name="tf"
          [ngModel]="timeframe()"
          (ngModelChange)="timeframe.set($event)"
          data-testid="ri-freshness-tf"
        >
          <option value="">All</option>
          @for (t of timeframes; track t) {
            <option [value]="t">{{ t }}</option>
          }
        </select>
      </label>
      <label>
        Outcome family
        <select
          name="family"
          [ngModel]="family()"
          (ngModelChange)="family.set($event)"
          data-testid="ri-freshness-family"
        >
          <option value="">All</option>
          @for (f of families; track f) {
            <option [value]="f">{{ f }}</option>
          }
        </select>
      </label>
      <button type="submit" class="btn" data-testid="ri-freshness-apply">Show</button>
    </form>
    @if (formProblem(); as p) {
      <p class="problem tone-bad" role="alert" data-testid="ri-freshness-problem">{{ p }}</p>
    }

    <p class="live small muted" aria-live="polite" role="status" data-testid="ri-freshness-live">
      {{ announce() }}
    </p>

    @for (i of instruments(); track i.symbol) {
      <section
        class="panel"
        [attr.aria-label]="'Freshness of ' + i.symbol"
        [attr.data-testid]="'ri-freshness-summary-' + i.symbol"
      >
        <div class="panel__head">
          <h3>{{ i.symbol }}</h3>
          @if (i.state.data; as r) {
            <span class="pill" [class]="'pill tone-' + tone(r.state)">{{
              freshnessLabel(r.state)
            }}</span>
          }
        </div>
        <app-rs-panel-state
          [state]="i.state"
          emptyText="No freshness recorded for this window."
          (retry)="loadOne(i.symbol)"
        />
        @if (i.state.data; as r) {
          <dl class="kv small">
            <dt>Most trials in a month</dt>
            <dd>{{ r.maxEffectiveTrialCount }} (spent at {{ r.spentAfterTrials }})</dd>
            <dt>Confirmation on this window</dt>
            <dd
              [class]="r.confirmationAllowed ? 'tone-ok' : 'tone-bad'"
              [attr.data-testid]="'ri-freshness-confirm-' + i.symbol"
            >
              {{ r.confirmationAllowed ? 'Allowed' : 'Refused' }}
              @if (r.refusal) {
                — {{ r.refusal }}
              }
            </dd>
            <dt>Enforcement</dt>
            <dd>{{ r.enforced ? 'On' : 'Report only' }} ({{ r.enforceSource }})</dd>
            <dt>Known history from</dt>
            <dd>
              {{
                r.knownHistoryFromUtc ? (r.knownHistoryFromUtc | date: 'MMM y' : 'UTC') : 'unknown'
              }}
              <span class="muted"
                >— earlier months count as at least development-used (lower bound)</span
              >
            </dd>
            <dt>Family catalogue</dt>
            <dd>v{{ r.catalogVersion }}</dd>
          </dl>
        }
      </section>
    }

    @if (rows().length) {
      <section class="panel" aria-labelledby="ri-fr-heat">
        <h3 id="ri-fr-heat">Heatmap — instrument × family × month</h3>
        <div class="legend" aria-label="Legend">
          <span><span class="cell cell--ok">U</span> Untouched</span>
          <span><span class="cell cell--warn">D 40</span> Development used (trials)</span>
          <span><span class="cell cell--bad">S</span> Spent</span>
          <span>“+” lower bound (history before the ledger)</span>
          <span class="muted"
            >Keyboard: arrows move, Home/End jump in a row, Enter or Space shows the exposure
            rows.</span
          >
        </div>
        <div class="tbl-wrap" data-testid="ri-freshness-heatmap">
          <table
            class="tbl grid"
            role="grid"
            tabindex="-1"
            aria-labelledby="ri-fr-heat"
            (keydown)="onGridKey($event)"
          >
            <caption class="sr-only">
              Freshness per instrument, outcome family and timeframe (rows) by month (columns)
            </caption>
            <thead>
              <tr>
                <th scope="col">Instrument · family · timeframe</th>
                @for (m of months(); track m) {
                  <th scope="col">
                    <span class="month">{{ m }}</span>
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.key; let r = $index) {
                <tr [attr.data-testid]="'ri-freshness-row-' + row.key">
                  <th scope="row" class="small">
                    {{ row.symbol }} · {{ row.family }} · {{ row.timeframe }}
                  </th>
                  @for (c of row.cells; track c.month; let ci = $index) {
                    <td role="gridcell">
                      <button
                        type="button"
                        class="cell"
                        [class]="'cell cell--' + c.tone + (isSelected(row, c) ? ' cell--sel' : '')"
                        [attr.tabindex]="r === focusRow() && ci === focusCol() ? 0 : -1"
                        [attr.aria-label]="c.label"
                        [attr.data-row]="r"
                        [attr.data-col]="ci"
                        [attr.data-testid]="'ri-freshness-cell-' + row.key + '-' + c.month"
                        (click)="drill(row, c, r, ci)"
                      >
                        {{ glyph(c.state) }}{{ c.trials ? ' ' + c.trials : ''
                        }}{{ c.bucket?.lowerBound ? '+' : '' }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }

    @if (drilled(); as d) {
      <section class="panel" aria-labelledby="ri-fr-drill" data-testid="ri-freshness-drill">
        <div class="panel__head">
          <h3 id="ri-fr-drill">
            Exposure — {{ d.symbol }} {{ d.timeframe }} {{ d.family }} {{ d.month }}
          </h3>
          <button type="button" class="btn btn-sm" (click)="closeDrill()">Close</button>
        </div>
        <p class="small">
          {{ d.cell.label }}.
          @if (d.cell.bucket; as b) {
            Own {{ b.trialCount }} + inherited {{ b.inheritedTrialCount }} =
            {{ b.effectiveTrialCount }} trials, {{ b.exposureCount }} look(s){{
              b.confirmationSpent ? ', a confirmation spent it' : ''
            }}.
          }
          <span class="muted">
            Rows charged to this exact family and timeframe; inherited trials come from overlapping
            families and timeframes.
          </span>
        </p>
        <ng-container
          *ngTemplateOutlet="exposureTable; context: { $implicit: exposure() }"
        ></ng-container>
        @if (exposure().data; as p) {
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="drillPage() <= 1"
              (click)="drillMore(-1)"
            >
              ← Newer
            </button>
            <span class="small">Page {{ drillPage() }} of {{ pages(p) }}</span>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="drillPage() >= pages(p)"
              (click)="drillMore(1)"
            >
              Older →
            </button>
          </div>
        }
      </section>
    }

    @if (spent().length) {
      <section class="panel" aria-labelledby="ri-fr-spent" data-testid="ri-freshness-spent">
        <h3 id="ri-fr-spent">Who spent what</h3>
        <ul class="plain small">
          @for (s of spent(); track s.who) {
            <li>
              <code>{{ s.who }}</code> — {{ s.buckets }} month(s): {{ s.families.join('; ') }}
            </li>
          }
        </ul>
      </section>
    }

    <section class="panel" aria-labelledby="ri-fr-reg">
      <h3 id="ri-fr-reg">Trial registration</h3>
      <p class="muted small">
        A pre-registration (hypothesis, family, window, design hash, planned trials) and the
        exposure declared against it. Unregistered exposure still spends freshness but can never
        back a finding.
      </p>
      <form class="filters" (ngSubmit)="lookupRegistration()" aria-label="Look up a registration">
        <label>
          Registration id
          <input
            class="input"
            type="number"
            min="1"
            name="reg"
            [ngModel]="regId()"
            (ngModelChange)="regId.set($event)"
            data-testid="ri-freshness-reg-id"
          />
        </label>
        <button
          type="submit"
          class="btn"
          [disabled]="!validRegId()"
          data-testid="ri-freshness-reg-lookup"
        >
          Look up
        </button>
      </form>
      <app-rs-panel-state [state]="registration()" (retry)="lookupRegistration()" />
      @if (registration().data; as g) {
        <dl class="kv small" data-testid="ri-freshness-reg">
          <dt>Hypothesis</dt>
          <dd>{{ g.hypothesis }}</dd>
          <dt>Family · market</dt>
          <dd>{{ g.family }} · {{ g.symbol }} {{ g.timeframe }}</dd>
          <dt>Window</dt>
          <dd>
            {{ g.fromUtc | date: 'd MMM y' : 'UTC' }} – {{ g.toUtc | date: 'd MMM y' : 'UTC' }}
          </dd>
          <dt>Purpose</dt>
          <dd [class.tone-bad]="g.purpose === 'Confirmation'">{{ g.purpose }}</dd>
          <dt>Design hash</dt>
          <dd>
            <code>{{ g.designHash }}</code>
          </dd>
          <dt>Trials</dt>
          <dd data-testid="ri-freshness-reg-trials">
            {{ g.plannedTrials }} planned · {{ g.declaredTrials }} declared ·
            {{ g.remainingPlannedTrials }} remaining
          </dd>
          <dt>Declarations</dt>
          <dd>{{ g.registeredDeclarations }} registered of {{ g.declarations }}</dd>
          <dt>Status</dt>
          <dd>{{ g.status }} (expires {{ g.expiresAtUtc | date: 'd MMM y' : 'UTC' }})</dd>
          <dt>Registered by</dt>
          <dd>
            {{ g.registeredBy }} ({{ g.actorKind }}){{ g.externalRef ? ' · ' + g.externalRef : '' }}
          </dd>
        </dl>
        <h4>Exposure declared against it</h4>
        <ng-container
          *ngTemplateOutlet="exposureTable; context: { $implicit: regExposure() }"
        ></ng-container>
      }
    </section>

    <ng-template #exposureTable let-st>
      <app-rs-panel-state [state]="st" emptyText="No exposure rows." (retry)="retryExposure(st)" />
      @if (st.data?.data?.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-freshness-exposure">
            <caption class="sr-only">
              Exposure rows, newest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Producer</th>
                <th scope="col">Actor</th>
                <th scope="col">Window</th>
                <th scope="col">Trials</th>
                <th scope="col">Purpose</th>
                <th scope="col">Registered</th>
                <th scope="col">Recorded</th>
              </tr>
            </thead>
            <tbody>
              @for (e of rowsOf(st); track e.id) {
                <tr [attr.data-testid]="'ri-freshness-exp-' + e.id">
                  <td>
                    {{ e.producerKind }}
                    <div class="small mono clip">{{ e.producerKey }}</div>
                  </td>
                  <td>
                    {{ e.actorKind }} <span class="mono small">{{ e.actorId }}</span>
                    @if (e.mandateId) {
                      <div class="small">
                        <a [routerLink]="['/research-studio/intelligence/mandates', e.mandateId]"
                          >mandate #{{ e.mandateId }}</a
                        >
                      </div>
                    }
                  </td>
                  <td class="small">
                    {{ e.fromUtc | date: 'd MMM y' : 'UTC' }} –
                    {{ e.toUtc | date: 'd MMM y' : 'UTC' }} · {{ e.symbol }} {{ e.timeframe }} ·
                    {{ e.outcomeFamily }}
                  </td>
                  <td>
                    {{ e.trialCount }}
                    @if (!e.outcomesVisible) {
                      <div class="small muted">outcomes not visible</div>
                    }
                  </td>
                  <td
                    [class.tone-bad]="e.purpose === 'Confirmation'"
                    [class.tone-muted]="e.purpose === 'Monitoring'"
                  >
                    {{ e.purpose }}
                  </td>
                  <td>
                    @if (e.registered) {
                      yes
                      @if (e.registrationId) {
                        <button
                          type="button"
                          class="link-btn"
                          (click)="openRegistration(e.registrationId)"
                        >
                          #{{ e.registrationId }}
                        </button>
                      }
                    } @else {
                      <span class="tone-warn">unregistered</span>
                    }
                    @if (e.backfilled) {
                      <div class="small muted">backfilled</div>
                    }
                  </td>
                  <td class="small">{{ e.recordedAtUtc | date: 'd MMM y HH:mm' : 'UTC' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </ng-template>

    <section class="panel" aria-labelledby="ri-fr-write">
      <h3 id="ri-fr-write">Record in the ledger (optional)</h3>
      <app-ri-ledger-writes (registered)="openRegistration($event)" (declared)="load(true)" />
    </section>
  `,
})
export class RiFreshnessPageComponent implements OnInit {
  private readonly api = inject(RiExposureApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly route = inject(ActivatedRoute, { optional: true });

  readonly timeframes = TIMEFRAMES;
  readonly families = OUTCOME_FAMILIES_V1;
  readonly freshnessLabel = freshnessLabel;
  readonly glyph = stateGlyph;

  readonly symbolsText = signal('EURUSD');
  readonly toMonth = signal(monthOf(new Date()));
  readonly fromMonth = signal(
    monthOf(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 23, 1))),
  );
  readonly timeframe = signal('');
  readonly family = signal('');
  readonly formProblem = signal<string | null>(null);

  /** The window last applied (what the heatmap shows). */
  private readonly applied = signal<{
    symbols: string[];
    from: string;
    to: string;
    timeframe: string;
    family: string;
  } | null>(null);
  readonly instruments = signal<InstrumentState[]>([]);
  readonly loading = computed(() => this.instruments().some((i) => i.state.status === 'loading'));
  readonly months = computed(() => {
    const a = this.applied();
    return a ? monthKeys(a.from, a.to) : [];
  });
  private readonly reports = computed(() =>
    this.instruments()
      .map((i) => i.state.data)
      .filter((r): r is FreshnessReport => !!r),
  );
  readonly rows = computed(() => heatmapRows(this.reports(), this.months()));
  readonly spent = computed(() => spentBy(this.reports()));

  readonly focusRow = signal(0);
  readonly focusCol = signal(0);
  readonly drilled = signal<Drill | null>(null);
  readonly drillPage = signal(1);
  readonly exposure = signal<PanelState<PagedData<ResearchExposure>>>(IDLE);

  readonly regId = signal<number | null>(null);
  readonly validRegId = computed(() => {
    const n = Number(this.regId());
    return Number.isInteger(n) && n > 0;
  });
  readonly registration = signal<PanelState<ResearchTrialRegistration>>(IDLE);
  readonly regExposure = signal<PanelState<PagedData<ResearchExposure>>>(IDLE);

  readonly announce = signal('');

  private readonly reads = new Map<string, Subscription>();
  private drillSub: Subscription | null = null;
  private announceTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.apply();
    // Deep link from a descriptor whose source is a trial registration: `?registration=<id>`.
    const reg = Number(this.route?.snapshot.queryParamMap.get('registration'));
    if (Number.isInteger(reg) && reg > 0) this.openRegistration(reg);
    if (this.activity) {
      const subs = [
        this.activity.freshnessPushes().subscribe((e) => {
          const shown = new Set(this.applied()?.symbols ?? []);
          const touched = [...new Set(e.changes.map((c) => c.symbol.toUpperCase()))].filter((s) =>
            shown.has(s),
          );
          if (!touched.length) return;
          const n = e.changes.filter((c) => shown.has(c.symbol.toUpperCase())).length;
          this.say(
            `${n}${e.truncated ? '+' : ''} bucket${n === 1 ? '' : 's'} changed (${touched.join(', ')}).`,
          );
          for (const s of touched) this.loadOne(s, true);
        }),
        this.activity.changes('freshness').subscribe((t) => {
          if (t.cause !== 'push') this.load(true);
        }),
      ];
      this.destroyRef.onDestroy(() => subs.forEach((s) => s.unsubscribe()));
    }
    this.destroyRef.onDestroy(() => {
      this.reads.forEach((s) => s.unsubscribe());
      this.drillSub?.unsubscribe();
      if (this.announceTimer) clearTimeout(this.announceTimer);
    });
  }

  tone(state: string): string {
    return freshnessTone(state);
  }

  apply(): void {
    const symbols = parseSymbols(this.symbolsText());
    const from = monthStartIso(this.fromMonth() ?? '');
    const to = monthStartIso(this.toMonth() ?? '', true);
    if (!symbols.length) return this.formProblem.set('Give at least one instrument (e.g. EURUSD).');
    if (symbols.length > 12) return this.formProblem.set('At most 12 instruments at a time.');
    if (!from || !to) return this.formProblem.set('Give both months.');
    if (to <= from) return this.formProblem.set('The first month must come before the last.');
    if (monthKeys(from, to).length > 120)
      return this.formProblem.set('At most 120 months at a time.');
    this.formProblem.set(null);
    this.applied.set({ symbols, from, to, timeframe: this.timeframe(), family: this.family() });
    this.closeDrill();
    this.focusRow.set(0);
    this.focusCol.set(0);
    this.instruments.set(symbols.map((symbol) => ({ symbol, state: LOADING })));
    for (const s of symbols) this.loadOne(s);
  }

  load(quiet = false): void {
    for (const i of this.instruments()) this.loadOne(i.symbol, quiet);
  }

  loadOne(symbol: string, quiet = false): void {
    const a = this.applied();
    if (!a) return;
    const current = this.instruments().find((i) => i.symbol === symbol);
    if (!quiet || !current?.state.data) this.setInstrument(symbol, LOADING);
    this.reads.get(symbol)?.unsubscribe();
    this.reads.set(
      symbol,
      this.api
        .freshness({
          symbol,
          from: a.from,
          to: a.to,
          timeframe: a.timeframe || null,
          family: a.family || null,
        })
        .subscribe({
          next: (r) => {
            const s = envelopeState(r, `The freshness of ${symbol} could not be read.`);
            if (quiet && s.status !== 'ready' && current?.state.data) return;
            this.setInstrument(symbol, s);
          },
          error: (e: unknown) => {
            if (quiet && current?.state.data) return;
            this.setInstrument(
              symbol,
              failureState<FreshnessReport>(e, `The freshness of ${symbol} could not be read.`),
            );
          },
        }),
    );
  }

  private setInstrument(symbol: string, state: PanelState<FreshnessReport>): void {
    this.instruments.set(
      this.instruments().map((i) => (i.symbol === symbol ? { symbol, state } : i)),
    );
  }

  isSelected(row: HeatRow, c: HeatCell): boolean {
    const d = this.drilled();
    return (
      !!d &&
      d.symbol === row.symbol &&
      d.timeframe === row.timeframe &&
      d.family === row.family &&
      d.month === c.month
    );
  }

  drill(row: HeatRow, c: HeatCell, r: number, ci: number): void {
    this.focusRow.set(r);
    this.focusCol.set(ci);
    this.drilled.set({
      symbol: row.symbol,
      timeframe: row.timeframe,
      family: row.family,
      month: c.month,
      cell: c,
    });
    this.drillPage.set(1);
    this.readDrill();
  }

  readonly drillMore = (delta: number): void => {
    this.drillPage.set(Math.max(1, this.drillPage() + delta));
    this.readDrill();
  };

  closeDrill(): void {
    this.drillSub?.unsubscribe();
    this.drilled.set(null);
    this.exposure.set(IDLE);
  }

  private readDrill(): void {
    const d = this.drilled();
    if (!d) return;
    const w = monthWindow(d.month);
    this.exposure.set(LOADING);
    this.drillSub?.unsubscribe();
    this.drillSub = this.api
      .exposure({
        symbol: d.symbol,
        timeframe: d.timeframe,
        family: d.family,
        from: w.from,
        to: w.to,
        currentPage: this.drillPage(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) =>
          this.exposure.set(
            envelopeState(r, 'The exposure rows could not be read.', (p) => !p.data?.length),
          ),
        error: (e: unknown) =>
          this.exposure.set(failureState(e, 'The exposure rows could not be read.')),
      });
  }

  retryExposure(st: PanelState<unknown>): void {
    if (st === this.exposure()) this.readDrill();
    else this.lookupRegistration();
  }

  rowsOf(st: PanelState<PagedData<ResearchExposure>>): ResearchExposure[] {
    return st.data?.data ?? [];
  }

  pages(p: PagedData<unknown>): number {
    return Math.max(1, Math.ceil((p.pager?.totalItemCount ?? 0) / PAGE));
  }

  openRegistration(id: number): void {
    this.regId.set(id);
    this.lookupRegistration();
  }

  lookupRegistration(): void {
    if (!this.validRegId()) return;
    const id = Number(this.regId());
    this.registration.set(LOADING);
    this.regExposure.set(IDLE);
    this.api.registration(id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The registration could not be read.');
        this.registration.set(s);
        if (s.status === 'ready') {
          this.regExposure.set(LOADING);
          this.api.exposure({ registrationId: id, itemCountPerPage: PAGE }).subscribe({
            next: (x) =>
              this.regExposure.set(
                envelopeState(x, 'The exposure rows could not be read.', (p) => !p.data?.length),
              ),
            error: (e: unknown) =>
              this.regExposure.set(failureState(e, 'The exposure rows could not be read.')),
          });
        }
      },
      error: (e: unknown) =>
        this.registration.set(failureState(e, 'The registration could not be read.')),
    });
  }

  /** Roving focus over the grid: arrows move, Home/End jump within the row, Enter/Space drill (the button's click). */
  onGridKey(ev: KeyboardEvent): void {
    const rows = this.rows();
    if (!rows.length) return;
    const cols = this.months().length;
    // Move from the cell that actually has focus (a click or a re-render may have moved it), else the stored position.
    const at = (ev.target as HTMLElement | null)?.closest?.(
      'button[data-row][data-col]',
    ) as HTMLElement | null;
    let r = at ? Number(at.dataset['row']) : this.focusRow();
    let c = at ? Number(at.dataset['col']) : this.focusCol();
    switch (ev.key) {
      case 'ArrowRight':
        c = Math.min(cols - 1, c + 1);
        break;
      case 'ArrowLeft':
        c = Math.max(0, c - 1);
        break;
      case 'ArrowDown':
        r = Math.min(rows.length - 1, r + 1);
        break;
      case 'ArrowUp':
        r = Math.max(0, r - 1);
        break;
      case 'Home':
        c = 0;
        break;
      case 'End':
        c = cols - 1;
        break;
      default:
        return;
    }
    ev.preventDefault();
    this.focusRow.set(r);
    this.focusCol.set(c);
    queueMicrotask(() => {
      const el = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>(
        `button[data-row="${r}"][data-col="${c}"]`,
      );
      el?.focus();
    });
  }

  private say(text: string): void {
    this.announce.set(text);
    if (this.announceTimer) clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => this.announce.set(''), 8000);
  }
}
