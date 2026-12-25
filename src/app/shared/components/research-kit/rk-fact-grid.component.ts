import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkChipComponent } from './rk-chip.component';
import type { RkState, RkTone } from './rk-states';

/** One labelled fact. `value` null/'' reads `empty` ("not sent" by default) — never a blank cell, never 0. */
export interface RkFact {
  readonly label: string;
  readonly value: string | number | null | undefined;
  /** The unit after the value ("USD", "trials", "%"). */
  readonly unit?: string;
  /** Muted words after the value ("owner Director", "(version 3)"). */
  readonly aside?: string;
  /** A state chip instead of plain text. */
  readonly state?: RkState;
  /** Monospace (ids, digests, keys). */
  readonly mono?: boolean;
  /** Link the value to the record it names. */
  readonly route?: string | readonly (string | number)[];
  /** Kit v3: query parameters kept on the link (`?asOf`, `?version=`). */
  readonly queryParams?: Record<string, string | number | boolean | null>;
  /** Kit v3: the aside's tone (a warning beside a value: "stale", "not recorded"). */
  readonly asideTone?: RkTone;
  /** Tooltip: what the fact means. */
  readonly hint?: string;
  /** Words for a missing value (default "not sent"). */
  readonly empty?: string;
  /** Span the full row (long text: a decision, a rule). */
  readonly wide?: boolean;
  readonly testId?: string;
}

/**
 * The key-value fact grid (docs/design/research-ui-kit.md §6.3): a `<dl>` in 2–4 columns that reflow to one at 200 %
 * zoom; small uppercase labels above values; numbers tabular with their unit; links to related records.
 */
@Component({
  selector: 'rk-fact-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RkChipComponent],
  template: `
    <dl class="grid" [style.--cols]="columns()">
      @for (f of facts(); track f.label) {
        <div class="cell" [class.wide]="f.wide" [attr.data-testid]="f.testId ?? null">
          <dt [attr.title]="f.hint ?? null">{{ f.label }}</dt>
          <dd>
            @if (f.state) {
              <rk-chip
                [state]="f.state"
                [route]="f.route ?? null"
                [queryParams]="f.queryParams ?? null"
              />
            } @else if (isEmpty(f.value)) {
              <span class="empty">{{ f.empty ?? 'not sent' }}</span>
            } @else if (f.route) {
              <a
                [routerLink]="f.route"
                [queryParams]="f.queryParams ?? null"
                [class.mono]="f.mono"
                >{{ f.value }}</a
              >
            } @else {
              <span class="val" [class.mono]="f.mono" [class.num]="isNumber(f.value)">{{
                f.value
              }}</span>
            }
            @if (f.unit && !isEmpty(f.value)) {
              <span class="unit">{{ f.unit }}</span>
            }
            @if (f.aside) {
              <span class="aside" [class]="'aside' + (f.asideTone ? ' t-' + f.asideTone : '')">{{
                f.aside
              }}</span>
            }
          </dd>
        </div>
      }
    </dl>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(
          auto-fill,
          minmax(
            min(100%, max(150px, calc((100% - (var(--cols, 3) - 1) * 16px) / var(--cols, 3)))),
            1fr
          )
        );
        gap: 10px 16px;
        margin: 0;
      }
      .grid > .cell {
        min-width: 0;
      }
      .cell.wide {
        grid-column: 1 / -1;
      }
      dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        margin: 0 0 2px;
      }
      dd {
        margin: 0;
        font-size: 13px;
        line-height: 1.45;
        color: var(--text-primary);
        overflow-wrap: anywhere;
      }
      .num {
        font-variant-numeric: tabular-nums;
        font-weight: 600;
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 12px;
      }
      .unit {
        margin-left: 3px;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .aside {
        margin-left: 6px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .aside.t-ok {
        color: var(--rk-tone-ok);
      }
      .aside.t-warn {
        color: var(--rk-tone-warn);
      }
      .aside.t-bad {
        color: var(--rk-tone-bad);
      }
      .aside.t-info {
        color: var(--rk-tone-info);
      }
      .empty {
        color: var(--text-tertiary);
        font-style: italic;
      }
      a {
        color: var(--accent);
        /* A fact's link sits in its text (WCAG 1.4.1): a quiet underline, firmer on hover. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      a:hover {
        text-decoration-color: currentColor;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
    `,
  ],
})
export class RkFactGridComponent {
  readonly facts = input.required<readonly RkFact[]>();
  /** Columns at full width (they reflow down to one). */
  readonly columns = input(3);

  isEmpty(v: unknown): boolean {
    return v === null || v === undefined || v === '';
  }
  isNumber(v: unknown): boolean {
    return typeof v === 'number';
  }
}
