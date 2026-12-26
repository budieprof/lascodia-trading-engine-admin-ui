import {
  ChangeDetectionStrategy,
  Component,
  ChangeDetectorRef,
  ElementRef,
  Output,
  EventEmitter,
  ViewChild,
  ViewEncapsulation,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';

import { EAAdminService } from '@core/services/ea-admin.service';
import { NotificationService } from '@core/notifications/notification.service';
import { FLATTEN_CHECK, flattenFailure, flattenQueued } from '@shared/utils/flatten-outcome';
import { EaOpsService } from '../../selfheal/ea-ops.service';
import type { Observable } from 'rxjs';
import type { AdminCommandQueueResult, ResponseData } from '@core/api/api.types';
import { isApprovalPendingEnvelope } from '@core/auth/approval.interceptor';
import { EaReadOnlyNoteComponent, injectEaCanOperate } from '../../ea-write-access';

/**
 * Per-instance operator control panel.  Surfaces all nine admin commands as
 * cards grouped into two intents: safety (stop/kill/flatten/clear/release) and
 * maintenance (breaker reset / retry-queue flush+purge).  Each action opens an
 * inline confirm dialog that gathers per-command fields (reason / category /
 * scope / etc.) and posts via EAAdminService.
 *
 * Destructive actions are styled red and require an explicit reason; the
 * purge-retry-queue dialog additionally requires the operator to type "PURGE"
 * since the action is unrecoverable.
 */
@Component({
  selector: 'app-ea-control-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Encapsulation None (chosen for the dialog's ::backdrop rule) makes these
  // styles GLOBAL, so every selector is scoped under the host tag: bare
  // `.panel`, `.btn`, `.modal`, `.field` and `.muted` used to restyle every
  // page visited after an EA detail page.  The <dialog> stays a DOM descendant
  // of the host in the top layer, so `::backdrop` still matches.
  encapsulation: ViewEncapsulation.None,
  imports: [FormsModule, EaReadOnlyNoteComponent],
  template: `
    <section class="panel" aria-label="EA control panel">
      <header class="panel-head">
        <h3>Operator controls</h3>
        <span class="meta muted">
          The EA picks each command up on its next poll (about 2 s); its answer appears under “Your
          actions” and in Command history.
        </span>
      </header>

      <!-- Gaps round 2: every card here queues a command (access.operator); an ea.read viewer gets the note. -->
      @if (!canOperate()) {
        <app-ea-read-only-note testId="control-panel" />
      } @else {
        <div class="group">
          <h4 class="group-title">Safety</h4>
          <div class="cards">
            @for (action of safetyActions; track action.key) {
              <button
                type="button"
                class="action"
                [attr.data-tone]="action.tone"
                (click)="openDialog(action.key)"
                [disabled]="submitting()"
              >
                <span class="action-label">{{ action.label }}</span>
                <span class="action-hint">{{ action.hint }}</span>
              </button>
            }
          </div>
        </div>

        <div class="group">
          <h4 class="group-title">Maintenance</h4>
          <div class="cards">
            @for (action of maintenanceActions; track action.key) {
              <button
                type="button"
                class="action"
                [attr.data-tone]="action.tone"
                (click)="openDialog(action.key)"
                [disabled]="submitting()"
              >
                <span class="action-label">{{ action.label }}</span>
                <span class="action-hint">{{ action.hint }}</span>
              </button>
            }
          </div>
        </div>
      }

      <!--
        Native <dialog> + showModal() promotes the element into the browser's
        top layer regardless of ancestor transforms, filters, or CSS
        containment — common admin-layout shells stack one of these and would
        otherwise turn position:fixed into position:absolute relative to the
        transformed ancestor.
      -->
      <dialog
        #dialog
        class="modal-dialog"
        aria-labelledby="ea-control-action-title"
        (close)="onDialogClose()"
        (cancel)="$event.preventDefault(); closeDialog()"
      >
        @let action = currentAction();
        <!-- Rendered only while open: the native <dialog> already is the modal dialog, and an
             always-present inner role=dialog read as a second, hidden dialog on the page. -->
        @if (action) {
          <div class="modal">
            <header class="modal-head">
              <h2 id="ea-control-action-title">{{ action.label }}</h2>
              <button type="button" class="close-btn" (click)="closeDialog()" aria-label="Close">
                ×
              </button>
            </header>

            <p class="modal-target">
              Target instance <strong class="mono">{{ instanceId() }}</strong>
            </p>
            <p class="modal-desc">{{ action.description }}</p>

            <!-- Per-action field collections -->
            @switch (currentKey()) {
              @case ('forceSafetyStop') {
                <label class="field">
                  <span>Category</span>
                  <select [(ngModel)]="forceCategory">
                    <option value="COMPLIANCE">COMPLIANCE — manual recovery only (default)</option>
                    <option value="INFRA">
                      INFRA — auto-recovers when engine + broker healthy
                    </option>
                    <option value="DAILY_RESET">
                      DAILY_RESET — auto-clears on next trading day
                    </option>
                    <option value="CAS_EXHAUSTION">
                      CAS_EXHAUSTION — auto-clears when contention drops
                    </option>
                  </select>
                </label>
              }
              @case ('triggerKillSwitch') {
                <label class="field check">
                  <input type="checkbox" [(ngModel)]="killClosePositions" />
                  <span>Ask to close every position at market (uncheck for halt-only)</span>
                </label>
              }
              @case ('resetCircuitBreaker') {
                <label class="field">
                  <span>Scope</span>
                  <select [(ngModel)]="resetScope">
                    <option value="both">both (default)</option>
                    <option value="symbol">symbol-only</option>
                    <option value="fleet">fleet-only</option>
                  </select>
                </label>
                @if (resetScope === 'symbol') {
                  <label class="field">
                    <span>Symbol (required for symbol-scope)</span>
                    <input
                      type="text"
                      placeholder="EURUSD"
                      [(ngModel)]="resetSymbol"
                      autocomplete="off"
                      class="mono"
                    />
                  </label>
                }
              }
              @case ('purgeRetryQueue') {
                <p class="warning">
                  ⚠ Last-resort. Every pending file in the retry queue is deleted without replay.
                  Lost requests are unrecoverable. Type <code>PURGE</code> to enable the confirm
                  button.
                </p>
                <label class="field">
                  <span>Confirmation</span>
                  <input
                    type="text"
                    [(ngModel)]="purgeConfirm"
                    placeholder="Type PURGE"
                    class="mono"
                    autocomplete="off"
                  />
                </label>
              }
              @case ('spawn') {
                <label class="field">
                  <span>Symbol (required)</span>
                  <input
                    type="text"
                    [(ngModel)]="spawnSymbol"
                    placeholder="EURUSD"
                    class="mono"
                    autocomplete="off"
                  />
                </label>
                <label class="field">
                  <span>Timeframe</span>
                  <select [(ngModel)]="spawnTimeframe">
                    <option value="M1">M1</option>
                    <option value="M5">M5</option>
                    <option value="M15">M15</option>
                    <option value="M30">M30</option>
                    <option value="H1">H1 (default)</option>
                    <option value="H4">H4</option>
                    <option value="D1">D1</option>
                  </select>
                </label>
              }
            }

            <label class="field">
              <span>Reason {{ requiresReason() ? '(required)' : '(optional)' }}</span>
              <textarea
                rows="2"
                [(ngModel)]="reason"
                placeholder="What prompted this action? (audit trail)"
              ></textarea>
            </label>

            <footer class="modal-foot">
              <button
                type="button"
                class="btn btn-secondary"
                (click)="closeDialog()"
                [disabled]="submitting()"
              >
                Cancel
              </button>
              <button
                type="button"
                class="btn"
                [attr.data-tone]="action.tone"
                (click)="confirm()"
                [disabled]="submitting() || !canConfirm()"
              >
                {{ submitting() ? 'Queuing…' : action.confirmLabel }}
              </button>
            </footer>
          </div>
        }
      </dialog>
    </section>
  `,
  styles: [
    `
      app-ea-control-panel .panel {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--card-padding);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      app-ea-control-panel .panel-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-3);
        flex-wrap: wrap;
      }
      app-ea-control-panel .panel-head h3 {
        margin: 0;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      app-ea-control-panel .meta {
        font-size: var(--text-xs);
      }
      app-ea-control-panel .muted {
        color: var(--text-tertiary);
      }
      app-ea-control-panel .group {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      app-ea-control-panel .group-title {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--text-tertiary);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        font-weight: var(--font-semibold);
      }
      app-ea-control-panel .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr));
        gap: var(--space-2);
      }
      app-ea-control-panel .action {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 4px;
        padding: 12px 14px;
        text-align: left;
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-left-width: 3px;
        border-radius: var(--radius-sm);
        cursor: pointer;
        font-size: var(--text-sm);
        transition: background 0.12s ease;
      }
      app-ea-control-panel .action:hover:not(:disabled) {
        background: var(--bg-tertiary, rgba(0, 113, 227, 0.04));
      }
      app-ea-control-panel .action[data-tone='warn'] {
        border-left-color: #ff9500;
      }
      app-ea-control-panel .action[data-tone='warn']:hover:not(:disabled) {
        background: rgba(255, 149, 0, 0.06);
      }
      app-ea-control-panel .action[data-tone='bad'] {
        border-left-color: #ff3b30;
      }
      app-ea-control-panel .action[data-tone='bad']:hover:not(:disabled) {
        background: rgba(255, 59, 48, 0.06);
      }
      app-ea-control-panel .action[data-tone='ok'] {
        border-left-color: #34c759;
      }
      app-ea-control-panel .action[data-tone='ok']:hover:not(:disabled) {
        background: rgba(52, 199, 89, 0.06);
      }
      app-ea-control-panel .action[data-tone='info'] {
        border-left-color: #0071e3;
      }
      app-ea-control-panel .action:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      app-ea-control-panel .action-label {
        font-weight: var(--font-semibold);
        color: var(--text-primary);
      }
      app-ea-control-panel .action-hint {
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      /*
        Explicit fixed-position centring (mirrors fleet-actions-bar).
        UA defaults centre via position:fixed + inset:0 + margin:auto, but
        our earlier max-width:none / max-height:none removed the
        constraints that kept the dialog content-sized.  Re-state the
        sizing on the dialog itself so it can't anchor at top-left.
      */
      app-ea-control-panel .modal-dialog {
        position: fixed;
        inset: 0;
        margin: auto;
        width: min(92vw, 520px);
        height: fit-content;
        max-width: 95vw;
        max-height: 90vh;
        padding: 0;
        border: none;
        background: transparent;
        overflow: visible;
        color: inherit;
      }
      app-ea-control-panel .modal-dialog::backdrop {
        background: rgba(0, 0, 0, 0.45);
      }
      app-ea-control-panel .modal {
        background: var(--bg-primary);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg, 0 10px 30px rgba(0, 0, 0, 0.18));
        width: 100%;
        max-height: 90vh;
        overflow-y: auto;
        padding: var(--space-5);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      app-ea-control-panel .modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      app-ea-control-panel .modal-head h2 {
        margin: 0;
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
      }
      app-ea-control-panel .close-btn {
        background: none;
        border: none;
        font-size: 24px;
        color: var(--text-secondary);
        cursor: pointer;
      }
      app-ea-control-panel .modal-target {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-secondary);
      }
      app-ea-control-panel .modal-desc {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-primary);
        /* Descriptions carry paragraph breaks ("\\n\\n"); honour them
           instead of collapsing three paragraphs into one run of text. */
        white-space: pre-line;
      }
      app-ea-control-panel .warning {
        margin: 0;
        padding: 10px 12px;
        background: rgba(255, 59, 48, 0.08);
        border-left: 3px solid #ff3b30;
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        color: var(--tone-red);
      }
      app-ea-control-panel .warning code {
        background: rgba(0, 0, 0, 0.08);
        padding: 1px 4px;
        border-radius: 3px;
        font-family: var(--font-mono);
      }
      app-ea-control-panel .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      app-ea-control-panel .field.check {
        flex-direction: row;
        align-items: center;
      }
      app-ea-control-panel .field > span {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
      }
      app-ea-control-panel .field input,
      app-ea-control-panel .field select,
      app-ea-control-panel .field textarea {
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
      }
      app-ea-control-panel .field textarea {
        resize: vertical;
        min-height: 48px;
        font-family: inherit;
      }
      app-ea-control-panel .mono {
        font-family: var(--font-mono);
      }
      /* Stays visible while a long description scrolls: pulled out to the
         dialog edges so its background covers the content passing under. */
      app-ea-control-panel .modal-foot {
        position: sticky;
        bottom: calc(-1 * var(--space-5));
        margin: var(--space-2) calc(-1 * var(--space-5)) calc(-1 * var(--space-5));
        padding: var(--space-3) var(--space-5) var(--space-5);
        background: var(--bg-primary);
        border-top: 1px solid var(--border);
        display: flex;
        flex-direction: row;
        justify-content: flex-end;
        gap: var(--space-3);
      }
      app-ea-control-panel .btn {
        padding: 8px 18px;
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
        border: 1px solid transparent;
      }
      app-ea-control-panel .btn[data-tone='warn'] {
        background: #ff9500;
        color: #fff;
        border-color: #ff9500;
      }
      app-ea-control-panel .btn[data-tone='bad'] {
        background: #ff3b30;
        color: #fff;
        border-color: #ff3b30;
      }
      app-ea-control-panel .btn[data-tone='ok'] {
        background: #34c759;
        color: #fff;
        border-color: #34c759;
      }
      app-ea-control-panel .btn[data-tone='info'] {
        background: var(--accent);
        color: #fff;
        border-color: var(--accent);
      }
      app-ea-control-panel .btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      app-ea-control-panel .btn-secondary {
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border);
      }
    `,
  ],
})
export class EAControlPanelComponent {
  readonly instanceId = input.required<string>();
  /** Emitted after a successful command so the parent can refresh the state envelope + audit list. */
  @Output() readonly commandQueued = new EventEmitter<string>();
  @ViewChild('dialog') private dialogRef!: ElementRef<HTMLDialogElement>;

