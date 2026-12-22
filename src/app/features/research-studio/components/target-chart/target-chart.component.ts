import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { NgxEchartsDirective } from 'ngx-echarts';
import type { ECharts } from 'echarts';

import { ThemeService } from '@core/theme/theme.service';

import type { StudyPreview } from '../../research-studio.types';
import type { BarInspection } from '../../model/bar-inspector';
import { OUTCOME_SYMBOLS, sampleIndexes, targetChartOptions } from '../../model/studio-charts';
import { fmt } from '../../research-studio.logic';
import { StudioRPipe, StudioUtcPipe } from '../studio-pipes';

/**
 * The interactive target chart (plan §1 "interactive target chart"): BID candles with every bar's outcome, the
 * selected bar's entry, barriers, window and resolution, and the chosen features below. A click (or ← → Home End
 * PageUp PageDown on the focused chart) selects a bar for the inspector; clicking a feature line opens its
 * definition. The same data is available as a table.
 */
@Component({
  selector: 'app-rs-target-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgxEchartsDirective, StudioUtcPipe, StudioRPipe],
  template: `
    <div
      class="chart"
      tabindex="0"
      role="group"
      aria-roledescription="chart"
      [attr.aria-label]="ariaLabel()"
      [attr.aria-describedby]="helpId"
      [style.height]="height()"
      (keydown)="onKey($event)"
    >
      <div
        echarts
        class="inst"
        [options]="options()"
        [theme]="theme()"
        [autoResize]="true"
        (chartInit)="onInit($event)"
        (chartClick)="onSeriesClick($event)"
        aria-hidden="true"
      ></div>
    </div>
    <!-- The page projects the bar inspector here, right under the chart it inspects (it used to open below the
         bars table, ~1,300 px away). -->
    <ng-content select="[rsAfterChart]" />
    <p [id]="helpId" class="help">
      Click a bar, or focus the chart and use ← → (one bar), Page Up / Page Down (20 bars), Home /
      End, to inspect it. Click a feature line to open its definition. Outcome markers:
      @for (o of outcomeKeys; track o) {
        {{ o }} ({{ symbolOf(o) }}){{ $last ? '.' : ', ' }}
      }
    </p>
    <p class="sr-only" aria-live="polite">{{ announcement() }}</p>

    <details class="tab">
      <summary>
        Bars as a table ({{ rows().length }} of {{ preview().times.length
        }}{{ rows().length < preview().times.length ? ', sampled' : '' }})
      </summary>
      <!-- Kit §6 "no clipped data": the table scrolls inside its own labelled region and never widens the page
           (contain: inline-size keeps its width out of the grid column's min-content — 135 px of page overflow before). -->
      <div class="scroll rk-table-wrap" tabindex="0" role="region" aria-label="Preview bars table">
        <table class="tbl">
          <caption class="sr-only">
            Preview bars: prices, target outcome and features
          </caption>
          <thead>
            <tr>
              <th scope="col">Bar (UTC open)</th>
              <th scope="col" class="num">Open (price)</th>
              <th scope="col" class="num">High (price)</th>
              <th scope="col" class="num">Low (price)</th>
              <th scope="col" class="num">Close (price)</th>
              <th scope="col">Outcome</th>
              <th scope="col" class="num">Net R (R)</th>
              @for (f of features(); track f) {
                <th scope="col" class="num">{{ f }}</th>
              }
              <th scope="col"><span class="sr-only">Inspect</span></th>
            </tr>
          </thead>
          <tbody>
            @for (i of rows(); track i) {
              <tr [class.sel]="i === selected()">
                <th scope="row">{{ preview().times[i] | rsUtc: 'd MMM y, HH:mm' }}</th>
                <td class="num">{{ fmt(preview().open[i], 5) }}</td>
                <td class="num">{{ fmt(preview().high[i], 5) }}</td>
                <td class="num">{{ fmt(preview().low[i], 5) }}</td>
                <td class="num">{{ fmt(preview().close[i], 5) }}</td>
                <td>{{ preview().outcomes[i] ?? '—' }}</td>
                <td class="num">{{ preview().netR[i] | rsR }}</td>
                @for (f of features(); track f) {
                  <td class="num">{{ fmt(preview().features[f]?.[i] ?? null, 5) }}</td>
                }
                <td>
                  <button
                    type="button"
                    class="link"
                    (click)="select(i)"
                    [attr.aria-pressed]="i === selected()"
                  >
                    Inspect
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </details>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        max-width: 100%;
      }
      .tab {
        min-width: 0;
        max-width: 100%;
      }
      .chart {
        position: relative;
        border-radius: 8px;
      }
      .chart:focus-visible {
        outline: 2px solid var(--accent, #0071e3);
        outline-offset: 2px;
      }
      .inst {
        width: 100%;
        height: 100%;
      }
      .help {
        font-size: 0.75rem;
        color: var(--text-tertiary);
        margin: 4px 0;
      }
      .tab summary {
        cursor: pointer;
        font-size: 0.8rem;
      }
      .scroll {
        max-height: 320px;
        max-width: 100%;
        overflow: auto;
        contain: inline-size;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
      }
      .scroll:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
      }
      .tbl thead th {
        position: sticky;
        top: 0;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        word-break: keep-all;
      }
      .tbl .num {
        text-align: right;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.76rem;
        font-variant-numeric: tabular-nums;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 2px 6px;
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .tbl tr.sel {
        background: color-mix(in srgb, var(--accent, #0071e3) 12%, transparent);
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font-size: 0.78rem;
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
export class TargetChartComponent {
  private static seq = 0;
  private readonly themeService = inject(ThemeService);
  readonly helpId = `rs-target-help-${++TargetChartComponent.seq}`;
  readonly fmt = fmt;
  readonly outcomeKeys = Object.keys(OUTCOME_SYMBOLS);

  readonly preview = input.required<StudyPreview>();
  readonly features = input<readonly string[]>([]);
  readonly selected = input<number | null>(null);
  readonly inspection = input<BarInspection | null>(null);
  readonly height = input('420px');
  readonly ariaLabel = input('Target chart: price, outcomes and features');

  readonly barSelected = output<number>();
  readonly featureClicked = output<string>();

  private chart: ECharts | null = null;
  readonly announcement = signal('');

  readonly theme = computed(() =>
    this.themeService.theme() === 'dark' ? 'lascodia-dark' : 'lascodia-light',
  );
  /**
   * The builder's legend scrolled and cut its last entry ("Outcome: Prof…", page 1/3): a plain legend wraps onto as
   * many lines as it needs, and the price grid starts below it (two legend lines reserved).
   */
  readonly options = computed(() => {
    const o = targetChartOptions(this.preview(), {
      features: this.features(),
      selected: this.selected(),
      inspection: this.inspection(),
    }) as unknown as Record<string, unknown>;
    const grids = Array.isArray(o['grid']) ? (o['grid'] as Record<string, unknown>[]) : null;
    return {
      ...o,
      legend: {
        ...((o['legend'] as Record<string, unknown> | undefined) ?? {}),
        type: 'plain',
        left: 8,
        right: 8,
        top: 0,
        itemGap: 10,
      },
      ...(grids
        ? { grid: grids.map((g, i) => (i === 0 ? { ...g, top: 58 } : g)) }
        : {}),
    } as unknown as ReturnType<typeof targetChartOptions>;
  });
  readonly rows = computed(() =>
    sampleIndexes(
      this.preview().times.length,
      300,
      this.selected() != null ? [this.selected() as number] : [],
    ),
  );

  symbolOf(o: string): string {
    return OUTCOME_SYMBOLS[o];
  }

  onInit(chart: ECharts): void {
    this.chart = chart;
    // A click anywhere over the price grid selects the bar under it (not only on a marker).
    chart.getZr().on('click', (e: { offsetX: number; offsetY: number; target?: unknown }) => {
      if (e.target) return; // a series element: handled by chartClick
      const pt = [e.offsetX, e.offsetY];
      for (const gridIndex of [0, 1]) {
        if (chart.containPixel({ gridIndex }, pt)) {
          const x = chart.convertFromPixel({ xAxisIndex: gridIndex }, pt);
          const idx = Array.isArray(x) ? Math.round(x[0]) : Math.round(x as number);
          if (Number.isFinite(idx)) this.select(idx);
          return;
        }
      }
    });
  }

  onSeriesClick(e: {
    seriesName?: string;
    seriesType?: string;
    dataIndex?: number;
    value?: unknown;
  }): void {
    const name = e.seriesName ?? '';
    if (e.seriesType === 'line' && name && this.features().includes(name)) {
      this.featureClicked.emit(name);
      if (e.dataIndex != null) this.select(e.dataIndex);
      return;
    }
    const v = e.value;
    if (Array.isArray(v) && typeof v[0] === 'number' && e.seriesType === 'scatter')
      this.select(v[0] as number);
    else if (e.dataIndex != null) this.select(e.dataIndex);
  }

  onKey(e: KeyboardEvent): void {
    const n = this.preview().times.length;
    if (!n) return;
    const cur = this.selected() ?? -1;
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = Math.min(n - 1, cur + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(0, cur < 0 ? n - 1 : cur - 1);
    else if (e.key === 'PageDown') next = Math.min(n - 1, Math.max(0, cur) + 20);
    else if (e.key === 'PageUp') next = Math.max(0, (cur < 0 ? n - 1 : cur) - 20);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation();
    this.select(next);
  }

  select(i: number): void {
    const p = this.preview();
    if (i < 0 || i >= p.times.length) return;
    this.announcement.set(
      `Bar ${i + 1} of ${p.times.length}, ${p.times[i].slice(0, 16).replace('T', ' ')} UTC, close ${fmt(p.close[i], 5)}, outcome ${p.outcomes[i] ?? 'unknown'}.`,
    );
    this.barSelected.emit(i);
    this.chart?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: i });
  }
}
