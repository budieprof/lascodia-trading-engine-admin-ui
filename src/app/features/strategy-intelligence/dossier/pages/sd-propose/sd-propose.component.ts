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

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  utcStamp,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { SubConfigEditorComponent } from '@features/strategies/components/sub-config-editor/sub-config-editor.component';
import {
  REGIME_GATE_SCHEMA,
  SESSION_FILTER_SCHEMA,
} from '@features/strategies/util/sub-config-schema';

import { SmxIdPickerComponent } from '../../../components/smx-id-picker/smx-id-picker.component';
import { SdEligibilityComponent } from '../../components/sd-eligibility/sd-eligibility.component';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  MAX_PREMISE_LENGTH,
  MIN_PREMISE_LENGTH,
  PREMISE_EVIDENCE,
  PROPOSE_CONFIRM_WORD,
  RI_STOP,
  canProposeFrom,
  checkOutcomeState,
  checksOf,
  emptyRehabilitation,
  excerpt,
  premiseText,
  proposalOutcome,
  rehabState,
  rehabilitationBody,
  rehabilitationProblems,
  reopenOf,
  reviewState,
  subjectLink,
  strategyLabel,
  triggerText,
  withHidden,
  type ProposalOutcome,
  type RehabilitationDraft,
} from '../../model/dossier-logic';
import { DossierApiService } from '../../services/dossier-api.service';
import {
  PREMISE_CHANGES,
  type StrategyRehabilitation,
  type StrategyRetirement,
} from '../../types/dossier.types';

const POSITIVE = /^[1-9]\d*$/;

/**
 * Propose a rehabilitation (`POST rehabilitations`, smx.manage; FR-X17). An eligible proposal creates a NEW strategy — a
 * Draft + Paused candidate whose lineage is the retired one — that the full gate stack then judges. It NEVER reactivates
 * the retired strategy (no such route exists). Fresh eligibility decides: the premise must answer the situation's reopen
 * condition and change what trades (an identical configuration is a reactivation and is refused); a refusal (`-11`, a
 * RESULT — never red) records every check and is shown with them, failed first. The review it answers is read with
 * `withHidden` (`-14` = hidden from you or does not exist). Validated in place (mirrors
 * `ProposeStrategyRehabilitationCommandValidator`) as a checklist, not errors; the send is `rk-confirm-action` stating
 * what will be sent, what does not change and the undo, confirmed with the typed word PROPOSE. Submit is disabled with
 * the reason while the review cannot be proposed from. Any edit clears the previous answer.
 */
