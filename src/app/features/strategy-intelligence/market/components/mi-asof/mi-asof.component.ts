import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
  effect,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { utcStamp } from '@shared/components/research-kit';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

/**
 * The as-of control. Every SX-2 read accepts `asOf` (records, record, detector errors, versions, and since gap G2 the
 * decline flags and comparisons too): it writes `?asOf=` via `asOfChange` and shows the warn chip "Viewing as known at …"
 * with "Back to now".
 */
@Component({
  selector: 'mi-asof',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <div class="asof" data-testid="mi-asof">
      @if (asOf()) {
        <span class="chip warn" role="status" data-testid="mi-asof-active"
          >▲ Viewing as known at {{ stamp(asOf()) }}</span
        >
        <button
          type="button"
          class="btn btn-sm"
          data-testid="mi-asof-now"
          (click)="asOfChange.emit(null)"
        >
          Back to now
        </button>
      }
      <label class="f">
        <span>As of (UTC)</span>
        <input
          type="datetime-local"
          class="input input-sm"
          [(ngModel)]="draft"
          name="asof"
          data-testid="mi-asof-input"
        />
      </label>
      <button type="button" class="btn btn-sm" data-testid="mi-asof-apply" (click)="apply()">
        View as of
      </button>
      @if (problem()) {
        <span class="err" role="alert">{{ problem() }}</span>
      }
    </div>
  `,
  styles: [
    `
      .asof {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 8px;
        font-size: 12.5px;
      }
      .f {
        display: inline-flex;
        flex-direction: column;
        gap: 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .chip {
        display: inline-flex;
        align-items: center;
        min-height: 22px;
        padding: 1px 8px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        border: 1px solid var(--rk-hairline, var(--border));
        color: var(--text-secondary);
      }
      .chip.warn {
        color: var(--rk-tone-warn, var(--warning));
        background: color-mix(in srgb, var(--rk-tone-warn, #8f5300) 11%, transparent);
        border-color: color-mix(in srgb, var(--rk-tone-warn, #8f5300) 30%, transparent);
      }
      .muted {
        color: var(--text-secondary);
      }
      .err {
        color: var(--rk-tone-bad, var(--loss));
      }
    `,
  ],
})
export class MiAsofComponent {
  readonly asOf = input<string | null>(null);
  readonly asOfChange = output<string | null>();
  draft = '';
  readonly problem = signal<string | null>(null);
  readonly stamp = utcStamp;
  readonly hasValue = computed(() => !!this.asOf());

  constructor() {
    effect(() => {
      const a = this.asOf();
      this.draft = a ? new Date(a).toISOString().slice(0, 16) : '';
    });
  }

  apply(): void {
    if (!this.draft) {
      this.asOfChange.emit(null);
      return;
    }
    const iso = asOfIso(this.draft);
    if (!iso) {
      this.problem.set('"As of" is not a valid date and time.');
      return;
    }
    this.problem.set(null);
    this.asOfChange.emit(iso);
  }
}
