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

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { ThemeService } from '@core/theme/theme.service';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkMiniChartComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  rkStyleChart,
  type RkChartTable,
  type RkFact,
  type RkKpi,
} from '@shared/components/research-kit';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { LOADING, writeFailure } from '@features/research-studio/model/panel-state';

import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { piEnvelope, piFailure, type PiState } from '../../model/pi-availability';
import {
  TIGHTEN_WORD,
  barText,
  barsOf,
  ceilingProblems,
  ceilingSourceText,
} from '../../model/pi-govern';
import {
  barProgress,
  criterionState,
  levelHistoryOption,
  levelLadder,
  tightenDisabledReason,
  tightenOptions,
  withUnavailableText,
} from '../../model/pi-govern-view';
import type { PortfolioAuthorityCeiling } from '../../types/pi-govern.types';
import { typedBlocked, typedWordProblems, utc } from '../../model/pi-logic';
import { calibrationText, criteriaRows } from '../../model/pi-observe';
import { conflictText, isConflict } from '../../model/pi-guard';
import { PiActivityService } from '../../services/pi-activity.service';
import { idempotencyKey } from '../../services/pi-author-api.service';
import { PiGovernApiService, PiObserveApiService } from '../../services/pi-observe-api.service';
import type {
  AuthorityLevel,
  PortfolioAuthority,
  PortfolioAuthorityEvaluation,
} from '../../types/pi-observe.types';

const PAGE = 20;

/**
 * The organisation's portfolio authority (PI-5 §8.3 P2, `GET authority` + `GET authority/evaluations`): the latest RECORDED
 * evaluation, the verdict as it would be computed now (not recorded), every criterion with its measure and bar, the
 * demotion triggers, the calibration and the append-only P2 evaluation history. Granting P2 only enables the Shadow
 * disposition. `portfolio.admin` may TIGHTEN the organisation's own ceiling (`PUT admin/level`, PI-6; never a raise) — it
 * bounds what may be applied to live accounts.
 */
