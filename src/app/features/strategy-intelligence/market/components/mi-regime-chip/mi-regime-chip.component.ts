import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ThemeService } from '@core/theme/theme.service';

import { regimeColor, regimeLabel } from '../../model/market-logic';

/**
 * A regime as a categorical chip: a swatch in the regime's FIXED palette slot + its words. Regimes are entities, not
 * states, so no status tone; `null` reads "no classification" with a dashed, hollow swatch — never blank, never
 * "Ranging". Inline styles (host specs render it).
 */
@Component({
  selector: 'mi-regime-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="rc"
    [class.none]="!color()"
    [class.sm]="size() === 'sm'"
    [attr.title]="hint()"
    [attr.data-regime]="regime() ?? 'none'"
    ><span class="sw" aria-hidden="true" [style.background]="color() ?? 'transparent'"></span
    >{{ prefix() ? prefix() + ' ' : '' }}{{ text() }}</span
  >`,
  styles: [
    `
      :host {
        display: inline-flex;
        max-width: 100%;
        vertical-align: middle;
      }
      .rc {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-height: 20px;
        padding: 1px 8px 1px 6px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.4;
        color: var(--text-primary);
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        white-space: nowrap;
      }
      .rc.sm {
        font-size: 10.5px;
        min-height: 18px;
        padding: 0 6px 0 5px;
      }
      .sw {
        width: 9px;
        height: 9px;
        border-radius: 3px;
        flex: 0 0 auto;
      }
      .none {
        border-style: dashed;
        color: var(--text-secondary);
        font-style: italic;
      }
      .none .sw {
        border: 1px dashed var(--text-secondary);
      }
    `,
  ],
})
export class MiRegimeChipComponent {
  private readonly theme = inject(ThemeService, { optional: true });
  readonly regime = input<string | null | undefined>(null);
  readonly size = input<'md' | 'sm'>('md');
  /** Words before the regime ("Realised"). */
  readonly prefix = input<string | null>(null);
  /** Words for null (default "no classification"; detector errors say "unscorable"). */
  readonly noneText = input('no classification');
  readonly hint = input<string | null>(null);
  readonly text = computed(() => (this.regime() ? regimeLabel(this.regime()) : this.noneText()));
  readonly color = computed(() => regimeColor(this.regime(), this.theme?.theme() === 'dark'));
}
