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

import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '../typed-confirm/typed-confirm.component';
import { typedMatches } from '../typed-confirm/typed-matches';

import { RkConsequencesComponent } from './rk-consequences.component';

/** Kit v3: an audit reason asked in the dialog. `true` = the defaults (5–1000 characters, "Reason"). */
export interface RkReasonSpec {
  readonly label?: string;
  readonly min?: number;
  readonly max?: number;
  readonly placeholder?: string;
  /** Words under the field ("It goes into the audit log."). */
  readonly hint?: string;
}

/** What `confirmedWith` carries. */
export interface RkConfirmation {
  /** The trimmed reason, or null when none was asked. */
  readonly reason: string | null;
}

let nextId = 0;

/**
 * The confirmation pattern for a consequential action (docs/design/research-ui-kit.md §10). One click never writes:
 * the button opens `app-confirm-dialog` (focus on Cancel, Escape closes) that states, in plain words, what WILL change,
 * what will NOT, and whether it can be undone (`rk-consequences`); a typed word (`app-typed-confirm`) is required when
 * `word` is set (the engine's rule for revoke / pause / halt / retire …). `confirmed` / `confirmedWith` fire only after
 * that. The caller performs the write and reports pending (`-202-approval`) / step-up / refusal in place.
 *
 * Kit v3 (all optional, backward compatible):
 *  - `reason` — an audit-reason field (min / max enforced before Confirm enables); `confirmedWith` carries it.
 *  - projected content — form fields of the action itself, shown between the consequences and the typed word;
 *    `confirmDisabled` holds Confirm while the caller's form is invalid.
 *  - `openDialog()` — open from code (`showButton: false` hides the trigger); `beforeOpen` runs a check first and a
 *    refusal (a sentence) is shown beside the button instead of opening.
 *  - `keepOpen` — the dialog stays open while `busy` and closes on its own when `busy` settles with no `error`; an
 *    `error` is shown in the dialog (role=alert) and Confirm can be pressed again. Without `keepOpen` (default) the
 *    dialog closes on confirm, as before.
 *  - `confirmTestId` (default `<testId>-confirm`), `describedBy` (why the trigger is disabled).
 */
@Component({
  selector: 'rk-confirm-action',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialogComponent, TypedConfirmComponent, RkConsequencesComponent, FormsModule],
  template: `
    @if (showButton()) {
      <button
        type="button"
        class="btn btn-sm"
        [class.btn-primary]="variant() === 'primary'"
        [class.btn-danger]="variant() === 'destructive'"
        [disabled]="disabled() || busy()"
        [attr.data-testid]="testId()"
        [attr.aria-describedby]="describedBy() ?? (refusal() ? refusalId : null)"
        (click)="openDialog()"
      >
        {{ busy() ? busyLabel() : label() }}
      </button>
    }
    @if (refusal(); as r) {
      <span class="refusal" role="status" [id]="refusalId">{{ r }}</span>
    }
    <app-confirm-dialog
      [open]="open()"
      [title]="title() ?? label()"
      [message]="summary()"
      [confirmLabel]="confirmLabel() ?? label()"
      [cancelLabel]="cancelLabel()"
      [confirmVariant]="variant() === 'destructive' ? 'destructive' : 'primary'"
      [confirmDisabled]="!canConfirm()"
      [confirmTestId]="resolvedConfirmTestId()"
      [loading]="busy()"
      (confirm)="onConfirm()"
      (cancelled)="close()"
    >
      <rk-consequences [changes]="changes()" [unchanged]="unchanged()" [undo]="undo()" />
      <ng-content />
      @if (reasonSpec(); as rs) {
        <label class="reason" [for]="reasonId">
          <span>{{ rs.label ?? 'Reason' }}</span>
          <textarea
            [id]="reasonId"
            rows="3"
            [attr.maxlength]="rs.max ?? 1000"
            [attr.placeholder]="rs.placeholder ?? null"
            [attr.aria-describedby]="reasonId + '-hint'"
            [ngModel]="reasonText()"
            (ngModelChange)="reasonText.set($event ?? '')"
            [attr.data-testid]="testId() ? testId() + '-reason' : 'rk-confirm-reason'"
          ></textarea>
          <span class="hint" [id]="reasonId + '-hint'">
            {{ rs.hint ?? 'It goes into the audit log.' }}
            {{ reasonLength() }} / {{ rs.max ?? 1000 }} characters, at least {{ rs.min ?? 5 }}.
          </span>
        </label>
      }
      @if (word()) {
        <app-typed-confirm [word]="word()!" [(typed)]="typed" />
      }
      @if (error(); as e) {
        <p class="error" role="alert" [attr.data-testid]="testId() ? testId() + '-error' : null">
          {{ e }}
        </p>
      }
    </app-confirm-dialog>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      .refusal {
        margin-left: 8px;
        font-size: 12px;
        color: var(--rk-tone-warn, var(--warning));
      }
      .reason {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin: 0 0 12px;
        font-size: 13px;
      }
      .reason textarea {
        width: 100%;
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 6px;
        padding: 6px 8px;
        background: var(--bg-primary);
        color: var(--text-primary);
        font: inherit;
        resize: vertical;
      }
      .reason textarea:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 1px;
      }
      .hint {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .error {
        margin: 8px 0 0;
        padding: 6px 10px;
        border-left: 3px solid var(--rk-tone-bad, var(--loss));
        border-radius: 6px;
        background: color-mix(in srgb, var(--rk-tone-bad, var(--loss)) 7%, transparent);
        font-size: 13px;
      }
    `,
  ],
})
export class RkConfirmActionComponent {
  readonly label = input.required<string>();
  readonly title = input<string | null>(null);
  /** One sentence: what the action does. */
  readonly summary = input.required<string>();
  readonly changes = input<readonly string[]>([]);
  readonly unchanged = input<readonly string[]>([]);
  /** "Can be undone from …" or "Cannot be undone." — always said. */
  readonly undo = input('Cannot be undone.');
  /** The typed word the engine requires (null = none). */
  readonly word = input<string | null>(null);
  readonly confirmLabel = input<string | null>(null);
  /** The safe button's words (default "Cancel"); say what staying means when "Cancel" would be ambiguous ("Keep it running"). */
  readonly cancelLabel = input('Cancel');
  readonly variant = input<'primary' | 'destructive' | 'secondary'>('secondary');
  readonly busy = input(false);
  readonly busyLabel = input('Working…');
  readonly disabled = input(false);
  readonly testId = input<string | null>(null);
  /** Id of the element that says why the button is disabled (or anything else describing it); null = none. */
  readonly describedBy = input<string | null>(null);
  /** Kit v3: an audit reason field (`true` = defaults). */
  readonly reason = input<boolean | RkReasonSpec>(false);
  /** Kit v3: hold Confirm while the caller's projected form is invalid. */
  readonly confirmDisabled = input(false);
  /** Kit v3: stay open while busy; close when busy settles with no error. */
  readonly keepOpen = input(false);
  /** Kit v3: the write's failure, shown in the dialog (with `keepOpen`). */
  readonly error = input<string | null>(null);
  /** Kit v3: a check before opening; a returned sentence is a refusal shown beside the button. */
  readonly beforeOpen = input<(() => string | null) | null>(null);
  /** Kit v3: render the trigger button (false = open from code only, via `openDialog()`). */
  readonly showButton = input(true);
  /** Kit v3: a test id on the dialog's confirm button (default `<testId>-confirm`). */
  readonly confirmTestId = input<string | null>(null);

