import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Injector } from '@angular/core';
import { Subject, of, throwError, type Observable } from 'rxjs';
import type { ResponseData } from '@core/api/api.types';

import {
  ChartLayoutsService,
  type ChartLayoutDto,
  type UpdateChartLayoutBody,
} from '@core/services/chart-layouts.service';
import { appStorage } from '@core/storage/app-storage';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { ModeStore } from './modes/mode-store.service';
import {
  listVersions,
  rememberVersion,
  type LayoutVersionCopy,
} from './layout-versions/previous-versions';
import { ChartLayoutStore, LEGACY_LAST_KEY, LEGACY_LAYOUTS_KEY } from './layout-store.service';
import { ChartWorkspaceSync, WORKSPACE_CACHE_KEY } from './workspace-sync.service';
import { panelStates, type ChartWorkspaceState } from './workspace-state';
import { nextScriptAttachment } from '../scripts/script-attachment';

const S = (symbol: string): ChartWorkspaceState => ({ v: 1, symbol });
const layout = (
  id: number,
  version: number,
  state: ChartWorkspaceState | null,
  name = 'Unnamed',
): ChartLayoutDto => ({
  id,
  name,
  isActive: true,
  version,
  state,
  createdAt: '',
  updatedAt: '',
});
const ok = <T>(data: T) => of({ status: true, data, message: 'ok', responseCode: '00' });

/** A switch advances revisions even though it doesn't change either chart's state.
 * Return new rows so an outstanding response keeps the revision it actually read. */
function layoutEngine(first: ChartLayoutDto, ...others: ChartLayoutDto[]) {
  const rows = new Map<number, ChartLayoutDto>([[first.id, first]]);
  for (const row of others) rows.set(row.id, { ...row, isActive: false });
  let activeId = first.id;
  let openedAt = Date.now();
  const read = (id: number) => rows.get(id)!;
  const change = (id: number, changes: Partial<ChartLayoutDto>) => {
    const row = { ...read(id), ...changes, version: read(id).version + 1 };
    rows.set(id, row);
    return row;
  };
  const missing = () => of({ status: false, responseCode: '-14', message: 'Deleted', data: null });
  const activate = (id: number): Observable<ResponseData<ChartLayoutDto>> => {
    if (!rows.has(id)) return missing();
    if (id !== activeId && rows.has(activeId)) change(activeId, { isActive: false });
    activeId = id;
    return ok(change(id, { isActive: true, lastOpenedAt: new Date(++openedAt).toISOString() }));
  };
  const update = (
    id: number,
    { expectedVersion, ...body }: UpdateChartLayoutBody,
  ): Observable<ResponseData<ChartLayoutDto>> => {
    if (!rows.has(id)) return missing();
    if (expectedVersion !== undefined && expectedVersion !== read(id).version)
      return of({ status: false, responseCode: '-409', message: 'Changed', data: read(id) });
    return ok(change(id, body));
  };
  const create = ({ name, state }: { name: string; state: ChartWorkspaceState }) => {
    const id = Math.max(0, ...rows.keys()) + 1;
    rows.set(id, { ...layout(id, 0, state, name), isActive: false });
    return activate(id);
  };
  return {
    read,
    change,
    active: () => ok(rows.get(activeId) ?? null),
    get: (id: number) => (rows.has(id) ? ok(read(id)) : missing()),
    list: () => ok([...rows.values()]),
    activate: vi.fn(activate),
    update: vi.fn(update),
    create: vi.fn(create),
    duplicate: vi.fn((id: number, name: string) =>
      create({ name, state: read(id).state as ChartWorkspaceState }),
    ),
    remove: vi.fn((id: number) => {
      if (!rows.delete(id)) return missing();
      const next = rows.keys().next().value;
      if (activeId === id && next !== undefined) activate(next);
      return ok(true);
    }),
  };
}

function make(
  remote: Partial<Record<keyof ChartLayoutsService, unknown>>,
  readability?: boolean,
  modes?: Partial<ModeStore>,
) {
  const api = {
    list: () => ok([]),
    active: () => ok(null),
    sendOnUnload: vi.fn(() => true),
    ...remote,
  };
  const injector = Injector.create({
    providers: [
      { provide: ChartLayoutsService, useValue: api },
      {
        provide: ChartLayoutStore,
        useValue: {
          legacyLayouts: () => {
            const raw = localStorage.getItem(LEGACY_LAYOUTS_KEY);
            return {
              layouts: raw ? JSON.parse(raw).layouts : [],
              lastId: localStorage.getItem(LEGACY_LAST_KEY),
            };
          },
          clearLegacyLayouts: () => {
            localStorage.removeItem(LEGACY_LAYOUTS_KEY);
            localStorage.removeItem(LEGACY_LAST_KEY);
          },
        },
      },
      ...(modes ? [{ provide: ModeStore, useValue: modes }] : []),
      { provide: ChartWorkspaceSync, useClass: ChartWorkspaceSync },
      ...(readability === undefined
        ? []
        : [
            {
              provide: FeatureFlagsService,
              useValue: { isOn: (n: string) => readability && n === 'chart-readability' },
            },
          ]),
    ],
  });
  return { sync: injector.get(ChartWorkspaceSync), api };
}

