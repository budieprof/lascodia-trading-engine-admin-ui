import type { ActiveIndicator } from '../chart/chart-host.component';
import type { ScriptInputValues } from '@core/api/scripting.types';
import type { ChartScriptItem } from '../scripts/chart-script.service';
import type { PaneConfirmation, ScriptState } from '../scripts/script-attachment';
import type { ChartScriptResult } from '../scripts/chart-script.model';
import type { ChartScriptLayer } from '../scripts/script-layers';
import { defaultParams, type IndicatorDef } from '../indicators/registry';

/**
 * The other charts of a multi-chart layout (CC-I5), pure: their own studies and scripts, which script runs they can
 * share with the main chart, and which charts a link group ties together.
 */

/** A Pine indicator on one of the other charts, and its latest run there. */
export interface PanelScript {
  /** Session identity survives input changes. A new addition gets a fresh identity. */
  attachment?: number;
  confirmation?: PaneConfirmation;
  /** Session only. Pane calculations always use standard bars through live. */
  execution?: {
    readonly attachment: number;
    readonly source?: 'refresh' | 'main';
    readonly state: ScriptState;
    readonly landed?: {
      readonly symbol: string;
      readonly resolution: string;
      readonly savedVersion?: number;
      readonly inputs: ScriptInputValues;
      readonly reader: string;
    };
  };
  item: ChartScriptItem;
  /** In memory only. A candle retry must never adopt another reader's source or inputs. */
  reader?: string | null;
  values: ScriptInputValues;
  /** Its own run on this chart (null until it lands, or when the main chart's identical run is shown). */
  result: ChartScriptResult | null;
  /** Why its last run failed, in the engine's words; null when it did not. */
  error: string | null;
  /** The open of the chart's last bar when it last ran (a new bar runs it again). */
  ranTo: number | null;
}

export function ownsPanelScript(
  script: Pick<PanelScript, 'reader'>,
  reader?: string | null,
): boolean {
  return reader === undefined || (!!reader && script.reader === reader);
}

/** Keep the definition for its owner. The linked view must lose access
 * immediately, even before the effect that stops an active run. */
export function panelScriptRows(
  scripts: PanelScript[],
  reader?: string,
  denial?: (item: ChartScriptItem, script: PanelScript) => string | null,
): PanelScript[] {
  if (reader === undefined) return scripts;
  let rows: PanelScript[] | undefined;
  for (const [index, s] of scripts.entries()) {
    const reason = ownsPanelScript(s, reader)
      ? denial?.(s.item, s)
      : 'The chart reader changed. Open a layout for this reader.';
    if (!reason) continue;
    const { key, source, kind } = s.item;
    rows ??= [...scripts];
    rows[index] = {
      item: { key, source, kind, name: 'Script paused', description: '' },
      values: {},
      result: null,
      ranTo: null,
      error: reason,
    };
  }
  return rows ?? scripts;
}

/** A chart's studies with `def` added at its defaults. */
export function withStudy(
  studies: readonly ActiveIndicator[],
  def: IndicatorDef,
  uid: string,
): ActiveIndicator[] {
  return [...studies, { uid, defId: def.id, params: defaultParams(def), visible: true }];
}

/** A chart's studies without `uid`. */
export function withoutStudy(studies: readonly ActiveIndicator[], uid: string): ActiveIndicator[] {
  return studies.filter((s) => s.uid !== uid);
}

/** The studies another chart can take: those reading only its own bars (a multi-symbol study needs the main chart's feed). */
export function panelStudyChoices(defs: readonly IndicatorDef[]): IndicatorDef[] {
  return defs.filter((d) => !d.needsCompare);
}

/** A run on the main chart, as far as sharing reads it. */
export interface MainRun {
  item: Pick<ChartScriptItem, 'key'> & Partial<ChartScriptItem>;
  /** Session-only provenance for sharing a completed result between panes. */
  reader?: string | null;
  landedInputs?: ScriptInputValues;
  values: ScriptInputValues;
  symbol: string;
  resolution: string;
  result: ChartScriptResult;
  until?: number;
  chartType?: string;
}

/**
 * The main chart's run of the same script with the same inputs on the same series (to now, on standard bars), when
 * there is one: another chart showing it draws that run instead of asking the engine for a second identical one.
 */
export function sharedRun(
  main: readonly MainRun[],
  script: Pick<PanelScript, 'item' | 'values'>,
  symbol: string,
  resolution: string,
  reader?: string | null,
): MainRun | null {
  return (
    main.find(
      (r) =>
        r.item.key === script.item.key &&
        r.symbol.toUpperCase() === symbol.toUpperCase() &&
        r.resolution === resolution &&
        r.until === undefined &&
        (r.chartType ?? 'standard') === 'standard' &&
        (reader === undefined ||
          (!!reader &&
            r.reader === reader &&
            r.item.kind === script.item.kind &&
            r.item.source === script.item.source &&
            r.item.pineSource === script.item.pineSource &&
            r.item.strategyId === script.item.strategyId &&
            JSON.stringify(r.item.strategyProperties) ===
              JSON.stringify(script.item.strategyProperties))) &&
        JSON.stringify(reader === undefined ? r.values : (r.landedInputs ?? r.values)) ===
          JSON.stringify(script.values),
    ) ?? null
  );
}

/** The layers another chart draws: each script's own run, or the main chart's identical one. */
export function panelLayers(
  scripts: readonly PanelScript[],
  main: readonly MainRun[],
  symbol: string,
  resolution: string,
  reader?: string | null,
  denial?: (item: ChartScriptItem, script: PanelScript) => string | null,
): ChartScriptLayer[] {
  const out: ChartScriptLayer[] = [];
  for (const s of scripts) {
    if (!ownsPanelScript(s, reader) || denial?.(s.item, s)) continue;
    const own = s.execution?.landed;
    const matches =
      !own ||
      (s.execution?.attachment === s.attachment &&
        own.symbol === symbol &&
        own.resolution === resolution &&
        own.reader === reader &&
        (own.inputs === s.values || JSON.stringify(own.inputs) === JSON.stringify(s.values)));
    const result =
      sharedRun(main, s, symbol, resolution, reader)?.result ?? (matches ? s.result : null);
    if (result) out.push({ key: s.item.key, result });
  }
  return out;
}

/** The ids of the charts in `link`'s group other than `self` ('main' is the main chart); none for group 0. */
export function linkedCharts(
  self: string,
  link: number,
  main: number,
  panels: readonly { id: string; link: number }[],
): string[] {
  if (!link) return [];
  const out: string[] = [];
  if (self !== 'main' && main === link) out.push('main');
  for (const p of panels) if (p.id !== self && p.link === link) out.push(p.id);
  return out;
}
