import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import type { EChartsOption } from 'echarts';

import { ThemeService } from '@core/theme/theme.service';
import { describeChartValues } from './chart-summary';

@Component({
  selector: 'app-chart-card',
  standalone: true,
  imports: [NgxEchartsDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section
      class="chart-card"
      [class.flush]="flush()"
      [attr.aria-labelledby]="title() ? titleId : null"
      [attr.aria-describedby]="subtitle() ? subtitleId : null"
    >
      @if (title()) {
        <header class="chart-header">
          <h3 class="chart-title" [id]="titleId">{{ title() }}</h3>
          @if (subtitle()) {
            <p class="chart-subtitle" [id]="subtitleId">{{ subtitle() }}</p>
          }
        </header>
      }
      <div class="chart-body" [style.height]="height()">
        @if (loading()) {
          <div class="chart-skeleton" role="status" aria-label="Loading chart">
            <div class="shimmer"></div>
          </div>
        } @else if (emptyMessage(); as empty) {
          <div class="chart-empty" role="status">
            <span class="chart-empty-icon" aria-hidden="true">◌</span>
            <span class="chart-empty-text">{{ empty }}</span>
            @if (emptyHint(); as hint) {
              <span class="chart-empty-hint">{{ hint }}</span>
            }
          </div>
        } @else {
          <div
            echarts
            [options]="options()"
            [theme]="echartsTheme()"
            [autoResize]="true"
            class="chart-instance"
            role="img"
            [attr.aria-label]="accessibleLabel()"
            [attr.aria-describedby]="valuesText() ? valuesId : null"
          ></div>
          <!-- The plotted values as text (WCAG 1.1.1): the canvas itself says nothing to a screen reader. -->
          @if (valuesText(); as text) {
            <p class="sr-only" [id]="valuesId">{{ text }}</p>
          }
        }
      </div>
    </section>
  `,
  styles: [
    `
      .chart-card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--card-padding);
        box-shadow: var(--shadow-sm);
        /* Clip ECharts canvas at the card boundary. Without this, a chart
           whose options request more vertical space than the card body
           allocates (dense axis labels, oversize legends, etc.) renders
           past the card's visible border and overlaps whatever sits
           below it. Tooltips are unaffected — ECharts attaches them to
           the document body, not this container. */
        overflow: hidden;
        transition:
          box-shadow var(--dur-base) var(--ease-out-soft),
          transform var(--dur-base) var(--ease-out-soft);
      }

      .chart-card:hover {
        box-shadow: var(--shadow-md);
        transform: translateY(-1px);
      }

      /* Chart as one cell of a parent panel: the panel owns the frame. */
      .chart-card.flush,
      .chart-card.flush:hover {
        background: transparent;
        border: 0;
        border-radius: 0;
        padding: 0;
        box-shadow: none;
        transform: none;
      }

      .chart-header {
        margin-bottom: var(--space-4);
      }

      .chart-title {
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
        color: var(--text-primary);
        margin: 0;
      }

      .chart-subtitle {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        margin: var(--space-1) 0 0;
      }

      .chart-body {
        position: relative;
        overflow: hidden;
      }

      .chart-instance {
        width: 100%;
        height: 100%;
      }

      /* Compact in-card empty state: an empty axis box with fractional
         ticks reads as a broken chart; a sentence reads as an answer. */
      .chart-empty {
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-1);
        text-align: center;
        color: var(--text-tertiary);
        border: 1px dashed var(--border);
        border-radius: var(--radius-sm);
        padding: var(--space-4);
      }
      .chart-empty-icon {
        font-size: var(--text-xl);
        line-height: 1;
        opacity: 0.6;
      }
      .chart-empty-text {
        font-size: var(--text-sm);
        color: var(--text-secondary);
      }
      .chart-empty-hint {
        font-size: var(--text-xs);
      }

      .chart-skeleton {
        width: 100%;
        height: 100%;
        background: var(--bg-tertiary);
        border-radius: var(--radius-sm);
        overflow: hidden;
        position: relative;
      }

      .shimmer {
        position: absolute;
        inset: 0;
        background: linear-gradient(
          90deg,
          transparent 0%,
          rgba(255, 255, 255, 0.2) 50%,
          transparent 100%
        );
        animation: shimmer 1.5s infinite;
      }

      @keyframes shimmer {
        0% {
          transform: translateX(-100%);
        }
        100% {
          transform: translateX(100%);
        }
      }
    `,
  ],
})
export class ChartCardComponent {
  private static nextId = 0;
  private readonly themeService = inject(ThemeService);

  readonly titleId = `chart-card-title-${ChartCardComponent.nextId++}`;
  readonly subtitleId = `chart-card-subtitle-${ChartCardComponent.nextId++}`;
  readonly valuesId = `chart-card-values-${ChartCardComponent.nextId++}`;

  title = input<string>();
  subtitle = input<string>();
  /** Screen-reader caption for the chart itself when title/subtitle aren't enough. */
  alt = input<string>();
  options = input<EChartsOption>({});
  height = input('300px');
  loading = input(false);
  /**
   * When set, the card shows this sentence in place of the chart. Pages pass
   * `null` while there is something to plot, so a chart with no series never
   * renders as a bare axis box.
   */
  emptyMessage = input<string | null>(null);
  /** Optional second line under `emptyMessage` ("Need ≥ 3 trades", "Feed resumes at market open"). */
  emptyHint = input<string | null>(null);
  /**
   * Drop the card chrome (border, shadow, padding, hover lift) so the chart sits
   * inside a panel that already frames it, such as one cell of a shared section.
   */
  flush = input(false, { transform: booleanAttribute });

  /** Registered echarts theme name, driven by the global ThemeService. */
  readonly echartsTheme = computed(() =>
    this.themeService.theme() === 'dark' ? 'lascodia-dark' : 'lascodia-light',
  );

  /** The text equivalent of the plotted values ({@link describeChartValues}). */
  readonly valuesText = computed(() => describeChartValues(this.options()));

  readonly accessibleLabel = computed(() => {
    const explicit = this.alt();
    if (explicit) return explicit;
    const parts = [this.title(), this.subtitle()].filter((p): p is string => !!p);
    return parts.length > 0 ? parts.join(' — ') : 'Chart';
  });
}
