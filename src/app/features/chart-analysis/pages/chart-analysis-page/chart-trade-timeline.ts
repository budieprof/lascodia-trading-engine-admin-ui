import { computed, effect, linkedSignal, signal, untracked } from '@angular/core';

import type { ScriptParityTimeline } from '@features/scripting/api/scripting-api.types';
import type { ScriptStrategyService } from '@features/scripting/api/script-strategy.service';
import { LIVE_CUT, isLive, type InformationCut } from '../../replay/cut/information-cut';
import { timelineAt } from '../../replay/cut/chart-projections';
import { resolutionMs } from '../../datafeed/resolution';
import { scopedTimeline } from '../../display/inspector/scoped-timeline';
import type { ChartMarker } from '../../chart/chart-host.component';
import type { Bar } from '../../datafeed/candle-feed.service';
import { timelineMarkers, timelineSummary, timelineWindow } from '../../trading/trade-timeline';

/** What the trade timeline reads on the chart page (accessors, so it can be built before the page's fields). */
export interface ChartTradeTimelineDeps {
  readability?: {
    identity(): string;
    strategies(): boolean;
    orders(): boolean;
    accountIdsKey(): string;
    accountIds(): readonly number[];
  };
  /** The engine strategy script on the chart, if any — a memoised signal: the timeline reloads only when it changes. */
  cut?: () => InformationCut;
  strategyId: () => number | null;
  symbol: () => string;
  bars: () => Bar[];
  scriptStrategies: Pick<ScriptStrategyService, 'getParityTimeline'>;
}

/**
 * b9-maint — BX-1: the chart strategy's trade timeline (backtest, live session, paper and broker fills) as chart markers,
 * moved out of ChartAnalysisPageComponent behaviour for behaviour (build it as a page field: the load is an effect). The
 * page aliases {@link show} / {@link info} for the overlays menu and draws {@link markers}.
 */
export class ChartTradeTimeline {
  constructor(private readonly deps: ChartTradeTimelineDeps) {}

  /** The timeline is drawn (overlays menu "Trade timeline"); it needs an engine strategy script on the chart. */
  readonly show = signal(false);
  private readonly scope = computed(() => {
    const access = this.deps.readability;
    if (!access) return 'legacy';
    if (!access.identity() || !access.strategies()) return '';
    return JSON.stringify([
      access.identity(),
      access.orders(),
      access.accountIdsKey(),
      this.deps.symbol(),
      this.deps.strategyId(),
      this.show(),
    ]);
  });
  private readonly loaded = linkedSignal<string, ScriptParityTimeline | null>({
    source: this.scope,
    computation: () => null,
  });
  // Never refetch on a head change. Even a late reply passes through the current cut.
  private readonly cut = computed(() => this.deps.cut?.() ?? LIVE_CUT);
  readonly data = computed(() => {
    const loaded = this.loaded();
    return loaded && !isLive(this.cut())
      ? timelineAt(this.cut(), loaded, resolutionMs(loaded.timeframe))
      : loaded;
  });
  readonly info = computed(() => {
    if (isLive(this.cut()) || !this.show()) return this.loadInfo();
    const data = this.data();
    return data ? timelineSummary(data) : 'No timeline available at the replay head.';
  });
  readonly markers = computed(() => {
    if (isLive(this.cut())) return this.loadedMarkers();
    const data = this.data();
    return data ? timelineMarkers(data, this.deps.symbol()) : [];
  });
  private readonly loadedMarkers = linkedSignal<string, ChartMarker[]>({
    source: this.scope,
    computation: () => [],
  });
  /** What the drawn timeline holds, or why nothing is drawn (the overlays menu shows it). */
  private readonly loadInfo = linkedSignal<string, string | null>({
    source: this.scope,
    computation: (key) => {
      if (!this.deps.readability || !this.show()) return null;
      return key ? 'Loading trade timeline…' : 'Trade timeline hidden · needs strategies.read';
    },
  });
  private seq = 0;
  private readonly load = effect((onCleanup) => {
    const show = this.show();
    const strategyId = this.deps.strategyId();
    const symbol = this.deps.symbol();
    const seq = ++this.seq;
    const key = this.scope();
    const access = this.deps.readability;
    const current = () => seq === this.seq && key === this.scope();
    this.loaded.set(null);
    if (!key) return;
    if (!show || strategyId === null) {
      this.loadedMarkers.set([]);
      this.loadInfo.set(
        show ? 'Add an engine strategy script to the chart to draw its trades.' : null,
      );
      return;
    }
    const accounts = untracked(() => access && new Set(access.orders() ? access.accountIds() : []));
    const oldest = untracked(() => this.deps.bars()[0]?.time ?? null);
    const sub = this.deps.scriptStrategies
      .getParityTimeline(strategyId, timelineWindow(oldest, Date.now()))
      .subscribe({
        next: (res) => {
          if (!current()) return;
          if (!res?.status || !res.data) {
            this.loadedMarkers.set([]);
            this.loadInfo.set(res?.message || 'The trade timeline could not be loaded.');
            return;
          }
          if (accounts) {
            if (
              res.data.symbol?.toUpperCase() !== symbol.toUpperCase() ||
              res.data.strategyId !== strategyId
            ) {
              this.loadInfo.set('Trade timeline unavailable for the selected strategy and symbol.');
              return;
            }
            const { timeline } = scopedTimeline(res.data, accounts);
            this.loaded.set(timeline);
            this.loadedMarkers.set(timelineMarkers(timeline, symbol));
            this.loadInfo.set([timelineSummary(timeline), ...timeline.notes].join(' — '));
            return;
          }
          if (
            res.data.symbol.toUpperCase() === symbol.toUpperCase() &&
            res.data.strategyId === strategyId
          )
            this.loaded.set(res.data);
          this.loadedMarkers.set(timelineMarkers(res.data, symbol));
          this.loadInfo.set(
            res.data.symbol.toUpperCase() === symbol.toUpperCase()
              ? [timelineSummary(res.data), ...res.data.notes].join(' — ')
              : `The strategy trades ${res.data.symbol}, not ${symbol}.`,
          );
        },
        error: () => {
          if (current()) this.loadInfo.set('The engine did not answer.');
        },
      });
    onCleanup(() => sub.unsubscribe());
  });
}
