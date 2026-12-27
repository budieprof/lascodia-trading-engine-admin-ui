import { describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';

import type { ScriptInputDto, ScriptInputValues } from '@core/api/scripting.types';
import { inputDefault } from '@features/scripting/pine/pine-inputs';
import type { ChartScriptItem, SavedChartScript } from './chart-script.service';
import { ScriptSettings, type ScriptSettingsHost, type SettingsRun } from './script-settings';

const COLOUR = 'Display::Colour candles';
const INPUTS: ScriptInputDto[] = [
  { id: COLOUR, kind: 'bool', title: 'Colour candles', defaultValue: true, group: 'Display' },
  { id: 'Signals::Sensitivity', kind: 'float', title: 'Sensitivity', defaultValue: 1.3 },
];

const item = (key: string, over: Partial<ChartScriptItem> = {}): ChartScriptItem => ({
  key,
  source: key.startsWith('strategy:') ? 'strategy' : 'mine',
  name: key,
  description: '',
  kind: 'indicator',
  pineSource: 'src',
  ...over,
});
const runOf = (it: ChartScriptItem, values: ScriptInputValues = {}): SettingsRun => ({
  item: it,
  result: { inputs: INPUTS.map((i) => ({ ...i })) },
  values,
});

function make(runs: SettingsRun[], host: Partial<ScriptSettingsHost> = {}) {
  const list = signal(runs);
  const h = {
    run: vi.fn(),
    storedInputs: vi.fn(() => of({})),
    saveDefault: vi.fn((id: string) => of({ id, name: 'Smart Algo v2' } as SavedChartScript)),
    notify: vi.fn(),
    ...host,
  };
  return { list, host: h, settings: new ScriptSettings(list, h) };
}

describe('ScriptSettings — a Pine chip’s Settings on the chart', () => {
  it('the gear opens that script’s dialog with its inputs', () => {
    const v2 = item('mine:20');
    const { settings } = make([runOf(item('mine:5')), runOf(v2, { [COLOUR]: false })]);
    expect(settings.run()).toBeNull();
    settings.open('mine:20');
    expect(settings.run()?.item).toBe(v2);
    expect(settings.run()?.values).toEqual({ [COLOUR]: false });
    expect(settings.inputs()?.map((i) => i.id)).toEqual([COLOUR, 'Signals::Sensitivity']);
    settings.close();
    expect(settings.run()).toBeNull();
  });

  it('a live re-run landing keeps it open on equal inputs, which do not re-render the form', () => {
    const v2 = item('mine:20');
    const { list, settings } = make([runOf(v2)]);
    settings.open('mine:20');
    const shown = settings.inputs();
    list.set([runOf(v2)]); // the next run: an equal copy of the inputs
    expect(settings.run()?.item).toBe(v2);
    expect(settings.inputs()).toBe(shown);
  });

  it('new values apply at once — the script’s values change and it runs with them', () => {
    const v1 = item('mine:5');
    const v2 = item('mine:20');
    const { list, host, settings } = make([runOf(v1, { x: 1 }), runOf(v2)]);
    settings.open('mine:20');
    settings.apply('mine:20', { [COLOUR]: false });
    expect(host.run).toHaveBeenCalledWith(v2, { [COLOUR]: false });
    // Before that run lands, every later run and the saved layout already read the new values…
    expect(list()[1].values).toEqual({ [COLOUR]: false });
    expect(settings.run()?.values).toEqual({ [COLOUR]: false });
    // …and no other script's.
    expect(list()[0].values).toEqual({ x: 1 });

    settings.apply('mine:20', {});
    expect(host.run).toHaveBeenLastCalledWith(v2, {});
    expect(list()[1].values).toEqual({});
  });

  it('values for a script that left the chart are dropped', () => {
    const { list, host, settings } = make([runOf(item('mine:20'))]);
    const before = list();
    settings.apply('mine:21', { [COLOUR]: false });
    expect(host.run).not.toHaveBeenCalled();
    expect(list()).toBe(before);
  });

  it('closes when its script leaves the chart or is replaced, and does not reopen when it returns', () => {
    const v2 = item('mine:20');
    const { list, settings } = make([runOf(v2)]);
    settings.open('mine:20');
    list.set([]);
    expect(settings.run()).toBeNull();
    list.set([runOf(v2)]); // the same script added back
    expect(settings.run()).toBeNull();

    settings.open('mine:20');
    // The editor's copy, or another layout's script, under the same key.
    list.set([runOf(item('mine:20'))]);
    expect(settings.run()).toBeNull();
  });

  it('an engine strategy shows its stored inputs as the defaults, once they are read', () => {
    const stored = new Subject<ScriptInputValues>();
    const strategy = item('strategy:1181', { strategyId: 1181, pineSource: undefined });
    const { host, settings } = make([runOf(strategy)], { storedInputs: vi.fn(() => stored) });
    settings.open('strategy:1181');
    expect(host.storedInputs).toHaveBeenCalledWith(1181);
    expect(settings.inputs()).toBeNull(); // the dialog waits rather than show the wrong values
    stored.next({ 'Signals::Sensitivity': 2.2 });
    const sensitivity = settings.inputs()!.find((i) => i.id === 'Signals::Sensitivity')!;
    expect(inputDefault(sensitivity)).toBe(2.2);
    settings.close();
    settings.open('strategy:1181');
    expect(host.storedInputs).toHaveBeenCalledTimes(1);
  });

  it.each(['cached', 'late', 'late error', 'failed second read', 'same reader', 'flag off'])(
    'keeps stored strategy inputs and pending reads with their reader (%s)',
    (stage) => {
      const reader = signal('u1@org1');
      const strategy = () => ({
        ...runOf(item('strategy:7', { strategyId: 7, pineSource: undefined })),
        reader: reader(),
      });
      const old = new Subject<ScriptInputValues>();
      const current = new Subject<ScriptInputValues>();
      const storedInputs = vi.fn().mockReturnValueOnce(old).mockReturnValue(current);
      const first = strategy();
      const { list, settings } = make([first], {
        reader: stage === 'flag off' ? undefined : reader,
        storedInputs,
      });
      const defaults = () => settings.inputs()?.map((i) => inputDefault(i));
      settings.open('strategy:7');
      if (stage === 'cached') old.next({ [COLOUR]: false });
      if (stage !== 'same reader') reader.set('u1@org2');
      const switched = stage !== 'same reader' && stage !== 'flag off';
      if (switched) {
        expect.soft(settings.run()).toBeNull();
        expect.soft(settings.inputsOf(first)).toBeNull();
      }
      list.set([strategy()]);
      settings.open('strategy:7');
      expect.soft(defaults()).toBeUndefined();
      expect.soft(storedInputs).toHaveBeenCalledTimes(switched ? 2 : 1);
      if (stage === 'failed second read') current.error(new Error('unavailable'));
      else current.next({ 'Signals::Sensitivity': 2.7 });
      if (stage === 'late error') old.error(new Error('unavailable'));
      else if (stage !== 'cached') old.next({ [COLOUR]: false });
      expect(defaults()).toEqual(
        switched ? [true, stage === 'failed second read' ? 1.3 : 2.7] : [false, 1.3],
      );
    },
  );

  it.each(['cached', 'pending', 'late failure', 'same grant', 'flag off'])(
    'keeps strategy inputs only while the same grant lasts (%s)',
    (stage) => {
      const permissions = signal(['strategies.read']);
      const strategy = {
        ...runOf(item('strategy:7', { strategyId: 7, kind: 'strategy' })),
        reader: 'u1',
      };
      const old = new Subject<ScriptInputValues>();
      const storedInputs = vi
        .fn()
        .mockReturnValueOnce(old)
        .mockReturnValue(of({ [COLOUR]: true }));
      const { settings, host } = make([strategy], {
        reader: () => 'u1',
        canRead: stage === 'flag off' ? undefined : () => permissions().includes('strategies.read'),
        storedInputs,
      });
      settings.open('strategy:7');
      if (stage !== 'pending') old.next({ [COLOUR]: false });
      permissions.set(
        stage === 'same grant' ? ['strategies.read', 'orders.read'] : ['marketdata.read'],
      );
      if (stage === 'same grant' || stage === 'flag off') {
        expect(settings.run()).toBe(strategy);
        expect(inputDefault(settings.inputs()![0])).toBe(false);
        return;
      }
      expect.soft(settings.run()).toBeNull();
      expect.soft(settings.inputsOf(strategy)).toBeNull();
      settings.open('strategy:7');
      settings.apply('strategy:7', { x: 4 });
      settings.loadStoredInputs(strategy.item);
      settings.applyProperties('strategy:7', {});
      expect.soft(host.run).not.toHaveBeenCalled();
      expect.soft(storedInputs).toHaveBeenCalledOnce();
      permissions.set(['strategies.read']);
      expect.soft(settings.run()).toBeNull();
      settings.open('strategy:7');
      if (stage === 'late failure') old.error(new Error('old'));
      else old.next({ [COLOUR]: false });
      expect.soft(storedInputs).toHaveBeenCalledTimes(2);
      expect(inputDefault(settings.inputs()![0])).toBe(true);
    },
  );

  it('separates default writes, personal scripts and engine strategy inputs', () => {
    const personal = signal(true),
      strategy = signal(false),
      write = signal(false);
    const saved = runOf(item('mine:7'));
    const engine = runOf(item('strategy:7', { source: 'strategy', strategyId: 7 }));
    const storedInputs = vi.fn(() => of({ [COLOUR]: false }));
    const { settings, host } = make([saved, engine], {
      canRead: personal,
      canReadStrategy: strategy,
      canWrite: write,
      storedInputs,
    });
    settings.open(saved.item.key);
    settings.saveDefault(saved.item.key, {});
    expect.soft(host.saveDefault).not.toHaveBeenCalled();
    expect.soft(settings.canSaveDefault(saved.item)).toBe(false);
    settings.open(engine.item.key);
    expect.soft(storedInputs).not.toHaveBeenCalled();
    expect.soft(settings.run()).toBe(saved);
    strategy.set(true);
    settings.open(engine.item.key);
    personal.set(false);
    expect(settings.run()).toBe(engine);
    expect(storedInputs).toHaveBeenCalledOnce();
    strategy.set(false);
    expect(settings.run()).toBeNull();
  });

  it.each(['success', 'refusal'])(
    'keeps default input feedback after operator loss (%s)',
    (stage) => {
      const canWrite = signal(true);
      const saved = { ...runOf(item('mine:7')), reader: 'u1' };
      const reply = new Subject<SavedChartScript>();
      const { host, settings } = make([saved], {
        reader: () => 'u1',
        canWrite,
        saveDefault: vi.fn(() => reply),
      });
      settings.saveDefault('mine:7', { len: 8 });
      canWrite.set(false);
      expect(settings.canSaveDefault(saved.item)).toBe(false);
      if (stage === 'success') reply.next({ name: 'First' } as SavedChartScript);
      else reply.error(new Error('Refused'));
      expect(settings.saving()).toBe(false);
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        stage === 'success' ? 'success' : 'error',
        stage === 'success' ? expect.stringContaining('First') : 'Refused',
      );
      expect(host.saveDefault).toHaveBeenCalledOnce();
    },
  );

  it('discards default-save feedback on revocation and keeps bundled examples available', () => {
    const canRead = signal(true);
    const saved = { ...runOf(item('mine:7')), reader: 'u1' };
    const example = { ...runOf(item('example:1', { source: 'example' })), reader: 'u1' };
    const reply = new Subject<SavedChartScript>();
    const { host, settings } = make([saved, example], {
      reader: () => 'u1',
      canRead,
      saveDefault: vi.fn(() => reply),
    });
    settings.open('mine:7');
    settings.saveDefault('mine:7', {});
    canRead.set(false);
    expect.soft(settings.run()).toBeNull();
    expect.soft(settings.saving()).toBe(false);
    reply.error(new Error('private refusal'));
    settings.saveDefault('mine:7', {});
    expect.soft(host.saveDefault).toHaveBeenCalledOnce();
    expect.soft(host.notify).not.toHaveBeenCalledWith('error', 'private refusal');
    settings.open('example:1');
    expect(settings.run()).toBe(example);
    settings.apply('example:1', {});
    expect(host.run).toHaveBeenCalledOnce();
  });

  it('ignores dialog actions on the previous reader’s run before the page retires it', () => {
    const reader = signal<string | null>('u1@org1');
    const old = { ...runOf(item('mine:7', { kind: 'strategy' })), reader: reader() };
    const { host, settings, list } = make([old], { reader });
    settings.open('mine:7');
    reader.set(null);
    settings.open('mine:7');
    settings.apply('mine:7', { [COLOUR]: false });
    settings.applyProperties('mine:7', {});
    settings.saveDefault('mine:7', {});
    settings.saveTemplate('mine:7', 'private', {});
    expect(settings.run()).toBeNull();
    expect(list()[0]).toBe(old);
    expect(host.run).not.toHaveBeenCalled();
    expect(host.saveDefault).not.toHaveBeenCalled();
    expect(host.notify).not.toHaveBeenCalled();
  });

  it('does not finish the next reader’s pending default save with a late refusal', () => {
    const reader = signal('u1@org1');
    const makeRun = () => ({ ...runOf(item('mine:7')), reader: reader() });
    const old = new Subject<SavedChartScript>();
    const current = new Subject<SavedChartScript>();
    const { list, host, settings } = make([makeRun()], {
      reader,
      saveDefault: vi.fn().mockReturnValueOnce(old).mockReturnValue(current),
    });
    settings.saveDefault('mine:7', {});
    reader.set('u2@org1');
    list.set([makeRun()]);
    settings.saveDefault('mine:7', {});
    old.error(new Error('Old private name'));
    expect(host.notify).not.toHaveBeenCalled();
    expect(host.saveDefault).toHaveBeenCalledTimes(2);
    expect(settings.saving()).toBe(true);
    current.next({ name: 'New' } as SavedChartScript);
    expect(settings.saving()).toBe(false);
    expect(host.notify).toHaveBeenCalledTimes(1);
  });

  it('a strategy whose stored inputs cannot be read falls back to the source’s defaults', () => {
    const strategy = item('strategy:7', { strategyId: 7, pineSource: undefined });
    const { settings } = make([runOf(strategy)], {
      storedInputs: vi.fn(() => throwError(() => new Error('down'))),
    });
    settings.open('strategy:7');
    expect(settings.inputs()?.map((i) => inputDefault(i))).toEqual([true, 1.3]);
  });

  it('only a script saved in the engine can keep default inputs', () => {
    const { settings } = make([]);
    expect(settings.canSaveDefault(item('mine:20'))).toBe(true);
    expect(settings.canSaveDefault(item('mine:draft-1'))).toBe(false);
    expect(settings.canSaveDefault(item('editor:current'))).toBe(false);
    expect(settings.canSaveDefault(item('strategy:7', { strategyId: 7 }))).toBe(false);
    expect(settings.canSaveDefault(item('example:ema', { source: 'example' }))).toBe(false);
  });

  it('Save as default stores the values with the saved script and says so', () => {
    const saving = new Subject<SavedChartScript>();
    const { host, settings } = make([runOf(item('mine:20')), runOf(item('editor:current'))], {
      saveDefault: vi.fn(() => saving),
    });
    settings.saveDefault('mine:20', { [COLOUR]: false });
    expect(host.saveDefault).toHaveBeenCalledWith('20', { [COLOUR]: false });
    expect(settings.saving()).toBe(true);
    settings.saveDefault('mine:20', { [COLOUR]: false }); // one at a time
    expect(host.saveDefault).toHaveBeenCalledTimes(1);
    saving.next({ id: '20', name: 'Smart Algo v2' } as SavedChartScript);
    expect(settings.saving()).toBe(false);
    expect(host.notify).toHaveBeenCalledWith(
      'success',
      'Saved as the default inputs of “Smart Algo v2”.',
    );

    settings.saveDefault('editor:current', { [COLOUR]: false });
    expect(host.saveDefault).toHaveBeenCalledTimes(1);
  });

  it('a failed Save as default is reported', () => {
    const { host, settings } = make([runOf(item('mine:20'))], {
      saveDefault: vi.fn(() => throwError(() => new Error('Script 20 not found.'))),
    });
    settings.saveDefault('mine:20', {});
    expect(settings.saving()).toBe(false);
    expect(host.notify).toHaveBeenCalledWith('error', 'Script 20 not found.');
  });

  it('inputsOf: any run’s inputs with the defaults it runs on — what the Strategy Tester measures against', () => {
    const stored = new Subject<ScriptInputValues>();
    const strategy = item('strategy:1181', { strategyId: 1181, pineSource: undefined });
    const { host, settings } = make([runOf(strategy)], { storedInputs: vi.fn(() => stored) });
    const run = runOf(strategy);
    // A script with no stored inputs: its own.
    expect(settings.inputsOf(runOf(item('mine:20')))?.map((i) => inputDefault(i))).toEqual([
      true,
      1.3,
    ]);
    // An engine strategy: nothing until its stored inputs are read — once, however often asked.
    expect(settings.inputsOf(run)).toBeNull();
    settings.loadStoredInputs(strategy);
    settings.loadStoredInputs(strategy);
    expect(host.storedInputs).toHaveBeenCalledTimes(1);
    stored.next({ 'Signals::Sensitivity': 2.2 });
    expect(settings.inputsOf(run)?.map((i) => inputDefault(i))).toEqual([true, 2.2]);
    // Its Settings dialog reads the same ones, without asking again.
    settings.open('strategy:1181');
    expect(settings.inputs()?.map((i) => inputDefault(i))).toEqual([true, 2.2]);
    expect(host.storedInputs).toHaveBeenCalledTimes(1);
    expect(settings.inputsOf(null)).toBeNull();
  });
});

