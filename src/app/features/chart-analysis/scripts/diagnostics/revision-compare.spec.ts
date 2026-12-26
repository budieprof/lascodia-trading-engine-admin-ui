import { firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { ChartScriptVersionDto } from '@core/api/scripting.types';
import { H, T0, rawReport, run } from './diagnostics.fixtures';
import {
  NO_SOURCE,
  NO_STORED_RUN,
  chartScriptRevisionReader,
  compareRuns,
  compareSides,
  fromStrategyVersions,
  parseInputs,
  strategyRevisionReader,
  type RevisionSide,
} from './revision-compare';

const V = (n: number, current = false): ChartScriptVersionDto => ({
  id: 100 + n,
  scriptId: 7,
  versionNumber: n,
  name: 'Squeeze',
  kind: 'indicator',
  inputs: { Length: n },
  revision: `rev${n}`,
  action: 'Saved',
  note: null,
  createdBy: 'ola',
  createdAt: '2026-12-20T10:00:00Z',
  isCurrent: current,
});

describe('readers', () => {
  it("reads a saved script's versions and one version's source by GET", async () => {
    const svc = {
      versions: vi.fn(() => of([V(2, true), V(1)])),
      version: vi.fn(() => of({ ...V(1), pineSource: 'src1' })),
    };
    const reader = chartScriptRevisionReader(svc, '7');
    const list = await firstValueFrom(reader.list());
    expect(list.map((r) => [r.versionId, r.isCurrent, r.revision])).toEqual([
      [102, true, 'rev2'],
      [101, false, 'rev1'],
    ]);
    const side = await firstValueFrom(reader.side(list[1]));
    expect(svc.version).toHaveBeenCalledWith('7', 101);
    expect(side).toMatchObject({
      label: 'v1',
      source: 'src1',
      inputs: { Length: 1 },
      revision: 'rev1',
    });
  });

  it("reads a strategy's captured versions with their sources and inputs", async () => {
    const row = {
      id: 5,
      strategyId: 9,
      versionNumber: 3,
      name: 'S',
      description: null,
      parametersJson: null,
      riskProfileId: null,
      riskOverridesJson: null,
      sizingConfigJson: null,
      sessionFilterJson: null,
      regimeGateJson: null,
      multiTimeframeGateJson: null,
      capturedAt: '2026-12-01T00:00:00Z',
      changeReason: 'tuned',
      scriptSource: 'strategy("s")',
      scriptInputsJson: '{"Length":5}',
    };
    const svc = {
      getVersions: vi.fn(() =>
        of({ data: [row], status: true, message: null, responseCode: '00' }),
      ),
    };
    const reader = strategyRevisionReader(svc, 9);
    const [rev] = await firstValueFrom(reader.list());
    expect(rev).toMatchObject({
      action: 'Captured',
      revision: null,
      note: 'tuned',
      inputs: { Length: 5 },
    });
    expect((await firstValueFrom(reader.side(rev))).source).toBe('strategy("s")');
  });

  it('turns a refused strategy read into an error', async () => {
    const svc = {
      getVersions: () =>
        of({ data: null, status: false, message: 'Not found', responseCode: '-14' }),
    };
    await expect(firstValueFrom(strategyRevisionReader(svc, 9).list())).rejects.toThrow(
      'Not found',
    );
    const failing = { getVersions: () => throwError(() => new Error('down')) };
    await expect(firstValueFrom(strategyRevisionReader(failing, 9).list())).rejects.toThrow('down');
  });

  it('parses stored inputs defensively', () => {
    expect(parseInputs('{"a":1}')).toEqual({ a: 1 });
    expect(parseInputs('[1]')).toBeNull();
    expect(parseInputs('{oops')).toBeNull();
    expect(parseInputs(null)).toBeNull();
    expect(fromStrategyVersions([])).toEqual([]);
  });
});

const side = (over: Partial<RevisionSide>): RevisionSide => ({
  label: 'A',
  name: 'Squeeze',
  source: 'a\nb\nc',
  inputs: { Length: 1 },
  revision: 'r1',
  ...over,
});

describe('compareSides', () => {
  it('counts changed lines and inputs', () => {
    const c = compareSides(
      side({}),
      side({ label: 'B', source: 'a\nB\nc\nd', inputs: { Length: 2 } }),
    );
    expect(c.sameSource).toBe(false);
    expect([c.linesRemoved, c.linesAdded]).toEqual([1, 2]);
    expect(c.inputChanges).toHaveLength(1);
    expect(c.summary).toBe('Source −1 +2 lines · 1 input override differs.');
  });

  it('says the source is the same and names a rename', () => {
    const c = compareSides(side({}), side({ name: 'Other', revision: 'r2' }));
    expect(c.sameSource).toBe(true);
    expect(c.nameChange).toEqual({ before: 'Squeeze', after: 'Other' });
    expect(c.summary).toContain('Same source');
    expect(c.summary).toContain('renamed');
    expect(c.summary).toContain('different revisions');
  });

  it('says when a side has no source', () => {
    const c = compareSides(side({ source: null, label: 'v1' }), side({}));
    expect(c.linesAdded).toBeNull();
    expect(c.summary).toBe(`v1: ${NO_SOURCE}`);
  });
});

describe('compareRuns', () => {
  it('says there is no stored run without a run on each side', () => {
    expect(compareRuns(run(), null)).toEqual({ state: 'missing', reason: NO_STORED_RUN });
  });

  it('refuses runs on different timeframes or periods, in words', () => {
    expect(compareRuns(run(), run({ timeframe: '240' })).state).toBe('incomparable');
    const far = compareRuns(run(), run({ firstIndex: 50 }));
    expect(far).toMatchObject({ state: 'incomparable' });
    expect(compareRuns(run({ outputs: 'none' }), run()).state).toBe('incomparable');
  });

  it('counts the bars where a plot differs, on the bars both hold', () => {
    const before = run({ values: [1, 2, 3, 4, 5] });
    const after = run({ values: [1, 2, 9, 4, null], firstIndex: 0 });
    const c = compareRuns(before, after);
    if (c.state !== 'compared') throw new Error(c.state);
    expect(c.commonBars).toBe(5);
    expect(c.plots[0]).toEqual({ title: 'Fast', differing: 2, common: 5, firstMs: T0 + 2 * H });
  });

  it('aligns by bar open time when the windows overlap', () => {
    const c = compareRuns(
      run({ values: [1, 2, 3, 4, 5] }),
      run({ firstIndex: 2, values: [3, 4, 5, 6, 7] }),
    );
    if (c.state !== 'compared') throw new Error(c.state);
    expect(c.commonBars).toBe(3);
    expect(c.plots[0].differing).toBe(0);
  });

  it('lists plots only one side has', () => {
    const c = compareRuns(run(), run({ extraPlot: true }));
    if (c.state !== 'compared') throw new Error(c.state);
    expect(c.onlyAfter).toEqual(['Slow']);
    expect(c.onlyBefore).toEqual([]);
  });

  it('compares strategy figures without rescaling them', () => {
    const c = compareRuns(run({ report: rawReport(10) }), run({ report: rawReport(25) }));
    if (c.state !== 'compared') throw new Error(c.state);
    expect(c.metrics.find((m) => m.label === 'Net profit')).toEqual({
      label: 'Net profit',
      before: 10,
      after: 25,
      delta: 15,
    });
    expect(c.metrics.find((m) => m.label === 'Percent profitable')?.after).toBe(100);
  });

  it('never changes either run', () => {
    const a = run();
    const b = run({ values: [0, 0, 0, 0, 0] });
    const copy = structuredClone([a.run, b.run]);
    compareRuns(a, b);
    expect([a.run, b.run]).toEqual(copy);
  });
});
