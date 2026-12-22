import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

let nextId = 0;

/** True when what was typed is exactly the word asked for (surrounding spaces ignored, case kept). */
export function typedMatches(typed: string | null | undefined, expected: string): boolean {
  return (typed ?? '').trim() === expected;
}

/**
 * A typed confirmation inside a consequential dialog (revoke a mandate, pause all research, change a person's objective
 * version, seal a record …): the person types the exact word shown. The dialog's confirm stays disabled until it matches
 * — the caller passes the mismatch as a problem to `app-rs-reason-dialog` (`typedMatches`). One component for Research
 * Intelligence and Portfolio Intelligence (it replaced `app-ri-typed-confirm` and `app-pi-typed-confirm`). Inline styles,
 * so it renders the same inside and outside any feature area (and in host specs, which do not resolve `styleUrls`).
 */
@Component({
  selector: 'app-typed-confirm',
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
        data-testid="typed-confirm"
      />
    </label>
  `,
})
export class TypedConfirmComponent {
  readonly word = input.required<string>();
  readonly typed = model('');
  readonly id = `typed-confirm-${++nextId}`;
}
