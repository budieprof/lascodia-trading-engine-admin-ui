import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector, signal, type Signal } from '@angular/core';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { appStorage, type StorageIdentity } from '@core/storage/app-storage';
import {
  DraftAutosaver,
  draftKey,
  readDraft,
  writeDraft,
} from '@features/scripting/shared/draft-store';
import { defer, firstValueFrom, of, throwError, Subject } from 'rxjs';

import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { StrategiesService } from '@core/services/strategies.service';
import { NotificationService } from '@core/notifications/notification.service';
import { ThemeService, type Theme } from '@core/theme/theme.service';
import type {
  ChartIndicatorScriptDetailDto,
  ChartIndicatorScriptDto,
  ScriptInputDto,
  ScriptInputValues,
  ScriptRunRequest,
} from '@core/api/scripting.types';
import {
  ChartScriptService,
  DRAFTS_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  savedScriptId,
  startingValues,
  type ChartScriptItem,
} from './chart-script.service';

function dto(
  id: number,
  name: string,
  pineSource = `//@version=6\nindicator("${name}")`,
  inputs: ScriptInputValues | null = null,
): ChartIndicatorScriptDto {
  return {
    id,
    name,
    kind: 'indicator',
    pineSource,
    inputs,
    createdAt: '2026-10-06T00:00:00Z',
    updatedAt: '2026-10-06T00:00:00Z',
  };
}

function legacy(id: string, name: string, source = `//@version=6\nindicator("${name}")`) {
  return { id, name, source, kind: 'indicator', updatedAt: 1 };
}

function make(
  scripting: Partial<Record<keyof ScriptingService, unknown>>,
  identity?: Signal<StorageIdentity | null>,
  permissions = signal<string[]>([
    Permission.AccessViewer,
    Permission.AccessOperator,
    Permission.StrategiesRead,
  ]),
) {
  const list = vi.fn(() => of({ status: true, data: { data: [] } }));
  const notify = { error: vi.fn(), success: vi.fn(), warning: vi.fn() };
  const theme = { current: 'light' as Theme };
  const injector = Injector.create({
    providers: [
      { provide: ScriptingService, useValue: { listChartScripts: () => of([]), ...scripting } },
      {
        provide: StrategiesService,
        useValue: { list },
      },
      { provide: NotificationService, useValue: notify },
      { provide: ThemeService, useValue: { theme: () => theme.current } },
      ...(identity
        ? [
            {
              provide: FeatureFlagsService,
              useValue: { isOn: (flag: string) => flag === 'chart-readability' },
            },
            {
              provide: AuthService,
              useValue: {
                storageIdentity: identity,
                hasPermission: (key: string) => permissions().includes(key),
              },
            },
          ]
        : []),
      { provide: ChartScriptService, useClass: ChartScriptService },
    ],
  });
  return { svc: injector.get(ChartScriptService), notify, theme, list };
}

