import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { NotificationService } from '@core/notifications/notification.service';
import { errorText } from '@features/iam/iam.logic';
import { failureMessage, isApprovalPending } from '@features/organisation/organisation.logic';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

import { SwapPolicyApiService } from '../swap-policy-api.service';
import {
  POLICY_HELP,
  VERDICT_HELP,
  bodyFrom,
  detectParamsError,
  detectionOutcomeText,
  draftChanges,
  draftError,
  draftFrom,
  evidenceTotals,
  outcomeTone,
  overrideText,
  overridesSummary,
  policyLabel,
  policyOptions,
  utcText,
  verdictTone,
  type PolicyDraft,
} from '../swap-policy.logic';
import type {
  AccountSwapPolicy,
  AccountSwapPolicySuggestion,
  SwapPolicyDetection,
} from '../swap-policy.types';

const PAGE_SIZE = 50;

/**
 * Account swap policies (engine B3, 2026-12-16; `TradingAccountSwapPolicyController`): how each trading account is
 * really charged overnight swap — Standard (its symbol spec), SwapFree (nothing) or Custom (per-symbol long/short).
 * Backtests, paper trading and swap estimates charge an account through it, so a change retires the backtest evidence
 * it changes. Detection compares the account's own fills with its spec and stores at most a PENDING suggestion; only an
 * operator's confirm applies one. Page `accounts.read`; Detect / Edit / Confirm / Dismiss `accounts.manage` (hidden
 * without it). `?account=<id>` opens one account.
 */
