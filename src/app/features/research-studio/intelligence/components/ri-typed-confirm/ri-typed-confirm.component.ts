import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

let nextId = 0;

/**
 * A typed confirmation inside a consequential dialog (revoke a mandate, change the standing policy, pause all research):
 * the person types the exact word shown. The dialog's confirm stays disabled until it matches (the caller passes
 * `typedMatches(...)` as a problem to `app-rs-reason-dialog`).
 */
@Component({
  selector: 'app-ri-typed-confirm',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <label class="col" [for]="id">
      <span>
        Type <code>{{ word() }}</code> to confirm
      </span>
      <input
        class="input"
        [id]="id"
        autocomplete="off"
        spellcheck="false"
        [ngModel]="typed()"
        (ngModelChange)="typed.set($event)"
        data-testid="ri-typed-confirm"
      />
    </label>
  `,
})
export class RiTypedConfirmComponent {
  readonly word = input.required<string>();
  readonly typed = model('');
  readonly id = `ri-typed-${++nextId}`;
}
