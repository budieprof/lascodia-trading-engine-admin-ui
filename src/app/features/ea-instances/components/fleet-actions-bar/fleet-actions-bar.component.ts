import {
  ChangeDetectionStrategy,
  Component,
  ChangeDetectorRef,
  ElementRef,
  EventEmitter,
  Output,
  ViewChild,
  ViewEncapsulation,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize, type Observable } from 'rxjs';

import { EAAdminService } from '@core/services/ea-admin.service';
import { NotificationService } from '@core/notifications/notification.service';
import type { AdminFleetCommandResult, ResponseData } from '@core/api/api.types';
import {
  DropdownMenuComponent,
  type DropdownMenuItem,
} from '@shared/components/ui/dropdown-menu/dropdown-menu.component';
import { FLATTEN_CHECK, flattenFailure } from '@shared/utils/flatten-outcome';
import { isApprovalPendingEnvelope } from '@core/auth/approval.interceptor';
import { EaReadOnlyNoteComponent, injectEaCanOperate } from '../../ea-write-access';

/**
 * Fleet-bulk operations bar for the EA-instances list page.  Exposes seven
 * actions that fan out across every live EA instance (same liveness filter
 * the engine uses: Active + heartbeat within 10 min).  Recovery / reset
 * actions stay as visible buttons; the actions that halt, flatten or bounce
 * the fleet live behind a single "Fleet actions" menu so a row of red
 * buttons is not sitting one mis-click away from a fleet-wide flatten.
 * Each action opens an inline confirm dialog with a required reason on
 * destructive variants and an explicit "type FLEET" gate on the kill-switch
 * + flatten actions — the blast radius is the entire fleet, so accidental
 * clicks must be impossible.
 *
 * Mirrors the structure of EAControlPanelComponent but pointed at the
 * /admin/ea/all/... endpoints; result envelope reports targeted/queued
 * counts so the dashboard can show "Queued for N instances".
 */