@Component({
  selector: 'app-pi-authority',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    PiStateComponent,
    RefreshButtonComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkMiniChartComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSplitViewComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .ladder {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .rung {
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        padding: 6px 10px;
        background: var(--rk-surface);
        min-width: 0;
      }
      .rung.blocked {
        background: var(--rk-surface-sunken);
        color: var(--text-secondary);
      }
      .rung.earned {
        border-color: var(--accent);
        box-shadow: inset 3px 0 0 var(--accent);
      }
      .rung strong {
        font-size: 15px;
      }
      .rung .m {
        display: block;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .marks {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 4px;
      }
      .status {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin: 0 0 10px;
      }
      .inforce {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px 10px;
        margin: 8px 0;
        font-size: 13px;
      }
      .inforce strong {
        font-size: 20px;
      }
      .tighten {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: flex-end;
        margin-top: 10px;
      }
      .tighten label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .tighten .input {
        height: 28px;
        font-size: 12.5px;
      }
      .why {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .demote {
        list-style: none;
        margin: 6px 0 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      details.src summary {
        cursor: pointer;
        font-size: 12.5px;
      }
      details.src dl {
        display: grid;
        grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
        gap: 4px 12px;
        margin: 6px 0 0;
        font-size: 12.5px;
      }
      details.src dt {
        color: var(--text-secondary);
      }
      details.src dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .drawer-k {
        margin: 12px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Authority"
      eyebrow="Portfolio Intelligence · Govern · organisation"
      lede="The level of authority Portfolio Intelligence has earned here, what the next level needs, and the ceiling in force. Evaluated by the engine on its own — nothing here waits for you."
      [kpis]="kpis()"
      kpiLabel="Evidence for P2"
      [asOf]="authority()?.computedAtUtc ?? readAt()"
      [source]="
        authority()?.computedAtUtc
          ? 'engine verdict, computed now (not recorded) · engine clock'
          : 'engine verdict, computed now (not recorded) · read time'
      "
      testId="pi-au-page"
    >
      <ng-container rkStatus>
        @if (authority(); as a) {
          <rk-chip kind="fact" key="earned" [label]="a.current.earnedLevel" />
          @if (a.current.demoted) {
            <rk-chip tone="bad" label="Demoted" />
          }
        }
      </ng-container>
      <app-refresh-button rkActions [refreshing]="loading()" (refresh)="load()" />
      <div rkNotice>
        @if (notice(); as n) {
          <p
            class="notice"
            [class]="'notice notice--' + n.tone"
            [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
            data-testid="pi-au-notice"
          >
            <span>{{ n.text }}</span>
          </p>
        }
      </div>

      <div class="pi-stack">
        <app-pi-state
          [state]="
            na(
              state(),
              'This engine does not serve the PI-5 authority yet. The view appears here on its own as soon as it does.'
            )
          "
          shape="facts"
          unavailableTestId="pi-au-unavailable"
          loadingLabel="Loading the authority…"
          (retry)="load()"
        />
        @if (authority(); as a) {
          <rk-section
            title="Where authority stands"
            hint="Earned is what the evidence supports; the ceiling in force caps what may be held; the platform maximum caps every organisation."
            testId="pi-au-ladder"
          >
            <ul class="ladder" aria-label="Authority levels P0 to P3">
              @for (r of ladder(); track r.level) {
                <li
                  class="rung"
                  [class.earned]="r.earned"
                  [class.blocked]="r.blocked"
                  [attr.data-testid]="'pi-au-rung-' + r.level"
                >
                  <strong>{{ r.level }}</strong>
                  <span class="m">{{ r.meaning }}</span>
                  <span class="marks">
                    @if (r.earned) {
                      <rk-chip tone="accent" label="Earned now" size="sm" />
                    }
                    @if (r.inForce) {
                      <rk-chip tone="info" label="Ceiling in force" size="sm" />
                    }
                    @if (r.platformMax) {
                      <rk-chip tone="neutral" label="Platform maximum" size="sm" />
                    }
                    @if (r.blocked) {
                      <rk-chip tone="neutral" label="Above the ceiling" size="sm" />
                    }
                  </span>
                </li>
              }
            </ul>
            @if (!ceiling()) {
              <p class="small muted">The ceiling in force is not shown: it could not be read.</p>
            }
          </rk-section>

          <rk-section
            title="Criteria for P2"
            [count]="metCount() + ' of ' + a.current.criteria.length + ' met'"
            countNoun=""
            hint="Every criterion with what the engine measured, its bar and denominator. Granting P2 only enables the Shadow disposition."
            [flush]="true"
            testId="pi-au-current"
          >
            <div class="status" style="padding: 10px 14px 0">
              <rk-chip kind="fact" key="earned now" [label]="a.current.earnedLevel" />
              <rk-chip
                [tone]="a.current.p2Eligible ? 'ok' : 'neutral'"
                [label]="a.current.p2Eligible ? 'P2 eligible' : 'P2 not earned'"
              />
              @if (a.current.demoted) {
                <rk-chip tone="bad" label="demoted" />
              }
              <span class="small muted">computed now, not recorded · {{ a.note }}</span>
            </div>
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Criteria for P2 table"
            >
              <table class="rk-table" data-testid="pi-au-criteria">
                <caption class="sr-only">
                  Every criterion with its measure, bar and denominator
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Criterion</th>
                    <th scope="col">Measured</th>
                    <th scope="col">Bar</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of a.current.criteria; track c.key) {
                    <tr [attr.data-testid]="'pi-au-c-' + c.key">
                      <th scope="row">
                        {{ c.statement }}
                        <code class="small muted">{{ c.key }}</code>
                      </th>
                      <td>
                        {{ c.measured
                        }}{{
                          (c.denominator ?? null) !== null ? ' (n = ' + c.denominator + ')' : ''
                        }}
                      </td>
                      <td>
                        @for (b of bars(c); track b.name) {
                          <div>
                            {{ barText(b, authority()?.currency ?? null) }}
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
            <div style="padding: 10px 14px">
              <rk-fact-grid [facts]="verdictFacts()" [columns]="3" />
              @if (a.current.demotion.length) {
                <p class="drawer-k">Demotion triggers</p>
                <ul class="demote" data-testid="pi-au-demotion">
                  @for (c of a.current.demotion; track c.key) {
                    <li>
                      <rk-chip
                        [tone]="c.met ? 'bad' : 'ok'"
                        [label]="
                          c.statement +
                          ': ' +
                          c.measured +
                          ' (bar ' +
                          c.bar +
                          ')' +
                          (c.met ? ' — fired' : '')
                        "
                        size="sm"
                      />
                    </li>
                  }
                </ul>
              }
              @for (r of a.current.reasons; track $index) {
                <p class="small">{{ r }}</p>
              }
              @if (a.recorded; as rec) {
                <p class="small muted" data-testid="pi-au-recorded">
                  Last recorded {{ utc(rec.evaluatedAtUtc) }}: {{ rec.earnedLevel
                  }}{{ rec.previousLevel ? ' (was ' + rec.previousLevel + ')' : '' }}
                </p>
              } @else {
                <p class="small muted" data-testid="pi-au-recorded">No evaluation recorded yet.</p>
              }
            </div>
          </rk-section>
        }

        <rk-section
          title="P2 evaluation history"
          [count]="historyTotal()"
          countNoun="evaluations"
          hint="Every recorded evaluation, newest first (append-only). Select one for its criteria and reasons."
          [flush]="history().length > 0"
          testId="pi-au-history"
        >
          <app-pi-state
            [state]="historyState()"
            shape="table"
            [count]="3"
            [compact]="true"
            emptyText="No evaluation recorded yet: the engine records one at each P2 evaluation."
            (retry)="loadHistory()"
          />
          @if (history().length) {
            @if (history().length > 1) {
              <div style="padding: 10px 14px 0">
                <rk-mini-chart
                  title="Earned level over evaluations"
                  unit="level P0–P3"
                  [note]="'over the ' + history().length + ' evaluations shown · dates in UTC'"
                  [options]="levelOptions()"
                  [table]="levelTable()"
                  height="140px"
                  testId="pi-au-level-chart"
                />
              </div>
            }
            <rk-split-view
              [open]="selected() !== null"
              [title]="'Evaluation #' + (selected()?.id ?? '')"
              eyebrow="P2 evaluation"
              testId="pi-au-eval-detail"
              (closed)="selected.set(null)"
            >
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="P2 evaluation history table"
              >
                <table class="rk-table">
                  <caption class="sr-only">
                    Recorded evaluations, newest first · times in UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Evaluated (UTC)</th>
                      <th scope="col">Level</th>
                      <th scope="col" class="num">Scored proposals</th>
                      <th scope="col">Calibration</th>
                      <th scope="col" class="num">Quantity violations</th>
                      <th scope="col">Unmet criteria</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of history(); track e.id) {
                      <tr
                        class="rk-row-link"
                        tabindex="0"
                        [class.rk-row-active]="selected()?.id === e.id"
                        [attr.aria-selected]="selected()?.id === e.id"
                        (click)="selected.set(e)"
                        (keydown.enter)="selected.set(e)"
                        [attr.data-testid]="'pi-au-eval-' + e.id"
                      >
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
                        <td class="num">
                          {{ e.scoredProposals }}
                          <span class="small muted">({{ e.nonProspectiveExcluded }} excluded)</span>
                        </td>
                        <td>
                          <rk-chip
                            [tone]="e.calibrationWithinTolerance ? 'ok' : 'warn'"
                            [label]="
                              e.calibrationWithinTolerance
                                ? 'within tolerance'
                                : 'outside tolerance'
                            "
                            size="sm"
                          />
                        </td>
                        <td class="num" [class.bad]="e.quantityViolations > 0">
                          {{ e.quantityViolations }}
                        </td>
                        <td class="small">{{ unmet(e) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <div rkDetail>
                @if (selected(); as e) {
                  <rk-fact-grid [facts]="evalFacts(e)" [columns]="2" />
                  <p class="drawer-k">Criteria</p>
                  <ul class="plain small">
                    @for (c of evalCriteria(e); track c.key) {
                      <li>
                        <rk-chip [state]="criterion(c.met)" size="sm" />
                        {{ c.statement || c.key }}: {{ c.measured }} (bar {{ c.bar }})
                      </li>
                    } @empty {
                      <li class="muted">No criterion recorded.</li>
                    }
                  </ul>
                  <p class="drawer-k">Reasons</p>
                  <ul class="plain small">
                    @for (r of evalReasons(e); track $index) {
                      <li>{{ r }}</li>
                    } @empty {
                      <li class="muted">No reason recorded.</li>
                    }
                  </ul>
                }
              </div>
            </rk-split-view>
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

        @if (canAdmin) {
          <rk-section
            title="Organisation ceiling"
            hint="portfolio.admin · tighten only (never raised here)."
            tone="warn"
            testId="pi-au-ceiling"
          >
            <p class="notice notice--warn" role="note">
              <span
                ><strong>Affects live accounts:</strong> the ceiling bounds the authority every
                account may hold — lowering it below P3 stops further governed changes to live
                allocations. It can only be TIGHTENED here (never raised).</span
              >
            </p>
            @if (ceiling(); as c) {
              <div data-testid="pi-au-in-force">
                <p class="inforce">
                  <span class="small muted">In force</span>
                  <strong data-testid="pi-au-in-force-level">{{ c.ceiling.inForce }}</strong>
                  <span>{{ source(c.ceiling.inForceSource) }}</span>
                  <rk-chip kind="fact" key="Govern" [label]="c.governEnabled ? 'ON' : 'off'" />
                  <span class="small muted">{{ c.governDetail }}</span>
                </p>
                <details class="src">
                  <summary>Where each part of the ceiling comes from</summary>
                  <dl>
                    <dt>Platform</dt>
                    <dd>
                      {{ c.ceiling.platformCeiling }} ·
                      {{ source(c.ceiling.platformCeilingSource) }}
                      <code class="small">{{ c.ceiling.platformCeilingKey }}</code>
                    </dd>
                    <dt>Organisation</dt>
                    <dd>
                      {{ c.ceiling.organisationCeiling }} ·
                      {{ source(c.ceiling.organisationCeilingSource) }} — base
                      {{ c.ceiling.organisationBaseCeiling }} ({{
                        source(c.ceiling.organisationBaseCeilingSource)
                      }}{{ c.ceiling.isHouse ? ', House' : '' }})
                    </dd>
                    <dt>P3 opt-in</dt>
                    <dd>
                      {{ c.ceiling.optIn ? 'yes' : 'no' }} (value {{ c.ceiling.optInValue || '—' }})
                      ·
                      {{ source(c.ceiling.optInSource) }}
                      <code class="small">{{ c.ceiling.optInKey }}</code>
                    </dd>
                    <dt>Your own ceiling</dt>
                    <dd>
                      {{ c.ceiling.ownCeiling }} · {{ source(c.ceiling.ownCeilingSource) }}
                      <code class="small">{{ c.ceiling.ownCeilingKey }}</code>
                    </dd>
                  </dl>
                </details>
                <p class="small muted">{{ c.note }}</p>
              </div>
            } @else {
              <app-pi-state
                [state]="
                  na(
                    ceilingState(),
                    'This engine does not report the ceiling in force: nothing can be tightened here.'
                  )
                "
                shape="facts"
                [count]="3"
                unavailableTestId="pi-au-in-force-unavailable"
                (retry)="loadCeiling()"
              />
            }
            <form
              class="tighten"
              (ngSubmit)="openCeiling()"
              aria-label="Tighten the organisation ceiling"
            >
              <label>
                New ceiling (below the one in force)
                <select
                  class="input"
                  name="level"
                  [(ngModel)]="level"
                  [disabled]="!options().length"
                  data-testid="pi-au-level"
                >
                  @for (l of options(); track l) {
                    <option [value]="l">{{ l }}</option>
                  }
                </select>
              </label>
              <button
                type="submit"
                class="btn btn-sm btn-destructive"
                [disabled]="!options().length"
                data-testid="pi-au-level-open"
              >
                Tighten…
              </button>
              @if (disabledReason(); as why) {
                <span class="why" data-testid="pi-au-level-why">{{ why }}</span>
              }
            </form>
            @for (p of formProblems(); track p) {
              <p class="small bad" role="alert">{{ p }}</p>
            }
          </rk-section>
        }
      </div>
    </rk-page-shell>

    <app-rs-reason-dialog
      [open]="confirming()"
      [title]="'Tighten the organisation ceiling to ' + level + '?'"
      message="This changes what may be applied to LIVE accounts' allocations. It is audited and risk-sensitive; raising it again is not possible here."
      confirmLabel="Tighten"
      tone="danger"
      [max]="500"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="setCeiling($event)"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="word" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiAuthorityPageComponent implements OnInit {
  private readonly api = inject(PiObserveApiService);
  private readonly govern = inject(PiGovernApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  private readonly theme = inject(ThemeService);
  readonly canAdmin = this.auth.hasPermission(Permission.PortfolioAdmin);
  readonly bars = barsOf;
  readonly barText = barText;
  readonly progressOf = barProgress;
  readonly criterion = (met: boolean) => criterionState(met);
  readonly na = withUnavailableText;
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly selected = signal<PortfolioAuthorityEvaluation | null>(null);
  readonly word = TIGHTEN_WORD;
  readonly utc = utc;
  level: AuthorityLevel = 'P1';
  readonly loading = signal(false);
  readonly state = signal<PiState<PortfolioAuthority>>(LOADING);
  readonly authority = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  /** `GET admin/level`: the ceiling IN FORCE with every part's source — the exact basis of the tighten-only check. */
  readonly ceilingState = signal<PiState<PortfolioAuthorityCeiling>>(LOADING);
  readonly ceiling = computed(() =>
    this.ceilingState().status === 'ready' ? this.ceilingState().data : null,
  );
  readonly source = ceilingSourceText;
  /** Only levels strictly below the ceiling in force are offered; unreadable → none (disabled, with the reason). */
  readonly options = computed(() => tightenOptions(this.ceiling()?.ceiling.inForce));
  readonly disabledReason = computed(() =>
    this.ceilingState().status === 'loading'
      ? null
      : tightenDisabledReason(this.ceiling()?.ceiling.inForce),
  );
  readonly ladder = computed(() =>
    levelLadder(
      this.authority()?.current.earnedLevel,
      this.ceiling()?.ceiling.inForce,
      this.authority()?.maxLevel,
    ),
  );
  readonly metCount = computed(
    () => (this.authority()?.current.criteria ?? []).filter((c) => c.met).length,
  );
  readonly historyState = signal<PiState<PagedData<PortfolioAuthorityEvaluation>>>(LOADING);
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
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly confirmProblems = computed(() => typedWordProblems(this.typed(), TIGHTEN_WORD));
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), TIGHTEN_WORD));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('authority').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  calibration(a: PortfolioAuthority): string {
    return calibrationText(a.current.calibration);
  }

  /** The unmet criteria in words (their statements), never bare engine keys. */
  unmet(e: PortfolioAuthorityEvaluation): string {
    const u = criteriaRows(e.criteria).filter((c) => !c.met);
    return u.length ? u.map((c) => c.statement || c.key).join('; ') : 'none';
  }

  evalCriteria(e: PortfolioAuthorityEvaluation) {
    return criteriaRows(e.criteria);
  }

  evalReasons(e: PortfolioAuthorityEvaluation): string[] {
    return Array.isArray(e.reasons) ? e.reasons.map((r) => String(r)) : [];
  }

  evalFacts(e: PortfolioAuthorityEvaluation): RkFact[] {
    return [
      { label: 'Evaluated', value: utc(e.evaluatedAtUtc) },
      {
        label: 'Level',
        value: e.earnedLevel,
        aside: e.previousLevel ? 'was ' + e.previousLevel : undefined,
      },
      { label: 'P2 eligible', value: e.p2Eligible ? 'yes' : 'no' },
      {
        label: 'Scored proposals',
        value: e.scoredProposals,
        aside: `${e.nonProspectiveExcluded} not prospective (excluded)`,
      },
      { label: 'Quantity violations', value: e.quantityViolations },
      { label: 'Criteria version', value: e.criteriaVersion, mono: true },
    ];
  }

  readonly kpis = computed<RkKpi[]>(() => {
    const a = this.authority();
    if (!a) return [];
    const c = a.current;
    const cal = c.calibration;
    return [
      {
        label: 'Criteria met',
        value: this.metCount(),
        unit: `of ${c.criteria.length}`,
        caption: c.p2Eligible ? 'P2 eligible' : 'P2 not earned',
        tone: c.p2Eligible ? 'ok' : 'warn',
      },
      {
        label: 'Scored proposals',
        value: c.scoredProposals,
        unit: 'proposals',
        caption: 'scored prospectively at their horizon',
      },
      {
        label: 'Excluded',
        value: c.nonProspectiveExcluded + c.duplicateProposalsExcluded,
        unit: 'proposals',
        caption: `${c.nonProspectiveExcluded} not prospective · ${c.duplicateProposalsExcluded} repeated (counted once)`,
      },
      {
        label: 'Intervals hit',
        value: cal && cal.predictions ? cal.intervalHits : null,
        unit: cal && cal.predictions ? `of ${cal.predictions}` : undefined,
        caption: cal && cal.predictions ? 'calibration — see below' : 'no scored prediction yet',
      },
      {
        label: 'Platform maximum',
        value: a.maxLevel,
        caption: 'the highest level any organisation may hold',
      },
    ];
  });

  readonly verdictFacts = computed<RkFact[]>(() => {
    const a = this.authority();
    if (!a) return [];
    return [
      {
        label: 'Calibration',
        value: this.calibration(a),
        wide: true,
        testId: 'pi-au-calibration',
      },
      { label: 'Criteria version', value: a.current.version, mono: true },
    ];
  });

  readonly levelOptions = computed(() =>
    rkStyleChart(
      levelHistoryOption(
        this.history().map((e) => ({ at: e.evaluatedAtUtc, level: String(e.earnedLevel) })),
      ),
      this.theme.theme() === 'dark',
    ),
  );
  readonly levelTable = computed<RkChartTable>(() => ({
    columns: ['Evaluated (UTC)', 'Level'],
    rows: this.history().map((e) => [utc(e.evaluatedAtUtc), String(e.earnedLevel)]),
  }));

  go(p: number): void {
    this.page.set(p);
    this.loadHistory();
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.authority().subscribe({
      next: (r) => {
        this.loading.set(false);
        this.readAt.set(new Date().toISOString());
        this.state.set(piEnvelope(r, 'The engine refused the authority.', () => false));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(piFailure(e, 'Could not load the authority.'));
      },
    });
    this.loadHistory();
    this.loadCeiling();
  }

  loadCeiling(): void {
    this.govern.level().subscribe({
      next: (r) => {
        this.ceilingState.set(
          piEnvelope(r, 'The engine refused the ceiling in force.', () => false),
        );
        // Offer the nearest tightening by default (never the level in force, never a raise).
        const opts = this.options();
        if (opts.length && !opts.includes(this.level)) this.level = opts[opts.length - 1];
      },
      error: (e) => this.ceilingState.set(piFailure(e, 'Could not load the ceiling in force.')),
    });
  }

  loadHistory(): void {
    this.api.authorityEvaluations(this.page(), PAGE).subscribe({
      next: (r) =>
        this.historyState.set(
          piEnvelope(r, 'The engine refused the evaluations.', (d) => !d?.data?.length),
        ),
      error: (e) => this.historyState.set(piFailure(e, 'Could not load the evaluations.')),
    });
  }

  /** The confirmation's idempotency key — one per opening, reused by a retry of the same confirmation (contract §13). */
  private ceilingKey: string | null = null;
  /** `ceiling.ownCeiling` as read when the dialog opened — the configuration value's version guard. */
  private expectedOwnCeiling: string | null = null;

  openCeiling(): void {
    // The reason and the typed word are asked in the dialog; here only the tighten-only rule, against the ceiling IN FORCE.
    const p = ceilingProblems(this.ceiling()?.ceiling.inForce, this.level, 'reason', TIGHTEN_WORD);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.error.set(null);
    this.ceilingKey = idempotencyKey('console:pi:admin-level');
    this.expectedOwnCeiling = this.ceiling()?.ceiling.ownCeiling ?? null;
    this.confirming.set(true);
  }

  setCeiling(reason: string): void {
    if (this.confirmProblems().length || this.confirmBlocked()) return;
    this.busy.set(true);
    this.error.set(null);
    this.ceilingKey ??= idempotencyKey('console:pi:admin-level');
    this.govern
      .setCeiling({
        level: this.level,
        reason,
        idempotencyKey: this.ceilingKey,
        ...(this.expectedOwnCeiling ? { expectedOwnCeiling: this.expectedOwnCeiling } : {}),
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (isConflict(r)) {
            // Stale (the ceiling changed since it was read) or the key is in use: stays in the dialog, in words.
            this.error.set(conflictText(r));
          } else if (r?.status) {
            this.confirming.set(false);
            this.notice.set({
              tone: 'ok',
              text: r.message || `The organisation ceiling is now ${r.data ?? this.level}.`,
            });
            this.load(true);
          } else if (r?.responseCode === '-202-approval') {
            this.confirming.set(false);
            this.notice.set({
              tone: 'warn',
              text: r.message || 'Sent for approval: a second person must approve it.',
            });
          } else {
            this.error.set(r?.message || 'The engine refused the ceiling.');
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(
            isConflict(e)
              ? conflictText(e)
              : writeFailure(e, 'The engine refused the ceiling.').message,
          );
        },
      });
  }
}
