import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import type { PineCatalog, ScriptLibraryDto } from '@core/api/scripting.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ScriptingApiError, ScriptingService } from '@core/services/scripting.service';
import { readCachedCatalog, writeCachedCatalog } from './catalog-cache';

/** `forbidden`: this person may not read the catalog (no `access.viewer`, or the engine refused): never asked again. */
export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'offline' | 'forbidden';

/** The key of `GET scripting/catalog` AND `GET scripting/libraries` (engine endpoint map: both `access.viewer`). */
export const CATALOG_READ_KEY = Permission.AccessViewer;

/** A refusal (401/403): asking again on the next page would only be refused again. */
function isRefusal(e: unknown): boolean {
  return e instanceof ScriptingApiError && (e.httpStatus === 401 || e.httpStatus === 403);
}

/**
 * The language catalog and the importable libraries, shared by every editor on the page.
 *
 * The catalog loads once per session: the cached copy (IndexedDB) first, so completion works
 * immediately, then a revalidation against the engine with the cached `version` — a 304 keeps
 * the cache. When the engine is unreachable the editors run on the bundled name list.
 *
 * Both reads need `access.viewer`. Someone without it (a Research Studio-only role reaching the Pine feature editor)
 * is never sent to them — every studio page used to log two 403s — and a refusal from the engine is remembered for
 * the session (until the person's permissions change), so it is not asked again page after page. The editor works
 * without the catalog: highlighting, the bundled name list and the engine's own diagnostics.
 */
@Injectable({ providedIn: 'root' })
export class PineCatalogService {
  private readonly scripting = inject(ScriptingService);
  private readonly auth = inject(AuthService);

  readonly catalog = signal<PineCatalog | null>(null);
  readonly status = signal<CatalogStatus>('idle');
  readonly libraries = signal<readonly ScriptLibraryDto[]>([]);

  private catalogLoad: Promise<void> | null = null;
  private lastCatalogAttempt = 0;
  private librariesLoaded = false;
  private librariesLoad: Promise<void> | null = null;
  /** The permission set a refusal was received under: a different set (re-sign-in, new grant) may ask again. */
  private refusedFor: string | null = null;
  private librariesRefusedFor: string | null = null;

  /** True when this person may read the catalog and the libraries, and the engine has not refused them. */
  canRead(): boolean {
    return this.auth.hasPermission(CATALOG_READ_KEY);
  }

  private permissionKey(): string {
    return [...this.auth.permissions()].sort().join(',');
  }

  /** Starts loading the catalog if nothing has been loaded (retries at most once a minute). */
  ensureLoaded(): void {
    if (this.status() === 'ready' || this.catalogLoad) return;
    if (!this.canRead() || this.refusedFor === this.permissionKey()) {
      this.status.set('forbidden');
      return;
    }
    if (this.status() === 'offline' && Date.now() - this.lastCatalogAttempt < 60_000) return;
    this.lastCatalogAttempt = Date.now();
    this.status.set('loading');
    this.catalogLoad = this.loadCatalog().finally(() => (this.catalogLoad = null));
  }

  private async loadCatalog(): Promise<void> {
    let cached = this.catalog();
    if (!cached) {
      cached = await readCachedCatalog();
      if (cached && !this.catalog()) this.catalog.set(cached);
    }
    try {
      const fresh = await firstValueFrom(this.scripting.getCatalog(cached?.version ?? null));
      if (fresh) {
        this.catalog.set(fresh);
        void writeCachedCatalog(fresh);
      }
      this.status.set('ready');
    } catch (e) {
      if (isRefusal(e)) {
        this.refusedFor = this.permissionKey();
        this.status.set(this.catalog() ? 'ready' : 'forbidden');
        return;
      }
      this.status.set(this.catalog() ? 'ready' : 'offline');
    }
  }

  /** Loads the library list once (for `import` completion and export docs). */
  ensureLibraries(): void {
    if (this.librariesLoaded || this.librariesLoad) return;
    if (!this.canRead() || this.librariesRefusedFor === this.permissionKey()) return;
    this.librariesLoad = this.refreshLibraries().finally(() => (this.librariesLoad = null));
  }

  /** Re-reads the library list — after a library is published or deleted. */
  async refreshLibraries(): Promise<void> {
    try {
      const list = await firstValueFrom(this.scripting.listLibraries());
      this.libraries.set(list);
      this.librariesLoaded = true;
    } catch (e) {
      // Completion simply has no library names; a refusal is not asked again this session.
      if (isRefusal(e)) this.librariesRefusedFor = this.permissionKey();
    }
  }
}
