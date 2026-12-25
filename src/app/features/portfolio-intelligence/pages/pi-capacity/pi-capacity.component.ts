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
import {
  RkChipComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  num,
  type RkKpi,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { REASON_HELP, REASON_LABEL, capacityView, type ReserveView } from '../../model/pi-author';
import { dateInputToIso, utc } from '../../model/pi-logic';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piRoute, tradingRoute } from '../../model/pi-routes';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { AccountCapacityDto, CapacityReserveReason } from '../../types/pi-author.types';

/**
 * Unused capacity of one account (FR-P14): the risk capacity left unused, split by its FIVE reasons (deliberate reserve,
 * insufficient evidence, liquidity, conflicting objectives, operational failure) — every reason shown, each reserve with
 * its evidence (counts with their denominator, refusal keys, sample opportunity ids), the evidence that would revisit it,
 * and its expiry. A refusal the engine cannot classify is listed as unclassified, never assigned a reason. It is
 * REPORTED, NEVER SCORED: there is no total, grade or ranking here — nothing rewards allocating everything (the KPI
 * strip counts reserves per reason and never sums their amounts).
 */
@Component({
  selector: 'app-pi-capacity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    PiStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .not-score {
        margin: 0;
        border-left: 3px solid var(--accent, #2563eb);
        padding: 6px 10px;
        font-size: 12.5px;
      }
      .reasons {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
        gap: 8px;
      }
      .reason {
        border: 1px solid var(--rk-hairline);
        border-radius: var(--rk-radius, 10px);
        padding: 8px 10px;
        min-width: 0;
      }
      .reason h4 {
        display: flex;
        gap: 6px;
        align-items: center;
        margin: 0 0 2px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .reason p {
        margin: 0;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .amt {
        display: grid;
        gap: 3px;
        min-width: 7rem;
      }
      .origin {
        margin: 0;
        font-size: 12.5px;
      }
      .ev-cell {
        max-width: 26rem;
      }
    `,
  ],
  template: `
    <rk-section
      title="Unused capacity"
      [level]="3"
      hint="Why risk capacity on this account is left unused — split by its five reasons, each with the evidence that would revisit it. Built by the capacity worker; nothing here waits for you."
      testId="pi-capacity"
    >
      <form rkToolbar class="pi-toolbar" (ngSubmit)="load(true)" aria-label="Analyse capacity now">
        <label>
          From (UTC date)
          <input
            class="input"
            type="date"
            name="from"
            [(ngModel)]="from"
            data-testid="pi-cap-from"
          />
        </label>
        <label>
          To (UTC date)
          <input class="input" type="date" name="to" [(ngModel)]="to" data-testid="pi-cap-to" />
        </label>
        <button type="submit" class="btn btn-sm" data-testid="pi-cap-analyse"
          >Analyse now (read-only)</button
        >
        @if (fresh()) {
          <button type="button" class="btn btn-sm" (click)="load(false)"
            >Show stored reserves</button
          >
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(fresh())" />
      </form>

      <div class="pi-stack">
        @if (view(); as v) {
          <p class="not-score" role="note" data-testid="pi-cap-not-score">
            <strong>{{ v.notAScore }}</strong>
          </p>
        }

        <app-pi-state [state]="panel()" shape="kpis" [count]="5" (retry)="load(fresh())" />

        @if (data(); as d) {
          <rk-kpi-strip
            [kpis]="kpis()"
            label="Reserves by reason"
            [asOf]="
              d.report ? readAt() : (d.analysis?.computedAtUtc ?? d.computedAtUtc ?? readAt())
            "
            [source]="d.report ? 'computed now, not stored' : 'stored by the capacity worker'"
          />
          <p class="origin" data-testid="pi-cap-origin">
            @if (d.report; as rep) {
              Computed now, not stored — {{ utc(rep.windowFromUtc) }} → {{ utc(rep.windowToUtc) }}:
              {{ rep.opportunities }} resolved opportunity(ies) of risk demand (each = 1),
              {{ rep.unresolvedOpportunities }} unresolved.
            } @else if (d.stored || d.analysis) {
              Stored by the capacity worker, computed
              {{ utc(d.analysis?.computedAtUtc ?? d.computedAtUtc) }}
              @if (d.analysis; as an) {
                — {{ utc(an.windowFromUtc) }} → {{ utc(an.windowToUtc) }}:
                {{ an.opportunities }} resolved opportunity(ies) of risk demand (each = 1),
                {{ an.unresolvedOpportunities }} unresolved.
              }
            } @else {
              No reserves are stored for this account yet — the worker computes them on its own;
              “Analyse now” shows a read-only result.
            }
          </p>
          @if (view(); as v) {
            <ul class="reasons" aria-label="The five reasons">
              @for (b of v.byReason; track b.reason) {
                <li class="reason" [attr.data-testid]="'pi-cap-reason-' + b.reason">
                  <h4 [id]="'pi-cap-r-' + b.reason">
                    {{ label(b.reason) }}
                    <rk-chip
                      kind="count"
                      [label]="b.reserves.length"
                      [tone]="b.reserves.length ? 'info' : 'neutral'"
                      size="sm"
                    />
                  </h4>
                  <p>{{ help(b.reason) }}</p>
                  @if (!b.reserves.length) {
                    <p>No capacity left unused for this reason.</p>
                  }
                </li>
              }
            </ul>

            @if (allReserves().length) {
              <rk-section
                title="Reserves"
                [count]="allReserves().length"
                countNoun="reserves"
                hint="Each reserve in its own units (a share of the account's risk demand), with its evidence, what would revisit it, and its expiry. Never summed, never scored."
                [level]="4"
                [flush]="true"
              >
                <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Reserves table">
                  <table class="rk-table">
                    <caption class="sr-only">Reserves by reason · times in UTC</caption>
                    <thead>
                      <tr>
                        <th scope="col">Reason</th>
                        <th scope="col" class="num">Amount</th>
                        <th scope="col">Source</th>
                        <th scope="col">Evidence</th>
                        <th scope="col">Revisit when</th>
                        <th scope="col">Expires (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of allReserves(); track r.id) {
                        <tr [attr.data-testid]="'pi-cap-reserve-' + r.id">
                          <td>{{ labelOf(r.reason) }}</td>
                          <td class="num">
                            <span class="amt">
                              <strong>{{ amount(r) }}</strong>
                              @if (r.units === 'shareOfRiskDemand') {
                                <span class="pi-bar" aria-hidden="true"
                                  ><span [style.width.%]="barPct(r.amount)"></span
                                ></span>
                              }
                            </span>
                          </td>
                          <td class="small">
                            {{ r.source === 'Policy' ? 'declared by' : 'from the analysis' }}
                            @if (r.policyId) {
                              <a
                                [routerLink]="policyRoute(r.policyId)"
                                [queryParams]="{ version: r.policyVersion }"
                                >policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                              >
                            }
                            @if (r.strategyId) {
                              <div
                                ><a [routerLink]="strategyRoute(r.strategyId)"
                                  >Strategy #{{ r.strategyId }}</a
                                ></div
                              >
                            }
                          </td>
                          <td class="small ev-cell" [attr.data-testid]="'pi-cap-evidence-' + r.id">
                            {{ r.detail ?? '—' }}
                            @if (r.opportunities !== null) {
                              ({{ r.opportunities }} of {{ r.denominator ?? '—' }} opportunities)
                            }
                            @if (keys(r).length) {
                              <div>
                                By refusal key:
                                @for (k of keys(r); track k[0]) {
                                  <code>{{ k[0] }}</code> {{ k[1] }}{{ $last ? '' : ', ' }}
                                }
                              </div>
                            }
                            @if (r.sample.length) {
                              <details>
                                <summary>Sample opportunities ({{ r.sample.length }})</summary>
                                <p
                                  ><code>{{ r.sample.join(', ') }}</code></p
                                >
                              </details>
                            }
                          </td>
                          <td class="small" [attr.data-testid]="'pi-cap-revisit-' + r.id">{{
                            r.revisitEvidence
                          }}</td>
                          <td class="small" [attr.data-testid]="'pi-cap-expiry-' + r.id">
                            {{ utc(r.expiresAtUtc) }}
                            @if (r.expired) {
                              <span class="pill tone-warn"
                                >expired — its assumptions lapsed; revisit</span
                              >
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </rk-section>
            }
            @if (v.otherReasons.length) {
              <rk-section
                title="Reasons this console does not know"
                [level]="4"
                testId="pi-cap-other"
              >
                <ul class="small">
                  @for (r of v.otherReasons; track r.id) {
                    <li
                      ><code>{{ r.reason }}</code> — {{ amount(r) }} · {{ r.detail }}</li
                    >
                  }
                </ul>
              </rk-section>
            }
            <rk-section
              title="Unclassifiable refusals"
              [level]="4"
              hint="Refusals the engine could not assign to a reason — listed with why, never assigned one."
              testId="pi-cap-unclassified"
            >
              @if (!v.unclassifiedRecorded) {
                <p class="small muted" data-testid="pi-cap-unclassified-none">
                  Unclassified refusals: not recorded for this set (stored before the engine kept
                  them). The next computation stores them; “Analyse now” lists them read-only.
                </p>
              } @else if (v.unclassifiedTotal === 0) {
                <p class="small"
                  >None: every refusal in the window had a classifiable reason key.</p
                >
              } @else {
                <p class="small">
                  {{ v.unclassifiedTotal }} refusal(s) without a classifiable reason — listed, never
                  assigned a reason{{
                    v.classificationVersion ? ' (' + v.classificationVersion + ')' : ''
                  }}:
                  @for (k of v.unclassifiedByKey; track k.key) {
                    <code>{{ k.key }}</code> × {{ k.count }}{{ $last ? '' : ', ' }}
                  }
                </p>
                @if (v.unclassifiedTruncated) {
                  <p class="small notice notice--warn" data-testid="pi-cap-unclassified-truncated">
                    The engine lists the first {{ v.unclassified.length }} of
                    {{ v.unclassifiedTotal }}; the counts are complete.
                  </p>
                }
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Unclassified refusals table"
                >
                  <table class="rk-table" data-testid="pi-cap-unclassified-table">
                    <caption class="sr-only"
                      >Refusals the engine could not classify, with why</caption
                    >
                    <thead>
                      <tr>
                        <th scope="col">Opportunity</th>
                        <th scope="col">Strategy · stage</th>
                        <th scope="col">Reason key</th>
                        <th scope="col">Decision (UTC)</th>
                        <th scope="col">Why unclassified</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (u of v.unclassified; track u.opportunityId) {
                        <tr [attr.data-testid]="'pi-cap-unclassified-' + u.opportunityId">
                          <td
                            ><code>{{ u.opportunityId }}</code></td
                          >
                          <td>
                            @if (u.strategyId) {
                              <a [routerLink]="strategyRoute(u.strategyId)"
                                >Strategy #{{ u.strategyId }}</a
                              >
                            } @else {
                              —
                            }
                            · {{ u.stage }}
                          </td>
                          <td>
                            <code>{{ u.reasonKey ?? 'none' }}</code>
                            @if (u.normalisedKey && u.normalisedKey !== u.reasonKey) {
                              <span class="muted">
                                → <code>{{ u.normalisedKey }}</code></span
                              >
                            }
                          </td>
                          <td>{{ utc(u.decisionAtUtc) }}</td>
                          <td class="small">{{ u.why }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </rk-section>
            @if (v.notes.length) {
              <ul class="small" data-testid="pi-cap-notes">
                @for (n of v.notes; track $index) {
                  <li>{{ n }}</li>
                }
              </ul>
            }
          }
        }
      </div>
    </rk-section>
  `,
})
export class PiCapacityPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly policyRoute = piRoute.policy;
  readonly strategyRoute = tradingRoute.strategy;
  readonly readAt = signal<string | null | undefined>(undefined);
  from = '';
  to = '';

  readonly fresh = signal(false);
  readonly loading = signal(false);
  readonly state = signal<PanelState<AccountCapacityDto>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly data = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly view = computed(() => capacityView(this.data()));
  /** Every reserve in the engine's reason order (the five, then nothing else — unknown reasons are listed apart). */
  readonly allReserves = computed(() => (this.view()?.byReason ?? []).flatMap((b) => b.reserves));
  /** Counts per reason only: a reserve's amount is never summed into a total (not a score). */
  readonly kpis = computed<RkKpi[]>(() => {
    const v = this.view();
    if (!v) return [];
    return [
      ...v.byReason.map((b) => ({
        label: REASON_LABEL[b.reason],
        value: num(b.reserves.length),
        unit: b.reserves.length === 1 ? 'reserve' : 'reserves',
        caption: b.reserves.filter((r) => r.expired).length
          ? `${b.reserves.filter((r) => r.expired).length} expired`
          : undefined,
        tone: b.reserves.some((r) => r.expired) ? ('warn' as const) : undefined,
      })),
      {
        label: 'Unclassifiable refusals',
        value: v.unclassifiedRecorded ? num(v.unclassifiedTotal) : null,
        unit: 'refusals',
        caption: v.unclassifiedRecorded ? 'never assigned a reason' : 'not recorded for this set',
      },
    ];
  });
  labelOf(reason: string): string {
    return REASON_LABEL[reason as CapacityReserveReason] ?? reason;
  }
  /** The bar of a share of the risk demand (0–1), clamped for drawing only — the figure beside it is the engine's. */
  barPct(v: number): number {
    return Math.max(0, Math.min(100, v * 100));
  }

  ngOnInit(): void {
    this.load(false);
    if (this.activity) {
      const sub = this.activity.changes('capacity').subscribe((t) => {
        if (this.fresh()) return;
        if (t.event?.tradingAccountId != null && t.event.tradingAccountId !== this.ctx.accountId())
          return;
        this.load(false, true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  label(r: CapacityReserveReason): string {
    return REASON_LABEL[r];
  }
  help(r: CapacityReserveReason): string {
    return REASON_HELP[r];
  }
  keys(r: ReserveView): [string, number][] {
    return Object.entries(r.byReasonKey).sort((a, b) => b[1] - a[1]);
  }
  /** The reserve's size in its own units (a share of the account's risk demand), never a score. */
  amount(r: ReserveView): string {
    return r.units === 'shareOfRiskDemand'
      ? `${(r.amount * 100).toFixed(1)} % of the risk demand`
      : `${r.amount} ${r.units}`;
  }

  load(fresh: boolean, quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.fresh.set(fresh);
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .capacity(id, {
        fresh,
        fromUtc: fresh ? dateInputToIso(this.from) : null,
        toUtc: fresh ? dateInputToIso(this.to, true) : null,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.readAt.set(new Date().toISOString());
          this.state.set(envelopeState(r, 'The engine refused the capacity report.', () => false));
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the capacity report.'));
        },
      });
  }
}