@Component({
  selector: 'app-fleet-actions-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Encapsulation None (chosen for the dialog's ::backdrop rule) makes these
  // styles GLOBAL, so every selector is scoped under the host tag: bare
  // `.btn`, `.actions`, `.modal`, `.muted` and `code` used to restyle every
  // page visited after this one (a `<td class="actions">` turned into a flex
  // box).  The <dialog> stays a DOM descendant of the host in the top layer,
  // so `app-fleet-actions-bar .modal-dialog::backdrop` still matches.
  encapsulation: ViewEncapsulation.None,
  imports: [FormsModule, DropdownMenuComponent, EaReadOnlyNoteComponent],
  template: `
    <section class="bar" aria-label="Fleet bulk operations">
      <div class="bar-head">
        <h3>Fleet ops</h3>
        <span class="meta muted">
          Targets every live instance (Active · heartbeat within 10 min).
        </span>
      </div>

      <!-- Gaps round 2: an ea.read-only viewer sees the bar's scope, not its controls (every action is a write). -->
      @if (!canOperate()) {
        <app-ea-read-only-note what="the fleet" testId="fleet-actions" />
      } @else {
        <div class="actions">
          @for (action of visibleActions; track action.key) {
            <button
              type="button"
              class="action"
              (click)="openDialog(action.key)"
              [disabled]="submitting()"
            >
              {{ action.label }}
            </button>
          }

          <ui-dropdown-menu [items]="menuItems" (itemClick)="onMenuAction($event)">
            <span class="action action-menu" [class.is-disabled]="submitting()">
              Fleet actions
              <span class="chevron" aria-hidden="true">▾</span>
            </span>
          </ui-dropdown-menu>
        </div>
      }

      <!--
        Native <dialog> + showModal() promotes the element into the browser's
        top layer regardless of ancestor transforms, filters, or CSS
        containment — common admin-layout shells stack one of these and would
        otherwise turn position:fixed into position:absolute relative to the
        transformed ancestor.  cancel.preventDefault() lets us route ESC
        through the same close handler so submitting() can suppress dismissal.
      -->
      <dialog
        #dialog
        class="modal-dialog"
        aria-labelledby="fleet-action-title"
        (close)="onDialogClose()"
        (cancel)="$event.preventDefault(); closeDialog()"
      >
        @let action = currentAction();
        <!-- Rendered only while open. The native <dialog> already is the modal dialog (showModal()
             gives it the role and aria-modal); an always-present inner role=dialog read as a
             second, hidden dialog on the page. -->
        @if (action) {
          <div class="modal">
            <header class="modal-head">
              <h2 id="fleet-action-title">Fleet · {{ action.label }}</h2>
              <button type="button" class="close-btn" (click)="closeDialog()" aria-label="Close">
                ×
              </button>
            </header>

            <p class="modal-target">
              <strong>Fleet-wide action.</strong> Will queue
              <code>{{ action.commandType }}</code> for every live EA instance.
            </p>
            <p class="modal-desc">{{ action.description }}</p>

            @switch (currentKey()) {
              @case ('safetyStop') {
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
                      CAS_EXHAUSTION — auto-clears with contention
                    </option>
                  </select>
                </label>
              }
              @case ('killSwitch') {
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
                      [(ngModel)]="resetSymbol"
                      placeholder="EURUSD"
                      class="mono"
                      autocomplete="off"
                    />
                  </label>
                }
              }
            }

            @if (action.tone === 'bad') {
              <p class="warning">
                ⚠ Fleet-wide destructive action. Type <code>FLEET</code> to enable.
              </p>
              <label class="field">
                <span>Confirmation</span>
                <input
                  type="text"
                  [(ngModel)]="confirmWord"
                  placeholder="Type FLEET"
                  class="mono"
                  autocomplete="off"
                />
              </label>
            }

            <label class="field">
              <span>Reason {{ action.tone === 'bad' ? '(required)' : '(optional)' }}</span>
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
      app-fleet-actions-bar .bar {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--space-3);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      app-fleet-actions-bar .bar-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--space-3);
      }
      app-fleet-actions-bar .bar-head h3 {
        margin: 0;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      app-fleet-actions-bar .meta {
        font-size: var(--text-xs);
      }
      app-fleet-actions-bar .muted {
        color: var(--text-tertiary);
      }
      app-fleet-actions-bar .actions {
        display: flex;
        gap: var(--space-2);
        flex-wrap: wrap;
      }
      app-fleet-actions-bar .action {
        padding: 6px 12px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
      }
      app-fleet-actions-bar .action:hover:not(:disabled) {
        background: var(--bg-tertiary, rgba(0, 113, 227, 0.06));
      }
      app-fleet-actions-bar .action:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      /* The menu trigger is projected into the dropdown's own role=button
         wrapper, so it is a span styled like its sibling buttons. */
      app-fleet-actions-bar .action-menu {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        line-height: 1.4;
      }
      app-fleet-actions-bar .action-menu .chevron {
        font-size: 10px;
        color: var(--text-tertiary);
      }
      app-fleet-actions-bar .action-menu.is-disabled {
        opacity: 0.55;
        pointer-events: none;
      }
      /*
        <dialog> + showModal() promotes the element into the browser's top
        layer.  UA defaults centre via position:fixed + inset:0 + margin:auto
        + width:fit-content + max-width:calc(...) — but our earlier override
        of max-width/max-height removed those constraints and the dialog
        anchored at top-left.  This block re-states centring explicitly so
        we're not at the mercy of which UA defaults we accidentally clobber.
      */
      app-fleet-actions-bar .modal-dialog {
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
      app-fleet-actions-bar .modal-dialog::backdrop {
        background: rgba(0, 0, 0, 0.45);
      }
      app-fleet-actions-bar .modal {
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
      app-fleet-actions-bar .modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      app-fleet-actions-bar .modal-head h2 {
        margin: 0;
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
      }
      app-fleet-actions-bar .close-btn {
        background: none;
        border: none;
        font-size: 24px;
        color: var(--text-secondary);
        cursor: pointer;
      }
      app-fleet-actions-bar .modal-target {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-secondary);
      }
      app-fleet-actions-bar .modal-desc {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      app-fleet-actions-bar .warning {
        margin: 0;
        padding: 10px 12px;
        background: rgba(255, 59, 48, 0.08);
        border-left: 3px solid #ff3b30;
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        color: var(--tone-red);
      }
      app-fleet-actions-bar .warning code {
        background: rgba(0, 0, 0, 0.08);
        padding: 1px 4px;
        border-radius: 3px;
        font-family: var(--font-mono);
      }
      app-fleet-actions-bar code {
        background: rgba(0, 0, 0, 0.05);
        padding: 1px 4px;
        border-radius: 3px;
        font-family: var(--font-mono);
        font-size: var(--text-xs);
      }
      app-fleet-actions-bar .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      app-fleet-actions-bar .field.check {
        flex-direction: row;
        align-items: center;
      }
      app-fleet-actions-bar .field > span {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
      }
      app-fleet-actions-bar .field input,
      app-fleet-actions-bar .field select,
      app-fleet-actions-bar .field textarea {
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
      }
      app-fleet-actions-bar .field textarea {
        resize: vertical;
        min-height: 48px;
        font-family: inherit;
      }
      app-fleet-actions-bar .mono {
        font-family: var(--font-mono);
      }
      app-fleet-actions-bar .modal-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-3);
      }
      app-fleet-actions-bar .btn {
        padding: 8px 18px;
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        cursor: pointer;
        border: 1px solid transparent;
      }
      app-fleet-actions-bar .btn[data-tone='warn'] {
        background: #ff9500;
        color: #fff;
        border-color: #ff9500;
      }
      app-fleet-actions-bar .btn[data-tone='bad'] {
        background: #ff3b30;
        color: #fff;
        border-color: #ff3b30;
      }
      app-fleet-actions-bar .btn[data-tone='ok'] {
        background: #34c759;
        color: #fff;
        border-color: #34c759;
      }
      app-fleet-actions-bar .btn[data-tone='info'] {
        background: var(--accent);
        color: #fff;
        border-color: var(--accent);
      }
      app-fleet-actions-bar .btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      app-fleet-actions-bar .btn-secondary {
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border);
      }
    `,
  ],
})
export class FleetActionsBarComponent {
  @Output() readonly commandQueued = new EventEmitter<string>();
  @ViewChild('dialog') private dialogRef!: ElementRef<HTMLDialogElement>;

