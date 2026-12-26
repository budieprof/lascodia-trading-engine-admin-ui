import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { ChartLabPort } from '../chart-lab.contracts';

/** STUB (P2 lead). P2-B laboratory actions (investigations, attribution, trial counts). The track replaces this body; selector, class name and the `port` input stay. */
@Component({
  selector: 'app-chart-lab-client',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-testid="chart-lab-client-stub">Actions: not built yet.</p>`,
})
export class ChartLabActionsComponent {
  readonly port = input.required<ChartLabPort>();
}
