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
import { listVersions } from './layout-versions/previous-versions';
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

/** The layout menu over a tab. A choice between copies takes the one a pattern names. */
function menu(tab: Tab, answers: { name?: () => Promise<string>; pick?: RegExp } = {}) {
  const deps = {
    layoutMenuOpen: signal(true),
    active: signal([]),
    workspace: tab.sync,
    dialogs: {
      confirm: async () => true,
      ask: async (question: { choices: { id: string; label: string }[] }) => ({
        choice: (
          question.choices.find((c) => answers.pick?.test(JSON.stringify(c))) ?? question.choices[0]
        ).id,
        text: (await answers.name?.()) ?? '',
      }),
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