  private readonly admin = inject(EAAdminService);
  /** Gaps round 2: the commands need `access.operator`; `ea.read` alone sees none. */
  protected readonly canOperate = injectEaCanOperate();
  private readonly notify = inject(NotificationService);
  private readonly cdr = inject(ChangeDetectorRef);
  /** Follows each command to its real outcome (provided by the EA detail page). */
  private readonly ops = inject(EaOpsService, { optional: true });

  protected readonly safetyActions: readonly Action[] = [
    {
      key: 'forceSafetyStop',
      label: 'Force safety stop',
      hint: 'Halt new orders; trailing stops still run. Default COMPLIANCE = manual recovery.',
      description:
        'Queue a SAFETY_STOP command. Use COMPLIANCE for operator-only recovery; INFRA/DAILY_RESET/CAS_EXHAUSTION auto-recover when their underlying condition clears.',
      confirmLabel: 'Force safety stop',
      tone: 'warn',
    },
    {
      key: 'clearSafetyStop',
      label: 'Clear safety stop',
      hint: 'Manually clear a COMPLIANCE safety stop. No-op if already RUNNING.',
      description:
        'Returns the EA to RUNNING from a COMPLIANCE safety stop. Auto-recoverable stops (INFRA/DAILY_RESET) clear themselves.',
      confirmLabel: 'Clear safety stop',
      tone: 'ok',
    },
    {
      key: 'triggerKillSwitch',
      label: 'Trigger kill switch',
      hint: 'Halt, and ask to close everything. Requires Release kill switch to resume.',
      description:
        'Halts new order placement and asks the EA to close every position it owns at market. Check in MT5 that they closed. Recovery requires an explicit Release kill switch.',
      confirmLabel: 'Trigger kill switch',
      tone: 'bad',
    },
    {
      key: 'releaseKillSwitch',
      label: 'Release kill switch',
      hint: 'Lift the halt. Does not re-open closed positions.',
      description:
        'Lifts a previously triggered kill switch. The EA can take new orders again subject to remaining safety stops / circuit breakers. Closed positions are NOT re-opened.',
      confirmLabel: 'Release kill switch',
      tone: 'ok',
    },
    {
      key: 'flatten',
      label: 'Flatten positions',
      hint: 'Ask the EA to close every owned position at market. Kill/safety state unchanged.',
      description:
        'Asks the EA to close every position it owns at market (check in MT5 that they closed) without changing kill-switch or safety-stop state. Use for "flatten and continue" — pre-news, end of session, before a config push.',
      confirmLabel: 'Flatten now',
      tone: 'bad',
    },
  ];

