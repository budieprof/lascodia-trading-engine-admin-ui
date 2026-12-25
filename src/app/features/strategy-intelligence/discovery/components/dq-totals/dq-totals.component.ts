import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { RkChipComponent } from '@shared/components/research-kit';

/** One counted value: its words, the engine's count, and the filter that lists exactly those rows. */
export interface DqTotal {
  readonly key: string;
  readonly label: string;
  readonly n: number;
  readonly queryParams?: Record<string, string | number | boolean | null>;
}

export interface DqTotalsGroup {
  readonly title: string;
  readonly items: readonly DqTotal[];
}

/** Turns an engine `by…` map (every name present, zeros kept) into chips in the given order; unknown names follow. */
export function totalsOf(
  map: Record<string, number> | null | undefined,
  order: readonly string[],
  label: (k: string) => string,
  query: (k: string) => Record<string, string | number | boolean | null>,
): DqTotal[] {
  if (!map) return [];
  const keys = [
    ...order.filter((k) => k in map),
    ...Object.keys(map).filter((k) => !order.includes(k)),
  ];
  return keys.map((k) => ({ key: k, label: label(k), n: map[k] ?? 0, queryParams: query(k) }));
}

/**
 * The engine's `totals` of a discovery list (engine 52637aa35): counted over EVERY row the filters select, never over the
 * page shown. Each chip lists those rows (the same filters plus that value). Nothing renders without engine totals — the
 * console never counts across pages itself.
 */
@Component({
  selector: 'dq-totals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  template: `
    @if (groups().length) {
      <div class="dq-totals" [attr.data-testid]="testId()">
        <p class="muted small"
          >Across every {{ noun() }} this filter selects (counted by the engine, not this page):</p
        >
        @for (g of groups(); track g.title) {
          @if (g.items.length) {
            <div class="row" role="group" [attr.aria-label]="g.title">
              <span class="t">{{ g.title }}</span>
              @for (i of g.items; track i.key) {
                <rk-chip
                  kind="count"
                  size="sm"
                  [label]="i.label + ' ' + i.n"
                  [route]="[]"
                  [queryParams]="i.queryParams ?? null"
                  [testId]="testId() + '-' + i.key"
                />
              }
            </div>
          }
        }
      </div>
    }
  `,
  styles: [
    `
      .dq-totals {
        display: grid;
        gap: 4px;
        margin: 4px 0 8px;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
      }
      .t {
        font-size: 12px;
        min-width: 7em;
      }
    `,
  ],
})
export class DqTotalsComponent {
  readonly groups = input.required<readonly DqTotalsGroup[]>();
  readonly noun = input('row');
  readonly testId = input('dq-totals');
}