describe('ChartScriptService — engine-backed "My scripts"', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('loads the list from the engine on construction', () => {
    const { svc } = make({ listChartScripts: () => of([dto(7, 'EMA')]) });
    expect(svc.savedScripts().map((s) => [s.id, s.name])).toEqual([['7', 'EMA']]);
  });

  it('uploads localStorage scripts once and clears the key only when all succeed', () => {
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify([legacy('a', 'One'), legacy('b', 'Two')]),
    );
    let next = 10;
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      of(dto(next++, req.name, req.pineSource)),
    );
    const { svc, notify } = make({ createChartScript });
    expect(createChartScript).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(
      svc
        .savedScripts()
        .map((s) => s.name)
        .sort(),
    ).toEqual(['One', 'Two']);
    expect(notify.success).toHaveBeenCalled();
  });

  it('keeps the key and retries only transient failures; skips already-uploaded ones on retry', () => {
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify([legacy('a', 'One'), legacy('b', 'Flaky')]),
    );
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      req.name === 'Flaky'
        ? throwError(() => new ScriptingApiError('Engine unreachable', null, null, 0))
        : of(dto(1, req.name, req.pineSource)),
    );
    const { svc, notify } = make({ createChartScript });
    expect(
      JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY)!).map((s: { id: string }) => s.id),
    ).toEqual(['b']);
    expect(svc.savedScriptsError()).toContain('could not be moved');
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['1', 'local-b']);

    createChartScript.mockClear();
    const scripting = (svc as unknown as { scripting: Record<string, unknown> }).scripting;
    scripting['listChartScripts'] = () => of([dto(1, 'One')]);
    svc.loadSaved().subscribe();
    expect(createChartScript.mock.calls.map((c) => c[0].name)).toEqual(['Flaky']);
  });

  it('a 5xx is transient too', () => {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([legacy('a', 'One')]));
    make({
      createChartScript: () =>
        throwError(() => new ScriptingApiError('Server error', null, null, 500)),
    });
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).not.toBeNull();
    expect(localStorage.getItem(DRAFTS_STORAGE_KEY)).toBeNull();
  });

  it('a compile refusal (-11) becomes an unsaved draft, clears the main key and toasts once', async () => {
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify([legacy('a', 'One'), legacy('b', 'Bad', 'broken')]),
    );
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      req.name === 'Bad'
        ? throwError(() => new ScriptingApiError('PS2001 at 3:6: nope', '-11'))
        : of(dto(1, req.name, req.pineSource)),
    );
    const { svc, notify } = make({ createChartScript });
    expect(localStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    const drafts = JSON.parse(localStorage.getItem(DRAFTS_STORAGE_KEY)!);
    expect(drafts.map((d: { id: string; source: string }) => [d.id, d.source])).toEqual([
      ['draft-b', 'broken'],
    ]);
    expect(notify.warning).toHaveBeenCalledTimes(1);
    expect(notify.error).not.toHaveBeenCalled();
    expect(svc.savedScriptsError()).toBeNull();
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['1', 'draft-b']);

    const cat = await firstValueFrom(svc.listItems());
    const draft = cat.mine.find((m) => m.key === 'mine:draft-b')!;
    expect(draft.description).toBe('Unsaved draft (compile error)');
    expect(draft.pineSource).toBe('broken');

    // Later loads: no upload attempt, no toast, draft still listed.
    createChartScript.mockClear();
    notify.warning.mockClear();
    const scripting = (svc as unknown as { scripting: Record<string, unknown> }).scripting;
    scripting['listChartScripts'] = () => of([dto(1, 'One')]);
    await firstValueFrom(svc.loadSaved());
    expect(createChartScript).not.toHaveBeenCalled();
    expect(notify.warning).not.toHaveBeenCalled();
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['1', 'draft-b']);
  });

  it('saving a draft under its name retires it; deleting a draft removes it', async () => {
    localStorage.setItem(
      DRAFTS_STORAGE_KEY,
      JSON.stringify([
        { ...legacy('draft-x', 'Fixme', 'broken'), draftReason: 'nope' },
        { ...legacy('draft-y', 'Other', 'broken') },
      ]),
    );
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      of(dto(9, req.name, req.pineSource)),
    );
    const { svc } = make({ createChartScript });
    await firstValueFrom(svc.saveScript({ name: 'Fixme', source: 'fixed' }));
    expect(createChartScript).toHaveBeenCalledWith({ name: 'Fixme', pineSource: 'fixed' });
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['9', 'draft-y']);
    await firstValueFrom(svc.deleteScript('draft-y'));
    expect(localStorage.getItem(DRAFTS_STORAGE_KEY)).toBeNull();
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['9']);
  });

  it('a failed list keeps the error state and toasts', async () => {
    const { svc, notify } = make({
      listChartScripts: () => throwError(() => new ScriptingApiError('Engine down')),
    });
    expect(svc.savedScriptsError()).toBe('Engine down');
    expect(notify.error).toHaveBeenCalledWith('Engine down');
    const cat = await firstValueFrom(svc.listItems());
    expect(cat.mine).toEqual([]);
    expect(cat.mineError).toBe('Engine down');
  });

  it('PE-07: a save without a target always creates — never overwrites a script by its name', async () => {
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      of(dto(5, req.name, req.pineSource)),
    );
    const updateChartScript = vi.fn();
    const { svc } = make({
      listChartScripts: () => of([dto(3, 'Existing')]),
      createChartScript,
      updateChartScript,
    });
    await firstValueFrom(svc.saveScript({ name: ' Existing ', source: 'src' }));
    expect(createChartScript).toHaveBeenCalledWith({ name: 'Existing', pineSource: 'src' });
    expect(updateChartScript).not.toHaveBeenCalled();
    expect(svc.savedScripts().map((s) => s.id)).toEqual(['5', '3']);
  });

  it('C4: an update sends the revision it started from and the inputs saved with the script', async () => {
    const updateChartScript = vi.fn(
      (id: number, req: { name: string; pineSource: string; inputs?: ScriptInputValues | null }) =>
        of({
          ...dto(id, req.name, req.pineSource, req.inputs ?? null),
          revision: 'r2',
          latestVersion: 4,
        }),
    );
    const { svc } = make({ listChartScripts: () => of([dto(3, 'Existing')]), updateChartScript });
    const saved = await firstValueFrom(
      svc.saveScript({
        name: 'Existing',
        source: 'src2',
        note: '  tighter  ',
        target: { id: '3', revision: 'r1', inputs: { len: 9 } },
      }),
    );
    expect(updateChartScript).toHaveBeenCalledWith(3, {
      name: 'Existing',
      pineSource: 'src2',
      inputs: { len: 9 },
      expectedRevision: 'r1',
      note: 'tighter',
    });
    expect([saved.revision, saved.latestVersion]).toEqual(['r2', 4]);
  });

  it('C4: a stale save comes back as a conflict and the list is unchanged', async () => {
    const updateChartScript = vi.fn(() =>
      throwError(() => new ScriptingApiError('changed since it was loaded', '-409')),
    );
    const { svc } = make({ listChartScripts: () => of([dto(3, 'Existing')]), updateChartScript });
    const err = await firstValueFrom(
      svc.saveScript({ name: 'Existing', source: 'x', target: { id: '3', revision: 'r0' } }),
    ).catch((e) => e);
    expect(err.isConflict).toBe(true);
    expect(svc.savedScripts()[0].source).not.toBe('x');
  });

  it('an import is created with its origin recorded', async () => {
    const createChartScript = vi.fn((req: { name: string; pineSource: string }) =>
      of(dto(8, req.name, req.pineSource)),
    );
    const { svc } = make({ createChartScript });
    await firstValueFrom(
      svc.saveScript({
        name: 'EMA',
        source: 's',
        origin: {
          sourceUrl: 'https://www.tradingview.com/script/x/',
          licence: 'MIT License',
          author: 'jo',
        },
      }),
    );
    expect(createChartScript).toHaveBeenCalledWith({
      name: 'EMA',
      pineSource: 's',
      sourceUrl: 'https://www.tradingview.com/script/x/',
      licence: 'MIT License',
      author: 'jo',
    });
  });

  it('reads the C4 fields; another operator’s shared script is listed but not "mine" by name', async () => {
    const { svc } = make({
      listChartScripts: () =>
        of([
          {
            ...dto(1, 'EMA'),
            visibility: 'Shared',
            ownedByMe: false,
            createdBy: 'bob',
            revision: 'b1',
          },
          { ...dto(2, 'Mine'), visibility: 'Shared', ownedByMe: true, latestVersion: 3 },
          dto(4, 'Old engine'),
        ]),
    });
    expect(svc.savedScripts().map((s) => [s.id, s.visibility, s.ownedByMe])).toEqual([
      ['1', 'Shared', false],
      ['2', 'Shared', true],
      ['4', 'Private', true],
    ]);
    expect(svc.findOwnByName('EMA')).toBeNull();
    expect(svc.findOwnByName(' Mine ')?.id).toBe('2');
    expect(svc.findOwnByName('Mine', '2')).toBeNull();
    expect(svc.freeName('Mine')).toBe('Mine (2)');
    expect(svc.freeName('New')).toBe('New');
    const cat = await firstValueFrom(svc.listItems());
    expect(cat.mine.map((m) => m.description)).toEqual([
      'Indicator · shared by bob',
      'Indicator · shared',
      'Indicator',
    ]);
  });

  it('deletes through the engine and drops the row', async () => {
    const deleteChartScript = vi.fn(() => of(undefined));
    const { svc } = make({ listChartScripts: () => of([dto(3, 'X')]), deleteChartScript });
    await firstValueFrom(svc.deleteScript('3'));
    expect(deleteChartScript).toHaveBeenCalledWith(3);
    expect(svc.savedScripts()).toEqual([]);
  });

  it('sends the forming bar for an indicator preview but never for a strategy backtest', () => {
    const run = vi.fn(() => of({ compile: { success: true, diagnostics: [], inputs: [] } }));
    const { svc } = make({ run });
    const live = { t: 1, o: 1, h: 1, l: 1, c: 1, v: 0 };
    svc
      .runOnChart(
        {
          key: 'k',
          source: 'mine',
          name: 'i',
          description: '',
          kind: 'indicator',
          pineSource: 's',
        },
        'EURUSD',
        '60' as never,
        {},
        100,
        { liveBar: live },
      )
      .subscribe();
    svc
      .runOnChart(
        {
          key: 'k2',
          source: 'mine',
          name: 's',
          description: '',
          kind: 'strategy',
          pineSource: 's',
        },
        'EURUSD',
        '60' as never,
        {},
        100,
        { liveBar: live },
      )
      .subscribe();
    const calls = run.mock.calls as unknown as [{ mode: string; liveBar?: unknown }][];
    expect(calls[0][0]).toMatchObject({ mode: 'preview', liveBar: live });
    expect(calls[1][0].mode).toBe('backtest');
    expect(calls[1][0].liveBar).toBeUndefined();
  });

  it('PC-09: runs on the Heikin-Ashi bars under Heikin-Ashi candles — no forming bar there', () => {
    const run = vi.fn(() => of({ compile: { success: true, diagnostics: [], inputs: [] } }));
    const { svc } = make({ run });
    const live = { t: 1, o: 1, h: 1, l: 1, c: 1, v: 0 };
    const indicator: ChartScriptItem = {
      key: 'k',
      source: 'mine',
      name: 'i',
      description: '',
      kind: 'indicator',
      pineSource: 's',
    };
    svc
      .runOnChart(indicator, 'EURUSD', '60' as never, {}, 100, {
        liveBar: live,
        chartType: 'heikinashi',
      })
      .subscribe();
    svc
      .runOnChart(indicator, 'EURUSD', '60' as never, {}, 100, {
        liveBar: live,
        chartType: 'standard',
      })
      .subscribe();
    const calls = run.mock.calls as unknown as [{ chartType?: string; liveBar?: unknown }][];
    expect(calls[0][0].chartType).toBe('heikinashi');
    // The engine takes a forming bar on the standard chart only.
    expect(calls[0][0].liveBar).toBeUndefined();
    // The standard bars: the request is as it always was.
    expect(calls[1][0].chartType).toBeUndefined();
    expect(calls[1][0].liveBar).toEqual(live);
  });

  it('PC-08: runs to Bar Replay’s head — the bars opening before its close, no forming bar', () => {
    const run = vi.fn(() => of({ compile: { success: true, diagnostics: [], inputs: [] } }));
    const { svc } = make({ run });
    const live = { t: 1, o: 1, h: 1, l: 1, c: 1, v: 0 };
    const indicator: ChartScriptItem = {
      key: 'k',
      source: 'mine',
      name: 'i',
      description: '',
      kind: 'indicator',
      pineSource: 's',
    };
    const headClose = Date.UTC(2026, 8, 1, 13);
    svc
      .runOnChart(indicator, 'EURUSD', '60' as never, {}, 2000, { liveBar: live, toMs: headClose })
      .subscribe();
    svc.runOnChart(indicator, 'EURUSD', '60' as never, {}, 2000, { liveBar: live }).subscribe();
    const calls = run.mock.calls as unknown as [
      { toUtc?: string; liveBar?: unknown; lastBars: number },
    ][];
    expect(calls[0][0]).toMatchObject({ toUtc: '2026-09-01T13:00:00.000Z', lastBars: 2000 });
    // The head is a closed bar of the past: nothing forms there.
    expect(calls[0][0].liveBar).toBeUndefined();
    // Outside replay: up to now, on the forming bar.
    expect(calls[1][0].toUtc).toBeUndefined();
    expect(calls[1][0].liveBar).toEqual(live);
  });

  it('PC-I6: asks for a trace of a bar span and for the profile', () => {
    const run = vi.fn(() => of({ compile: { success: true, diagnostics: [], inputs: [] } }));
    const { svc } = make({ run });
    const indicator: ChartScriptItem = {
      key: 'k',
      source: 'mine',
      name: 'i',
      description: '',
      kind: 'indicator',
      pineSource: 's',
    };
    svc
      .runOnChart(indicator, 'EURUSD', '60' as never, {}, 500, {
        trace: { fromBar: 480, toBar: 499 },
        profile: true,
      })
      .subscribe();
    svc.runOnChart(indicator, 'EURUSD', '60' as never).subscribe();
    const calls = run.mock.calls as unknown as [{ trace?: unknown; profile?: boolean }][];
    expect(calls[0][0]).toMatchObject({ trace: { fromBar: 480, toBar: 499 }, profile: true });
    expect('trace' in calls[1][0] || 'profile' in calls[1][0]).toBe(false);
  });

  it('itemForSource gives every editor script a key of its own (PC-07)', () => {
    const { svc } = make({});
    const a = svc.itemForSource('// a', 'indicator');
    const b = svc.itemForSource('// b', 'indicator');
    expect(a.key).toMatch(/^editor:/);
    expect(b.key).toMatch(/^editor:/);
    expect(a.key).not.toBe(b.key);
    expect(svc.itemForSource('// saved', 'indicator', 'S', 'mine:7')).toMatchObject({
      key: 'mine:7',
      source: 'mine',
      pineSource: '// saved',
    });
  });

  it("sends the console's theme as it is when each run is requested (chart.bg_color)", () => {
    const run = vi.fn(() => of({ compile: { success: true, diagnostics: [], inputs: [] } }));
    const { svc, theme } = make({ run });
    const indicator: ChartScriptItem = {
      key: 'k',
      source: 'mine',
      name: 'i',
      description: '',
      kind: 'indicator',
      pineSource: 's',
    };
    const strategy: ChartScriptItem = { ...indicator, key: 'k2', kind: 'strategy' };
    theme.current = 'dark';
    svc.runOnChart(indicator, 'EURUSD', '60' as never).subscribe();
    svc.runOnChart(strategy, 'EURUSD', '60' as never).subscribe();
    theme.current = 'light';
    svc.runOnChart(indicator, 'EURUSD', '60' as never).subscribe();
    const calls = run.mock.calls as unknown as [{ theme?: string }][];
    expect(calls.map((c) => c[0].theme)).toEqual(['dark', 'dark', 'light']);
  });
});

