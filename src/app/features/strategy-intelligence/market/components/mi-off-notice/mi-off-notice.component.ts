import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RkStateComponent } from '@shared/components/research-kit';

import { MI_ENABLED_CONFIG_ROUTE, MI_ENABLED_KEY } from '../../model/market-logic';
import { MarketStatusStore } from '../../services/market-status.store';

/**
 * The module-off notice every SX-2 page LEADS with (SX-2 ships off in production): names which switch is off
 * (organisation / platform / capture) and says the empty view below comes from that, not from an absence of evidence.
 * Renders nothing while recording; "switch state unknown" when the status could not be read.
 */
@Component({
  selector: 'mi-off-notice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkStateComponent, RouterLink],
  template: `
    @if (store; as st) {
      @if (st.off()?.off) {
        <div data-testid="mi-off">
          <rk-state
            status="disabled"
            [message]="st.off()!.sentence"
            [why]="what()"
            [compact]="true"
            (retry)="st.load()"
          >
            @if (st.off()!.switches.includes('organisation')) {
              <a
                class="btn btn-sm"
                [routerLink]="configRoute"
                [queryParams]="{ search: key }"
                data-testid="mi-off-config"
                >Open <code>{{ key }}</code> in Engine config</a
              >
            }
          </rk-state>
        </div>
      } @else if (st.failure() && !st.status()) {
        <p class="unknown" role="status" data-testid="mi-off-unknown">
          ▲ Switch state unknown — {{ st.failure() }} The page still reads what the engine has.
        </p>
      }
    }
  `,
  styles: [
    `
      .unknown {
        margin: 0;
        font-size: 12.5px;
        color: var(--rk-tone-warn, var(--warning));
      }
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
    `,
  ],
})
export class MiOffNoticeComponent {
  readonly store = inject(MarketStatusStore, { optional: true });
  /** What this page would show when on ("decision records", "comparisons"). */
  readonly subject = input('records');
  readonly key = MI_ENABLED_KEY;
  readonly configRoute = MI_ENABLED_CONFIG_ROUTE;
  readonly what = computed(
    () =>
      `While it is off the engine answers every read with empty ${this.subject()} and zero counts.`,
  );
}