@Component({
  selector: 'app-swap-policy-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    PageHeaderComponent,
    ConfirmDialogComponent,
    ModalA11yDirective,
  ],
  styleUrl: '../../../iam/shared/iam-page.scss',
  template: `
    <div class="page">
      <app-page-header
        title="Swap policies"
        subtitle="How each trading account is really charged overnight swap — backtests, paper trading and swap estimates charge it this way"
      >
        <a class="btn btn-secondary" routerLink="/trading-accounts">Accounts</a>
        <button
          type="button"
          class="btn btn-secondary"
          (click)="reload()"
          [disabled]="loading()"
          data-testid="sp-refresh"
        >
          {{ loading() ? 'Loading…' : 'Refresh' }}
        </button>
      </app-page-header>

      <p class="note">
        <strong>Standard</strong> = what each symbol spec reports. <strong>Swap-free</strong> =
        charged nothing. <strong>Custom</strong> = per-symbol long/short swap in the spec's unit.
        <strong>Detect</strong> compares the account's closed positions held across rollovers with
        its spec and stores a <em>suggestion</em> — the engine never applies one by itself; confirm
        or dismiss it here. Changing a policy retires the backtest evidence of strategies charged
        this account's swap until it is re-run.
      </p>

      <section class="card">
        <header class="card-head">
          <h3>Accounts</h3>
          <span class="spacer"></span>
          <label class="check small"
            ><input
              type="checkbox"
              data-testid="sp-pending-only"
              [ngModel]="pendingOnly()"
              (ngModelChange)="setPendingOnly($event)"
            />
            Pending suggestions only</label
          >
        </header>
        @if (listError(); as err) {
          <p class="pad" role="alert"><span class="chip bad">Could not load</span> {{ err }}</p>
        }
        @if (!loading() && !listError() && rows().length === 0) {
          <p class="pad muted" data-testid="sp-empty">
            {{
              pendingOnly()
                ? 'No account has a pending suggestion.'
                : 'No trading account is visible to you.'
            }}
          </p>
        } @else {
          <div class="table-wrap">
            <table class="grid" data-testid="sp-accounts">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Policy</th>
                  <th>Suggestion</th>
                  <th>Last change</th>
                  <th><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.tradingAccountId) {
                  <tr [class.selected]="selectedId() === r.tradingAccountId">
                    <td>
                      <a [routerLink]="['/trading-accounts', r.tradingAccountId]"
                        >{{ r.accountName || 'Account' }} #{{ r.tradingAccountId }}</a
                      >
                      @if (!r.isActive) {
                        <span class="chip">inactive</span>
                      }
                      <span class="sub mono"
                        >{{ r.accountLogin }} · {{ r.brokerServer || r.brokerName }} ·
                        {{ r.accountType }}</span
                      >
                    </td>
                    <td>
                      <span
                        class="chip"
                        [class.ok]="r.policy === 'SwapFree'"
                        [class.warn]="r.policy === 'Custom'"
                        [attr.data-policy]="r.policy"
                        >{{ label(r.policy) }}</span
                      >
                      @if (r.isDefault) {
                        <span class="sub">never set (spec)</span>
                      } @else if (r.policy === 'Custom') {
                        <span class="sub">{{ summary(r.overrides) }}</span>
                      }
                    </td>
                    <td>
                      @if (r.pendingSuggestion; as s) {
                        <span class="chip warn" data-testid="sp-pending"
                          >Suggests {{ label(s.suggestedPolicy) }}</span
                        >
                        <span class="sub">{{ s.summary }}</span>
                      } @else {
                        <span class="muted small">—</span>
                      }
                    </td>
                    <td class="small">
                      @if (r.updatedAtUtc) {
                        {{ utc(r.updatedAtUtc) }}
                        <span class="sub">{{ r.updatedBy ?? '' }}</span>
                      } @else {
                        —
                      }
                    </td>
                    <td class="actions">
                      <button
                        type="button"
                        class="btn btn-sm btn-secondary"
                        (click)="select(r)"
                        [attr.aria-pressed]="selectedId() === r.tradingAccountId"
                      >
                        Details
                      </button>
                      @if (canManage()) {
                        <button
                          type="button"
                          class="btn btn-sm btn-secondary"
                          data-testid="sp-edit"
                          (click)="edit(r)"
                        >
                          Edit
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (pageCount() > 1) {
            <div class="actions-row pad">
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                [disabled]="page() <= 1 || loading()"
                (click)="goTo(page() - 1)"
              >
                Previous
              </button>
              <span class="small muted">Page {{ page() }} of {{ pageCount() }}</span>
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                [disabled]="page() >= pageCount() || loading()"
                (click)="goTo(page() + 1)"
              >
                Next
              </button>
            </div>
          }
        }
      </section>

      @if (selected(); as a) {
        <section class="card" data-testid="sp-detail" aria-label="Swap policy detail">
          <header class="card-head">
            <h3>{{ a.accountName || 'Account' }} #{{ a.tradingAccountId }}</h3>
            <span class="chip" [attr.data-policy]="a.policy">{{ label(a.policy) }}</span>
            <span class="spacer"></span>
            @if (canManage()) {
              <button
                type="button"
                class="btn btn-sm btn-secondary"
                data-testid="sp-detect"
                (click)="askDetect()"
                [disabled]="busy()"
              >
                Detect from fills…
              </button>
              <button
                type="button"
                class="btn btn-sm btn-primary"
                (click)="edit(a)"
                [disabled]="busy()"
              >
                Edit policy
              </button>
            }
            <button type="button" class="btn btn-sm btn-secondary" (click)="selectedId.set(null)">
              Close
            </button>
          </header>
          <div class="card-body">
            <p class="small">{{ help(a.policy) }}</p>
            @if (a.isDefault) {
              <p class="small muted">
                No policy has ever been set: the account pays what its symbol specs report.
              </p>
            } @else {
              <p class="small muted">
                Set {{ utc(a.updatedAtUtc) }}{{ a.updatedBy ? ' by ' + a.updatedBy : '' }}
                @if (a.sourceSuggestionId) {
                  · from suggestion #{{ a.sourceSuggestionId }}
                }
              </p>
              @if (a.note) {
                <p class="small">Note: {{ a.note }}</p>
              }
            }
            @if (a.policy === 'Custom' && a.overrides.length > 0) {
              <table class="grid" data-testid="sp-overrides">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th class="num">Long / lot / night</th>
                    <th class="num">Short / lot / night</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of a.overrides; track o.symbol) {
                    <tr>
                      <td class="mono">{{ o.symbol }}</td>
                      <td class="num mono">{{ o.swapLong }}</td>
                      <td class="num mono">{{ o.swapShort }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <p class="small muted">
                In the unit of each symbol's spec (points for a points swap); broker sign, negative
                = charged, 0 = free on that side.
              </p>
            }
          </div>

          @if (detection(); as d) {
            <div class="card-body" data-testid="sp-detection">
              <h4>Detection · {{ utc(d.fromUtc) }} → {{ utc(d.toUtc) }}</h4>
              <p>
                <span class="chip" [class]="outcomeTone(d.data.outcome)">{{ d.data.outcome }}</span>
                {{ outcomeText(d.data.outcome, d.message) }}
              </p>
              <p class="small">
                {{ d.data.summary }} ({{ d.data.positionsCompared }} positions compared{{
                  d.data.suggestedPolicy ? '; points to ' + label(d.data.suggestedPolicy) : ''
                }})
              </p>
              <ng-container
                *ngTemplateOutlet="evidenceTable; context: { $implicit: d.data.evidence }"
              />
            </div>
          }

          @if (a.pendingSuggestion; as s) {
            <div class="card-body" data-testid="sp-suggestion">
              <h4>
                Pending suggestion #{{ s.id }} ·
                <span class="chip warn">{{ label(s.suggestedPolicy) }}</span>
              </h4>
              <p class="small">
                {{ s.summary }} · detected {{ utc(s.detectedAtUtc) }} while the policy was
                {{ label(s.policyAtDetection) }} · {{ s.positionsCompared }} positions compared
              </p>
              @if (s.suggestedOverrides.length > 0) {
                <ul class="small">
                  @for (o of s.suggestedOverrides; track o.symbol) {
                    <li>
                      <span class="mono">{{ o.symbol }}</span> {{ overrideText(o) }}
                    </li>
                  }
                </ul>
              }
              <ng-container *ngTemplateOutlet="evidenceTable; context: { $implicit: s.evidence }" />
              @if (canManage()) {
                <div class="actions-row">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    data-testid="sp-confirm"
                    (click)="askDecide(s, 'confirm')"
                    [disabled]="busy()"
                  >
                    Confirm…
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm btn-secondary"
                    data-testid="sp-dismiss"
                    (click)="askDecide(s, 'dismiss')"
                    [disabled]="busy()"
                  >
                    Dismiss…
                  </button>
                </div>
              } @else {
                <p class="small muted">
                  Confirming or dismissing needs <code>accounts.manage</code>.
                </p>
              }
            </div>
          }

          <div class="card-body">
            <h4>Suggestions</h4>
            @if (suggestionsError(); as err) {
              <p class="small" role="alert">
                <span class="chip bad">Could not load</span> {{ err }}
              </p>
            } @else if (suggestions() === null) {
              <p class="small muted">Loading…</p>
            } @else if (suggestions()!.length === 0) {
              <p class="small muted">No suggestion has been detected for this account.</p>
            } @else {
              <table class="grid" data-testid="sp-history">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Suggested</th>
                    <th>Status</th>
                    <th>Detected</th>
                    <th>Decided</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  @for (h of suggestions(); track h.id) {
                    <tr>
                      <td class="mono">{{ h.id }}</td>
                      <td>{{ label(h.suggestedPolicy) }}</td>
                      <td>
                        <span
                          class="chip"
                          [class.ok]="h.status === 'Confirmed'"
                          [class.warn]="h.status === 'Pending'"
                          >{{ h.status }}</span
                        >
                      </td>
                      <td class="small">{{ utc(h.detectedAtUtc) }}</td>
                      <td class="small">
                        @if (h.decidedAtUtc) {
                          {{ utc(h.decidedAtUtc) }}
                          <span class="sub">{{ h.decidedBy ?? '' }}</span>
                          @if (h.decisionNote) {
                            <span class="sub">{{ h.decisionNote }}</span>
                          }
                        } @else {
                          —
                        }
                      </td>
                      <td class="small">{{ h.summary }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        </section>
      }

      <ng-template #evidenceTable let-rows>
        @if (rows.length > 0) {
          <table class="grid" data-testid="sp-evidence">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Side</th>
                <th class="num">Spec swap</th>
                <th class="num">Positions</th>
                <th class="num">Nights</th>
                <th class="num">Posted 0 / non-0</th>
                <th class="num">Realised</th>
                <th class="num">Spec implies</th>
                <th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              @for (e of rows; track $index) {
                <tr>
                  <td class="mono">{{ e.symbol }}</td>
                  <td>{{ e.side }}</td>
                  <td class="num mono">
                    {{ e.specSwap ?? '—' }}
                    @if (e.specUnit) {
                      <span class="sub">{{ e.specUnit }}</span>
                    }
                  </td>
                  <td class="num">{{ e.positions }}</td>
                  <td class="num">{{ e.rolloverNights }}</td>
                  <td class="num">{{ e.zeroSwapPositions }} / {{ e.nonZeroSwapPositions }}</td>
                  <td class="num mono">{{ e.realisedSwap }}</td>
                  <td class="num mono">{{ e.specImpliedSwap ?? '—' }}</td>
                  <td>
                    <span
                      class="chip"
                      [class]="verdictTone(e.verdict)"
                      [title]="verdictHelp(e.verdict)"
                      >{{ e.verdict }}</span
                    >
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <p class="small muted">
            {{ totals(rows).positions }} positions over {{ totals(rows).nights }} rollover nights.
            Realised and implied swap are in the account currency.
          </p>
        } @else {
          <p class="small muted">No position held across a rollover in the window.</p>
        }
      </ng-template>

      @if (editing(); as r) {
        <div class="modal-backdrop"></div>
        <div
          class="card modal"
          role="dialog"
          aria-modal="true"
          aria-label="Edit swap policy"
          appModalA11y
          (dismiss)="closeEdit()"
          data-testid="sp-editor"
        >
          <div class="card-head">
            <strong
              >Swap policy · {{ r.accountName || 'Account' }} #{{ r.tradingAccountId }}</strong
            >
          </div>
          <div class="card-body form-grid">
            <label class="field"
              ><span class="label">Policy</span>
              <select
                class="select"
                name="policy"
                data-testid="sp-policy"
                [ngModel]="draft().policy"
                (ngModelChange)="patch({ policy: $event })"
              >
                @for (o of options(); track o) {
                  <option [value]="o">{{ label(o) }}</option>
                }
              </select>
              <span class="small muted">{{ help(draft().policy) }}</span>
            </label>

            @if (draft().policy === 'Custom') {
              <div class="field">
                <span class="label"
                  >Per-symbol swap (per lot per night, the spec's unit; negative = charged, 0 =
                  free)</span
                >
                <table class="grid" data-testid="sp-override-editor">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Long</th>
                      <th>Short</th>
                      <th><span class="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (o of draft().overrides; track $index; let i = $index) {
                      <tr>
                        <td>
                          <input
                            class="input mono"
                            [name]="'sym' + i"
                            [attr.aria-label]="'Symbol ' + (i + 1)"
                            [ngModel]="o.symbol"
                            (ngModelChange)="patchOverride(i, { symbol: $event })"
                          />
                        </td>
                        <td>
                          <input
                            class="input mono"
                            inputmode="decimal"
                            [name]="'long' + i"
                            [attr.aria-label]="'Long swap ' + (i + 1)"
                            [ngModel]="o.swapLong"
                            (ngModelChange)="patchOverride(i, { swapLong: '' + ($event ?? '') })"
                          />
                        </td>
                        <td>
                          <input
                            class="input mono"
                            inputmode="decimal"
                            [name]="'short' + i"
                            [attr.aria-label]="'Short swap ' + (i + 1)"
                            [ngModel]="o.swapShort"
                            (ngModelChange)="patchOverride(i, { swapShort: '' + ($event ?? '') })"
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            class="btn btn-sm btn-secondary"
                            [attr.aria-label]="'Remove override ' + (i + 1)"
                            (click)="removeOverride(i)"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  data-testid="sp-add-override"
                  (click)="addOverride()"
                >
                  Add symbol
                </button>
              </div>
            }

            <label class="field"
              ><span class="label">Note (why — kept on the policy and in the audit trail)</span>
              <textarea
                class="textarea"
                name="note"
                rows="2"
                maxlength="1000"
                [ngModel]="draft().note"
                (ngModelChange)="patch({ note: $event })"
              ></textarea>
            </label>

            <p class="note">
              Saving retires the backtest evidence of strategies charged this account's swap: the
              auto-refresh re-queues Active strategies; Paused ones need a new backtest.
            </p>
            @if (draftProblem(); as p) {
              <p class="small" role="alert" data-testid="sp-draft-error">
                <span class="chip bad">Check</span> {{ p }}
              </p>
            }
            @if (saveError(); as e) {
              <p class="small" role="alert"><span class="chip bad">Refused</span> {{ e }}</p>
            }
          </div>
          <div class="actions-row pad">
            <button type="button" class="btn btn-secondary" data-autofocus (click)="closeEdit()">
              Cancel
            </button>
            <button
              type="button"
              class="btn btn-primary"
              data-testid="sp-save"
              [disabled]="busy() || draftProblem() !== null || !dirty()"
              (click)="save()"
            >
              {{ busy() ? 'Saving…' : 'Save policy' }}
            </button>
          </div>
        </div>
      }

      <app-confirm-dialog
        [open]="detectOpen()"
        title="Detect the swap policy from fills?"
        message="Compares the account's closed positions held across rollovers with what its symbol specs imply. A conclusive result that differs from the policy is stored as a pending suggestion — nothing is applied."
        confirmLabel="Detect"
        [confirmDisabled]="detectProblem() !== null"
        [loading]="busy()"
        (confirm)="detect()"
        (cancelled)="detectOpen.set(false)"
      >
        <label class="field"
          ><span class="label">Lookback (days, 1–3650; empty = 180)</span>
          <input
            class="input"
            type="number"
            min="1"
            max="3650"
            name="lookback"
            [ngModel]="lookbackDays()"
            (ngModelChange)="lookbackDays.set(num($event))"
        /></label>
        <label class="field"
          ><span class="label">Minimum positions for a verdict (1–1000; empty = 3)</span>
          <input
            class="input"
            type="number"
            min="1"
            max="1000"
            name="minPositions"
            [ngModel]="minPositions()"
            (ngModelChange)="minPositions.set(num($event))"
        /></label>
        @if (detectProblem(); as p) {
          <p class="small" role="alert">{{ p }}</p>
        }
      </app-confirm-dialog>

      <app-confirm-dialog
        [open]="deciding() !== null"
        [title]="
          deciding()?.action === 'confirm'
            ? 'Apply suggestion #' + deciding()?.suggestion?.id + '?'
            : 'Dismiss suggestion #' + deciding()?.suggestion?.id + '?'
        "
        [message]="decideMessage()"
        [confirmLabel]="deciding()?.action === 'confirm' ? 'Confirm and apply' : 'Dismiss'"
        [loading]="busy()"
        (confirm)="decide()"
        (cancelled)="deciding.set(null)"
      >
        <label class="field"
          ><span class="label">Note (optional, audited)</span>
          <input
            class="input"
            name="decisionNote"
            maxlength="1000"
            [ngModel]="decisionNote()"
            (ngModelChange)="decisionNote.set($event)"
        /></label>
      </app-confirm-dialog>
    </div>
  `,
  styles: [
    `
      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.4);
        z-index: 40;
      }
      .modal {
        position: fixed;
        top: 6vh;
        left: 50%;
        transform: translateX(-50%);
        width: min(44rem, 94vw);
        z-index: 41;
        max-height: 88vh;
        overflow: auto;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .mono {
        font-family: var(--font-mono, monospace);
      }
      h4 {
        margin: 0 0 var(--space-2);
        font-size: var(--text-sm);
      }
      tr.selected td {
        background: var(--bg-tertiary);
      }
      .actions {
        white-space: nowrap;
        text-align: right;
      }
    `,
  ],
})
export class SwapPolicyPageComponent {
  private readonly api = inject(SwapPolicyApiService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);

