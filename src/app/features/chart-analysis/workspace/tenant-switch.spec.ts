import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '@core/auth/auth.service';
import { SessionSyncService } from '@core/auth/session-sync.service';
import { BrowserLocation } from '@core/browser/browser-location';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { ChartLayoutsService } from '@core/services/chart-layouts.service';
import { appStorage } from '@core/storage/app-storage';
import { bffSession } from '@core/testing/bff-fixtures';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { ModeStore } from './modes/mode-store.service';
import { ChartWorkspaceSync, WORKSPACE_CACHE_KEY } from './workspace-sync.service';

ensureTestBed();

describe('Chart layout saves during an organisation switch', () => {
  const first = bffSession({ idleTimeoutSeconds: 0 });
  const second = bffSession({
    activeTenant: { id: 4, slug: 'second', name: 'Second', kind: 'Customer' },
    idleTimeoutSeconds: 0,
  });
  const state = { v: 3, symbol: 'EURUSD' } as const;
  const layout = { id: 7, name: 'Chart', version: 2, state };
  const ok = (data: unknown) => of({ status: true, data });
  const layouts = {
    active: () => ok(layout),
    list: () => ok([layout]),
    create: vi.fn(() => ok(layout)),
    update: vi.fn(() => ok({ ...layout, version: 3 })),
    sendOnUnload: vi.fn(),
  };
  const announce = vi.fn(() => appStorage.namespace);
  const leave = vi.fn(() => appStorage.namespace);
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: RUNTIME_CONFIG,
          useValue: { apiBaseUrl: '', featureFlags: { bffAuth: true, 'chart-readability': true } },
        },
        { provide: Router, useValue: { url: '/chart', events: new Subject() } },
        {
          provide: SessionSyncService,
          useValue: {
            start: vi.fn(),
            noteSessionAtStartup: vi.fn(),
            markLeaving: vi.fn(),
            announceTenantSwitch: announce,
          },
        },
        { provide: BrowserLocation, useValue: { assign: leave } },
        { provide: ChartLayoutsService, useValue: layouts },
        { provide: ModeStore, useValue: null },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    const init = auth.initialize();
    http.expectOne('/bff/session').flush(first);
    await init;
    appStorage.clear();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    appStorage.setIdentity(null);
    vi.useRealTimers();
  });

  it.each(['existing', 'new'])(
    'leaves the %s draft with A when its timer fires after switching to B',
    async (kind) => {
      const sync = TestBed.inject(ChartWorkspaceSync);
      if (kind === 'existing') await sync.load();
      sync.markDirty({ ...state, symbol: 'GBPUSD' });
      const original = appStorage.getItem(WORKSPACE_CACHE_KEY);
      expect(original).toContain('GBPUSD');
      const change = auth.switchTenant(4);
      http.expectOne('/bff/switch-tenant').flush(second);
      await expect(change).resolves.toBe('switched');
      expect.soft(announce).toHaveReturnedWith('lascodia.u12.t4.');
      expect.soft(leave).toHaveReturnedWith('lascodia.u12.t4.');

      // The old document is still alive until navigation completes.
      await vi.advanceTimersByTimeAsync(5000);
      sync['flushOnUnload']();
      expect.soft(layouts.update).not.toHaveBeenCalled();
      expect.soft(layouts.create).not.toHaveBeenCalled();
      expect.soft(layouts.sendOnUnload).not.toHaveBeenCalled();
      expect.soft(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBeNull();

      const back = auth.switchTenant(3);
      http.expectOne('/bff/switch-tenant').flush(first);
      await back;
      expect(appStorage.namespace).toBe('lascodia.u12.t3.');
      expect(appStorage.getItem(WORKSPACE_CACHE_KEY)).toBe(original);
    },
  );

  it('keeps the existing reader and sends its pending update once after a refused switch', async () => {
    const sync = TestBed.inject(ChartWorkspaceSync);
    await sync.load();
    sync.markDirty({ ...state, symbol: 'GBPUSD' });
    const change = auth.switchTenant(4);
    http.expectOne('/bff/switch-tenant').flush({}, { status: 403, statusText: 'Refused' });
    await expect(change).rejects.toMatchObject({ status: 403 });
    expect(announce).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(appStorage.namespace).toBe('lascodia.u12.t3.');
    await vi.advanceTimersByTimeAsync(5000);
    expect(layouts.update).toHaveBeenCalledTimes(1);
    expect(layouts.create).not.toHaveBeenCalled();
  });
});
