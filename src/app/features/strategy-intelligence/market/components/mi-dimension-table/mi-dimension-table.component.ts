import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { RkChipComponent, duration, utcStamp } from '@shared/components/research-kit';

import { parseDimensions, pct } from '../../model/market-logic';

/**
 * The five dimensions at the decision (direction, volatility, liquidity, cross-market, events): value, uncertainty,
 * staleness, the source chip (captured = what the consumer held; rebuilt as-of = from data published before the
 * decision) and, for an unknown dimension, "unknown: <reason>" — never blank. An unreadable payload says so.
 */
@Component({
  selector: 'mi-dimension-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  template: `
    @if (rows(); as rs) {
      <div
        class="rk-table-wrap"
        tabindex="0"
        role="region"
        aria-label="Dimensions at the decision table"
      >
        <table class="rk-table" data-testid="mi-dimensions">
          <caption class="sr-only">The five dimensions of the decision, as recorded</caption>
          <thead>
            <tr>
              <th scope="col">Dimension</th>
              <th scope="col">Value</th>
              <th scope="col" class="num">Uncertainty</th>
              <th scope="col" class="num">Staleness</th>
              <th scope="col">Source</th>
              <th scope="col">As of (UTC)</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rs; track r.key) {
              <tr [attr.data-testid]="'mi-dim-' + r.key">
                <th scope="row">{{ r.label }}</th>
                <td [class.unknown]="r.dim?.unknown || !r.dim">{{ r.valueText }}</td>
                <td class="num">{{ pct(r.dim?.uncertainty) }}</td>
                <td class="num">{{ dur(r.dim?.stalenessSeconds) }}</td>
                <td>
                  @if (r.dim) {
                    <rk-chip kind="fact" size="sm" [label]="r.sourceText" />
                  } @else {
                    —
                  }
                </td>
                <td>{{ stamp(r.dim?.asOfUtc).replace(' UTC', '') }}</td>
                <td class="muted">{{ r.dim?.unknown ? '' : (r.dim?.reason ?? '') }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="muted" data-testid="mi-dimensions-unreadable">
        The dimensions payload was not sent or could not be read.
      </p>
    }
  `,
  styles: [
    `
      .unknown {
        color: var(--text-secondary);
        font-style: italic;
      }
      .muted {
        color: var(--text-secondary);
        font-size: 12px;
      }
      .rk-table-wrap {
        overflow-x: auto;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class MiDimensionTableComponent {
  readonly dimensionsJson = input<string | null | undefined>(null);
  readonly rows = computed(() => parseDimensions(this.dimensionsJson()));
  readonly pct = pct;
  readonly stamp = utcStamp;
  dur(s: number | null | undefined): string {
    return duration(s);
  }
}
