import { describe, expect, it } from 'vitest';

import { run } from './diagnostics.fixtures';
import { NO_CALL_SITES, NOT_IN_CALL_SITES, outputSourceOf, outputSources } from './plot-sources';

describe('outputSources', () => {
  it('maps each output to its render-model series key and its source call', () => {
    const list = outputSources(run().run);
    const byKey = Object.fromEntries(list.map((o) => [o.seriesKey, o]));
    expect(byKey['plot:0']).toMatchObject({
      kind: 'plot',
      title: 'Fast',
      pane: 'script',
      source: { line: 5, column: 1, function: 'plot' },
      sourceNote: null,
    });
    // plotshape shares the plot family's id space: id 1 is the second plot-family call.
    expect(byKey['marker:1']).toMatchObject({ kind: 'marker', pane: 'main', source: { line: 6 } });
    expect(byKey['hline:0'].source?.line).toBe(7);
    expect(byKey['fill:0'].source?.line).toBe(8);
  });

  it('lists the price pane first', () => {
    const panes = outputSources(run().run).map((o) => o.pane);
    expect(panes.indexOf('script')).toBeGreaterThan(panes.lastIndexOf('main'));
  });

  it('puts every output in the price pane for an overlay script', () => {
    expect(outputSources(run({ overlay: true }).run).every((o) => o.pane === 'main')).toBe(true);
  });

  it('says so when the engine sent no call sites', () => {
    const list = outputSources(run({ callSites: null }).run);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((o) => o.source === null && o.sourceNote === NO_CALL_SITES)).toBe(true);
  });

  it('says so when an output has no call in the list', () => {
    const list = outputSources(run({ extraPlot: true }).run);
    expect(outputSourceOf(list, 'plot:3')).toMatchObject({
      source: null,
      sourceNote: NOT_IN_CALL_SITES,
    });
  });

  it('warns when the call at that position has another title', () => {
    const list = outputSources(
      run({ callSites: [{ function: 'plot', title: 'Other', line: 5, column: 1 }] }).run,
    );
    const o = outputSourceOf(list, 'plot:0')!;
    expect(o.source?.line).toBe(5);
    expect(o.sourceNote).toContain('“Other”');
  });

  it('is empty for a run without outputs', () => {
    expect(outputSources(run({ outputs: 'none' }).run)).toEqual([]);
    expect(outputSources(null)).toEqual([]);
  });

  it('finds nothing for an unknown key', () => {
    expect(outputSourceOf(outputSources(run().run), 'plot:42')).toBeNull();
  });
});