describe('ChartWorkspaceSync', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('opens with the engine’s active layout and caches it', async () => {
    const { sync } = make({ active: () => ok(layout(7, 3, S('GBPUSD'), 'Scalping')) });
    await sync.load();
    expect(sync.initialState).toEqual(S('GBPUSD'));
    expect(sync.active()).toEqual({ id: 7, name: 'Scalping', version: 3 });
    expect(sync.status()).toBe('saved');
    expect(JSON.parse(localStorage.getItem(WORKSPACE_CACHE_KEY)!).state).toEqual(S('GBPUSD'));
  });

  const future = {
    v: 4,
    symbol: 'EURUSD',
    display: { fit: 'orders' as const, custom: [1, null, 'x'] },
    overlays: { showPositions: true, futureOverlay: { enabled: false } },
    futurePanel: { theme: 'blue' },
  };
  const capture = { v: 2, symbol: 'EURUSD', overlays: { showPositions: true } };
  const cached = () => JSON.parse(appStorage.getItem(WORKSPACE_CACHE_KEY)!);

  it('stages link groups and sync locally, reopening only matching panels and preserving future fields', async () => {
    const update = vi.fn(() => ok(layout(7, 4, null)));
    const start = {
      v: 3,
      display: { fit: 'orders' as const },
      link: 1,
      sync: { drawings: false, time: true },
      charts: [
        { symbol: 'EURUSD', resolution: '60', link: 1 },
        { symbol: 'GBPUSD', resolution: '15', link: 2 },
      ],
    };
    const server = { ...start, sync: { ...start.sync, custom: 'keep' } };
    const remote = { active: () => ok(layout(7, 3, server)), update };
    const { sync, api } = make(remote, true);
    await sync.load();
    sync.rebase(start);
    const edited = {
      ...start,
      link: 2,
      sync: { drawings: true, time: false },
      charts: start.charts.map((c) => ({ ...c, link: 3 })),
    };
    sync.markDirty(edited);
    await vi.advanceTimersByTimeAsync(3000);
    await sync.flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(update).not.toHaveBeenCalled();
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    const reopened = make(remote, true).sync;
    await reopened.load();
    expect(reopened.initialState).toMatchObject({
      ...edited,
      sync: { ...edited.sync, custom: 'keep' },
    });
    expect(server.charts[0].link).toBe(1);
    expect(server.sync.drawings).toBe(false);
    // Switching layouts evicts the active snapshot. Exercise the smaller per-layout projection too.
    appStorage.removeItem(WORKSPACE_CACHE_KEY);
    const changed = make(
      {
        active: () =>
          ok(layout(7, 3, { ...server, charts: [{ ...server.charts[0], symbol: 'USDJPY' }] })),
      },
      true,
    ).sync;
    await changed.load();
    expect(changed.initialState?.charts).toEqual([{ symbol: 'USDJPY', resolution: '60', link: 1 }]);
    reopened.rebase(edited);
    reopened.markDirty({ ...edited, symbol: 'EURUSD' });
    await reopened.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      7,
      expect.objectContaining({
        state: expect.objectContaining({
          sync: expect.objectContaining({ ...edited.sync, custom: 'keep' }),
        }),
      }),
    );
  });

  const linkedLayout: ChartWorkspaceState = {
    v: 3,
    symbol: 'EURUSD',
    display: { fit: 'candles' },
    link: 1,
    charts: [{ symbol: 'GBPUSD', resolution: '15', link: 1 }],
    sync: { crosshair: true, drawings: false },
  };
  const linkEdit: ChartWorkspaceState = {
    ...linkedLayout,
    link: 2,
    charts: [{ symbol: 'GBPUSD', resolution: '15', link: 2 }],
    sync: { crosshair: false, drawings: true },
  };

  it.each(['conflict', 'success', 'offline'])(
    'ignores a late %s for A after B opens',
    async (kind) => {
      const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
      const switched = new Subject<unknown>();
      const saved = new Subject<unknown>();
      const update = vi.fn(() => saved);
      const { sync } = make({ ...engine, activate: () => switched, update }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      const switching = sync.switchTo(8);
      await Promise.resolve();
      const draft = { ...linkEdit, dock: { editorText: 'A only' } };
      sync.markDirty(draft);
      const saving = sync.flush();
      expect(update).toHaveBeenCalledExactlyOnceWith(7, { state: draft, expectedVersion: 3 });
      if (kind === 'success') engine.change(7, { state: draft });
      engine.activate(8).subscribe((reply) => switched.next(reply));
      expect(await switching).toBe(true);
      const before = engine.read(7);
      if (kind === 'offline') saved.error(new Error('offline'));
      else if (kind === 'success') saved.next({ status: true, data: layout(7, 4, draft) });
      else
        engine
          .update(7, { expectedVersion: 3, state: draft })
          .subscribe((reply) => saved.next(reply));
      await saving;
      expect(sync.conflict()).toBeNull();
      expect(await sync.resolveConflict('mine')).toBe(false);
      expect(sync.active().id).toBe(8);
      expect(sync.statusText()).toBe('Saved');
      expect(cached()).toMatchObject({ layoutId: 8, state: S('USDJPY'), dirty: false });
      expect(engine.read(7)).toEqual(before);
      expect(listVersions(7)[0]).toMatchObject({ reason: 'unconfirmed', state: draft });
      expect(update).toHaveBeenCalledOnce();
    },
  );

  it.each(['editor', 'links'] as const)(
    'saves B’s %s while A is still waiting for a save reply',
    async (field) => {
      const engine = layoutEngine(layout(7, 3, S('USDJPY')), layout(8, 1, linkedLayout));
      const switched = new Subject<unknown>();
      const savedA = new Subject<unknown>();
      const savedB = new Subject<unknown>();
      const update = vi.fn().mockReturnValueOnce(savedA).mockReturnValueOnce(savedB);
      const { sync, api } = make({ ...engine, activate: () => switched, update }, true);
      await sync.load();
      const switching = sync.switchTo(8);
      await Promise.resolve();
      const draft = S('EURJPY');
      sync.markDirty(draft);
      const savingA = sync.flush();
      engine.activate(8).subscribe((reply) => switched.next(reply));
      expect(await switching).toBe(true);
      expect(listVersions(7)[0]).toMatchObject({ reason: 'unconfirmed', state: draft });

      sync.rebase(linkedLayout);
      const mine =
        field === 'links' ? linkEdit : { ...linkedLayout, dock: { editorText: 'B only' } };
      sync.markDirty(mine);
      await vi.advanceTimersByTimeAsync(2000);
      if (field === 'links') {
        expect(update).toHaveBeenCalledOnce();
        expect(sync.linksPending()).toBe(true);
        expect(api.sendOnUnload).not.toHaveBeenCalled();
      }
      const savingB = field === 'links' ? sync.saveLayoutWithLinks() : undefined;
      expect(update).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenLastCalledWith(8, { state: mine, expectedVersion: 2 });

      engine
        .update(7, { expectedVersion: 3, state: draft })
        .subscribe((reply) => savedA.next(reply));
      await savingA;
      expect(sync.conflict()).toBeNull();
      expect(sync.status()).toBe('saving');
      expect(cached()).toMatchObject({ layoutId: 8, version: 2, dirty: true, state: mine });
      // Finishing A must not release B's lock and allow a duplicate save.
      const flushing = sync.flush();
      expect(update).toHaveBeenCalledTimes(2);
      engine
        .update(8, { expectedVersion: 2, state: mine })
        .subscribe((reply) => savedB.next(reply));
      await Promise.all([flushing, savingB]);
      expect(update).toHaveBeenCalledTimes(2);
      expect(cached()).toMatchObject({ layoutId: 8, version: 3, dirty: false, state: mine });
      expect(engine.read(7).state).toEqual(S('USDJPY'));
      expect(engine.read(8).state).toEqual(mine);
    },
  );

  it.each(['load first', 'save first'] as const)(
    'resumes the route-leave save on returning to the same layout, %s',
    async (order) => {
      const base = layout(7, 3, linkedLayout);
      const engine = layoutEngine(base);
      const reopened = new Subject<unknown>();
      const saved = new Subject<unknown>();
      const active = vi.fn().mockReturnValueOnce(engine.active()).mockReturnValue(reopened);
      const update = vi.fn().mockReturnValueOnce(saved).mockImplementation(engine.update);
      const { sync } = make({ ...engine, active, update }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(linkEdit);
      const mine = { ...linkEdit, dock: { editorText: 'leaving the chart' } };
      sync.markDirty(mine);
      const leaving = sync.flush();
      const returning = sync.load();
      const answerLoad = async () => {
        reopened.next({ status: true, data: base });
        await returning;
        expect(sync.initialState).toEqual(mine);
        sync.rebase(mine);
        await vi.advanceTimersByTimeAsync(10);
      };
      const answerSave = async () => {
        engine
          .update(7, { expectedVersion: 3, state: mine })
          .subscribe((reply) => saved.next(reply));
        await leaving;
      };
      if (order === 'load first') {
        await answerLoad();
        await answerSave();
      } else {
        await answerSave();
        await answerLoad();
      }
      await vi.advanceTimersByTimeAsync(3000);
      expect(update).toHaveBeenCalledExactlyOnceWith(7, { state: mine, expectedVersion: 3 });
      expect(sync.conflict()).toBeNull();
      expect(sync.active().version).toBe(4);
      expect(sync.statusText()).toBe('Saved');
      expect(cached()).toMatchObject({ layoutId: 7, state: mine, version: 4, dirty: false });
    },
  );

  it.each(['no layout', 'a different active layout'] as const)(
    'resumes the first save on a fast route return with %s',
    async (initial) => {
      const engine = layoutEngine(layout(8, 1, S('USDJPY')));
      if (initial === 'no layout') engine.remove(8);
      const created = new Subject<unknown>();
      const active = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockImplementation(engine.active);
      const create = vi.fn().mockReturnValueOnce(created).mockImplementation(engine.create);
      const { sync } = make({ ...engine, active, create }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      const first = { ...linkedLayout, dock: { editorText: 'before leaving' } };
      sync.markDirty(first);
      const leaving = sync.flush();
      await sync.load();
      expect(create).toHaveBeenCalledExactlyOnceWith({
        name: 'Unnamed',
        state: first,
        activate: true,
      });
      expect(sync.initialState).toEqual(first);
      expect(sync.active().id).toBeNull();
      expect(sync.statusText()).toBe('Saving…');
      sync.rebase(first);
      const second = { ...first, dock: { editorText: 'after returning' } };
      sync.markDirty(second);
      await vi.advanceTimersByTimeAsync(2000);
      expect(create).toHaveBeenCalledTimes(1);
      expect(engine.update).not.toHaveBeenCalled();
      expect(cached()).toMatchObject({ layoutId: null, dirty: true, state: second });

      engine.create({ name: 'Unnamed', state: first }).subscribe((reply) => created.next(reply));
      await leaving;
      await vi.advanceTimersByTimeAsync(2000);
      const id = initial === 'no layout' ? 1 : 9;
      expect(create).toHaveBeenCalledTimes(1);
      expect(engine.update).toHaveBeenCalledExactlyOnceWith(id, {
        expectedVersion: 1,
        state: second,
      });
      expect(cached()).toMatchObject({ layoutId: id, version: 2, dirty: false, state: second });
      expect(sync.statusText()).toBe('Saved');
      if (initial === 'a different active layout')
        expect(engine.read(8).state).toEqual(S('USDJPY'));
    },
  );

  it('saves the next edit when the reload sees confirmation before the original save replies', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const saved = new Subject<unknown>();
    const update = vi.fn().mockReturnValueOnce(saved).mockImplementation(engine.update);
    const { sync } = make({ ...engine, update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    const first = { ...linkedLayout, dock: { editorText: 'before leaving' } };
    sync.markDirty(first);
    const leaving = sync.flush();
    const confirmed = engine.change(7, { state: first });
    await sync.load();
    expect(sync.initialState).toEqual(first);
    expect(sync.active().version).toBe(4);
    sync.rebase(first);
    const second = { ...first, dock: { editorText: 'after returning' } };
    sync.markDirty(second);
    await vi.advanceTimersByTimeAsync(2000);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith(7, { state: second, expectedVersion: 4 });
    saved.next({ status: true, data: confirmed });
    await leaving;
    expect(sync.statusText()).toBe('Saved');
    expect(sync.active().version).toBe(5);
    expect(cached()).toMatchObject({ layoutId: 7, state: second, version: 5, dirty: false });
    expect(engine.read(7).state).toEqual(second);
  });

  it('keeps a competing edit visible when the route reopens before the save reply', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const saved = new Subject<unknown>();
    const update = vi.fn(() => saved);
    const { sync } = make({ ...engine, update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    const mine = { ...linkedLayout, dock: { editorText: 'mine' } };
    const theirs = { ...linkEdit, dock: { editorText: 'theirs' } };
    sync.markDirty(mine);
    const leaving = sync.flush();
    engine.change(7, { state: theirs });
    await sync.load();
    expect(sync.conflict()).toMatchObject({ mine, theirs, theirsVersion: 4 });
    engine.update(7, { expectedVersion: 3, state: mine }).subscribe((reply) => saved.next(reply));
    await leaving;
    expect(sync.conflict()).toMatchObject({ mine, theirs, theirsVersion: 4 });
    expect(await sync.resolveConflict('theirs')).toBe(true);
    expect(sync.incoming()?.state).toEqual(theirs);
    expect(listVersions(7)[0]).toMatchObject({ reason: 'conflict-mine', state: mine });
    expect(update).toHaveBeenCalledOnce();
  });

  it.each(['switchTo', 'newLayout', 'duplicate'] as const)(
    'protects an editor change during the %s request against a real competing edit',
    async (command) => {
      const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
      const reply = new Subject<unknown>();
      const delayed = vi.fn(() => reply);
      const { sync } = make(
        { ...engine, activate: delayed, create: delayed, duplicate: delayed },
        true,
      );
      await sync.load();
      sync.rebase(linkedLayout);
      const opening = command === 'switchTo' ? sync.switchTo(8) : sync[command]('New');
      await vi.advanceTimersByTimeAsync(0); // Copy reads the source before sending.
      expect(delayed).toHaveBeenCalledOnce();
      const mine = { ...linkedLayout, dock: { editorText: 'typed after request' } };
      sync.markDirty(mine);
      const remote = { ...linkedLayout, dock: { editorText: 'typed elsewhere' } };
      engine.change(7, { state: remote });
      engine.activate(8).subscribe((response) => reply.next(response));
      expect(await opening).toBe(false);
      expect(sync.active().id).toBe(7);
      expect(sync.incoming()).toBeNull();
      expect(cached()).toMatchObject({ layoutId: 7, version: 3, dirty: true, state: mine });
      await sync.flush();
      expect(engine.update).toHaveBeenCalledExactlyOnceWith(7, { state: mine, expectedVersion: 3 });
      expect(sync.conflict()?.mine).toEqual(mine);
      expect(sync.conflict()?.theirs).toEqual(remote);
      expect(engine.read(7).state).toEqual(remote);
      expect(engine.read(8).state).toEqual(S('USDJPY'));
    },
  );

  it.each(['switchTo', 'newLayout', 'duplicate'] as const)(
    'saves typing during %s on A without a false activation conflict',
    async (command) => {
      const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
      const reply = new Subject<unknown>();
      const delayed = vi.fn(() => reply);
      const { sync } = make(
        { ...engine, activate: delayed, create: delayed, duplicate: delayed },
        true,
      );
      await sync.load();
      sync.rebase(linkedLayout);
      const opening = command === 'switchTo' ? sync.switchTo(8) : sync[command]('New');
      await vi.advanceTimersByTimeAsync(0);
      expect(delayed).toHaveBeenCalledOnce();
      const mine = { ...linkedLayout, dock: { editorText: 'typed after request' } };
      sync.markDirty(mine);
      engine.activate(8).subscribe((response) => reply.next(response));
      expect(await opening).toBe(false);
      expect(sync.active().id).toBe(7);
      expect(sync.incoming()).toBeNull();
      expect(cached()).toMatchObject({ layoutId: 7, version: 4, state: mine, dirty: true });
      await sync.flush();
      expect(engine.update).toHaveBeenCalledExactlyOnceWith(7, { state: mine, expectedVersion: 4 });
      expect(sync.conflict()).toBeNull();
      expect(engine.read(7).state).toEqual(mine);
      expect(engine.read(8).state).toEqual(S('USDJPY'));
    },
  );

  it.each(['conflict', 'network error', 'conflict first', 'second edit'])(
    'reschedules the in-flight edit after rename wins a %s',
    async (failure) => {
      const engine = layoutEngine(layout(7, 3, linkedLayout));
      const rename = new Subject<unknown>();
      const save = new Subject<unknown>();
      const update = vi
        .fn()
        .mockReturnValueOnce(rename)
        .mockReturnValueOnce(save)
        .mockImplementation(engine.update);
      const { sync } = make({ ...engine, update }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      const pending = sync.rename('London');
      await vi.advanceTimersByTimeAsync(0);
      let draft = { ...linkedLayout, dock: { editorText: 'typed during rename' } };
      sync.markDirty(draft);
      await vi.advanceTimersByTimeAsync(1600);
      expect(update.mock.calls).toEqual([
        [7, { name: 'London', expectedVersion: 3 }],
        [7, { state: draft, expectedVersion: 3 }],
      ]);
      const renamed = engine.update(7, update.mock.calls[0][1]);
      if (failure === 'conflict first') {
        engine.update(7, update.mock.calls[1][1]).subscribe((reply) => save.next(reply));
        await vi.advanceTimersByTimeAsync(0);
      }
      renamed.subscribe((reply) => rename.next(reply));
      expect(await pending).toBe(true);
      if (failure === 'second edit') {
        draft = { ...draft, dock: { editorText: 'typed while waiting' } };
        sync.markDirty(draft);
        await vi.advanceTimersByTimeAsync(1600);
      }
      if (failure === 'network error') save.error(new Error('lost'));
      else if (failure !== 'conflict first')
        engine.update(7, update.mock.calls[1][1]).subscribe((reply) => save.next(reply));
      await vi.advanceTimersByTimeAsync(1600);
      expect(update).toHaveBeenCalledTimes(3);
      expect(update).toHaveBeenLastCalledWith(7, { state: draft, expectedVersion: 4 });
      expect(sync.conflict()).toBeNull();
      expect(sync.status()).toBe('saved');
      expect(engine.read(7)).toMatchObject({ version: 5, name: 'London', state: draft });
      expect(cached()).toMatchObject({
        layoutId: 7,
        version: 5,
        name: 'London',
        state: draft,
        dirty: false,
      });
    },
  );

  it('sends a rename against the revision just saved by the same tab', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty({ ...linkedLayout, symbol: 'CHFJPY' });
    expect(await sync.rename('London')).toBe(true);
    expect(engine.update).toHaveBeenLastCalledWith(7, { name: 'London', expectedVersion: 4 });
    expect(sync.active()).toEqual({ id: 7, name: 'London', version: 5 });
  });

  it('refuses to copy a source changed on another device', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    engine.change(7, { state: linkEdit });
    expect(await sync.duplicate('London')).toBe(false);
    expect(engine.duplicate).not.toHaveBeenCalled();
    expect(engine.create).not.toHaveBeenCalled();
    expect(sync.active().id).toBe(7);
    expect(sync.conflict()?.theirs).toEqual(linkEdit);
  });

  it.each(['autosave', 'links', 'rename', 'copy', 'return to tab'] as const)(
    'uses the last confirmed content after another device switches layouts during %s',
    async (action) => {
      const base = { ...linkedLayout, v: 4, future: { key: 1 }, dock: { editorText: 'original' } };
      const engine = layoutEngine(layout(7, 3, base), layout(8, 1, S('USDJPY')));
      const { sync } = make(engine, true);
      await sync.load();
      // The page capture omits fields added by a newer writer.
      const page = { ...linkedLayout, dock: base.dock };
      sync.rebase(page);
      engine.activate(8);
      engine.activate(7);
      if (action === 'rename') {
        expect(await sync.rename('London')).toBe(true);
        expect(engine.read(7)).toMatchObject({ version: 6, name: 'London', state: base });
      } else if (action === 'copy') {
        expect(await sync.duplicate('London')).toBe(true);
        expect(engine.read(9)).toMatchObject({ name: 'London', state: base });
      } else {
        const edit =
          action === 'links' ? { ...page, link: 2 } : { ...page, dock: { editorText: 'new' } };
        sync.markDirty(edit);
        if (action === 'links') {
          await vi.advanceTimersByTimeAsync(3000);
          expect(engine.update).not.toHaveBeenCalled();
          await sync.saveLayoutWithLinks();
        } else if (action === 'return to tab') {
          window.dispatchEvent(new Event('pagehide'));
          await sync.refreshIfNewer();
        } else await sync.flush();
        expect(sync.conflict()).toBeNull();
        expect(engine.update).toHaveBeenLastCalledWith(7, {
          expectedVersion: 5,
          state: { ...edit, v: 4, future: { key: 1 } },
        });
        expect(engine.read(7).version).toBe(6);
      }
      expect(sync.status()).toBe('saved');
      expect(engine.read(8).state).toEqual(S('USDJPY'));
    },
  );

  it.each(['Pine', 'opaque', 'name'] as const)(
    'requires a choice when activation also changed %s',
    async (field) => {
      const base = { ...linkedLayout, v: 4, future: { key: 1 }, dock: { editorText: 'original' } };
      const engine = layoutEngine(layout(7, 3, base), layout(8, 1, S('USDJPY')));
      const { sync } = make(engine, true);
      await sync.load();
      sync.rebase(linkedLayout);
      engine.activate(8);
      const change =
        field === 'name'
          ? { name: 'Other' }
          : {
              state:
                field === 'Pine'
                  ? { ...base, dock: { editorText: 'other' } }
                  : { ...base, future: { key: 2 } },
            };
      engine.change(7, change);
      engine.activate(7);
      sync.markDirty({ ...linkedLayout, symbol: 'AUDUSD' });
      await sync.flush();
      expect(sync.conflict()?.theirsVersion).toBe(6);
      expect(engine.update).toHaveBeenCalledOnce();
      expect(engine.read(7)).toMatchObject(change);
    },
  );

  it('checks the revision on rename even without staged links', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    const remote = { ...linkEdit, dock: { editorText: 'other device' } };
    engine.change(7, { state: remote });
    expect(await sync.rename('London')).toBe(false);
    expect(engine.update).toHaveBeenCalledExactlyOnceWith(7, {
      name: 'London',
      expectedVersion: 3,
    });
    expect(sync.conflict()).toMatchObject({ mine: linkedLayout, theirs: remote, theirsVersion: 4 });
    sync.markDirty({ ...linkedLayout, symbol: 'USDJPY' });
    await sync.flush();
    expect(engine.update).toHaveBeenCalledOnce();
    expect(engine.read(7).state).toEqual(remote);
    expect(await sync.resolveConflict('theirs')).toBe(true);
    expect(sync.incoming()?.state).toEqual(remote);
  });

  it.each(['accepted', 'lost', 'competing'])(
    'reconciles the %s leave-tab save before retrying',
    async (kind) => {
      const engine = layoutEngine(layout(7, 3, linkedLayout));
      const mine = { ...linkEdit, dock: { editorText: 'on leave' } };
      const other = { ...linkedLayout, dock: { editorText: 'different tab' } };
      const send = vi.fn(() => true);
      const { sync } = make({ ...engine, sendOnUnload: send }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(mine);
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pagehide'));
      if (kind !== 'lost') engine.change(7, { state: kind === 'accepted' ? mine : other });
      await vi.advanceTimersByTimeAsync(3000);
      expect(send).toHaveBeenCalledOnce();
      expect(engine.update).not.toHaveBeenCalled();
      await sync.refreshIfNewer();
      expect(engine.update).toHaveBeenCalledTimes(kind === 'lost' ? 1 : 0);
      if (kind === 'competing') {
        expect(sync.conflict()).toMatchObject({ mine, theirs: other });
        expect(engine.read(7).state).toEqual(other);
      } else {
        expect(sync.conflict()).toBeNull();
        expect(sync.statusText()).toBe('Saved');
        expect(cached()).toMatchObject({ layoutId: 7, version: 4, state: mine, dirty: false });
      }
    },
  );

  it('recognises its own leave-tab content on a late conflict reply', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const mine = { ...linkEdit, dock: { editorText: 'on leave' } };
    const stale = engine.read(7);
    const { sync } = make({ ...engine, get: () => ok(stale) }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(mine);
    window.dispatchEvent(new Event('pagehide'));
    engine.change(7, { state: mine });
    await sync.flush();
    expect(sync.conflict()).toBeNull();
    expect(sync.active().version).toBe(4);
    expect(sync.statusText()).toBe('Saved');
    expect(engine.read(7).version).toBe(4);
    expect(engine.update).toHaveBeenCalledOnce();
  });

  it('keeps the unsaved Pine edit with A when another device opens B before reload', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const mine = {
      ...linkEdit,
      dock: { editorText: 'draft for A' },
      panel: { width: 303, watchlistOpen: true },
    };
    const first = make(
      { ...engine, update: () => throwError(() => new Error('offline')) },
      true,
    ).sync;
    await first.load();
    first.rebase(linkedLayout);
    first.markDirty(linkEdit);
    first.markDirty(mine);
    await first.flush();
    engine.activate(8);
    const { sync } = make(engine, true);
    await sync.load();
    expect(sync.initialState).toEqual(S('USDJPY'));
    expect(sync.conflict()).toBeNull();
    expect(cached()).toMatchObject({ layoutId: 8, dirty: false });
    expect(await sync.switchTo(7)).toBe(true);
    expect(listVersions(7)).toContainEqual(
      expect.objectContaining({
        reason: 'unconfirmed',
        version: 3,
        state: { ...mine, panel: { watchlistOpen: true } },
      }),
    );
    expect(listVersions(8).some((copy) => copy.state.dock?.editorText)).toBe(false);
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('keeps A open if an unconfirmed edit cannot fit in recovery history', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const draft = { ...linkedLayout, dock: { editorText: 'x'.repeat(401000) } };
    appStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({
        layoutId: 7,
        name: 'Main',
        version: 3,
        state: draft,
        dirty: true,
      }),
    );
    engine.activate(8);
    const { sync } = make(engine, true);
    await sync.load();
    expect(sync.active().id).toBe(7);
    expect(sync.initialState?.dock?.editorText?.length).toBe(401000);
    expect(cached().layoutId).toBe(7);
    expect(sync.statusText()).toBe('Not saved');
    expect(sync.lastError()).toContain('recovery copy');
    await vi.advanceTimersByTimeAsync(6000);
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('does not recreate a deleted layout while its replacement is loading', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const replacement = new Subject<unknown>();
    const saved = new Subject<unknown>();
    const active = vi.fn().mockReturnValueOnce(engine.active()).mockReturnValue(replacement);
    const { sync } = make({ ...engine, active, update: () => saved }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty({ ...linkedLayout, symbol: 'GBPUSD' });
    const saving = sync.flush();
    const removing = sync.remove(7);
    await Promise.resolve();
    await Promise.resolve();
    expect(active).toHaveBeenCalledTimes(2);
    engine.update(7, { expectedVersion: 3 }).subscribe((reply) => saved.next(reply));
    await saving;
    engine.active().subscribe((reply) => replacement.next(reply));
    expect(await removing).toBe(true);
    expect(engine.create).not.toHaveBeenCalled();
    expect(sync.active().id).toBe(8);
    expect(cached()).toMatchObject({ layoutId: 8, state: S('USDJPY'), dirty: false });
  });

  it('never uploads a deliberately deleted draft after an offline reopen', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const active = vi
      .fn()
      .mockReturnValueOnce(engine.active())
      .mockImplementation(() => throwError(() => new Error('offline')));
    const { sync } = make({ ...engine, active }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    sync.markDirty({ ...linkEdit, dock: { editorText: 'draft for deletion' } });
    expect(cached()).toMatchObject({ dirty: true, layoutId: 7 });
    expect(await sync.remove(7)).toBe(true);

    const reopened = make({ ...engine, active }, true).sync;
    await reopened.load();
    await vi.advanceTimersByTimeAsync(6000);
    expect(engine.create).not.toHaveBeenCalled();
    expect(engine.update).not.toHaveBeenCalled();
    expect(reopened.initialState).toBeNull();
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
    expect(sync.linksPending()).toBe(false);
    expect(engine.read(8).state).toEqual(S('USDJPY'));
  });

  it('retires the cache and pending links before the replacement read finishes', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const replacement = new Subject<unknown>();
    const active = vi.fn().mockReturnValueOnce(engine.active()).mockReturnValue(replacement);
    const { sync } = make({ ...engine, active }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    expect(sync.linksPending()).toBe(true);
    const removing = sync.remove(7);
    await vi.advanceTimersByTimeAsync(1);
    expect(active).toHaveBeenCalledTimes(2);
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
    expect(sync.linksPending()).toBe(false);
    sync.markDirty(linkEdit);
    sync.markDirty({ ...linkEdit, display: { fit: 'all' } });
    await sync.saveLayoutWithLinks();
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
    replacement.next({ status: false, data: null, message: 'Access denied', responseCode: '-11' });
    expect(await removing).toBe(true);
    expect(sync.status()).toBe('error');
    expect(sync.lastError()).toContain('Access denied');
    expect(sync.incoming()?.state).toBeNull();
    expect(await sync.switchTo(8)).toBe(true);
    expect(sync.lastError()).toBeNull();
    expect(cached()).toMatchObject({ layoutId: 8, state: S('USDJPY'), dirty: false });
    expect(engine.create).not.toHaveBeenCalled();
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('keeps another layout’s cached edit when the replacement read times out', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const active = vi
      .fn()
      .mockReturnValueOnce(engine.active())
      .mockReturnValue(new Subject<unknown>());
    const { sync } = make({ ...engine, active }, true);
    await sync.load();
    const other = { layoutId: 8, name: 'B', version: 1, dirty: true, state: S('GBPUSD') };
    appStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(other));
    const removing = sync.remove(7);
    await vi.advanceTimersByTimeAsync(5100);
    expect(sync.status()).toBe('error');
    expect(await removing).toBe(true);
    expect(cached()).toEqual(other);
    expect(engine.create).not.toHaveBeenCalled();
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('keeps the open draft after a refused delete or deletion of a different layout', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const remove = vi
      .fn()
      .mockReturnValueOnce(
        of({ status: false, data: null, message: 'Access denied', responseCode: '-11' }),
      )
      .mockReturnValueOnce(ok(false))
      .mockImplementation(engine.remove);
    const { sync } = make({ ...engine, remove }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    sync.markDirty({ ...linkEdit, dock: { editorText: 'keep this draft' } });
    const draft = cached();
    expect(await sync.remove(7)).toBe(false);
    expect(cached()).toEqual(draft);
    expect(await sync.remove(7)).toBe(false);
    expect(cached()).toEqual(draft);
    expect(await sync.remove(8)).toBe(true);
    expect(cached()).toEqual(draft);
    expect(sync.linksPending()).toBe(true);
    await sync.flush();
    expect(engine.read(7).state).toEqual(draft.state);
    expect(engine.create).not.toHaveBeenCalled();
  });

  it('creates only the blank default when the last layout was deleted', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty({ ...linkedLayout, dock: { editorText: 'old' } });
    expect(await sync.remove(7)).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(engine.create).toHaveBeenCalledExactlyOnceWith({ name: 'Unnamed', state: { v: 2 } });
    expect(engine.update).not.toHaveBeenCalled();
    expect(cached()).toEqual({
      layoutId: 1,
      name: 'Unnamed',
      version: 1,
      state: { v: 2 },
      dirty: false,
    });
  });

  it('keeps fresh typing during the replacement read separate from the surviving layout', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const replacement = new Subject<unknown>();
    const active = vi.fn().mockReturnValueOnce(engine.active()).mockReturnValue(replacement);
    const { sync } = make({ ...engine, active }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    const removing = sync.remove(7);
    await vi.advanceTimersByTimeAsync(1);
    const edited = { ...linkedLayout, dock: { editorText: 'typed after deletion' } };
    sync.markDirty(edited);
    engine.active().subscribe((reply) => replacement.next(reply));
    expect(await removing).toBe(true);
    expect(cached()).toMatchObject({ layoutId: null, state: edited, dirty: true });
    await sync.flush();
    expect(engine.create).toHaveBeenCalledExactlyOnceWith({
      name: 'Unnamed',
      state: edited,
      activate: true,
    });
    expect(engine.update).not.toHaveBeenCalled();
    expect(engine.read(8).state).toEqual(S('USDJPY'));
  });

  it('keeps the legacy cache during replacement with readability off', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const replacement = new Subject<unknown>();
    const active = vi.fn().mockReturnValueOnce(engine.active()).mockReturnValue(replacement);
    const { sync } = make({ ...engine, active }, false);
    await sync.load();
    const removing = sync.remove(7);
    await vi.advanceTimersByTimeAsync(1);
    expect(cached().layoutId).toBe(7);
    expect(sync.active().id).toBe(7);
    engine.active().subscribe((reply) => replacement.next(reply));
    expect(await removing).toBe(true);
    expect(cached().layoutId).toBe(8);
  });

  it('ignores a deleted save after the replacement has opened', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const saved = new Subject<unknown>();
    const { sync } = make({ ...engine, update: () => saved }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty({ ...linkedLayout, symbol: 'GBPUSD' });
    const saving = sync.flush();
    expect(await sync.remove(7)).toBe(true);
    expect(sync.active().id).toBe(8);
    engine.update(7, { expectedVersion: 3 }).subscribe((reply) => saved.next(reply));
    await saving;
    expect(engine.create).not.toHaveBeenCalled();
    expect(cached()).toMatchObject({ layoutId: 8, state: S('USDJPY'), dirty: false });
  });

  it('retains display and links through activation revisions and saves against the current version', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const { sync, api } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    const mine = { ...linkEdit, display: { fit: 'all' as const } };
    sync.markDirty(mine);
    await sync.switchTo(8);
    await sync.switchTo(7);
    const version = engine.read(7).version;
    expect(version).toBeGreaterThan(3);
    expect(sync.conflict()).toBeNull();
    expect(sync.active().version).toBe(version);
    expect(sync.incoming()?.state).toMatchObject(mine);
    await vi.advanceTimersByTimeAsync(2500);
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(engine.update).not.toHaveBeenCalled();
    await sync.saveLayoutWithLinks();
    expect(engine.update).toHaveBeenCalledExactlyOnceWith(7, {
      expectedVersion: version,
      state: {
        ...mine,
        overlays: {},
        sync: { ...mine.sync, interval: false, symbol: false, time: true },
      },
    });
    expect(sync.linksPending()).toBe(false);
  });

  it('advances only the revision on a focus refresh with unchanged content', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    engine.activate(8);
    engine.activate(7);
    await sync.refreshIfNewer();
    expect(sync.conflict()).toBeNull();
    expect(sync.incoming()).toBeNull();
    expect(sync.linksPending()).toBe(true);
    expect(cached()).toMatchObject({ layoutId: 7, version: 5, state: linkEdit, dirty: false });
    await vi.advanceTimersByTimeAsync(3000);
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('rebases staged links on the confirmed display without reviving a stale editor', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    engine.activate(8);
    engine.change(7, { state: { ...linkedLayout, dock: { editorText: 'remote only' } } });
    engine.activate(7);
    await sync.refreshIfNewer();
    expect(sync.conflict()).toBeNull();
    expect(sync.incoming()?.state).toMatchObject({
      ...linkEdit,
      dock: { editorText: 'remote only' },
    });
    expect(sync.linksPending()).toBe(true);
    expect(sync.active().version).toBe(engine.read(7).version);
    expect(engine.update).not.toHaveBeenCalled();
  });

  it('still asks about changed remote links after activation and another reload', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, S('USDJPY')));
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    await sync.switchTo(8);
    engine.change(7, { state: { ...linkedLayout, link: 3 } });
    await sync.switchTo(7);
    expect(sync.conflict()?.theirs.link).toBe(3);
    const next = make(engine, true).sync;
    await next.load();
    expect(next.conflict()?.mine.link).toBe(2);
    expect(next.conflict()?.theirs.link).toBe(3);
    expect(engine.update).not.toHaveBeenCalled();
  });

  it.each(['mine', 'theirs', 'both'] as const)(
    'recovers a failed save with a Pine buffer and link edits for review on reload, choosing %s',
    async (choice) => {
      const local = {
        ...linkEdit,
        dock: { editorText: 'my draft' },
        panel: { watchlistOpen: true },
      };
      const mine = { ...local, panel: { ...local.panel, width: 356 } };
      const theirs = { ...linkedLayout, dock: { editorText: 'other draft' } };
      let current = layout(7, 3, linkedLayout);
      const update = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValue(ok(layout(7, 5, local)));
      const create = vi.fn(() => ok(layout(9, 1, local)));
      const { sync, api } = make({ active: () => ok(current), update, create }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(linkEdit);
      sync.markDirty(mine);
      await sync.flush();
      expect(sync.status()).toBe('offline');
      expect(cached()).toMatchObject({ dirty: true, version: 3, stagedDisplay: true, state: mine });

      current = layout(7, 4, theirs);
      await sync.load();
      expect(sync.initialState).toEqual(mine);
      expect(sync.conflict()).toMatchObject({ mine, theirs, theirsVersion: 4 });
      expect(sync.active().version).toBe(3);
      expect(sync.statusText()).toBe('Not saved');
      sync.rebase(mine);
      await vi.advanceTimersByTimeAsync(6000);
      await sync.flush();
      window.dispatchEvent(new Event('pagehide'));
      expect(api.sendOnUnload).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledOnce();
      expect(create).not.toHaveBeenCalled();
      expect(cached()).toMatchObject({ dirty: true, state: mine });

      expect(await sync.resolveConflict(choice)).toBe(true);
      expect(sync.conflict()).toBeNull();
      expect(sync.statusText()).toBe('Saved');
      expect(sync.linksPending()).toBe(false);
      expect(update).toHaveBeenCalledTimes(choice === 'mine' ? 2 : 1);
      expect(create).toHaveBeenCalledTimes(choice === 'both' ? 1 : 0);
      if (choice === 'mine') {
        expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 4, state: local });
        expect(listVersions(7)[0]).toMatchObject({
          reason: 'conflict-theirs',
          version: 4,
          state: theirs,
        });
      } else if (choice === 'theirs') {
        expect(sync.incoming()?.state).toEqual({ ...theirs, panel: { width: 356 } });
        expect(listVersions(7)[0]).toMatchObject({ reason: 'conflict-mine', version: 3 });
        expect(listVersions(7)[0].state).toEqual(local);
      } else {
        expect(create).toHaveBeenCalledWith({
          name: 'Unnamed (this device)',
          state: local,
          activate: true,
        });
        expect(sync.active().id).toBe(9);
        expect(sync.incoming()?.state).toEqual(mine);
      }
    },
  );

  it('recognises an acknowledged keepalive despite reordered keys and device-only sizes', async () => {
    const state = { ...linkEdit, panel: { width: 405, watchlistOpen: false } };
    appStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({
        layoutId: 7,
        name: 'Main',
        version: 3,
        state,
        dirty: true,
      }),
    );
    const saved = {
      panel: { watchlistOpen: false },
      ...linkEdit,
      sync: { drawings: true, crosshair: false },
    };
    const update = vi.fn();
    const { sync, api } = make({ active: () => ok(layout(7, 4, saved)), update }, true);
    await sync.load();
    expect(sync.conflict()).toBeNull();
    expect(sync.statusText()).toBe('Saved');
    expect(cached()).toMatchObject({ version: 4, dirty: false, state: saved });
    await sync.flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'reopens an offline Pine draft without assigning it to the active saved chart, enabled %s',
    async (enabled) => {
      const { sync: first } = make(
        {
          active: () => throwError(() => new Error('offline')),
          create: () => of({ status: false, data: null, responseCode: '-11', message: 'Refused' }),
        },
        true,
      );
      await first.load();
      first.rebase(linkedLayout);
      first.markDirty(linkEdit);
      const draft = { ...linkEdit, dock: { editorText: 'my first draft' } };
      first.markDirty(draft);
      await first.flush();
      expect(cached()).toMatchObject({ layoutId: null, dirty: true, state: draft });

      const saved = { ...linkEdit, dock: { editorText: 'other device' } };
      const engine = layoutEngine(layout(8, 1, saved));
      const { sync } = make(engine, enabled);
      await sync.load();
      expect(sync.conflict()).toBeNull();
      if (!enabled) {
        expect(sync.initialState).toEqual(saved);
        expect(sync.active().id).toBe(8);
        expect(sync.statusText()).toBe('Saved');
        await sync.flush();
        expect(engine.create).not.toHaveBeenCalled();
        expect(engine.update).not.toHaveBeenCalled();
        return;
      }
      expect(sync.initialState).toEqual(draft);
      expect(sync.active().id).toBeNull();
      expect(sync.statusText()).toBe('Not saved');
      expect(sync.linksPending()).toBe(true);
      sync.rebase(draft);
      const displayed = { ...draft, display: { fit: 'all' as const } };
      sync.markDirty(displayed);
      await sync.refreshIfNewer();
      await vi.advanceTimersByTimeAsync(6000);
      expect(engine.create).not.toHaveBeenCalled();
      expect(engine.update).not.toHaveBeenCalled();
      expect(cached()).toMatchObject({ layoutId: null, dirty: true, state: displayed });

      await sync.saveLayoutWithLinks();
      expect(engine.create).toHaveBeenCalledExactlyOnceWith({
        name: 'Unnamed',
        state: displayed,
        activate: true,
      });
      expect(engine.update).not.toHaveBeenCalled();
      expect(engine.read(8).state).toEqual(saved);
      expect(cached()).toMatchObject({ layoutId: 9, dirty: false, state: displayed });
    },
  );

  it.each(['Unnamed', 'Different name'])(
    'recognises a lost first-save reply only for the same shared content and name (%s)',
    async (name) => {
      const draft = {
        ...linkEdit,
        dock: { editorText: 'draft' },
        panel: { width: 312, watchlistOpen: true },
      };
      appStorage.setItem(
        WORKSPACE_CACHE_KEY,
        JSON.stringify({
          layoutId: null,
          name: 'Unnamed',
          version: 0,
          dirty: true,
          state: draft,
        }),
      );
      const state = { panel: { watchlistOpen: true }, dock: draft.dock, ...linkEdit };
      const engine = layoutEngine(layout(8, 1, state, name));
      const { sync } = make(engine, true);
      await sync.load();
      const confirmed = name === 'Unnamed';
      expect(sync.active().id).toBe(confirmed ? 8 : null);
      expect(sync.initialState).toEqual(draft);
      expect(cached()).toMatchObject({ dirty: !confirmed, state: draft });
      expect(sync.statusText()).toBe(confirmed ? 'Saved' : 'Not saved');
      if (confirmed) await sync.flush();
      await vi.advanceTimersByTimeAsync(6000);
      expect(engine.create).not.toHaveBeenCalled();
      expect(engine.update).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    'never applies a dirty cache to a different layout or opens a cross-layout conflict, enabled %s',
    async (enabled) => {
      appStorage.setItem(
        WORKSPACE_CACHE_KEY,
        JSON.stringify({
          layoutId: 7,
          name: 'Main',
          version: 3,
          state: linkEdit,
          dirty: true,
        }),
      );
      const update = vi.fn();
      const { sync } = make({ active: () => ok(layout(8, 4, linkedLayout)), update }, enabled);
      await sync.load();
      expect(sync.initialState).toEqual(linkedLayout);
      expect(sync.active().id).toBe(8);
      expect(sync.conflict()).toBeNull();
      await sync.flush();
      expect(update).not.toHaveBeenCalled();
    },
  );

  it.each(['switchTo', 'newLayout', 'duplicate', 'rename'] as const)(
    'stops %s when the workspace save is refused and allows a switch after a successful retry',
    async (action) => {
      const mine = { ...linkedLayout, dock: { editorText: 'local draft' } };
      const update = vi
        .fn()
        .mockReturnValueOnce(
          of({ status: false, data: null, responseCode: '-11', message: 'Save refused' }),
        )
        .mockReturnValue(ok(layout(7, 4, mine)));
      const other = layout(8, 1, S('USDJPY'));
      const activate = vi.fn(() => ok(other));
      const create = vi.fn(() => ok(other));
      const duplicate = vi.fn(() => ok(other));
      const { sync } = make(
        {
          active: () => ok(layout(7, 3, linkedLayout)),
          activate,
          create,
          duplicate,
          update,
        },
        true,
      );
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(mine);
      const command = action === 'switchTo' ? sync.switchTo(8) : sync[action]('London');
      expect(await command).toBe(false);
      expect(update).toHaveBeenCalledExactlyOnceWith(7, { expectedVersion: 3, state: mine });
      expect(activate).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
      expect(duplicate).not.toHaveBeenCalled();
      expect(sync.statusText()).toBe('Not saved');
      expect(sync.lastError()).toBe('Save refused');
      expect(sync.active()).toMatchObject({ id: 7, version: 3 });
      expect(sync.incoming()).toBeNull();
      expect(cached()).toMatchObject({ layoutId: 7, version: 3, state: mine, dirty: true });

      expect(await sync.switchTo(8)).toBe(true);
      expect(update).toHaveBeenCalledTimes(2);
      expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 3, state: mine });
      expect(activate).toHaveBeenCalledExactlyOnceWith(8);
      expect(sync.active().id).toBe(8);
    },
  );

  it('holds a switch when the editor changes while its first save is in flight', async () => {
    const reply = new Subject<unknown>();
    const first = { ...linkedLayout, dock: { editorText: 'first' } };
    const latest = { ...linkedLayout, dock: { editorText: 'second' } };
    const update = vi
      .fn()
      .mockReturnValueOnce(reply)
      .mockReturnValue(ok(layout(7, 5, latest)));
    const activate = vi.fn(() => ok(layout(8, 1, S('USDJPY'))));
    const { sync } = make({ active: () => ok(layout(7, 3, linkedLayout)), update, activate }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(first);
    const switching = sync.switchTo(8);
    sync.markDirty(latest);
    reply.next({ status: true, data: layout(7, 4, first) });
    expect(await switching).toBe(false);
    expect(activate).not.toHaveBeenCalled();
    expect(cached()).toMatchObject({ layoutId: 7, version: 4, state: latest, dirty: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 4, state: latest });
    expect(sync.active()).toMatchObject({ id: 7, version: 5 });
    expect(sync.statusText()).toBe('Saved');
  });

  it('keeps the legacy switch behaviour after a refusal when readability is off', async () => {
    const update = vi.fn(() => of({ status: false, data: null, responseCode: '-11' }));
    const activate = vi.fn(() => ok(layout(8, 1, S('USDJPY'))));
    const { sync } = make({ active: () => ok(layout(7, 3, S('EURUSD'))), update, activate }, false);
    await sync.load();
    sync.markDirty(S('GBPUSD'));
    expect(await sync.switchTo(8)).toBe(true);
    expect(update).toHaveBeenCalledOnce();
    expect(activate).toHaveBeenCalledExactlyOnceWith(8);
    expect(sync.active().id).toBe(8);
  });

  it('Save layout persists just a link edit with optimistic concurrency and no display or unload write', async () => {
    const update = vi.fn(() => ok(layout(7, 4, linkEdit)));
    const { sync, api } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    expect(sync.statusText()).toBe('Links unsaved');
    await vi.advanceTimersByTimeAsync(3000);
    await sync.flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(update).not.toHaveBeenCalled();
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    await sync.saveLayoutWithLinks();
    expect(update).toHaveBeenCalledExactlyOnceWith(7, {
      expectedVersion: 3,
      state: expect.objectContaining(linkEdit),
    });
    expect(sync.linksPending()).toBe(false);
    expect(sync.statusText()).toBe('Saved');
    expect(cached().stagedDisplay).toBeUndefined();
    await sync.saveLayoutWithLinks();
    expect(update).toHaveBeenCalledOnce();
  });

  it('shows the link conflict before a newer layout can replace local choices on focus', async () => {
    let current = layout(7, 3, linkedLayout);
    const update = vi.fn(() => ok(layout(7, 5, linkEdit)));
    const { sync } = make({ active: () => ok(current), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    current = layout(7, 4, { ...linkedLayout, link: 3 });
    await sync.refreshIfNewer();
    expect(sync.incoming()).toBeNull();
    expect(sync.conflict()).toMatchObject({
      mine: linkEdit,
      theirs: { link: 3 },
      theirsVersion: 4,
    });
    await sync.saveLayoutWithLinks();
    expect(update).not.toHaveBeenCalled();
    expect(await sync.resolveConflict('mine')).toBe(true);
    expect(update).toHaveBeenCalledExactlyOnceWith(7, {
      expectedVersion: 4,
      state: expect.objectContaining(linkEdit),
    });
    expect(sync.linksPending()).toBe(false);
  });

  it('cannot advance a pending link edit past another device’s save by renaming the layout', async () => {
    const other = layout(7, 4, { ...linkedLayout, link: 3, dock: { editorText: 'remote' } });
    const update = vi.fn((_id: number, body: { expectedVersion?: number }) =>
      body.expectedVersion === 3
        ? of({ status: false, responseCode: '-409', data: other })
        : ok({ ...other, version: 5, name: 'London' }),
    );
    const { sync, api } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    expect(await sync.rename('London')).toBe(false);
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { name: 'London', expectedVersion: 3 });
    expect(sync.active()).toEqual({ id: 7, version: 3, name: 'Unnamed' });
    expect(sync.conflict()).toMatchObject({
      mine: linkEdit,
      theirs: other.state,
      theirsVersion: 4,
    });
    await sync.saveLayoutWithLinks();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(await sync.resolveConflict('theirs')).toBe(true);
    expect(sync.incoming()?.state).toEqual(other.state);
    expect(listVersions(7)[0]).toMatchObject({ reason: 'conflict-mine', state: linkEdit });
    expect(update).toHaveBeenCalledOnce();
  });

  it('keeps the link draft through a successful rename until the explicit save', async () => {
    const update = vi
      .fn()
      .mockReturnValueOnce(ok(layout(7, 4, linkedLayout, 'London')))
      .mockReturnValueOnce(ok(layout(7, 5, linkEdit, 'London')));
    const { sync } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    expect(await sync.rename(' London ')).toBe(true);
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { name: 'London', expectedVersion: 3 });
    expect(sync.statusText()).toBe('Links unsaved');
    expect(cached()).toMatchObject({ name: 'London', version: 4, state: linkEdit });
    await sync.saveLayoutWithLinks();
    expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 4, state: linkEdit });
    expect(sync.statusText()).toBe('Saved');
  });

  it('copies pending links and future fields without writing the source or sharing device sizes', async () => {
    const panel = { sidePane: 'none' as const, width: 302 };
    const start = { ...linkedLayout, panel };
    const server = { ...start, v: 4, future: 'keep' };
    const engine = layoutEngine(layout(7, 3, server), layout(8, 1, S('USDJPY')));
    const copied = { ...linkEdit, v: 4, future: 'keep', panel: { sidePane: panel.sidePane } };
    const { create, duplicate, update } = engine;
    const { sync, api } = make(engine, true);
    await sync.load();
    sync.rebase(start);
    sync.markDirty({ ...linkEdit, panel });
    expect(create).not.toHaveBeenCalled();
    expect(await sync.duplicate(' London ')).toBe(true);
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: 'London',
      state: copied,
      activate: true,
    });
    expect(duplicate).not.toHaveBeenCalled();
    expect(sync.statusText()).toBe('Saved');
    expect(cached()).toMatchObject({
      layoutId: 9,
      version: 1,
      dirty: false,
      state: { ...copied, panel },
    });
    expect(cached().stagedDisplay).toBeUndefined();
    expect(await sync.switchTo(7)).toBe(true);
    expect(sync.incoming()?.state).toMatchObject({ ...copied, panel });
    expect(sync.statusText()).toBe('Links unsaved');
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps link changes made while a copy is in flight pending on the new layout', async () => {
    const answer = new Subject<unknown>();
    const latest = { ...linkEdit, link: 3 };
    const update = vi.fn(() => ok(layout(9, 2, latest)));
    const create = vi.fn(() => answer);
    const { sync } = make(
      {
        active: () => ok(layout(7, 3, linkedLayout)),
        get: () => ok(layout(7, 3, linkedLayout)),
        update,
        create,
        duplicate: () => ok(layout(9, 1, linkedLayout)),
      },
      true,
    );
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    const copying = sync.duplicate('Test');
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: 'Test',
      state: linkEdit,
      activate: true,
    });
    sync.markDirty(latest);
    answer.next({ status: true, data: layout(9, 1, linkEdit) });
    expect(await copying).toBe(true);
    expect(sync.statusText()).toBe('Links unsaved');
    expect(cached()).toMatchObject({ layoutId: 9, version: 1, stagedDisplay: true, state: latest });
    await vi.advanceTimersByTimeAsync(3000);
    expect(update).not.toHaveBeenCalled();
    await sync.saveLayoutWithLinks();
    expect(update).toHaveBeenCalledExactlyOnceWith(9, { expectedVersion: 1, state: latest });
    expect(sync.statusText()).toBe('Saved');
  });

  it('a late copy cannot attach the newly selected layout to the copy’s id', async () => {
    const answer = new Subject<unknown>();
    const list = vi.fn(() => ok([]));
    const { sync } = make(
      {
        active: () => ok(layout(7, 3, linkedLayout)),
        get: () => ok(layout(7, 3, linkedLayout)),
        activate: () => ok(layout(8, 4, S('USDJPY'))),
        list,
        create: () => answer,
        duplicate: () => answer,
      },
      true,
    );
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    const copying = sync.duplicate('Test');
    await vi.advanceTimersByTimeAsync(0);
    expect(await sync.switchTo(8)).toBe(true);
    list.mockClear();
    answer.next({ status: true, data: layout(9, 1, linkEdit) });
    expect(await copying).toBe(false);
    expect(list).toHaveBeenCalledOnce();
    expect(sync.active()).toMatchObject({ id: 8, version: 4 });
    expect(cached()).toMatchObject({ layoutId: 8, state: S('USDJPY') });
  });

  it('keeps both link drafts when the operator dismisses Keep both and switches before the reply', async () => {
    const answer = new Subject<unknown>();
    let current = layout(7, 3, linkedLayout);
    const list = vi.fn(() => ok([]));
    const update = vi.fn();
    const { sync } = make(
      {
        active: () => ok(current),
        activate: (id: number) => ok(id === 7 ? current : layout(8, 1, linkedLayout)),
        list,
        create: () => answer,
        update,
      },
      true,
    );
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    current = layout(7, 4, { ...linkedLayout, link: 3 });
    await sync.refreshIfNewer();
    const copying = sync.resolveConflict('both');
    expect(sync.copyingConflict()).toBe(true);
    sync.dismissConflict();
    expect(sync.copyingConflict()).toBe(false);
    expect(await sync.switchTo(8)).toBe(true);
    sync.rebase(linkedLayout);
    const later = { ...linkEdit, link: 3 };
    sync.markDirty(later);
    list.mockClear();
    answer.next({ status: true, data: layout(9, 1, linkEdit) });
    expect(await copying).toBe(false);
    expect(list).toHaveBeenCalledOnce();
    expect(sync.active().id).toBe(8);
    expect(sync.linksPending()).toBe(true);
    expect(cached()).toMatchObject({ layoutId: 8, state: later });
    expect(await sync.switchTo(7)).toBe(true);
    expect(sync.conflict()?.mine).toMatchObject(linkEdit);
    expect(update).not.toHaveBeenCalled();
  });

  it.each(['links', 'symbol'])(
    'Keep both preserves a later change to %s while confirming the earlier snapshot',
    async (field) => {
      const answer = new Subject<unknown>();
      let current = layout(7, 3, linkedLayout);
      const latest =
        field === 'links' ? { ...linkEdit, link: 3 } : { ...linkEdit, symbol: 'USDJPY' };
      const update = vi.fn(() => ok(layout(9, 2, latest)));
      const { sync, api } = make({ active: () => ok(current), create: () => answer, update }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(linkEdit);
      current = layout(7, 4, { ...linkedLayout, link: 3 });
      await sync.refreshIfNewer();
      expect(sync.conflict()?.theirs.link).toBe(3);
      const copying = sync.resolveConflict('both');
      sync.markDirty(latest);
      await vi.advanceTimersByTimeAsync(3000);
      expect(update).not.toHaveBeenCalled();
      answer.next({ status: true, data: layout(9, 1, linkEdit) });
      expect(await copying).toBe(true);
      expect(sync.conflict()).toBeNull();
      expect(sync.active().id).toBe(9);
      expect(cached()).toMatchObject({ layoutId: 9, version: 1, state: latest });
      await vi.advanceTimersByTimeAsync(3000);
      if (field === 'links') {
        expect(sync.statusText()).toBe('Links unsaved');
        await sync.flush();
        window.dispatchEvent(new Event('pagehide'));
        expect(api.sendOnUnload).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
        await sync.saveLayoutWithLinks();
      }
      expect(update).toHaveBeenCalledExactlyOnceWith(9, { expectedVersion: 1, state: latest });
      expect(sync.statusText()).toBe('Saved');
    },
  );

  it.each(['refresh', 'save'])(
    'preserves the newer schema when keeping local links after a conflict on %s',
    async (source) => {
      const newer = {
        ...linkedLayout,
        v: 4,
        futureLayout: { notes: ['other device'] },
        sync: { ...linkedLayout.sync, futureSync: 'keep' },
        charts: [{ ...linkedLayout.charts![0], futurePane: { mode: 5 } }],
      };
      let active = layout(7, 3, linkedLayout);
      const update = vi.fn(
        (_id: number, body: { expectedVersion: number; state: ChartWorkspaceState }) =>
          body.expectedVersion === 3
            ? of({ status: false, responseCode: '-409', data: active })
            : ok(layout(7, 5, null)),
      );
      const { sync } = make({ active: () => ok(active), update }, true);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty(linkEdit);
      active = layout(7, 4, newer);
      if (source === 'refresh') await sync.refreshIfNewer();
      else await sync.saveLayoutWithLinks();
      expect(sync.conflict()?.theirsVersion).toBe(4);
      expect(await sync.resolveConflict('mine')).toBe(true);
      const merged = {
        ...newer,
        link: linkEdit.link,
        sync: { ...newer.sync, ...linkEdit.sync },
        charts: [{ ...newer.charts[0], link: 2 }],
      };
      expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 4, state: merged });
      expect(cached()).toMatchObject({ version: 5, dirty: false, state: merged });
      expect(listVersions(7)[0].state).toEqual(newer);
      expect(sync.linksPending()).toBe(false);
    },
  );

  it('retires the draft when a second device saves the same links first', async () => {
    let current = layout(7, 3, linkedLayout);
    const update = vi.fn();
    const { sync } = make({ active: () => ok(current), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    current = layout(7, 4, { ...linkEdit, dock: { editorText: 'elsewhere' } });
    await sync.refreshIfNewer();
    expect(sync.linksPending()).toBe(false);
    expect(sync.conflict()).toBeNull();
    expect(sync.incoming()?.state?.dock?.editorText).toBe('elsewhere');
    current = layout(7, 5, linkedLayout);
    await sync.load();
    expect(sync.initialState).toEqual(linkedLayout);
    expect(sync.conflict()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps unlinked charts out of a group added elsewhere when saving a local sync switch', async () => {
    const base: ChartWorkspaceState = {
      v: 3,
      symbol: 'EURUSD',
      charts: [{ symbol: 'GBPUSD', resolution: '15' }],
      sync: { crosshair: true, drawings: false },
    };
    const mine = { ...base, sync: { ...base.sync, drawings: true } };
    const theirs = {
      ...base,
      v: 4,
      link: 3,
      sync: { ...base.sync, futureSync: 'keep' },
      charts: [{ ...base.charts![0], link: 3, futurePane: 19 }],
    };
    let active = layout(7, 3, base);
    const update = vi.fn(() => ok(layout(7, 5, null)));
    const { sync } = make({ active: () => ok(active), update }, true);
    await sync.load();
    sync.rebase(base);
    sync.markDirty(mine);
    active = layout(7, 4, theirs);
    await sync.refreshIfNewer();
    expect(sync.conflict()?.mine).toEqual(mine);
    expect(update).not.toHaveBeenCalled();
    expect(await sync.resolveConflict('mine')).toBe(true);
    const kept = {
      ...mine,
      v: 4,
      sync: { ...mine.sync, futureSync: 'keep' },
      charts: [{ ...mine.charts![0], futurePane: 19 }],
    };
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { expectedVersion: 4, state: kept });
    expect(cached().state).toEqual(kept);
    expect(sync.linksPending()).toBe(false);
    expect(listVersions(7)[0].state).toEqual(theirs);
    expect(theirs.link).toBe(3);
    expect(theirs.charts[0].link).toBe(3);
  });

  it('keeps No link after reopening an unsaved unlink against a newer layout', async () => {
    let active = layout(7, 3, linkedLayout);
    const update = vi.fn(() => ok(layout(7, 5, null)));
    const api = { active: () => ok(active), update };
    const { sync } = make(api, true);
    await sync.load();
    sync.rebase(linkedLayout);
    // captureState and panelStates omit the group key on unlinked charts.
    const { link: _main, ...base } = linkedLayout;
    const mine = { ...base, charts: [{ symbol: 'GBPUSD', resolution: '15' }] };
    sync.markDirty(mine);
    expect(sync.linksPending()).toBe(true);
    active = layout(7, 4, linkEdit);
    const reopened = make(api, true).sync;
    await reopened.load();
    expect(reopened.conflict()?.mine).toMatchObject({ link: 0, charts: [{ link: 0 }] });
    reopened.rebase(mine);
    expect(update).not.toHaveBeenCalled();
    expect(await reopened.resolveConflict('mine')).toBe(true);
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { expectedVersion: 4, state: mine });
    expect(cached().state).toEqual(mine);
    expect(listVersions(7)[0].state).toEqual(linkEdit);
  });

  it('reopens an older link draft for review without reviving old scripts or changing a different panel', async () => {
    const update = vi.fn();
    const { sync } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty({ ...linkEdit, display: { fit: 'all' } });
    const server = {
      ...linkedLayout,
      charts: [{ symbol: 'USDJPY', resolution: '15', link: 3 }],
      dock: { editorText: 'newer draft' },
    };
    appStorage.removeItem(WORKSPACE_CACHE_KEY);
    const remote = { active: () => ok(layout(7, 4, server)), update };
    const reopened = make(remote, true).sync;
    await reopened.load();
    expect(reopened.conflict()).toMatchObject({
      mine: { ...server, link: 2, sync: linkEdit.sync },
      theirsVersion: 4,
    });
    expect(await reopened.resolveConflict('theirs')).toBe(true);
    expect(reopened.incoming()?.state).toMatchObject(server);
    expect(reopened.linksPending()).toBe(false);
    await reopened.load();
    expect(reopened.conflict()).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps a later link change pending across a save acknowledgement and clears it on undo', async () => {
    const answer = new Subject<unknown>();
    const update = vi.fn(() => answer);
    const { sync } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    const saving = sync.saveLayoutWithLinks();
    sync.markDirty({ ...linkEdit, link: 3 });
    answer.next({ status: true, data: layout(7, 4, linkEdit) });
    await saving;
    expect(sync.linksPending()).toBe(true);
    sync.markDirty(linkEdit);
    expect(sync.linksPending()).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(update).toHaveBeenCalledOnce();
  });

  it('pauses retries and preserves the latest link draft while a save conflict awaits a choice', async () => {
    const answer = new Subject<unknown>();
    const update = vi
      .fn()
      .mockReturnValueOnce(answer)
      .mockReturnValue(ok(layout(7, 5, null)));
    const activate = vi.fn();
    const { sync, api } = make(
      {
        active: () => ok(layout(7, 3, linkedLayout)),
        update,
        activate,
      },
      true,
    );
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    const saving = sync.saveLayoutWithLinks();
    const latest = { ...linkEdit, link: 3 };
    sync.markDirty(latest);
    // A real change is required. Activation alone now permits a safe retry.
    answer.next({
      status: false,
      responseCode: '-409',
      data: layout(7, 4, linkedLayout, 'Renamed elsewhere'),
    });
    await saving;
    expect(sync.conflict()?.mine).toEqual(latest);
    await sync.flush();
    expect(await sync.switchTo(8)).toBe(false);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(activate).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledOnce();
    expect(sync.status()).toBe('error');
    expect(await sync.resolveConflict('theirs')).toBe(true);
    expect(listVersions(7)[0]).toMatchObject({ reason: 'conflict-mine', state: latest });
    expect(sync.incoming()?.state).toEqual(linkedLayout);
    expect(update).toHaveBeenCalledOnce();
  });

  it('keeps the link draft with its own layout across a switch and resolves a save race with a copy', async () => {
    const engine = layoutEngine(layout(7, 3, linkedLayout), layout(8, 1, linkedLayout));
    const { update, create } = engine;
    const { sync } = make(engine, true);
    await sync.load();
    sync.rebase(linkedLayout);
    sync.markDirty(linkEdit);
    expect(await sync.switchTo(8)).toBe(true);
    expect(sync.linksPending()).toBe(false);
    expect(await sync.switchTo(7)).toBe(true);
    expect(sync.linksPending()).toBe(true);
    expect(sync.incoming()?.state).toMatchObject(linkEdit);
    expect(update).not.toHaveBeenCalled();
    engine.change(7, { name: 'Renamed elsewhere' });
    await sync.saveLayoutWithLinks();
    expect(sync.conflict()?.mine).toMatchObject(linkEdit);
    expect(await sync.resolveConflict('both')).toBe(true);
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        state: expect.objectContaining({ link: 2, charts: linkEdit.charts }),
        activate: true,
      }),
    );
    expect(sync.linksPending()).toBe(false);
    expect(sync.active().id).toBe(9);
    expect(await sync.switchTo(7)).toBe(true);
    expect(sync.linksPending()).toBe(false);
    expect(sync.incoming()?.state).toEqual(linkedLayout);
    expect(update).toHaveBeenCalledOnce();
  });

  it('does not offer a link save for other display changes or with readability disabled', async () => {
    for (const enabled of [true, false]) {
      const update = vi.fn();
      const { sync } = make({ active: () => ok(layout(7, 3, linkedLayout)), update }, enabled);
      await sync.load();
      sync.rebase(linkedLayout);
      sync.markDirty({ ...linkedLayout, display: { fit: 'all' } });
      expect(sync.linksPending()).toBe(false);
      await sync.saveLayoutWithLinks();
      expect(update).not.toHaveBeenCalled();
    }
  });

  it('stages v3 display edits locally without a debounce or unload write, then includes them on an ordinary edit', async () => {
    const update = vi.fn(() => ok(layout(7, 4, null)));
    const remote = { active: () => ok(layout(7, 3, future)), update };
    const { sync, api } = make(remote);
    await sync.load();
    const start = { ...capture, v: 3, display: { fit: 'orders' as const } };
    sync.rebase(start);
    const edited = {
      ...start,
      display: { fit: 'all' as const, strategyFilter: { ids: [1208] } },
      overlays: { showPositions: true, tradeLinesFit: true, paperStrategies: [1208] },
    };
    sync.markDirty(edited);
    await vi.advanceTimersByTimeAsync(3000);
    await sync.flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(update).not.toHaveBeenCalled();
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    expect(cached()).toMatchObject({
      dirty: false,
      stagedDisplay: true,
      state: { v: 4, display: edited.display },
    });
    const reopened = make(remote).sync;
    await reopened.load();
    expect(reopened.initialState?.display).toMatchObject(edited.display);
    reopened.rebase(edited);
    await reopened.flush();
    expect(update).not.toHaveBeenCalled();
    reopened.markDirty({ ...edited, symbol: 'GBPUSD' });
    await reopened.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      7,
      expect.objectContaining({
        expectedVersion: 3,
        state: expect.objectContaining({
          v: 4,
          symbol: 'GBPUSD',
          display: { ...edited.display, custom: future.display.custom },
        }),
      }),
    );
    expect(cached().stagedDisplay).toBeUndefined();
  });

  it('restores only staged display fields by layout and revision after switching or reopening', async () => {
    const update = vi.fn();
    const one = layout(7, 3, future);
    const two = layout(8, 1, { v: 2, symbol: 'XAUUSD' });
    const remote = {
      active: () => ok(one),
      update,
      activate: (id: number) => ok(id === 7 ? one : two),
    };
    const { sync } = make(remote);
    await sync.load();
    const start = { ...capture, v: 3, display: { fit: 'orders' as const } };
    const edited = {
      ...start,
      display: {
        fit: 'all' as const,
        density: { paper: 'compact' as const },
        strategyFilter: { ids: [1208] },
      },
      overlays: { showPositions: true, paperStrategies: [1208], tradeLinesFit: true },
    };
    sync.rebase(start);
    sync.markDirty(edited);
    await sync.switchTo(8);
    expect(sync.incoming()?.state).toEqual(two.state);
    const gold = { v: 3, symbol: 'XAUUSD' };
    sync.rebase(gold);
    sync.markDirty({ ...gold, display: { fade: { on: false } } });
    const reopened = make(remote).sync;
    await reopened.load();
    expect(reopened.initialState).toMatchObject({
      ...future,
      display: { ...edited.display, custom: future.display.custom },
      overlays: { ...edited.overlays, futureOverlay: future.overlays.futureOverlay },
    });
    await sync.switchTo(7);
    expect(sync.incoming()?.state).toEqual(reopened.initialState);
    await sync.switchTo(8);
    expect(sync.incoming()?.state).toMatchObject({ ...gold, display: { fade: { on: false } } });
    one.version++;
    await sync.switchTo(7);
    expect(sync.incoming()?.state).toEqual(future);
    await vi.advanceTimersByTimeAsync(4000);
    expect(update).not.toHaveBeenCalled();
  });

  it('forgets cleared mirrors, removed layouts and broken staged data', async () => {
    const state = {
      v: 3,
      symbol: 'EURUSD',
      display: { strategyFilter: { ids: [1208] } },
      overlays: { paperStrategies: [1208], showPositions: true },
    };
    const one = layout(7, 1, state);
    const two = layout(8, 1, { v: 2 });
    const { sync } = make({
      active: () => ok(one),
      remove: () => ok(true),
      activate: (id: number) => ok(id === 7 ? one : two),
    });
    await sync.load();
    sync.rebase(state);
    sync.markDirty({
      ...state,
      display: { strategyFilter: { ids: [] } },
      overlays: { showPositions: true },
    });
    await sync.switchTo(8);
    await sync.switchTo(7);
    expect(sync.incoming()?.state?.overlays?.paperStrategies).toBeUndefined();
    expect(sync.incoming()?.state?.display?.strategyFilter?.ids).toEqual([]);
    await sync.switchTo(8);
    await sync.remove(7);
    await sync.switchTo(7);
    expect(sync.incoming()?.state).toEqual(state);
    await sync.switchTo(8);
    appStorage.setItem('lascodia.chart.stagedDisplay.v1.7', 'broken');
    await sync.switchTo(7);
    expect(sync.incoming()?.state).toEqual(state);
  });

  it('does not start a follow-up PUT for a display gesture during an ordinary save', async () => {
    const pending = new Subject<unknown>();
    const update = vi.fn(() => pending);
    const { sync } = make({ active: () => ok(layout(7, 3, future)), update });
    await sync.load();
    const start = { ...capture, v: 3 };
    sync.rebase(start);
    sync.markDirty({ ...start, symbol: 'GBPUSD' });
    const saving = sync.flush();
    sync.markDirty({ ...start, symbol: 'GBPUSD', display: { fade: { on: false } } });
    pending.next({ status: true, data: layout(7, 4, null) });
    await saving;
    await vi.advanceTimersByTimeAsync(3000);
    expect(update).toHaveBeenCalledTimes(1);
    expect(cached()).toMatchObject({ dirty: false, version: 4, stagedDisplay: true });
    const newer = make({ active: () => ok(layout(7, 5, future)) }).sync;
    await newer.load();
    expect(newer.initialState?.display).toEqual(future.display);
  });

  it('keeps newer settings through baseline, cache, unload, save and offline reopen', async () => {
    const update = vi.fn(() => ok(layout(7, 3, null)));
    const { sync, api } = make({ active: () => ok(layout(7, 2, future)), update });
    await sync.load();
    expect(sync.initialState).toEqual(future);
    sync.rebase(capture);
    sync.markDirty(capture);
    await sync.flush();
    expect(update).not.toHaveBeenCalled();
    expect(cached().state).toEqual(future);
    sync.markDirty({ ...capture, symbol: 'USDJPY', panel: { width: 400, watchlistOpen: true } });
    const expected = { ...future, symbol: 'USDJPY', panel: { watchlistOpen: true } };
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).toHaveBeenCalledWith('/chart/layouts/7', 'PUT', {
      state: expected,
      expectedVersion: 2,
    });
    await sync.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { state: expected, expectedVersion: 2 });
    const offline = make({ active: () => throwError(() => new Error('offline')) }).sync;
    await offline.load();
    expect(offline.initialState).toEqual({
      ...expected,
      panel: { width: 400, watchlistOpen: true },
    });
  });

  it('reapplies a v2-only offline edit without losing the server extensions before page rebase', async () => {
    appStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({
        layoutId: 7,
        name: 'London',
        version: 2,
        state: { ...capture, symbol: 'GBPUSD' },
        dirty: true,
      }),
    );
    const update = vi.fn(() => ok(layout(7, 3, null)));
    const { sync } = make({ active: () => ok(layout(7, 2, future)), update });
    await sync.load();
    const expected = { ...future, symbol: 'GBPUSD' };
    expect(sync.initialState).toEqual(expected);
    await sync.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { state: expected, expectedVersion: 2 });
    expect(cached()).toMatchObject({ dirty: false, version: 3, state: expected });
  });

  it('does not carry a previous layout’s extensions into a fresh R0 layout', async () => {
    const create = vi.fn(() => ok(layout(8, 1, { v: 2 })));
    const update = vi.fn(() => ok(layout(8, 2, null)));
    const { sync } = make({ active: () => ok(layout(7, 2, future)), create, update });
    await sync.load();
    sync.rebase(capture);
    await sync.newLayout('Empty');
    expect(create).toHaveBeenCalledExactlyOnceWith({ name: 'Empty', state: { v: 2 } });
    sync.rebase(capture);
    const edited = { ...capture, symbol: 'AUDUSD' };
    sync.markDirty(edited);
    await sync.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(8, { expectedVersion: 1, state: edited });
    expect(cached().state).toEqual(edited);
  });

  it('retains fields from a newer writer on a conflict while applying the local edit', async () => {
    const update = vi
      .fn()
      .mockReturnValueOnce(of({ status: false, responseCode: '-409', data: layout(7, 4, future) }))
      .mockReturnValueOnce(ok(layout(7, 5, null)));
    const { sync } = make({ active: () => ok(layout(7, 1, capture)), update });
    await sync.load();
    sync.rebase(capture);
    sync.markDirty({ ...capture, symbol: 'GBPUSD' });
    await sync.flush();
    const state = { ...future, symbol: 'GBPUSD' };
    expect(update).toHaveBeenLastCalledWith(7, { expectedVersion: 4, state });
    expect(cached()).toMatchObject({ dirty: false, version: 5, state });
  });

  it.each(['rename', 'duplicate'] as const)(
    'keeps newer fields returned by %s before the next edit',
    async (action) => {
      const id = action === 'rename' ? 7 : 8;
      const changed = layout(id, 4, future, 'London');
      const duplicate = vi.fn(() => ok(changed));
      const update = vi.fn((_id: number, body: { name?: string }) =>
        ok(body.name ? changed : layout(id, 5, null, 'London')),
      );
      const { sync } = make({
        active: () => ok(layout(7, 2, capture)),
        duplicate,
        update,
      });
      await sync.load();
      sync.rebase(capture);
      expect(await sync[action]('London')).toBe(true);
      if (action === 'rename')
        expect(update).toHaveBeenCalledExactlyOnceWith(7, { name: 'London' });
      else expect(duplicate).toHaveBeenCalledExactlyOnceWith(7, 'London');
      expect(cached()).toMatchObject({ layoutId: id, version: 4, state: future });
      sync.markDirty({ ...capture, symbol: 'USDJPY' });
      await sync.flush();
      expect(update).toHaveBeenLastCalledWith(id, {
        expectedVersion: 4,
        state: { ...future, symbol: 'USDJPY' },
      });
    },
  );

  it('first load uploads this browser’s legacy layouts once and clears them', async () => {
    localStorage.setItem(
      LEGACY_LAYOUTS_KEY,
      JSON.stringify({
        layouts: [
          { id: 'a', name: 'Daily', symbol: 'USDJPY', resolution: 'D', indicators: [] },
          { id: 'b', name: 'Scalp', symbol: 'EURUSD', resolution: '1', indicators: [] },
        ],
        templates: [],
      }),
    );
    localStorage.setItem(LEGACY_LAST_KEY, 'b');
    let id = 10;
    const create = vi.fn((b: { name: string; state: ChartWorkspaceState; activate?: boolean }) =>
      ok(layout(id++, 1, b.state, b.name)),
    );
    const { sync } = make({ create });
    await sync.load();
    expect(create.mock.calls.map((c) => [c[0].name, c[0].activate])).toEqual([
      ['Scalp', true],
      ['Daily', false],
    ]);
    expect(sync.initialState?.symbol).toBe('EURUSD');
    expect(sync.active().name).toBe('Scalp');
    expect(localStorage.getItem(LEGACY_LAYOUTS_KEY)).toBeNull();
  });

  it('offline: opens with the cached copy and says so', async () => {
    localStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({ layoutId: 7, name: 'X', version: 2, state: S('AUDUSD'), dirty: false }),
    );
    const { sync } = make({ active: () => throwError(() => new Error('down')) });
    await sync.load();
    expect(sync.initialState).toEqual(S('AUDUSD'));
    expect(sync.status()).toBe('offline');
  });

  it('uploads an edit a closed tab never got confirmed, if nobody saved since', async () => {
    localStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({ layoutId: 7, name: 'X', version: 3, state: S('NZDUSD'), dirty: true }),
    );
    const update = vi.fn(() => ok(layout(7, 4, null)));
    const { sync } = make({ active: () => ok(layout(7, 3, S('EURUSD'))), update });
    await sync.load();
    expect(sync.initialState).toEqual(S('NZDUSD'));
    await vi.advanceTimersByTimeAsync(10);
    expect(update).toHaveBeenCalledWith(7, { state: S('NZDUSD'), expectedVersion: 3 });
  });

  it('a newer save elsewhere beats a stale unconfirmed cache', async () => {
    localStorage.setItem(
      WORKSPACE_CACHE_KEY,
      JSON.stringify({ layoutId: 7, name: 'X', version: 2, state: S('NZDUSD'), dirty: true }),
    );
    const update = vi.fn();
    const { sync } = make({ active: () => ok(layout(7, 5, S('EURUSD'))), update });
    await sync.load();
    expect(sync.initialState).toEqual(S('EURUSD'));
    expect(sync.conflict()).toBeNull();
    expect(listVersions(7)).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(update).not.toHaveBeenCalled();
  });

  it('debounces edits into one save, skips unchanged and rebased state', async () => {
    const update = vi.fn(
      (_id: number, b: { state: ChartWorkspaceState; expectedVersion: number }) =>
        ok(layout(7, b.expectedVersion + 1, null)),
    );
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update });
    await sync.load();
    sync.rebase(S('EURUSD'));
    sync.markDirty(S('EURUSD'));
    expect(sync.status()).toBe('saved');
    sync.markDirty(S('GBPUSD'));
    sync.markDirty(S('USDJPY'));
    expect(sync.status()).toBe('pending');
    await vi.advanceTimersByTimeAsync(1_600);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(7, { state: S('USDJPY'), expectedVersion: 1 });
    expect(sync.status()).toBe('saved');
    expect(sync.active().version).toBe(2);
    sync.markDirty(S('USDJPY'));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('a -409 re-sends a fresh edit on top of the newer version (last writer wins)', async () => {
    const update = vi
      .fn()
      .mockReturnValueOnce(
        of({ status: false, responseCode: '-409', message: 'x', data: layout(7, 4, S('OTHER')) }),
      )
      .mockReturnValueOnce(ok(layout(7, 5, null)));
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update });
    await sync.load();
    sync.markDirty(S('MINE'));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(update.mock.calls.map((c) => c[1].expectedVersion)).toEqual([1, 4]);
    expect(sync.active().version).toBe(5);
    expect(sync.status()).toBe('saved');
  });

  it('a network failure goes offline and retries', async () => {
    const update = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('net')))
      .mockReturnValueOnce(ok(layout(7, 2, null)));
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update });
    await sync.load();
    sync.markDirty(S('X'));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(sync.status()).toBe('offline');
    await vi.advanceTimersByTimeAsync(5_100);
    expect(update).toHaveBeenCalledTimes(2);
    expect(sync.status()).toBe('saved');
  });

  it('on focus adopts a newer server version, but never while an edit is unsaved', async () => {
    let server = layout(7, 1, S('EURUSD'));
    const { sync } = make({
      active: () => ok(server),
      update: vi.fn(() => ok(layout(7, 2, null))),
    });
    await sync.load();
    server = layout(7, 3, S('CADJPY'));
    await sync.refreshIfNewer();
    expect(sync.incoming()?.state).toEqual(S('CADJPY'));
    expect(sync.active().version).toBe(3);

    const seq = sync.incoming()!.seq;
    sync.markDirty(S('LOCAL'));
    server = layout(7, 9, S('OTHER'));
    await sync.refreshIfNewer();
    expect(sync.incoming()!.seq).toBe(seq);
  });

  it('flushes an unsaved edit with a keepalive request when the page hides', async () => {
    const { sync, api } = make({ active: () => ok(layout(7, 1, S('EURUSD'))) });
    await sync.load();
    sync.markDirty(S('GONE'));
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).toHaveBeenCalledWith('/chart/layouts/7', 'PUT', {
      state: S('GONE'),
      expectedVersion: 1,
    });
  });

  it('switching flushes the current layout, then applies the other', async () => {
    const update = vi.fn(() => ok(layout(7, 2, null)));
    const activate = vi.fn(() => ok(layout(8, 4, S('XAUUSD'), 'Gold')));
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update, activate });
    await sync.load();
    sync.markDirty(S('EDIT'));
    await sync.switchTo(8);
    expect(update).toHaveBeenCalledTimes(1);
    expect(activate).toHaveBeenCalledWith(8);
    expect(sync.active()).toEqual({ id: 8, name: 'Gold', version: 4 });
    expect(sync.incoming()?.state).toEqual(S('XAUUSD'));
  });
});