  protected readonly maintenanceActions: readonly Action[] = [
    {
      key: 'spawn',
      label: 'Launch instance',
      hint: 'Spawn a sibling EA on a new chart in the same MT5 terminal.',
      description:
        'Opens a new chart on the SAME MT5 terminal as this EA and applies the LascodiaSpawn template. The new chart auto-attaches the EA, which derives an independent instanceId from its chart-id and registers with the engine on its own. Use to scale this terminal across more symbols without VNCing into MT5.\n\nScope limit: this command spawns within the same broker login. For cross-broker spawning (different MT5 terminals), see the Terminals page (Phase-12 sidecar daemon).\n\nFirst-time-after-upgrade caveat: same as Restart — the EA must have saved the spawn template at OnInit. For an EA upgraded from a pre-Phase-11 build, the first launch acks with "spawn template not seeded".',
      confirmLabel: 'Launch now',
      tone: 'info',
    },
    {
      key: 'restart',
      label: 'Restart EA',
      hint: 'In-place restart via ChartApplyTemplate. Picks up a freshly-compiled binary.',
      description:
        'Triggers a remote restart of this EA instance. MT5 deinitalizes the current EA (REASON_TEMPLATE), reloads the .ex5 binary from disk, and runs OnInit on the fresh instance. Use after a deploy to pick up new code without VNCing into MT5.\n\nCaveat: the EA must have saved its chart template at OnInit — Phase-10+ does this automatically. For an EA upgraded from a pre-Phase-10 build, the FIRST restart command will ack "template not seeded; detach + re-attach manually once to bootstrap". Subsequent restarts work normally.',
      confirmLabel: 'Restart now',
      tone: 'warn',
    },
    {
      key: 'shutdown',
      label: 'Shutdown instance',
      hint: 'Close this EA’s chart — graceful OnDeinit, releases symbols, deregisters.',
      description:
        'Sends CMD_SHUTDOWN_INSTANCE to this instance. The EA schedules ChartClose(0) on its own chart; MT5 fires OnDeinit with REASON_CHARTCLOSE, the instance manager releases symbol ownership, the EA calls /ea/deregister, and the chart frame disappears entirely (no orphan empty chart).\n\nUse for siblings spawned via Launch instance when you no longer need them. Targeting the parent works too, but understand it takes down the whole fleet on this terminal until something attaches the EA again. The instance must already be running with a Phase-14+ build for the command to land — older builds will drop it as Unknown.',
      confirmLabel: 'Shutdown now',
      tone: 'bad',
    },
    {
      key: 'resetCircuitBreaker',
      label: 'Reset circuit breaker',
      hint: 'Clear tripped counters. Does NOT bypass the underlying loss / drawdown.',
      description:
        'Resets the tripped counter for the selected scope. If the loss streak or daily P&L threshold is still active the breaker re-trips immediately — pair with a kill-switch if trading should also pause.',
      confirmLabel: 'Reset breaker',
      tone: 'info',
    },
    {
      key: 'flushRetryQueue',
      label: 'Flush retry queue',
      hint: 'Drain the persistent HTTP retry queue ASAP. No-op when empty.',
      description:
        'Drops the inter-replay throttle so the next OnTimer cycle drains without rate limiting. Use after a downstream issue has been fixed (engine reboot, network restored).',
      confirmLabel: 'Flush queue',
      tone: 'ok',
    },
    {
      key: 'purgeRetryQueue',
      label: 'Purge retry queue',
      hint: 'Delete every pending file without replay. Unrecoverable.',
      description:
        'Last-resort recovery for a queue stuck on poisoned requests. Every pending file is deleted; lost requests are NOT reconstructible. Operators should only use this after Flush has demonstrably failed.',
      confirmLabel: 'Purge queue',
      tone: 'bad',
    },
  ];