describe('ChartScriptService — saved default inputs ("Save as default")', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const COLOUR_OFF = { 'Display::Colour candles': false };

  it('reads the inputs saved with each script', () => {
    const { svc } = make({
      listChartScripts: () => of([dto(20, 'Smart Algo v2', 'src', COLOUR_OFF), dto(5, 'v1')]),
    });
    expect(svc.savedScripts().map((s) => [s.id, s.inputs])).toEqual([
      ['20', COLOUR_OFF],
      ['5', {}],
    ]);
  });

  it('stores the overrides with the name and source the engine has now; none clears them', async () => {
    const getChartScript = vi.fn((id: number) => of(dto(id, 'Renamed elsewhere', 'newer src')));
    const updateChartScript = vi.fn(
      (id: number, req: { name: string; pineSource: string; inputs?: ScriptInputValues | null }) =>
        of(dto(id, req.name, req.pineSource, req.inputs ?? null)),
    );
    const { svc } = make({
      listChartScripts: () => of([dto(20, 'Smart Algo v2', 'old src')]),
      getChartScript,
      updateChartScript,
    });

    const saved = await firstValueFrom(svc.saveDefaultInputs('20', COLOUR_OFF));
    expect(getChartScript).toHaveBeenCalledWith(20);
    // An engine without C4 sends no revision: nothing to check against.
    expect(updateChartScript).toHaveBeenCalledWith(20, {
      name: 'Renamed elsewhere',
      pineSource: 'newer src',
      inputs: COLOUR_OFF,
    });
    expect(saved.inputs).toEqual(COLOUR_OFF);
    expect(svc.savedScripts()[0]).toMatchObject({ id: '20', inputs: COLOUR_OFF });

    await firstValueFrom(svc.saveDefaultInputs('20', {}));
    expect(updateChartScript.mock.calls[1][1].inputs).toBeNull();
    expect(svc.savedScripts()[0].inputs).toEqual({});
  });

  it('only a script in the engine keeps default inputs', async () => {
    const getChartScript = vi.fn();
    const { svc } = make({ getChartScript });
    await expect(firstValueFrom(svc.saveDefaultInputs('draft-x', COLOUR_OFF))).rejects.toThrow(
      'Only a script saved in the engine',
    );
    await expect(firstValueFrom(svc.saveDefaultInputs('local-y', COLOUR_OFF))).rejects.toThrow();
    expect(getChartScript).not.toHaveBeenCalled();
  });

  it('C4: "Save as default" sends the revision it read, and retries once when it raced an edit', async () => {
    let reads = 0;
    const getChartScript = vi.fn((id: number) =>
      of({ ...dto(id, 'Smart Algo v2', `src ${++reads}`), revision: `r${reads}` }),
    );
    const updateChartScript = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new ScriptingApiError('changed', '-409')))
      .mockImplementationOnce(
        (
          id: number,
          req: { name: string; pineSource: string; inputs?: ScriptInputValues | null },
        ) => of(dto(id, req.name, req.pineSource, req.inputs ?? null)),
      );
    const { svc } = make({
      listChartScripts: () => of([dto(20, 'Smart Algo v2', 'old src')]),
      getChartScript,
      updateChartScript,
    });
    const saved = await firstValueFrom(svc.saveDefaultInputs('20', COLOUR_OFF));
    expect(updateChartScript.mock.calls.map((c) => c[1].expectedRevision)).toEqual(['r1', 'r2']);
    expect(updateChartScript.mock.calls[1][1].pineSource).toBe('src 2');
    expect(saved.inputs).toEqual(COLOUR_OFF);
  });

  it('a script added to the chart starts with its saved inputs; anything else with none', () => {
    const { svc } = make({
      listChartScripts: () => of([dto(20, 'Smart Algo v2', 'src', COLOUR_OFF)]),
    });
    const mine = (key: string): ChartScriptItem => ({
      key,
      source: 'mine',
      name: 'x',
      description: '',
      kind: 'indicator',
    });
    expect(savedScriptId(mine('mine:20'))).toBe('20');
    expect(savedScriptId(mine('mine:draft-a'))).toBeNull();
    expect(savedScriptId(mine('editor:current'))).toBeNull();
    expect(savedScriptId({ key: 'example:ema', source: 'example' })).toBeNull();
    const start = startingValues(mine('mine:20'), svc.savedScripts());
    expect(start).toEqual(COLOUR_OFF);
    start['Display::Colour candles'] = true; // a copy: the saved script is untouched
    expect(svc.savedScripts()[0].inputs).toEqual(COLOUR_OFF);
    expect(startingValues(mine('mine:21'), svc.savedScripts())).toEqual({});
    expect(startingValues({ key: 'strategy:7', source: 'strategy' }, svc.savedScripts())).toEqual(
      {},
    );
  });
});

