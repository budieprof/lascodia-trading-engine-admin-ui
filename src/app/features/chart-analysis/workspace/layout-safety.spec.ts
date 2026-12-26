import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector, signal } from '@angular/core';
import { Observable, Subject, of } from 'rxjs';

import type { ResponseData } from '@core/api/api.types';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import {
  ChartLayoutsService,
  type ChartLayoutDto,
  type UpdateChartLayoutBody,
} from '@core/services/chart-layouts.service';
import {
  ChartLayoutActions,
  type ChartLayoutActionsDeps,
} from '../pages/chart-analysis-page/chart-layout-actions';
import { ChartLayoutStore } from './layout-store.service';
import {
  MAX_BYTES,
  MAX_COPIES,
  listVersions,
  rememberVersion,
} from './layout-versions/previous-versions';
import type { ChartWorkspaceState } from './workspace-state';
import { ChartWorkspaceSync } from './workspace-sync.service';

/*
 * Saved layouts are never lost or overwritten without the operator's choice. Each case drives the sync service against
 * a stand-in for the engine that keeps the engine's own version rules (ChartLayoutCommands.cs), and judges only what
 * the operator would find afterwards: in the engine, on the chart, or among the kept copies.
 */

const A = 7;
const B = 8;
type Op = 'update' | 'activate' | 'create' | 'duplicate' | 'remove';
type Reply<T> = ResponseData<T>;
interface Row {
  name: string;
  version: number;
  state: ChartWorkspaceState;
  deleted: boolean;
  opened: number;
}

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const chart = (symbol: string, more: Partial<ChartWorkspaceState> = {}): ChartWorkspaceState => ({
  v: 3,
  symbol,
  resolution: '60',
  ...more,
});

/** One operator's layouts: every accepted write raises the version, and so does opening or leaving a layout. */
class LayoutEngine {
  readonly rows = new Map<number, Row>();
  private open: number;
  private nextId = 20;
  private clock = 0;
  private readonly holds = new Map<Op, { late: boolean; gate: Subject<void> }>();

  constructor(rows: Record<number, ChartWorkspaceState>, open: number) {
    for (const [id, state] of Object.entries(rows)) this.put(Number(id), 'L' + id, state);
    this.open = open;
    this.rows.get(open)!.opened = ++this.clock;
  }

  private put(id: number, name: string, state: ChartWorkspaceState): Row {
    const row = { name, version: 1, state: copyOf(state), deleted: false, opened: 0 };
    this.rows.set(id, row);
    return row;
  }

  row(id: number): Row {
    return this.rows.get(id)!;
  }

  symbolOf(id: number): string | undefined {
    return this.row(id).state.symbol;
  }

  live(): number[] {
    return [...this.rows].filter(([, r]) => !r.deleted).map(([id]) => id);
  }

  /** The next call of this kind answers only when released. `late`: it also reaches the engine only then. */
  hold(op: Op, late = false): () => void {
    const gate = new Subject<void>();
    this.holds.set(op, { late, gate });
    return () => gate.next();
  }

  private answer<T>(op: Op, run: () => Reply<T>): Observable<Reply<T>> {
    const held = this.holds.get(op);
    if (!held) return of(run());
    this.holds.delete(op);
    const early = held.late ? null : run();
    return new Observable((out) => {
      const sub = held.gate.subscribe(() => {
        out.next(early ?? run());
        out.complete();
      });
      return () => sub.unsubscribe();
    });
  }

  private dto(id: number, withState = true): ChartLayoutDto {
    const r = this.row(id);
    return {
      id,
      name: r.name,
      isActive: this.open === id,
      version: r.version,
      state: withState ? copyOf(r.state) : null,
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z',
    };
  }

  private ok<T>(data: T): Reply<T> {
    return { status: true, data, message: 'Successful', responseCode: '00' };
  }

  private no<T>(responseCode: string, data: unknown = null): Reply<T> {
    return { status: false, data: data as T, message: 'Refused', responseCode };
  }

