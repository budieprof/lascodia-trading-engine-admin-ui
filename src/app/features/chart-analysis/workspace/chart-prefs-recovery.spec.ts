import { Injector } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { NotificationService } from '@core/notifications/notification.service';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { appStorage } from '@core/storage/app-storage';
import { ChartPrefsService, SYNCED_PREF_KEYS } from './chart-prefs.service';

const reader = { userKey: 'u22', tenantId: 8 };
const key = 'lascodia.chart.studyTemplates.v1';
const modes = 'lascodia.chart.modes.v1';
const offline = throwError(() => new Error('offline'));
const documents = new Set<ReturnType<typeof make>>();

function make(server: string | null, setting = key, enabled = true) {
  const setPreference = vi
    .fn()
    .mockImplementation((key: string, value: string | null) =>
      of({ status: true, data: { key, value } }),
    );
  const sendOnUnload = vi.fn(() => true);
  const warning = vi.fn();
  const injector = Injector.create({
    providers: [
      ChartPrefsService,
      { provide: FeatureFlagsService, useValue: { isOn: () => enabled } },
      { provide: NotificationService, useValue: { warning } },
      {
        provide: ChartLayoutsService,
        useValue: {
          preferences: () =>
            of({ status: true, data: server === null ? [] : [{ key: setting, value: server }] }),
          setPreference,
          sendOnUnload,
        },
      },
    ],
  });
  const result = {
    prefs: injector.get(ChartPrefsService),
    setPreference,
    sendOnUnload,
    warning,
    close: () => injector.destroy(),
  };
  return result;
}

