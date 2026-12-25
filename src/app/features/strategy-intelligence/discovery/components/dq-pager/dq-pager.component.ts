import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { count, num } from '@shared/components/research-kit';

/**
 * The engine pager of a discovery list: Previous / "Page N of P · T <noun>" / Next. The total is the engine's
 * `pager.totalItemCount` (never a count derived across pages); the page lives in the URL (`?page=`).
 */
@Component({
  selector: 'dq-pager',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="pager" [attr.aria-label]="label()" [attr.data-testid]="testId()">
      <button
        type="button"
        class="btn btn-sm"
        [disabled]="page() <= 1 || busy()"
        (click)="go.emit(page() - 1)"
        [attr.data-testid]="testId() ? testId() + '-prev' : null"
      >
        Previous
      </button>
      <span
        class="where"
        aria-live="polite"
        [attr.data-testid]="testId() ? testId() + '-text' : null"
        >Page {{ n(page()) }} of {{ n(pages()) }} · {{ totalText() }}</span
      >
      <button
        type="button"
        class="btn btn-sm"
        [disabled]="page() >= pages() || busy()"
        (click)="go.emit(page() + 1)"
        [attr.data-testid]="testId() ? testId() + '-next' : null"
      >
        Next
      </button>
    </nav>
  `,
  styles: [
    `
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 8px 14px;
        border-top: 1px solid var(--rk-hairline, var(--border));
      }
      .where {
        font-size: 12px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class DqPagerComponent {
  readonly page = input.required<number>();
  readonly size = input.required<number>();
  readonly total = input.required<number>();
  readonly noun = input('record');
  readonly plural = input<string | null>(null);
  readonly busy = input(false);
  readonly label = input('Pages');
  readonly testId = input<string | null>(null);
  readonly go = output<number>();
  readonly n = (v: number) => num(v, 0);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.size()))));
  readonly totalText = computed(() =>
    count(this.total(), this.noun(), this.plural() ?? `${this.noun()}s`),
  );
}
