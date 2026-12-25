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
          <span>{{ message }}</span>
        }
        <ng-content />
      </div>
      <div class="warnings" role="status">
        @for (warning of summary().warnings; track warning) {
          <strong>{{ warning }}</strong>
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
}