@Component({
  selector: 'app-sd-propose',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkConfirmActionComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    SdEligibilityComponent,
    SdStateComponent,
    SmxIdPickerComponent,
    SubConfigEditorComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      .form {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
      }
      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
        gap: 8px;
        margin: 0;
        padding: 0;
        border: 0;
        min-width: 0;
      }
      .cards legend {
        margin-bottom: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 8px 10px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        background: var(--rk-surface-sunken, transparent);
        min-width: 0;
      }
      .card.on {
        border-color: color-mix(in srgb, var(--accent) 45%, transparent);
      }
      .card > label.check {
        display: flex;
        gap: 6px;
        align-items: center;
        font-weight: 600;
        font-size: 13px;
      }
      .card .why {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .ovr {
        margin: 8px 0 0;
        padding: 8px 10px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ovr legend {
        padding: 0 4px;
        font-size: 12px;
        font-weight: 600;
        color: var(--text-primary);
      }
      .modes {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        font-size: 12.5px;
      }
      .modes .check {
        display: inline-flex;
        gap: 5px;
        align-items: center;
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: 8px;
      }
      .row2 {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr));
        gap: 8px;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .field .input,
      .field select,
      .field textarea {
        color: var(--text-primary);
        width: 100%;
      }
      .field a {
        color: var(--accent);
        text-decoration: underline; /* links in text look like links (WCAG 1.4.1) */
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
        font-size: 11.5px;
      }
      .submit {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
      }
      .submit .why {
        font-size: 12px;
        color: var(--text-secondary);
      }
      .ctx dl {
        margin: 0;
        display: grid;
        gap: 6px;
        font-size: 12.5px;
      }
      .ctx dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .ctx dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .ctx a {
        color: var(--accent);
        text-decoration: underline; /* links in text look like links (WCAG 1.4.1) */
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .ctx ul {
        margin: 0;
        padding-left: 16px;
      }
      .pad {
        padding: 10px 14px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Propose a rehabilitation · smx.manage"
      title="Propose a NEW paused draft from a retirement review"
      lede="Does a new premise answer this review's reopen condition? If the engine finds it eligible, it creates a new strategy — the retired one is never touched."
      [rail]="canManage"
      railLabel="The review you answer"
    >
      <p rkNotice class="notice notice--warn" role="note" data-testid="sd-p-new-draft">
        <span>
          This creates a <strong>new paused draft strategy</strong> with the retired one as its
          lineage. It never reactivates the retired strategy, never changes it, and never trades on
          its own: the full gate stack decides what happens to the draft.
        </span>
      </p>

      @if (!canManage) {
        <div data-testid="sd-p-forbidden">
          <rk-state
            status="noPermission"
            title="Proposing a rehabilitation needs smx.manage."
            permission="smx.manage"
            why="it lets you propose a new paused draft strategy"
          />
        </div>
      } @else {
        <form class="form" aria-label="Propose a rehabilitation" data-testid="sd-p-form">
          <rk-section
            title="1 · The review you answer"
            hint="A diagnosed retirement review whose situation a rehabilitation can answer."
          >
            <div class="sd-toolbar">
              <label class="field">
                Retirement review id
                <input
                  class="input narrow"
                  name="rid"
                  inputmode="numeric"
                  [(ngModel)]="draft.retirementRecordId"
                  (ngModelChange)="edited()"
                  (change)="loadReview()"
                  data-testid="sd-p-retirement"
                />
              </label>
              <button
                type="button"
                class="btn btn-sm"
                (click)="loadReview()"
                data-testid="sd-p-load"
              >
                Load
              </button>
            </div>
            @if (reviewState().status !== 'idle' && reviewState().status !== 'ready') {
              <app-sd-state
                [state]="reviewState()"
                skeleton="facts"
                [skeletonCount]="3"
                loadingLabel="Loading the review…"
                (retry)="loadReview()"
              />
            }
          </rk-section>

          <rk-section title="2 · The new premise" [hint]="premiseCount()">
            <label class="field">
              The new premise ({{ minPremise }}–{{ maxPremise }} characters)
              <textarea
                class="input"
                name="premise"
                rows="4"
                [attr.maxlength]="maxPremise"
                [(ngModel)]="draft.premise"
                (ngModelChange)="edited()"
                data-testid="sd-p-premise"
              ></textarea>
            </label>
          </rk-section>

          <rk-section
            title="3 · What the premise changes"
            hint="Each change names the evidence it needs."
          >
            <fieldset class="cards">
              <legend>Pick at least one</legend>
              @for (c of changes; track c) {
                <div class="card" [class.on]="draft.changes.includes(c)">
                  <label class="check">
                    <input
                      type="checkbox"
                      [name]="'chg-' + c"
                      [checked]="draft.changes.includes(c)"
                      (change)="toggle(c)"
                      [attr.data-testid]="'sd-p-change-' + c"
                    />
                    {{ premise(c) }}
                  </label>
                  <span class="why">{{ evidence[c] }}</span>
                  @if (
                    c === 'CorrectedData' &&
                    (draft.changes.includes(c) || draft.reconstructionBacktestRunId)
                  ) {
                    <div class="field">
                      <app-smx-id-picker
                        kind="backtest"
                        label="Reconstruction backtest run"
                        name="recon"
                        inputClass="input"
                        [strategyId]="retiredStrategyId()"
                        [hint]="runsHint()"
                        [(ngModel)]="draft.reconstructionBacktestRunId"
                        (ngModelChange)="edited()"
                        testId="sd-p-recon"
                      />
                      @if (validId(draft.reconstructionBacktestRunId)) {
                        <a [routerLink]="['/backtests', idOf(draft.reconstructionBacktestRunId)]"
                          >Open run #{{ draft.reconstructionBacktestRunId.trim() }}</a
                        >
                      }
                    </div>
                  }
                  @if (
                    c === 'ExecutionAssumptions' &&
                    (draft.changes.includes(c) || draft.prospectiveBacktestRunId)
                  ) {
                    <div class="field">
                      <app-smx-id-picker
                        kind="backtest"
                        label="Prospective backtest run"
                        name="prosp"
                        inputClass="input"
                        [strategyId]="retiredStrategyId()"
                        [hint]="runsHint()"
                        [(ngModel)]="draft.prospectiveBacktestRunId"
                        (ngModelChange)="edited()"
                        testId="sd-p-prosp"
                      />
                      @if (validId(draft.prospectiveBacktestRunId)) {
                        <a [routerLink]="['/backtests', idOf(draft.prospectiveBacktestRunId)]"
                          >Open run #{{ draft.prospectiveBacktestRunId.trim() }}</a
                        >
                      }
                    </div>
                  }
                  @if (
                    c === 'AccountContext' && (draft.changes.includes(c) || draft.tradingAccountId)
                  ) {
                    <div class="field">
                      <app-smx-id-picker
                        kind="account"
                        label="Trading account"
                        name="acct"
                        inputClass="input"
                        [(ngModel)]="draft.tradingAccountId"
                        (ngModelChange)="edited()"
                        testId="sd-p-account"
                      />
                      @if (validId(draft.tradingAccountId)) {
                        <a [routerLink]="['/trading-accounts', idOf(draft.tradingAccountId)]"
                          >Open account #{{ draft.tradingAccountId.trim() }}</a
                        >
                        <a
                          [routerLink]="[
                            '/portfolio-intelligence/accounts',
                            idOf(draft.tradingAccountId),
                            'objective',
                          ]"
                          >its objective (PI)</a
                        >
                      }
                    </div>
                  }
                </div>
              }
            </fieldset>
          </rk-section>

          <rk-section
            title="4 · Candidate overrides (optional)"
            hint="Empty or Inherited = the retired strategy's value. Regime and session JSON are checked here as the engine's gate rules check them."
          >
            <div class="row2">
              <label class="field">
                Symbol
                <input
                  class="input"
                  name="sym"
                  maxlength="10"
                  [(ngModel)]="draft.symbol"
                  (ngModelChange)="edited()"
                  data-testid="sd-p-symbol"
                />
              </label>
              <label class="field">
                Timeframe
                <select
                  class="input"
                  name="tf"
                  [(ngModel)]="draft.timeframe"
                  (ngModelChange)="edited()"
                  data-testid="sd-p-timeframe"
                >
                  <option value="">Inherited</option>
                  @for (t of timeframes; track t) {
                    <option [value]="t">{{ t }}</option>
                  }
                </select>
              </label>
            </div>
            <label class="field">
              Parameters JSON
              <textarea
                class="input"
                name="params"
                rows="3"
                [(ngModel)]="draft.parametersJson"
                (ngModelChange)="edited()"
                data-testid="sd-p-params"
              ></textarea>
            </label>

            <fieldset class="ovr" data-testid="sd-p-script">
              <legend>Script</legend>
              <div class="modes" role="radiogroup" aria-label="Script">
                <label class="check"
                  ><input
                    type="radio"
                    name="scriptMode"
                    value="inherit"
                    [(ngModel)]="draft.scriptMode"
                    (ngModelChange)="edited()"
                    data-testid="sd-p-script-inherit"
                  />
                  Inherited (the retired strategy's script)</label
                >
                <label class="check"
                  ><input
                    type="radio"
                    name="scriptMode"
                    value="replace"
                    [(ngModel)]="draft.scriptMode"
                    (ngModelChange)="edited()"
                    data-testid="sd-p-script-replace"
                  />
                  Replace the script</label
                >
              </div>
              @if (draft.scriptMode === 'replace') {
                <label class="field">
                  Pine v6 source
                  <textarea
                    class="input mono"
                    name="scriptSource"
                    rows="8"
                    spellcheck="false"
                    [(ngModel)]="draft.scriptSource"
                    (ngModelChange)="edited()"
                    data-testid="sd-p-script-source"
                  ></textarea>
                </label>
                <p class="sd-note">
                  The engine does not compile the script when you propose; the candidate's gate
                  stack (backtest, validation) does, and refuses a script that does not compile.
                </p>
              }
              <label class="field">
                Script inputs JSON (<code>{{ '{ "inputId": value }' }}</code
                >; empty = inherited)
                <textarea
                  class="input mono"
                  name="scriptInputs"
                  rows="2"
                  spellcheck="false"
                  [(ngModel)]="draft.scriptInputsJson"
                  (ngModelChange)="edited()"
                  data-testid="sd-p-script-inputs"
                ></textarea>
              </label>
            </fieldset>

            <div class="pair">
              <fieldset class="ovr" data-testid="sd-p-regime">
                <legend>Regime gate</legend>
                <div class="modes" role="radiogroup" aria-label="Regime gate">
                  @for (m of gateModes; track m.value) {
                    <label class="check"
                      ><input
                        type="radio"
                        name="regimeMode"
                        [value]="m.value"
                        [(ngModel)]="draft.regimeMode"
                        (ngModelChange)="edited()"
                        [attr.data-testid]="'sd-p-regime-' + m.value"
                      />
                      {{ m.label }}</label
                    >
                  }
                </div>
                @if (draft.regimeMode === 'replace') {
                  <app-sub-config-editor
                    name="regimeGate"
                    [schema]="regimeSchema"
                    placeholder='{"allowedRegimes":["Trending"]}'
                    [(ngModel)]="draft.regimeGateJson"
                    (ngModelChange)="edited()"
                    data-testid="sd-p-regime-editor"
                  />
                } @else if (draft.regimeMode === 'remove') {
                  <p class="sd-note">
                    Sends <code>{{ '{}' }}</code>: the candidate trades in every regime.
                  </p>
                }
              </fieldset>
              <fieldset class="ovr" data-testid="sd-p-session">
                <legend>Session filter</legend>
                <div class="modes" role="radiogroup" aria-label="Session filter">
                  @for (m of gateModes; track m.value) {
                    <label class="check"
                      ><input
                        type="radio"
                        name="sessionMode"
                        [value]="m.value"
                        [(ngModel)]="draft.sessionMode"
                        (ngModelChange)="edited()"
                        [attr.data-testid]="'sd-p-session-' + m.value"
                      />
                      {{ m.label }}</label
                    >
                  }
                </div>
                @if (draft.sessionMode === 'replace') {
                  <app-sub-config-editor
                    name="sessionFilter"
                    [schema]="sessionSchema"
                    placeholder='{"sessionStartUtc":"08:00","sessionEndUtc":"17:00"}'
                    [(ngModel)]="draft.sessionFilterJson"
                    (ngModelChange)="edited()"
                    data-testid="sd-p-session-editor"
                  />
                } @else if (draft.sessionMode === 'remove') {
                  <p class="sd-note">
                    Sends <code>{{ '{}' }}</code>: no session window, weekend rule or news embargo.
                  </p>
                }
              </fieldset>
            </div>
          </rk-section>

          <rk-section title="Before you can review it" [tone]="problems().length ? 'warn' : 'ok'">
            @if (problems().length) {
              <ul class="sd-checklist" [class.neutral]="!touched()" data-testid="sd-p-problems">
                @for (p of problems(); track p) {
                  <li>
                    <span class="g" aria-hidden="true">{{ touched() ? '▲' : '○' }}</span><span>{{
                      p
                    }}</span>
                  </li>
                }
              </ul>
            } @else {
              <p class="sd-note">
                Everything the engine checks before deciding is in place. The engine still decides
                eligibility.
              </p>
            }
            <div class="submit">
              <rk-confirm-action
                label="Review the proposal…"
                title="Create a new paused draft from this rehabilitation?"
                [summary]="summary()"
                [changes]="sent()"
                [unchanged]="unchanged()"
                undo="Abandon the new draft through the lifecycle; the proposal record is kept."
                [word]="confirmWord"
                confirmLabel="Propose"
                variant="primary"
                [busy]="busy()"
                busyLabel="Proposing…"
                [disabled]="!!blocked()"
                testId="sd-p-review-btn"
                (confirmed)="propose()"
              />
              @if (blocked(); as why) {
                <span class="why" data-testid="sd-p-blocked">{{ why }}</span>
              }
            </div>
          </rk-section>
        </form>

        @if (outcome(); as o) {
          <rk-section
            title="The engine's answer"
            [tone]="
              o.tone === 'ok'
                ? 'ok'
                : o.tone === 'bad'
                  ? 'bad'
                  : o.tone === 'warn'
                    ? 'warn'
                    : o.tone === 'info'
                      ? 'info'
                      : null
            "
            testId="sd-p-outcome"
          >
            @if (o.kind === 'hidden') {
              <div data-testid="sd-p-notice">
                <rk-state
                  status="hidden"
                  title="Not found, or not visible to you"
                  message="The review is hidden from you or does not exist."
                />
              </div>
            } @else {
              <p
                class="notice"
                [class]="'notice notice--' + o.tone"
                [attr.role]="o.tone === 'bad' ? 'alert' : 'status'"
                data-testid="sd-p-notice"
              >
                <span>
                  <strong>{{ headline(o) }}</strong> {{ o.text }}
                </span>
              </p>
            }
            @if (o.row; as x) {
              <p class="sd-note">
                <a [routerLink]="[area, 'rehabilitations', x.id]">Rehabilitation #{{ x.id }}</a>
                · <rk-chip [state]="rehab(x.state)" size="sm" />
                @if (x.candidateStrategyId) {
                  · new paused draft
                  <a [routerLink]="['/strategies', x.candidateStrategyId]">{{ candidateOf(x) }}</a>
                  (<a [routerLink]="[area, 'strategies', x.candidateStrategyId]">its dossier</a>)
                }
              </p>
              <app-sd-eligibility
                [eligibility]="x.eligibility"
                [failedFirst]="o.kind === 'refused'"
              />
            }
          </rk-section>
        }
      }

      @if (canManage) {
        <div rkRail class="ctx">
          <rk-section title="The review you answer" testId="sd-p-review">
            @if (reviewState().data; as r) {
              <dl>
                <dt>Review</dt>
                <dd>
                  <a [routerLink]="[area, 'retirements', r.id]">Retirement review #{{ r.id }}</a> of
                  <a [routerLink]="[area, 'strategies', r.strategyId]">{{ reviewedOf(r) }}</a>
                </dd>
                <dt>Situation</dt>
                <dd><rk-chip [state]="headlineOf(r)" /></dd>
                <dt>Trigger</dt>
                <dd>{{ trig(r.trigger) }} · {{ stamp(r.triggeredAtUtc) }}</dd>
                @if (r.negativeKnowledge) {
                  <dt>Negative knowledge</dt>
                  <dd>{{ r.negativeKnowledge }}</dd>
                }
                @if (failedChecks(r).length) {
                  <dt>Failed checks</dt>
                  <dd>
                    <ul>
                      @for (c of failedChecks(r); track c.id) {
                        <li>
                          {{ c.question }} <span class="muted">({{ c.id }})</span>
                        </li>
                      }
                    </ul>
                  </dd>
                }
                @if (reopen(r).length) {
                  <dt>It reopens when</dt>
                  <dd>
                    <ul>
                      @for (t of reopen(r); track $index) {
                        <li>
                          {{ t.text }}
                          @for (s of t.subjects; track s) {
                            @if (subject(s).route; as route) {
                              · <a [routerLink]="route">{{ subject(s).label }}</a>
                            }
                          }
                          @if (t.stopRecordId) {
                            ·
                            <a [routerLink]="[stop, t.stopRecordId]"
                              >RI-10 stop #{{ t.stopRecordId }}</a
                            >
                          }
                        </li>
                      }
                    </ul>
                  </dd>
                }
                <dt>Already proposed</dt>
                <dd>
                  <a [routerLink]="[area, 'rehabilitations']" [queryParams]="{ retirementId: r.id }"
                    >Rehabilitations answering review #{{ r.id }}</a
                  >
                </dd>
              </dl>
              @if (!eligible(r)) {
                <p class="notice notice--warn" role="note" data-testid="sd-p-not-proposable">
                  This review's situation ({{ headlineOf(r).label }}) is not one a rehabilitation
                  answers; the engine would refuse it, so the proposal cannot be sent.
                </p>
              }
            } @else {
              <p class="sd-empty">
                Name a retirement review to see what it found and what would reopen it.
              </p>
            }
          </rk-section>
        </div>
      }
    </rk-page-shell>
  `,
})
export class SdProposePageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly stop = RI_STOP;
  readonly premise = premiseText;
  readonly evidence = PREMISE_EVIDENCE;
  readonly rehab = rehabState;
  readonly trig = triggerText;
  readonly headlineOf = reviewState;
  readonly subject = subjectLink;
  readonly changes = PREMISE_CHANGES;
  readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
  readonly minPremise = MIN_PREMISE_LENGTH;
  readonly maxPremise = MAX_PREMISE_LENGTH;
  readonly confirmWord = PROPOSE_CONFIRM_WORD;
  readonly regimeSchema = REGIME_GATE_SCHEMA;
  readonly sessionSchema = SESSION_FILTER_SCHEMA;
  readonly gateModes = [
    { value: 'inherit', label: 'Inherited' },
    { value: 'replace', label: 'Replace' },
    { value: 'remove', label: 'Remove' },
  ] as const;
  /** The retired strategy: the evidence pickers list its backtest runs. */
  readonly retiredStrategyId = computed(() => this.reviewState().data?.strategyId ?? null);
  readonly runsHint = computed(() => {
    const sid = this.retiredStrategyId();
    return sid
      ? `Lists strategy #${sid}'s runs, newest first; type any run id for another strategy's.`
      : "Lists the newest runs; load the review to list the retired strategy's.";
  });
  draft: RehabilitationDraft = emptyRehabilitation();
  readonly busy = signal(false);
  readonly touched = signal(false);
  /** Bumped on every edit so the signal-derived parts of the page re-read the (plain) draft. */
  private readonly rev = signal(0);
  readonly outcome = signal<ProposalOutcome | null>(null);
  readonly reviewState = signal<PanelState<StrategyRetirement>>(IDLE);

  readonly problems = computed(() => {
    this.rev();
    return rehabilitationProblems(this.draft);
  });

  readonly premiseCount = computed(() => {
    this.rev();
    const n = this.draft.premise.trim().length;
    return `${n} of ${MIN_PREMISE_LENGTH}–${MAX_PREMISE_LENGTH} characters`;
  });

  /** Why the proposal cannot be sent yet (null = it can). */
  readonly blocked = computed<string | null>(() => {
    this.rev();
    const r = this.reviewState();
    if (r.status === 'loading') return 'Reading the review…';
    if (r.status !== 'ready' || !r.data) return 'Load a retirement review first.';
    if (!canProposeFrom(r.data))
      return `Cannot be proposed: review #${r.data.id} is ${reviewState(r.data).label.toLowerCase()} — not a situation a rehabilitation answers.`;
    if (this.problems().length) return 'Complete the checklist above first.';
    return null;
  });

  readonly summary = computed(
    () =>
      'If it is eligible, the engine creates a NEW strategy (Draft, Paused) with the retired one as its lineage. The retired strategy is not changed and is never reactivated. Nothing trades: the full gate stack decides.',
  );

  /** What will be sent, restated (the body). */
  readonly sent = computed<string[]>(() => {
    this.rev();
    const d = this.draft;
    const r = this.reviewState().data;
    const runs = [
      d.reconstructionBacktestRunId.trim()
        ? `reconstruction run #${d.reconstructionBacktestRunId.trim()}`
        : null,
      d.prospectiveBacktestRunId.trim()
        ? `prospective run #${d.prospectiveBacktestRunId.trim()}`
        : null,
      d.tradingAccountId.trim() ? `trading account #${d.tradingAccountId.trim()}` : null,
    ].filter((x): x is string => !!x);
    const overrides = [
      d.symbol.trim() ? `symbol ${d.symbol.trim().toUpperCase()}` : null,
      d.timeframe.trim() ? `timeframe ${d.timeframe.trim().toUpperCase()}` : null,
      d.parametersJson.trim() ? 'parameters JSON' : null,
      d.scriptMode === 'replace' && d.scriptSource.trim() ? 'a new script' : null,
      d.scriptInputsJson.trim() ? 'script inputs JSON' : null,
      d.regimeMode === 'replace'
        ? 'regime gate'
        : d.regimeMode === 'remove'
          ? 'no regime gate'
          : null,
      d.sessionMode === 'replace'
        ? 'session filter'
        : d.sessionMode === 'remove'
          ? 'no session filter'
          : null,
    ].filter((x): x is string => !!x);
    return [
      `A NEW strategy (Draft, Paused) if eligible — lineage: ${r ? this.reviewedOf(r) : 'strategy #?'}.`,
      `Answers retirement review #${d.retirementRecordId.trim() || '?'}.`,
      `Premise: “${excerpt(d.premise.trim(), 160)}”`,
      `Changes: ${d.changes.map(premiseText).join(', ') || 'none'}.`,
      `Candidate overrides: ${overrides.join(', ') || 'none — everything inherited'}.`,
      `Evidence: ${runs.join(', ') || 'none named'}.`,
    ];
  });

  readonly unchanged = computed<string[]>(() => {
    const r = this.reviewState().data;
    return [
      `${r ? this.reviewedOf(r) : 'The retired strategy'} is not changed and is never reactivated.`,
      'Nothing trades: the new draft is Paused until the gate stack qualifies it.',
    ];
  });

  /** The reviewed (retired) strategy as the engine names it ("#id (not found)" only when the engine says so). */
  reviewedOf(r: StrategyRetirement): string {
    return strategyLabel(r.strategyId, r.strategyName, r.strategySymbol, r.strategyNameState);
  }
  candidateOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.candidateStrategyId,
      x.candidateStrategyName,
      x.candidateStrategySymbol,
      x.candidateStrategyNameState,
    );
  }

  ngOnInit(): void {
    const rid = this.route?.snapshot.queryParamMap.get('retirementId');
    if (rid) {
      this.draft = emptyRehabilitation(rid);
      this.loadReview();
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  eligible(r: StrategyRetirement): boolean {
    return canProposeFrom(r);
  }
  reopen(r: StrategyRetirement) {
    return reopenOf(r.reopenConditions);
  }
  failedChecks(r: StrategyRetirement) {
    return checksOf(r.checks).filter((c) => checkOutcomeState(c.outcome).tone === 'bad');
  }
  validId(v: string): boolean {
    return POSITIVE.test(v.trim());
  }
  idOf(v: string): number {
    return Number(v.trim());
  }
  headline(o: ProposalOutcome): string {
    switch (o.kind) {
      case 'created':
        return 'Proposed.';
      case 'pending':
        return 'Sent for approval.';
      case 'refused':
        return 'Refused.';
      case 'hidden':
        return 'Hidden.';
      default:
        return 'Not sent.';
    }
  }

  /** Any edit: the previous answer no longer describes the form. */
  edited(): void {
    this.touched.set(true);
    this.outcome.set(null);
    this.rev.update((n) => n + 1);
  }

  toggle(c: string): void {
    this.draft.changes = this.draft.changes.includes(c)
      ? this.draft.changes.filter((x) => x !== c)
      : [...this.draft.changes, c];
    this.edited();
  }

  loadReview(): void {
    const id = positiveId(this.draft.retirementRecordId.trim());
    if (id === null) {
      this.reviewState.set(IDLE);
      return;
    }
    this.reviewState.set(LOADING);
    this.api.retirement(id).subscribe({
      next: (r) =>
        this.reviewState.set(
          withHidden(envelopeState(r, 'The review could not be read.'), 'retirement review'),
        ),
      error: (e) =>
        this.reviewState.set(
          withHidden(
            failureState<StrategyRetirement>(e, 'The review could not be read.'),
            'retirement review',
          ),
        ),
    });
  }

  propose(): void {
    if (this.blocked() || this.busy()) return;
    this.busy.set(true);
    if (!this.draft.idempotencyKey)
      this.draft.idempotencyKey = `rehab-${this.draft.retirementRecordId}-${Date.now().toString(36)}`;
    this.api.propose(rehabilitationBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.outcome.set(proposalOutcome(r));
        if (r?.status) {
          this.draft = emptyRehabilitation(this.draft.retirementRecordId);
          this.rev.update((n) => n + 1);
        }
      },
      error: (e) => {
        this.busy.set(false);
        const f = writeFailure(e, 'The engine refused the proposal.');
        this.outcome.set(
          f.status === 'notFound'
            ? proposalOutcome({ status: false, responseCode: '-14', message: f.message })
            : { kind: 'failed', tone: 'bad', text: f.message, row: null },
        );
      },
    });
  }
}
