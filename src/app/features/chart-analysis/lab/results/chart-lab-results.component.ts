import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { ChartLabPort } from '../chart-lab.contracts';

/** STUB (P2 lead). P2-C results on the chart. The track replaces this body; selector, class name and the `port` input stay. */
@Component({
  selector: 'app-chart-lab-results',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-testid="chart-lab-results-stub">Results: not built yet.</p>`,
})
export class ChartLabResultsComponent {
  readonly port = input.required<ChartLabPort>();
}
