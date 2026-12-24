import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { RkChipComponent, num, utcStamp } from '@shared/components/research-kit';

import { parseSideBySide } from '../../model/sd-logic';
import type { SideTrade, TradeComparison } from '../../types/sd.types';

/**
 * Side-by-side trades of two designs (`TradeComparison`, FR-SD10): signal identity and fill identity reported apart — a
 * longer exit can leave the signals identical and still change the fills —, the first changed decision and the trades
 * row by row, the first difference marked. Inline styles: used by the Families tab and the Compare page.
 */
@Component({
  selector: 'app-sd-trades',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .id {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin: 0 0 6px;
      }
      .sub {
        margin: 2px 0 8px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      tr.first > * {
        background: color-mix(in srgb, var(--rk-tone-warn) 10%, transparent);
      }
      .side-h {
        text-align: center;
      }
      .muted {
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    @let i = comparison().identity;
    <div class="id" data-testid="sd-trades-identity">
      <rk-chip
        [tone]="i.signalsIdentical ? 'ok' : 'info'"
        [label]="i.signalsIdentical ? 'Signals identical' : 'Signals differ'"
      />
      <rk-chip
        [tone]="i.fillsIdentical ? 'ok' : 'info'"
        [label]="i.fillsIdentical ? 'Fills identical' : 'Fills differ'"
      />
    </div>
    <p class="sub">
      First changed signal:
      {{ i.firstSignalDivergenceUtc ? stamp(i.firstSignalDivergenceUtc) : 'none' }} · first changed
      fill: {{ i.firstFillDivergenceUtc ? stamp(i.firstFillDivergenceUtc) : 'none' }}
      @if (i.fillDivergenceCause) {
        — {{ i.fillDivergenceCause }}
      }
    </p>
    @if (comparison().firstChangedDecision; as d) {
      <p class="sub" data-testid="sd-trades-first">
        First changed decision: <strong>{{ d }}</strong>
      </p>
    }
    @if (rows(); as r) {
      @if (r.length) {
        <div
          class="rk-table-wrap"
          tabindex="0"
          role="region"
          [attr.aria-label]="'Trades of ' + leftLabel() + ' and ' + rightLabel() + ' table'"
        >
          <table class="rk-table" data-testid="sd-trades-table">
            <caption class="sr-only">
              Side-by-side trades
            </caption>
            <thead>
              <tr>
                <th scope="colgroup" colspan="4" class="side-h">{{ leftLabel() }}</th>
                <th scope="colgroup" colspan="4" class="side-h">{{ rightLabel() }}</th>
              </tr>
              <tr>
                <th scope="col">Entry (UTC)</th>
                <th scope="col">Side</th>
                <th scope="col" class="num">Entry → exit</th>
                <th scope="col" class="num">Net{{ ccy() }}</th>
                <th scope="col">Entry (UTC)</th>
                <th scope="col">Side</th>
                <th scope="col" class="num">Entry → exit</th>
                <th scope="col" class="num">Net{{ ccy() }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of r; track $index) {
                <tr [class.first]="row.firstDifference">
                  @for (t of [row.left, row.right]; track $index) {
                    @if (t) {
                      <td>
                        {{ stamp(t.entryUtc) }}
                        @if (t.exitReason) {
                          <div class="muted">{{ t.exitReason }}</div>
                        }
                      </td>
                      <td>{{ t.direction }}</td>
                      <td class="num">{{ price(t) }}</td>
                      <td class="num">{{ t.netResult === null ? 'unknown' : n(t.netResult) }}</td>
                    } @else {
                      <td colspan="4" class="muted">no trade</td>
                    }
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="sub">Neither design traded on the window.</p>
      }
    } @else {
      <p class="sub" data-testid="sd-trades-unavailable">
        The trade list was not in the expected form; it is not shown rather than guessed.
      </p>
    }
  `,
})
export class SdTradesComponent {
  readonly comparison = input.required<TradeComparison>();
  readonly leftLabel = input('This design');
  readonly rightLabel = input('The other design');
  readonly rows = computed(() => parseSideBySide(this.comparison().sideBySideJson));
  readonly ccy = computed(() =>
    this.comparison().currency ? ` (${this.comparison().currency})` : '',
  );

  stamp(s: string): string {
    return utcStamp(s);
  }
  n(v: number): string {
    return num(v, 2);
  }
  price(t: SideTrade): string {
    return `${num(t.entryPrice, 5)} → ${t.exitPrice === null ? 'open' : num(t.exitPrice, 5)} · ${num(t.lots, 2)} lots`;
  }
}