describe('ChartScriptService — overrides made for an earlier version of the script', () => {
  const ITEM: ChartScriptItem = {
    key: 'mine:20',
    source: 'mine',
    name: 'Smart Algo v2',
    description: '',
    kind: 'indicator',
    pineSource: 'edited src',
  };
  // The edited script: "Colour candles" became a string input; "Sensitivity" is unchanged.
  const EDITED: ScriptInputDto[] = [
    {
      id: 'Display::Colour candles',
      kind: 'string',
      title: 'Colour candles',
      defaultValue: 'On',
      options: ['On', 'Off'],
    },
    { id: 'Signals::Sensitivity', kind: 'float', title: 'Sensitivity', defaultValue: 1.3 },
  ];
  const result = (title: string) => ({
    compile: {
      success: true,
      diagnostics: [],
      declaration: { kind: 'indicator', title },
      inputs: EDITED,
    },
  });
  const refused = () =>
    throwError(
      () => new ScriptingApiError("Input 'Colour candles' must be a string.", '-11', null, 200),
    );
  const sent = (run: { mock: { calls: unknown[] } }) =>
    (run.mock.calls as [ScriptRunRequest][]).map((c) => c[0].inputs);

  it('a refused run learns the inputs and runs again with the overrides that still fit', async () => {
    const run = vi.fn((req: ScriptRunRequest) =>
      req.inputs?.['Display::Colour candles'] === false
        ? refused()
        : of(result(req.inputs ? 'with overrides' : 'defaults')),
    );
    const { svc } = make({ run });
    const r = await firstValueFrom(
      svc.runOnChart(ITEM, 'EURUSD', '60' as never, {
        'Display::Colour candles': false,
        'Signals::Sensitivity': 2,
      }),
    );
    expect(sent(run)).toEqual([
      { 'Display::Colour candles': false, 'Signals::Sensitivity': 2 },
      undefined,
      { 'Signals::Sensitivity': 2 },
    ]);
    expect(r.title).toBe('with overrides');
    expect(r.error).toBeNull();
  });

  it.each(['saved', 'strategy', 'example', 'editor'])(
    'allows only local text and examples to run without strategies.read (%s)',
    async (kind) => {
      const identity = signal({ userKey: 'u12', tenantId: 2 });
      appStorage.setIdentity(identity());
      try {
        const sent = vi.fn(() => of(result('local')));
        const { svc } = make(
          { run: () => defer(sent) },
          identity,
          signal<string[]>([Permission.MarketdataRead]),
        );
        const item: ChartScriptItem =
          kind === 'saved'
            ? ITEM
            : kind === 'strategy'
              ? { ...ITEM, key: 'strategy:20', strategyId: 20, source: 'strategy' }
              : kind === 'example'
                ? { ...ITEM, key: 'example:ema', source: 'example' }
                : { ...ITEM, key: 'editor:current' };
        const run = firstValueFrom(svc.runOnChart(item, 'EURUSD', '60'));
        if (kind === 'example' || kind === 'editor') {
          await expect(run).resolves.toMatchObject({ title: 'local' });
          expect(sent).toHaveBeenCalledOnce();
        } else {
          await expect(run).rejects.toThrow('reader changed');
          expect(sent).not.toHaveBeenCalled();
        }
      } finally {
        appStorage.setIdentity(null);
      }
    },
  );

  it.each(['refusal', 'defaults', 'late result', 'cold', 'same reader'])(
    'keeps each step of input recovery with the original reader (%s)',
    async (stage) => {
      const first = { userKey: 'u12', tenantId: 2 };
      const identity = signal(first);
      appStorage.setIdentity(first);
      try {
        const initial = new Subject<ReturnType<typeof result>>();
        const defaults = new Subject<ReturnType<typeof result>>();
        const sentRequests: ScriptRunRequest[] = [];
        const run = vi.fn((req: ScriptRunRequest) =>
          defer(() => {
            sentRequests.push(req);
            return [initial, defaults][sentRequests.length - 1] ?? of(result('pruned'));
          }),
        );
        const { svc } = make({ run }, identity);
        const inputs = { 'Display::Colour candles': false, 'Signals::Sensitivity': 2 };
        const request = svc.runOnChart(ITEM, 'EURUSD', '60', inputs);
        const change = () => {
          identity.set({ ...first, tenantId: 3 });
          appStorage.setIdentity(identity());
        };
        if (stage === 'cold') change();
        const reply = firstValueFrom(request);
        if (stage === 'refusal' || stage === 'late result') change();
        if (stage === 'late result') initial.next(result('private'));
        else initial.error(new ScriptingApiError('Invalid input', '-11', null, 200));
        if (stage === 'defaults') change();
        defaults.next(result('default'));
        if (stage === 'same reader') {
          expect((await reply).title).toBe('pruned');
          expect(sentRequests.map((r) => r.inputs)).toEqual([
            inputs,
            undefined,
            { 'Signals::Sensitivity': 2 },
          ]);
        } else {
          expect
            .soft(sentRequests)
            .toHaveLength(stage === 'cold' ? 0 : stage === 'defaults' ? 2 : 1);
          await expect(reply).rejects.toThrow('reader changed');
        }
      } finally {
        appStorage.setIdentity(null);
      }
    },
  );

  it('with nothing left that fits, the run on the defaults is the result', async () => {
    const run = vi.fn((req: ScriptRunRequest) => (req.inputs ? refused() : of(result('defaults'))));
    const { svc } = make({ run });
    const r = await firstValueFrom(
      svc.runOnChart(ITEM, 'EURUSD', '60' as never, { 'Display::Colour candles': false }),
    );
    expect(sent(run)).toEqual([{ 'Display::Colour candles': false }, undefined]);
    expect(r.title).toBe('defaults');
  });

  it('when every override still fits, the refusal was about something else and stands', async () => {
    const run = vi.fn((req: ScriptRunRequest) => (req.inputs ? refused() : of(result('defaults'))));
    const { svc } = make({ run });
    await expect(
      firstValueFrom(svc.runOnChart(ITEM, 'EURUSD', '60' as never, { 'Signals::Sensitivity': 2 })),
    ).rejects.toThrow("Input 'Colour candles' must be a string.");
    expect(sent(run)).toHaveLength(2);
  });

  it('a transport failure is not a refusal: no second run', async () => {
    const run = vi.fn(() =>
      throwError(() => new ScriptingApiError('The engine could not be reached.', null, null, 0)),
    );
    const { svc } = make({ run });
    await expect(
      firstValueFrom(svc.runOnChart(ITEM, 'EURUSD', '60' as never, { 'Signals::Sensitivity': 2 })),
    ).rejects.toThrow('could not be reached');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a run without overrides is never retried', async () => {
    const run = vi.fn(() => refused());
    const { svc } = make({ run });
    await expect(firstValueFrom(svc.runOnChart(ITEM, 'EURUSD', '60' as never, {}))).rejects.toThrow(
      'must be a string',
    );
    expect(sent(run)).toEqual([undefined]);
  });
});

