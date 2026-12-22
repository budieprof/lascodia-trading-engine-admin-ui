import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * "What changes / what does not change / undo" (docs/design/research-ui-kit.md §10): the one list style every
 * confirmation uses (kit v3 — it had been copied into four components). Plain words, one item per line.
 */
@Component({
  selector: 'rk-consequences',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="cons" [attr.data-testid]="testId()">
      @if (changes().length) {
        <dt>{{ changesLabel() }}</dt>
        @for (c of changes(); track $index) {
          <dd>{{ c }}</dd>
        }
      }
      @if (unchanged().length) {
        <dt>{{ unchangedLabel() }}</dt>
        @for (c of unchanged(); track $index) {
          <dd>{{ c }}</dd>
        }
      }
      @if (undo()) {
        <dt>Undo</dt>
        <dd>{{ undo() }}</dd>
      }
    </dl>
  `,
  styles: [
    `
      :host {
        display: block;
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
        overflow-wrap: anywhere;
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
export class RkConsequencesComponent {
  readonly changes = input<readonly string[]>([]);
  readonly unchanged = input<readonly string[]>([]);
  /** "Can be undone from …" or "Cannot be undone." — null hides the row. */
  readonly undo = input<string | null>(null);
  readonly changesLabel = input('What changes');
  readonly unchangedLabel = input('What does not change');
  readonly testId = input<string | null>(null);
}