describe('ScriptSettings — confirm inputs and named templates (PC-I12)', () => {
  /** A Storage-like map, as the chart prefs give it. */
  const memory = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      raw: m,
    };
  };

  it('opened as the script is added, it asks to confirm; any other opening does not', () => {
    const it = item('mine:7');
    const { settings } = make([runOf(it)]);
    settings.open('mine:7', true);
    expect(settings.confirming()).toBe(true);
    settings.close();
    expect(settings.confirming()).toBe(false);
    settings.open('mine:7');
    expect(settings.confirming()).toBe(false);
  });

  it('saves templates by script, in the synced prefs, and lists them newest first', () => {
    const prefs = memory();
    const { settings, host } = make([runOf(item('mine:7')), runOf(item('mine:8'))], { prefs });
    settings.open('mine:7');
    settings.saveTemplate('mine:7', 'Scalp', { 'Signals::Sensitivity': 0.8 });
    settings.saveTemplate('mine:7', 'Swing', { 'Signals::Sensitivity': 2 });
    expect(settings.templates().map((t) => t.name)).toEqual(['Swing', 'Scalp']);
    expect(host.notify).toHaveBeenCalledWith('success', 'Saved the inputs as “Swing”.');
    // Another script keeps its own.
    settings.open('mine:8');
    expect(settings.templates()).toEqual([]);
    // Another page (another browser, through the engine) reads them back.
    const again = make([runOf(item('mine:7'))], { prefs }).settings;
    again.open('mine:7');
    expect(again.templates().map((t) => [t.name, t.values])).toEqual([
      ['Swing', { 'Signals::Sensitivity': 2 }],
      ['Scalp', { 'Signals::Sensitivity': 0.8 }],
    ]);
    again.deleteTemplate('mine:7', 'Swing');
    expect(again.templates().map((t) => t.name)).toEqual(['Scalp']);
    expect(
      JSON.parse(prefs.raw.get('lascodia.chart.scriptInputTemplates.v1')!)['mine:7'],
    ).toHaveLength(1);
  });

  it('PC-I5: Properties re-run a strategy with its overrides, kept on its item; {} clears them', () => {
    const strat = item('strategy:7', { kind: 'strategy', strategyId: 7 });
    const ind = item('mine:5');
    const { list, host, settings } = make([runOf(strat, { x: 2 }), runOf(ind)]);

    settings.applyProperties('strategy:7', { initialCapital: 25_000, pyramiding: 2 });
    const withProps = list()[0].item;
    expect(withProps.strategyProperties).toEqual({ initialCapital: 25_000, pyramiding: 2 });
    expect(host.run).toHaveBeenLastCalledWith(withProps, { x: 2 });

    settings.applyProperties('strategy:7', {});
    expect('strategyProperties' in list()[0].item).toBe(false);
    expect(host.run).toHaveBeenCalledTimes(2);

    settings.applyProperties('mine:5', { pyramiding: 1 }); // an indicator has no strategy() properties
    expect(host.run).toHaveBeenCalledTimes(2);
  });
});