  /** Detect / Edit / Confirm / Dismiss need `accounts.manage`; without it they are not offered. */
  readonly canManage = computed(() => this.auth.hasPermission(Permission.AccountsManage));

  readonly rows = signal<AccountSwapPolicy[]>([]);
  readonly loading = signal(false);
  readonly listError = signal<string | null>(null);
  readonly page = signal(1);
  readonly total = signal(0);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.total() / PAGE_SIZE)));
  readonly pendingOnly = signal(false);

  readonly selectedId = signal<number | null>(null);
  /** The selected account as last read (`GET …/swap-policy`), falling back to its list row. */
  readonly selectedRow = signal<AccountSwapPolicy | null>(null);
  readonly selected = computed(() => {
    const id = this.selectedId();
    if (id === null) return null;
    const own = this.selectedRow();
    return own?.tradingAccountId === id
      ? own
      : (this.rows().find((r) => r.tradingAccountId === id) ?? null);
  });
  readonly suggestions = signal<AccountSwapPolicySuggestion[] | null>(null);
  readonly suggestionsError = signal<string | null>(null);
  readonly detection = signal<{
    accountId: number;
    data: SwapPolicyDetection;
    message: string | null;
    fromUtc: string;
    toUtc: string;
  } | null>(null);

  readonly busy = signal(false);

  // ── editor ──
  readonly editing = signal<AccountSwapPolicy | null>(null);
  readonly draft = signal<PolicyDraft>({ policy: 'Standard', overrides: [], note: '' });
  readonly options = computed(() => policyOptions(this.editing()));
  readonly draftProblem = computed(() => draftError(this.draft()));
  readonly dirty = computed(() => {
    const r = this.editing();
    return !!r && draftChanges(r, this.draft());
  });
  readonly saveError = signal<string | null>(null);

  // ── detect ──
  readonly detectOpen = signal(false);
  readonly lookbackDays = signal<number | null>(null);
  readonly minPositions = signal<number | null>(null);
  readonly detectProblem = computed(() =>
    detectParamsError(this.lookbackDays(), this.minPositions()),
  );

  // ── confirm / dismiss ──
  readonly deciding = signal<{
    suggestion: AccountSwapPolicySuggestion;
    action: 'confirm' | 'dismiss';
  } | null>(null);
  readonly decisionNote = signal('');
  readonly decideMessage = computed(() => {
    const d = this.deciding();
    if (!d) return '';
    return d.action === 'confirm'
      ? `The account's swap policy becomes ${policyLabel(d.suggestion.suggestedPolicy)} (${d.suggestion.summary}). ` +
          "This retires the backtest evidence of strategies charged this account's swap."
      : 'The suggestion is closed; the swap policy is unchanged.';
  });

  protected readonly label = policyLabel;
  protected readonly summary = overridesSummary;
  protected readonly utc = utcText;
  protected readonly overrideText = overrideText;
  protected readonly verdictTone = verdictTone;
  protected readonly outcomeTone = outcomeTone;
  protected readonly outcomeText = detectionOutcomeText;
  protected readonly totals = evidenceTotals;
  protected help(policy: string): string {
    return POLICY_HELP[policy as keyof typeof POLICY_HELP] ?? '';
  }
  protected verdictHelp(verdict: string): string {
    return VERDICT_HELP[verdict] ?? '';
  }
  protected num(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  constructor() {
    const fromLink = Number(this.route.snapshot.queryParamMap.get('account'));
    if (Number.isInteger(fromLink) && fromLink > 0) this.openAccount(fromLink);
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.api.list(this.page(), PAGE_SIZE, { pendingOnly: this.pendingOnly() }).subscribe({
      next: (paged) => {
        this.rows.set(paged?.data ?? []);
        this.total.set(paged?.pager?.totalItemCount ?? paged?.data?.length ?? 0);
        this.listError.set(null);
        this.loading.set(false);
      },
      error: (e) => {
        this.listError.set(errorText(e, 'Could not load the swap policies.'));
        this.loading.set(false);
      },
    });
  }

  setPendingOnly(on: boolean): void {
    this.pendingOnly.set(!!on);
    this.page.set(1);
    this.reload();
  }

  goTo(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.pageCount()));
    this.reload();
  }

  select(row: AccountSwapPolicy): void {
    this.selectedRow.set(row);
    this.openAccount(row.tradingAccountId);
  }

  /** Reads the account's own policy and its suggestions (also for `?account=` links to an account on another page). */
  private openAccount(id: number): void {
    if (this.detection()?.accountId !== id) this.detection.set(null);
    this.selectedId.set(id);
    this.api.get(id).subscribe({
      next: (row) => {
        if (this.selectedId() === id) this.selectedRow.set(row);
      },
      error: (e) => {
        if (this.selectedId() === id)
          this.suggestionsError.set(errorText(e, 'Could not load this account.'));
      },
    });
    this.loadSuggestions(id);
  }

  private loadSuggestions(id: number): void {
    this.suggestions.set(null);
    this.suggestionsError.set(null);
    this.api.suggestions(id).subscribe({
      next: (list) => {
        if (this.selectedId() === id) this.suggestions.set(list);
      },
      error: (e) => {
        if (this.selectedId() === id)
          this.suggestionsError.set(errorText(e, 'Could not load the suggestions.'));
      },
    });
  }

  // ── editor ──

  edit(row: AccountSwapPolicy): void {
    if (!this.canManage()) return;
    this.saveError.set(null);
    this.draft.set(draftFrom(row));
    this.editing.set(row);
  }

  closeEdit(): void {
    if (this.busy()) return;
    this.editing.set(null);
  }

  patch(change: Partial<PolicyDraft>): void {
    this.draft.update((d) => {
      const next = { ...d, ...change };
      // Switching to Custom with nothing listed yet offers one empty row to fill in.
      if (change.policy === 'Custom' && next.overrides.length === 0)
        next.overrides = [{ symbol: '', swapLong: '0', swapShort: '0' }];
      return next;
    });
  }

  patchOverride(index: number, change: Partial<PolicyDraft['overrides'][number]>): void {
    this.draft.update((d) => ({
      ...d,
      overrides: d.overrides.map((o, i) => (i === index ? { ...o, ...change } : o)),
    }));
  }

  addOverride(): void {
    this.draft.update((d) => ({
      ...d,
      overrides: [...d.overrides, { symbol: '', swapLong: '0', swapShort: '0' }],
    }));
  }

  removeOverride(index: number): void {
    this.draft.update((d) => ({ ...d, overrides: d.overrides.filter((_, i) => i !== index) }));
  }

  save(): void {
    const row = this.editing();
    if (!row || this.busy() || this.draftProblem() !== null || !this.canManage()) return;
    this.busy.set(true);
    this.saveError.set(null);
    this.api.set(row.tradingAccountId, bodyFrom(this.draft())).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.editing.set(null);
        this.notify.success(res.message || 'Swap policy saved.');
        this.afterChange(res.data);
      },
      error: (e) => {
        this.busy.set(false);
        if (isApprovalPending(e)) {
          this.editing.set(null);
          return;
        }
        this.saveError.set(failureMessage(e, 'The swap policy was not saved.'));
      },
    });
  }

  // ── detect ──

  askDetect(): void {
    if (!this.canManage() || this.selectedId() === null) return;
    this.detectOpen.set(true);
  }

  detect(): void {
    const id = this.selectedId();
    if (id === null || this.busy() || this.detectProblem() !== null) return;
    this.busy.set(true);
    this.api
      .detect(id, { lookbackDays: this.lookbackDays(), minPositions: this.minPositions() })
      .subscribe({
        next: (res) => {
          this.busy.set(false);
          this.detectOpen.set(false);
          this.detection.set({
            accountId: id,
            data: res.data,
            message: res.message,
            fromUtc: res.data.fromUtc,
            toUtc: res.data.toUtc,
          });
          // A stored or refreshed suggestion shows up in the list and the account.
          this.afterChange(null);
        },
        error: (e) => this.failed(e, 'Detection failed.', () => this.detectOpen.set(false)),
      });
  }

  // ── confirm / dismiss ──

  askDecide(suggestion: AccountSwapPolicySuggestion, action: 'confirm' | 'dismiss'): void {
    if (!this.canManage()) return;
    this.decisionNote.set('');
    this.deciding.set({ suggestion, action });
  }

  decide(): void {
    const d = this.deciding();
    const id = this.selectedId();
    if (!d || id === null || this.busy()) return;
    const note = this.decisionNote().trim() || null;
    this.busy.set(true);
    const done = (message: string | null, fallback: string, row: AccountSwapPolicy | null) => {
      this.busy.set(false);
      this.deciding.set(null);
      this.notify.success(message || fallback);
      this.afterChange(row);
    };
    if (d.action === 'confirm') {
      this.api.confirm(id, d.suggestion.id, note).subscribe({
        next: (res) => done(res.message, 'Suggestion confirmed: swap policy saved.', res.data),
        error: (e) =>
          this.failed(e, 'The suggestion was not confirmed.', () => this.deciding.set(null)),
      });
    } else {
      this.api.dismiss(id, d.suggestion.id, note).subscribe({
        next: (res) => done(res.message, 'Suggestion dismissed.', null),
        error: (e) =>
          this.failed(e, 'The suggestion was not dismissed.', () => this.deciding.set(null)),
      });
    }
  }

  private afterChange(row: AccountSwapPolicy | null): void {
    if (row) this.selectedRow.set(row);
    const id = this.selectedId();
    if (id !== null) this.openAccount(id);
    this.reload();
  }

  private failed(e: unknown, fallback: string, close: () => void): void {
    this.busy.set(false);
    if (isApprovalPending(e)) {
      close();
      return;
    }
    const message = failureMessage(e, fallback);
    if (message) this.notify.error(message);
  }
}
