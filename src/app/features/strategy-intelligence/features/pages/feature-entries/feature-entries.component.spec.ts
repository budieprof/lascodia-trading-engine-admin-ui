import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, paged, typeInto } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureEntriesPageComponent } from './feature-entries.component';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';
import {
  FC_URL,
  fcDiagnosticSummary,
  fcStatus,
  fcSummary,
  fcVectorSummary,
} from '../../testing/feature-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${FC_URL}/entries/list`);

describe('FeatureEntriesPageComponent (catalogue filters in the URL, unknown never 0)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEntriesPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('reads every filter and the as-of from the URL and sends them to the engine', async () => {
    s = setupPi(FeatureEntriesPageComponent, {
      permissions: ['smx.read'],
      query: {
        kind: 'Studio',
        timing: 'Predictor',
        search: 'range',
        symbol: 'eurusd',
        timeframe: 'H1',
        asOf: '2026-12-01T00:00:00.000Z',
        all: 'true',
        page: '2',
      },
    });
    expect(s.q('rk-skeleton-table')).not.toBeNull();
    const req = s.http.expectOne(isList);
    const q = req.request.urlWithParams;
    for (const part of [
      'kind=Studio',
      'timing=Predictor',
      'search=range',
      'symbol=EURUSD',
      'timeframe=H1',
      'currentOnly=false',
      'currentPage=2',
    ])
      expect(q).toContain(part);
    expect(decodeURIComponent(q)).toContain('asOf=2026-12-01T00:00:00.000Z');
    req.flush(ok(paged([fcSummary()], 51, 2, 50)));
    await s.render();
    // the as-of view says so, with a way back to now
    expect(s.q('fc-ent-asof-chip')!.textContent).toContain(
      'Viewing as known at 1 Dec 2026, 00:00 UTC',
    );
    expect(s.q('fc-ent-now')).not.toBeNull();
    expect(s.q('fc-ent-total')!.textContent).toContain('51–51 of 51');
    expect(s.q('fc-ent-total')!.textContent).toContain('page 2 of 2');
  });

  it('rows: unknown trials "unknown", equivalents from the engine\'s scan state (not scanned vs none found), chips, primary link id', async () => {
    const store = new FeatureStatusStore(null as unknown as FeatureApiService);
    // The status says a scan ran: the console no longer guesses from it — each row's equivalentsState decides.
    store.state.set({ status: 'ready', data: fcStatus(), message: null });
    s = setupPi(FeatureEntriesPageComponent, {
      permissions: ['smx.read'],
      providers: [{ provide: FeatureStatusStore, useValue: store }],
    });
    s.http
      .expectOne(isList)
      .flush(ok(paged([fcSummary(), fcVectorSummary(), fcDiagnosticSummary()])));
    await s.render();
    const vector = s.q('fc-ent-row-42')!.textContent!;
    expect(vector).toContain('unknown');
    expect(s.q('fc-ent-eq-42')!.textContent).toContain('none found');
    expect(s.q('fc-ent-eq-42')!.textContent).not.toContain('not scanned');
    expect(s.q('fc-ent-eq-44')!.textContent).toContain('not scanned');
    expect(s.q('fc-ent-row-44')!.textContent).toContain('Diagnostic');
    expect(s.q('fc-ent-row-41')!.textContent).toContain('Serving agrees');
    expect(s.q('fc-ent-link-41')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/41',
    );
    // row preview: the summary as facts with the link to the feature
    s.q('fc-ent-preview-41')!.click();
    await s.render();
    expect(s.q('fc-ent-detail')!.textContent).toContain('studio:7:range_compression');
    expect(s.q('fc-ent-detail-open')!.getAttribute('href')).toBe(
      '/strategy-intelligence/features/entries/41',
    );
  });

  it('a scan that ran after the entry: equivalents 0 is "none"', async () => {
    const store = new FeatureStatusStore(null as unknown as FeatureApiService);
    store.state.set({ status: 'ready', data: fcStatus(), message: null });
    s = setupPi(FeatureEntriesPageComponent, {
      permissions: ['smx.read'],
      providers: [{ provide: FeatureStatusStore, useValue: store }],
    });
    s.http.expectOne(isList).flush(ok(paged([fcVectorSummary()])));
    await s.render();
    expect(s.q('fc-ent-row-42')!.textContent).toContain('none');
  });

  it('Apply writes the filters to the URL; a failed quiet refresh keeps the rows', async () => {
    s = setupPi(FeatureEntriesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([fcSummary()])));
    await s.render();
    const router = s.fixture.debugElement.injector.get(Router);
    typeInto(s.q('fc-ent-kind'), 'Vector');
    typeInto(s.q('fc-ent-asof'), '2026-12-01T00:00');
    await s.render();
    (s.q('fc-ent-apply') as HTMLButtonElement).click();
    await s.render();
    s.http.expectOne(isList).flush(ok(paged([fcVectorSummary()])));
    await s.render();
    expect(decodeURIComponent(router.url)).toContain('kind=Vector');
    expect(decodeURIComponent(router.url)).toContain('asOf=2026-12-01T00:00:00.000Z');
    (s.el.querySelector('app-refresh-button button') as HTMLButtonElement).click();
    await s.render();
    s.http
      .expectOne(isList)
      .flush({ message: 'down' }, { status: 500, statusText: 'Server Error' });
    await s.render();
    expect(s.q('fc-ent-row-42')).not.toBeNull();
    expect(s.q('fc-ent-stale')!.textContent).toContain('Could not refresh');
  });

  it('an empty answer is empty (who fills it), a forbidden one names smx.read', async () => {
    s = setupPi(FeatureEntriesPageComponent, { permissions: ['smx.read'] });
    s.http.expectOne(isList).flush(ok(paged([])));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain('builds itself');
    teardown(s);
    s = setupPi(FeatureEntriesPageComponent, { permissions: ['smx.read'] });
    s.http
      .expectOne(isList)
      .flush(
        { status: false, message: 'no', responseCode: '-403' },
        { status: 403, statusText: 'Forbidden' },
      );
    await s.render();
    expect(s.q('rs-panel-forbidden')!.textContent).toContain('smx.read');
  });
});