  /** Opening a layout raises its version and that of the one left behind. */
  openLayout(id: number): void {
    if (this.open !== id) {
      const left = this.rows.get(this.open);
      if (left && !left.deleted) left.version++;
      this.row(id).version++;
      this.open = id;
    }
    this.row(id).opened = ++this.clock;
  }

  private write(id: number, body: UpdateChartLayoutBody): Reply<ChartLayoutDto> {
    const r = this.rows.get(id);
    if (!r || r.deleted) return this.no('-14');
    if (body.expectedVersion !== undefined && body.expectedVersion !== r.version)
      return this.no('-409', this.dto(id));
    if (body.name !== undefined) r.name = body.name;
    if (body.state) r.state = copyOf(body.state) as ChartWorkspaceState;
    r.version++;
    return this.ok(this.dto(id, false));
  }

  private add(name: string, state: ChartWorkspaceState, open: boolean): Reply<ChartLayoutDto> {
    const id = this.nextId++;
    this.put(id, name, state);
    if (open) this.openLayout(id);
    this.row(id).version = 1;
    return this.ok(this.dto(id));
  }

  /** The same operator on another device. */
  savedElsewhere(id: number, state: ChartWorkspaceState): void {
    this.write(id, { state });
  }

  readonly api = {
    list: () => of(this.ok(this.live().map((id) => this.dto(id, false)))),
    active: () => of(this.ok(this.live().length ? this.dto(this.open) : null)),
    // Reading a layout does not open it, so no version changes.
    get: (id: number) =>
      of(
        this.rows.get(id)?.deleted === false
          ? this.ok(this.dto(id))
          : this.no<ChartLayoutDto>('-14'),
      ),
    update: (id: number, body: UpdateChartLayoutBody) =>
      this.answer('update', () => this.write(id, copyOf(body))),
    activate: (id: number) =>
      this.answer('activate', () => {
        if (this.rows.get(id)?.deleted !== false) return this.no<ChartLayoutDto>('-14');
        this.openLayout(id);
        return this.ok(this.dto(id));
      }),
    create: (body: { name?: string; state?: object | null; activate?: boolean }) =>
      this.answer('create', () =>
        this.add(
          body.name ?? 'Unnamed',
          (body.state ?? {}) as ChartWorkspaceState,
          body.activate !== false,
        ),
      ),
    duplicate: (id: number, name?: string) =>
      this.answer('duplicate', () =>
        this.add(name ?? this.row(id).name + ' copy', this.row(id).state, true),
      ),
    remove: (id: number) =>
      this.answer('remove', () => {
        const r = this.rows.get(id);
        if (!r || r.deleted) return this.no<boolean>('-14');
        r.deleted = true;
        if (this.open === id) {
          const next = this.live().sort((x, y) => this.row(y).opened - this.row(x).opened)[0];
          if (next !== undefined) this.openLayout(next);
        }
        return this.ok(true);
      }),
    sendOnUnload: (path: string, _method: string, body: unknown) => {
      this.write(Number(path.split('/').pop()), copyOf(body) as UpdateChartLayoutBody);
      return true;
    },
  };
}

/** One browser tab: the service, and the chart page's part in it (apply what comes in, report what changes). */
class Tab {
  readonly sync: ChartWorkspaceSync;
  state: ChartWorkspaceState = { v: 3 };
  private seen = 0;

  constructor(engine: LayoutEngine) {
    this.sync = Injector.create({
      providers: [
        { provide: ChartLayoutsService, useValue: engine.api },
        {
          provide: ChartLayoutStore,
          useValue: {
            legacyLayouts: () => ({ layouts: [], lastId: null }),
            clearLegacyLayouts: () => undefined,
          },
        },
        {
          provide: FeatureFlagsService,
          useValue: { isOn: (name: string) => name === 'chart-readability' },
        },
        { provide: ChartWorkspaceSync, useClass: ChartWorkspaceSync },
      ],
    }).get(ChartWorkspaceSync);
  }

  async load(): Promise<this> {
    await this.sync.load();
    this.apply(this.sync.initialState);
    return this;
  }

