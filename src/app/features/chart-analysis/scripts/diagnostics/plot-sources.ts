import { codePositions } from '@shared/pine-chart/render/build-render-model';
import type { PineCallSite, PineRunResult } from '@shared/pine-chart/model/pine-outputs.types';

/**
 * C25: each output of a run — plot, plotshape, plotcandle, bgcolor, barcolor, hline, fill — with the series the
 * renderer draws it as (its render-model key: `plot:3`, `marker:4`, `candle:5`, `bgcolor:6`, `barcolor`, `hline:0`,
 * `fill:1`) and the call in the source that made it, when the engine sent the compile's call sites
 * (`compile.plots`). Pure: read from the run, nothing of it changed.
 *
 * Pine numbers outputs in source order, one counter per id space (the plot family, hlines, fills): the shared
 * renderer's `codePositions` is the one place that rule lives, and is reused here.
 */

export type OutputKind =
  'plot' | 'candle' | 'marker' | 'background' | 'barcolor' | 'hline' | 'fill';

export interface OutputSource {
  /** The render-model key the renderer, the status line and the Style tab use. */
  seriesKey: string;
  kind: OutputKind;
  /** Output id in its id space. */
  id: number;
  title: string;
  /** The price pane or the script's own pane. */
  pane: 'main' | 'script';
  /** The call that made it (1-based); null when the engine did not say. */
  source: { line: number; column: number; function: string } | null;
  /** Words for a missing or doubtful source position; null when the position is plain. */
  sourceNote: string | null;
}

export const NO_CALL_SITES =
  'This engine did not send where each output is in the source (compile call sites).';
export const NOT_IN_CALL_SITES = 'The engine listed no call for this output.';

/** Every output of `run`, in the renderer's pane order (price pane first), with its source call. */
export function outputSources(run: PineRunResult | null | undefined): OutputSource[] {
  const outputs = run?.outputs;
  if (!outputs) return [];
  const overlay = run?.compile?.declaration?.overlay ?? true;
  const paneOf = (force: boolean): 'main' | 'script' => (overlay || force ? 'main' : 'script');
  const sites: readonly PineCallSite[] | null = run?.compile?.plots?.length
    ? run.compile.plots
    : null;
  const position = sites ? codePositions(sites) : null;

  const out: OutputSource[] = [];
  const add = (
    kind: OutputKind,
    id: number,
    seriesKey: string,
    codeKey: string,
    title: string,
    rawTitle: string | null | undefined,
    pane: 'main' | 'script',
  ) => {
    let source: OutputSource['source'] = null;
    let sourceNote: string | null = NO_CALL_SITES;
    if (sites && position) {
      const at = position.get(codeKey);
      const site = at === undefined ? undefined : sites[at];
      if (!site || !(site.line > 0)) sourceNote = NOT_IN_CALL_SITES;
      else {
        source = {
          line: site.line,
          column: site.column > 0 ? site.column : 1,
          function: site.function,
        };
        const a = rawTitle?.trim();
        const b = site.title?.trim();
        sourceNote =
          a && b && a !== b
            ? `The call at line ${site.line} is titled “${b}”, not “${a}”: the position may not be this output's.`
            : null;
      }
    }
    out.push({ seriesKey, kind, id, title, pane, source, sourceNote });
  };

  for (const p of outputs.plots)
    add(
      'plot',
      p.id,
      `plot:${p.id}`,
      `plot:${p.id}`,
      p.title?.trim() || `Plot ${p.plotNumber}`,
      p.title,
      paneOf(p.forceOverlay),
    );
  for (const c of outputs.candles)
    add(
      'candle',
      c.id,
      `candle:${c.id}`,
      `plot:${c.id}`,
      c.title?.trim() || `Plot ${c.plotNumber}`,
      c.title,
      paneOf(c.forceOverlay),
    );
  for (const m of outputs.markers)
    add(
      'marker',
      m.id,
      `marker:${m.id}`,
      `plot:${m.id}`,
      m.title?.trim() || `Plot ${m.plotNumber}`,
      m.title,
      paneOf(m.forceOverlay),
    );
  for (const b of outputs.backgrounds)
    add(
      'background',
      b.id,
      `bgcolor:${b.id}`,
      `plot:${b.id}`,
      b.title?.trim() || 'Background',
      b.title,
      paneOf(b.forceOverlay),
    );
  for (const b of outputs.barColors)
    add('barcolor', b.id, 'barcolor', `plot:${b.id}`, 'Bar colour', b.title, 'main');
  for (const h of outputs.hlines)
    add(
      'hline',
      h.id,
      `hline:${h.id}`,
      `hline:${h.id}`,
      h.title?.trim() || `Level ${h.price}`,
      h.title,
      paneOf(false),
    );
  for (const f of outputs.fills)
    add(
      'fill',
      f.id,
      `fill:${f.id}`,
      `fill:${f.id}`,
      f.title?.trim() || 'Fill',
      f.title,
      paneOf(false),
    );
  return out.sort((a, b) => (a.pane === b.pane ? 0 : a.pane === 'main' ? -1 : 1));
}

/** The output a series key names (a plot clicked or hovered on the chart, a status-line value); null if none. */
export function outputSourceOf(
  sources: readonly OutputSource[],
  seriesKey: string,
): OutputSource | null {
  return sources.find((s) => s.seriesKey === seriesKey) ?? null;
}