describe('ChartScriptService · boundaries of the saved script catalog', () => {
  const first = { userKey: 'u14', tenantId: 3 };
  const other = { userKey: 'u14', tenantId: 4 };
  const identity = signal<StorageIdentity | null>(null);
  function select(next: StorageIdentity | null) {
    appStorage.setIdentity(next);
    identity.set(next);
  }
  beforeEach(() => {
    select(other);
    appStorage.clear();
    select(first);
    appStorage.clear();
  });
  afterEach(() => select(null));

  describe.each(['share', 'defaults', 'delete'])('%s after the write is sent', (action) => {
    it.each(['success', 'refusal', 'cold', 'viewer', 'person', 'organisation'])(
      'reports the outcome only to the sending viewer (%s)',
      async (stage) => {
        const permissions = signal<string[]>([Permission.AccessViewer, Permission.AccessOperator]);
        const reply = new Subject<unknown>();
        const sent = vi.fn(() => reply);
        const write = () => defer(sent);
        const read = vi.fn(() => of({ ...dto(7, 'First'), revision: 'r1' }));
        const { svc } = make(
          {
            getChartScript: () => defer(read),
            updateChartScript: write,
            setChartScriptVisibility: write,
            deleteChartScript: write,
          },
          identity,
          permissions,
        );
        const original = { ...legacy('7', 'First'), kind: 'indicator' as const, revision: 'r1' };
        svc.savedScripts.set([original]);
        const request =
          action === 'delete'
            ? svc.deleteScript('7')
            : action === 'share'
              ? svc.setVisibility('7', 'Shared')
              : svc.saveDefaultInputs('7', { len: 8 });
        if (stage === 'cold') permissions.set([Permission.AccessViewer]);
        const answer = firstValueFrom<unknown>(request);
        permissions.set(stage === 'viewer' ? [] : [Permission.AccessViewer]);
        if (stage === 'person') select({ ...first, userKey: 'u15' });
        if (stage === 'organisation') select(other);
        if (stage === 'refusal') reply.error(new ScriptingApiError('Write refused', '-11'));
        else
          reply.next(
            action === 'delete'
              ? undefined
              : {
                  ...dto(7, 'First', original.source, { len: 8 }),
                  revision: 'r2',
                  visibility: 'Shared',
                },
          );
        expect(sent).toHaveBeenCalledTimes(stage === 'cold' ? 0 : 1);
        expect(read).toHaveBeenCalledTimes(action === 'defaults' && stage !== 'cold' ? 1 : 0);
        if (stage === 'success') {
          if (action === 'delete') {
            await expect(answer).resolves.toBeUndefined();
            expect(svc.savedScripts()).toEqual([]);
          } else {
            const expected = action === 'share' ? { visibility: 'Shared' } : { inputs: { len: 8 } };
            await expect(answer).resolves.toMatchObject({ id: '7', revision: 'r2', ...expected });
            expect(svc.savedScripts()).toMatchObject([{ id: '7', revision: 'r2', ...expected }]);
          }
        } else {
          await expect(answer).rejects.toThrow(
            stage === 'cold'
              ? 'access.operator'
              : stage === 'refusal'
                ? 'Write refused'
                : 'reader changed',
          );
          expect(svc.savedScripts()).toEqual(['cold', 'refusal'].includes(stage) ? [original] : []);
        }
      },
    );
  });

  it.each(['first read', 'first conflict', 'retry read', 'retry success', 'retry refusal'])(
    'checks the writer again before every default update (%s)',
    async (stage) => {
      const permissions = signal<string[]>([Permission.AccessViewer, Permission.AccessOperator]);
      const loseWrite = () => permissions.set([Permission.AccessViewer]);
      const reads = [new Subject<unknown>(), new Subject<unknown>()];
      const replies = [new Subject<unknown>(), new Subject<unknown>()];
      const read = vi.fn().mockReturnValueOnce(reads[0]).mockReturnValueOnce(reads[1]);
      const write = vi.fn().mockReturnValueOnce(replies[0]).mockReturnValueOnce(replies[1]);
      const { svc } = make(
        { getChartScript: () => defer(read), updateChartScript: () => defer(write) },
        identity,
        permissions,
      );
      const answer = firstValueFrom(svc.saveDefaultInputs('7', { len: 8 }));
      if (stage === 'first read') loseWrite();
      reads[0].next({ ...dto(7, 'First'), revision: 'r1' });
      if (stage === 'first conflict') loseWrite();
      replies[0].error(new ScriptingApiError('Newer version', '-409'));
      if (stage === 'retry read') loseWrite();
      reads[1].next({ ...dto(7, 'First'), revision: 'r2' });
      loseWrite();
      if (stage === 'retry refusal')
        replies[1].error(new ScriptingApiError('Refused again', '-11'));
      else replies[1].next({ ...dto(7, 'First'), revision: 'r3' });
      expect(read).toHaveBeenCalledTimes(stage.startsWith('first') ? 1 : 2);
      expect(write).toHaveBeenCalledTimes(
        stage === 'first read' ? 0 : stage === 'first conflict' || stage === 'retry read' ? 1 : 2,
      );
      if (stage === 'retry success')
        await expect(answer).resolves.toMatchObject({ revision: 'r3' });
      else
        await expect(answer).rejects.toThrow(
          stage === 'first conflict'
            ? 'Newer version'
            : stage === 'retry refusal'
              ? 'Refused again'
              : 'access.operator',
        );
    },
  );

  describe.each(['first', 'version'])('%s Save on loss of operator access', (action) => {
    it.each(['success', 'refusal', 'person', 'organisation', 'viewer', 'cold'])(
      'keeps the outcome only for the original viewer (%s)',
      async (stage) => {
        const permissions = signal<string[]>([Permission.AccessViewer, Permission.AccessOperator]);
        const reply = new Subject<ChartIndicatorScriptDetailDto>();
        const sent = vi.fn(() => reply);
        const write = () => defer(sent);
        const { svc, notify } = make(
          { createChartScript: write, updateChartScript: write },
          identity,
          permissions,
        );
        const owns = svc.editorAccess();
        const request = svc.saveScript({
          name: 'First',
          source: 'plot(low)',
          ...(action === 'version' ? { target: { id: '7', revision: 'r1', inputs: {} } } : {}),
        });
        if (stage === 'cold') permissions.set([Permission.AccessViewer]);
        const save = firstValueFrom(request);
        permissions.set(stage === 'viewer' ? [] : [Permission.AccessViewer]);
        if (stage === 'person') select({ ...first, userKey: 'u15' });
        if (stage === 'organisation') select(other);
        if (stage === 'refusal') reply.error(new ScriptingApiError('save refused', '-11'));
        else reply.next({ ...dto(7, 'First', 'plot(low)'), revision: 'r2' });
        expect(sent).toHaveBeenCalledTimes(stage === 'cold' ? 0 : 1);
        if (stage === 'success') {
          await expect(save).resolves.toMatchObject({ id: '7', revision: 'r2' });
          expect(svc.savedScripts()).toMatchObject([{ id: '7', revision: 'r2' }]);
        } else {
          await expect(save).rejects.toThrow(
            stage === 'cold'
              ? 'access.operator'
              : stage === 'refusal'
                ? 'save refused'
                : 'reader changed',
          );
          expect(svc.savedScripts()).toEqual([]);
        }
        expect(owns?.()).toBe(['success', 'refusal', 'cold'].includes(stage));
        expect(notify.error).not.toHaveBeenCalled();
        expect(notify.success).not.toHaveBeenCalled();
      },
    );
  });

  it.each(['viewer', 'refusal', 'person', 'organisation', 'cold'])(
    'delivers a sent restore only to the original viewer after operator loss (%s)',
    async (stage) => {
      const permissions = signal<string[]>([Permission.AccessViewer, Permission.AccessOperator]);
      const reply = new Subject<ChartIndicatorScriptDto>();
      const sent = vi.fn(() => reply);
      const { svc } = make({ restoreChartScriptVersion: () => defer(sent) }, identity, permissions);
      const restore = svc.restore('7', 2, 'r1');
      if (stage === 'cold') permissions.set([Permission.AccessViewer]);
      const answer = firstValueFrom(restore);
      permissions.set([Permission.AccessViewer]);
      if (stage === 'person') select({ ...first, userKey: 'u15' });
      if (stage === 'organisation') select(other);
      if (stage === 'refusal') reply.error(new Error('restore refused'));
      else reply.next(dto(7, 'First', 'plot(open)'));
      expect(sent).toHaveBeenCalledTimes(stage === 'cold' ? 0 : 1);
      if (stage === 'viewer') {
        await expect(answer).resolves.toMatchObject({ id: '7', source: 'plot(open)' });
        expect(svc.savedScripts()).toMatchObject([{ id: '7', source: 'plot(open)' }]);
      } else {
        await expect(answer).rejects.toThrow(
          stage === 'cold'
            ? 'access.operator'
            : stage === 'refusal'
              ? 'restore refused'
              : 'reader changed',
        );
        expect(svc.savedScripts()).toEqual([]);
      }
    },
  );

  it('refreshes the returned reader’s library without migrating or writing a script', async () => {
    const createChartScript = vi.fn(() => of(dto(9, 'New')));
    const listChartScripts = vi.fn(() => of([dto(7, 'After return')]));
    const { svc } = make({ listChartScripts, createChartScript }, identity);
    appStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([legacy('a', 'Legacy')]));
    await firstValueFrom(svc.loadSaved(true));
    expect(listChartScripts).toHaveBeenCalledTimes(2);
    expect(createChartScript).not.toHaveBeenCalled();
    expect(svc.savedScripts().map((s) => s.name)).toEqual(['After return', 'Legacy']);
  });

  it('keeps the personal library, its drafts and history without strategy access', async () => {
    const permissions = signal<string[]>([Permission.AccessViewer]);
    const createChartScript = vi.fn(() => of(dto(8, 'uploaded')));
    appStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([legacy('d', 'Local')]));
    appStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify([legacy('draft-1', 'Draft')]));
    const { svc, list } = make(
      {
        listChartScripts: () => of([dto(7, 'Mine')]),
        createChartScript,
        listChartScriptVersions: () => of([{ id: 3 }]),
      },
      identity,
      permissions,
    );
    const access = svc.editorAccess();
    expect.soft(access?.()).toBe(true);
    const cat = await firstValueFrom(svc.listItems());
    expect.soft(cat.mine.map((i) => i.name)).toEqual(['Mine', 'Local', 'Draft']);
    expect.soft(cat.strategiesError).toContain('strategies.read');
    expect.soft(list).not.toHaveBeenCalled();
    expect.soft(createChartScript).not.toHaveBeenCalled();
    expect.soft(appStorage.getItem(LEGACY_STORAGE_KEY)).toContain('Local');
    await expect(firstValueFrom(svc.versions('7'))).resolves.toEqual([{ id: 3 }]);
    permissions.set([Permission.AccessViewer, Permission.StrategiesRead]);
    await firstValueFrom(svc.listItems());
    expect(list).toHaveBeenCalledOnce();
    permissions.set([Permission.AccessViewer]);
    expect(access?.()).toBe(true);
    expect(svc.savedScripts()[0]?.name).toBe('Mine');
  });

  it.each(['save', 'update', 'share', 'restore', 'import', 'delete', 'defaults', 'cold', 'retry'])(
    'requires access.operator before a personal script write (%s)',
    async (action) => {
      const permissions = signal<string[]>([
        Permission.AccessViewer,
        Permission.StrategiesRead,
        ...(['cold', 'retry'].includes(action) ? [Permission.AccessOperator] : []),
      ]);
      const sent = vi.fn(() => of(dto(7, 'Changed')));
      const write = () => defer(sent);
      const detail = new Subject<unknown>();
      const read = vi.fn(() => (action === 'retry' ? detail : of(dto(7, 'Private'))));
      const { svc } = make(
        {
          createChartScript: write,
          updateChartScript: write,
          setChartScriptVisibility: write,
          deleteChartScript: write,
          restoreChartScriptVersion: write,
          importTradingViewScript: write,
          getChartScript: read,
        },
        identity,
        permissions,
      );
      const request =
        action === 'delete'
          ? svc.deleteScript('7')
          : action === 'restore'
            ? svc.restore('7', 3, 'r1')
            : action === 'share'
              ? svc.setVisibility('7', 'Shared')
              : action === 'import'
                ? svc.importFromTradingView('address')
                : action === 'defaults' || action === 'retry'
                  ? svc.saveDefaultInputs('7', {})
                  : svc.saveScript({
                      name: 'Mine',
                      source: 'plot(low)',
                      ...(action === 'update'
                        ? { target: { id: '7', revision: 'r1', inputs: {} } }
                        : {}),
                    });
      const drop = () => permissions.set([Permission.AccessViewer, Permission.StrategiesRead]);
      if (action === 'cold') drop();
      const answer = firstValueFrom<unknown>(request);
      if (action === 'retry') {
        drop();
        detail.next(dto(7, 'Older'));
      }
      await expect.soft(answer).rejects.toThrow('access.operator');
      expect(sent).not.toHaveBeenCalled();
      expect(svc.editorAccess()?.()).toBe(true);
    },
  );

  it.each(['saved', 'strategy'])('runs %s with only its own read permission', async (kind) => {
    const permissions = signal<string[]>([
      kind === 'saved' ? Permission.AccessViewer : Permission.StrategiesRead,
    ]);
    const ITEM: ChartScriptItem = {
      key: 'mine:20',
      source: 'mine',
      name: 'Personal',
      description: '',
      kind: 'indicator',
      pineSource: 'plot(low)',
    };
    const sent = vi.fn(() =>
      of({
        compile: {
          success: true,
          diagnostics: [],
          inputs: [],
          declaration: { kind: 'indicator', title: 'allowed' },
        },
      }),
    );
    const { svc, list } = make({ run: () => defer(sent) }, identity, permissions);
    const strategy = { ...ITEM, key: 'strategy:20', strategyId: 20, source: 'strategy' as const };
    await expect(
      firstValueFrom(svc.runOnChart(kind === 'saved' ? ITEM : strategy, 'EURUSD', '60')),
    ).resolves.toMatchObject({ title: 'allowed' });
    await expect(
      firstValueFrom(svc.runOnChart(kind === 'saved' ? strategy : ITEM, 'EURUSD', '60')),
    ).rejects.toThrow();
    expect(sent).toHaveBeenCalledOnce();
    const menu = await firstValueFrom(svc.listItems());
    expect(list).toHaveBeenCalledTimes(kind === 'strategy' ? 1 : 0);
    if (kind === 'strategy') expect(menu.mineError).toContain('access.viewer');
  });

  it.each([
    'versions',
    'detail',
    'restore',
    'defaults',
    'cold',
    'regrant',
    'same grant',
    'flag off',
  ])(
    'keeps history and default writes with the original viewer and operator grants (%s)',
    async (stage) => {
      const permissions = signal<string[]>([Permission.AccessViewer, Permission.AccessOperator]);
      const reply = new Subject<unknown>();
      const sent = vi.fn(() => reply);
      const read = () => defer(sent);
      const updateChartScript = vi.fn(() => of(dto(7, 'Updated')));
      const { svc } = make(
        {
          listChartScriptVersions: read,
          getChartScriptVersion: read,
          getChartScript: read,
          restoreChartScriptVersion: read,
          updateChartScript,
        },
        stage === 'flag off' ? undefined : identity,
        permissions,
      );
      const access = svc.editorAccess();
      const request =
        stage === 'detail'
          ? svc.version('7', 3)
          : stage === 'restore'
            ? svc.restore('7', 3, 'v1')
            : stage === 'defaults'
              ? svc.saveDefaultInputs('7', { x: 1 })
              : svc.versions('7');
      if (stage === 'cold') permissions.set([Permission.MarketdataRead]);
      const result = firstValueFrom<unknown>(request);
      permissions.set(
        stage === 'same grant'
          ? [Permission.AccessViewer, Permission.AccessOperator, Permission.OrdersRead]
          : [Permission.MarketdataRead],
      );
      const allowed = stage === 'same grant' || stage === 'flag off';
      expect.soft(access?.() ?? true).toBe(allowed);
      if (stage === 'regrant') {
        permissions.set([Permission.AccessViewer, Permission.AccessOperator]);
        expect.soft(access?.()).toBe(false);
        expect.soft(svc.editorAccess()?.()).toBe(true);
      }
      reply.next(dto(7, 'Private'));
      reply.complete();
      expect.soft(sent).toHaveBeenCalledTimes(stage === 'cold' ? 0 : 1);
      expect.soft(updateChartScript).not.toHaveBeenCalled();
      if (allowed) await expect(result).resolves.toMatchObject({ name: 'Private' });
      else await expect(result).rejects.toThrow('reader changed');
      expect(svc.savedScripts()).toEqual([]);
    },
  );

  it.each(['before open', 'loaded', 'pending', 'late error', 'regrant', 'same grant'])(
    'retires the saved catalog and its fallback without losing bundled examples (%s)',
    async (stage) => {
      const permissions = signal<string[]>(
        stage === 'before open' ? [] : [Permission.AccessViewer],
      );
      const old = new Subject<ChartIndicatorScriptDto[]>();
      const listChartScripts = vi
        .fn()
        .mockReturnValueOnce(old)
        .mockReturnValue(of([dto(7, 'New')]));
      const { svc, list, notify } = make({ listChartScripts }, identity, permissions);
      const pending = firstValueFrom(svc.loadSaved());
      if (stage === 'loaded' || stage === 'same grant') {
        old.next([dto(7, 'Private')]);
        old.complete();
        expect(svc.savedScripts()[0]?.name).toBe('Private');
      }
      permissions.set(
        stage === 'same grant'
          ? [Permission.AccessViewer, Permission.MarketdataRead]
          : [Permission.MarketdataRead],
      );
      if (stage === 'same grant') {
        expect(svc.savedScripts()[0]?.name).toBe('Private');
        return;
      }
      expect.soft(svc.savedScripts()).toEqual([]);
      if (stage === 'late error') old.error(new Error('old refusal'));
      else {
        old.next([dto(7, 'Private')]);
        old.complete();
      }
      if (stage !== 'loaded') expect.soft(await pending).toEqual([]);
      const menu = await firstValueFrom(svc.listItems());
      expect.soft(list).not.toHaveBeenCalled();
      expect.soft(listChartScripts).toHaveBeenCalledTimes(stage === 'before open' ? 0 : 1);
      expect.soft(menu.mine).toEqual([]);
      expect.soft(menu.strategiesError).toContain('strategies.read');
      expect(menu.examples.length).toBeGreaterThan(0);
      expect.soft(svc.savedScriptsError()).toBeNull();
      expect.soft(notify.error).not.toHaveBeenCalled();
      if (stage === 'regrant') {
        permissions.set([Permission.AccessViewer]);
        expect(svc.savedScripts()).toEqual([]);
        expect((await firstValueFrom(svc.loadSaved()))[0]?.name).toBe('New');
      }
    },
  );

  it.each(['versions', 'detail', 'import', 'compile'] as const)(
    'rejects a stale editor %s result and does not subscribe to an old request again',
    async (kind) => {
      const reply = new Subject<unknown>();
      const { svc } = make(
        {
          listChartScriptVersions: () => reply,
          getChartScriptVersion: () => reply,
          importTradingViewScript: () => reply,
          compile: () => reply,
        },
        identity,
      );
      const request = {
        versions: () => svc.versions('7'),
        detail: () => svc.version('7', 2),
        import: () => svc.importFromTradingView('test'),
        compile: () => svc.compile('plot(low)'),
      }[kind]();
      const firstReply = firstValueFrom<unknown>(request);
      select(other);
      reply.next({ pineSource: 'private', name: 'First' });
      reply.complete();
      await expect(firstReply).rejects.toThrow('reader changed');
      await expect(firstValueFrom<unknown>(request)).rejects.toThrow('reader changed');
    },
  );

  it.each([
    'timer',
    'close',
    'signed out',
    'session first',
    'storage first',
    'same reader',
    'cancel',
  ])('flushes only the final scheduled text to the first reader’s physical draft (%s)', (stage) => {
    vi.useFakeTimers();
    try {
      const key = draftKey('chart', 7);
      const expired = draftKey('chart', 8);
      select(other);
      const theirs = JSON.stringify({
        source: 'plot(high)',
        savedAt: Date.now(),
        baseRevision: 'B',
      });
      const stale = JSON.stringify({ source: 'old', savedAt: 1, baseRevision: null });
      appStorage.setItem(key, theirs);
      appStorage.setItem(expired, stale);
      select(first);
      const createChartScript = vi.fn();
      const updateChartScript = vi.fn();
      const { svc } = make({ createChartScript, updateChartScript }, identity);
      const initial = { source: 'initial', savedAt: Date.now() - 10, baseRevision: 'A' };
      const final = { ...initial, source: 'plot(low)', savedAt: Date.now() };
      writeDraft(key, initial);
      const saver = new DraftAutosaver(800, svc.editorAccess());
      saver.schedule(key, { ...final, source: 'plot(l' });
      saver.schedule(key, final);
      if (stage === 'cancel') saver.cancel();
      if (stage === 'signed out') select(null);
      else if (stage === 'session first') identity.set(null);
      else if (stage === 'storage first') appStorage.setIdentity(other);
      else if (stage !== 'same reader') select(other);
      if (stage === 'close') saver.flush();
      if (stage !== 'same reader') saver.schedule(key, { ...final, source: 'late edit' });
      vi.advanceTimersByTime(1000);
      select(other);
      expect.soft(appStorage.getItem(key)).toBe(theirs);
      expect.soft(appStorage.getItem(expired)).toBe(stale);
      select(first);
      expect.soft(readDraft(key)).toMatchObject(stage === 'cancel' ? initial : final);
      expect(createChartScript).not.toHaveBeenCalled();
      expect(updateChartScript).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['timer', 'close', 'person', 'storage first', 'auth first', 'same reader', 'flag off'])(
    'keeps a scheduled chart draft with the editor that made it (%s)',
    (stage) => {
      vi.useFakeTimers();
      try {
        const { svc } = make({}, stage === 'flag off' ? undefined : identity);
        const key = draftKey('chart', 7);
        const record = { source: 'plot(low)', baseRevision: 'one', savedAt: Date.now() };
        const saver = new DraftAutosaver(800, svc.editorAccess());
        saver.schedule(key, record);
        if (stage === 'storage first') appStorage.setIdentity(other);
        else if (stage === 'auth first') identity.set(other);
        else if (stage === 'person') select({ ...first, userKey: 'u15' });
        else select(stage === 'same reader' || stage === 'flag off' ? { ...first } : other);
        const otherDraft = { ...record, source: 'plot(high)', baseRevision: 'two' };
        writeDraft(key, otherDraft);
        if (stage === 'close') saver.flush();
        vi.advanceTimersByTime(1000);
        expect(readDraft(key)).toMatchObject(
          stage === 'same reader' || stage === 'flag off' ? record : otherDraft,
        );
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(['loaded', 'pending', 'failure', 'signed out', 'same reader'])(
    'keeps catalog requests and fallback sources with their reader (%s)',
    async (stage) => {
      const old = new Subject<ChartIndicatorScriptDto[]>();
      const listChartScripts = vi
        .fn()
        .mockReturnValueOnce(old)
        .mockReturnValue(
          stage === 'failure'
            ? throwError(() => new Error('offline'))
            : of([dto(7, 'Second', 'plot(high)')]),
        );
      const { svc } = make({ listChartScripts }, identity);
      const answer = () => {
        old.next([dto(7, 'First', 'plot(low)', { len: 27 })]);
        old.complete();
      };
      if (stage !== 'pending' && stage !== 'same reader') answer();
      select(stage === 'same reader' ? { ...first } : stage === 'signed out' ? null : other);
      expect.soft(svc.savedScripts()).toEqual([]);
      const next = firstValueFrom(svc.listItems());
      if (stage === 'pending' || stage === 'same reader') answer();
      const response = await next;
      const expected =
        stage === 'same reader'
          ? ['plot(low)']
          : stage === 'failure' || stage === 'signed out'
            ? []
            : ['plot(high)'];
      expect.soft(response.mine.map((x) => x.pineSource)).toEqual(expected);
      expect.soft(svc.savedScripts().map((x) => x.source)).toEqual(expected);
      expect(listChartScripts).toHaveBeenCalledTimes(
        stage === 'same reader' || stage === 'signed out' ? 1 : 2,
      );
    },
  );

  it('does not replay a completed catalog to a late subscriber under a different reader', async () => {
    const listChartScripts = vi.fn(() => of([dto(7, 'First', 'plot(low)')]));
    const { svc } = make({ listChartScripts }, identity);
    const completed = svc.loadSaved();
    expect((await firstValueFrom(completed))[0].source).toBe('plot(low)');
    select(other);
    expect(await firstValueFrom(completed)).toEqual([]);
    expect(listChartScripts).toHaveBeenCalledTimes(2);
  });

  it('stops a legacy upload between definitions without touching either reader’s storage', () => {
    const legacyA = JSON.stringify([legacy('a', 'First'), legacy('b', 'Another')]);
    appStorage.setItem(LEGACY_STORAGE_KEY, legacyA);
    const pending = new Subject<ChartIndicatorScriptDto>();
    const createChartScript = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockReturnValue(of(dto(2, 'Another')));
    const { svc } = make({ createChartScript }, identity);
    select(other);
    const legacyB = JSON.stringify([legacy('c', 'Other')]);
    appStorage.setItem(LEGACY_STORAGE_KEY, legacyB);
    pending.next(dto(1, 'First'));
    pending.complete();
    expect.soft(createChartScript).toHaveBeenCalledOnce();
    expect.soft(svc.savedScripts()).toEqual([]);
    expect.soft(appStorage.getItem(LEGACY_STORAGE_KEY)).toBe(legacyB);
    select(first);
    expect(appStorage.getItem(LEGACY_STORAGE_KEY)).toBe(legacyA);
  });

  it('does not update defaults from an old reader’s pending detail request', async () => {
    const reply = new Subject<ChartIndicatorScriptDto>();
    const updateChartScript = vi.fn(() => of(dto(7, 'First')));
    const { svc } = make({ getChartScript: () => reply, updateChartScript }, identity);
    const save = firstValueFrom(svc.saveDefaultInputs('7', { len: 27 }));
    select(other);
    reply.next(dto(7, 'First'));
    reply.complete();
    expect.soft(updateChartScript).not.toHaveBeenCalled();
    await expect(save).rejects.toThrow('reader changed');
  });

  it.each(['person', 'organisation'])(
    'retires the editor’s notice on a refused save after a %s change',
    async (change) => {
      const pending = new Subject<ChartIndicatorScriptDto>();
      const { svc, notify } = make({ createChartScript: () => pending }, identity);
      const ownsNotice = svc.editorAccess();
      expect(ownsNotice?.()).toBe(true);
      const save = firstValueFrom(svc.saveScript({ name: 'First', source: 'plot(low)' }));
      select(change === 'person' ? { ...first, userKey: 'u15' } : other);
      pending.error(new ScriptingApiError('private save conflict', '-409'));
      await expect(save).rejects.toThrow('reader changed');
      expect(ownsNotice?.()).toBe(false);
      expect(svc.editorAccess()?.()).toBe(true);
      expect(notify.error).not.toHaveBeenCalled();
    },
  );

  it('ignores a late save without retiring the next reader’s same-named draft', async () => {
    const pending = new Subject<ChartIndicatorScriptDto>();
    const { svc } = make({ createChartScript: () => pending }, identity);
    const save = firstValueFrom(svc.saveScript({ name: 'Shared', source: 'plot(low)' }));
    select(other);
    const drafts = JSON.stringify([legacy('draft-new', 'Shared')]);
    appStorage.setItem(DRAFTS_STORAGE_KEY, drafts);
    pending.next(dto(9, 'Shared'));
    pending.complete();
    expect.soft(appStorage.getItem(DRAFTS_STORAGE_KEY)).toBe(drafts);
    expect.soft(svc.savedScripts()).toEqual([]);
    await expect(save).rejects.toThrow('reader changed');
  });
});
