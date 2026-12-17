import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

let nextId = 0;

/**
 * A typed confirmation inside a consequential dialog (a person's objective version): the person types the exact word
 * shown; the dialog's confirm stays disabled until it matches (the caller passes the mismatch as a problem to
 * `app-rs-reason-dialog`). Same behaviour as Research Intelligence's `app-ri-typed-confirm` (feat/ri-console, not on
 * main yet) — fold the two into one shared component when that branch merges.
 */
@Component({
  selector: 'app-pi-typed-confirm',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styles: [
    `
      label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 0.85rem;
      }
      input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 5px 8px;
        background: transparent;
        color: inherit;
        font: inherit;
        max-width: 100%;
      }
      input:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
      }
    `,
  ],
  template: `
    <label [for]="id">
      <span>
        Type <code>{{ word() }}</code> to confirm
      </span>
      <input
        [id]="id"
        autocomplete="off"
        spellcheck="false"
        [ngModel]="typed()"
        (ngModelChange)="typed.set($event)"
        data-testid="pi-typed-confirm"
      />
    </label>
  `,
})
export class PiTypedConfirmComponent {
  readonly word = input.required<string>();
  readonly typed = model('');
  readonly id = `pi-typed-${++nextId}`;
}