  private apply(state: ChartWorkspaceState | null): void {
    this.state = copyOf(state ?? { v: 3 });
    this.sync.rebase(this.state);
  }

  edit(change: Partial<ChartWorkspaceState>): void {
    this.state = { ...this.state, ...change };
    this.sync.markDirty(this.state);
  }

  /** The operator leaves the tab and, `meanwhile` done, comes back to it. */
  leaveAndReturn(meanwhile: () => void = () => undefined): void {
    window.dispatchEvent(new Event('pagehide'));
    meanwhile();
    window.dispatchEvent(new Event('focus'));
  }

  /** Let time and replies pass; the page applies an incoming layout as soon as there is one. */
  async wait(ms = 0): Promise<void> {
    for (let left = ms; left >= 0; left -= 100) {
      await vi.advanceTimersByTimeAsync(Math.min(100, left));
      const incoming = this.sync.incoming();
      if (incoming && incoming.seq > this.seen) {
        this.seen = incoming.seq;
        this.apply(incoming.state);
      }
    }
  }

  /** Whether the operator can still get at an edit of a layout: saved, kept as a copy, or open and not called saved. */
  canFind(engine: LayoutEngine, id: number, symbol: string): boolean {
    return (
      engine.symbolOf(id) === symbol ||
      listVersions(id).some((copy) => copy.state.symbol === symbol) ||
      (this.sync.active().id === id &&
        this.state.symbol === symbol &&
        this.sync.status() !== 'saved')
    );
  }
}

interface Answers {
  name?: () => Promise<string>;
  /** Which of several choices to take. */
  pick?: RegExp;
  /** Which of the listed copies to give up, by its description. */
  replace?: RegExp;
  /** Agree to the first questions, then cancel from this one on (1 = the first). */
  cancelFrom?: number;
  /** The text each name question starts with. */
  offered?: string[];
}

/** The layout menu over a tab. A choice between copies takes the one a pattern names. */
function menu(tab: Tab, answers: Answers = {}) {
  let asked = 0;
  const cancels = () => ++asked >= (answers.cancelFrom ?? Infinity);
  const deps = {
    layoutMenuOpen: signal(true),
    active: signal([]),
    workspace: tab.sync,
    dialogs: {
      confirm: async () => !cancels(),
      ask: async (question: {
        choices: { id: string; label: string }[];
        details?: readonly string[];
        field?: { value?: string };
      }) => {
        if (question.field) answers.offered?.push(question.field.value ?? '');
        if (cancels()) return { choice: null, text: '' };
        const row = answers.replace
          ? (question.details ?? []).findIndex((line) => answers.replace!.test(line))
          : -1;
        const picked =
          question.choices[row] ??
          question.choices.find((c) => answers.pick?.test(JSON.stringify(c)));
        return {
          choice: (picked ?? question.choices[0]).id,
          text: (await answers.name?.()) ?? '',
        };
      },
    },
    notify: { success: vi.fn(), error: vi.fn() },
    layoutState: {
      capture: () => tab.state,
      apply: (state: ChartWorkspaceState) => {
        tab.state = copyOf(state);
        tab.sync.markDirty(tab.state);
      },
    },
  } as unknown as ChartLayoutActionsDeps;
  return new ChartLayoutActions(deps);
}

/** Restore the copy a pattern names, wherever the menu offers it: its own entry, or else the newest copy. */
function restore(tab: Tab, pick: RegExp): Promise<boolean> {
  const actions = menu(tab, { pick }) as ChartLayoutActions & {
    olderVersions?(): { description: string }[];
    restorePreviousVersion(entry?: unknown): Promise<boolean>;
  };
  const entry = pick.test(actions.previousVersionText())
    ? undefined
    : actions.olderVersions?.().find((e) => pick.test(e.description));
  return actions.restorePreviousVersion(entry);
}

