import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { ChartLabPort } from '../chart-lab.contracts';

/** STUB (P2 lead). P2-A selection capture, the RI question and read-only reopen. The track replaces this body; selector, class name and the `port` input stay. */
@Component({
  selector: 'app-chart-lab-selection',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-testid="chart-lab-selection-stub">Selection: not built yet.</p>`,
})
export class ChartLabSelectionComponent {
  readonly port = input.required<ChartLabPort>();
}
