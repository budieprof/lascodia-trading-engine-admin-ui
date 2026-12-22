import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { REASON_MAX, REASON_MIN, reasonProblem } from '../../model/panel-state';

let nextId = 0;

/**
 * (Research Studio copy of the market-data integrity reason dialog.) The confirm step of every audited Studio change
 * (bindings, quarantines, policy, operator switches): what will happen, the caller's extra
 * fields (projected), a mandatory reason for the audit log, and the engine's refusal shown in place. Nothing is sent
 * from one click: the confirm button stays disabled until the reason (and the caller's `problems`) are fine, focus
 * starts on the first field (there is no Enter-to-submit), Escape / the backdrop / Cancel close it unless a call is in
 * flight, and focus returns to the trigger (`appModalA11y`).
 */
@Component({
  selector: 'app-rs-reason-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalA11yDirective],
  template: `
    @if (open()) {
      <div class="overlay" role="presentation" (click)="cancel()">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          tabindex="-1"
          [attr.aria-labelledby]="titleId"
          [attr.aria-describedby]="bodyId"
          appModalA11y
          (dismiss)="cancel()"
          (click)="$event.stopPropagation()"
          (keydown)="$event.stopPropagation()"
          data-testid="rs-reason-dialog"
        >
          <h2 class="title" [id]="titleId">{{ title() }}</h2>
          <div class="body" [id]="bodyId">
            @if (message()) {
              <p class="message">{{ message() }}</p>
            }
            <ng-content />
          </div>
          <label class="field">
            <span class="label">{{ reasonLabel() }} <span class="req">(required)</span></span>
            <textarea
              class="input"
              rows="3"
              [attr.maxlength]="max()"
              [attr.aria-invalid]="touched() && !!reasonError()"
              [attr.aria-describedby]="hintId"
              [ngModel]="reason()"
              (ngModelChange)="reason.set($event); touched.set(true)"
              data-testid="rs-reason"
            ></textarea>
            <span class="hint" [id]="hintId">
              {{ min() }}–{{ max() }} characters, kept in the audit log ·
              {{ reason().trim().length }}/{{ max() }}
            </span>
          </label>
          @if (touched() && reasonError()) {
            <p class="problem">{{ reasonError() }}</p>
          }
          @for (p of problems(); track p) {
            <p class="problem">{{ p }}</p>
          }
          @if (error()) {
            <p class="refusal" role="alert" data-testid="rs-reason-error">{{ error() }}</p>
          }
          <div class="actions">
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="busy()"
              [attr.data-autofocus]="focusCancel() ? '' : null"
              (click)="cancel()"
              data-testid="rs-reason-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              class="btn"
              [class.btn-primary]="tone() === 'primary'"
              [class.btn-danger]="tone() === 'danger'"
              [disabled]="!canConfirm()"
              (click)="confirm()"
              data-testid="rs-reason-confirm"
            >
              {{ busy() ? 'Sending…' : confirmLabel() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .overlay {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.4);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
        padding: var(--space-4);
      }
      .dialog {
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg);
        width: min(100%, 520px);
        max-height: calc(100vh - 2 * var(--space-4));
        overflow-y: auto;
        padding: var(--space-5);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .title {
        margin: 0;
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
      }
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .message {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-secondary);
        line-height: 1.5;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .label {
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        color: var(--text-secondary);
      }
      .req,
      .hint {
        color: var(--text-tertiary);
        font-size: var(--text-xs);
        font-weight: normal;
      }
      .input {
        padding: 7px 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font: inherit;
        font-size: var(--text-sm);
        resize: vertical;
      }
      .input:focus {
        border-color: var(--accent);
        outline: none;
      }
      .input[aria-invalid='true'] {
        border-color: var(--loss);
      }
      .problem,
      .refusal {
        margin: 0;
        font-size: var(--text-xs);
        color: var(--loss);
      }
      .refusal {
        padding: var(--space-2) var(--space-3);
        background: rgba(255, 59, 48, 0.08);
        border-radius: var(--radius-sm);
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
      }
      .btn {
        padding: 7px 14px;
        border-radius: var(--radius-full);
        font: inherit;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        border: 1px solid transparent;
        cursor: pointer;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .btn-secondary {
        background: transparent;
        border-color: var(--border);
        color: var(--text-primary);
      }
      .btn-primary {
        background: var(--accent);
        color: #fff;
      }
      .btn-danger {
        background: var(--loss);
        color: var(--loss-contrast, #fff);
      }
    `,
  ],
})
export class ReasonDialogComponent {
  readonly open = input(false);
  readonly title = input('Confirm');
  readonly message = input('');
  readonly confirmLabel = input('Confirm');
  readonly tone = input<'primary' | 'danger'>('primary');
  readonly reasonLabel = input('Reason');
  readonly min = input(REASON_MIN);
  readonly max = input(REASON_MAX);
  /** Problems with the caller's own fields; any keeps the confirm button disabled. */
  readonly problems = input<readonly string[]>([]);
  /**
   * Opt-in: keeps the confirm button disabled WITHOUT printing a problem — for a typed word that is not typed yet (its
   * problem is shown only once something wrong is typed, never as an error on opening). Default false: unchanged.
   */
  readonly blocked = input(false);
  /** Opt-in: initial focus on Cancel (the SAFE button) for a consequential action. Default false: unchanged. */
  readonly focusCancel = input(false);
  /** A call is in flight. */
  readonly busy = input(false);
  /** The engine's refusal of the last attempt. */
  readonly error = input<string | null>(null);

  /** The reason as entered. */
  readonly confirmed = output<string>();
  readonly cancelled = output<void>();

  private readonly uid = nextId++;
  protected readonly titleId = `rs-reason-title-${this.uid}`;
  protected readonly bodyId = `rs-reason-body-${this.uid}`;
  protected readonly hintId = `rs-reason-hint-${this.uid}`;

  readonly reason = signal('');
  readonly touched = signal(false);
  readonly reasonError = computed(() => reasonProblem(this.reason(), this.min(), this.max()));
  readonly canConfirm = computed(
    () => !this.busy() && !this.reasonError() && this.problems().length === 0 && !this.blocked(),
  );

  constructor() {
    // Every opening starts with an empty reason.
    effect(() => {
      if (this.open())
        untracked(() => {
          this.reason.set('');
          this.touched.set(false);
        });
    });
  }

  confirm(): void {
    this.touched.set(true);
    if (!this.canConfirm()) return;
    this.confirmed.emit(this.reason().trim());
  }

  cancel(): void {
    if (this.busy()) return;
    this.cancelled.emit();
  }
}