  // Dialog state ------------------------------------------------------------
  protected readonly open = signal(false);
  protected readonly currentKey = signal<ActionKey | null>(null);
  protected readonly submitting = signal(false);

  // Per-action fields. Reset on open.
  protected reason = '';
  protected forceCategory: 'COMPLIANCE' | 'INFRA' | 'DAILY_RESET' | 'CAS_EXHAUSTION' = 'COMPLIANCE';
  protected killClosePositions = true;
  protected resetScope: 'symbol' | 'fleet' | 'both' = 'both';
  protected resetSymbol = '';
  protected purgeConfirm = '';
  // Phase-11 spawn fields
  protected spawnSymbol = '';
  protected spawnTimeframe = 'H1';

  protected currentAction(): Action | null {
    const key = this.currentKey();
    if (!key) return null;
    return this.findAction(key);
  }

  protected requiresReason(): boolean {
    const key = this.currentKey();
    if (!key) return false;
    const a = this.findAction(key);
    return a?.tone === 'bad' || key === 'forceSafetyStop';
  }

  protected canConfirm(): boolean {
    const key = this.currentKey();
    if (!key) return false;
    if (this.requiresReason() && !this.reason.trim()) return false;
    if (key === 'purgeRetryQueue' && this.purgeConfirm.trim() !== 'PURGE') return false;
    if (key === 'resetCircuitBreaker' && this.resetScope === 'symbol' && !this.resetSymbol.trim()) {
      return false;
    }
    // Spawn requires a non-empty symbol so the EA dispatcher's symbol-
    // existence check has something to chew on; timeframe defaults to H1
    // on the EA side when omitted, but the UI sets it explicitly.
    if (key === 'spawn' && !this.spawnSymbol.trim()) return false;
    return true;
  }

