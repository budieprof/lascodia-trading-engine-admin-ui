import { Injector } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { RealtimeService } from '@core/realtime/realtime.service';
import {
  ChartDrawingsService,
  type ChartDrawingOp,
  type ChartDrawingsChanged,
} from '@core/services/chart-drawings.service';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { appStorage } from '@core/storage/app-storage';
import { DrawingStore } from '../drawings/drawing-store.service';
import { readSyncState } from '../drawings/drawing-sync';
import { styleFor } from '../drawings/model';
import { DrawingGroups } from '../drawings/ui/drawing-groups.service';
import { ChartPrefsService } from './chart-prefs.service';

const a = { userKey: 'u11', tenantId: 3 };
const b = { userKey: 'u11', tenantId: 4 };
const drawingsKey = 'lascodia.chart.drawings.v1';
const syncKey = 'lascodia.chart.drawings.sync.v2';
const pref = 'lascodia.chart.favouriteStudies';
const modes = 'lascodia.chart.modes.v1';
const staged = modes + '.staged';
const row = {
  id: 1,
  clientId: 'line',
  kind: 'horizontal-line',
  symbol: 'EURUSD',
  resolution: '60',
  pointsJson: '[{"time":1,"price":1.12}]',
  styleJson: '{}',
  locked: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
function make(enabled = true) {
  const pushes = new Subject<ChartDrawingsChanged>();
  const remote = {
    list: vi.fn().mockReturnValue(of({ status: true, data: [row] })),
    sync: vi.fn().mockImplementation((_origin: string, ops: ChartDrawingOp[]) =>
      of({
        status: true,
        data: ops.map((o) => ({ clientId: o.clientId, code: '00', drawing: null })),
      }),
    ),
    syncOnUnload: vi.fn(),
    preferences: vi.fn().mockReturnValue(of({ status: true, data: [] })),
    setPreference: vi.fn().mockReturnValue(of({ status: true })),
    sendOnUnload: vi.fn(),
  };
  const injector = Injector.create({
    providers: [
      { provide: ChartLayoutsService, useValue: remote },
      { provide: ChartDrawingsService, useValue: remote },
      { provide: RealtimeService, useValue: { on: () => pushes } },
      {
        provide: FeatureFlagsService,
        useValue: { isOn: (key: string) => enabled && key === 'chart-readability' },
      },
      DrawingGroups,
      DrawingStore,
      ChartPrefsService,
    ],
  });
  return {
    remote,
    pushes,
    store: injector.get(DrawingStore),
    prefs: injector.get(ChartPrefsService),
  };
}
function stored() {
  return [drawingsKey, syncKey, pref, modes, staged].map((k) => appStorage.getItem(k));
}

describe('C15 and C39 · chart saves between a reader change and navigation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const reader of [b, a]) {
      appStorage.setIdentity(reader);
      appStorage.clear();
    }
  });
  afterEach(() => {
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });

  it.each(['timer', 'unload', 'retry', 'edit while leaving', 'person'])(
    'keeps the drawing outbox and deletions with A (%s)',
    (path) => {
      const { store, remote } = make();
      store.setScope('EURUSD', '60');
      store.remove('line');
      const added = store.add(
        'horizontal-line',
        [{ time: 3, price: 1.25 }],
        styleFor('horizontal-line'),
      );
      expect(readSyncState().outbox['line']?.op).toBe('delete');
      expect(readSyncState().outbox[added.id]?.op).toBe('upsert');
      if (path === 'retry') {
        remote.sync.mockReturnValueOnce(throwError(() => new Error('down')));
        vi.advanceTimersByTime(1000);
        expect(remote.sync).toHaveBeenCalledTimes(1);
        remote.sync.mockClear();
      }
      const mine = stored();
      appStorage.setIdentity(path === 'person' ? { ...a, userKey: 'u17' } : b);
      appStorage.clear();
      appStorage.setItem(drawingsKey, '[]');
      const theirs = stored();
      if (path === 'unload') store['flushOnHide']();
      if (path === 'edit while leaving') store.update(added.id, { locked: true });
      vi.advanceTimersByTime(5000);
      expect.soft(remote.sync).not.toHaveBeenCalled();
      expect.soft(remote.syncOnUnload).not.toHaveBeenCalled();
      expect.soft(stored()).toEqual(theirs);
      appStorage.setIdentity(a);
      expect(stored()).toEqual(mine);
      const reopened = make();
      vi.advanceTimersByTime(1);
      expect(reopened.remote.sync).toHaveBeenCalledTimes(1);
      expect(reopened.remote.sync.mock.calls[0][1]).toMatchObject([
        { clientId: 'line', op: 'delete' },
        { clientId: added.id, op: 'upsert' },
      ]);
    },
  );

  it.each(['delete', 'edit', 'missing', 'conflict', 'flag off'])(
    'keeps confirmed drawing changes ahead of a slower list (%s)',
    (stage) => {
      const { store, remote, pushes } = make(stage !== 'flag off');
      store.setScope('EURUSD', '60');
      const old = new Subject<unknown>();
      remote.list.mockReturnValueOnce(old);
      pushes.next({ symbols: ['EURUSD'] });
      vi.advanceTimersByTime(300);
      expect(old.observed).toBe(true);
      const deleted = stage === 'delete';
      if (deleted) store.remove('line');
      else store.update('line', { locked: true });
      const updatedAt = '2026-01-03T00:00:00Z';
      const drawing = { ...row, updatedAt, locked: true };
      remote.sync.mockReturnValueOnce(
        of({
          status: true,
          data: [
            {
              clientId: 'line',
              code: stage === 'conflict' ? '-409' : '00',
              drawing: deleted ? null : drawing,
            },
          ],
        }),
      );
      vi.advanceTimersByTime(900);
      expect(store.pending()).toBe(0);
      const other = { ...row, clientId: 'other' };
      old.next({ status: true, data: stage === 'missing' ? [other] : [row, other] });
      old.complete();
      const line = () => store.symbolDrawings().find((d) => d.id === 'line');
      expect(store.symbolDrawings().some((d) => d.id === 'other')).toBe(true);
      if (stage === 'flag off') {
        expect(line()?.locked).toBe(false);
        return;
      }
      if (deleted) expect.soft(line()).toBeUndefined();
      else {
        expect.soft(line()?.locked).toBe(true);
        store.update('line', { locked: false });
        vi.advanceTimersByTime(900);
        expect(remote.sync.mock.calls[1]?.[1][0].baseUpdatedAt).toBe(updatedAt);
      }
      if (deleted) {
        remote.list.mockReturnValue(of({ status: true, data: [other] }));
        pushes.next({ symbols: ['EURUSD'] });
        vi.advanceTimersByTime(1500);
        expect(remote.sync).toHaveBeenCalledOnce();
        expect(line()).toBeUndefined();
      }
    },
  );

  it.each(['pending', 'refused', 'edit', 'undo', 'flag off'])(
    'keeps the local drawing decision through a list before acknowledgement (%s)',
    (stage) => {
      const { store, remote, pushes } = make(stage !== 'flag off');
      const refresh = () => {
        pushes.next({ symbols: ['EURUSD'] });
        vi.advanceTimersByTime(300);
      };
      const pending = new Subject<unknown>();
      remote.sync.mockReturnValueOnce(pending);
      store.setScope('EURUSD', '60');
      if (stage === 'edit') store.update('line', { locked: true });
      else store.remove('line');
      if (stage === 'undo') store.undo();
      vi.advanceTimersByTime(900);
      expect(remote.sync).toHaveBeenCalledOnce();
      if (stage === 'refused') pending.next({ status: false });
      refresh();
      expect(remote.list).toHaveBeenCalledTimes(2);
      if (stage === 'edit' || stage === 'undo' || stage === 'flag off') {
        expect(store.symbolDrawings()).toMatchObject([{ id: 'line', locked: stage === 'edit' }]);
        expect(remote.sync.mock.calls[0][1][0].op).toBe(stage === 'flag off' ? 'delete' : 'upsert');
        return;
      }
      expect.soft(store.symbolDrawings()).toEqual([]);
      expect.soft(readSyncState().outbox['line']?.op).toBe('delete');
      if (stage === 'refused') vi.advanceTimersByTime(2000);
      else pending.next({ status: true, data: [{ clientId: 'line', code: '00', drawing: null }] });
      pending.complete();
      expect(store.pending()).toBe(0);
      remote.list.mockReturnValue(of({ status: true, data: [] }));
      refresh();
      vi.advanceTimersByTime(3000);
      expect.soft(store.symbolDrawings()).toEqual([]);
      expect
        .soft(remote.sync.mock.calls.map(([, ops]) => ops.map((op: ChartDrawingOp) => op.op)))
        .toEqual(stage === 'refused' ? [['delete'], ['delete']] : [['delete']]);
      expect.soft(appStorage.getItem(drawingsKey) ?? '').not.toContain('"line"');
    },
  );

  it.each(
    [a, b].flatMap((next) =>
      ['list', 'error', 'push', 'alias'].map((kind) => [next, kind] as const),
    ),
  )('reloads drawings only for the returning reader %j after a dropped %s', (next, kind) => {
    const { store, remote, pushes } = make();
    const reply = new Subject<unknown>();
    if (kind === 'push') {
      store.setScope('EURUSD', '60');
      remote.list.mockClear();
      pushes.next({ symbols: ['EURUSD'] });
    }
    remote.list.mockReturnValueOnce(reply);
    const symbol = kind === 'alias' ? 'ESZ6' : 'EURUSD';
    if (kind !== 'push') store.setScope(symbol, '60');
    vi.advanceTimersByTime(300);
    const key = remote.list.mock.calls[0][0];
    const calls = () => remote.list.mock.calls.filter(([id]) => id === key).length;
    expect(reply.observed).toBe(true);
    appStorage.setIdentity(null);
    if (kind === 'error') reply.error(new Error('offline'));
    else reply.next({ status: true, data: [] });
    reply.complete();
    vi.advanceTimersByTime(4000);
    expect(calls()).toBe(1);
    appStorage.setIdentity(next);
    vi.advanceTimersByTime(65000);
    expect(calls()).toBe(next === a ? 2 : 1);
    if (next === a && kind !== 'alias') expect(store.symbolDrawings()[0].id).toBe('line');
  });

  it.each(['list', 'alias', 'push', 'acknowledgement', 'conflict'])(
    'discards a deferred drawing %s after a reader change',
    (stage) => {
      const { store, remote, pushes } = make();
      const reply = new Subject<unknown>();
      if (stage === 'list' || stage === 'alias') remote.list.mockReturnValueOnce(reply);
      store.setScope(stage === 'alias' ? 'ESZ6' : 'EURUSD', '60');
      if (stage === 'push') pushes.next({ symbols: ['EURUSD'] });
      if (stage === 'acknowledgement' || stage === 'conflict') {
        remote.sync.mockReturnValueOnce(reply);
        store.update('line', { locked: true });
        vi.advanceTimersByTime(1000);
        expect(remote.sync).toHaveBeenCalledTimes(1);
      }
      remote.list.mockClear();
      remote.sync.mockClear();
      appStorage.setIdentity(b);
      const theirs = stored();
      const data =
        stage === 'list'
          ? [row]
          : stage === 'alias'
            ? [{ ...row, symbol: 'ESZ6', clientId: 'old' }]
            : [{ clientId: 'line', code: stage === 'conflict' ? '-409' : '00', drawing: row }];
      reply.next({ status: true, data });
      vi.advanceTimersByTime(3000);
      expect.soft(remote.list).not.toHaveBeenCalled();
      expect.soft(remote.sync).not.toHaveBeenCalled();
      expect(stored()).toEqual(theirs);
    },
  );

  it.each([
    'set',
    'remove',
    'unload',
    'retry',
    'late failure',
    'late success',
    'hydrate',
    'old page',
  ])('never sends or changes a preference for B from A’s page (%s)', async (path) => {
    const { prefs, remote } = make();
    const reply = new Subject<unknown>();
    let hydration: Promise<void> | undefined;
    if (path === 'hydrate') {
      remote.preferences.mockReturnValueOnce(reply);
      hydration = prefs.hydrate();
    } else if (path === 'remove') prefs.removeItem(pref);
    else if (path === 'late success') {
      remote.setPreference.mockReturnValueOnce(reply);
      prefs.setItem(modes, 'Trading', true);
      prefs.syncStagedModes();
    } else {
      if (path === 'retry')
        remote.setPreference.mockReturnValueOnce(throwError(() => new Error('down')));
      if (path === 'late failure') remote.setPreference.mockReturnValueOnce(reply);
      prefs.setItem(pref, '["A"]');
    }
    if (path.startsWith('late') || path === 'retry') {
      vi.advanceTimersByTime(900);
      expect(remote.setPreference).toHaveBeenCalledTimes(1);
      remote.setPreference.mockClear();
    }
    const mine = stored();
    appStorage.setIdentity(b);
    appStorage.setItem(pref, '["B"]');
    appStorage.setItem(modes, 'Trading');
    appStorage.setItem(staged, '1');
    const theirs = stored();
    if (path === 'unload') prefs['flushOnUnload']();
    if (path === 'old page') {
      prefs.removeItem(pref);
      prefs.setItem(modes, 'Technical', true);
      prefs.syncStagedModes();
    }
    if (path === 'late failure') reply.error(new Error('down'));
    else reply.next({ status: true, data: [{ key: pref, value: '["private"]' }] });
    await hydration;
    await vi.advanceTimersByTimeAsync(18000);
    expect.soft(remote.setPreference).not.toHaveBeenCalled();
    expect.soft(remote.sendOnUnload).not.toHaveBeenCalled();
    expect.soft(stored()).toEqual(theirs);
    appStorage.setIdentity(a);
    expect(stored()).toEqual(mine);
  });

  it.each(
    ['timer', 'retry', 'late failure', 'acknowledged'].flatMap((stage) =>
      [a, b].map((next) => [stage, next] as const),
    ),
  )('recovers waiting drawing batches once for the original reader (%s, %j)', (stage, next) => {
    const { store, remote } = make();
    store.setScope('EURUSD', '60');
    const pending = new Subject<unknown>();
    if (stage !== 'timer') remote.sync.mockReturnValueOnce(pending);
    store.remove('line');
    const added = store.add(
      'horizontal-line',
      [{ time: 1, price: 1.25 }],
      styleFor('horizontal-line'),
    );
    if (stage !== 'timer') {
      vi.advanceTimersByTime(1000);
      expect(remote.sync).toHaveBeenCalledOnce();
      remote.sync.mockClear();
    }
    if (stage === 'retry') pending.error(new Error('offline'));
    appStorage.setIdentity(null);
    if (stage === 'late failure') pending.error(new Error('interrupted'));
    if (stage === 'acknowledged')
      pending.next({
        status: true,
        data: ['line', added.id].map((clientId) => ({ clientId, code: '00', drawing: null })),
      });
    vi.advanceTimersByTime(5000);
    expect(remote.sync).not.toHaveBeenCalled();
    appStorage.setIdentity(next);
    const before = stored();
    vi.advanceTimersByTime(65000);
    expect.soft(remote.sync).toHaveBeenCalledTimes(next === a && stage !== 'acknowledged' ? 1 : 0);
    if (next === a) {
      expect.soft(store.pending()).toBe(0);
      expect.soft(readSyncState().outbox).toEqual({});
      if (stage !== 'acknowledged')
        expect(remote.sync.mock.calls[0]?.[1]).toMatchObject([
          { op: 'delete', clientId: 'line' },
          { op: 'upsert', clientId: added.id },
        ]);
    } else expect(stored()).toEqual(before);
    expect(remote.syncOnUnload).not.toHaveBeenCalled();
  });

  it.each(
    ['timer', 'remove', 'retry', 'late failure', 'superseded', 'staged'].flatMap((stage) =>
      [a, b].map((next) => [stage, next] as const),
    ),
  )(
    'keeps an unsent preference through a session gap and hydration (%s, %j)',
    async (stage, next) => {
      const { prefs, remote } = make();
      const key = stage === 'staged' ? modes : pref;
      const pending = new Subject<unknown>();
      if (stage === 'retry' || stage === 'late failure')
        remote.setPreference.mockReturnValueOnce(pending);
      if (stage === 'remove') prefs.removeItem(key);
      else prefs.setItem(key, 'local', stage === 'staged');
      if (stage === 'staged') prefs.syncStagedModes();
      if (stage === 'retry' || stage === 'late failure') {
        vi.advanceTimersByTime(900);
        expect(remote.setPreference).toHaveBeenCalledOnce();
        remote.setPreference.mockClear();
      }
      if (stage === 'retry') pending.error(new Error('offline'));
      appStorage.setIdentity(null);
      if (stage === 'late failure') pending.error(new Error('interrupted'));
      vi.advanceTimersByTime(17000);
      expect(remote.setPreference).not.toHaveBeenCalled();
      appStorage.setIdentity(next);
      if (next === b) appStorage.setItem(key, 'other');
      const before = stored();
      if (stage === 'superseded') prefs.setItem(key, 'newest');
      remote.preferences.mockReturnValue(of({ status: true, data: [{ key, value: 'server' }] }));
      await prefs.hydrate();
      await vi.advanceTimersByTimeAsync(65000);
      const expected = stage === 'superseded' ? 'newest' : stage === 'remove' ? null : 'local';
      expect.soft(remote.setPreference.mock.calls).toEqual(next === a ? [[key, expected]] : []);
      if (next === a) {
        expect.soft(prefs.getItem(key)).toBe(expected);
        expect.soft(appStorage.getItem(staged)).toBeNull();
      } else expect(stored()).toEqual(before);
      expect(remote.sendOnUnload).not.toHaveBeenCalled();
    },
  );

  it.each(['during gap recovery', 'during hydration'])(
    'keeps a preference saved before a slow hydration finishes (%s)',
    async (stage) => {
      const { prefs, remote } = make();
      const reply = new Subject<unknown>();
      remote.preferences.mockReturnValueOnce(reply);
      if (stage === 'during gap recovery') {
        prefs.setItem(pref, 'mine');
        appStorage.setIdentity(null);
        vi.advanceTimersByTime(900);
        appStorage.setIdentity(a);
      }
      const hydration = prefs.hydrate();
      if (stage === 'during hydration') prefs.setItem(pref, 'mine');
      vi.advanceTimersByTime(1800);
      expect(remote.setPreference).toHaveBeenCalledExactlyOnceWith(pref, 'mine');
      reply.next({ status: true, data: [{ key: pref, value: 'older' }] });
      await hydration;
      expect(prefs.getItem(pref)).toBe('mine');
    },
  );

  it.each([true, false])('still sends same-reader changes once (readability %s)', (enabled) => {
    const { store, prefs, remote } = make(enabled);
    store.setScope('EURUSD', '60');
    store.remove('line');
    prefs.setItem(pref, '["A"]');
    appStorage.setIdentity({ ...a });
    vi.advanceTimersByTime(3000);
    expect(remote.sync).toHaveBeenCalledTimes(1);
    expect(remote.setPreference).toHaveBeenCalledExactlyOnceWith(pref, '["A"]');
    expect(readSyncState().outbox).toEqual({});
  });
});
