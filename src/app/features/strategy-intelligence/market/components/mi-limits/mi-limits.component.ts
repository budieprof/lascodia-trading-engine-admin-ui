import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** "What the data cannot say" — the engine's NFR-X04 sentence, once per page, as a callout. */
@Component({
  selector: 'mi-limits',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="lim" aria-label="What the data cannot say" data-testid="mi-limits">
      <strong>What the data cannot say</strong>
      <span>{{ text() || 'The engine did not send its data-limits statement.' }}</span>
    </aside>
  `,
  styles: [
    `
      .lim {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 8px 12px;
        border-left: 3px solid var(--rk-tone-info, var(--accent));
        background: color-mix(
          in srgb,
          var(--rk-tone-info, #257de0) 6%,
          var(--rk-surface-sunken, transparent)
        );
        border-radius: 6px;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      strong {
        color: var(--text-primary);
        font-size: 12px;
      }
    `,
  ],
})
export class MiLimitsComponent {
  readonly text = input<string | null | undefined>(null);
}
