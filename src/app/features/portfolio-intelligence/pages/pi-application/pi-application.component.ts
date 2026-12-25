import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
} from '@shared/components/research-kit';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiLiveBannerComponent } from '../../components/pi-live-banner/pi-live-banner.component';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  applicationKindText,
  applicationState,
  attemptState,
  claimOfCapacity,
  docFacts,
  multiplierBar,
  withUnavailableText,
} from '../../model/pi-govern-view';
import { piAccountRoute, piRoute, tradingRoute } from '../../model/pi-routes';
import {
  REVOKE_WORD,
  applicationRefusal,
  canRevoke,
  eligibilityView,
  memberChanges,
  multiplierText,
  recheckView,
  refusalOf,
} from '../../model/pi-govern';
import {
  isVersionConflict,
  positiveId,
  typedBlocked,
  typedWordProblems,
  utc,
} from '../../model/pi-logic';
import { conflictText, isConflict } from '../../model/pi-guard';
import { PiActivityService } from '../../services/pi-activity.service';
import { idempotencyKey } from '../../services/pi-author-api.service';
import { PiGovernApiService } from '../../services/pi-observe-api.service';
import type {
  PortfolioApplication,
  PortfolioApplicationAttempt,
} from '../../types/pi-govern.types';

/**
 * One PI-6 application (FR-P21 / FR-P22): the member multipliers from → target (never above 1.0), the eligibility, EVERY
 * recheck re-read at apply time and the failure-behaviour outcome, the reconciliation (open positions keep their exits and
 * stops), and every attempt. `portfolio.manage` may revoke it (typed REVOKE): before application nothing changes; an applied
 * change is reverted through the same allocation path — this changes a LIVE account's allocation.
 */
