import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { MetricCardComponent } from '../metric-card/metric-card.component';

import { asOfText } from './rk-format';
import type { RkTone } from './rk-states';

/** One KPI tile. `value` is printed as given (format it with `rk-format`); null reads "—" with `caption` saying why. */
export interface RkKpi {
  readonly label: string;
  readonly value: string | number | null;
  /** Unit after the figure ("USD", "%", "days"). Every figure has one or a denominator in `caption`. */
  readonly unit?: string;
  /** A delta already worded with sign and unit ("+12.4 USD", "−3 pp"). */
  readonly delta?: string;
  /** Whether the delta is good news (green), bad news (red) or neither (grey). */
  readonly deltaTone?: 'good' | 'bad' | 'neutral';
  /** One line under the figure: denominator, window, "derived from …". */
  readonly caption?: string;
  /** Left stripe tone — only when the figure carries a state (gaps > 0 → warn). */
  readonly tone?: RkTone;
  readonly hint?: string;
  /** A test id on the FIGURE (its text is the value alone, without unit or caption). */
  readonly testId?: string;
}

const STRIPE: Record<RkTone, string> = {
  ok: 'var(--rk-tone-ok)',
  warn: 'var(--rk-tone-warn)',
  bad: 'var(--rk-tone-bad)',
  info: 'var(--rk-tone-info)',
  neutral: 'var(--rk-tone-neutral)',
  external: 'var(--rk-tone-external)',
  hidden: 'var(--rk-tone-hidden)',
  accent: 'var(--rk-tone-accent)',
};

/**
 * The KPI strip (docs/design/research-ui-kit.md §6.2): 4–8 compact `app-metric-card` tiles in one row that wrap, then
 * ONE as-of / source line for the whole strip — every figure on it was read at the same time from the same answer.
 */
@Component({
  selector: 'rk-kpi-strip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MetricCardComponent],
  template: `
    <section class="strip" [attr.aria-label]="label()">
      <ul class="tiles" role="list">
        @for (k of kpis(); track k.label) {
          <li [attr.title]="k.hint ?? null">
            <app-metric-card
              [label]="k.label"
              [displayValue]="k.value === null ? '—' : '' + k.value"
              [unit]="k.unit ?? null"
              [deltaText]="k.delta ?? null"
              [deltaTone]="k.deltaTone ?? 'neutral'"
              [caption]="k.caption ?? null"
              [dotColor]="k.tone ? stripe[k.tone] : undefined"
              [compact]="true"
              [valueTestId]="k.testId ?? null"
            />
          </li>
        }
      </ul>
      @if (asOf() !== undefined || source()) {
        <p class="prov">
          <span>{{ asOfLine() }}</span>
          @if (source()) {
            <span aria-hidden="true">·</span><span>{{ source() }}</span>
          }
        </p>
      }
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .strip {
        margin: 0;
      }
      .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--rk-kpi-min, 112px)), 1fr));
        gap: 8px;
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .tiles > li {
        min-width: 0;
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px 0 0;
        font-size: 11px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class RkKpiStripComponent {
  readonly kpis = input.required<readonly RkKpi[]>();
  /** The instant the figures were read (UTC ISO); `null` = the engine sent none (said so). Omit to hide the line. */
  readonly asOf = input<string | null | undefined>(undefined);
  /** Where the figures come from ("engine GET …/timeline", "derived from the rows shown"). */
  readonly source = input<string | null>(null);
  readonly label = input('Key figures');
  readonly stripe = STRIPE;
  readonly asOfLine = computed(() => asOfText(this.asOf()));
}
