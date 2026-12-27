import { ClickBoundaryDirective } from '@shared/directives/click-boundary.directive';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
} from '@angular/core';
import { SelectValueDirective } from '@shared/directives/select-value.directive';
import { MARK_SOURCES, type MarkSource } from '../../display/mark-model';
import type { DensityChoice } from '../../display/display-state';
import { StrategyPickerComponent } from '../../display/strategy-filter/strategy-picker.component';
import type { StrategyCandidate } from '../../display/strategy-filter/strategy-filter';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { LayerGroupsMenuComponent } from '../../overlays/layer-groups-menu.component';
import type { MdSource } from '@core/realtime/marketdata.types';
import type { AutoAnalysisSettings } from '../../overlays/auto-analysis';
import type { VolumeProfileMode } from '../../overlays/analysis-overlays';
import type { OrderFlowFeed } from '../../orderflow/orderflow-feed';
import { ChartOverlaySettings, parsePaperStrategyIds } from './chart-overlay-settings';
import { ChartOverlayMenuFocusDirective } from './chart-overlay-menu-focus.directive';

/** One auto-analysis layer as the menu lists it. */
export interface AutoAnalysisLayer {
  id: keyof AutoAnalysisSettings;
  label: string;
  hint: string;
}

/**
 * The toolbar's "Chart overlays" menu (volume, trades, events, analysis and order-flow layers, layer groups).
 *
 * U13: a section of the chart page's template split out like the legend and side pane. US02b: the layout-saved
 * overlay settings are read and changed on the page's {@link ChartOverlaySettings} (provided by the page); what the
 * page derives (counts, the blackout title, the delta study, auto analysis, the order-flow sources) comes in as
 * inputs, volume / session breaks / the trade timeline as two-way models, and the actions with side effects of the
 * page's (events reload, studies, auto-analysis preference, the menu itself) go out as outputs — no page slice.
 */
@Component({
  selector: 'app-chart-overlays-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SelectValueDirective,
    ClickBoundaryDirective,
    ModalA11yDirective,
    ChartOverlayMenuFocusDirective,
    ChartIconComponent,
    LayerGroupsMenuComponent,
    StrategyPickerComponent,
  ],
  templateUrl: './chart-overlays-menu.component.html',
  styleUrl: './chart-overlays-menu.component.scss',
})
export class ChartOverlaysMenuComponent {
  protected readonly overlays = inject(ChartOverlaySettings);

  /** The paper-trade strategy filter as the operator reads it ("1232" / "1232, 1171"; blank = all). */
  protected paperIdsText(): string {
    return this.overlays.paperStrategyIds().join(', ');
  }

  protected setPaperIds(raw: string): void {
    this.overlays.paperStrategyIds.set(parsePaperStrategyIds(raw ?? ''));
  }

  /** The menu is open (the page's toolbar menu is 'overlays'). */
  readonly open = input.required<boolean>();
  /** Only the enabled chart supplies this, leaving the original text field intact elsewhere. */
  readonly fadeScripts = input<readonly { key: string; result: { title: string } }[]>([]);
  readonly strategyPicker = input<{
    symbol: string;
    candidates: readonly StrategyCandidate[];
    chip: string;
    notice?: string;
  } | null>(null);
  protected readonly densitySources = MARK_SOURCES;
  protected readonly levels: readonly DensityChoice[] = [
    'auto',
    'full',
    'compact',
    'markers',
    'off',
  ];
  protected readonly sourceNames: Record<MarkSource, string> = {
    account: 'Account',
    external: 'External',
    paper: 'Paper',
    closed: 'Closed trades',
    timeline: 'Timeline',
    replay: 'Replay',
    events: 'Events',
  };
  protected pickDensity(source: MarkSource, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const level = this.levels.find((l) => l === value);
    if (level) this.overlays.setDensity(source, level);
  }
  readonly strategyLookedUp = output<StrategyCandidate>();
  protected readonly pickerOpen = linkedSignal({
    source: this.open,
    computation: () => false as boolean,
  });
  readonly pickerStyles = input<Readonly<Record<string, string>> | null>(null);
  readonly overlayCount = input.required<number>();
  /** The button shows the count, so its name says it too (WCAG 2.5.3, label in name). */
  protected readonly buttonName = computed(() =>
    this.overlayCount() > 0 ? `Chart overlays, ${this.overlayCount()} on` : 'Chart overlays',
  );
  readonly showVolume = model.required<boolean>();
  readonly sessionBreaks = model.required<boolean>();
  readonly showTradeTimeline = model.required<boolean>();
  readonly tradeTimelineInfo = input.required<string | null>();
  readonly blackoutTitle = input.required<string>();
  readonly deltaOn = input.required<boolean>();
  readonly autoAnalysis = input.required<AutoAnalysisSettings>();
  readonly autoAnalysisOn = input.required<boolean>();
  readonly autoAnalysisLayers = input.required<readonly AutoAnalysisLayer[]>();
  readonly footprintRowUnit = input.required<'points' | 'ticks'>();
  readonly footprintRowChoices =
    input.required<readonly { label: string; points: number | null; hint: string }[]>();
  /** The market-data sources the order-flow layers may read, and why one is refused. */
  readonly orderFlowFeed = input.required<Pick<OrderFlowFeed, 'mdSources' | 'sourceNotEntitled'>>();
  /** Multibook: the sources the consolidated heatmap may combine. */
  readonly consolidatableSources = input.required<readonly MdSource[]>();

  readonly menuDismiss = output<void>();
  readonly menuToggle = output<Event>();
  readonly eventsToggle = output<void>();
  readonly eventImpactCycle = output<void>();
  readonly deltaToggle = output<void>();
  readonly autoAnalysisToggle = output<void>();
  readonly autoLayerToggle = output<keyof AutoAnalysisSettings>();
  readonly scorecard = output<void>();
  readonly volumeProfileModePick = output<VolumeProfileMode>();
  readonly consolidatedSourceToggle = output<string>();
}
