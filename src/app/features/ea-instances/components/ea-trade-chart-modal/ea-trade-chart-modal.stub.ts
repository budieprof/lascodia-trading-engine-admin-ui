import { Component, EventEmitter, Input, Output } from '@angular/core';

import type { TradeChartSelection } from './ea-trade-chart-modal.component';

/** Spec stand-in for the trade chart modal (no chart, no candle reads): records what the panel hands it. */
@Component({
  selector: 'app-ea-trade-chart-modal',
  standalone: true,
  template: '',
})
export class EaTradeChartModalStubComponent {
  @Input() selection: TradeChartSelection | null = null;
  @Input() open = false;
  @Input() busy = false;
  @Output() readonly openChange = new EventEmitter<boolean>();
  @Output() readonly actionConfirmed = new EventEmitter<void>();
  @Output() readonly slTpModified = new EventEmitter<unknown>();
}
