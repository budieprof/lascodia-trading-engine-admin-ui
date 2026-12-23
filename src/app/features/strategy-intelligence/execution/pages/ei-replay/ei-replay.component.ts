import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  num,
  rkStyleChart,
  signed,
  utcStamp,
  type RkChartTable,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { waterfallChart, type WaterfallStep } from '../../model/execution-charts';
import {
  EXECUTION_AREA,
  decimalEquals,
  decimalSum,
  decimalText,
  pctText,
  replayBody,
  replayProblems,
  sideCost,
  type ReplayDraft,
} from '../../model/execution-logic';
import { COMPONENT_SLOT, PHYSICS_ORDER, eiStatus } from '../../model/execution-view';
import { ExecutionApiService } from '../../services/execution-api.service';
import { SmxIdPickerComponent } from '../../../components/smx-id-picker/smx-id-picker.component';
import type { CostReplayReport, ReplayComponentDelta } from '../../types/execution.types';

const localInput = (iso: string | null): string => {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 16);
};

/**
 * The cost-only diagnostic replay (`POST replays/cost-assumptions`, smx.read — a DRY RUN: it writes nothing). The
 * strategy's actual fills of a window, each with its gross result held fixed, priced under two cost sources — an evidence
 * run's cost model, the chains' own research assumption, or what the fills really cost — and the change in net result
 * decomposed exactly by component, in the engine's unit (R). It answers an accounting question only: rejections and
 * partial fills change WHICH trades occur and are not in it. `?strategyId&symbol&from&to` prefill the form.
 */
