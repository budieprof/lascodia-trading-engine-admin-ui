import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { Pager } from '@core/api/api.types';
import { num } from '@shared/components/research-kit';

/**
 * The engine's pager under an SX-4 list: "1–50 of 230 records · page 1 of 5" with Previous / Next. The page number goes
 * to the engine (`currentPage`) and into the URL (`?page=`); the count is the engine's `totalItemCount`, never the rows.
 */
@Component({
  selector: 'app-sd-pager',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../styles/sd.scss'],
  template: `
    <nav class="sd-pager" [attr.aria-label]="noun() + ' pages'" [attr.data-testid]="testId()">
      <span role="status">{{ text() }}</span>
      @if (pages() > 1) {
        <span class="btns">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() <= 1 || busy()"
            (click)="go.emit(page() - 1)"
            [attr.data-testid]="testId() + '-prev'"
          >
            Previous page
          </button>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages() || busy()"
            (click)="go.emit(page() + 1)"
            [attr.data-testid]="testId() + '-next'"
          >
            Next page
          </button>
        </span>
      }
    </nav>
  `,
})
export class SdPagerComponent {
  readonly pager = input<Pager | null | undefined>(null);
  readonly page = input(1);
  readonly shown = input(0);
  readonly size = input(50);
  readonly noun = input('records');
  readonly busy = input(false);
  readonly testId = input('sd-pager');
  readonly go = output<number>();

  readonly total = computed(() => this.pager()?.totalItemCount ?? null);
  readonly pages = computed(() => {
    const t = this.total();
    return t === null ? this.page() : Math.max(1, Math.ceil(t / this.size()));
  });
  readonly text = computed(() => {
    const t = this.total();
    const from = (this.page() - 1) * this.size() + 1;
    const to = from + this.shown() - 1;
    if (!this.shown())
      return t === null ? `No ${this.noun()} on this page` : `${num(t)} ${this.noun()}`;
    const range = `${num(from)}–${num(to)}`;
    return t === null
      ? `${range} · total not sent`
      : `${range} of ${num(t)} ${this.noun()} · page ${num(this.page())} of ${num(this.pages())}`;
  });
}
