import { describe, expect, it, vi } from 'vitest';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { of, throwError } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import type { PineCatalog } from '@core/api/scripting.types';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { PineCatalogService } from './pine-catalog.service';

vi.mock('./catalog-cache', () => ({
  readCachedCatalog: () => Promise.resolve(null),
  writeCachedCatalog: () => Promise.resolve(),
}));

const CATALOG = { version: 'v1', functions: [] } as unknown as PineCatalog;

function make(held: string[], scripting: Partial<Record<keyof ScriptingService, unknown>>) {
  const perms = signal<readonly string[]>(held);
  const auth = {
    permissions: perms.asReadonly(),
    hasPermission: (k: string) => perms().includes(k),
  };
  const injector = Injector.create({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: ScriptingService, useValue: scripting },
      { provide: PineCatalogService, useClass: PineCatalogService },
    ],
  });
  const svc = runInInjectionContext(injector, () => injector.get(PineCatalogService));
  return { svc, perms };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('PineCatalogService (review 2026-12-16: no 403 noise on studio pages)', () => {
  it('never requests the catalog or libraries without access.viewer; the editor runs without them', async () => {
    const getCatalog = vi.fn(() => of(CATALOG));
    const listLibraries = vi.fn(() => of([]));
    const { svc } = make(['studio.read', 'studio.edit'], { getCatalog, listLibraries });
    svc.ensureLoaded();
    svc.ensureLibraries();
    await flush();
    expect(getCatalog).not.toHaveBeenCalled();
    expect(listLibraries).not.toHaveBeenCalled();
    expect(svc.status()).toBe('forbidden');
    expect(svc.catalog()).toBeNull();
  });

  it('loads both with access.viewer', async () => {
    const getCatalog = vi.fn(() => of(CATALOG));
    const listLibraries = vi.fn(() => of([]));
    const { svc } = make(['access.viewer'], { getCatalog, listLibraries });
    svc.ensureLoaded();
    svc.ensureLibraries();
    await flush();
    expect(getCatalog).toHaveBeenCalledTimes(1);
    expect(listLibraries).toHaveBeenCalledTimes(1);
    expect(svc.status()).toBe('ready');
  });

  it('a 403 is remembered: not asked again on the next page, but asked again once the permissions change', async () => {
    const refused = () => throwError(() => new ScriptingApiError('denied', '-403', null, 403));
    const getCatalog = vi.fn(refused);
    const listLibraries = vi.fn(refused);
    const { svc, perms } = make(['access.viewer'], { getCatalog, listLibraries });
    svc.ensureLoaded();
    svc.ensureLibraries();
    await flush();
    expect(svc.status()).toBe('forbidden');
    // The next studio page mounts another editor.
    svc.ensureLoaded();
    svc.ensureLibraries();
    await flush();
    expect(getCatalog).toHaveBeenCalledTimes(1);
    expect(listLibraries).toHaveBeenCalledTimes(1);
    // A new grant (different permission set) may ask again.
    perms.set(['access.viewer', 'access.operator']);
    svc.ensureLoaded();
    svc.ensureLibraries();
    await flush();
    expect(getCatalog).toHaveBeenCalledTimes(2);
    expect(listLibraries).toHaveBeenCalledTimes(2);
  });

  it('an unreachable engine is still retried (at most once a minute), unlike a refusal', async () => {
    const getCatalog = vi.fn(() => throwError(() => new ScriptingApiError('down', null, null, 0)));
    const { svc } = make(['access.viewer'], { getCatalog, listLibraries: () => of([]) });
    svc.ensureLoaded();
    await flush();
    expect(svc.status()).toBe('offline');
  });
});
