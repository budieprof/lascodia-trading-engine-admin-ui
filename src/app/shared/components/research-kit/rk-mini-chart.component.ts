import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';
import type { EChartsOption } from 'echarts';

import { ChartCardComponent } from '../chart-card/chart-card.component';

let nextId = 0;

/** A chart's numbers as a table (the table view every kit chart offers: dataviz step 6). */
export interface RkChartTable {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | number)[])[];
}

/**
 * The mini-chart wrapper (docs/design/research-ui-kit.md §8): a compact card around `app-chart-card` (the echarts
 * theme, the text equivalent of the values) with a title, the UNIT, the clock / window it is drawn on, an empty
 * sentence, and a "Table" toggle that shows the same numbers. Charts never carry a second y-axis.
 */
@Component({
  selector: 'rk-mini-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartCardComponent],
  template: `
    <figure class="mc" [attr.aria-labelledby]="titleId" [attr.data-testid]="testId()">
      <figcaption class="head">
        <div class="titles">
          <span class="title" [id]="titleId">{{ title() }}</span>
          @if (unit()) {
            <span class="unit">{{ unit() }}</span>
          }
        </div>
        @if (table()) {
          <button
            type="button"
            class="btn btn-sm btn-ghost toggle"
            [attr.aria-pressed]="showTable()"
            (click)="showTable.set(!showTable())"
          >
            Table<span class="sr-only"> of {{ title() }}</span>
          </button>
        }
        @if (note()) {
          <span class="note">{{ note() }}</span>
        }
      </figcaption>
      @if (showTable() && table(); as t) {
        <div class="tbl-wrap" tabindex="0" role="region" [attr.aria-label]="title() + ' — table'">
          <table class="rk-table rk-table--compact" [attr.data-testid]="resolvedTableTestId()">
            <thead>
              <tr>
                @for (c of t.columns; track $index) {
                  <th scope="col" [class.num]="$index > 0">{{ c }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (r of t.rows; track $index; let ri = $index) {
                <tr [attr.data-testid]="rowTestIdPrefix() ? rowTestIdPrefix() + '-' + ri : null">
                  @for (v of r; track $index) {
                    <td [class.num]="$index > 0">{{ v }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <app-chart-card
          [options]="options()"
          [height]="height()"
          [alt]="alt() ?? title()"
          [emptyMessage]="emptyMessage()"
          [loading]="loading()"
          flush
        />
      }
    </figure>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .mc {
        margin: 0;
        padding: 10px 12px 8px;
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
        min-width: 0;
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 2px 8px;
        margin-bottom: 4px;
      }
      .titles {
        display: flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
      }
      .title {
        font-size: 12.5px;
        font-weight: 650;
        color: var(--text-primary);
      }
      .unit {
        font-size: 11px;
        color: var(--text-secondary);
      }
      .note {
        flex-basis: 100%;
        font-size: 11px;
        color: var(--text-secondary);
      }
      .toggle {
        padding: 0 8px;
        min-height: 22px;
        font-size: 11px;
      }
      .tbl-wrap {
        /* Kit policy (v4): every scroller contains its absolutely positioned descendants (sr-only words). */
        position: relative;
        max-height: var(--rk-mini-table-h, 240px);
        overflow: auto;
      }
      .tbl-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
      :host ::ng-deep .chart-card.flush {
        padding: 0;
      }
    `,
  ],
})
export class RkMiniChartComponent {
  readonly title = input.required<string>();
  /** The unit of the y values ("USD", "%", "lots", "signals"). */
  readonly unit = input<string | null>(null);
  /** The clock, window or source line under the title. */
  readonly note = input<string | null>(null);
  readonly options = input<EChartsOption>({});
  readonly height = input('170px');
  readonly alt = input<string | null>(null);
  readonly emptyMessage = input<string | null>(null);
  readonly loading = input(false);
  readonly table = input<RkChartTable | null>(null);
  readonly testId = input<string | null>(null);
  /** Kit v3: open on the Table view (the numbers first; specs read them). The toggle still switches. */
  readonly startOnTable = input(false);
  /** Kit v3: test id of the table (default `<testId>-table`) and a prefix for its rows (`<prefix>-<index>`). */
  readonly tableTestId = input<string | null>(null);
  readonly rowTestIdPrefix = input<string | null>(null);
  readonly showTable = linkedSignal(() => this.startOnTable() && !!this.table());
  resolvedTableTestId(): string | null {
    return this.tableTestId() ?? (this.testId() ? `${this.testId()}-table` : null);
  }
  readonly titleId = `rk-chart-${++nextId}`;
}
