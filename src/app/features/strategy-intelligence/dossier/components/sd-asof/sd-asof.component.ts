import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

import { RkChipComponent, utcStamp } from '@shared/components/research-kit';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

/**
 * The as-of line (kit §3 "ONE as-of / source line"): when an instant is set, a warn chip "Viewing as known at …" and
 * "Back to now"; with `withForm`, the UTC instant input and its Apply. The page writes the instant to the URL (`?asOf=`)
 * and carries it on every link out. `read` is when the page read the engine (shown when no as-of is set).
 */
@Component({
  selector: 'app-sd-asof',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  styleUrls: ['../../styles/sd.scss', '../../../../research-studio/styles/rs-ops.scss'],
  template: `
    <div class="sd-asof" role="group" aria-label="As of">
      @if (value(); as v) {
        <span [attr.data-testid]="shownTestId()">
          <rk-chip
            tone="warn"
            [label]="'Viewing as known at ' + stamp(v) + ' — only what was known then'"
          />
        </span>
        <button type="button" class="btn btn-sm" (click)="now()" [attr.data-testid]="nowTestId()">
          Back to now
        </button>
      } @else if (read()) {
        <span>as of {{ stamp(read()) }} (read now){{ source() ? ' · ' + source() : '' }}</span>
      }
      @if (withForm()) {
        <form class="sd-toolbar" (submit)="$event.preventDefault(); apply()">
          <label>
            As of (UTC, optional)
            <input
              class="input"
              type="datetime-local"
              name="asof"
              [value]="local()"
              (input)="draft.set($any($event.target).value)"
              [attr.data-testid]="inputTestId()"
            />
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
        </form>
      }
    </div>
  `,
})
export class SdAsOfComponent {
  /** The ISO instant in use (null = now). */
  readonly value = input<string | null>(null);
  readonly read = input<string | null>(null);
  readonly source = input<string | null>(null);
  readonly withForm = input(true);
  readonly inputTestId = input<string | null>(null);
  readonly shownTestId = input<string | null>(null);
  readonly nowTestId = input<string | null>(null);
  readonly changed = output<string | null>();

  readonly draft = signal<string | null>(null);
  readonly local = computed(() => this.draft() ?? (this.value() ?? '').slice(0, 16));

  stamp(iso: string | null): string {
    return utcStamp(iso);
  }

  apply(): void {
    this.changed.emit(asOfIso(this.local()));
  }

  now(): void {
    this.draft.set('');
    this.changed.emit(null);
  }
}