  protected openDialog(key: ActionKey): void {
    if (!this.canOperate()) return;
    this.reason = '';
    this.forceCategory = 'COMPLIANCE';
    this.killClosePositions = true;
    this.resetScope = 'both';
    this.resetSymbol = '';
    this.purgeConfirm = '';
    this.spawnSymbol = '';
    this.spawnTimeframe = 'H1';
    this.currentKey.set(key);
    this.open.set(true);
    queueMicrotask(() => {
      const el = this.dialogRef?.nativeElement;
      if (el && !el.open) el.showModal();
    });
  }

  protected closeDialog(): void {
    if (this.submitting()) return;
    const el = this.dialogRef?.nativeElement;
    if (el?.open) el.close();
    else this.onDialogClose();
  }

  /** Fires when the dialog closes for any reason (button, ESC, programmatic). */
  protected onDialogClose(): void {
    this.open.set(false);
    this.currentKey.set(null);
  }

  protected confirm(): void {
    const key = this.currentKey();
    if (!key || !this.canConfirm()) return;
    const id = this.instanceId();
    const reason = this.reason.trim() || null;
    // These ask the EA to close positions: queued is not closed.
    const closes = key === 'flatten' || (key === 'triggerKillSwitch' && this.killClosePositions);
    this.submitting.set(true);

    const call = this.dispatch(key, id, reason);

    call
      .pipe(
        finalize(() => {
          this.submitting.set(false);
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          if (res.status) {
            const action = this.findAction(key);
            const label = action?.label ?? 'Command';
            if (this.ops && res.data?.commandId != null) {
              this.ops.trackCommand(id, res.data.commandId, label);
              const sent = `${label} sent — waiting for the EA's answer.`;
              if (closes) this.notify.sticky('warning', `${sent} ${FLATTEN_CHECK}`);
              else this.notify.info(sent);
            } else {
              if (closes) this.notify.sticky('warning', flattenQueued(`EA ${id}`).message);
              else this.notify.success(`${label} queued (id ${this.formatCommandId(res.data)}).`);
            }
            this.commandQueued.emit(key);
            const el = this.dialogRef?.nativeElement;
            if (el?.open) el.close();
            else this.onDialogClose();
          } else if (isApprovalPendingEnvelope(res)) {
            // Parked for a second approver; the approval interceptor already said so.
            const el = this.dialogRef?.nativeElement;
            if (el?.open) el.close();
            else this.onDialogClose();
          } else {
            if (closes) this.notify.stickyError(flattenFailure(`EA ${id}`, res).message);
            else this.notify.error(res.message ?? 'Command queue failed.');
          }
        },
        error: (e) => {
          if (closes) this.notify.stickyError(flattenFailure(`EA ${id}`, e).message);
          else this.notify.error('Command queue failed.');
        },
      });
  }

