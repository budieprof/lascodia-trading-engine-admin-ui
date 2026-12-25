import type { ChartScriptItem } from './chart-script.service';

/**
 * A script on the chart changed on the engine (SignalR `chartScriptChanged`): a saved chart script was saved or restored
 * (`chartScriptId`), or a script strategy's script was saved (`strategyId`). The chart runs the new state at once — before
 * this, a published indicator reached an open chart only when the page was reloaded. Pure.
 */
export interface ChartScriptChanged {
  chartScriptId?: number | null;
  strategyId?: number | null;
  revision?: string | null;
}

/** The chart key of the script that changed (`mine:<id>` / `strategy:<id>`), or null for a payload naming neither. */
export function changedScriptKey(e: ChartScriptChanged | null | undefined): string | null {
  if (!e) return null;
  if (typeof e.chartScriptId === 'number' && e.chartScriptId > 0) return `mine:${e.chartScriptId}`;
  if (typeof e.strategyId === 'number' && e.strategyId > 0) return `strategy:${e.strategyId}`;
  return null;
}

/** The engine id of a saved chart script's key (`mine:21` → 21); null for anything else (drafts, strategies, examples). */
export function savedIdOfKey(key: string): number | null {
  const m = /^mine:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** A saved chart script as the engine has it now. */
export interface LatestChartScript {
  name: string;
  pineSource: string;
  kind?: string | null;
}

/**
 * The item a saved script on the chart runs as from now: its newest name, source and kind. Null when nothing it runs
 * changed (the same source — the chart's own save, already run by "Update on chart", or a rename's echo with the
 * same text is not run twice).
 */
export function refreshedItem(
  item: ChartScriptItem,
  latest: LatestChartScript,
): ChartScriptItem | null {
  if (item.pineSource === latest.pineSource) return null;
  return {
    ...item,
    name: latest.name || item.name,
    pineSource: latest.pineSource,
    kind:
      latest.kind === 'strategy'
        ? 'strategy'
        : latest.kind === 'indicator'
          ? 'indicator'
          : item.kind,
  };
}