describe('ChartWorkspaceSync · C15 visible conflict (chart-readability)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const theirs = { ...layout(7, 4, S('OTHER'), 'Main'), updatedAt: '2026-12-25T14:05:00Z' };
  const conflicted = () =>
    vi
      .fn()
      .mockReturnValueOnce(of({ status: false, responseCode: '-409', message: 'x', data: theirs }))
      .mockReturnValue(ok(layout(7, 5, null, 'Main')));

  async function raise(update: ReturnType<typeof vi.fn>, extra = {}) {
    const made = make(
      { active: () => ok(layout(7, 1, S('EURUSD'), 'Main')), update, ...extra },
      true,
    );
    await made.sync.load();
    made.sync.markDirty(S('MINE'));
    await vi.advanceTimersByTimeAsync(1_600);
    return made;
  }

  it('flag off: a -409 still re-sends silently and no copy is kept', async () => {
    const update = conflicted();
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update }, false);
    await sync.load();
    sync.markDirty(S('MINE'));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(update.mock.calls.map((c) => c[1].expectedVersion)).toEqual([1, 4]);
    expect(sync.conflict()).toBeNull();
    expect(sync.status()).toBe('saved');
    expect(listVersions(7)).toEqual([]);
  });

  it('flag on: a -409 stops, raises the conflict and keeps the session copy', async () => {
    const update = conflicted();
    const { sync } = await raise(update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(sync.status()).toBe('error');
    expect(sync.lastError()).toBe('Changed elsewhere — choose a version');
    expect(sync.conflict()).toMatchObject({
      layoutId: 7,
      name: 'Main',
      mine: S('MINE'),
      theirs: S('OTHER'),
      theirsVersion: 4,
      theirsUpdatedAt: '2026-12-25T14:05:00Z',
    });
    expect(sync.conflict()!.differences.map((d) => d.section)).toEqual(['symbol']);
    expect(listVersions(7).map((c) => [c.reason, c.state.symbol])).toEqual([['session', 'EURUSD']]);
    // No silent write later either, and a switch is refused until it is settled.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).toHaveBeenCalledTimes(1);
    expect(await sync.switchTo(8)).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(sync.status()).toBe('error');
  });

  it('"Keep my edit" keeps the other change as a copy and sends mine on its version', async () => {
    const update = conflicted();
    const { sync } = await raise(update);
    expect(await sync.resolveConflict('mine')).toBe(true);
    expect(update).toHaveBeenLastCalledWith(7, { state: S('MINE'), expectedVersion: 4 });
    expect(sync.conflict()).toBeNull();
    expect(sync.status()).toBe('saved');
    expect(sync.active().version).toBe(5);
    expect(listVersions(7)[0]).toMatchObject({
      reason: 'conflict-theirs',
      version: 4,
      state: S('OTHER'),
    });
  });

  it('"Take the other change" keeps my edit as a copy and applies theirs without a write', async () => {
    const update = conflicted();
    const { sync } = await raise(update);
    expect(await sync.resolveConflict('theirs')).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(sync.conflict()).toBeNull();
    expect(sync.incoming()?.state).toEqual(S('OTHER'));
    expect(sync.active()).toEqual({ id: 7, name: 'Main', version: 4 });
    expect(sync.status()).toBe('saved');
    expect(listVersions(7).find((c) => c.reason === 'conflict-mine')).toMatchObject({
      version: 1,
      state: S('MINE'),
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it.each(['mine', 'theirs'] as const)(
    'asks which full-history copy to replace for %s',
    async (choice) => {
      const update = conflicted();
      const { sync } = await raise(update);
      for (let i = 1; i <= 5; i++)
        expect(rememberVersion(7, i, S('kept ' + i), 'conflict-mine', i)).toBe(true);
      const before = listVersions(7);
      const cancel = vi.fn(async () => null);
      expect(await sync.resolveConflict(choice, cancel)).toBe(false);
      expect(cancel).toHaveBeenCalledExactlyOnceWith(before);
      expect(listVersions(7)).toEqual(before);
      expect(update).toHaveBeenCalledOnce();
      expect(sync.conflict()).not.toBeNull();
      expect(
        await sync.resolveConflict(choice, async (copies: LayoutVersionCopy[]) => copies[2]),
      ).toBe(true);
      const after = listVersions(7);
      expect(after.slice(1)).toEqual(before.filter((_, i) => i !== 2));
      expect(after[0].state).toEqual(S(choice === 'mine' ? 'OTHER' : 'MINE'));
      expect(sync.conflict()).toBeNull();
      expect(update).toHaveBeenCalledTimes(choice === 'mine' ? 2 : 1);
    },
  );

  it('"Keep both" saves my edit as a new layout and opens it; the original is not written', async () => {
    const update = conflicted();
    const create = vi.fn(() => ok(layout(9, 1, S('MINE'), 'Main (this device)')));
    const { sync } = await raise(update, { create });
    expect(await sync.resolveConflict('both')).toBe(true);
    expect(create).toHaveBeenCalledExactlyOnceWith({
      name: 'Main (this device)',
      state: S('MINE'),
      activate: true,
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(sync.conflict()).toBeNull();
    expect(sync.active()).toEqual({ id: 9, name: 'Main (this device)', version: 1 });
    expect(sync.incoming()?.state).toEqual(S('MINE'));
  });

  it.each(['mine', 'theirs'] as const)(
    'refuses %s when the displaced version cannot be kept and still allows Keep both',
    async (choice) => {
      const update = conflicted();
      const create = vi.fn(() => ok(layout(9, 1, S('MINE'))));
      const { sync, api } = await raise(update, { create });
      const conflict = sync.conflict();
      const cache = appStorage.getItem(WORKSPACE_CACHE_KEY);
      const versions = listVersions(7);
      expect(sync.conflictProblem()).toBeNull();
      const write = vi.spyOn(appStorage, 'setItem').mockImplementationOnce(() => {
        throw new Error('Storage quota exceeded');
      });
      try {
        expect(await sync.resolveConflict(choice)).toBe(false);
      } finally {
        write.mockRestore();
      }
      expect(sync.conflict()).toBe(conflict);
      expect(sync.conflictProblem()).toContain('Choose Keep both');
      expect(sync.statusText()).toBe('Not saved');
      expect(sync.active()).toMatchObject({ id: 7, version: 1 });
      expect(sync.incoming()).toBeNull();
      expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(cache);
      expect(listVersions(7)).toEqual(versions);
      await sync.flush();
      window.dispatchEvent(new Event('pagehide'));
      expect(api.sendOnUnload).not.toHaveBeenCalled();
      expect(update).toHaveBeenCalledOnce();
      expect(create).not.toHaveBeenCalled();
      expect(await sync.resolveConflict('both')).toBe(true);
      expect(create).toHaveBeenCalledOnce();
      expect(sync.active().id).toBe(9);
      expect(sync.conflictProblem()).toBeNull();
      expect(update).toHaveBeenCalledOnce();
    },
  );

  it('accepts only one choice while Keep both is saving, then allows retry on refusal', async () => {
    const answer = new Subject<unknown>();
    const create = vi
      .fn()
      .mockReturnValueOnce(answer)
      .mockReturnValue(ok(layout(9, 1, S('MINE'))));
    const update = conflicted();
    const { sync } = await raise(update, { create });
    const first = sync.resolveConflict('both');
    const repeated = sync.resolveConflict('both');
    expect(create).toHaveBeenCalledOnce();
    expect(await repeated).toBe(false);
    expect(await sync.resolveConflict('theirs')).toBe(false);
    expect(await sync.resolveConflict('mine')).toBe(false);
    expect(sync.copyingConflict()).toBe(true);
    expect(sync.incoming()).toBeNull();
    answer.next({ status: false, message: 'Try again', responseCode: '-11', data: null });
    expect(await first).toBe(false);
    expect(sync.copyingConflict()).toBe(false);
    expect(sync.conflict()?.mine).toEqual(S('MINE'));
    expect(await sync.resolveConflict('both')).toBe(true);
    expect(sync.active().id).toBe(9);
    expect(create).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledOnce();
  });

  it('"Keep both" that fails leaves the conflict open; dismiss closes it, the edit unsaved', async () => {
    const update = conflicted();
    const create = vi.fn(() =>
      of({ status: false, message: 'nope', responseCode: '-11', data: null }),
    );
    const { sync } = await raise(update, { create });
    expect(await sync.resolveConflict('both')).toBe(false);
    expect(sync.conflict()).not.toBeNull();
    sync.dismissConflict();
    expect(sync.conflict()).toBeNull();
    expect(sync.status()).toBe('error');
    expect(await sync.resolveConflict('mine')).toBe(false);
  });

  it.each([true, false])(
    'moves the unsaved mode only on an acknowledged first save, enabled %s',
    async (enabled) => {
      const modes = { layoutSaved: vi.fn(), syncStaged: vi.fn() };
      const create = vi.fn(() => ok(layout(19, 1, null)));
      const { sync } = make({ active: () => of({ status: false }), create }, enabled, modes);
      await sync.load();
      sync.markDirty(S('GBPUSD'));
      expect(modes.layoutSaved).not.toHaveBeenCalled();
      await sync.flush();
      expect(sync.active().id).toBe(19);
      if (enabled) expect(modes.layoutSaved).toHaveBeenCalledExactlyOnceWith(19);
      else expect(modes.layoutSaved).not.toHaveBeenCalled();
      expect(modes.syncStaged).toHaveBeenCalledTimes(enabled ? 1 : 0);
    },
  );

  it('stages a complete mode and its companion pane until the next ordinary edit', async () => {
    const base: ChartWorkspaceState = { v: 3, symbol: 'EURUSD', panel: { sidePane: 'none' } };
    const mode: ChartWorkspaceState = {
      ...base,
      display: { fit: 'orders' },
      panel: { sidePane: 'details' },
      layerGroups: { v: 1, groups: { structure: { visible: false, opacity: 1 } } },
    };
    const engine = layoutEngine(layout(7, 1, base), layout(8, 1, base));
    const { update } = engine;
    const { sync, api } = make(engine, true);
    await sync.load();
    sync.rebase(base);
    sync.markDirty(mode);
    await vi.advanceTimersByTimeAsync(3000);
    await sync.flush();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.sendOnUnload).not.toHaveBeenCalled();
    await sync.switchTo(8);
    await sync.switchTo(7);
    expect(sync.incoming()?.state).toMatchObject(mode);
    expect(update).not.toHaveBeenCalled();
    sync.rebase(mode);
    sync.markDirty({ ...mode, symbol: 'GBPUSD' });
    await sync.flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      7,
      expect.objectContaining({ state: expect.objectContaining({ ...mode, symbol: 'GBPUSD' }) }),
    );
  });

  it('deleted elsewhere: the state is kept as a copy before it is re-created', async () => {
    const update = vi.fn(() =>
      of({ status: false, responseCode: '-14', message: 'gone', data: null }),
    );
    const create = vi.fn(() => ok(layout(11, 1, null)));
    const { sync } = make({ active: () => ok(layout(7, 1, S('EURUSD'))), update, create }, true);
    await sync.load();
    expect(listVersions(7)[0]).toMatchObject({ reason: 'session', state: S('EURUSD') });
    sync.markDirty(S('MINE'));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(create).toHaveBeenCalledOnce();
    expect(sync.active().id).toBe(11);
    expect(listVersions(7)).toMatchObject([
      { reason: 'deleted', version: 1, state: S('MINE') },
      { reason: 'session', state: S('EURUSD') },
    ]);
    expect(listVersions(11)[0]).toMatchObject({ reason: 'deleted', state: S('MINE') });
  });
});

import { normaliseView } from '../pages/chart-analysis-page/chart-analysis-page.component';

describe('ChartWorkspaceSync · reader ownership', () => {
  const a = { userKey: 'u11', tenantId: 3 };
  const b = { userKey: 'u11', tenantId: 4 };
  const draft: ChartWorkspaceState = {
    ...S('EURUSD'),
    scripts: [
      {
        key: 'mine:9',
        source: 'mine',
        kind: 'indicator',
        name: 'Private',
        pineSource: 'plot(close)',
        values: { length: 14 },
      },
    ],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    appStorage.setIdentity(b);
    appStorage.clear();
    appStorage.setIdentity(a);
    appStorage.clear();
  });
  afterEach(() => {
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });

  it.each(['debounce', 'flush', 'unload'])(
    'never caches or saves A’s chart and paused definitions under B via %s',
    async (path) => {
      const remote = layoutEngine(layout(7, 3, S('EURUSD')));
      const { sync, api } = make(remote, true);
      await sync.load();
      sync.markDirty(draft);
      const original = appStorage.getItem(WORKSPACE_CACHE_KEY);
      expect(original).toContain('plot(close)');
      appStorage.setIdentity(b);
      sync.markDirty({ ...draft, symbol: 'USDJPY' });
      if (path === 'unload') sync['flushOnUnload']();
      if (path === 'flush') await sync.flush();
      await vi.advanceTimersByTimeAsync(10000);
      expect.soft(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
      expect.soft(api.sendOnUnload).not.toHaveBeenCalled();
      expect.soft(remote.update).not.toHaveBeenCalled();
      expect.soft(remote.create).not.toHaveBeenCalled();
      appStorage.setIdentity(a);
      expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(original);
    },
  );

  it.each(['tenant', 'person'])(
    'keeps panelStates source and inputs with A across a %s switch',
    async (change) => {
      const next = change === 'tenant' ? b : { ...a, userKey: 'u22' };
      const remote = layoutEngine(layout(7, 3, S('EURUSD')));
      const { sync, api } = make(remote, true);
      const linked = {
        key: 'mine:17',
        source: 'mine' as const,
        kind: 'indicator' as const,
        name: 'Linked',
        pineSource: 'plot(low)',
        values: { len: 27 },
      };
      const attachment = nextScriptAttachment();
      const capture = () => ({
        ...draft,
        charts: panelStates([
          {
            id: 'side',
            symbol: 'GBPUSD',
            resolution: '60',
            bars: [],
            indicators: [],
            link: 1,
            scripts: [
              {
                item: { ...linked, description: '' },
                reader: 'A',
                attachment,
                confirmation: { attachment, access: {}, retry: { ...linked, description: '' } },
                values: linked.values,
                result: null,
                error: null,
                ranTo: null,
              },
            ],
          },
        ]),
      });
      await sync.load();
      sync.markDirty(capture());
      const original = appStorage.getItem(WORKSPACE_CACHE_KEY)!;
      expect(JSON.parse(original).state.charts[0].scripts).toEqual([linked]);
      appStorage.setIdentity(next);
      const other = JSON.stringify({ layoutId: 7, version: 3, state: S('AUDUSD'), dirty: false });
      appStorage.setItem(WORKSPACE_CACHE_KEY, other);
      // The page can still capture the old panels until the next layout arrives.
      sync.markDirty({ ...capture(), symbol: 'USDJPY' });
      sync['flushOnUnload']();
      await sync.flush();
      await vi.advanceTimersByTimeAsync(10000);
      expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(other);
      expect(api.sendOnUnload).not.toHaveBeenCalled();
      expect(remote.update).not.toHaveBeenCalled();
      expect(remote.create).not.toHaveBeenCalled();
      expect(listVersions(7)).toHaveLength(0);
      appStorage.setIdentity(a);
      expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(original);
    },
  );

  it('does not recreate a deleted layout under B when A’s pending save loses its target', async () => {
    const pending = new Subject<ResponseData<ChartLayoutDto>>();
    const remote = layoutEngine(layout(7, 3, S('EURUSD')));
    const { sync } = make({ ...remote, update: () => pending }, true);
    await sync.load();
    sync.markDirty(draft);
    const saving = sync.flush();
    appStorage.setIdentity(b);
    pending.next({ status: false, message: 'Deleted', responseCode: '-14', data: null });
    await saving;
    expect.soft(remote.create).not.toHaveBeenCalled();
    expect.soft(listVersions(7)).toHaveLength(0);
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
  });

  it('rejects an old write acknowledgement after the new reader loads the same id and version', async () => {
    const pending = new Subject<ResponseData<ChartLayoutDto>>();
    const remote = layoutEngine(layout(7, 3, S('EURUSD')));
    const { sync } = make({ ...remote, update: () => pending }, true);
    await sync.load();
    sync.markDirty(draft);
    const saving = sync.flush();
    appStorage.setIdentity(b);
    await sync.load();
    const original = appStorage.getItem(WORKSPACE_CACHE_KEY);
    pending.next({ status: true, message: 'ok', responseCode: '00', data: layout(7, 4, draft) });
    await saving;
    expect(sync.active().version).toBe(3);
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(original);
  });

  it('blocks layout actions and background refresh after a reader change', async () => {
    const remote = layoutEngine(layout(7, 3, S('EURUSD')), layout(8, 1, S('AUDUSD')));
    const { sync } = make(remote, true);
    await sync.load();
    appStorage.setIdentity(b);
    remote.change(7, { state: draft });
    await sync.refreshIfNewer();
    expect(sync.incoming()).toBeNull();
    expect(await sync.duplicate()).toBe(false);
    expect(await sync.rename('Another')).toBe(false);
    expect(await sync.switchTo(8)).toBe(false);
    expect(await sync.remove(7)).toBe(false);
    expect(await sync.newLayout('Another')).toBe(false);
    for (const call of [
      remote.create,
      remote.update,
      remote.duplicate,
      remote.remove,
      remote.activate,
    ])
      expect(call).not.toHaveBeenCalled();
    expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
  });

  it.each([true, false])(
    'allows ordinary saves for a refreshed identity with readability %s',
    async (enabled) => {
      const remote = layoutEngine(layout(7, 3, S('EURUSD')));
      const { sync } = make(remote, enabled);
      await sync.load();
      appStorage.setIdentity({ ...a });
      sync.markDirty(draft);
      await sync.flush();
      expect(remote.update).toHaveBeenCalledTimes(1);
      expect(remote.read(7).state).toEqual(draft);
    },
  );

  it.each([
    'existing',
    'first save',
    'longer gap',
    'manual flush',
    'newer edit',
    'different reader',
  ])(
    'recovers a save blocked by a missing session once for the same reader (%s)',
    async (stage) => {
      const remote = layoutEngine(layout(7, 3, S('EURUSD')));
      const { sync, api } = make(remote, true);
      if (stage !== 'first save') await sync.load();
      sync.markDirty(draft);
      const original = appStorage.getItem(WORKSPACE_CACHE_KEY);
      appStorage.setIdentity(null);
      await vi.advanceTimersByTimeAsync(stage === 'longer gap' ? 35000 : 1600);
      expect.soft(sync.statusText()).toBe('Waiting for session');
      expect.soft(remote.create).not.toHaveBeenCalled();
      expect.soft(remote.update).not.toHaveBeenCalled();
      expect.soft(api.sendOnUnload).not.toHaveBeenCalled();

      appStorage.setIdentity(stage === 'different reader' ? b : { ...a });
      if (stage === 'manual flush') await sync.flush();
      if (stage === 'newer edit') sync.markDirty({ ...draft, symbol: 'AUDUSD' });
      await vi.advanceTimersByTimeAsync(60000);
      if (stage === 'different reader') {
        expect(remote.update).not.toHaveBeenCalled();
        expect(remote.create).not.toHaveBeenCalled();
        expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();
        appStorage.setIdentity(a);
        expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(original);
        return;
      }
      const created = stage === 'first save';
      expect(remote.create).toHaveBeenCalledTimes(created ? 1 : 0);
      expect(remote.update).toHaveBeenCalledTimes(created ? 0 : 1);
      expect(sync.statusText()).toBe('Saved');
      expect(remote.read(sync.active().id!).state).toEqual(
        stage === 'newer edit' ? { ...draft, symbol: 'AUDUSD' } : draft,
      );
    },
  );

  it.each([1, 2, 3, 4])(
    'never restarts a display-only edit after the session returns on v%s',
    async (v) => {
      const initial = { ...S('EURUSD'), v };
      const remote = layoutEngine(layout(7, 3, initial));
      const { sync } = make(remote, true);
      await sync.load();
      sync.rebase(initial);
      sync.markDirty({ ...initial, display: { fit: 'orders' } });
      appStorage.setIdentity(null);
      await vi.advanceTimersByTimeAsync(10000);
      appStorage.setIdentity(a);
      await vi.advanceTimersByTimeAsync(60000);
      expect(remote.create).not.toHaveBeenCalled();
      expect(remote.update).not.toHaveBeenCalled();
      expect(sync.statusText()).not.toBe('Waiting for session');
    },
  );

  it('drops a late active layout from A and allows B to load and save its own chart', async () => {
    const pending = new Subject<ResponseData<ChartLayoutDto>>();
    const remote = layoutEngine(layout(7, 3, S('USDJPY')));
    const { sync } = make(
      {
        ...remote,
        active: vi
          .fn(remote.active as () => Observable<ResponseData<ChartLayoutDto | null>>)
          .mockReturnValueOnce(pending),
      },
      true,
    );
    const first = sync.load();
    appStorage.setIdentity(b);
    const second = sync.load();
    pending.next({ status: true, message: 'ok', responseCode: '00', data: layout(7, 3, draft) });
    await Promise.all([first, second]);
    expect.soft(sync.initialState).toEqual(S('USDJPY'));
    expect.soft(appStorage.getItem(WORKSPACE_CACHE_KEY)).not.toContain('plot(close)');
    sync.markDirty(S('GBPUSD'));
    await sync.flush();
    expect(remote.read(7).state).toEqual(S('GBPUSD'));
  });
});

describe('normaliseView', () => {
  it('rounds away sub-pixel and fractional-scroll jitter so it never reads as an edit', () => {
    const a = normaliseView({
      barSpacing: 6.000001,
      rightOffset: 4.6,
      paneHeights: [151.7, 211.2],
    });
    const b = normaliseView({
      barSpacing: 6.000004,
      rightOffset: 5.2,
      paneHeights: [152.2, 210.9],
    });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a).toEqual({ barSpacing: 6, rightOffset: 5, paneHeights: [152, 211] });
  });
});
