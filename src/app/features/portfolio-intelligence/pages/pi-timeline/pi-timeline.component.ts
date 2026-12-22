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

import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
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
    ChartCardComponent,
    PanelStateComponent,
    RefreshButtonComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  template: `
    <section class="panel" aria-labelledby="pi-tl-title">
      <div class="panel__head">
        <h2 id="pi-tl-title">Account timeline</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <form
        class="filters"
        (submit)="$event.preventDefault(); load()"
        data-testid="pi-timeline-window"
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
        <button type="submit" class="btn btn-sm" data-testid="pi-timeline-apply">Show</button>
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
        <span class="muted small">At most 400 days.</span>
      </form>

      <app-rs-panel-state
        [state]="state()"
        emptyText="No timeline days in this window yet: the timeline worker builds them for organisations with Portfolio Intelligence enabled."
        (retry)="load()"
      />

      @if (view(); as v) {
        <p class="clock" data-testid="pi-timeline-clock">
          <strong>One clock:</strong> {{ clockLabel(v.clock, v.clockDescription) }} · every day
          below is a trading day on this clock · instants in UTC · window {{ utc(v.fromUtc) }} →
          {{ utc(v.toUtc) }} · objective v{{ v.objectiveVersion }}
        </p>
        @for (n of v.notes; track $index) {
          <p class="notice notice--warn small" role="status">{{ n }}</p>
        }

        <div class="tiles" data-testid="pi-timeline-totals">
          <div class="tile">
            <span class="tile__label">Net result</span
            ><span class="tile__value">{{ money(totals().net, v.currency) }}</span>
          </div>
          <div class="tile">
            <span class="tile__label">Commission</span
            ><span class="tile__value">{{ money(totals().commission, v.currency) }}</span>
          </div>
          <div class="tile">
            <span class="tile__label">Swap</span
            ><span class="tile__value">{{ money(totals().swap, v.currency) }}</span>
          </div>
          <div class="tile">
            <span class="tile__label">Deepest underwater</span
            ><span class="tile__value">{{ pct(worst()) }}</span>
          </div>
          <div class="tile">
            <span class="tile__label">Rejected / blocked</span
            ><span class="tile__value" data-testid="pi-timeline-refused"
              >{{ totals().rejected }} / {{ totals().blocked }}</span
            >
          </div>
          <div class="tile">
            <span class="tile__label">Submitted / filled</span
            ><span class="tile__value">{{ totals().submitted }} / {{ totals().filled }}</span>
          </div>
          <div class="tile">
            <span class="tile__label">Days with missing data</span>
            <span
              class="tile__value"
              [class.warn]="totals().daysWithGaps > 0"
              data-testid="pi-timeline-gaps"
              >{{ totals().daysWithGaps }}</span
            >
          </div>
        </div>

        <div class="grid2">
          <app-chart-card
            title="Equity and balance"
            [subtitle]="clockNote()"
            [options]="equityOptions()"
            height="260px"
            [emptyMessage]="
              hasEquity() ? null : 'No balance or equity was observed in this window.'
            "
          />
          <app-chart-card
            title="Underwater (below the running equity peak)"
            [subtitle]="clockNote()"
            [options]="underwaterOptions()"
            height="260px"
            [emptyMessage]="hasEquity() ? null : 'No equity observed: no underwater line.'"
          />
          <app-chart-card
            title="Net exposure per currency"
            [subtitle]="clockNote()"
            [options]="exposureOptions()"
            height="260px"
            [emptyMessage]="currencies().length ? null : 'No currency exposure in this window.'"
          />
          <app-chart-card
            title="Margin used"
            [subtitle]="clockNote()"
            [options]="marginOptions()"
            height="260px"
            [emptyMessage]="hasMargin() ? null : 'No margin was observed in this window.'"
          />
          <app-chart-card
            title="Costs (commission and swap)"
            [subtitle]="clockNote()"
            [options]="costsOptions()"
            height="260px"
          />
          <app-chart-card
            title="Allocation: intended, permitted, realised"
            [subtitle]="clockNote()"
            [options]="allocationOptions()"
            height="260px"
          />
          <app-chart-card
            title="Rejected and blocked signals"
            [subtitle]="clockNote()"
            [options]="refusalOptions()"
            height="260px"
          />
        </div>

        <section class="panel" aria-labelledby="pi-tl-reasons">
          <h3 id="pi-tl-reasons">Rejected / blocked by reason</h3>
          @if (reasons().length) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-timeline-reasons">
                <thead>
                  <tr>
                    <th scope="col">Reason key</th>
                    <th scope="col">Count</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of reasons(); track r.reason) {
                    <tr>
                      <td>
                        <code>{{ r.reason }}</code>
                      </td>
                      <td>{{ r.count }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small">No signal was rejected or blocked in this window.</p>
          }
          <a class="small" routerLink="../opportunities">Open the opportunity stream</a>
        </section>

        <section class="panel" aria-labelledby="pi-tl-members">
          <h3 id="pi-tl-members">Member versions</h3>
          <p class="muted small">
            Strategy, revision, binding and model of every member in force during the window.
          </p>
          @if (v.members.length) {
            <div
              class="tbl-wrap"
              tabindex="0"
              role="region"
              aria-label="Table — scrolls sideways when narrow"
            >
              <table class="tbl" data-testid="pi-timeline-members">
                <caption class="small muted">
                  Times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Binding</th>
                    <th scope="col">Lot multiplier</th>
                    <th scope="col">Status</th>
                    <th scope="col">Model</th>
                    <th scope="col">Valid</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of v.members; track m.id) {
                    <tr>
                      <td>
                        <a [routerLink]="['/strategies', m.strategyId]">{{ memberLabel(m) }}</a>
                      </td>
                      <td>
                        {{ m.bindingId ? '#' + m.bindingId : '—' }}
                        {{ m.bindingEnabled ? '' : '(disabled)' }}
                      </td>
                      <td>{{ m.lotMultiplier }}</td>
                      <td>{{ m.strategyStatus }}</td>
                      <td>{{ m.modelId ? '#' + m.modelId : '—' }}</td>
                      <td>
                        {{ utc(m.validFromUtc) }} → {{ m.validToUtc ? utc(m.validToUtc) : 'now' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small">No member was bound to this account in the window.</p>
          }
        </section>

        @if (v.costModel; as cm) {
          <p class="small">
            Cost model digest <code>{{ cm.digest }}</code> (stamp v{{ cm.stampVersion }}, swap
            policy {{ cm.accountSwapPolicy }}) — <a routerLink="../cost-model">per member</a>.
          </p>
        }

        <details class="panel">
          <summary>Every day as a table ({{ v.days.length }})</summary>
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-timeline-days">
              <caption class="small muted">
                Trading days on
                {{
                  clockLabel(v.clock, v.clockDescription)
                }}
                · amounts in
                {{
                  v.currency
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Equity</th>
                  <th scope="col">Balance</th>
                  <th scope="col">Underwater</th>
                  <th scope="col">Margin</th>
                  <th scope="col">Net</th>
                  <th scope="col">Costs</th>
                  <th scope="col">Intended / permitted / realised lots</th>
                  <th scope="col">Rej. / blk.</th>
                  <th scope="col">Missing data</th>
                </tr>
              </thead>
              <tbody>
                @for (p of points(); track p.day) {
                  <tr>
                    <td>{{ p.day }}</td>
                    <td>{{ p.equity === null ? 'unavailable' : money(p.equity) }}</td>
                    <td>{{ p.balance === null ? 'unavailable' : money(p.balance) }}</td>
                    <td>{{ pct(p.underwaterPct) }}</td>
                    <td>{{ p.marginUsed === null ? 'unavailable' : money(p.marginUsed) }}</td>
                    <td>{{ money(p.netResult) }}</td>
                    <td>{{ money(p.costs) }}</td>
                    <td>
                      @if (p.intended === null) {
                        <span class="muted">no allocation recorded</span>
                      } @else {
                        {{ lots(p.intended) }} / {{ lots(p.permitted) }} / {{ lots(p.realised) }}
                      }
                    </td>
                    <td>
                      {{ p.rejected === null ? 'unknown' : p.rejected }} /
                      {{ p.blocked === null ? 'unknown' : p.blocked }}
                    </td>
                    <td class="small">{{ p.gaps.join('; ') || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </details>
      }
    </section>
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

  readonly equityOptions = computed(() => equityChart(this.points(), this.view()?.currency ?? ''));
  readonly underwaterOptions = computed(() => underwaterChart(this.points()));
  readonly marginOptions = computed(() => marginChart(this.points(), this.view()?.currency ?? ''));
  readonly costsOptions = computed(() => costsChart(this.points(), this.view()?.currency ?? ''));
  readonly allocationOptions = computed(() => allocationChart(this.points()));
  readonly refusalOptions = computed(() => refusalsChart(this.points()));
  readonly exposureOptions = computed(() => {
    const days = this.view()?.days ?? [];
    return exposureChart(
      this.points().map((p) => p.day),
      this.currencies().map((c) => ({ currency: c, data: exposureSeries(days, c) })),
    );
  });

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
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the timeline.'));
        },
      });
  }
}
