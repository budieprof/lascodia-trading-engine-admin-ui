import type { PaneModel, PineRenderModel } from '@shared/pine-chart/render/render-model';
import type { Bar } from '../../datafeed/candle-feed.service';
import type { InformationCut } from '../../replay/cut/information-cut';
import type { DataWindowSection } from '../value-providers';
import { priceFrame, type ExportTarget } from './export-data';

/** A hidden output retains its Pine dataWindow flag. Filter a shallow view
 * of each pane before reading rows. Never modify the renderer's model. */
export function visibleOutputs(model: PineRenderModel): PineRenderModel {
  const pane = (p: PaneModel) => ({
    ...p,
    series: p.series.filter((s) => s.display.pane && s.display.dataWindow),
    markers: p.markers.filter((m) => m.display.pane && m.display.dataWindow),
  });
  return {
    ...model,
    panes: {
      main: pane(model.panes.main),
      script: model.panes.script ? pane(model.panes.script) : null,
    },
  };
}

export function plottedFrame(
  target: ExportTarget,
  cut: InformationCut,
  bars: readonly Bar[],
  range: { from: number; to: number } | null,
  values: (index: number) => DataWindowSection[],
) {
  if (target === 'csv') return priceFrame(cut, bars, values);
  if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) return null;
  const start = Math.max(0, Math.ceil(range.from));
  const end = Math.min(bars.length, Math.floor(range.to) + 1);
  return start >= end ? null : priceFrame(cut, bars.slice(start, end));
}
