import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { WhatAddedContext } from '../model/pi-compare';

/**
 * Stand-in for `app-pi-what-added` in HOST page specs (strategy / account / portfolio backtest detail): the entry has
 * its own spec; a host spec checks only that it is placed with the right context.
 */
@Component({
  selector: 'app-pi-what-added',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div data-testid="pi-what-added-stub" [attr.data-ctx]="json()"></div>`,
})
export class PiWhatAddedStubComponent {
  readonly ctx = input.required<WhatAddedContext>();
  readonly title = input('');
  readonly strategyIds = input<readonly number[]>([]);
  json(): string {
    return JSON.stringify({ ...this.ctx(), strategyIds: this.strategyIds() });
  }
}
