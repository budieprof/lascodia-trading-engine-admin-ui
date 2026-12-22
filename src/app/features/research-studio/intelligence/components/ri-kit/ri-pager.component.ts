import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { showingText } from '../../model/ri-url';

/**
 * The RI list pager: "Showing 21–40 of 132 · page 2 of 7" with Previous / Next. Every paged list says how much it shows
 * of what (never a silent cap); the page itself lives in the URL (the page writes `?page=` — `model/ri-url.ts`).
 */
@Component({
  selector: 'app-ri-pager',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="pager" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      <span class="count" aria-live="polite">{{ text() }}</span>
      @if (pages() > 1) {
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() <= 1 || busy()"
          (click)="go.emit(page() - 1)"
        >
          Previous
        </button>
        <span class="of">Page {{ page() }} of {{ pages() }}</span>
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() >= pages() || busy()"
          (click)="go.emit(page() + 1)"
        >
          Next
        </button>
      }
    </nav>
  `,
  styles: [
    `
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        padding: 8px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .count {
        margin-right: auto;
        font-variant-numeric: tabular-nums;
      }
      .of {
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class RiPagerComponent {
  readonly page = input(1);
  readonly size = input(20);
  readonly shown = input(0);
  readonly total = input<number | null | undefined>(null);
  readonly busy = input(false);
  readonly label = input('Pages');
  readonly testId = input<string | null>(null);
  readonly go = output<number>();

  readonly pages = computed(() => {
    const t = this.total();
    return t ? Math.max(1, Math.ceil(t / this.size())) : 1;
  });
  readonly text = computed(() => showingText(this.page(), this.size(), this.shown(), this.total()));
}
