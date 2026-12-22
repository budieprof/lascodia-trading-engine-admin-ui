import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '../typed-confirm/typed-confirm.component';
import { typedMatches } from '../typed-confirm/typed-matches';

/**
 * The confirmation pattern for a consequential action (docs/design/research-ui-kit.md §10). One click never writes:
 * the button opens `app-confirm-dialog` (focus on Cancel, Escape closes) that states, in plain words, what WILL change,
 * what will NOT, and whether it can be undone; a typed word (`app-typed-confirm`) is required when `word` is set (the
 * engine's rule for revoke / pause / halt / retire …). `confirmed` fires only after that. The caller performs the write
 * and reports pending (`-202-approval`) / step-up / refusal in place.
 *
 * Use `app-rs-reason-dialog` instead when the engine also needs an audit reason.
 */
@Component({
  selector: 'rk-confirm-action',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ConfirmDialogComponent, TypedConfirmComponent],
  template: `
    <button
      type="button"
      class="btn btn-sm"
      [class.btn-primary]="variant() === 'primary'"
      [class.btn-danger]="variant() === 'destructive'"
      [disabled]="disabled() || busy()"
      [attr.data-testid]="testId()"
      [attr.aria-describedby]="describedBy()"
      (click)="open.set(true)"
    >
      {{ busy() ? busyLabel() : label() }}
    </button>
    <app-confirm-dialog
      [open]="open()"
      [title]="title() ?? label()"
      [message]="summary()"
      [confirmLabel]="confirmLabel() ?? label()"
      [confirmVariant]="variant() === 'destructive' ? 'destructive' : 'primary'"
      [confirmDisabled]="!typedOk()"
      [loading]="busy()"
      (confirm)="onConfirm()"
      (cancelled)="close()"
    >
      <dl class="cons">
        @if (changes().length) {
          <dt>What changes</dt>
          @for (c of changes(); track $index) {
            <dd>{{ c }}</dd>
          }
        }
        @if (unchanged().length) {
          <dt>What does not change</dt>
          @for (c of unchanged(); track $index) {
            <dd>{{ c }}</dd>
          }
        }
        <dt>Undo</dt>
        <dd>{{ undo() }}</dd>
      </dl>
      @if (word()) {
        <app-typed-confirm [word]="word()!" [(typed)]="typed" />
      }
    </app-confirm-dialog>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      .cons {
        margin: 8px 0 12px;
        display: grid;
        gap: 2px;
        font-size: 13px;
      }
      .cons dt {
        margin-top: 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .cons dd {
        margin: 0;
        padding-left: 12px;
        position: relative;
      }
      .cons dd::before {
        content: '–';
        position: absolute;
        left: 0;
        color: var(--text-tertiary);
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
  readonly variant = input<'primary' | 'destructive' | 'secondary'>('secondary');
  readonly busy = input(false);
  readonly busyLabel = input('Working…');
  readonly disabled = input(false);
  readonly testId = input<string | null>(null);
  /** Id of the element that says why the button is disabled (or anything else describing it); null = none. */
  readonly describedBy = input<string | null>(null);
  readonly confirmed = output<void>();

  readonly open = signal(false);
  readonly typed = signal('');
  readonly typedOk = computed(() => {
    const w = this.word();
    return !w || typedMatches(this.typed(), w);
  });

  onConfirm(): void {
    if (!this.typedOk()) return;
    this.confirmed.emit();
    this.close();
  }

  close(): void {
    this.open.set(false);
    this.typed.set('');
  }
}