/** Every place is taken by the other side of an earlier conflict. */
function fillWithConflictCopies(id: number, padding = 0, count = MAX_COPIES): string[] {
  const symbols = Array.from({ length: count }, (_, i) => 'KEPT' + i);
  symbols.forEach((symbol, i) => {
    const state = chart(symbol, padding ? { dock: { editorText: 'x'.repeat(padding) } } : {});
    expect(rememberVersion(id, i + 1, state, 'conflict-theirs', Date.now() - 1_000 + i)).toBe(true);
  });
  return symbols;
}
const keptConflicts = (id: number) =>
  listVersions(id)
    .filter((copy) => copy.reason === 'conflict-theirs')
    .map((copy) => copy.state.symbol)
    .sort();

/** What the menu offers for deleting one kept copy, whatever it is called. */
function deleteCopy(tab: Tab, symbol: string, answers: Answers = {}): Promise<unknown> {
  const actions = menu(tab, answers);
  const name = Object.getOwnPropertyNames(Object.getPrototypeOf(actions)).find((n) =>
    /^(delete|remove|forget|drop|discard)\w*(version|copy)/i.test(n),
  );
  expect(name, 'the menu offers no way to delete a kept copy').toBeDefined();
  const copy = listVersions(A).find((c) => c.state.symbol === symbol)!;
  const act = (actions as unknown as Record<string, (entry: unknown) => Promise<unknown>>)[name!];
  return act.call(actions, { layoutId: A, copy, label: '', description: '' });
}

const two = () => new LayoutEngine({ [A]: chart('EURUSD'), [B]: chart('XAUUSD') }, A);