@Component({
  selector: 'app-ei-replay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    SmxIdPickerComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  styles: [
    `
      .cols {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
        gap: 12px 20px;
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
        min-width: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 8px 10px;
        align-items: flex-end;
      }
      legend {
        flex-basis: 100%;
        margin-bottom: 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .side-says {
        flex-basis: 100%;
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-top: 10px;
      }
      .lim {
        margin: 0;
        padding-left: 18px;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [title]="title()"
      eyebrow="Cost replay · a dry run · writes nothing"
      lede="If these same fills had been priced under cost source A instead of B, how much would the net result change, and which component accounts for it — exactly. Gross results are held fixed."
      [kpis]="kpis()"
      kpiLabel="The replay in figures"
      [source]="kpiSource()"
      [rail]="!!state().data"
      railLabel="Related records and provenance"
    >
      <p class="notice notice--info" rkNotice role="note" data-testid="ei-rp-dry-run">
        <span
          >A dry run: the replay is computed on the fly and writes nothing — no strategy, cost model
          or record changes.</span
        >
      </p>

      <rk-section title="What to replay" testId="ei-rp-form">
        <form (ngSubmit)="run()" aria-label="What to replay">
          <div class="cols ei-filters">
            <fieldset>
              <legend>Fills</legend>
              <app-smx-id-picker
                kind="strategy"
                label="Strategy"
                name="strategy"
                inputClass="input id"
                [(ngModel)]="draft.strategyId"
                testId="ei-rp-strategy"
              />
              <label>
                Symbol
                <input
                  class="input id"
                  name="symbol"
                  maxlength="20"
                  [(ngModel)]="draft.symbol"
                  data-testid="ei-rp-symbol"
                />
              </label>
              <label>
                From (UTC)
                <input
                  class="input"
                  type="datetime-local"
                  name="from"
                  [(ngModel)]="draft.from"
                  data-testid="ei-rp-from"
                />
              </label>
              <label>
                To (UTC)
                <input
                  class="input"
                  type="datetime-local"
                  name="to"
                  [(ngModel)]="draft.to"
                  data-testid="ei-rp-to"
                />
              </label>
              <label>
                As of (UTC)
                <input class="input" type="datetime-local" name="asOf" [(ngModel)]="draft.asOf" />
              </label>
            </fieldset>
            <fieldset>
              <legend>Compare</legend>
              <app-smx-id-picker
                kind="backtest"
                label="Earlier: backtest run"
                name="earlier"
                inputClass="input id"
                [strategyId]="draft.strategyId"
                [hint]="runsHint(draft.strategyId)"
                [(ngModel)]="draft.earlier"
                testId="ei-rp-earlier"
              />
              <app-smx-id-picker
                kind="backtest"
                label="Updated: backtest run"
                name="updated"
                inputClass="input id"
                [strategyId]="draft.strategyId"
                [hint]="runsHint(draft.strategyId)"
                [(ngModel)]="draft.updated"
                testId="ei-rp-updated"
              />
              <p class="side-says">
                Earlier =
                {{
                  draft.earlier.trim()
                    ? 'backtest run #' + draft.earlier.trim() + "'s cost model"
                    : "the chains' own research assumption (empty)"
                }}. Updated =
                {{
                  draft.updated.trim()
                    ? 'backtest run #' + draft.updated.trim() + "'s cost model"
                    : 'what the fills really cost (empty)'
                }}.
              </p>
            </fieldset>
          </div>
          @for (p of problems(); track p) {
            <p class="problem" role="alert">{{ p }}</p>
          }
          <div class="actions">
            <button type="submit" class="btn btn-sm btn-primary" data-testid="ei-rp-run">
              Replay (writes nothing)
            </button>
          </div>
        </form>
      </rk-section>

      @if (state().status === 'idle') {
        <p class="hint">
          Pick the fills (a strategy, a symbol, a window) and the two cost sources; the replay
          prices the same fills twice and decomposes the change in net result by component.
        </p>
      }
      @if (state().status === 'loading') {
        <rk-skeleton shape="kpis" [count]="5" label="Replaying the costs…" />
        <rk-skeleton shape="chart" />
      }
      <rk-state
        [status]="state().status === 'loading' ? null : st(state())"
        [message]="state().message"
        permission="smx.read"
        (retry)="run()"
      />

      @if (state().data; as r) {
        <div class="stack" data-testid="ei-rp-result">
          <rk-mini-chart
            [title]="'From the earlier net to the updated net (' + r.unit + ')'"
            [unit]="r.unit + ' over ' + num(r.replay.earlier.decisions) + ' decisions'"
            note="Earlier net → − each component's change (delay, spread, slippage, commission) → updated net. Labels: signed change · share of the net change."
            [options]="bridgeOptions()"
            [table]="bridgeTable()"
            height="210px"
            emptyMessage="No component changed."
            testId="ei-rp-bridge"
          />
          <p class="check" data-testid="ei-rp-check">
            <rk-chip
              [tone]="check().exact ? 'ok' : 'bad'"
              size="sm"
              [label]="
                check().exact ? 'net change = − Σ component changes, exactly' : 'does not decompose'
              "
            />
            Net change {{ r.replay.netChange }}; − Σ component changes = {{ check().minusSum }}:
            {{ check().exact ? 'decomposed exactly' : 'NOT decomposed exactly' }}.
            <rk-chip
              kind="fact"
              key="engine"
              [label]="r.replay.exactlyDecomposed ? 'exactly decomposed' : 'NOT exactly decomposed'"
            />
          </p>

          <div class="pair">
            <rk-section [title]="'The two sides (' + r.unit + ')'" [flush]="true">
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="The two sides table"
              >
                <table class="rk-table" data-testid="ei-rp-sides">
                  <caption class="sr-only">
                    The same decisions and gross results under the two cost sources
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Figure</th>
                      <th scope="col" class="num">{{ r.replay.earlier.label }}</th>
                      <th scope="col" class="num">{{ r.replay.updated.label }}</th>
                      <th scope="col" class="num">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of sideRows(); track row.label) {
                      <tr>
                        <th scope="row">{{ row.label }}</th>
                        <td class="num">{{ row.earlier }}</td>
                        <td class="num">{{ row.updated }}</td>
                        <td class="num">{{ row.change }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>

            <rk-section
              [title]="'Change, by component (' + r.unit + ', updated − earlier)'"
              [flush]="true"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Change by component table"
              >
                <table class="rk-table" data-testid="ei-rp-deltas">
                  <caption class="sr-only">
                    How much of the change in net result each component is
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Component</th>
                      <th scope="col" class="num">Earlier</th>
                      <th scope="col" class="num">Updated</th>
                      <th scope="col" class="num">Change</th>
                      <th scope="col" class="num">Share of net change</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (d of deltas(); track d.component) {
                      <tr [attr.data-testid]="'ei-rp-delta-' + d.component">
                        <th scope="row">{{ d.component }}</th>
                        <td class="num">{{ d.earlier }}</td>
                        <td class="num">{{ d.updated }}</td>
                        <td class="num">{{ d.delta }}</td>
                        <td class="num">
                          {{ d.shareOfNetChange === null ? '—' : pct(d.shareOfNetChange) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </rk-section>
          </div>

          @if (r.replay.excludedDecisions.length) {
            <rk-section
              title="Excluded decisions"
              [count]="r.replay.excludedDecisions.length"
              countNoun="decisions"
            >
              <ul class="lim">
                @for (x of r.replay.excludedDecisions; track $index) {
                  <li>{{ x }}</li>
                }
              </ul>
            </rk-section>
          }
          <rk-section
            title="Limitations"
            hint="Rejections and partial fills change WHICH trades occur and are not in this replay."
          >
            <ul class="lim">
              @for (n of notesAndLimits(); track $index) {
                <li>{{ n }}</li>
              }
            </ul>
          </rk-section>
        </div>
      }

      <ng-container rkRail>
        @if (state().data; as r) {
          <rk-section title="Related records">
            <ul class="rail-list">
              <li>
                <span class="k">Strategy</span
                ><a class="link" [routerLink]="['/strategies', r.strategyId]"
                  >Strategy #{{ r.strategyId }}</a
                >
              </li>
              @if (sent()?.earlierBacktestRunId; as b) {
                <li>
                  <span class="k">Earlier</span
                  ><a class="link" [routerLink]="['/backtests', b]">Backtest #{{ b }}</a>
                </li>
              }
              @if (sent()?.updatedBacktestRunId; as b) {
                <li>
                  <span class="k">Updated</span
                  ><a class="link" [routerLink]="['/backtests', b]">Backtest #{{ b }}</a>
                </li>
              }
              <li>
                <span class="k">Chains</span
                ><a
                  class="link"
                  [routerLink]="[area, 'chains']"
                  [queryParams]="{
                    strategyId: r.strategyId,
                    symbol: r.symbol,
                    from: r.fromUtc,
                    to: r.toUtc,
                  }"
                  >Chains in the window</a
                >
              </li>
              <li>
                <span class="k">Decomposition</span
                ><a
                  class="link"
                  [routerLink]="[area, 'strategy']"
                  [queryParams]="{
                    strategyId: r.strategyId,
                    symbol: r.symbol,
                    from: r.fromUtc,
                    to: r.toUtc,
                  }"
                  >Same strategy and window</a
                >
              </li>
              <li>
                <span class="k">Dossier</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/dossier/strategies', r.strategyId]"
                  >Strategy dossier (SX-4)</a
                >
              </li>
              <li>
                <span class="k">Investigations</span
                ><a
                  class="link"
                  [routerLink]="['/strategy-intelligence/investigations/strategies', r.strategyId]"
                  >Stitched timeline (SX-6)</a
                >
              </li>
            </ul>
          </rk-section>
          <rk-section title="Provenance">
            <p class="hint">Earlier: {{ r.earlierSource }}</p>
            <p class="chips">
              @for (k of r.earlierKeys; track k) {
                <rk-chip kind="fact" [mono]="true" [label]="k" />
              } @empty {
                <span class="unknown">no key</span>
              }
            </p>
            <p class="hint">Updated: {{ r.updatedSource }}</p>
            <p class="chips">
              @for (k of r.updatedKeys; track k) {
                <rk-chip kind="fact" [mono]="true" [label]="k" />
              } @empty {
                <span class="unknown">no key</span>
              }
            </p>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>
  `,
})
export class EiReplayPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly theme = inject(ThemeService);
  readonly area = EXECUTION_AREA;
  readonly pct = pctText;
  readonly num = num;
  readonly st = eiStatus;
  draft: ReplayDraft = {
    strategyId: '',
    symbol: '',
    from: '',
    to: '',
    earlier: '',
    updated: '',
    asOf: '',
  };
  readonly problems = signal<string[]>([]);
  readonly state = signal<PanelState<CostReplayReport>>(IDLE);
  /** Which runs the cost-model pickers list: the picked strategy's, else the newest of every strategy. */
  runsHint(strategy: string): string {
    const sid = strategy.trim();
    return /^[1-9]\d*$/.test(sid)
      ? `Lists strategy #${sid}'s runs; type any run id for another one's cost model.`
      : 'Lists the newest runs; pick a strategy to list its own.';
  }
  readonly sent = signal<{
    earlierBacktestRunId: number | null;
    updatedBacktestRunId: number | null;
  } | null>(null);
  private readonly dark = computed(() => this.theme.theme() === 'dark');

  readonly title = computed(() => {
    const r = this.state().data;
    return r
      ? `Strategy #${r.strategyId} · ${r.symbol} · ${utcStamp(r.fromUtc, false)} – ${utcStamp(r.toUtc, false)}`
      : 'Cost-assumption replay';
  });

  /** − Σ component deltas, exactly, against the net change (the engine's own check is shown beside). */
  readonly check = computed(() => {
    const r = this.state().data?.replay;
    if (!r) return { exact: false, minusSum: '—' };
    const minus = -decimalSum(r.components.map((c) => c.delta));
    return { exact: decimalEquals(minus, r.netChange), minusSum: decimalText(minus) };
  });

  readonly deltas = computed<ReplayComponentDelta[]>(() => {
    const comps = this.state().data?.replay.components ?? [];
    const rank = (c: string) => {
      const i = (PHYSICS_ORDER as readonly string[]).indexOf(c);
      return i < 0 ? 99 : i;
    };
    return [...comps].sort((a, b) => rank(String(a.component)) - rank(String(b.component)));
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const r = this.state().data;
    if (!r) return [];
    const u = r.unit;
    return [
      { label: 'Earlier net', value: num(r.replay.earlier.net), unit: u },
      { label: 'Updated net', value: num(r.replay.updated.net), unit: u },
      {
        label: 'Net change',
        value: signed(r.replay.netChange),
        unit: u,
        tone: r.replay.netChange < 0 ? 'warn' : undefined,
      },
      { label: 'Cost change', value: signed(r.replay.costChange), unit: u },
      {
        label: 'Decisions',
        value: num(r.replay.earlier.decisions),
        caption: `${num(r.chainsConsidered)} chains considered`,
      },
    ];
  });

  readonly kpiSource = computed(() => {
    const r = this.state().data;
    return r
      ? `computed now · ${num(r.chainsConsidered)} chains considered · unit ${r.unit} · writes nothing`
      : null;
  });

  readonly sideRows = computed(() => {
    const r = this.state().data;
    if (!r) return [];
    const e = r.replay.earlier;
    const u = r.replay.updated;
    const fig = (v: number | null) => (v === null ? '—' : String(v));
    const change = (a: number | null, b: number | null) =>
      a === null || b === null ? '—' : decimalText(decimalSum([b]) - decimalSum([a]));
    const comp = PHYSICS_ORDER.map((c) => {
      const a = sideCost(e.costByComponent, c);
      const b = sideCost(u.costByComponent, c);
      return { label: c, earlier: fig(a), updated: fig(b), change: change(a, b) };
    });
    return [
      {
        label: 'Decisions',
        earlier: String(e.decisions),
        updated: String(u.decisions),
        change: change(e.decisions, u.decisions),
      },
      {
        label: 'Gross',
        earlier: fig(e.gross),
        updated: fig(u.gross),
        change: change(e.gross, u.gross),
      },
      ...comp,
      { label: 'Cost', earlier: fig(e.cost), updated: fig(u.cost), change: change(e.cost, u.cost) },
      { label: 'Net', earlier: fig(e.net), updated: fig(u.net), change: change(e.net, u.net) },
    ];
  });

  readonly bridgeOptions = computed(() => {
    const r = this.state().data;
    if (!r) return {};
    const u = r.unit;
    const steps: WaterfallStep[] = [
      {
        name: 'Earlier net',
        value: r.replay.earlier.net,
        kind: 'start',
        text: `${num(r.replay.earlier.net)} ${u}`,
      },
      ...this.deltas().map((d) => ({
        name: String(d.component),
        value: -d.delta,
        kind: 'step' as const,
        slot: COMPONENT_SLOT[String(d.component)] ?? 4,
        text: `${signed(-d.delta)} ${u}${d.shareOfNetChange === null ? '' : ' · ' + pctText(d.shareOfNetChange)}`,
      })),
      {
        name: 'Updated net',
        value: r.replay.updated.net,
        kind: 'end',
        text: `${num(r.replay.updated.net)} ${u}`,
      },
    ];
    return rkStyleChart(waterfallChart(steps, this.dark()), this.dark());
  });

  readonly bridgeTable = computed<RkChartTable>(() => {
    const r = this.state().data;
    const u = r?.unit ?? 'R';
    return {
      columns: ['Step', `Effect on net (${u})`, 'Share of net change'],
      rows: r
        ? [
            ['Earlier net', String(r.replay.earlier.net), '—'],
            ...this.deltas().map((d) => [
              String(d.component),
              decimalText(-decimalSum([d.delta])),
              d.shareOfNetChange === null ? '—' : pctText(d.shareOfNetChange),
            ]),
            ['Updated net', String(r.replay.updated.net), '—'],
          ]
        : [],
    };
  });

  readonly notesAndLimits = computed(() => {
    const r = this.state().data;
    return r ? [...r.notes, ...r.replay.limitations] : [];
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.draft.strategyId = q?.get('strategyId') ?? '';
    this.draft.symbol = q?.get('symbol') ?? '';
    this.draft.from = localInput(q?.get('from') ?? null);
    this.draft.to = localInput(q?.get('to') ?? null);
  }

  run(): void {
    const p = replayProblems(this.draft);
    this.problems.set(p);
    if (p.length) return;
    const body = replayBody(this.draft);
    this.sent.set({
      earlierBacktestRunId: body.earlierBacktestRunId,
      updatedBacktestRunId: body.updatedBacktestRunId,
    });
    this.state.set(LOADING);
    this.api.replay(body).subscribe({
      // -14 = the strategy / a backtest is not found, or nothing to replay (the engine's words); -11 = invalid.
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the replay.', () => false)),
      error: (e) => this.state.set(failureState(e, 'Could not run the replay.')),
    });
  }
}
