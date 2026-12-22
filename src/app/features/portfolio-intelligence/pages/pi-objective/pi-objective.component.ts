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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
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
  AccountRulesDto,
  ObjectiveHardConstraints,
} from '../../types/pi.types';

const LEVELS = ['P0', 'P1', 'P2', 'P3'];
const ACTIONS = ['simulate', 'shadow', 'apply'];

const CONSTRAINT_LABELS: [keyof ObjectiveHardConstraints, string, string][] = [
  ['maxDailyDrawdownPct', 'Max daily drawdown', '%'],
  ['maxTotalDrawdownPct', 'Max total drawdown', '%'],
  ['maxRiskPerTradePct', 'Max risk per trade', '%'],
  ['maxOpenPositions', 'Max open positions', ''],
  ['maxDailyTrades', 'Max daily trades', ''],
  ['maxLotSizePerTrade', 'Max lots per trade', ''],
  ['maxSymbolExposurePct', 'Max symbol exposure', '%'],
  ['maxTotalExposurePct', 'Max total exposure', '%'],
  ['minMarginLevelPct', 'Min margin level', '%'],
  ['maxAbsoluteDailyLoss', 'Max absolute daily loss', ''],
  ['minEquityFloor', 'Min equity floor', ''],
];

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
    PanelStateComponent,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    PiRulesEditorComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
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

    <section class="panel" aria-labelledby="pi-obj-title">
      <div class="panel__head">
        <h2 id="pi-obj-title">Objective in force</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-rs-panel-state [state]="objective()" (retry)="load()" />
      @if (objective().data; as o) {
        <dl class="kv" data-testid="pi-objective-current">
          <dt>Version</dt>
          <dd data-testid="pi-objective-version">
            @if (o.persisted) {
              v{{ o.version }}
            } @else {
              Derived default — not stored yet (version 0)
            }
          </dd>
          <dt>Source</dt>
          <dd>{{ sourceLabel(o.source) }}</dd>
          <dt>In force since</dt>
          <dd>{{ utc(o.effectiveFromUtc) }}</dd>
          <dt>Changed by</dt>
          <dd>
            <code>{{ o.changedBy }}</code>
            @if (o.changeReason) {
              — “{{ o.changeReason }}”
            }
          </dd>
          <dt>Purpose</dt>
          <dd data-testid="pi-objective-purpose">{{ o.document.purpose }}</dd>
          <dt>Scope</dt>
          <dd>
            {{
              o.document.scope.allBoundMembers
                ? 'Every bound member'
                : 'Strategies ' + (o.document.scope.strategyIds.join(', ') || '—')
            }}
            @if (o.document.scope.symbols.length) {
              · symbols {{ o.document.scope.symbols.join(', ') }}
            }
            @if (o.document.scope.currencies.length) {
              · currencies {{ o.document.scope.currencies.join(', ') }}
            }
          </dd>
          <dt>Evaluation</dt>
          <dd>
            {{ o.document.evaluation.primaryMeasure }} vs
            {{ o.document.evaluation.incumbentPolicyRef }} over
            {{ o.document.evaluation.horizonTradingDays }} trading days · minimum worthwhile change
            {{ o.document.evaluation.minimumWorthwhileChangePctOfEquity }}% of equity · acceptable
            uncertainty
            {{ o.document.evaluation.acceptableUncertainty }}
          </dd>
          <dt>Clock</dt>
          <dd>{{ clockLabel(o.document.evaluation.clock) }}</dd>
          <dt>Change allowance</dt>
          <dd>
            ≤ {{ o.document.changeAllowance.maxChangesPerHorizon }} change(s) per horizon, ≤
            {{ o.document.changeAllowance.maxTurnoverPctPerChange }}% turnover each · actions
            {{ o.document.changeAllowance.eligibleActions.join(', ') || 'none' }} · level ceiling
            {{ o.document.changeAllowance.maxLevel }}
          </dd>
        </dl>
        <h3>Hard constraints</h3>
        <p class="muted small">
          The account's existing risk limits (risk profile
          {{ o.document.hardConstraints.riskProfileName ?? '—' }}). “No limit” means the profile
          sets none (≥ 100% is no limit).
        </p>
        <dl class="kv" data-testid="pi-objective-constraints">
          @for (c of constraints; track c[0]) {
            <dt>{{ c[1] }}</dt>
            <dd>{{ constraint(o, c[0], c[2]) }}</dd>
          }
        </dl>
        <h3>Failure behaviour</h3>
        <dl class="kv">
          <dt>Stale evidence</dt>
          <dd>{{ o.document.failureBehaviour.onStaleEvidence }}</dd>
          <dt>Changed binding</dt>
          <dd>{{ o.document.failureBehaviour.onChangedBinding }}</dd>
          <dt>Feed failure</dt>
          <dd>{{ o.document.failureBehaviour.onFeedFailure }}</dd>
          <dt>External positions</dt>
          <dd>{{ o.document.failureBehaviour.onExternalPositions }}</dd>
          <dt>Out of bounds</dt>
          <dd>{{ o.document.failureBehaviour.onOutOfBounds }}</dd>
          <dt>Missing rule</dt>
          <dd>{{ o.document.failureBehaviour.onMissingRule }}</dd>
        </dl>

        @if (canManage) {
          @if (!draft()) {
            <button
              type="button"
              class="btn btn-sm"
              (click)="startEdit(o)"
              data-testid="pi-objective-edit"
            >
              Write a new version (optional)…
            </button>
            <p class="muted small">
              Optional: the module never waits for it, and the derived default applies until a
              person changes it.
            </p>
          } @else {
            @if (draft(); as d) {
              <form
                class="panel"
                (submit)="$event.preventDefault(); review()"
                data-testid="pi-objective-form"
              >
                <h3>New objective version</h3>
                <div class="row">
                  <label class="col" style="flex: 1 1 100%">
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
                  <label class="col">
                    Primary measure
                    <input
                      class="input"
                      name="measure"
                      [ngModel]="d.evaluation.primaryMeasure"
                      (ngModelChange)="patchEval({ primaryMeasure: $event })"
                    />
                  </label>
                  <label class="col">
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
                  <label class="col">
                    Minimum worthwhile change (% of equity)
                    <input
                      class="input"
                      type="number"
                      step="0.1"
                      name="mwc"
                      [ngModel]="d.evaluation.minimumWorthwhileChangePctOfEquity"
                      (ngModelChange)="
                        patchEval({ minimumWorthwhileChangePctOfEquity: num($event) })
                      "
                      data-testid="pi-objective-f-mwc"
                    />
                  </label>
                  <label class="col">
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
                  <label class="col">
                    Max changes per horizon
                    <input
                      class="input"
                      type="number"
                      name="changes"
                      [ngModel]="d.changeAllowance.maxChangesPerHorizon"
                      (ngModelChange)="patchAllow({ maxChangesPerHorizon: num($event) })"
                    />
                  </label>
                  <label class="col">
                    Max turnover per change (%)
                    <input
                      class="input"
                      type="number"
                      name="turnover"
                      [ngModel]="d.changeAllowance.maxTurnoverPctPerChange"
                      (ngModelChange)="patchAllow({ maxTurnoverPctPerChange: num($event) })"
                    />
                  </label>
                  <label class="col">
                    Level ceiling
                    <select
                      name="level"
                      [ngModel]="d.changeAllowance.maxLevel"
                      (ngModelChange)="patchAllow({ maxLevel: $event })"
                      data-testid="pi-objective-f-level"
                    >
                      @for (l of levels; track l) {
                        <option [value]="l">{{ l }}</option>
                      }
                    </select>
                  </label>
                  <fieldset class="col">
                    <legend class="small">Eligible actions</legend>
                    @for (a of actions; track a) {
                      <label style="flex-direction: row; gap: 4px; align-items: center">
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
                <div class="row" style="margin-top: 8px">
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
                  }
                </div>
              </form>
            }
          }
        }
      }
    </section>

    <section class="panel" aria-labelledby="pi-obj-hist">
      <h2 id="pi-obj-hist">Objective versions</h2>
      <app-rs-panel-state
        [state]="history()"
        emptyText="No version stored yet: the derived default above is in force (the timeline worker stores version 1)."
        (retry)="load()"
      />
      @if (history().data; as rows) {
        @if (rows.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-objective-history">
              <caption class="small muted">
                Newest first · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Source</th>
                  <th scope="col">In force</th>
                  <th scope="col">By</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Changed vs previous</th>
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
                    <td>
                      <code>{{ v.changedBy }}</code>
                    </td>
                    <td>{{ v.changeReason ?? '—' }}</td>
                    <td>
                      @if (rows[i + 1]; as prev) {
                        <details>
                          <summary>{{ diffOf(prev, v).length }} field(s)</summary>
                          <ul class="diff-list">
                            @for (c of diffOf(prev, v); track c.path) {
                              <li>
                                <code>{{ c.path }}</code>: {{ c.before }} → {{ c.after }}
                              </li>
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
        }
      }
    </section>

    <section class="panel" aria-labelledby="pi-rules-title">
      <h2 id="pi-rules-title">Account rule set</h2>
      <app-rs-panel-state [state]="rules()" (retry)="load()" />
      @if (rules().data; as r) {
        <dl class="kv" data-testid="pi-rules-current">
          <dt>Version</dt>
          <dd>
            {{
              r.current.persisted ? 'v' + r.current.version : 'Derived — not stored yet (version 0)'
            }}
          </dd>
          <dt>Source</dt>
          <dd>
            {{ sourceLabel(r.current.source)
            }}{{ r.current.sourceRef ? ' · ' + r.current.sourceRef : '' }}
          </dd>
          <dt>Account clock</dt>
          <dd>
            {{ r.current.clockZoneId }} · day resets {{ r.current.rules.dailyReset.localTime }}
            {{ r.current.rules.dailyReset.zoneId }} (DST-aware)
          </dd>
          <dt>Trailing / static loss</dt>
          <dd>
            @if (r.current.rules.trailingLoss; as t) {
              {{ t.pct }}% of {{ t.basis }} ({{ t.mode }})
            } @else {
              <span class="warn">not declared</span>
            }
          </dd>
          <dt>Max daily loss</dt>
          <dd>
            @if (
              r.current.rules.maxDailyLossPct !== null ||
              r.current.rules.maxDailyLossAmount !== null
            ) {
              {{
                r.current.rules.maxDailyLossPct !== null
                  ? r.current.rules.maxDailyLossPct + '%'
                  : ''
              }}
              {{
                r.current.rules.maxDailyLossAmount !== null
                  ? r.current.rules.maxDailyLossAmount
                  : ''
              }}
              {{
                r.current.rules.dailyLossReference
                  ? '(' + r.current.rules.dailyLossReference + ')'
                  : ''
              }}
            } @else {
              <span class="warn">not declared</span>
            }
          </dd>
          <dt>Max total loss</dt>
          <dd>
            @if (r.current.rules.maxTotalLossPct !== null) {
              {{ r.current.rules.maxTotalLossPct }}%
            } @else {
              <span class="warn">not declared</span>
            }
          </dd>
          <dt>Trading windows</dt>
          <dd>
            @for (w of r.current.rules.tradingWindows; track $index) {
              <span>{{ w.day ?? 'Every day' }} {{ w.fromLocal }}–{{ w.toLocal }}; </span>
            } @empty {
              <span class="warn">not declared</span>
            }
          </dd>
          <dt>Weekend holding</dt>
          <dd>
            {{
              r.current.rules.weekendHoldingAllowed === null
                ? 'not declared'
                : r.current.rules.weekendHoldingAllowed
                  ? 'allowed'
                  : 'not allowed'
            }}
          </dd>
        </dl>
        @if (r.current.rules.undeclaredRules.length) {
          <p class="notice notice--warn" role="status" data-testid="pi-rules-undeclared">
            Undeclared: {{ r.current.rules.undeclaredRules.join(', ') }} — a compliance claim that
            depends on them is incomplete (FR-P11). A null rule is “not declared”, never “no limit”.
          </p>
        }
        @for (n of r.current.rules.notes; track $index) {
          <p class="muted small">{{ n }}</p>
        }
        @if (canManage && accountId() !== null) {
          <app-pi-rules-editor
            [accountId]="accountId()!"
            [current]="r.current"
            (done)="rulesDone($event)"
          />
        }
        @if (r.history.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Table — scrolls sideways when narrow"
          >
            <table class="tbl" data-testid="pi-rules-history">
              <caption class="small muted">
                Stored rule-set versions, newest first · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Source</th>
                  <th scope="col">Clock</th>
                  <th scope="col">In force</th>
                </tr>
              </thead>
              <tbody>
                @for (h of r.history; track h.id) {
                  <tr>
                    <td>v{{ h.version }}</td>
                    <td>{{ sourceLabel(h.source) }}</td>
                    <td>{{ h.clockZoneId }}</td>
                    <td>
                      {{ utc(h.effectiveFromUtc) }} →
                      {{ h.supersededAtUtc ? utc(h.supersededAtUtc) : 'now' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted small">No rule-set version stored yet: the derived rules above apply.</p>
        }
      }
    </section>

    <app-rs-reason-dialog
      [open]="reviewing()"
      title="Write a new objective version?"
      message="Every simulation, comparison and decision from now on carries the new version. The previous version is kept."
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
          <li>
            <code>{{ c.path }}</code>: {{ c.before }} → {{ c.after }}
          </li>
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

  constraint(o: AccountObjectiveView, key: keyof ObjectiveHardConstraints, unit: string): string {
    const v = o.document.hardConstraints[key];
    if (v === null || v === undefined) return 'no limit';
    return `${v}${unit}`;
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
