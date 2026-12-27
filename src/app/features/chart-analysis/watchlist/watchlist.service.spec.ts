import { Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import { ApiService } from '@core/api/api.service';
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
  const api = {
    getEnvelope: vi.fn().mockReturnValue(of([row(id)])),
    postEnvelope: vi.fn().mockReturnValue(of(row(19, 'Created'))),
    putEnvelope: vi.fn().mockReturnValue(of(row(id))),
    deleteEnvelope: vi.fn().mockReturnValue(of(null)),
  };
  const service = Injector.create({
    providers: [
      { provide: ApiService, useValue: api },
      {
        provide: FeatureFlagsService,
        useValue: { isOn: (key: string) => enabled && key === 'chart-readability' },
      },
      WatchlistService,
    ],
  }).get(WatchlistService);
  service.lists.set([row(id)]);
  return { service, api };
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
