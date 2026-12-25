import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkMiniChartComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  healthState,
  num,
  progressState,
  ratioPct,
  rkStyleChart,
  type RkChartTable,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  allocationChart,
  costsChart,
  equityChart,
  exposureChart,
  marginChart,
  refusalsChart,
  underwaterChart,
} from '../../model/pi-charts';
import {
  availabilityLabel,
  clockLabel,
  dateInputToIso,
  exposureCurrencies,
  exposureSeries,
  lots,
  maxUnderwater,
  memberLabel,
  money,
  pct,
  refusalTotals,
  timelinePoints,
  timelineTotals,
  utc,
  utcDate,
} from '../../model/pi-logic';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type { AccountTimelineView } from '../../types/pi.types';

const PRESETS = [30, 90, 180, 365];

/**
 * The account timeline (FR-P02) on ONE declared clock — the engine's (New York 17:00 trading days unless it says
 * otherwise), named above every chart: equity and balance, underwater, net exposure per currency, margin, costs,
 * rejected / blocked counts by reason, intended / permitted / realised allocation and the member versions. A day whose
 * data source was not observed is a gap with its reason, never a zero. Every chart has the same numbers as a table.
 */
@Component({
  selector: 'app-pi-timeline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkMiniChartComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      :host {
        display: block;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .window {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px;
        margin: 0;
      }
      .window label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .window .input {
        height: 28px;
        padding: 0 6px;
        font-size: 12.5px;
      }
      .seg {
        display: inline-flex;
        padding: 2px;
        gap: 2px;
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        background: var(--rk-surface-sunken);
      }
      .seg .btn {
        min-height: 24px;
        padding: 0 8px;
        border: 0;
        background: transparent;
        font-size: 12px;
      }
      .seg .btn:hover {
        background: var(--rk-surface);
      }
      .limit {
        font-size: 11px;
        color: var(--text-secondary);
      }
      .clock {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .clock strong {
        color: var(--text-primary);
      }
      .charts {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
        gap: 10px;
      }
      .two {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .bars {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .bar {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 2px 10px;
        font-size: 12.5px;
      }
      .bar code {
        font-family: var(--font-mono);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .bar__n {
        font-variant-numeric: tabular-nums;
        color: var(--text-secondary);
        white-space: nowrap;
      }
      .bar__n strong {
        color: var(--text-primary);
      }
      .bar__track {
        grid-column: 1 / -1;
        height: 6px;
        border-radius: 3px;
        background: var(--rk-surface-sunken);
        overflow: hidden;
      }
      .bar__fill {
        height: 100%;
        border-radius: 3px;
        background: var(--rk-series-1);
      }
      .foot {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
        margin-top: 10px;
        font-size: 12.5px;
      }
      .foot a,
      .link {
        color: var(--accent);
        text-decoration: none;
      }
      .foot a:hover,
      .link:hover {
        text-decoration: underline;
      }
      .days-wrap {
        max-height: 440px;
      }
      .days-wrap th[scope='row'],
      .days-wrap td.num {
        white-space: nowrap;
      }
      .gap-cell {
        color: var(--rk-tone-warn);
        font-size: 12px;
      }
      .pos {
        color: var(--profit);
      }
      .neg {
        color: var(--loss);
      }
      .drawer-k {
        margin: 12px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .member-link {
        font-weight: 600;
      }
    `,
  ],
  template: `
    <rk-section
      title="Account timeline"
      [level]="3"
      hint="Equity, exposure, margin, costs, refusals and allocation on one declared clock. A day whose source was not observed is a gap, never a zero. Every chart has the same numbers as a table."
      testId="pi-timeline"
    >
      <form
        rkToolbar
        class="window"
        (submit)="$event.preventDefault(); load()"
        data-testid="pi-timeline-window"
        aria-label="Timeline window"
      >
        <label>
          From (UTC)
          <input
            class="input"
            type="date"
            name="from"
            [ngModel]="from()"
            (ngModelChange)="from.set($event ?? '')"
          />
        </label>
        <label>
          To (UTC)
          <input
            class="input"
            type="date"
            name="to"
            [ngModel]="to()"
            (ngModelChange)="to.set($event ?? '')"
          />
        </label>
        <button type="submit" class="btn btn-sm btn-primary" data-testid="pi-timeline-apply">
          Show
        </button>
        <div class="seg" role="group" aria-label="Quick windows">
          @for (d of presets; track d) {
            <button
              type="button"
              class="btn btn-sm"
              (click)="preset(d)"
              [attr.data-testid]="'pi-timeline-preset-' + d"
            >
              Last {{ d }} days
            </button>
          }
        </div>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </form>

      @if (state().status === 'loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton shape="kpis" [count]="7" label="Loading the timeline…" />
          <rk-skeleton shape="chart" height="160px" />
        </div>
      } @else {
        <rk-state
          [panel]="state()"
          emptyText="No timeline days in this window yet: the timeline worker builds them for organisations with Portfolio Intelligence enabled."
          (retry)="load()"
        />
      }

      @if (view(); as v) {
        <div class="stack">
          <p class="clock" data-testid="pi-timeline-clock">
            <strong>One clock:</strong> {{ clockLabel(v.clock, v.clockDescription) }}
            <span aria-hidden="true">·</span> every day below is a trading day on this clock
            <span aria-hidden="true">·</span> instants in UTC
            <rk-chip kind="fact" key="window" [label]="utc(v.fromUtc) + ' → ' + utc(v.toUtc)" />
            <rk-chip
              kind="fact"
              key="objective"
              [label]="'v' + v.objectiveVersion"
              [route]="'../objective'"
            />
            <rk-chip kind="fact" key="days" [label]="v.days.length" />
          </p>
          @for (n of v.notes; track $index) {
            <p class="notice notice--warn small" role="status">{{ n }}</p>
          }

          <rk-kpi-strip
            data-testid="pi-timeline-totals"
            [kpis]="kpis()"
            label="Window totals"
            [asOf]="readAt()"
            [source]="
              'engine timeline · ' + v.days.length + ' trading days · amounts in ' + v.currency
            "
          />

          <div class="charts">
            <rk-mini-chart
              title="Equity and balance"
              [unit]="v.currency"
              [note]="clockNote()"
              [options]="equityOptions()"
              [table]="tableOf(['Day', 'Equity', 'Balance'], equityRows())"
              [emptyMessage]="
                hasEquity() ? null : 'No balance or equity was observed in this window.'
              "
            />
            <rk-mini-chart
              title="Underwater"
              unit="% below the running equity peak"
              [note]="clockNote()"
              [options]="underwaterOptions()"
              [table]="tableOf(['Day', 'Underwater (%)'], underwaterRows())"
              [emptyMessage]="hasEquity() ? null : 'No equity observed: no underwater line.'"
            />
            <rk-mini-chart
              title="Net exposure per currency"
              unit="units of currency"
              [note]="clockNote()"
              [options]="exposureOptions()"
              [emptyMessage]="currencies().length ? null : 'No currency exposure in this window.'"
            />
            <rk-mini-chart
              title="Margin used"
              [unit]="v.currency"
              [note]="clockNote()"
              [options]="marginOptions()"
              [table]="tableOf(['Day', 'Margin used'], marginRows())"
              [emptyMessage]="hasMargin() ? null : 'No margin was observed in this window.'"
            />
            <rk-mini-chart
              title="Costs (commission and swap)"
              [unit]="v.currency"
              [note]="clockNote()"
              [options]="costsOptions()"
              [table]="tableOf(['Day', 'Commission', 'Swap'], costRows())"
            />
            <rk-mini-chart
              title="Allocation: intended, permitted, realised"
              unit="lots"
              [note]="clockNote()"
              [options]="allocationOptions()"
              [table]="tableOf(['Day', 'Intended', 'Permitted', 'Realised'], allocationRows())"
            />
            <rk-mini-chart
              title="Rejected and blocked signals"
              unit="signals"
              [note]="clockNote()"
              [options]="refusalOptions()"
              [table]="tableOf(['Day', 'Rejected', 'Blocked'], refusalRows())"
            />
          </div>

          <div class="two">
            <rk-section
              title="Rejected / blocked by reason"
              [count]="reasons().length"
              countNoun="reasons"
              [hint]="
                reasonTotal()
                  ? reasonTotal() + ' refusals in the window, largest first; share of all refusals.'
                  : 'No refusals in this window.'
              "
            >
              @if (reasons().length) {
                <ul class="bars" data-testid="pi-timeline-reasons">
                  @for (r of reasons(); track r.reason) {
                    <li class="bar">
                      <code>{{ r.reason }}</code>
                      <span class="bar__n"
                        ><strong>{{ r.count }}</strong> · {{ share(r.count) }}</span
                      >
                      <span class="bar__track" aria-hidden="true"
                        ><span class="bar__fill" [style.width.%]="sharePct(r.count)"></span
                      ></span>
                    </li>
                  }
                </ul>
              } @else {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="No signal was rejected or blocked in this window."
                />
              }
              <p class="foot">
                <a routerLink="../opportunities">Open the opportunity stream</a>
                <span class="muted">— every rejected and blocked signal with its reason</span>
              </p>
            </rk-section>

            <rk-section
              title="Member versions"
              [count]="v.members.length"
              countNoun="members"
              hint="Strategy, revision, binding and model of every member in force during the window."
              [flush]="v.members.length > 0"
            >
              @if (v.members.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Member versions table"
                >
                  <table class="rk-table" data-testid="pi-timeline-members">
                    <caption class="sr-only"> Member versions · times in UTC </caption>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col">Binding</th>
                        <th scope="col" class="num">Lot ×</th>
                        <th scope="col">Status</th>
                        <th scope="col">Model</th>
                        <th scope="col">Valid (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (m of v.members; track m.id) {
                        <tr>
                          <td>
                            <a class="member-link" [routerLink]="['/strategies', m.strategyId]">{{
                              memberLabel(m)
                            }}</a>
                          </td>
                          <td>
                            {{ m.bindingId ? '#' + m.bindingId : '—' }}
                            @if (!m.bindingEnabled) {
                              <rk-chip tone="warn" label="disabled" size="sm" />
                            }
                          </td>
                          <td class="num">{{ m.lotMultiplier }}</td>
                          <td><rk-chip [state]="memberState(m.strategyStatus)" size="sm" /></td>
                          <td>{{ m.modelId ? '#' + m.modelId : '—' }}</td>
                          <td class="muted">
                            {{ utc(m.validFromUtc) }} →
                            {{ m.validToUtc ? utc(m.validToUtc) : 'now' }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="No member was bound to this account in the window."
                />
              }
            </rk-section>
          </div>

          <rk-section
            title="Every day"
            [count]="v.days.length"
            countNoun="trading days"
            [hint]="
              'Trading days on ' +
              clockLabel(v.clock, v.clockDescription) +
              ' · amounts in ' +
              v.currency +
              '. Select a day for its sources, refusals and exposure.'
            "
            [flush]="true"
          >
            <rk-split-view
              [open]="selectedDay() !== null"
              [title]="'Trading day ' + (selectedPoint()?.day ?? '')"
              eyebrow="Account timeline"
              testId="pi-timeline-day-detail"
              (closed)="selectedDay.set(null)"
            >
              <div
                class="rk-table-wrap days-wrap"
                tabindex="0"
                role="region"
                aria-label="Every day table"
              >
                <table class="rk-table" data-testid="pi-timeline-days">
                  <caption class="sr-only">
                    Trading days on
                    {{ clockLabel(v.clock, v.clockDescription) }}
                    · amounts in
                    {{ v.currency }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col" class="num">Equity</th>
                      <th scope="col" class="num">Balance</th>
                      <th scope="col" class="num">Underwater</th>
                      <th scope="col" class="num">Margin</th>
                      <th scope="col" class="num">Net</th>
                      <th scope="col" class="num">Costs</th>
                      <th scope="col" class="num">Lots int. / perm. / real.</th>
                      <th scope="col" class="num">Rej. / blk.</th>
                      <th scope="col">Missing data</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of points(); track p.day; let k = $index) {
                      <tr
                        class="rk-row-link"
                        [class.rk-row-active]="selectedDay() === k"
                        tabindex="0"
                        [attr.aria-selected]="selectedDay() === k"
                        (click)="selectedDay.set(k)"
                        (keydown.enter)="selectedDay.set(k)"
                      >
                        <th scope="row">{{ p.day }}</th>
                        <td class="num">{{
                          p.equity === null ? 'unavailable' : money(p.equity)
                        }}</td>
                        <td class="num">{{
                          p.balance === null ? 'unavailable' : money(p.balance)
                        }}</td>
                        <td class="num">{{ pct(p.underwaterPct) }}</td>
                        <td class="num">
                          {{ p.marginUsed === null ? 'unavailable' : money(p.marginUsed) }}
                        </td>
                        <td class="num" [class.pos]="p.netResult > 0" [class.neg]="p.netResult < 0">
                          {{ money(p.netResult) }}
                        </td>
                        <td class="num">{{ money(p.costs) }}</td>
                        <td class="num">
                          @if (p.intended === null) {
                            <span class="muted">{{
                              p.allocationGap ?? 'no allocation recorded'
                            }}</span>
                          } @else {
                            {{ lots(p.intended) }} / {{ lots(p.permitted) }} /
                            {{ lots(p.realised) }}
                          }
                        </td>
                        <td class="num">
                          {{ p.rejected === null ? 'unknown' : p.rejected }} /
                          {{ p.blocked === null ? 'unknown' : p.blocked }}
                        </td>
                        <td [class.gap-cell]="p.gaps.length > 0">{{ p.gaps.join('; ') || '—' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              <div rkDetail>
                @if (selectedRaw(); as d) {
                  <rk-fact-grid [facts]="dayFacts()" [columns]="2" />
                  <h4 class="drawer-k">Sources</h4>
                  <div class="chips">
                    <rk-chip [state]="availability('Balances', d.availability?.balances)" />
                    <rk-chip
                      [state]="availability('Risk snapshots', d.availability?.riskSnapshots)"
                    />
                    <rk-chip
                      [state]="availability('Opportunities', d.availability?.opportunities)"
                    />
                  </div>
                  <h4 class="drawer-k">Refusals by reason</h4>
                  @if (dayRefusals().length) {
                    <table class="rk-table rk-table--compact">
                      <thead>
                        <tr>
                          <th scope="col">Reason key</th>
                          <th scope="col" class="num">Count</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (r of dayRefusals(); track r.reason) {
                          <tr>
                            <td
                              ><code>{{ r.reason }}</code></td
                            >
                            <td class="num">{{ r.count }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  } @else {
                    <p class="muted small">None this day.</p>
                  }
                  <h4 class="drawer-k">Net exposure</h4>
                  @if (d.exposure?.length) {
                    <table class="rk-table rk-table--compact">
                      <thead>
                        <tr>
                          <th scope="col">Currency</th>
                          <th scope="col" class="num">Net</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (e of d.exposure; track e.currency) {
                          <tr>
                            <td>{{ e.currency }}</td>
                            <td class="num">{{ fmtNum(e.net) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  } @else {
                    <p class="muted small">No exposure recorded this day.</p>
                  }
                  <p class="foot">
                    <a routerLink="../opportunities">Opportunity stream</a>
                    <a routerLink="../reconciliation">Reconciliation</a>
                  </p>
                }
              </div>
            </rk-split-view>
          </rk-section>

          @if (v.costModel; as cm) {
            <p class="clock">
              <span>Cost model</span>
              <rk-chip kind="fact" key="digest" [label]="cm.digest" [mono]="true" />
              <rk-chip kind="fact" key="stamp" [label]="'v' + cm.stampVersion" />
              <rk-chip kind="fact" key="swap policy" [label]="cm.accountSwapPolicy" />
              <a class="link" routerLink="../cost-model">per member</a>
            </p>
          }
        </div>
      }
    </rk-section>
  `,
})
export class PiTimelinePageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly presets = PRESETS;
  readonly utc = utc;
  readonly money = money;
  readonly pct = pct;
  readonly lots = lots;
  readonly clockLabel = clockLabel;
  readonly memberLabel = memberLabel;

  readonly from = signal(utcDate(new Date(Date.now() - 30 * 86_400_000).toISOString()));
  readonly to = signal(utcDate(new Date().toISOString()));
  readonly state = signal<PanelState<AccountTimelineView>>(LOADING);
  readonly loading = signal(false);

  readonly view = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly points = computed(() => timelinePoints(this.view()?.days ?? []));
  readonly totals = computed(() => timelineTotals(this.view()?.days ?? []));
  readonly worst = computed(() => maxUnderwater(this.points()));
  readonly reasons = computed(() => refusalTotals(this.view()?.days ?? []));
  readonly currencies = computed(() => exposureCurrencies(this.view()?.days ?? []));
  readonly hasEquity = computed(() =>
    this.points().some((p) => p.equity !== null || p.balance !== null),
  );
  readonly hasMargin = computed(() => this.points().some((p) => p.marginUsed !== null));
  readonly clockNote = computed(() => {
    const v = this.view();
    return v ? `Per ${clockLabel(v.clock, v.clockDescription)}` : '';
  });

  private readonly theme = inject(ThemeService);
  /** The area's own chart builders decide WHAT is plotted; the kit only restyles them (palette, chrome, marks). */
  // The release fix keeps the timeline legend BELOW the plot (pi-charts LEGEND): the kit's legend option honours it.
  private readonly styled = <T extends object>(o: T): T =>
    rkStyleChart(o, this.theme.theme() === 'dark', { legend: 'bottom' });
  readonly equityOptions = computed(() =>
    this.styled(equityChart(this.points(), this.view()?.currency ?? '')),
  );
  readonly underwaterOptions = computed(() => this.styled(underwaterChart(this.points())));
  readonly marginOptions = computed(() =>
    this.styled(marginChart(this.points(), this.view()?.currency ?? '')),
  );
  readonly costsOptions = computed(() =>
    this.styled(costsChart(this.points(), this.view()?.currency ?? '')),
  );
  readonly allocationOptions = computed(() => this.styled(allocationChart(this.points())));
  readonly refusalOptions = computed(() => this.styled(refusalsChart(this.points())));
  readonly exposureOptions = computed(() => {
    const days = this.view()?.days ?? [];
    return this.styled(
      exposureChart(
        this.points().map((p) => p.day),
        this.currencies().map((c) => ({ currency: c, data: exposureSeries(days, c) })),
      ),
    );
  });

  /** When this page last read the timeline (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);

  /** Window totals — every figure summed from the days the engine sent (`timelineTotals`), with its unit. */
  readonly kpis = computed<RkKpi[]>(() => {
    const v = this.view();
    if (!v) return [];
    const t = this.totals();
    const cur = v.currency;
    const refused = t.rejected + t.blocked;
    return [
      {
        label: 'Net result',
        value: money(t.net),
        unit: cur,
        deltaTone: t.net > 0 ? 'good' : t.net < 0 ? 'bad' : 'neutral',
        caption: `${v.days.length} trading days`,
        tone: t.net > 0 ? 'ok' : t.net < 0 ? 'bad' : undefined,
      },
      {
        label: 'Costs',
        value: money(t.commission + t.swap),
        unit: cur,
        caption: `commission ${money(t.commission)} · swap ${money(t.swap)}`,
      },
      { label: 'Commission', value: money(t.commission), unit: cur },
      { label: 'Swap', value: money(t.swap), unit: cur },
      {
        label: 'Deepest underwater',
        value: pct(this.worst()),
        caption: 'below the running equity peak',
        tone: (this.worst() ?? 0) < 0 ? 'warn' : undefined,
      },
      {
        label: 'Rejected / blocked',
        value: `${t.rejected} / ${t.blocked}`,
        unit: 'signals',
        caption: t.eligible
          ? `${ratioPct(refused, t.eligible)} of ${num(t.eligible)} eligible`
          : 'no eligible signal recorded',
        testId: 'pi-timeline-refused',
      },
      {
        label: 'Submitted / filled',
        value: `${t.submitted} / ${t.filled}`,
        unit: 'orders',
        caption: t.submitted ? `fill rate ${ratioPct(t.filled, t.submitted)}` : 'nothing submitted',
      },
      {
        label: 'Days with missing data',
        value: t.daysWithGaps,
        unit: `of ${v.days.length}`,
        caption: t.daysWithGaps ? 'gaps, never zeros — see Every day' : 'every source observed',
        tone: t.daysWithGaps > 0 ? 'warn' : 'ok',
        testId: 'pi-timeline-gaps',
      },
    ];
  });

  readonly reasonTotal = computed(() => this.reasons().reduce((n, r) => n + r.count, 0));
  share(n: number): string {
    return ratioPct(n, this.reasonTotal());
  }
  sharePct(n: number): number {
    const t = this.reasonTotal();
    return t ? Math.round((n / t) * 1000) / 10 : 0;
  }

  // ── Table views of the charts (the same numbers) ──
  tableOf(columns: string[], rows: (string | number)[][]): RkChartTable {
    return { columns, rows };
  }
  readonly equityRows = computed(() =>
    this.points().map((p) => [p.day, this.cell(p.equity), this.cell(p.balance)]),
  );
  readonly underwaterRows = computed(() => this.points().map((p) => [p.day, pct(p.underwaterPct)]));
  readonly marginRows = computed(() => this.points().map((p) => [p.day, this.cell(p.marginUsed)]));
  readonly costRows = computed(() =>
    this.points().map((p) => [p.day, money(p.commission), money(p.swap)]),
  );
  readonly allocationRows = computed(() =>
    this.points().map((p) =>
      p.intended === null
        ? [p.day, p.allocationGap ?? 'no allocation recorded', '', '']
        : [p.day, lots(p.intended), lots(p.permitted), lots(p.realised)],
    ),
  );
  readonly refusalRows = computed(() =>
    this.points().map((p) => [p.day, p.rejected ?? 'unknown', p.blocked ?? 'unknown']),
  );
  private cell(v: number | null): string {
    return v === null ? 'unavailable' : money(v);
  }

  // ── Row → detail drawer ──
  readonly selectedDay = signal<number | null>(null);
  readonly selectedPoint = computed(() => {
    const k = this.selectedDay();
    return k === null ? null : (this.points()[k] ?? null);
  });
  readonly selectedRaw = computed(() => {
    const k = this.selectedDay();
    return k === null ? null : (this.view()?.days[k] ?? null);
  });
  readonly dayRefusals = computed(() =>
    refusalTotals(this.selectedRaw() ? [this.selectedRaw()!] : []),
  );
  readonly dayFacts = computed<RkFact[]>(() => {
    const d = this.selectedRaw();
    const cur = this.view()?.currency;
    if (!d) return [];
    const o = d.opportunities;
    return [
      { label: 'Window (UTC)', value: `${utc(d.fromUtc)} → ${utc(d.toUtc)}`, wide: true },
      { label: 'Closed day', value: d.isClosed ? 'yes' : 'no — still forming' },
      { label: 'Net result', value: money(d.netResult), unit: cur },
      {
        label: 'Equity',
        value: d.equity === null ? null : money(d.equity),
        unit: cur,
        empty: 'unavailable',
      },
      {
        label: 'Balance',
        value: d.balance === null ? null : money(d.balance),
        unit: cur,
        empty: 'unavailable',
      },
      {
        label: 'Margin used',
        value: d.marginUsed === null ? null : money(d.marginUsed),
        unit: cur,
        empty: 'unavailable',
      },
      { label: 'Cash flow', value: money(d.cashFlow), unit: cur },
      { label: 'Open positions', value: d.openPositions },
      { label: 'Opened / closed', value: `${d.positionsOpened} / ${d.positionsClosed}` },
      {
        label: 'Signals',
        value: o ? `${o.eligible} eligible` : null,
        aside: o
          ? `${o.rejected} rejected · ${o.blocked} blocked · ${o.submitted} submitted · ${o.filled} filled`
          : undefined,
        wide: true,
      },
      { label: 'Objective / rules', value: `v${d.objectiveVersion} / v${d.ruleSetVersion}` },
      { label: 'Members in force', value: d.memberVersionIds?.length ?? 0 },
    ];
  });

  availability(what: string, a: string | null | undefined): RkState {
    const st = healthState(a ?? null);
    return { ...st, label: `${what}: ${a ? availabilityLabel(a) : 'not sent'}` };
  }
  memberState(status: string): RkState {
    return progressState(status);
  }
  fmtNum(v: number): string {
    return num(v);
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('timeline').subscribe((t) => {
        if (
          !t.event ||
          t.event.tradingAccountId == null ||
          t.event.tradingAccountId === this.ctx.accountId()
        )
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  preset(days: number): void {
    this.to.set(utcDate(new Date().toISOString()));
    this.from.set(utcDate(new Date(Date.now() - days * 86_400_000).toISOString()));
    this.load();
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .timeline(id, { from: dateInputToIso(this.from()), to: dateInputToIso(this.to(), true) })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the timeline.', (d) => !d?.days?.length),
          );
          this.readAt.set(new Date().toISOString());
          this.selectedDay.set(null);
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the timeline.'));
        },
      });
  }
}
