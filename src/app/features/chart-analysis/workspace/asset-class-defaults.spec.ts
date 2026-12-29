import { Injector } from '@angular/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { appStorage } from '@core/storage/app-storage';
import { ChartPrefsService } from './chart-prefs.service';
import {
  ASSET_CLASS_DEFAULTS_KEY,
  AssetClassDefaultsService,
  defaultOnSwitch,
  parseAssetClassDefaults,
} from './asset-class-defaults';

describe('US07 and C15 · syncing asset class defaults', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    appStorage.setIdentity({ userKey: 'u64', tenantId: 7 });
    appStorage.clear();
  });
  afterEach(() => {
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });

  it.each(['last', 'one of two', 'set', 'flag off'])(
    'persists a default against a server that refuses null (%s)',
    async (stage) => {
      const enabled = stage !== 'flag off';
      const fx = { resolution: '60' };
      const other = { Crypto: { templateId: 'study-A' } };
      let stored = JSON.stringify(
        stage === 'one of two' ? { Fx: fx, ...other } : stage === 'set' ? {} : { Fx: fx },
      );
      const setPreference = vi.fn((key: string, value: string | null) => {
        if (value === null) return of({ status: false, data: null });
        stored = value;
        return of({ status: true, data: { key, value } });
      });
      const remote = {
        preferences: () =>
          of({ status: true, data: [{ key: ASSET_CLASS_DEFAULTS_KEY, value: stored }] }),
        setPreference,
        sendOnUnload: vi.fn(),
      };
      const open = async () => {
        const injector = Injector.create({
          providers: [
            AssetClassDefaultsService,
            ChartPrefsService,
            {
              provide: FeatureFlagsService,
              useValue: { isOn: (key: string) => enabled && key === 'chart-readability' },
            },
            { provide: ChartLayoutsService, useValue: remote },
          ],
        });
        const defaults = injector.get(AssetClassDefaultsService);
        await injector.get(ChartPrefsService).hydrate();
        defaults.reload();
        return { defaults, close: () => injector.destroy() };
      };
      const expected = stage === 'set' ? { Fx: fx } : stage === 'one of two' ? other : {};
      const first = await open();
      try {
        first.defaults.set('Fx', 'resolution', stage === 'set' ? '60' : undefined);
        await vi.advanceTimersByTimeAsync(900);
        expect(first.defaults.defaults()).toEqual(expected);
        if (!enabled) {
          expect(setPreference).toHaveBeenCalledExactlyOnceWith(ASSET_CLASS_DEFAULTS_KEY, null);
          return;
        }
        expect
          .soft(setPreference)
          .toHaveBeenCalledExactlyOnceWith(ASSET_CLASS_DEFAULTS_KEY, JSON.stringify(expected));
        await vi.advanceTimersByTimeAsync(45000);
        expect.soft(setPreference).toHaveBeenCalledOnce();
        expect.soft(JSON.parse(stored)).toEqual(expected);
      } finally {
        first.close();
      }
      appStorage.clear();
      const reopened = await open();
      try {
        expect(reopened.defaults.defaults()).toEqual(expected);
        await vi.advanceTimersByTimeAsync(32000);
        expect(setPreference).toHaveBeenCalledOnce();
      } finally {
        reopened.close();
      }
    },
  );
});

describe('US07 per-asset-class defaults', () => {
  it('keeps only valid classes, timeframes and template ids', () => {
    expect(
      parseAssetClassDefaults(
        JSON.stringify({
          Crypto: { resolution: '240', templateId: 't1' },
          Fx: { resolution: '7s' },
          Bogus: { resolution: '60' },
        }),
      ),
    ).toEqual({ Crypto: { resolution: '240', templateId: 't1' } });
    expect(parseAssetClassDefaults('not json')).toEqual({});
    expect(parseAssetClassDefaults(null)).toEqual({});
  });

  it('applies on a switch into another class with nothing remembered — never between two of one class', () => {
    const d = { Crypto: { resolution: '240' as const } };
    expect(defaultOnSwitch(d, 'Fx', 'Crypto', false)).toEqual({ resolution: '240' });
    expect(defaultOnSwitch(d, 'Crypto', 'Crypto', false)).toBeNull();
    expect(defaultOnSwitch(d, 'Fx', 'Crypto', true)).toBeNull();
    expect(defaultOnSwitch(d, 'Crypto', 'Fx', false)).toBeNull();
    expect(defaultOnSwitch(d, 'Fx', null, false)).toBeNull();
  });
});
