import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { PiLiveBannerComponent } from '../../components/pi-live-banner/pi-live-banner.component';
import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { RouterLink } from '@angular/router';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkSectionComponent,
  RkStateComponent,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { LOADING } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import { barProgress, criterionState, withUnavailableText } from '../../model/pi-govern-view';
import {
  demotionReasons,
  otherCriteria,
  barText,
  barsOf,
  p3Progress,
  scorecardComparisons,
} from '../../model/pi-govern';
import { utc } from '../../model/pi-logic';
import { amount, criteriaRows } from '../../model/pi-observe';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type {
  PortfolioAccountAuthority,
  PortfolioAccountAuthorityEvaluation,
} from '../../types/pi-govern.types';

const PAGE = 20;

/**
 * The account's P3 authority (PI-6 §8.3, `GET accounts/{id}/authority` + `…/evaluations`): progress on the two
 * database-stamped bars (trading days of continuous Shadow, independent episodes), the scorecard comparisons against the
 * incumbent, the ceilings (platform, organisation, objective), the Govern switch, the demotion reasons and the append-only
 * evaluation history. P3 is what lets a change be APPLIED to this live account; it is never a configuration default.
 */
@Component({
  selector: 'app-pi-account-authority',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PiLiveBannerComponent,
    PiStateComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkSectionComponent,
    RkStateComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .status {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin: 0 0 10px;
      }
      .progress {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
        gap: 10px;
        margin-bottom: 10px;
      }
      .ptile {
        border: 1px solid var(--rk-hairline);
        border-radius: var(--rk-radius, 10px);
        background: var(--rk-surface);
        padding: 8px 12px;
        min-width: 0;
      }
      .ptile .lab {
        display: block;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .ptile .fig {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px;
        margin: 4px 0 6px;
        font-size: 18px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .ptile .fig small {
        font-size: 12px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .barcell {
        min-width: 120px;
      }
      .barcell .pi-bar {
        margin-top: 3px;
      }
      .reasons {
        margin: 6px 0 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
      }
      .demote {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12.5px;
      }
      .foot {
        margin: 8px 0 0;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @if (authority(); as a) {
      @if (a.current.p3Eligible) {
        <app-pi-live-banner
          tone="may"
          label="Live account: changes may be applied"
          data-testid="pi-p3-live"
        >
          P3 is earned: Portfolio Intelligence may apply a decision's change to this account's
          allocation (within the ceilings below).
          <a liveAction class="btn btn-sm" routerLink="../allocation">Open the allocation</a>
        </app-pi-live-banner>
      } @else {
        <p class="small" data-testid="pi-p3-live">
          <strong>P3 not earned</strong> — nothing is applied to this account.
        </p>
      }
    }

    <div class="pi-stack">
      <rk-section
        title="Authority (P3)"
        [level]="3"
        hint="How close this account is to P3 — 60 trading days of continuous Shadow and 20 independent episodes — and what would demote it. P3 is what lets a change be applied to this live account; it is never a configuration default."
        testId="pi-p3-current"
      >
        <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
        <app-pi-state
          [state]="na(state())"
          shape="kpis"
          [count]="4"
          loadingLabel="Loading the account authority…"
          unavailableTestId="pi-p3-unavailable"
          (retry)="load()"
        />
        @if (authority(); as a) {
          <div class="status" aria-label="Authority status">
            <rk-chip kind="fact" key="earned now" [label]="a.current.earnedLevel" />
            @if (a.current.p3Eligible) {
              <rk-chip tone="warn" label="P3 earned — changes may be applied" />
            } @else {
              <rk-chip tone="neutral" label="P3 not earned" />
            }
            @if (a.current.demoted) {
              <rk-chip tone="bad" label="Demoted" data-testid="pi-p3-demoted" />
            }
            <rk-chip kind="fact" key="criteria" [label]="a.current.version" [mono]="true" />
          </div>

          @let pr = progress();
          <div class="progress">
            <div class="ptile" data-testid="pi-p3-days">
              <span class="lab">Trading days of continuous Shadow</span>
              @if (pr.days; as d) {
                <span class="fig"
                  >{{ d.value }} of {{ d.bar }} <small>trading days</small>
                  <rk-chip
                    [tone]="d.met ? 'ok' : 'warn'"
                    [label]="d.met ? 'met' : 'not yet'"
                    size="sm"
                /></span>
                <span
                  class="pi-bar"
                  [class.pi-bar--ok]="d.met"
                  role="img"
                  [attr.aria-label]="d.value + ' of ' + d.bar + ' trading days'"
                  ><span [style.width.%]="d.share * 100"></span
                ></span>
              } @else {
                <p class="small muted">The engine reported no numeric bar.</p>
              }
            </div>
            <div class="ptile" data-testid="pi-p3-episodes">
              <span class="lab">Independent episodes</span>
              @if (pr.episodes; as e) {
                <span class="fig"
                  >{{ e.value }} of {{ e.bar }} <small>episodes</small>
                  <rk-chip
                    [tone]="e.met ? 'ok' : 'warn'"
                    [label]="e.met ? 'met' : 'not yet'"
                    size="sm"
                /></span>
                <span
                  class="pi-bar"
                  [class.pi-bar--ok]="e.met"
                  role="img"
                  [attr.aria-label]="e.value + ' of ' + e.bar + ' episodes'"
                  ><span [style.width.%]="e.share * 100"></span
                ></span>
              } @else {
                <p class="small muted">The engine reported no numeric bar.</p>
              }
            </div>
          </div>

          <rk-kpi-strip
            [kpis]="kpis()"
            label="Evidence for P3"
            [asOf]="a.computedAtUtc ?? readAt()"
            [source]="
              a.computedAtUtc
                ? 'engine P3 verdict, computed now (not recorded) · engine clock'
                : 'engine P3 verdict, computed now (not recorded) · read time'
            "
          />
          <rk-fact-grid [facts]="facts()" [columns]="3" />
          @if (a.note) {
            <p class="small muted">{{ a.note }}</p>
          }
          @if (a.current.reasons.length) {
            <ul class="reasons" data-testid="pi-p3-reasons">
              @for (r of a.current.reasons; track $index) {
                <li>{{ r }}</li>
              }
            </ul>
          }
          <p class="foot">
            <a routerLink="../objective">Objective ceiling and rules</a>
            ·
            <a routerLink="/portfolio-intelligence/authority"
              >Organisation authority (P2 and the ceiling)</a
            >
            ·
            <a routerLink="../scorecard">This account's scorecard</a>
          </p>
        }
      </rk-section>

      @if (authority(); as a) {
        <div class="pi-pair">
          <rk-section
            title="Scorecard against the incumbent"
            [count]="comparisons().length"
            countNoun="comparisons"
            hint="The proposals against the previous policy, each with the engine's bar."
            [flush]="true"
          >
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Scorecard comparisons table"
            >
              <table class="rk-table" data-testid="pi-p3-scorecard">
                <caption class="sr-only">
                  Proposal against the previous policy, each with its bar
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Comparison</th>
                    <th scope="col">Measured</th>
                    <th scope="col">Bar (current vs required)</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of comparisons(); track c.key) {
                    <tr [attr.data-testid]="'pi-p3-c-' + c.key">
                      <th scope="row">{{ c.statement }}</th>
                      <td>
                        {{ c.measured
                        }}{{
                          (c.denominator ?? null) !== null ? ' (n = ' + c.denominator + ')' : ''
                        }}
                      </td>
                      <td class="barcell">
                        @for (b of bars(c); track b.name) {
                          <div [attr.data-testid]="'pi-p3-bar-' + c.key + '-' + b.name">
                            {{ barText(b, currency())
                            }}{{
                              bars(c).length > 1
                                ? ' (' + b.name + ': ' + (b.met ? 'met' : 'not met') + ')'
                                : ''
                            }}
                            @if (progressOf(b); as p) {
                              <span class="pi-bar" [class.pi-bar--ok]="b.met" aria-hidden="true"
                                ><span [style.width.%]="p * 100"></span
                              ></span>
                            }
                          </div>
                        } @empty {
                          {{ c.bar }}
                        }
                      </td>
                      <td><rk-chip [state]="criterion(c.met)" size="sm" /></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </rk-section>

          <rk-section
            title="Prerequisites and ceilings"
            [count]="others().length"
            countNoun="criteria"
            hint="What must hold before P3 can be earned, whatever the evidence says."
            [flush]="others().length > 0"
          >
            @if (others().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Prerequisites table"
              >
                <table class="rk-table" data-testid="pi-p3-prereq">
                  <caption class="sr-only"> Prerequisites and ceilings for P3 </caption>
                  <thead>
                    <tr>
                      <th scope="col">Criterion</th>
                      <th scope="col">Measured</th>
                      <th scope="col">Bar</th>
                      <th scope="col">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of others(); track c.key) {
                      <tr [attr.data-testid]="'pi-p3-o-' + c.key">
                        <th scope="row">{{ c.statement }}</th>
                        <td>{{ c.measured }}</td>
                        <td>{{ c.bar }}</td>
                        <td><rk-chip [state]="criterion(c.met)" size="sm" /></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <rk-state status="empty" [compact]="true" title="No prerequisite listed." />
            }
          </rk-section>
        </div>

        <rk-section
          title="Demotion"
          [count]="demotions().length"
          countNoun="triggered"
          [tone]="demotions().length ? 'bad' : null"
          hint="Triggers that demote the account from P3; a triggered one stops further governed changes."
        >
          @if (demotions().length) {
            <ul class="demote" data-testid="pi-p3-demotion">
              @for (d of demotions(); track d.key) {
                <li [attr.data-testid]="'pi-p3-demote-' + d.key">
                  <rk-chip tone="bad" label="Triggered" size="sm" />
                  — {{ d.statement }}: {{ d.measured }}
                  @for (b of bars(d); track b.name) {
                    <span class="small muted">({{ barText(b, currency()) }})</span>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="small" data-testid="pi-p3-demotion">No demotion trigger in the window.</p>
          }
        </rk-section>
      }

      <rk-section
        title="Evaluations"
        [count]="historyTotal()"
        countNoun="evaluations"
        hint="Every recorded P3 evaluation of this account, newest first (append-only)."
        [flush]="history().length > 0"
        testId="pi-p3-history"
      >
        <app-pi-state
          [state]="historyState()"
          shape="table"
          [count]="3"
          [compact]="true"
          emptyText="No P3 evaluation recorded yet: the Govern worker records one at each evaluation."
          (retry)="loadHistory()"
        />
        @if (history().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="P3 evaluations table">
            <table class="rk-table">
              <caption class="sr-only">
                Recorded P3 evaluations, newest first · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Evaluated (UTC)</th>
                  <th scope="col">Level</th>
                  <th scope="col" class="num">Shadow days</th>
                  <th scope="col" class="num">Episodes</th>
                  <th scope="col" class="num">Scored</th>
                  <th scope="col" class="num"
                    >Σ effect{{ currency() ? ' (' + currency() + ')' : '' }}</th
                  >
                  <th scope="col">Demotion reasons</th>
                </tr>
              </thead>
              <tbody>
                @for (e of history(); track e.id) {
                  <tr [attr.data-testid]="'pi-p3-eval-' + e.id">
                    <td class="muted">{{ utc(e.evaluatedAtUtc) }}</td>
                    <td>
                      <strong>{{ e.earnedLevel }}</strong>
                      @if (e.promoted) {
                        <rk-chip tone="ok" label="promoted" size="sm" />
                      }
                      @if (e.demoted) {
                        <rk-chip tone="bad" label="demoted" size="sm" />
                      }
                      @if (e.previousLevel) {
                        <span class="small muted"> (was {{ e.previousLevel }})</span>
                      }
                    </td>
                    <td class="num">{{ e.shadowTradingDays }}</td>
                    <td class="num">{{ e.independentEpisodes }}</td>
                    <td class="num">{{ e.scoredProposals }}</td>
                    <td class="num">{{ money(e.incrementalNet) }}</td>
                    <td class="small">{{ demotionText(e) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (pages() > 1) {
            <div class="pager" style="padding: 6px 14px">
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() <= 1"
                (click)="go(page() - 1)"
              >
                Previous
              </button>
              <span class="small"
                >Page {{ page() }} of {{ pages() }} · {{ historyTotal() }} evaluations</span
              >
              <button
                type="button"
                class="btn btn-sm"
                [disabled]="page() >= pages()"
                (click)="go(page() + 1)"
              >
                Next
              </button>
            </div>
          }
        }
      </rk-section>
    </div>
  `,
})
export class PiAccountAuthorityPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly utc = utc;
  readonly progressOf = barProgress;
  readonly na = withUnavailableText;
  readonly criterion = (met: boolean) => criterionState(met);
  /**
   * The account's currency: the engine's (`authority.currency`, contract §6), else the shell's trading-account read (an
   * older engine); null = amounts unlabelled, never guessed.
   */
  readonly currency = computed(() => this.authority()?.currency ?? this.ctx.currency());
  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly state = signal<PiState<PortfolioAccountAuthority>>(LOADING);
  readonly authority = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly progress = computed(() => p3Progress(this.authority()!.current));
  readonly bars = barsOf;
  readonly barText = barText;
  readonly comparisons = computed(() =>
    scorecardComparisons(this.authority()?.current.criteria ?? []),
  );
  readonly others = computed(() => otherCriteria(this.authority()?.current.criteria ?? []));
  readonly demotions = computed(() => demotionReasons(this.authority()?.current.demotion ?? []));
  readonly historyState = signal<PiState<PagedData<PortfolioAccountAuthorityEvaluation>>>(LOADING);
  readonly historyTotal = computed<number | null>(() =>
    this.historyState().status === 'ready'
      ? (this.historyState().data?.pager?.totalItemCount ?? this.history().length)
      : null,
  );
  readonly history = computed(() =>
    this.historyState().status === 'ready' ? (this.historyState().data?.data ?? []) : [],
  );
  readonly page = signal(1);
  readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.historyState().data?.pager?.totalItemCount ?? 0) / PAGE)),
  );

  money(v: number | null | undefined): string {
    return v === null || v === undefined ? 'not recorded' : amount(v, this.currency());
  }

  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.authority();
    if (!a) return [];
    const c = a.current;
    return [
      {
        label: 'Earned level',
        value: c.earnedLevel,
        caption: c.p3Eligible ? 'P3 earned' : 'P3 not earned',
        tone: c.p3Eligible ? 'warn' : undefined,
      },
      {
        label: 'Scored proposals',
        value: c.scoredProposals,
        unit: 'proposals',
        caption: 'scored prospectively at their horizon',
      },
      {
        label: 'Σ realised effect',
        value: c.incrementalNet === null ? null : amount(c.incrementalNet, null),
        unit: this.currency() ?? 'account currency',
        caption: c.incrementalNet === null ? 'not recorded yet' : 'against the incumbent, realised',
        deltaTone:
          c.incrementalNet === null
            ? 'neutral'
            : c.incrementalNet > 0
              ? 'good'
              : c.incrementalNet < 0
                ? 'bad'
                : 'neutral',
        testId: 'pi-p3-effect',
      },
      {
        label: 'Demotion triggers',
        value: this.demotions().length,
        unit: `of ${c.demotion.length}`,
        caption: this.demotions().length ? 'triggered — see Demotion' : 'none triggered',
        tone: this.demotions().length ? 'bad' : undefined,
      },
    ];
  });

  readonly facts = computed<RkFact[]>(() => {
    const a = this.authority();
    if (!a) return [];
    const f: RkFact[] = [
      {
        label: 'Govern switch',
        value: 'Govern ' + (a.governEnabled ? 'ON' : 'off'),
        aside: a.governDetail,
        testId: 'pi-p3-switch',
      },
      {
        label: 'Platform ceiling',
        value: a.platformCeiling,
        route: '/portfolio-intelligence/authority',
      },
      {
        label: 'Organisation ceiling',
        value: a.organisationCeiling,
        route: '/portfolio-intelligence/authority',
      },
    ];
    const l = a.latest;
    f.push({
      label: 'Last recorded evaluation',
      value: l ? `${l.earnedLevel} · ${utc(l.evaluatedAtUtc)}` : null,
      aside: l?.previousLevel ? `was ${l.previousLevel}` : undefined,
      empty: 'none recorded yet',
      testId: 'pi-p3-latest',
    });
    return f;
  });

  demotionText(e: PortfolioAccountAuthorityEvaluation): string {
    const d = demotionReasons(criteriaRows(e.demotion));
    return d.length ? d.map((x) => x.statement).join('; ') : '—';
  }

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('p3').subscribe((t) => {
        if (t.event?.tradingAccountId == null || t.event.tradingAccountId === this.ctx.accountId())
          this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  go(p: number): void {
    this.page.set(p);
    this.loadHistory();
  }

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.accountAuthority(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the account authority.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the account authority.'));
      },
    });
    this.loadHistory();
  }

  loadHistory(): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.api.accountAuthorityEvaluations(id, this.page(), PAGE).subscribe({
      next: (r) =>
        this.historyState.set(
          piEnvelope(r, 'The engine refused the evaluations.', (d) => !d?.data?.length),
        ),
      error: (e) => this.historyState.set(piFailure(e, 'Could not load the evaluations.')),
    });
  }
}
