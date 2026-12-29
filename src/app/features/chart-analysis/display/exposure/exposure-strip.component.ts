import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ExposureSummary } from './exposure-model';

/** Outside the plot. Collapsing removes only secondary text. Active exposure,
 * incomplete reads, missing stops and the filter stay present at every width. */
@Component({
  selector: 'app-exposure-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Chart exposure" data-testid="exposure-strip">
      <div class="summary">
        <strong>{{ symbol() }}</strong>
        @for (message of collapsed() ? summary().compact : summary().messages; track message) {
          <span>{{ steady(message) }}</span>
        }
        <ng-content />
      </div>
      <div class="warnings" role="status">
        @for (warning of summary().warnings; track warning) {
          @if (staleAge(warning); as w) {
            <strong [title]="warning"
              >{{ w.before
              }}<span class="age"
                ><span>{{ w.age }}</span></span
              >{{ w.after }}</strong
            >
          } @else {
            <strong>{{ warning }}</strong>
          }
        }
        @if (summary().hiddenOrders || summary().hiddenPositions) {
          <button type="button" (click)="show.emit()" aria-label="Show hidden exposure on chart">
            Show
          </button>
        }
      </div>
      <button
        type="button"
        [attr.aria-expanded]="!collapsed()"
        (click)="collapseChange.emit(!collapsed())"
      >
        {{ collapsed() ? 'Expand exposure' : 'Collapse exposure' }}
      </button>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        font: 12px/1.4 var(--font-family);
        font-variant-numeric: tabular-nums;
      }
      section,
      .summary,
      .warnings {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      section {
        background: var(--rk-surface);
        color: var(--text-primary);
        padding: 4px 10px;
        border-bottom: 1px solid var(--rk-hairline);
      }
      .warnings {
        border-inline-start: 3px solid var(--warning);
        padding-inline-start: 8px;
      }
      .warnings:empty {
        display: none;
      }
      /* The age of a stale snapshot counts on: its place is as wide as the longest text it can hold. */
      .age {
        display: inline-grid;
      }
      .age::before {
        content: '99+';
        visibility: hidden;
        grid-area: 1 / 1;
      }
      .age > span {
        grid-area: 1 / 1;
      }
      section > button {
        margin-inline-start: auto;
      }
      button {
        background: transparent;
        color: inherit;
        font: inherit;
        text-decoration: underline;
        text-underline-offset: 3px;
        min-height: 24px;
        cursor: pointer;
        border: 0;
      }
      button:focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: 1px;
      }
    `,
  ],
})
export class ExposureStripComponent {
  readonly symbol = input.required<string>();
  readonly summary = input.required<ExposureSummary>();
  readonly collapsed = input(false);
  readonly collapseChange = output<boolean>();
  readonly show = output<void>();

  /** An age below 10 s takes the width of two digits (a figure space): the strip must not wrap when it gets there. */
  steady(message: string): string {
    return message.replace(/\b(\d) s old/, '\u2007$1 s old');
  }

  /** A stale snapshot's age for its fixed place: "99+" from 100 s, the exact age stays in the title. */
  staleAge(warning: string): { before: string; age: string; after: string } | null {
    const m = /^(.*?)(\d+)( s old.*)$/.exec(warning);
    return m && { before: m[1], age: Number(m[2]) > 99 ? '99+' : m[2], after: m[3] };
  }
}
