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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkSectionComponent,
  RkSplitViewComponent,
  money,
  shortSha,
  spaced,
  type RkFact,
} from '@shared/components/research-kit';
import { PiStateComponent } from '../../components/pi-state/pi-state.component';
import { draftOf, rulesDiff } from '../../model/pi-rules';
import { tradingRoute } from '../../model/pi-routes';
import {
  clockLabel,
  cloneDocument,
  isVersionConflict,
  OBJECTIVE_CONFIRM_WORD,
  objectiveDiff,
  objectiveProblems,
  sourceLabel,
  typedBlocked,
  typedWordProblems,
  utc,
} from '../../model/pi-logic';
import {
  PiRulesEditorComponent,
  type RulesNotice,
} from '../../components/pi-rules-editor/pi-rules-editor.component';
import { PiAccountContext } from '../../services/pi-account-context';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiApiService } from '../../services/pi-api.service';
import type {
  AccountObjectiveDocument,
  AccountObjectiveView,
  AccountRuleSetView,
  AccountRulesDto,
  ObjectiveHardConstraints,
} from '../../types/pi.types';

const LEVELS = ['P0', 'P1', 'P2', 'P3'];
const ACTIONS = ['simulate', 'shadow', 'apply'];

/** [key, label, unit] — `$` = the account currency (an amount limit). */
const CONSTRAINT_LABELS: [keyof ObjectiveHardConstraints, string, string][] = [
  ['maxDailyDrawdownPct', 'Max daily drawdown', '%'],
  ['maxTotalDrawdownPct', 'Max total drawdown', '%'],
  ['maxRiskPerTradePct', 'Max risk per trade', '%'],
  ['maxOpenPositions', 'Max open positions', 'positions'],
  ['maxDailyTrades', 'Max daily trades', 'trades'],
  ['maxLotSizePerTrade', 'Max lots per trade', 'lots'],
  ['maxSymbolExposurePct', 'Max symbol exposure', '%'],
  ['maxTotalExposurePct', 'Max total exposure', '%'],
  ['minMarginLevelPct', 'Min margin level', '%'],
  ['maxAbsoluteDailyLoss', 'Max absolute daily loss', '$'],
  ['minEquityFloor', 'Min equity floor', '$'],
];

const LEVEL_LABEL: Record<string, string> = {
  P0: 'P0 — observe only',
  P1: 'P1 — simulate',
  P2: 'P2 — shadow',
  P3: 'P3 — may apply to the live account',
};

/**
 * The account's objective (FR-P01): the version in force (the derived default until a version is stored — objectives
 * are derived, never asked for), every stored version, and the account's rule set with its history (a missing rule makes
 * a compliance claim incomplete — FR-P11). A person holding `portfolio.manage` may write the next objective version:
 * optional, validated in place by the engine's own rules (mirrored), shown as a diff, confirmed with a reason AND the
 * typed word; a stale version (`-409`) reloads, a `-202-approval` is pending, never a failure. The same person may write
 * the next RULE-SET version (`PUT accounts/{id}/rules`, `app-pi-rules-editor`) on the same terms.
 */