  readonly confirmed = output<void>();
  /** Kit v3: the confirmation with what was entered (the reason). */
  readonly confirmedWith = output<RkConfirmation>();
  /** Kit v3: the dialog was dismissed without confirming. */
  readonly dismissed = output<void>();

  readonly open = signal(false);
  readonly typed = signal('');
  readonly reasonText = signal('');
  readonly refusal = signal<string | null>(null);
  readonly reasonId = `rk-confirm-reason-${++nextId}`;
  readonly refusalId = `rk-confirm-refusal-${nextId}`;

  readonly reasonSpec = computed<RkReasonSpec | null>(() => {
    const r = this.reason();
    return r === true ? {} : r || null;
  });
  readonly reasonLength = computed(() => this.reasonText().trim().length);
  readonly reasonOk = computed(() => {
    const spec = this.reasonSpec();
    if (!spec) return true;
    const n = this.reasonLength();
    return n >= (spec.min ?? 5) && n <= (spec.max ?? 1000);
  });
  readonly typedOk = computed(() => {
    const w = this.word();
    return !w || typedMatches(this.typed(), w);
  });
  readonly canConfirm = computed(
    () => this.typedOk() && this.reasonOk() && !this.confirmDisabled(),
  );
  readonly resolvedConfirmTestId = computed(
    () => this.confirmTestId() ?? (this.testId() ? `${this.testId()}-confirm` : null),
  );

  private sawBusy = false;

  constructor() {
    // keepOpen: the write settled (busy true → false); close unless it failed (the error stays on screen).
    effect(() => {
      const busy = this.busy();
      untracked(() => {
        if (!this.keepOpen() || !this.open()) {
          this.sawBusy = false;
          return;
        }
        if (busy) this.sawBusy = true;
        else if (this.sawBusy) {
          this.sawBusy = false;
          if (!this.error()) this.finish();
        }
      });
    });
  }

  /** Opens the dialog (kit v3: callable from code). A `beforeOpen` refusal is shown instead. */
  openDialog(): void {
    const check = this.beforeOpen();
    const refused = check ? check() : null;
    this.refusal.set(refused);
    if (refused) return;
    this.open.set(true);
  }

  onConfirm(): void {
    if (!this.canConfirm()) return;
    const reason = this.reasonSpec() ? this.reasonText().trim() : null;
    this.confirmed.emit();
    this.confirmedWith.emit({ reason });
    if (!this.keepOpen()) this.finish();
  }

  /** Cancel / Escape. */
  close(): void {
    const wasOpen = this.open();
    this.finish();
    if (wasOpen) this.dismissed.emit();
  }

  private finish(): void {
    this.open.set(false);
    this.typed.set('');
    this.reasonText.set('');
  }
}