  private dispatch(
    key: ActionKey,
    instanceId: string,
    reason: string | null,
  ): Observable<ResponseData<AdminCommandQueueResult>> {
    switch (key) {
      case 'forceSafetyStop':
        return this.admin.forceSafetyStop(instanceId, { category: this.forceCategory, reason });
      case 'clearSafetyStop':
        return this.admin.clearSafetyStop(instanceId, { reason });
      case 'triggerKillSwitch':
        return this.admin.triggerKillSwitch(instanceId, {
          reason,
          closePositions: this.killClosePositions,
        });
      case 'releaseKillSwitch':
        return this.admin.releaseKillSwitch(instanceId, { reason });
      case 'flatten':
        return this.admin.flatten(instanceId, { reason });
      case 'restart':
        return this.admin.restart(instanceId, { reason });
      case 'shutdown':
        return this.admin.shutdown(instanceId, { reason });
      case 'spawn':
        return this.admin.spawn(instanceId, {
          symbol: this.spawnSymbol.trim().toUpperCase(),
          timeframe: this.spawnTimeframe,
          reason,
        });
      case 'resetCircuitBreaker':
        return this.admin.resetCircuitBreaker(instanceId, {
          scope: this.resetScope,
          symbol: this.resetScope === 'symbol' ? this.resetSymbol.trim() : null,
          reason,
        });
      case 'flushRetryQueue':
        return this.admin.flushRetryQueue(instanceId, { reason });
      case 'purgeRetryQueue':
        return this.admin.purgeRetryQueue(instanceId, { reason });
    }
  }

  private findAction(key: ActionKey): Action | null {
    return (
      this.safetyActions.find((a) => a.key === key) ??
      this.maintenanceActions.find((a) => a.key === key) ??
      null
    );
  }

  private formatCommandId(data: AdminCommandQueueResult | null): string {
    return data?.commandId != null ? String(data.commandId) : '?';
  }
}

type ActionTone = 'ok' | 'warn' | 'bad' | 'info';
type ActionKey =
  | 'forceSafetyStop'
  | 'clearSafetyStop'
  | 'triggerKillSwitch'
  | 'releaseKillSwitch'
  | 'flatten'
  | 'restart'
  | 'shutdown'
  | 'spawn'
  | 'resetCircuitBreaker'
  | 'flushRetryQueue'
  | 'purgeRetryQueue';

interface Action {
  key: ActionKey;
  label: string;
  hint: string;
  description: string;
  confirmLabel: string;
  tone: ActionTone;
}