  private readonly admin = inject(EAAdminService);
  /** Gaps round 2: every fleet action is a write (`access.operator`). */
  protected readonly canOperate = injectEaCanOperate();
  private readonly notify = inject(NotificationService);
  private readonly cdr = inject(ChangeDetectorRef);

  protected readonly actions: readonly FleetAction[] = [
    {
      key: 'safetyStop',
      label: 'Safety stop (all)',
      commandType: 'ForceSafetyStop',
      description:
        'Force every live EA instance into SAFETY_STOP. Default COMPLIANCE category requires manual recovery; other categories auto-clear when their condition lifts.',
      confirmLabel: 'Safety stop fleet',
      tone: 'warn',
    },
    {
      key: 'clearSafetyStop',
      label: 'Clear safety stop (all)',
      commandType: 'ClearSafetyStop',
      description:
        'Clear COMPLIANCE safety stops across every live EA instance. No-op on instances that are already RUNNING.',
      confirmLabel: 'Clear all',
      tone: 'ok',
    },
    {
      key: 'killSwitch',
      label: 'Kill switch (all)',
      commandType: 'TriggerKillSwitch',
      description:
        'Trigger kill-switch on every live EA: halts, and asks to close the positions (check in MT5). Requires explicit Release kill switch per instance to resume.',
      confirmLabel: 'Kill fleet',
      tone: 'bad',
    },
    {
      key: 'releaseKillSwitch',
      label: 'Release kill switch (all)',
      commandType: 'ReleaseKillSwitch',
      description:
        'Lift the kill-switch across every live EA. Does NOT re-open positions that were closed.',
      confirmLabel: 'Release all',
      tone: 'ok',
    },
    {
      key: 'flatten',
      label: 'Flatten (all)',
      commandType: 'FlattenInstance',
      description:
        'Ask every live EA to close every position at market (check in MT5 that they closed). Kill / safety state unchanged. Use for fleet-wide flat-and-continue (news event, scheduled flatten).',
      confirmLabel: 'Flatten fleet',
      tone: 'bad',
    },
    {
      key: 'resetCircuitBreaker',
      label: 'Reset breakers (all)',
      commandType: 'ResetCircuitBreaker',
      description:
        'Reset tripped circuit-breaker counters across every live EA. Does NOT bypass the underlying loss / drawdown — re-trip is immediate if the cause is still active.',
      confirmLabel: 'Reset all breakers',
      tone: 'info',
    },
    {
      key: 'restart',
      label: 'Restart (all)',
      commandType: 'RestartInstance',
      description:
        'In-place restart of every live EA via ChartApplyTemplate. Each chart deinitalizes (REASON_TEMPLATE), reloads the .ex5 from disk, and runs OnInit on the fresh binary — the standard post-deploy fleet refresh. Open positions and trailing stops survive (the broker holds them); the EA reconciles back on OnInit. v8.47.175 config overrides on each instance are replayed from disk so operator-pushed shadows persist.\n\nFirst-time-after-upgrade caveat: an EA upgraded from a pre-Phase-10 build has no chart template seeded yet — its first restart ack reads "template not seeded; detach + re-attach manually once". Subsequent restarts work normally.',
      confirmLabel: 'Restart fleet',
      tone: 'warn',
    },
  ];

  /**
   * Recovery / reset actions (tone ok + info) are safe to leave one click
   * away.  Everything that halts, closes or bounces the fleet (tone warn +
   * bad) is collapsed into the menu; each still goes through openDialog()
   * and the same confirm gates.
   */
  protected readonly visibleActions: readonly FleetAction[] = this.actions.filter(
    (a) => a.tone === 'ok' || a.tone === 'info',
  );

  protected readonly menuItems: DropdownMenuItem[] = this.actions
    .filter((a) => a.tone === 'warn' || a.tone === 'bad')
    .map((a) => ({ label: a.label, action: a.key, destructive: true }));

