import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { PiWhatAddedComponent } from '../../components/pi-what-added/pi-what-added.component';
import type { WhatAddedContext } from '../../model/pi-compare';
import { PiAccountContext } from '../../services/pi-account-context';

/** The account's comparisons and "What did this strategy add?" for its members (FR-P05, account entry point). */
@Component({
  selector: 'app-pi-account-comparisons',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PiWhatAddedComponent],
  template: `
    @if (ctx(); as c) {
      <app-pi-what-added [ctx]="c" title="What did each strategy add to this account?" />
    }
  `,
})
export class PiAccountComparisonsPageComponent {
  private readonly account = inject(PiAccountContext);
  readonly ctx = computed<WhatAddedContext | null>(() => {
    const id = this.account.accountId();
    return id === null ? null : { kind: 'account', accountId: id };
  });
}