function open(server: string | null, setting = key, enabled = true) {
  const doc = make(server, setting, enabled);
  documents.add(doc);
  return doc;
}
function close(doc: ReturnType<typeof make>) {
  doc.close();
  documents.delete(doc);
}
function visible(state: 'visible' | 'hidden') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}
describe('C15 · unconfirmed preference recovery', () => {
  it('does not replay the old offline edit after another tab confirms a newer value', async () => {
    const older = open('base');
    await older.prefs.hydrate();
    older.setPreference.mockReturnValue(offline);
    older.prefs.setItem(key, 'old');
    await vi.advanceTimersByTimeAsync(900);
    const newer = open('base');
    await newer.prefs.hydrate();
    newer.prefs.setItem(key, 'latest');
    await vi.advanceTimersByTimeAsync(17000);
    expect(newer.setPreference).toHaveBeenCalledExactlyOnceWith(key, 'latest');
    expect(older.setPreference).toHaveBeenCalledExactlyOnceWith(key, 'old');
    window.dispatchEvent(new Event('pagehide'));
    expect(older.sendOnUnload).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    appStorage.setIdentity(reader);
    appStorage.clear();
  });
  afterEach(() => {
    for (const doc of documents) close(doc);
    vi.restoreAllMocks();
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });

  it.each(SYNCED_PREF_KEYS)(
    'recovers an offline edit to %s once, then accepts a later remote edit',
    async (setting) => {
      const first = open('base', setting);
      await first.prefs.hydrate();
      first.setPreference.mockReturnValue(offline);
      first.prefs.setItem(setting, 'mine');
      await vi.advanceTimersByTimeAsync(900);
      expect(first.setPreference).toHaveBeenCalledOnce();
      close(first);
      const restored = open('base', setting);
      await restored.prefs.hydrate();
      expect(restored.prefs.getItem(setting)).toBe('mine');
      await vi.advanceTimersByTimeAsync(32000);
      expect(restored.setPreference).toHaveBeenCalledExactlyOnceWith(setting, 'mine');
      expect(restored.warning).not.toHaveBeenCalled();
      close(restored);
      const last = open('later', setting);
      await last.prefs.hydrate();
      expect(last.prefs.getItem(setting)).toBe('later');
      expect(last.warning).not.toHaveBeenCalled();
    },
  );

  for (const value of ['mine', null]) {
    it.each(['unload', 'hide', 'conflict', 'confirmed', 'unknown'])(
      'reconciles ' + String(value) + ' on %s',
      async (stage) => {
        const first = open('base');
        if (stage !== 'unknown') await first.prefs.hydrate();
        first.setPreference.mockReturnValue(offline);
        if (value === null) first.prefs.removeItem(key);
        else first.prefs.setItem(key, value);
        await vi.advanceTimersByTimeAsync(1000);
        if (stage === 'hide') {
          visible('hidden');
          first.setPreference.mockReturnValue(of({ status: true, data: { key, value } }));
          visible('visible');
          await vi.advanceTimersByTimeAsync(1000);
          expect(first.setPreference.mock.calls).toEqual([
            [key, value],
            [key, value],
          ]);
          await vi.advanceTimersByTimeAsync(20000);
          expect(first.setPreference).toHaveBeenCalledTimes(2);
          return;
        }
        if (stage === 'unload') {
          window.dispatchEvent(new Event('pagehide'));
          expect(first.sendOnUnload).toHaveBeenCalledExactlyOnceWith(
            '/chart/preferences/' + key,
            'PUT',
            { value },
          );
        }
        close(first);
        const conflict = stage === 'conflict' || stage === 'unknown';
        const next = open(conflict ? 'theirs' : stage === 'confirmed' ? value : 'base');
        await next.prefs.hydrate();
        await next.prefs.hydrate();
        expect(next.prefs.getItem(key)).toBe(conflict ? 'theirs' : value);
        expect(next.warning).toHaveBeenCalledTimes(Number(conflict));
        if (conflict) expect(next.warning.mock.calls[0][0]).toMatch(/study templates/i);
        await vi.advanceTimersByTimeAsync(22000);
        expect(next.setPreference.mock.calls).toEqual(stage === 'unload' ? [[key, value]] : []);
      },
    );
  }

  it.each(['older success', 'wrong echo', 'newer tab'])(
    'does not clear newer work on %s',
    async (stage) => {
      const first = open('old');
      await first.prefs.hydrate();
      const reply = new Subject<unknown>();
      first.setPreference.mockReturnValueOnce(reply);
      first.prefs.setItem(key, 'first');
      await vi.advanceTimersByTimeAsync(900);
      const newer = stage === 'newer tab' ? open('old') : first;
      if (newer !== first) await newer.prefs.hydrate();
      newer.prefs.setItem(key, 'new');
      if (stage === 'wrong echo') {
        newer.setPreference.mockReturnValueOnce(
          of({ status: true, data: { key, value: 'wrong' } }),
        );
        await vi.advanceTimersByTimeAsync(900);
      }
      reply.next({ status: true, data: { key, value: 'first' } });
      close(first);
      if (first !== newer) close(newer);
      const restored = open(stage === 'newer tab' ? 'old' : 'first');
      await restored.prefs.hydrate();
      expect(restored.prefs.getItem(key)).toBe('new');
      await vi.advanceTimersByTimeAsync(1000);
      expect(restored.setPreference).toHaveBeenCalledExactlyOnceWith(key, 'new');
    },
  );

  it.each(['staged', 'released'])(
    'keeps the ordinary layout save boundary for %s modes',
    async (stage) => {
      const first = open('old', modes);
      await first.prefs.hydrate();
      first.prefs.setItem(modes, 'focus', true);
      if (stage === 'released') first.prefs.syncStagedModes();
      close(first);
      const restored = open('old', modes);
      await restored.prefs.hydrate();
      expect(restored.prefs.getItem(modes)).toBe('focus');
      await vi.advanceTimersByTimeAsync(2000);
      expect(restored.setPreference.mock.calls).toEqual(
        stage === 'released' ? [[modes, 'focus']] : [],
      );
    },
  );

  it.each(['other reader', 'quota', 'flag off'])('isolates recovery for %s', async (stage) => {
    const first = open('base', key, stage !== 'flag off');
    await first.prefs.hydrate();
    if (stage === 'quota')
      vi.spyOn(appStorage, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });
    first.setPreference.mockReturnValue(offline);
    expect(() => first.prefs.setItem(key, 'mine')).not.toThrow();
    await vi.advanceTimersByTimeAsync(900);
    expect(first.setPreference).toHaveBeenCalledExactlyOnceWith(key, 'mine');
    close(first);
    if (stage === 'other reader') appStorage.setIdentity({ ...reader, tenantId: 10 });
    const restored = open('base', key, stage !== 'flag off');
    await restored.prefs.hydrate();
    expect(restored.prefs.getItem(key)).toBe('base');
    await vi.advanceTimersByTimeAsync(1200);
    expect(restored.setPreference).not.toHaveBeenCalled();
    expect(restored.warning).not.toHaveBeenCalled();
  });
});