  protected onMenuAction(action: string): void {
    // The menu emits a plain string; only accept keys we actually registered
    // so a stale/foreign action can never reach dispatch().
    const match = this.actions.find((a) => a.key === action);
    if (match) this.openDialog(match.key);
  }

  protected readonly open = signal(false);
  protected readonly currentKey = signal<FleetKey | null>(null);
  protected readonly submitting = signal(false);

  protected reason = '';
  protected forceCategory: 'COMPLIANCE' | 'INFRA' | 'DAILY_RESET' | 'CAS_EXHAUSTION' = 'COMPLIANCE';
  protected killClosePositions = true;
  protected resetScope: 'symbol' | 'fleet' | 'both' = 'both';
  protected resetSymbol = '';
  protected confirmWord = '';

  protected currentAction(): FleetAction | null {
    const key = this.currentKey();
    return key ? (this.actions.find((a) => a.key === key) ?? null) : null;
  }

  protected canConfirm(): boolean {
    const action = this.currentAction();
    if (!action) return false;
    if (action.tone === 'bad') {
      if (this.confirmWord.trim() !== 'FLEET') return false;
      if (!this.reason.trim()) return false;
    }
    if (
      action.key === 'resetCircuitBreaker' &&
      this.resetScope === 'symbol' &&
      !this.resetSymbol.trim()
    ) {
      return false;
    }
    return true;
  }

  protected openDialog(key: FleetKey): void {
    if (!this.canOperate()) return;
    this.reason = '';
    this.forceCategory = 'COMPLIANCE';
    this.killClosePositions = true;
    this.resetScope = 'both';
    this.resetSymbol = '';
    this.confirmWord = '';
    this.currentKey.set(key);
    this.open.set(true);
    // Defer until *ngIf binding renders the <dialog>; showModal() needs the
    // element to be in the DOM and not already open.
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
    const reason = this.reason.trim() || null;
    // These ask every EA to close positions: queued is not closed.
    const closes = key === 'flatten' || (key === 'killSwitch' && this.killClosePositions);
    this.submitting.set(true);
    this.dispatch(key, reason)
      .pipe(
        finalize(() => {
          this.submitting.set(false);
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          if (res.status) {
            const queued = res.data?.queued ?? 0;
            const targeted = res.data?.targeted ?? 0;
            const text = `Fleet ${key}: queued for ${queued} of ${targeted} live instance(s).`;
            if (closes && targeted === 0) {
              this.notify.sticky(
                'warning',
                `Fleet ${key}: no live EA instance, so there was nothing to close and nothing was sent. An account without a live EA may still hold positions: check in MT5.`,
              );
            } else if (closes && queued < targeted) {
              this.notify.stickyError(
                `${text} The others were NOT asked to close: close their positions by hand in MT5. ${FLATTEN_CHECK}`,
              );
            } else {
              if (closes) this.notify.sticky('warning', `${text} ${FLATTEN_CHECK}`);
              else this.notify.success(text);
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
            if (closes) this.notify.stickyError(flattenFailure('the fleet', res).message);
            else this.notify.error(res.message ?? 'Fleet command failed.');
          }
        },
        error: (e) => {
          if (closes) this.notify.stickyError(flattenFailure('the fleet', e).message);
          else this.notify.error('Fleet command failed.');
        },
      });
  }

  private dispatch(
    key: FleetKey,
    reason: string | null,
  ): Observable<ResponseData<AdminFleetCommandResult>> {
    switch (key) {
      case 'safetyStop':
        return this.admin.fleetSafetyStop({ category: this.forceCategory, reason });
      case 'clearSafetyStop':
        return this.admin.fleetClearSafetyStop({ reason });
      case 'killSwitch':
        return this.admin.fleetKillSwitch({ reason, closePositions: this.killClosePositions });
      case 'releaseKillSwitch':
        return this.admin.fleetReleaseKillSwitch({ reason });
      case 'flatten':
        return this.admin.fleetFlatten({ reason });
      case 'resetCircuitBreaker':
        return this.admin.fleetResetCircuitBreaker({
          scope: this.resetScope,
          symbol: this.resetScope === 'symbol' ? this.resetSymbol.trim() : null,
          reason,
        });
      case 'restart':
        return this.admin.fleetRestart({ reason });
    }
  }
}

type FleetTone = 'ok' | 'warn' | 'bad' | 'info';
type FleetKey =
  | 'safetyStop'
  | 'clearSafetyStop'
  | 'killSwitch'
  | 'releaseKillSwitch'
  | 'flatten'
  | 'resetCircuitBreaker'
  | 'restart';

interface FleetAction {
  key: FleetKey;
  label: string;
  commandType: string;
  description: string;
  confirmLabel: string;
  tone: FleetTone;
}