describe('saved layouts survive slow replies, other devices and leaving the tab', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 26, 12) });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('1: a late save reply for the layout left behind never offers to put the open one in its place', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const answerSwitch = engine.hold('activate', true);
    const answerSave = engine.hold('update');
    const switching = tab.sync.switchTo(B);
    await tab.wait();
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(2_000);
    answerSwitch();
    await tab.wait();
    answerSave();
    await tab.wait(10_000);
    void switching;
    const conflict = tab.sync.conflict();
    if (conflict) {
      expect(conflict.layoutId).toBe(tab.sync.active().id);
      expect(conflict.mine.symbol).not.toBe(conflict.layoutId === A ? 'XAUUSD' : 'GBPUSD');
      await tab.sync.resolveConflict('mine');
      await tab.wait(5_000);
    }
    expect(tab.state.symbol).toBe(tab.sync.active().id === B ? 'XAUUSD' : 'GBPUSD');
    expect(engine.symbolOf(A)).toBe('GBPUSD');
    expect(engine.symbolOf(B)).toBe('XAUUSD');
  });

  it.each([
    ['a switch', 'activate', (tab: Tab) => tab.sync.switchTo(B)],
    ['New layout', 'create', (tab: Tab) => tab.sync.newLayout('Empty')],
  ] as const)('2: an edit made while %s is loading is not dropped', async (_what, op, act) => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const answer = engine.hold(op);
    const acting = act(tab);
    await tab.wait();
    tab.edit({ symbol: 'GBPUSD' });
    answer();
    await tab.wait(10_000);
    await acting;
    expect(tab.canFind(engine, A, 'GBPUSD')).toBe(true);
    expect(engine.symbolOf(B)).toBe('XAUUSD');
  });

  it('3: a rename does not let the next edit overwrite a change from another device', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    engine.savedElsewhere(A, chart('EURUSD', { showVolume: false, timezone: 'Asia/Tokyo' }));
    await tab.sync.rename('London');
    await tab.wait();
    tab.edit({ resolution: '5' });
    await tab.wait(10_000);
    expect(engine.row(A).state.timezone).toBe('Asia/Tokyo');
  });

  it('4: an unsaved edit survives a reload after another device opened a different layout', async () => {
    const engine = two();
    const closed = await new Tab(engine).load();
    engine.hold('update', true); // never reaches the engine
    closed.edit({ symbol: 'GBPUSD' });
    await closed.wait(2_000);
    engine.openLayout(B);
    const tab = await new Tab(engine).load();
    await tab.wait(5_000);
    expect(tab.state.symbol).toBe('XAUUSD');
    expect(engine.symbolOf(B)).toBe('XAUUSD');
    await tab.sync.switchTo(A);
    await tab.wait();
    expect(tab.canFind(engine, A, 'GBPUSD') || tab.sync.conflict()?.mine.symbol === 'GBPUSD').toBe(
      true,
    );
  });

  it('5: Restore still reaches the layout from before a reset in a later session', async () => {
    const engine = two();
    const first = await new Tab(engine).load();
    first.edit({ timezone: 'Asia/Tokyo' });
    await first.wait(5_000);
    expect(await menu(first).resetLayout()).toBe(true);
    await first.wait(5_000);
    expect(engine.row(A).state.timezone).toBeUndefined();
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    const later = await new Tab(engine).load();
    await restore(later, /before it was reset/);
    await later.wait(5_000);
    expect(later.state.timezone).toBe('Asia/Tokyo');
  });

  it('5: Restore still reaches the side a conflict replaced in a later session', async () => {
    const engine = two();
    const first = await new Tab(engine).load();
    engine.savedElsewhere(A, chart('EURUSD', { timezone: 'Asia/Tokyo' }));
    first.edit({ resolution: '5' });
    await first.wait(5_000);
    expect(await first.sync.resolveConflict('mine')).toBe(true);
    await first.wait(5_000);
    expect(engine.row(A).state.resolution).toBe('5');
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    const later = await new Tab(engine).load();
    await restore(later, /the other change/);
    await later.wait(5_000);
    expect(later.state).toMatchObject({ resolution: '60', timezone: 'Asia/Tokyo' });
  });

  it('6: deleting the open layout while its save is out adds no layout', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const answerSave = engine.hold('update', true);
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(2_000);
    const removing = tab.sync.remove(A);
    await tab.wait();
    answerSave();
    await tab.wait(10_000);
    expect(await removing).toBe(true);
    expect(engine.live()).toEqual([B]);
    expect(tab.sync.active().id).toBe(B);
    expect(tab.state.symbol).toBe('XAUUSD');
  });

  it.each(['renameLayout', 'duplicateLayout'] as const)(
    '7: %s never acts on a layout that opened while the name was being typed',
    async (action) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      let type!: (name: string) => void;
      const asking = menu(tab, { name: () => new Promise((r) => (type = r)) })[action]();
      await tab.wait();
      engine.openLayout(B);
      await tab.sync.refreshIfNewer();
      await tab.wait();
      expect(tab.sync.active().id).toBe(B);
      type('London');
      await asking;
      await tab.wait(5_000);
      expect(engine.row(B).name).toBe('L8');
      const added = engine.live().filter((id) => id !== A && id !== B);
      expect(added.map((id) => engine.symbolOf(id))).not.toContain('XAUUSD');
    },
  );

  it('8: leaving the tab just after an edit does not conflict with that same edit', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    tab.edit({ symbol: 'GBPUSD' });
    tab.leaveAndReturn(() => expect(engine.symbolOf(A)).toBe('GBPUSD'));
    await tab.wait(10_000);
    expect(tab.sync.conflict()).toBeNull();
    expect(tab.sync.status()).toBe('saved');
    tab.edit({ symbol: 'USDJPY' });
    await tab.wait(5_000);
    expect(tab.sync.conflict()).toBeNull();
    expect(engine.symbolOf(A)).toBe('USDJPY');
  });

  it('9: unsaved display choices are still there after switching away and back', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    tab.edit({ display: { fit: 'all' } });
    await tab.sync.switchTo(B);
    await tab.wait();
    await tab.sync.switchTo(A);
    await tab.wait();
    expect(tab.sync.conflict()).toBeNull();
    expect(tab.state.display?.fit).toBe('all');
  });

  it.each(['switching away and back', 'copying the layout and coming back'] as const)(
    '9: unsaved links are still there, with no conflict, after %s',
    async (way) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      tab.edit({ link: 1 });
      if (way === 'switching away and back') await tab.sync.switchTo(B);
      else await tab.sync.duplicate('Copy');
      await tab.wait();
      expect(tab.sync.active().id).not.toBe(A);
      await tab.sync.switchTo(A);
      await tab.wait();
      expect(tab.sync.conflict()).toBeNull();
      expect(tab.state.link).toBe(1);
    },
  );

  // Kept copies: only the operator's choice removes one.

  it.each([
    ['a full list', 0, MAX_COPIES],
    ['a list full by size', Math.floor(MAX_BYTES / 3.5), 3],
  ])('A: a reset never drops a conflict copy unasked, with %s', async (_what, padding, count) => {
    const engine = two();
    const tab = await new Tab(engine).load();
    if (padding) tab.edit({ dock: { editorText: 'y'.repeat(padding) } });
    await tab.wait(5_000);
    const kept = fillWithConflictCopies(A, padding, count);
    await menu(tab, { cancelFrom: 2 }).resetLayout();
    await tab.wait(5_000);
    expect(keptConflicts(A)).toEqual(kept);
  });

  it('A: a restore never drops a conflict copy unasked', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const kept = fillWithConflictCopies(A);
    await menu(tab, { cancelFrom: 2 }).restorePreviousVersion();
    await tab.wait(5_000);
    expect(keptConflicts(A)).toEqual(kept);
  });

  it.each(['mine', 'theirs'] as const)(
    'B: with a full list, choosing "%s" replaces neither side and drops no copy by itself',
    async (choice) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      const kept = fillWithConflictCopies(A);
      engine.savedElsewhere(A, chart('AUDUSD'));
      tab.edit({ symbol: 'GBPUSD' });
      await tab.wait(5_000);
      await tab.sync.resolveConflict(choice);
      await tab.wait(5_000);
      expect(keptConflicts(A)).toEqual(expect.arrayContaining(kept));
      const symbols = [engine.symbolOf(A), ...listVersions(A).map((c) => c.state.symbol)];
      expect(symbols).toContain('AUDUSD');
      expect(tab.canFind(engine, A, 'GBPUSD')).toBe(true);
    },
  );

  it('B: deleting one kept copy from the menu makes "Keep my edit" work again', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const kept = fillWithConflictCopies(A);
    engine.savedElsewhere(A, chart('AUDUSD'));
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(5_000);
    await deleteCopy(tab, kept[1]);
    expect(keptConflicts(A)).toEqual(kept.filter((symbol) => symbol !== kept[1]));
    expect(await tab.sync.resolveConflict('mine')).toBe(true);
    await tab.wait(5_000);
    expect(engine.symbolOf(A)).toBe('GBPUSD');
    expect(keptConflicts(A)).toContain('AUDUSD');
  });

  it.each([
    ['cancelled', 1, true],
    ['confirmed', undefined, false],
  ] as const)(
    'B: deleting a kept copy is asked about first; %s',
    async (_what, cancelFrom, stays) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      const kept = fillWithConflictCopies(A);
      await deleteCopy(tab, kept[2], { cancelFrom });
      expect(keptConflicts(A)).toEqual(stays ? kept : kept.filter((symbol) => symbol !== kept[2]));
      expect(engine.symbolOf(A)).toBe('EURUSD');
    },
  );

  // A full list: the operator names the copy to give up, confirms it, and only that one goes.
  const giveUp = {
    reset: (tab: Tab, answers: Answers) => menu(tab, answers).resetLayout(),
    restore: (tab: Tab, answers: Answers) => menu(tab, answers).restorePreviousVersion(),
    mine: (tab: Tab, answers: Answers) =>
      tab.sync.resolveConflict('mine', menu(tab, answers).chooseReplacement),
    theirs: (tab: Tab, answers: Answers) =>
      tab.sync.resolveConflict('theirs', menu(tab, answers).chooseReplacement),
  };
  it.each([
    // What is displaced, and how many questions come before the one about the copies.
    ['reset', 'GBPUSD', 1],
    ['restore', 'GBPUSD', 1],
    ['mine', 'AUDUSD', 0],
    ['theirs', 'GBPUSD', 0],
  ] as const)(
    'B: with a full list, %s gives up only the copy that was chosen and confirmed',
    async (action, displaced, before) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      tab.edit({ symbol: 'GBPUSD' });
      const conflicting = action === 'mine' || action === 'theirs';
      if (conflicting) engine.savedElsewhere(A, chart('AUDUSD'));
      await tab.wait(5_000);
      const kept = fillWithConflictCopies(A);
      const listed = JSON.stringify(listVersions(A));
      const inEngine = JSON.stringify(engine.row(A));
      const replace = /engine version 3\)/;

      for (const cancelFrom of [before + 1, before + 2]) {
        expect(await giveUp[action](tab, { replace, cancelFrom })).toBe(false);
        await tab.wait(5_000);
        expect(JSON.stringify(listVersions(A))).toBe(listed);
        expect(JSON.stringify(engine.row(A))).toBe(inEngine);
        expect(tab.state.symbol).toBe('GBPUSD');
        expect(tab.sync.conflict() !== null).toBe(conflicting);
      }

      expect(await giveUp[action](tab, { replace })).toBe(true);
      await tab.wait(5_000);
      expect(
        listVersions(A)
          .map((c) => c.state.symbol)
          .sort(),
      ).toEqual([displaced, ...kept.filter((symbol) => symbol !== kept[2])].sort());
      expect(tab.sync.conflict()).toBeNull();
    },
  );

  // Edits around a rename, a switch, or another device that changed nothing.

  it.each([
    ['renameLayout', (e: LayoutEngine) => e.row(A).name],
    ['duplicateLayout', (e: LayoutEngine) => e.rows.get(20)?.name],
  ] as const)('C: %s works while this tab saves its own last edit', async (action, nameIn) => {
    const engine = two();
    const tab = await new Tab(engine).load();
    tab.edit({ symbol: 'GBPUSD' });
    let type!: (name: string) => void;
    const asking = menu(tab, { name: () => new Promise((r) => (type = r)) })[action]();
    await tab.wait(3_000);
    expect(engine.symbolOf(A)).toBe('GBPUSD');
    type('London');
    await asking;
    await tab.wait(5_000);
    expect(nameIn(engine)).toBe('London');
    expect(tab.sync.conflict()).toBeNull();
  });

  it('C: a rename is refused after a real change elsewhere, and the typed name is not lost', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const offered: string[] = [];
    let type!: (name: string) => void;
    const actions = menu(tab, { offered, name: () => new Promise((r) => (type = r)) });
    const asking = actions.renameLayout();
    await tab.wait();
    engine.savedElsewhere(A, chart('AUDUSD'));
    type('London');
    await asking;
    await tab.wait(5_000);
    expect(engine.row(A)).toMatchObject({ name: 'L7', state: { symbol: 'AUDUSD' } });
    if (offered.length < 2) {
      void actions.renameLayout();
      await tab.wait();
    }
    expect(offered.slice(1)).toContain('London');
  });

  it.each(['rename', 'save'] as const)(
    'D: an edit made while a rename is out is saved by itself when the %s answers first',
    async (first) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      const answerRename = engine.hold('update');
      const renaming = tab.sync.rename('London');
      await tab.wait();
      const answerSave = engine.hold('update');
      tab.edit({ symbol: 'GBPUSD' });
      await tab.wait(2_000);
      const answers = [answerRename, answerSave];
      if (first === 'save') answers.reverse();
      for (const answer of answers) {
        answer();
        await tab.wait();
      }
      await tab.wait(60_000);
      await renaming;
      expect(tab.sync.conflict()).toBeNull();
      expect(engine.row(A)).toMatchObject({ name: 'London', state: { symbol: 'GBPUSD' } });
      expect(tab.sync.status()).toBe('saved');
    },
  );

  it.each([
    ['the engine only counted the switch', false],
    ['another device changed the layout too', true],
  ])('E: an edit made while a switch is loading, when %s', async (_what, changed) => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const answer = engine.hold('activate');
    const switching = tab.sync.switchTo(B);
    await tab.wait();
    tab.edit({ symbol: 'GBPUSD' });
    if (changed) engine.savedElsewhere(A, chart('AUDUSD'));
    answer();
    await switching;
    await tab.wait(10_000);
    expect(tab.canFind(engine, A, 'GBPUSD')).toBe(true);
    if (changed) {
      expect(engine.symbolOf(A)).toBe('AUDUSD');
      if (tab.sync.active().id === A) expect(tab.sync.conflict()).not.toBeNull();
    } else expect(tab.sync.conflict()).toBeNull();
  });

  it('F: another device that only opened layouts causes no conflict with the next edit', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    engine.openLayout(B);
    engine.openLayout(A);
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(5_000);
    expect(tab.sync.conflict()).toBeNull();
    expect(engine.symbolOf(A)).toBe('GBPUSD');
  });

  it('F: another device that only opened layouts does not stop a rename', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    engine.openLayout(B);
    engine.openLayout(A);
    await tab.sync.rename('London');
    await tab.wait(5_000);
    expect(tab.sync.conflict()).toBeNull();
    expect(engine.row(A).name).toBe('London');
  });

  it('D: a real change elsewhere just after a rename still causes a question about the edit', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    const answerRename = engine.hold('update');
    const renaming = tab.sync.rename('London');
    await tab.wait();
    engine.savedElsewhere(A, chart('AUDUSD'));
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(2_000);
    answerRename();
    await renaming;
    await tab.wait(60_000);
    expect(tab.sync.conflict()).toMatchObject({
      mine: { symbol: 'GBPUSD' },
      theirs: { symbol: 'AUDUSD' },
    });
    expect(engine.symbolOf(A)).toBe('AUDUSD');
  });

  it.each([
    ['a setting', { timezone: 'Asia/Tokyo' }],
    ['only a display choice', { display: { fit: 'orders' } }],
    ['only a setting this console does not know', { fromLater: { on: true } }],
  ] as [string, Partial<ChartWorkspaceState>][])(
    'F: another device that opened layouts and changed %s still causes a question',
    async (_what, change) => {
      const engine = two();
      const tab = await new Tab(engine).load();
      engine.openLayout(B);
      engine.openLayout(A);
      engine.savedElsewhere(A, chart('EURUSD', change));
      tab.edit({ symbol: 'GBPUSD' });
      await tab.wait(5_000);
      expect(tab.sync.conflict()).not.toBeNull();
      expect(engine.row(A).state).toMatchObject({ symbol: 'EURUSD', ...change });
    },
  );

  // What a fix for the cases above must not break. These hold before the fixes too.

  it('still asks when another device really changed the layout after this tab was left', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    tab.edit({ symbol: 'GBPUSD' });
    tab.leaveAndReturn(() => engine.savedElsewhere(A, chart('AUDUSD')));
    await tab.wait(1_600);
    expect(tab.sync.conflict()).toMatchObject({
      mine: { symbol: 'GBPUSD' },
      theirs: { symbol: 'AUDUSD' },
    });
    expect(engine.symbolOf(A)).toBe('AUDUSD');
  });

  it('still renames and then saves an edit when nobody else changed the layout', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    expect(await tab.sync.rename('London')).toBe(true);
    tab.edit({ symbol: 'GBPUSD' });
    await tab.wait(5_000);
    expect(tab.sync.conflict()).toBeNull();
    expect(engine.row(A)).toMatchObject({ name: 'London', state: { symbol: 'GBPUSD' } });
  });

  it('still shows another device’s change on coming back, over unsaved display choices', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    tab.edit({ display: { fit: 'all' } });
    await tab.sync.switchTo(B);
    await tab.wait();
    engine.savedElsewhere(A, chart('AUDUSD'));
    await tab.sync.switchTo(A);
    await tab.wait(5_000);
    expect(tab.state.symbol).toBe('AUDUSD');
    expect(engine.symbolOf(A)).toBe('AUDUSD');
  });

  it('the stand-in raises versions as the engine does', async () => {
    const engine = two();
    const tab = await new Tab(engine).load();
    await tab.sync.switchTo(B);
    expect([engine.row(A).version, engine.row(B).version]).toEqual([2, 2]);
    await tab.sync.duplicate('Copy');
    expect([engine.row(B).version, engine.row(20).version]).toEqual([3, 1]);
  });
});
