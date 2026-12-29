import { Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import { ApiError } from '@core/api/api.types';
import { ApiService } from '@core/api/api.service';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { appStorage } from '@core/storage/app-storage';
import type { ChartWatchlist } from './watchlist.model';
import { WatchlistService } from './watchlist.service';

const a = { userKey: 'u11', tenantId: 3 };
const b = { userKey: 'u11', tenantId: 4 };
function row(id: number, name = 'Default'): ChartWatchlist {
  return {
    id,
    name,
    sections: [
      { id: 'fx', name: 'FX', collapsed: false, items: [{ symbol: 'EURUSD', flag: null }] },
    ],
    sortOrder: 0,
    isActive: true,
  };
}
function make(id: number, enabled = true) {
  const sendOnUnload = vi.fn(() => true);
  const api = {
    getEnvelope: vi.fn().mockReturnValue(of([row(id)])),
    postEnvelope: vi.fn().mockReturnValue(of(row(19, 'Created'))),
    putEnvelope: vi.fn().mockReturnValue(of(row(id))),
    deleteEnvelope: vi.fn().mockReturnValue(of(null)),
  };
  const service = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: ChartLayoutsService, useValue: { sendOnUnload } },
      {
        provide: FeatureFlagsService,
        useValue: { isOn: (key: string) => enabled && key === 'chart-readability' },
      },
      WatchlistService,
    ],
  }).get(WatchlistService);
  service.lists.set([row(id)]);
  return { service, api, sendOnUnload };
}
describe('C12 and C39 · pending watchlist saves belong to the original reader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    appStorage.setIdentity(a);
  });
  afterEach(() => {
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });
  function missing() {
    return new ApiError('-14', 'Missing', {
      status: false,
      data: null,
      responseCode: '-14',
      message: 'Missing',
    });
  }

  it.each(['missing', 'refused', 'offline'])(
    'keeps a failed edit until Delete confirms the list is gone (%s)',
    async (reason) => {
      const { service, api, sendOnUnload } = make(7);
      api.putEnvelope.mockReturnValueOnce(
        throwError(() => (reason === 'missing' ? missing() : { status: 403 })),
      );
      service.update(row(7, 'held'));
      await vi.advanceTimersByTimeAsync(61000);
      expect(api.putEnvelope).toHaveBeenCalledOnce();
      expect(api.postEnvelope).not.toHaveBeenCalled();
      expect(service.hasUnsaved()).toBe(true);
      expect(service.active()?.name).toBe('held');
      api.deleteEnvelope.mockReturnValueOnce(
        throwError(() =>
          reason === 'missing' ? missing() : { status: reason === 'offline' ? 503 : 403 },
        ),
      );
      api.getEnvelope.mockReturnValue(of([row(0)]));
      await service.remove(7);
      if (reason !== 'missing') {
        expect(service.active()?.name).toBe('held');
        expect(service.hasUnsaved()).toBe(true);
        expect(api.getEnvelope).not.toHaveBeenCalled();
        expect(service.actionError()).toBe('The watchlist could not be deleted. Try again.');
        api.deleteEnvelope.mockReturnValueOnce(of(true));
        await service.remove(7);
      }
      expect(service.hasUnsaved()).toBe(false);
      expect(service.active()?.id).toBe(0);
      expect(api.getEnvelope).toHaveBeenCalledOnce();
      expect(service.actionError()).toBeNull();
      window.dispatchEvent(new Event('pagehide'));
      expect(sendOnUnload).not.toHaveBeenCalled();
    },
  );

  it.each(['read fails', 'edit during read', 'empty reply', 'late save'])(
    'drops a deleted row before the follow-up read settles (%s)',
    async (stage) => {
      const { service, api } = make(7);
      const read = new Subject<ChartWatchlist[]>(),
        save = new Subject<ChartWatchlist>();
      service.lists.set([row(7), row(8, 'Next')]);
      api.getEnvelope.mockReturnValueOnce(read);
      api.deleteEnvelope.mockReturnValueOnce(of(stage === 'empty reply' ? null : true));
      if (stage === 'late save') {
        api.putEnvelope.mockReturnValueOnce(save);
        service.update(row(7, 'old'));
        service.flush();
      }
      const removing = service.remove(7);
      await vi.advanceTimersByTimeAsync(0);
      expect.soft(service.lists().map((l) => l.id)).toEqual([8]);
      expect.soft(api.getEnvelope).toHaveBeenCalledOnce();
      if (stage === 'edit during read') service.update(row(8, 'latest'));
      if (stage === 'read fails') read.error(new Error('Offline'));
      else read.next([row(8, 'Next')]);
      await removing;
      save.error(missing());
      await vi.advanceTimersByTimeAsync(2000);
      expect(service.lists().map((l) => l.id)).toEqual([8]);
      expect(service.active()?.name).toBe(stage === 'edit during read' ? 'latest' : 'Next');
      expect(service.hasUnsaved()).toBe(false);
    },
  );

  it.each(['same', 'newer'])(
    'sends the newest edit once on page close during a save (%s)',
    async (stage) => {
      const { service, api, sendOnUnload } = make(7);
      api.putEnvelope.mockReturnValueOnce(new Subject());
      service.update(row(7, 'same'));
      await vi.advanceTimersByTimeAsync(600);
      expect(api.putEnvelope).toHaveBeenCalledOnce();
      if (stage === 'newer') service.update(row(7, 'newer'));
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pagehide'));
      expect(sendOnUnload).toHaveBeenCalledExactlyOnceWith(
        '/chart-watchlist/7',
        'PUT',
        expect.objectContaining({ name: stage }),
      );
    },
  );

  it.each(['created', 'copied', 'deleted'])(
    'reports a failed action until the next success without retrying (%s)',
    async (action) => {
      const { service, api } = make(7);
      const call = action === 'deleted' ? api.deleteEnvelope : api.postEnvelope;
      call.mockReturnValueOnce(throwError(() => ({ status: 503 })));
      if (action === 'deleted') await service.remove(7);
      else await service.create('More', action === 'copied' ? row(7) : undefined);
      await service.load();
      await vi.advanceTimersByTimeAsync(65000);
      expect(call).toHaveBeenCalledOnce();
      expect(service.active()?.id).toBe(7);
      expect(service.actionError()).toBe(`The watchlist could not be ${action}. Try again.`);
      appStorage.setIdentity(b);
      expect(service.actionError()).toBeNull();
      appStorage.setIdentity(a);
      await service.create('Working');
      expect(service.actionError()).toBeNull();
    },
  );

  it.each(['normal', 'last', 'seed', 'other reader', 'flag off'])(
    'keeps delete controls (%s)',
    async (stage) => {
      const id = stage === 'seed' ? 0 : 7;
      const { service, api } = make(id, stage !== 'flag off');
      const next = stage === 'normal' ? 8 : 0;
      api.getEnvelope.mockReturnValue(of([row(next)]));
      api.deleteEnvelope.mockReturnValue(
        stage === 'flag off' ? throwError(() => ({ status: 403 })) : of(true),
      );
      if (stage === 'seed') service.update(row(0, 'draft'));
      if (stage === 'other reader') appStorage.setIdentity(b);
      await service.remove(id);
      await vi.advanceTimersByTimeAsync(2000);
      expect(api.deleteEnvelope).toHaveBeenCalledTimes(
        stage === 'seed' || stage === 'other reader' ? 0 : 1,
      );
      expect(api.getEnvelope).toHaveBeenCalledTimes(stage === 'other reader' ? 0 : 1);
      expect(api.postEnvelope).not.toHaveBeenCalled();
      expect(service.active()?.id).toBe(stage === 'other reader' ? 7 : next);
    },
  );

  it.each(['created', 'deleted'])('reports an unanswered action once (%s)', async (action) => {
    const { service, api } = make(7);
    const call = action === 'deleted' ? api.deleteEnvelope : api.postEnvelope;
    const pending = new Subject<ChartWatchlist>();
    call.mockReturnValueOnce(pending);
    const request = action === 'deleted' ? service.remove(7) : service.create('Wait');
    await vi.advanceTimersByTimeAsync(65000);
    expect.soft(service.saving()).toBe(false);
    pending.next(row(9));
    await request;
    expect(call).toHaveBeenCalledOnce();
    expect(service.active()?.id).toBe(7);
    expect(service.actionError()).toBe(`The watchlist could not be ${action}. Try again.`);
  });

  it.each([0, 503])(
    'keeps a failed edit after panel close and reopen and saves only the newest text (%i)',
    async (status) => {
      const { service, api } = make(7);
      api.putEnvelope.mockReturnValueOnce(throwError(() => ({ status })));
      service.update(row(7, 'first'));
      await vi.advanceTimersByTimeAsync(600);
      service.flush();
      await service.load();
      expect.soft(service.active()?.name).toBe('first');
      await vi.advanceTimersByTimeAsync(1499);
      expect(api.putEnvelope).toHaveBeenCalledOnce();
      expect(service.hasUnsaved()).toBe(true);
      service.update(row(7, 'second'));
      service.update(row(7, 'last'));
      await vi.advanceTimersByTimeAsync(65000);
      expect(api.putEnvelope.mock.calls.map(([, body]) => body.name)).toEqual(['first', 'last']);
      expect(service.hasUnsaved()).toBe(false);
    },
  );

  it('backs off once per list through the 30 second cap, including an unanswered request', async () => {
    const { service, api } = make(7);
    api.putEnvelope
      .mockReturnValueOnce(new Subject())
      .mockReturnValue(throwError(() => ({ status: 500 })));
    service.update(row(7, 'slow'));
    await vi.advanceTimersByTimeAsync(600 + 15000);
    let calls = 1;
    for (const wait of [1500, 3000, 6000, 12000, 24000, 30000, 30000]) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(api.putEnvelope).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.putEnvelope).toHaveBeenCalledTimes(++calls);
    }
    expect(service.hasUnsaved()).toBe(true);
  });

  it('keeps a refusal until Try again, including on panel close and pagehide', async () => {
    const { service, api, sendOnUnload } = make(7);
    api.putEnvelope.mockReturnValueOnce(throwError(() => ({ status: 403 })));
    service.update(row(7, 'held'));
    await vi.advanceTimersByTimeAsync(600);
    service.flush();
    window.dispatchEvent(new Event('pagehide'));
    await service.load();
    await vi.advanceTimersByTimeAsync(65000);
    expect(api.putEnvelope).toHaveBeenCalledOnce();
    expect(sendOnUnload).not.toHaveBeenCalled();
    expect.soft(service.active()?.name).toBe('held');
    expect(service.hasUnsaved()).toBe(true);
    service.retryUnsaved();
    service.retryUnsaved();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.putEnvelope).toHaveBeenCalledTimes(2);
    expect(service.hasUnsaved()).toBe(false);
  });

  it.each(['stored', 'edited', 'absent', 'read fails'])(
    'checks the default list before repeating a lost create (%s)',
    async (state) => {
      const { service, api } = make(0);
      api.postEnvelope.mockReturnValueOnce(throwError(() => ({ status: 0 })));
      if (state === 'read fails')
        api.getEnvelope.mockReturnValueOnce(throwError(() => ({ status: 503 })));
      api.getEnvelope.mockReturnValue(of([state === 'absent' ? row(0) : row(52, 'first')]));
      service.update(row(0, 'first'));
      await vi.advanceTimersByTimeAsync(600);
      if (state === 'edited') service.update(row(0, 'latest'));
      await vi.advanceTimersByTimeAsync(65000);
      expect(api.getEnvelope).toHaveBeenCalledTimes(state === 'read fails' ? 2 : 1);
      expect(api.postEnvelope).toHaveBeenCalledTimes(state === 'absent' ? 2 : 1);
      expect(service.active()?.id).toBe(state === 'absent' ? 19 : 52);
      expect(api.putEnvelope.mock.calls.map(([path, body]) => [path, body.name])).toEqual(
        state === 'edited' ? [['/chart-watchlist/52', 'latest']] : [],
      );
      expect(service.hasUnsaved()).toBe(false);
    },
  );

  it('serializes writes and ignores a stale list response spanning two successful saves', async () => {
    const { service, api } = make(7);
    const read = new Subject<ChartWatchlist[]>(),
      saving = new Subject<ChartWatchlist>();
    api.getEnvelope.mockReturnValueOnce(read);
    api.putEnvelope.mockReturnValueOnce(saving);
    const loading = service.load();
    service.update(row(7, 'old'));
    await vi.advanceTimersByTimeAsync(600);
    service.update(row(7, 'latest'));
    await vi.advanceTimersByTimeAsync(600);
    expect(api.putEnvelope).toHaveBeenCalledOnce();
    saving.next(row(7, 'old'));
    await vi.advanceTimersByTimeAsync(700);
    read.next([row(7)]);
    await loading;
    expect(api.putEnvelope).toHaveBeenCalledTimes(2);
    expect(service.active()?.name).toBe('latest');
  });

  it.each(['debounce', 'backoff', 'seed', 'reader', 'flag off'])(
    'flushes stored edits just once on page close (%s)',
    async (stage) => {
      const id = stage === 'seed' ? 0 : 7;
      const { service, api, sendOnUnload } = make(id, stage !== 'flag off');
      service.update(row(id, 'last'));
      if (stage === 'backoff') {
        api.putEnvelope.mockReturnValueOnce(throwError(() => ({ status: 0 })));
        await vi.advanceTimersByTimeAsync(600);
      }
      if (stage === 'reader') appStorage.setIdentity(b);
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pagehide'));
      if (stage === 'debounce' || stage === 'backoff') {
        expect(sendOnUnload).toHaveBeenCalledExactlyOnceWith(
          '/chart-watchlist/7',
          'PUT',
          expect.objectContaining({ name: 'last', sections: row(7).sections }),
        );
        await vi.advanceTimersByTimeAsync(2000);
        expect(api.putEnvelope).toHaveBeenCalledTimes(stage === 'backoff' ? 1 : 0);
      } else expect(sendOnUnload).not.toHaveBeenCalled();
    },
  );

  it('keeps a missing list and its refusal when another list recovers', async () => {
    const { service, api } = make(7);
    const other = { ...row(8), isActive: false };
    service.lists.set([row(7), other]);
    api.getEnvelope.mockReturnValue(of([other]));
    api.putEnvelope
      .mockReturnValueOnce(throwError(() => ({ status: 403 })))
      .mockReturnValueOnce(throwError(() => ({ status: 500 })));
    service.update(row(7, 'held'));
    service.update({ ...other, name: 'retry' });
    await vi.advanceTimersByTimeAsync(600);
    await service.load();
    expect(service.active()?.name).toBe('held');
    await vi.advanceTimersByTimeAsync(1500);
    expect(api.putEnvelope.mock.calls.map(([, body]) => body.name)).toEqual([
      'held',
      'retry',
      'retry',
    ]);
    expect(service.hasUnsaved()).toBe(true);
    service.retryUnsaved();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.putEnvelope.mock.calls[3][1].name).toBe('held');
    expect(service.hasUnsaved()).toBe(false);
  });

  it('does not repeat an explicit refusal that arrived in a session gap', async () => {
    const { service, api } = make(7);
    const pending = new Subject<ChartWatchlist>();
    api.putEnvelope.mockReturnValueOnce(pending);
    service.update(row(7, 'held'));
    service.flush();
    appStorage.setIdentity(null);
    pending.error({ status: 403 });
    await vi.advanceTimersByTimeAsync(1000);
    appStorage.setIdentity(a);
    await vi.advanceTimersByTimeAsync(65000);
    expect(api.putEnvelope).toHaveBeenCalledOnce();
    expect(service.hasUnsaved()).toBe(true);
  });

  it('keeps the notice while the adopted default still needs the latest edit', async () => {
    const { service, api } = make(0);
    api.postEnvelope.mockReturnValueOnce(throwError(() => ({ status: 0 })));
    api.getEnvelope.mockReturnValue(of([row(52, 'first')]));
    const pending = new Subject<ChartWatchlist>();
    api.putEnvelope.mockReturnValueOnce(pending);
    service.update(row(0, 'first'));
    await vi.advanceTimersByTimeAsync(600);
    service.update(row(0, 'latest'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.putEnvelope).toHaveBeenCalledOnce();
    expect(service.hasUnsaved()).toBe(true);
    pending.next(row(52, 'latest'));
    await vi.advanceTimersByTimeAsync(0);
    expect(service.hasUnsaved()).toBe(false);
  });

  it.each(['normal', 'reader', 'flag off'])('shows no unsaved notice for %s', async (stage) => {
    const { service, api } = make(7, stage !== 'flag off');
    if (stage !== 'normal')
      api.putEnvelope.mockReturnValueOnce(throwError(() => ({ status: 503 })));
    service.update(row(7, 'private'));
    await vi.advanceTimersByTimeAsync(600);
    if (stage === 'reader') {
      appStorage.setIdentity(b);
      const other = make(7).service;
      await other.load();
      expect(other.active()?.name).toBe('Default');
      expect(other.hasUnsaved?.() ?? false).toBe(false);
    }
    await vi.advanceTimersByTimeAsync(65000);
    expect(api.putEnvelope).toHaveBeenCalledOnce();
    expect(service.hasUnsaved?.() ?? false).toBe(false);
  });
  it.each(
    [0, 7].flatMap((id) =>
      ['timer', 'close'].flatMap((trigger) =>
        ['switch', 'person', 'same', 'resume', 'gap to B', 'flag off'].map(
          (stage) => [id, trigger, stage] as const,
        ),
      ),
    ),
  )('list %i saves on %s (%s)', async (id, trigger, stage) => {
    const { service, api } = make(id, stage !== 'flag off');
    service.update(row(id, 'last edit'));
    const gap = stage === 'resume' || stage === 'gap to B';
    appStorage.setIdentity(
      gap ? null : stage === 'same' ? { ...a } : stage === 'person' ? { ...a, userKey: 'u12' } : b,
    );
    if (trigger === 'close') service.flush();
    await vi.advanceTimersByTimeAsync(1000);
    if (gap) {
      expect.soft(api.postEnvelope).not.toHaveBeenCalled();
      expect.soft(api.putEnvelope).not.toHaveBeenCalled();
      appStorage.setIdentity(stage === 'resume' ? a : b);
    }
    await vi.advanceTimersByTimeAsync(65000);
    const allowed = ['flag off', 'same', 'resume'].includes(stage);
    expect.soft(api.postEnvelope).toHaveBeenCalledTimes(Number(allowed && id === 0));
    expect.soft(api.putEnvelope).toHaveBeenCalledTimes(Number(allowed && id !== 0));
    if (allowed) {
      const call = (id === 0 ? api.postEnvelope : api.putEnvelope).mock.calls[0];
      expect(call?.[1]).toMatchObject({ name: 'last edit', sections: row(id).sections });
      expect(service.active()?.id).toBe(id || 19);
    }
    expect(api.deleteEnvelope).not.toHaveBeenCalled();
  });
  it.each(
    [0, 7].flatMap((id) =>
      ['same', 'other', 'failed again', 'edit', 'reopen'].map((stage) => [id, stage] as const),
    ),
  )('retries a failed gap write once for the original list %i (%s)', async (id, stage) => {
    const { service, api } = make(id);
    const request = id === 0 ? api.postEnvelope : api.putEnvelope;
    const pending = new Subject<unknown>();
    request.mockReturnValueOnce(pending);
    service.update(row(id, 'original change'));
    service.flush();
    if (stage === 'edit') service.update(row(id, 'latest'));
    appStorage.setIdentity(null);
    pending.error(new Error('offline'));
    await vi.advanceTimersByTimeAsync(4000);
    expect(request).toHaveBeenCalledOnce();
    expect(service.error()).toBeNull();
    if (stage === 'failed again')
      request.mockReturnValueOnce(throwError(() => new Error('still offline')));
    appStorage.setIdentity(stage === 'other' ? b : a);
    if (stage === 'reopen') await service.load();
    await vi.advanceTimersByTimeAsync(65000);
    expect(request).toHaveBeenCalledTimes(stage === 'other' ? 1 : 2);
    if (stage === 'other') return;
    expect(request.mock.calls[1][1].name).toBe(stage === 'edit' ? 'latest' : 'original change');
    if (stage === 'failed again') expect(service.error()).toContain('still offline');
    else expect(service.active()?.id).toBe(id || 19);
  });

  it.each(['create', 'delete', 'activate', 'edit', 'load', 'quotes', 'hotlist'])(
    'drops old-panel %s after the organisation switch',
    async (action) => {
      const { service, api } = make(7);
      appStorage.setIdentity(b);
      if (action === 'create') await service.create('Private', row(7));
      if (action === 'delete') await service.remove(7);
      if (action === 'activate') await service.activate(7);
      if (action === 'edit') service.update(row(7, 'Private'));
      if (action === 'load') await service.load();
      if (action === 'quotes') await service.quotes(['EURUSD']).catch(() => undefined);
      if (action === 'hotlist') await service.hotlist('spread').catch(() => undefined);
      service.flush();
      await vi.advanceTimersByTimeAsync(2000);
      for (const call of Object.values(api)) expect.soft(call).not.toHaveBeenCalled();
    },
  );
  it.each(['seed', 'create', 'load', 'error'])(
    'does not apply a late %s or start a follow-up under B',
    async (kind) => {
      const { service, api } = make(0);
      const pending = new Subject<unknown>();
      api.postEnvelope.mockReturnValueOnce(pending);
      api.getEnvelope.mockReturnValueOnce(pending);
      let request: Promise<unknown> | undefined;
      if (kind === 'create') request = service.create('Private');
      else if (kind === 'load') request = service.load();
      else {
        service.update(row(0, 'before'));
        service.flush();
        service.update(row(0, 'latest'));
      }
      appStorage.setIdentity(b);
      if (kind === 'error') pending.error(new Error('Private error'));
      else pending.next(kind === 'load' ? [row(51)] : row(51));
      pending.complete();
      await request;
      await vi.advanceTimersByTimeAsync(2000);
      expect.soft(service.active()?.id).toBe(0);
      expect.soft(service.error()).toBeNull();
      expect.soft(api.postEnvelope).toHaveBeenCalledTimes(kind === 'load' ? 0 : 1);
      expect(api.putEnvelope).not.toHaveBeenCalled();
    },
  );
  it.each([a, b])(
    'adopts a seeded id once after a gap without losing later edits (%j)',
    async (next) => {
      const { service, api } = make(0);
      const pending = new Subject<ChartWatchlist>();
      api.postEnvelope.mockReturnValueOnce(pending);
      service.update(row(0, 'first'));
      service.flush();
      service.update(row(0, 'second'));
      appStorage.setIdentity(null);
      pending.next(row(51, 'first'));
      pending.complete();
      await vi.advanceTimersByTimeAsync(900);
      appStorage.setIdentity(next);
      api.getEnvelope.mockReturnValueOnce(of([row(51, 'first')]));
      await service.load();
      await vi.advanceTimersByTimeAsync(65000);
      expect.soft(service.active()?.name).toBe('second');
      expect.soft(service.active()?.id).toBe(next === a ? 51 : 0);
      expect(api.postEnvelope).toHaveBeenCalledOnce();
      expect.soft(api.putEnvelope).toHaveBeenCalledTimes(next === a ? 1 : 0);
      if (next === a)
        expect(api.putEnvelope.mock.calls[0]?.slice(0, 2)).toMatchObject([
          '/chart-watchlist/51',
          { name: 'second' },
        ]);
    },
  );
  it.each([0, 7])(
    'keeps the newest queued list %i when the panel reopens after a session gap',
    async (id) => {
      const { service, api } = make(id);
      service.update(row(id, 'last edit'));
      appStorage.setIdentity(null);
      service.flush();
      await vi.advanceTimersByTimeAsync(900);
      expect.soft(api.postEnvelope).not.toHaveBeenCalled();
      expect.soft(api.putEnvelope).not.toHaveBeenCalled();
      appStorage.setIdentity(a);
      await service.load();
      expect.soft(service.active()?.name).toBe('last edit');
      service.update(row(id, 'newest'));
      await vi.advanceTimersByTimeAsync(15000);
      const calls = [...api.postEnvelope.mock.calls, ...api.putEnvelope.mock.calls];
      expect(calls.map((c) => c[1].name)).toEqual(['newest']);
    },
  );
});
