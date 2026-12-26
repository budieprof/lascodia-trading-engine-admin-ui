import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { ChartLabPort } from '../chart-lab.contracts';

/** STUB (P2 lead). P2-D intelligence overlays. The track replaces this body; selector, class name and the `port` input stay. */
@Component({
  selector: 'app-chart-lab-overlays',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p data-testid="chart-lab-overlays-stub">Overlays: not built yet.</p>`,
})
export class ChartLabOverlaysComponent {
  readonly port = input.required<ChartLabPort>();
}