@Component({
  selector: 'app-pi-application',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PiLiveBannerComponent,
    PiStateComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scale {
        position: relative;
        display: block;
        height: 10px;
        min-width: 120px;
        border-radius: 5px;
        background: var(--rk-surface-sunken);
      }
      .scale .seg {
        position: absolute;
        top: 3px;
        height: 4px;
        border-radius: 2px;
        background: var(--rk-series-1, var(--accent));
        opacity: 0.55;
      }
      .scale .dot {
        position: absolute;
        top: 0;
        width: 10px;
        height: 10px;
        margin-left: -5px;
        border-radius: 50%;
        border: 2px solid var(--rk-surface);
      }
      .scale .dot.from {
        background: var(--text-secondary);
      }
      .scale .dot.to {
        background: var(--rk-series-1, var(--accent));
      }
      .scale .dot.bad {
        background: var(--rk-tone-bad, var(--loss));
      }
      .scale .one {
        position: absolute;
        top: -2px;
        bottom: -2px;
        right: 0;
        width: 2px;
        background: var(--text-secondary);
      }
      .flag {
        display: block;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--rk-tone-bad, var(--loss));
      }
      .attempts {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .attempts > li {
        border-top: 1px solid var(--rk-hairline);
      }
      .attempts > li:first-child {
        border-top: 0;
      }
      .attempts summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
        padding: 8px 14px;
        cursor: pointer;
        font-size: 12.5px;
      }
      .attempts .body {
        padding: 0 14px 10px 28px;
        font-size: 12.5px;
      }
      .verdict {
        margin: 0 0 8px;
        font-size: 13px;
      }
      .rail-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12.5px;
      }
      .hints {
        margin: 0;
        padding-left: 1.1rem;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      pre.raw {
        max-height: 260px;
        overflow: auto;
        font-size: 11.5px;
        background: var(--rk-surface-sunken);
        padding: 8px;
        border-radius: 6px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    @if (id === null) {
      <rk-state
        status="notFound"
        title="Hidden from you or does not exist"
        [message]="'“' + raw + '” is not an application id.'"
        data-testid="pi-app-bad-id"
      >
        <a class="btn btn-sm" routerLink="/portfolio-intelligence/applications">All applications</a>
      </rk-state>
    } @else {
      <rk-page-shell
        [title]="title()"
        [eyebrow]="eyebrow()"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="This change"
        [asOf]="readAt()"
        source="engine application record"
        [rail]="!!app()"
        railLabel="Related records and provenance"
        testId="pi-app-page"
      >
        <ng-container rkStatus>
          @if (app(); as a) {
            <rk-chip [state]="statusState(a.status)" data-testid="pi-app-status" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          @if (app() && canManage && revocable()) {
            <button
              type="button"
              class="btn btn-sm btn-destructive"
              (click)="openRevoke()"
              data-testid="pi-app-revoke"
            >
              Revoke…
            </button>
          }
        </ng-container>
        <div rkNotice>
          @if (notice(); as n) {
            <p
              class="notice"
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="pi-app-notice"
            >
              <span>{{ n.text }}</span>
            </p>
          }
          @if (app(); as a) {
            @if (a.status === 'Applied') {
              <app-pi-live-banner
                [label]="'Live account #' + a.tradingAccountId + ': change IN EFFECT'"
                data-testid="pi-app-live"
              >
                This change is IN EFFECT on the account’s allocation since
                {{ utc(a.appliedAtUtc) }}. It never places or closes an order.
                @if (canManage && revocable()) {
                  <button
                    liveAction
                    type="button"
                    class="btn btn-sm btn-destructive"
                    (click)="openRevoke()"
                    data-testid="pi-app-revoke-banner"
                  >
                    Revoke…
                  </button>
                }
              </app-pi-live-banner>
            } @else {
              <p class="notice notice--warn" role="note" data-testid="pi-app-live">
                <span
                  ><strong>Live account #{{ a.tradingAccountId }}:</strong> this application changes
                  (or changed) the account’s allocation multipliers; it is not in effect now ({{
                    a.status
                  }}). It never places or closes an order.</span
                >
              </p>
            }
            @if (refusal(); as rf) {
              <p class="notice notice--bad" role="alert" data-testid="pi-app-refusal">
                <span>
                  <strong>Refused:</strong>
                  {{ rf.text }}
                </span>
              </p>
            }
          }
        </div>

        <app-pi-state
          [state]="na(state())"
          shape="facts"
          unavailableTestId="pi-app-unavailable"
          emptyText="The engine returned nothing for this application."
          (retry)="load()"
        >
          <a routerLink="/portfolio-intelligence/applications">All applications</a>
        </app-pi-state>

        @if (app(); as a) {
          <div class="pi-stack" data-testid="pi-app-summary">
            <rk-section
              title="Allocation multipliers"
              [count]="changes().length"
              countNoun="members"
              hint="Each member's lot multiplier from → target on a fixed 0–1 scale (1.0 = its full baseline weight). Never above 1.0: a value outside [0, 1] is flagged, never clamped."
              [flush]="changes().length > 0"
            >
              @if (changes().length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Member multipliers table"
                >
                  <table class="rk-table" data-testid="pi-app-members">
                    <caption class="sr-only"> Each member's lot multiplier from → target </caption>
                    <thead>
                      <tr>
                        <th scope="col">Member</th>
                        <th scope="col" class="num">From</th>
                        <th scope="col" class="num">Target</th>
                        <th scope="col">On the 0–1 scale</th>
                        <th scope="col">Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (c of changes(); track c.strategyId) {
                        @let f = bar(c.from);
                        @let t = bar(c.to);
                        <tr [attr.data-testid]="'pi-app-member-' + c.strategyId">
                          <th scope="row">
                            @if (strategy(c.strategyId); as link) {
                              <a [routerLink]="link">{{ c.memberKey }}</a>
                            } @else {
                              {{ c.memberKey }}
                            }
                            <span class="small muted">strategy #{{ c.strategyId }}</span>
                          </th>
                          <td class="num">{{ mult(c.from) }}</td>
                          <td class="num" [class.bad]="c.outOfRange">
                            {{ mult(c.to) }}
                            @if (c.outOfRange) {
                              <span class="flag"
                                >outside [0, 1]: an engine invariant is broken</span
                              >
                            }
                          </td>
                          <td>
                            @if (f || t) {
                              <span
                                class="scale"
                                role="img"
                                [attr.aria-label]="
                                  'from ' +
                                  mult(c.from) +
                                  ' to ' +
                                  mult(c.to) +
                                  ' on a scale of 0 to 1'
                                "
                              >
                                @if (f && t) {
                                  <span
                                    class="seg"
                                    [style.left.%]="min(f.width, t.width)"
                                    [style.width.%]="abs(f.width - t.width)"
                                  ></span>
                                }
                                @if (f) {
                                  <span class="dot from" [style.left.%]="f.width"></span>
                                }
                                @if (t) {
                                  <span
                                    class="dot to"
                                    [class.bad]="t.outOfRange"
                                    [style.left.%]="t.width"
                                  ></span>
                                }
                                <span class="one" aria-hidden="true"></span>
                              </span>
                            }
                          </td>
                          <td>
                            <rk-chip
                              [tone]="
                                c.direction === 'raise'
                                  ? 'warn'
                                  : c.direction === 'reduce'
                                    ? 'info'
                                    : 'neutral'
                              "
                              [label]="c.direction"
                              size="sm"
                            />
                            @if (c.to === 0) {
                              <div class="small muted">zero target: entries refused</div>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <rk-state status="empty" [compact]="true" title="No member change recorded." />
              }
            </rk-section>

            <div class="pi-pair">
              <rk-section
                title="Eligibility"
                [count]="eligibility().rules.length"
                countNoun="rules"
                [hint]="
                  eligibility().eligible === null
                    ? 'The eligibility the engine stored when the change was proposed.'
                    : eligibility().eligible
                      ? 'Eligible when proposed: every rule held.'
                      : 'Not eligible when proposed.'
                "
                [flush]="eligibility().rules.length > 0"
              >
                @if (eligibility().rules.length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Eligibility table"
                  >
                    <table class="rk-table" data-testid="pi-app-eligibility">
                      <caption class="sr-only">Eligibility rules</caption>
                      <thead>
                        <tr>
                          <th scope="col">Rule</th>
                          <th scope="col">Detail</th>
                          <th scope="col">State</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (r of eligibility().rules; track r.key) {
                          <tr>
                            <th scope="row">{{ r.statement || r.key }}</th>
                            <td class="small muted">{{ r.detail || '—' }}</td>
                            <td><rk-chip [state]="met(r.met)" size="sm" /></td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <rk-state status="empty" [compact]="true" title="No eligibility rule recorded." />
                }
              </rk-section>

              <rk-section
                title="Rechecks at apply time"
                [count]="rechecks().items.length"
                countNoun="rechecks"
                hint="Every recheck re-read when the change was applied, in order, with the failure-behaviour response (FR-P22)."
                [tone]="rechecks().passed === false ? 'warn' : null"
                testId="pi-app-rechecks"
              >
                @if (rechecks(); as rv) {
                  @if (rv.items.length) {
                    <p class="verdict" [class.bad]="rv.passed === false">
                      {{
                        rv.passed === null
                          ? 'Not checked yet.'
                          : rv.passed
                            ? 'Every recheck passed.'
                            : 'Refused by ' +
                              (rv.failure ?? 'a recheck') +
                              (rv.reason ? ': ' + rv.reason : '')
                      }}
                    </p>
                    @if (rv.response) {
                      <p class="small" data-testid="pi-app-response">
                        Defined response (FR-P22): {{ rv.response }}
                      </p>
                    }
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      aria-label="Rechecks table"
                    >
                      <table class="rk-table">
                        <caption class="sr-only">Rechecks at apply time, in order</caption>
                        <thead>
                          <tr>
                            <th scope="col">Recheck</th>
                            <th scope="col">Detail</th>
                            <th scope="col">State</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (i of rv.items; track i.key) {
                            <tr [attr.data-testid]="'pi-app-recheck-' + i.key">
                              <th scope="row">{{ i.statement || i.key }}</th>
                              <td class="small muted">
                                {{ i.detail || '—' }}
                                @if (!i.passed && i.failureKind !== 'None') {
                                  <div
                                    >failure kind <code>{{ i.failureKind }}</code></div
                                  >
                                }
                              </td>
                              <td><rk-chip [state]="passed(i.passed)" size="sm" /></td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  } @else {
                    <rk-state
                      status="empty"
                      [compact]="true"
                      title="No recheck recorded yet (the application has not been attempted)."
                    />
                  }
                }
              </rk-section>
            </div>

            @if (recon().facts.length || recon().nested.length) {
              <rk-section
                title="Reconciliation"
                hint="Fills are not undone: the affected strategies' open positions keep their exits and stops."
                testId="pi-app-reconciliation"
              >
                <rk-fact-grid [facts]="reconFacts()" [columns]="3" />
                @if (recon().nested.length) {
                  <details>
                    <summary class="small"
                      >Raw engine record ({{ recon().nested.length }} nested parts)</summary
                    >
                    @for (n of recon().nested; track n.key) {
                      <p class="small"
                        ><code>{{ n.key }}</code></p
                      >
                      <pre class="raw">{{ n.json }}</pre>
                    }
                  </details>
                }
              </rk-section>
            }

            <rk-section
              title="Attempts"
              [count]="attempts().length"
              countNoun="attempts"
              hint="Every append-only attempt in order, with the rechecks it read."
              [flush]="attempts().length > 0"
              testId="pi-app-attempts"
            >
              @if (attempts().length) {
                <ol class="attempts">
                  @for (t of attempts(); track t.id) {
                    <li>
                      <details [attr.data-testid]="'pi-app-attempt-' + t.sequence">
                        <summary>
                          <strong>#{{ t.sequence }}</strong>
                          <span class="muted">{{ utc(t.atUtc) }}</span>
                          <rk-chip [state]="outcomeState(t.outcome)" size="sm" />
                          @if (t.failureKind !== 'None') {
                            <code class="small">{{ t.failureKind }}</code>
                          }
                          <span [attr.data-testid]="'pi-app-attempt-reason-' + t.sequence">{{
                            t.reason
                          }}</span>
                        </summary>
                        <div class="body">
                          <p class="small muted">
                            Worker {{ t.worker }} · allocation version seen
                            {{ t.stateVersionSeen ?? 'not recorded' }}
                          </p>
                          <ol class="plain">
                            @for (i of attemptRechecks(t); track i.key) {
                              <li>
                                <rk-chip [state]="passed(i.passed)" size="sm" />
                                {{ i.statement }}
                                <span class="small muted">{{ i.detail }}</span>
                              </li>
                            } @empty {
                              <li class="small muted">No recheck stored with this attempt.</li>
                            }
                          </ol>
                        </div>
                      </details>
                    </li>
                  }
                </ol>
              } @else {
                <rk-state status="empty" [compact]="true" title="No attempt yet." />
              }
            </rk-section>
          </div>
        }

        <div rkRail>
          @if (app(); as a) {
            <rk-section title="Related records" [level]="3">
              <ul class="rail-list" data-testid="pi-app-related">
                <li>
                  <a [routerLink]="allocation(a.tradingAccountId)"
                    >Account #{{ a.tradingAccountId }} allocation</a
                  >
                </li>
                @if (a.decisionId) {
                  <li
                    ><a [routerLink]="decision(a.decisionId)">Decision #{{ a.decisionId }}</a></li
                  >
                }
                @if (a.revertsApplicationId) {
                  <li>
                    Reverts
                    <a [routerLink]="appRoute(a.revertsApplicationId)"
                      >application #{{ a.revertsApplicationId }}</a
                    >
                  </li>
                }
                @if (a.revertedByApplicationId) {
                  <li>
                    Reverted by
                    <a [routerLink]="appRoute(a.revertedByApplicationId)"
                      >application #{{ a.revertedByApplicationId }}</a
                    >
                  </li>
                }
                @for (c of changes(); track c.strategyId) {
                  @if (strategy(c.strategyId); as link) {
                    <li
                      ><a [routerLink]="link">Strategy #{{ c.strategyId }}</a>
                      <span class="muted">{{ c.memberKey }}</span></li
                    >
                  }
                }
                <li>
                  <a
                    routerLink="/portfolio-intelligence/applications"
                    [queryParams]="{ accountId: a.tradingAccountId }"
                    >Every application of account #{{ a.tradingAccountId }}</a
                  >
                </li>
              </ul>
            </rk-section>
            <rk-section title="What this means" [level]="3">
              <ul class="hints" data-testid="pi-app-hints">
                @for (h of hints(); track h) {
                  <li>{{ h }}</li>
                }
              </ul>
            </rk-section>
            <rk-section title="Provenance" [level]="3">
              <div class="pi-stack" style="gap: 6px">
                <rk-chip kind="fact" key="record version" [label]="a.version" />
                <rk-chip kind="fact" key="trigger" [label]="a.trigger || '—'" />
                <rk-chip
                  kind="fact"
                  key="allocation"
                  [label]="
                    'v' +
                    a.fromStateVersion +
                    ' → ' +
                    (a.toStateVersion === null ? 'not applied' : 'v' + a.toStateVersion)
                  "
                />
              </div>
            </rk-section>
          }
        </div>
      </rk-page-shell>
    }

    <app-rs-reason-dialog
      [open]="revoking()"
      title="Revoke this application?"
      message="Affects a LIVE account: before application nothing changes; an applied change is reverted through the allocation service at the next cycle (open positions keep their exits and stops)."
      confirmLabel="Revoke"
      tone="danger"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="revoke($event)"
      (cancelled)="revoking.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiApplicationPageComponent implements OnInit {
  private readonly api = inject(PiGovernApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly word = REVOKE_WORD;
  readonly utc = utc;
  readonly mult = multiplierText;
  readonly bar = multiplierBar;
  readonly min = Math.min;
  readonly abs = Math.abs;
  readonly statusState = applicationState;
  readonly outcomeState = attemptState;
  readonly na = withUnavailableText;
  readonly strategy = tradingRoute.strategy;
  readonly appRoute = (id: number) => piRoute.application(id) ?? [];
  readonly decision = (id: number) => piRoute.decision(id) ?? [];
  readonly allocation = (id: number) => piAccountRoute(id, 'allocation') ?? [];
  readonly met = (v: boolean): RkState =>
    v ? { tone: 'ok', label: 'Met' } : { tone: 'warn', label: 'Not met' };
  readonly passed = (v: boolean): RkState =>
    v ? { tone: 'ok', label: 'Passed' } : { tone: 'bad', label: 'Failed' };
  readonly readAt = signal<string | null | undefined>(undefined);
  raw = '';
  id: number | null = null;
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioApplication>>(LOADING);
  readonly app = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly attemptsState = signal<PortfolioApplicationAttempt[] | null>(null);
  readonly attempts = computed(() => this.attemptsState() ?? this.app()?.attemptLog ?? []);
  readonly changes = computed(() =>
    memberChanges(this.app()?.fromMembers, this.app()?.targetMembers),
  );
  readonly eligibility = computed(() => eligibilityView(this.app()?.eligibility));
  /** The capacity the claim is against: the row's `capacity` (contract §9), else the stored eligibility verdict's. */
  readonly capacity = computed<number | null>(() => {
    const c = this.app()?.capacity;
    return typeof c === 'number' && Number.isFinite(c) ? c : this.eligibility().capacity;
  });
  readonly rechecks = computed(() => recheckView(this.app()?.rechecks));
  readonly recon = computed(() => docFacts(this.app()?.reconciliation));
  readonly reconFacts = computed<RkFact[]>(() =>
    this.recon().facts.map((f) => ({
      label: f.label,
      value: f.value,
      testId: 'pi-app-rec-' + f.key,
    })),
  );

  readonly title = computed(() => {
    const a = this.app();
    if (!a) return `Application #${this.raw}`;
    return a.kind === 'Revert'
      ? `Application #${a.id} — ${applicationKindText(a)}`
      : `Application #${a.id} — a decision’s change`;
  });
  readonly eyebrow = computed(() => {
    const a = this.app();
    if (!a) return 'Portfolio Intelligence · Govern · Application';
    return `Application · Account #${a.tradingAccountId}${a.decisionId ? ' · Decision #' + a.decisionId : ''} · ${applicationKindText(a)}`;
  });
  readonly trail = computed<RkCrumb[]>(() => {
    const a = this.app();
    const t: RkCrumb[] = [{ label: 'Applications', route: '/portfolio-intelligence/applications' }];
    if (a) {
      t.push({
        kind: 'Account',
        label: `#${a.tradingAccountId}`,
        route: piAccountRoute(a.tradingAccountId, 'allocation') ?? undefined,
      });
      if (a.decisionId)
        t.push({
          kind: 'Decision',
          label: `#${a.decisionId}`,
          route: piRoute.decision(a.decisionId) ?? undefined,
        });
    }
    t.push({ kind: 'Application', label: `#${this.raw}` });
    return t;
  });
  readonly facts = computed<RkFact[]>(() => {
    const a = this.app();
    if (!a) return [];
    const cap = this.capacity();
    const unit = a.claimUnit ? ` (${a.claimUnit})` : '';
    const f: RkFact[] = [
      {
        label: 'Claim before → after',
        value: `${a.claimBefore.toFixed(4)} → ${a.claimAfter.toFixed(4)}`,
        unit: a.claimUnit ?? undefined,
        aside: cap === null ? 'capacity not recorded' : 'of ' + cap.toFixed(4) + ' capacity' + unit,
        hint: 'Σ baseline weight × multiplier against the capacity.',
        testId: 'pi-app-claim',
      },
      {
        label: 'Exposure',
        value: a.increasesExposure ? 'increases exposure' : 'reduces or keeps exposure',
      },
      {
        label: 'Failure',
        value: a.failureKind === 'None' ? 'none' : String(a.failureKind),
        mono: a.failureKind !== 'None',
        testId: 'pi-app-failure',
      },
      { label: 'Trigger', value: a.trigger },
      { label: 'Proposed', value: utc(a.proposedAtUtc) },
      {
        label: 'Expires',
        value: utc(a.expiresAtUtc),
        aside: a.status === 'Proposed' ? 'if not applied by then' : undefined,
      },
      {
        label: 'Applied',
        value: a.appliedAtUtc ? utc(a.appliedAtUtc) : null,
        empty: 'not applied',
      },
      {
        label: 'Revoked',
        value: a.revokedAtUtc ? utc(a.revokedAtUtc) : null,
        aside: a.revokedBy ? 'by ' + a.revokedBy : undefined,
        empty: 'not revoked',
      },
    ];
    if (a.closedAtUtc) f.push({ label: 'Closed', value: utc(a.closedAtUtc) });
    if (a.statusReason && !this.refusal())
      f.push({ label: 'Status reason (engine)', value: a.statusReason, wide: true });
    return f;
  });
  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.app();
    if (!a) return [];
    const ch = this.changes();
    const rv = this.rechecks();
    const cap = this.capacity();
    return [
      {
        label: 'Members changed',
        value: ch.filter((c) => c.direction === 'reduce' || c.direction === 'raise').length,
        unit: `of ${ch.length}`,
        caption: ch.some((c) => c.outOfRange)
          ? 'a target is outside [0, 1]'
          : 'multipliers from → target',
        tone: ch.some((c) => c.outOfRange) ? 'bad' : undefined,
      },
      {
        label: 'Claim after',
        value: a.claimAfter.toFixed(4),
        unit:
          cap === null
            ? (a.claimUnit ?? 'claim')
            : 'of ' + cap.toFixed(4) + (a.claimUnit ? ' ' + a.claimUnit : ''),
        caption: cap === null ? 'capacity not recorded' : claimOfCapacity(a.claimAfter, cap),
      },
      {
        label: 'Rechecks passed',
        value: rv.items.length ? rv.items.filter((i) => i.passed).length : null,
        unit: rv.items.length ? `of ${rv.items.length}` : undefined,
        caption: rv.items.length ? 'at apply time' : 'not attempted yet',
        tone: rv.passed === false ? 'warn' : undefined,
      },
      {
        label: 'Attempts',
        value: a.attempts,
        unit: 'attempts',
        caption: 'append-only, below',
      },
    ];
  });
  readonly hints = computed(() => {
    const a = this.app();
    if (!a) return [];
    const h: string[] = [];
    if (a.status === 'Applied')
      h.push(
        'This change sizes the live account’s next entries now; revoking it queues its revert through the allocation service.',
      );
    else if (a.status === 'Proposed')
      h.push(
        `Not applied yet: every recheck is read again at apply time, and it expires at ${utc(a.expiresAtUtc)}.`,
      );
    else if (a.status === 'Refused') h.push('Refused: nothing was changed on the account.');
    else h.push(`${a.status}: not in effect on the account now.`);
    if (this.changes().some((c) => c.outOfRange))
      h.push(
        'A target multiplier is outside [0, 1]: an engine invariant is broken — it is shown as sent, never clamped.',
      );
    h.push(
      'Open positions keep their exits and stops: a governed change never places or closes an order.',
    );
    return h.slice(0, 3);
  });
  readonly revocable = computed(() =>
    this.app()
      ? canRevoke({ kind: String(this.app()!.kind), status: String(this.app()!.status) })
      : false,
  );
  readonly revoking = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), REVOKE_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), REVOKE_WORD));

  readonly refusal = computed(() =>
    this.app()
      ? applicationRefusal({
          status: String(this.app()!.status),
          failureKind: String(this.app()!.failureKind),
          statusReason: this.app()!.statusReason,
        })
      : null,
  );

  attemptRefusal(t: PortfolioApplicationAttempt) {
    return t.outcome === 'Refused' ? refusalOf(t.reason) : null;
  }

  attemptRechecks(t: PortfolioApplicationAttempt) {
    return recheckView(t.rechecks).items;
  }

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id === null) return;
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('applications').subscribe((t) => {
        if (t.event?.subjectId == null || t.event.subjectId === this.id) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    if (this.id === null) return;
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.application(this.id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the application.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the application.'));
      },
    });
    this.api.attempts(this.id).subscribe({
      next: (r) => this.attemptsState.set(r?.status ? (r.data ?? []) : null),
      error: () => this.attemptsState.set(null),
    });
  }

  /** One idempotency key per opening of the confirmation; a retry of the same confirmation reuses it (contract §13). */
  private revokeKey: string | null = null;
  /** The application's `version` as read when the confirmation opened (`expectedVersion`). */
  private revokeVersion: number | null = null;

  openRevoke(): void {
    this.typed.set('');
    this.error.set(null);
    this.revokeKey = idempotencyKey('console:pi:revoke');
    this.revokeVersion = this.app()?.version ?? null;
    this.revoking.set(true);
  }

  revoke(reason: string): void {
    const a = this.app();
    if (!a || this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.revokeKey ??= idempotencyKey('console:pi:revoke');
    const expectedVersion = this.revokeVersion ?? a.version;
    this.api.revoke(a.id, { reason, idempotencyKey: this.revokeKey, expectedVersion }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.revoking.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Revoked.' });
          this.load(true);
        } else if (isVersionConflict(r?.responseCode)) {
          // Stays in the dialog (kit: keepOpen + error); the page behind re-reads quietly.
          this.error.set(conflictText(r));
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.revoking.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          this.error.set(r?.message || 'The engine refused to revoke the application.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        if (isConflict(e)) {
          this.error.set(conflictText(e));
          this.load(true);
        } else
          this.error.set(writeFailure(e, 'The engine refused to revoke the application.').message);
      },
    });
  }
}