@Component({
  selector: 'app-pi-objective',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    PiRulesEditorComponent,
    PiStateComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkSectionComponent,
    RkSplitViewComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .k {
        margin: 12px 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .k:first-child {
        margin-top: 0;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
        font-size: 12.5px;
      }
      .note {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .edit-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        margin-top: 12px;
      }
      .form {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
        gap: 8px 10px;
      }
      .form label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .form .full {
        grid-column: 1 / -1;
      }
      .form fieldset {
        border: 1px solid var(--rk-hairline);
        border-radius: 8px;
        padding: 6px 8px;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 10px;
      }
      .form fieldset label {
        flex-direction: row;
        align-items: center;
        gap: 4px;
        color: var(--text-primary);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 10px;
      }
      .history-wrap {
        max-height: 420px;
      }
    `,
  ],
  template: `
    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="pi-objective-notice"
      >
        <span>{{ n.text }}</span>
        <button
          type="button"
          class="btn btn-sm"
          (click)="notice.set(null)"
          aria-label="Dismiss message"
        >
          ×
        </button>
      </p>
    }

    <rk-split-view
      [open]="draft() !== null"
      title="New objective version"
      eyebrow="Objective · optional edit"
      testId="pi-objective-drawer"
      (closed)="draft.set(null)"
    >
      <div class="pi-stack">
        <div class="pi-pair">
          <rk-section
            title="Objective in force"
            [level]="3"
            hint="What this account is trying to achieve and its hard limits. Derived from the risk profile until a person writes a version — the module never waits for one."
            testId="pi-objective-section"
          >
            <ng-container rkTitleAfter>
              @if (objective().data; as o) {
                <rk-chip
                  [tone]="o.persisted ? 'info' : 'neutral'"
                  [label]="o.persisted ? 'v' + o.version : 'derived · v0'"
                  size="sm"
                />
                <rk-chip tone="neutral" [label]="sourceLabel(o.source)" size="sm" />
              }
            </ng-container>
            <app-refresh-button rkToolbar [refreshing]="loading()" (refresh)="load()" />
            <app-pi-state
              [state]="objective()"
              shape="facts"
              loadingLabel="Loading the objective…"
              (retry)="load()"
            />
            @if (objective().data; as o) {
              <div data-testid="pi-objective-current">
                <p class="k">Purpose and scope</p>
                <rk-fact-grid [facts]="purposeFacts(o)" [columns]="2" />
                <div class="chips" data-testid="pi-objective-scope">
                  <span class="muted small">Scope:</span>
                  @if (o.document.scope.allBoundMembers) {
                    <span>every bound member</span>
                  } @else {
                    @for (sid of o.document.scope.strategyIds; track sid) {
                      <a [routerLink]="strategyRoute(sid)">Strategy #{{ sid }}</a>
                    } @empty {
                      <span class="muted">no strategy</span>
                    }
                  }
                  @if (o.document.scope.symbols.length) {
                    <span class="muted small">· symbols</span>
                    {{ o.document.scope.symbols.join(', ') }}
                  }
                  @if (o.document.scope.currencies.length) {
                    <span class="muted small">· currencies</span>
                    {{ o.document.scope.currencies.join(', ') }}
                  }
                </div>
                <p class="k">Evaluation</p>
                <rk-fact-grid [facts]="evaluationFacts(o)" [columns]="3" />
                <p class="k">Change allowance</p>
                <rk-fact-grid [facts]="allowanceFacts(o)" [columns]="2" />
                <p class="k">Hard constraints</p>
                <div data-testid="pi-objective-constraints">
                  <rk-fact-grid [facts]="constraintFacts(o)" [columns]="3" />
                  <p class="note">
                    The account's existing risk limits, from risk profile
                    @if (riskProfileRoute(o); as rp) {
                      <a [routerLink]="rp">{{
                        o.document.hardConstraints.riskProfileName ??
                          '#' + o.document.hardConstraints.riskProfileId
                      }}</a>.
                    } @else {
                      {{ o.document.hardConstraints.riskProfileName ?? 'none' }}.
                    }
                    “No limit” means the profile sets none (≥ 100 % is no limit).
                  </p>
                </div>
                <p class="k">Failure behaviour</p>
                <rk-fact-grid [facts]="failureFacts(o)" [columns]="3" />
              </div>

              @if (canManage) {
                <div class="edit-row">
                  <button
                    type="button"
                    class="btn btn-sm"
                    (click)="startEdit(o)"
                    [disabled]="draft() !== null"
                    data-testid="pi-objective-edit"
                  >
                    Write a new version (optional)…
                  </button>
                  <span class="muted small">
                    Affects every future simulation, comparison and decision for this live account.
                  </span>
                </div>
              }
            }
          </rk-section>

          <rk-section
            title="Account rule set"
            [level]="3"
            hint="The account's own rules (loss limits, trading windows, weekend holding) on its clock. A missing rule makes a compliance claim incomplete — a null rule is “not declared”, never “no limit”."
            testId="pi-rules-section"
          >
            <ng-container rkTitleAfter>
              @if (rules().data; as r) {
                <rk-chip
                  [tone]="r.current.persisted ? 'info' : 'neutral'"
                  [label]="r.current.persisted ? 'v' + r.current.version : 'derived · v0'"
                  size="sm"
                />
              }
            </ng-container>
            <app-pi-state
              [state]="rules()"
              shape="facts"
              loadingLabel="Loading the rule set…"
              (retry)="load()"
            />
            @if (rules().data; as r) {
              <div data-testid="pi-rules-current">
                <rk-fact-grid [facts]="ruleFacts(r)" [columns]="2" />
              </div>
              @if (r.current.rules.undeclaredRules.length) {
                <p class="notice notice--warn" role="status" data-testid="pi-rules-undeclared">
                  Undeclared: {{ r.current.rules.undeclaredRules.join(', ') }} — a compliance claim
                  that depends on them is incomplete (FR-P11). A null rule is “not declared”, never
                  “no limit”.
                </p>
              }
              @for (n of r.current.rules.notes; track $index) {
                <p class="note">{{ n }}</p>
              }
              @if (canManage && accountId() !== null) {
                <app-pi-rules-editor
                  [accountId]="accountId()!"
                  [current]="r.current"
                  (done)="rulesDone($event)"
                />
              }
            }
          </rk-section>
        </div>

        <rk-section
          title="History"
          [level]="3"
          hint="Every stored objective and rule-set version, newest first, each with what it changed against the version before it. Times in UTC."
          testId="pi-objective-history-section"
        >
          <p class="k">Objective versions</p>
          <app-pi-state
            [state]="history()"
            shape="table"
            [count]="3"
            emptyText="No version stored yet: the derived default above is in force (the timeline worker stores version 1)."
            (retry)="load()"
          />
          @if (history().data; as rows) {
            @if (rows.length) {
              <div
                class="rk-table-wrap history-wrap"
                tabindex="0"
                role="region"
                aria-label="Objective versions table"
              >
                <table class="rk-table" data-testid="pi-objective-history">
                  <caption class="sr-only">
                    Objective versions, newest first · times in UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Source</th>
                      <th scope="col">In force (UTC)</th>
                      <th scope="col">By</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Changed vs previous</th>
                      <th scope="col">Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (v of rows; track v.id; let i = $index) {
                      <tr>
                        <td>v{{ v.version }}</td>
                        <td>{{ sourceLabel(v.source) }}</td>
                        <td>
                          {{ utc(v.effectiveFromUtc) }} →
                          {{ v.supersededAtUtc ? utc(v.supersededAtUtc) : 'now' }}
                        </td>
                        <td
                          ><code>{{ v.changedBy }}</code></td
                        >
                        <td>{{ v.changeReason ?? '—' }}</td>
                        <td>
                          @if (rows[i + 1]; as prev) {
                            <details>
                              <summary>{{ diffOf(prev, v).length }} field(s)</summary>
                              <ul class="diff-list">
                                @for (c of diffOf(prev, v); track c.path) {
                                  <li
                                    ><code>{{ c.path }}</code
                                    >: {{ c.before }} → {{ c.after }}</li
                                  >
                                }
                              </ul>
                            </details>
                          } @else {
                            <span class="muted">first version</span>
                          }
                        </td>
                        <td>
                          <rk-chip
                            kind="fact"
                            [label]="sha(v.documentHash)"
                            [mono]="true"
                            size="sm"
                            [hint]="v.documentHash"
                          />
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }

          <p class="k">Rule-set versions</p>
          @if (rules().data; as r) {
            @if (r.history.length) {
              <div
                class="rk-table-wrap history-wrap"
                tabindex="0"
                role="region"
                aria-label="Rule-set versions table"
              >
                <table class="rk-table" data-testid="pi-rules-history">
                  <caption class="sr-only">
                    Stored rule-set versions, newest first · times in UTC
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Source</th>
                      <th scope="col">Clock</th>
                      <th scope="col">In force (UTC)</th>
                      <th scope="col">Changed vs previous</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (h of r.history; track h.id; let i = $index) {
                      <tr>
                        <td>v{{ h.version }}</td>
                        <td>
                          {{ sourceLabel(h.source) }}{{ h.sourceRef ? ' · ' + h.sourceRef : '' }}
                        </td>
                        <td>{{ h.clockZoneId }}</td>
                        <td>
                          {{ utc(h.effectiveFromUtc) }} →
                          {{ h.supersededAtUtc ? utc(h.supersededAtUtc) : 'now' }}
                        </td>
                        <td [attr.data-testid]="'pi-rules-history-diff-' + h.version">
                          @if (r.history[i + 1]; as prev) {
                            <details>
                              <summary>{{ rulesDiffOf(prev, h).length }} rule(s)</summary>
                              <ul class="diff-list">
                                @for (c of rulesDiffOf(prev, h); track c.path) {
                                  <li
                                    ><code>{{ c.path }}</code
                                    >: {{ c.before }} → {{ c.after }}</li
                                  >
                                }
                              </ul>
                            </details>
                          } @else {
                            <span class="muted">first version</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="note">No rule-set version stored yet: the derived rules above apply.</p>
            }
          }
        </rk-section>
      </div>

      <div rkDetail>
        @if (draft(); as d) {
          <form (submit)="$event.preventDefault(); review()" data-testid="pi-objective-form">
            <p class="note" style="margin: 0 0 10px">
              Optional: the module never waits for it, and the derived default applies until a
              person changes it. Writing affects every future decision for this live account.
            </p>
            <div class="form">
              <label class="full">
                Purpose
                <input
                  class="input"
                  name="purpose"
                  maxlength="600"
                  [ngModel]="d.purpose"
                  (ngModelChange)="patch({ purpose: $event })"
                  data-testid="pi-objective-f-purpose"
                />
              </label>
              <label>
                Primary measure
                <input
                  class="input"
                  name="measure"
                  [ngModel]="d.evaluation.primaryMeasure"
                  (ngModelChange)="patchEval({ primaryMeasure: $event })"
                />
              </label>
              <label>
                Horizon (trading days)
                <input
                  class="input"
                  type="number"
                  name="horizon"
                  [ngModel]="d.evaluation.horizonTradingDays"
                  (ngModelChange)="patchEval({ horizonTradingDays: num($event) })"
                  data-testid="pi-objective-f-horizon"
                />
              </label>
              <label>
                Minimum worthwhile change (% of equity)
                <input
                  class="input"
                  type="number"
                  step="0.1"
                  name="mwc"
                  [ngModel]="d.evaluation.minimumWorthwhileChangePctOfEquity"
                  (ngModelChange)="patchEval({ minimumWorthwhileChangePctOfEquity: num($event) })"
                  data-testid="pi-objective-f-mwc"
                />
              </label>
              <label>
                Acceptable uncertainty (0–1)
                <input
                  class="input"
                  type="number"
                  step="0.01"
                  name="unc"
                  [ngModel]="d.evaluation.acceptableUncertainty"
                  (ngModelChange)="patchEval({ acceptableUncertainty: num($event) })"
                />
              </label>
              <label>
                Max changes per horizon
                <input
                  class="input"
                  type="number"
                  name="changes"
                  [ngModel]="d.changeAllowance.maxChangesPerHorizon"
                  (ngModelChange)="patchAllow({ maxChangesPerHorizon: num($event) })"
                />
              </label>
              <label>
                Max turnover per change (%)
                <input
                  class="input"
                  type="number"
                  name="turnover"
                  [ngModel]="d.changeAllowance.maxTurnoverPctPerChange"
                  (ngModelChange)="patchAllow({ maxTurnoverPctPerChange: num($event) })"
                />
              </label>
              <label>
                Level ceiling
                <select
                  class="input"
                  name="level"
                  [ngModel]="d.changeAllowance.maxLevel"
                  (ngModelChange)="patchAllow({ maxLevel: $event })"
                  data-testid="pi-objective-f-level"
                >
                  @for (l of levels; track l) {
                    <option [value]="l">{{ levelLabel(l) }}</option>
                  }
                </select>
              </label>
              <fieldset class="full">
                <legend class="small">Eligible actions</legend>
                @for (a of actions; track a) {
                  <label>
                    <input
                      type="checkbox"
                      [checked]="d.changeAllowance.eligibleActions.includes(a)"
                      (change)="toggleAction(a)"
                    />
                    {{ a }}
                  </label>
                }
              </fieldset>
            </div>
            @for (p of draftProblems(); track p) {
              <p class="bad small" data-testid="pi-objective-problem">{{ p }}</p>
            }
            <div class="actions">
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                [disabled]="draftProblems().length > 0 || !changes().length"
                data-testid="pi-objective-review"
              >
                Review change…
              </button>
              <button type="button" class="btn btn-sm" (click)="draft.set(null)">Cancel</button>
              @if (!changes().length) {
                <span class="muted small">Nothing changed yet.</span>
              } @else {
                <span class="muted small">{{ changes().length }} field(s) changed.</span>
              }
            </div>
          </form>
        }
      </div>
    </rk-split-view>

    <app-rs-reason-dialog
      [open]="reviewing()"
      title="Write a new objective version?"
      message="Every simulation, comparison and decision for this live account from now on carries the new version. The previous version is kept."
      confirmLabel="Write version"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="saving()"
      [error]="saveError()"
      (confirmed)="save($event)"
      (cancelled)="reviewing.set(false)"
    >
      <ul class="diff-list" data-testid="pi-objective-diff">
        @for (c of changes(); track c.path) {
          <li
            ><code>{{ c.path }}</code
            >: {{ c.before }} → {{ c.after }}</li
          >
        }
      </ul>
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiObjectivePageComponent implements OnInit {
  private readonly api = inject(PiApiService);
  private readonly ctx = inject(PiAccountContext);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly accountId = computed(() => this.ctx.accountId());
  readonly constraints = CONSTRAINT_LABELS;
  readonly levels = LEVELS;
  readonly actions = ACTIONS;
  readonly confirmWord = OBJECTIVE_CONFIRM_WORD;
  readonly utc = utc;
  readonly sourceLabel = sourceLabel;
  readonly clockLabel = clockLabel;

  readonly objective = signal<PanelState<AccountObjectiveView>>(LOADING);
  readonly history = signal<PanelState<AccountObjectiveView[]>>(LOADING);
  readonly rules = signal<PanelState<AccountRulesDto>>(LOADING);
  readonly loading = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly draft = signal<AccountObjectiveDocument | null>(null);
  private base: AccountObjectiveView | null = null;
  readonly reviewing = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly typed = signal('');

  readonly draftProblems = computed(() => objectiveProblems(this.draft()));
  readonly changes = computed(() => {
    const d = this.draft();
    return d && this.base ? objectiveDiff(this.base.document, d) : [];
  });
  readonly confirmProblems = computed(() => [
    ...this.draftProblems(),
    ...typedWordProblems(this.typed(), this.confirmWord),
  ]);
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), this.confirmWord));

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('objective').subscribe((t) => {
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

  load(quiet = false): void {
    const id = this.ctx.accountId();
    if (id === null) return;
    this.loading.set(true);
    let pending = 3;
    const done = () => {
      if (--pending === 0) this.loading.set(false);
    };
    if (!quiet || this.objective().status !== 'ready') this.objective.set(LOADING);
    this.api.objective(id).subscribe({
      next: (r) => {
        this.objective.set(envelopeState(r, 'The engine refused the objective.'));
        done();
      },
      error: (e) => {
        this.objective.set(failureState(e, 'Could not load the objective.'));
        done();
      },
    });
    this.api.objectiveHistory(id).subscribe({
      next: (r) => {
        this.history.set(envelopeState(r, 'The engine refused the objective history.'));
        done();
      },
      error: (e) => {
        this.history.set(failureState(e, 'Could not load the objective history.'));
        done();
      },
    });
    this.api.rules(id).subscribe({
      next: (r) => {
        this.rules.set(envelopeState(r, 'The engine refused the rule set.'));
        done();
      },
      error: (e) => {
        this.rules.set(failureState(e, 'Could not load the rule set.'));
        done();
      },
    });
  }

  /** The rule-set editor wrote, sent for approval or met a stale version: show its notice and re-read. */
  rulesDone(n: RulesNotice): void {
    this.notice.set(n);
    this.load(n.tone === 'ok');
  }

  /**
   * A hard constraint with its unit (amount limits in the objective's `currency`, contract §7 — the account context's for
   * an older engine); null = the profile sets no limit.
   */
  constraint(o: AccountObjectiveView, key: keyof ObjectiveHardConstraints, unit: string): string {
    const v = o.document.hardConstraints[key];
    if (v === null || v === undefined) return 'no limit';
    if (unit === '$') return money(v as number, o.currency ?? this.ctx.currency());
    return unit === '%' ? `${v}%` : `${v} ${unit}`;
  }

  levelLabel(l: string): string {
    return LEVEL_LABEL[l] ?? l;
  }

  strategyRoute(id: number) {
    return tradingRoute.strategy(id);
  }

  /** The risk profiles page (it has no per-profile route), when the objective names a profile. */
  riskProfileRoute(o: AccountObjectiveView): string[] | null {
    return o.document.hardConstraints.riskProfileId ? ['/risk-profiles'] : null;
  }

  sha(h: string | null | undefined): string {
    return shortSha(h);
  }

  purposeFacts(o: AccountObjectiveView): RkFact[] {
    return [
      { label: 'Purpose', value: o.document.purpose, wide: true, testId: 'pi-objective-purpose' },
      {
        label: 'Version',
        value: o.persisted ? `v${o.version}` : 'Derived default — not stored yet (version 0)',
        testId: 'pi-objective-version',
      },
      { label: 'Source', value: sourceLabel(o.source) },
      { label: 'In force since', value: utc(o.effectiveFromUtc) },
      {
        label: 'Changed by',
        value: o.changedBy,
        mono: true,
        aside: o.changeReason ? `“${o.changeReason}”` : undefined,
      },
      {
        label: 'Document hash',
        value: shortSha(o.documentHash),
        mono: true,
        hint: o.documentHash,
      },
    ];
  }

  evaluationFacts(o: AccountObjectiveView): RkFact[] {
    const e = o.document.evaluation;
    return [
      { label: 'Primary measure', value: e.primaryMeasure },
      { label: 'Against (incumbent policy)', value: e.incumbentPolicyRef, mono: true },
      { label: 'Horizon', value: e.horizonTradingDays, unit: 'trading days' },
      {
        label: 'Minimum worthwhile change',
        value: e.minimumWorthwhileChangePctOfEquity,
        unit: '% of equity',
      },
      {
        label: 'Acceptable uncertainty',
        value: e.acceptableUncertainty,
        unit: '(0–1)',
        hint: 'The largest uncertainty a decision may carry and still count.',
      },
      { label: 'Clock', value: clockLabel(e.clock) },
    ];
  }

  allowanceFacts(o: AccountObjectiveView): RkFact[] {
    const a = o.document.changeAllowance;
    return [
      { label: 'Changes per horizon', value: a.maxChangesPerHorizon, unit: 'at most' },
      { label: 'Turnover per change', value: a.maxTurnoverPctPerChange, unit: '% at most' },
      {
        label: 'Eligible actions',
        value: a.eligibleActions.length ? a.eligibleActions.join(', ') : null,
        empty: 'none',
      },
      { label: 'Level ceiling', value: this.levelLabel(a.maxLevel) },
    ];
  }

  constraintFacts(o: AccountObjectiveView): RkFact[] {
    return this.constraints.map(([key, label, unit]) => ({
      label,
      value: this.constraint(o, key, unit),
    }));
  }

  failureFacts(o: AccountObjectiveView): RkFact[] {
    const f = o.document.failureBehaviour;
    const row = (label: string, v: string, raw: string): RkFact => ({
      label,
      value: v ? spaced(v) : null,
      hint: `Engine value: ${raw}`,
    });
    return [
      row('Stale evidence', f.onStaleEvidence, f.onStaleEvidence),
      row('Changed binding', f.onChangedBinding, f.onChangedBinding),
      row('Feed failure', f.onFeedFailure, f.onFeedFailure),
      row('External positions', f.onExternalPositions, f.onExternalPositions),
      row('Out of bounds', f.onOutOfBounds, f.onOutOfBounds),
      row('Missing rule', f.onMissingRule, f.onMissingRule),
    ];
  }

  /** The current rule set as facts; a null rule reads "not declared" (never "no limit"). */
  ruleFacts(r: AccountRulesDto): RkFact[] {
    const c = r.current;
    const x = c.rules;
    const ND = 'not declared';
    const daily: string[] = [];
    if (x.maxDailyLossPct !== null) daily.push(`${x.maxDailyLossPct}%`);
    // The rule set's own currency (contract §7), else the account context's (an older engine).
    if (x.maxDailyLossAmount !== null)
      daily.push(money(x.maxDailyLossAmount, c.currency ?? this.ctx.currency()));
    return [
      {
        label: 'Version',
        value: c.persisted ? `v${c.version}` : 'Derived — not stored yet (version 0)',
      },
      {
        label: 'Source',
        value: sourceLabel(c.source),
        aside: c.sourceRef ?? undefined,
      },
      {
        label: 'Account clock',
        value: c.clockZoneId,
        aside: `day resets ${x.dailyReset.localTime} ${x.dailyReset.zoneId} (DST-aware)`,
        wide: true,
      },
      {
        label: 'Trailing / static loss',
        value: x.trailingLoss ? `${x.trailingLoss.pct}% of ${x.trailingLoss.basis}` : null,
        aside: x.trailingLoss ? x.trailingLoss.mode : undefined,
        empty: ND,
      },
      {
        label: 'Max daily loss',
        value: daily.length ? daily.join(' · ') : null,
        aside: daily.length && x.dailyLossReference ? `(${x.dailyLossReference})` : undefined,
        empty: ND,
      },
      {
        label: 'Max total loss',
        value: x.maxTotalLossPct !== null ? `${x.maxTotalLossPct}%` : null,
        empty: ND,
      },
      {
        label: 'Weekend holding',
        value:
          x.weekendHoldingAllowed === null
            ? null
            : x.weekendHoldingAllowed
              ? 'allowed'
              : 'not allowed',
        empty: ND,
      },
      {
        label: 'Trading windows',
        value: x.tradingWindows.length
          ? x.tradingWindows
              .map((w) => `${w.day ?? 'Every day'} ${w.fromLocal}–${w.toLocal}`)
              .join('; ')
          : null,
        empty: ND,
        wide: true,
      },
      { label: 'Document hash', value: shortSha(c.documentHash), mono: true, hint: c.documentHash },
    ];
  }

  rulesDiffOf(prev: AccountRuleSetView, next: AccountRuleSetView) {
    return rulesDiff(prev, draftOf(next));
  }

  diffOf(prev: AccountObjectiveView, next: AccountObjectiveView) {
    return objectiveDiff(prev.document, next.document);
  }

  startEdit(o: AccountObjectiveView): void {
    this.base = o;
    this.draft.set(cloneDocument(o.document));
    this.notice.set(null);
  }

  patch(p: Partial<AccountObjectiveDocument>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  patchEval(p: Partial<AccountObjectiveDocument['evaluation']>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, evaluation: { ...d.evaluation, ...p } });
  }

  patchAllow(p: Partial<AccountObjectiveDocument['changeAllowance']>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, changeAllowance: { ...d.changeAllowance, ...p } });
  }

  toggleAction(a: string): void {
    const d = this.draft();
    if (!d) return;
    const cur = d.changeAllowance.eligibleActions;
    const next = cur.includes(a)
      ? cur.filter((x) => x !== a)
      : ACTIONS.filter((x) => x === a || cur.includes(x));
    this.patchAllow({ eligibleActions: next });
  }

  num(v: unknown): number {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : NaN;
  }

  review(): void {
    if (this.draftProblems().length || !this.changes().length) return;
    this.typed.set('');
    this.saveError.set(null);
    this.reviewing.set(true);
  }

  save(reason: string): void {
    const id = this.ctx.accountId();
    const d = this.draft();
    if (id === null || !d || !this.base || this.confirmProblems().length || this.confirmBlocked())
      return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api
      .updateObjective(id, {
        document: d,
        reason,
        expectedVersion: this.base.persisted ? this.base.version : 0,
      })
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          if (r?.status) {
            this.reviewing.set(false);
            this.draft.set(null);
            this.notice.set({
              tone: 'ok',
              text: `Objective version ${r.data?.version ?? ''} is in force.`,
            });
            this.load(true);
          } else if (r?.responseCode === '-202-approval') {
            this.reviewing.set(false);
            this.draft.set(null);
            this.notice.set({
              tone: 'warn',
              text: r.message || 'Sent for approval: a second person must approve it.',
            });
          } else if (isVersionConflict(r?.responseCode)) {
            this.reviewing.set(false);
            this.draft.set(null);
            this.notice.set({
              tone: 'warn',
              text: `${r?.message ?? 'The objective changed since you read it.'} The current version was reloaded — your edit was not written.`,
            });
            this.load();
          } else {
            this.saveError.set(r?.message || 'The engine refused the objective.');
          }
        },
        error: (e) => {
          this.saving.set(false);
          this.saveError.set(writeFailure(e, 'The engine refused the objective.').message);
        },
      });
  }
}
