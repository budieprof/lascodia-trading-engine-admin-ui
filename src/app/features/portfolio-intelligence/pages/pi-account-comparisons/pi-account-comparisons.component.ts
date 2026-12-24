import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RkSectionComponent } from '@shared/components/research-kit';

import { PiStatisticsListComponent } from '../../components/pi-statistics-list/pi-statistics-list.component';
import { PiWhatAddedComponent } from '../../components/pi-what-added/pi-what-added.component';
import type { WhatAddedContext } from '../../model/pi-compare';
import { PiAccountContext } from '../../services/pi-account-context';

/**
 * The account's comparisons and "What did this strategy add?" for its members (FR-P05, account entry point) — the list
 * filters by status (a comma list, "In progress" = Queued,Running) and its counts are the engine's totals — and the
 * account's statistics from the engine (`GET statistics/list?accountId`, newest first).
 */
@Component({
  selector: 'app-pi-account-comparisons',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PiWhatAddedComponent, PiStatisticsListComponent, RkSectionComponent],
  styles: [
    `
      .stats {
        display: block;
        margin-top: 12px;
      }
    `,
  ],
  template: `
    @if (ctx(); as c) {
      <app-pi-what-added [ctx]="c" title="What did each strategy add to this account?" />
      <rk-section
        class="stats"
        title="Statistics of this account"
        [level]="3"
        hint="Every statistic the engine stores for this account, newest computed first — each with its units, clock and window on its own page."
        [flush]="true"
        testId="pi-account-statistics-section"
      >
        <app-pi-statistics-list
          [accountId]="c.kind === 'account' ? c.accountId : null"
          label="Statistics of this account"
          testId="pi-account-statistics"
          linkPrefix="pi-account-statistic-"
        />
      </rk-section>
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
