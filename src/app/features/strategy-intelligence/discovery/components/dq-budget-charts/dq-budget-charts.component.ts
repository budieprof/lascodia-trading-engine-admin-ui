import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { EChartsOption } from 'echarts';

import { ThemeService } from '@core/theme/theme.service';
import { RkMiniChartComponent, rkStyleChart } from '@shared/components/research-kit';

import { budgetCharts, type BudgetUseRow } from '../../model/discovery-view';

/**
 * Budget use per queue (docs/design/research-ui-kit.md §8): one compact chart PER RESOURCE (each has its own unit —
 * never two y-axes), a stacked bar per queue of charged | open reserved | headroom, which together make the queue's
 * allotment. Each chart has its unit, the month / clock note, an empty sentence and the Table toggle with the same
 * numbers (and "used of allotted"). Styled with `rkStyleChart`; the engine's numbers are drawn as sent.
 */
@Component({
  selector: 'dq-budget-charts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkMiniChartComponent],
  template: `
    <div class="charts" [attr.data-testid]="testId()">
      @for (c of charts(); track c.key) {
        <rk-mini-chart
          [title]="c.title"
          [unit]="c.unit"
          [note]="note()"
          [options]="c.styled"
          [table]="c.table"
          [alt]="c.alt"
          [emptyMessage]="c.empty"
          height="150px"
          [testId]="testId() ? testId() + '-' + c.key : null"
        />
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .charts {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
        gap: 12px;
      }
    `,
  ],
})
export class DqBudgetChartsComponent {
  private readonly theme = inject(ThemeService);
  readonly rows = input.required<readonly BudgetUseRow[]>();
  /** The month / as-of the bars were read at ("December 2026 · read 22 Dec 2026, 14:05 UTC"). */
  readonly note = input<string | null>(null);
  readonly testId = input<string | null>(null);
  readonly charts = computed(() => {
    const dark = this.theme.theme() === 'dark';
    return budgetCharts(this.rows()).map((c) => ({
      ...c,
      styled: rkStyleChart(c.option, dark) as unknown as EChartsOption,
    }));
  });
}
