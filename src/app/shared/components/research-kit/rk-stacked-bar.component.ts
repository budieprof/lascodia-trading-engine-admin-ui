import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { num } from './rk-format';
import { RK_SERIES_DARK, RK_SERIES_LIGHT } from './rk-chart';
import type { RkTone } from './rk-states';

/** One part of a whole. `slot` = categorical colour (fixed per entity), or `tone` when the part IS a state. */
export interface RkStackPart {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly slot?: number;
  readonly tone?: RkTone;
  readonly testId?: string;
}

/**
 * A stacked bar (kit v3; dataviz "tall segmented bar" laid flat): part-to-whole of ≤ 6 parts on one line — the
 * allocation of a budget, an account's exposure by bucket, outcomes of a population. A 2 px surface gap between
 * segments, a legend with each part's value, unit and share (direct labels, so colour never carries it alone), and
 * the same numbers as a visually hidden list for screen readers. Negative values are not part-to-whole: they are
 * listed but not drawn (said so). 0 total reads "nothing to show", never an empty bar.
 */
@Component({
  selector: 'rk-stacked-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="sb" [attr.data-testid]="testId()">
      @if (title()) {
        <figcaption class="cap">
          <span class="title">{{ title() }}</span>
          <span class="total">{{ totalText() }}</span>
        </figcaption>
      }
      @if (total() > 0) {
        <div class="bar" aria-hidden="true" [style.height.px]="height()">
          @for (p of drawn(); track p.key) {
            <span
              class="seg"
              [style.flex-grow]="p.value"
              [style.background]="p.color"
              [attr.title]="p.label + ': ' + p.text"
            ></span>
          }
        </div>
      } @else {
        <p class="none">{{ emptyText() }}</p>
      }
      <ul class="legend">
        @for (p of segments(); track p.key) {
          <li [attr.data-testid]="p.testId ?? null">
            <span class="sw" aria-hidden="true" [style.background]="p.color"></span>
            <span class="lbl">{{ p.label }}</span>
            <span class="val">{{ p.text }}</span>
            <span class="share">{{ p.share }}</span>
          </li>
        }
      </ul>
      @if (negatives()) {
        <p class="none">Negative parts are listed, not drawn: a bar shows part of a whole.</p>
      }
    </figure>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .sb {
        margin: 0;
      }
      .cap {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 12.5px;
      }
      .title {
        font-weight: 650;
      }
      .total {
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .bar {
        display: flex;
        gap: 2px;
        width: 100%;
        border-radius: 4px;
        overflow: hidden;
        background: var(--rk-surface-sunken, var(--bg-secondary));
      }
      .seg {
        flex-basis: 0;
        min-width: 2px;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
        font-size: 12px;
      }
      .legend li {
        display: inline-flex;
        align-items: baseline;
        gap: 6px;
      }
      .sw {
        width: 9px;
        height: 9px;
        border-radius: 2px;
        align-self: center;
      }
      .val {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .share {
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .none {
        margin: 4px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
    `,
  ],
})
export class RkStackedBarComponent {
  readonly parts = input.required<readonly RkStackPart[]>();
  readonly title = input<string | null>(null);
  /** Unit of every value ("USD", "lots", "trials"). */
  readonly unit = input('');
  readonly digits = input<number | undefined>(undefined);
  readonly height = input(10);
  readonly dark = input(false);
  readonly emptyText = input('Nothing to show: every part is zero.');
  readonly testId = input<string | null>(null);

  readonly total = computed(() =>
    this.parts().reduce((s, p) => s + (p.value > 0 ? p.value : 0), 0),
  );
  readonly negatives = computed(() => this.parts().some((p) => p.value < 0));
  readonly totalText = computed(
    () => `${num(this.total(), this.digits())}${this.unit() ? ' ' + this.unit() : ''} in all`,
  );

  readonly segments = computed(() => {
    const t = this.total();
    const palette = this.dark() ? RK_SERIES_DARK : RK_SERIES_LIGHT;
    return this.parts().map((p, i) => ({
      ...p,
      color: p.tone ? `var(--rk-tone-${p.tone})` : palette[Math.min(7, p.slot ?? i)],
      text: `${num(p.value, this.digits())}${this.unit() ? ' ' + this.unit() : ''}`,
      share: t > 0 && p.value > 0 ? `${num((p.value / t) * 100, 0)} %` : '—',
    }));
  });
  readonly drawn = computed(() => this.segments().filter((p) => p.value > 0));
}
