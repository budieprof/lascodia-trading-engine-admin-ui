import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, last, of, throwError, toArray } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';

import { TradeInspectorReads, fromEnvelope } from './trade-inspector-reads.service';
import { inspectorLinks } from './trade-inspector-links';
import { ACCOUNT_SUBJECT, fullEvidence } from './trade-inspector.fixtures';

ensureTestBed();

const ALL = [
  'orders.read',
  'signals.read',
  'access.trader',
  'smx.read',
  'ml.read',
  'strategies.read',
];

function setup(answer: unknown, grants = ALL) {
  const get = vi.fn(() =>
    answer instanceof Error || answer instanceof HttpErrorResponse
      ? throwError(() => answer)
      : of(answer),
  );
  TestBed.configureTestingModule({
    providers: [{ provide: ApiService, useValue: { get } }, provideAuthWithPermissions(...grants)],
  });
  return { reads: TestBed.inject(TradeInspectorReads), get };
}

const env = (data: unknown, over: object = {}) => ({
  data,
  status: true,
  message: null,
  responseCode: '00',
  ...over,
});

afterEach(() => TestBed.resetTestingModule());

describe('trade inspector reads', () => {
  it('reads only through GET, with nothing else on the service', () => {
    const methods = Object.getOwnPropertyNames(TradeInspectorReads.prototype).filter(
      (m) => m !== 'constructor',
    );
    expect(methods.sort()).toEqual(
      [
        'chain',
        'competitors',
        'decisionRecord',
        'dossier',
        'lifecycle',
        'model',
        'order',
        'orderTiming',
        'position',
        'read',
        'record',
        'regime',
        'rejections',
        'signal',
        'story',
        'timeline',
      ].sort(),
    );
  });

  it('asks nothing without the permission key and says which key is needed', async () => {
    const { reads, get } = setup(env({ id: 1 }), []);
    expect(await firstValueFrom(reads.position(501))).toEqual({
      state: 'unavailable',
      reason: 'not-entitled',
      text: 'Needs orders.read',
    });
    expect(await firstValueFrom(reads.chain(9001))).toMatchObject({ text: 'Needs smx.read' });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    env(null, { status: false, responseCode: '401' }),
    env(null, { status: false, responseCode: '-401' }),
    new HttpErrorResponse({ status: 401 }),
  ])('withdraws the historical position link on an expired session %j', async (answer) => {
    const { reads } = setup(answer);
    const position = await firstValueFrom(reads.position(501).pipe(last()));
    const links = inspectorLinks(ACCOUNT_SUBJECT, fullEvidence({ position }), {
      hasPermission: () => true,
      bff: false,
      platformStaff: false,
    });
    expect(links.find((l) => l.id === 'position')?.url).toBeNull();
    expect(position).toMatchObject({ state: 'unavailable', reason: 'not-entitled' });
  });

  it('starts loading, then lands the record', async () => {
    const { reads, get } = setup(env({ id: 501 }));
    const states = await firstValueFrom(reads.position(501).pipe(toArray()));
    expect(states).toEqual([{ state: 'loading' }, { state: 'ok', data: { id: 501 } }]);
    expect(get).toHaveBeenCalledWith('/position/501', { silent: true });
  });

  it('builds each path from recorded ids only', async () => {
    const { reads, get } = setup(env({ data: [] }));
    await firstValueFrom(reads.dossier(77, Date.parse('2026-10-08T10:00:00Z')).pipe(last()));
    await firstValueFrom(reads.regime(4401, Date.parse('2026-10-08T10:00:00Z')).pipe(last()));
    await firstValueFrom(reads.timeline(77, 0, 86_400_000).pipe(last()));
    await firstValueFrom(reads.rejections(4401).pipe(last()));
    const paths = get.mock.calls.map((c) => (c as unknown[])[0]);
    expect(paths[0]).toBe('/strategy-intelligence/dossier/77?asOf=2026-10-08T10%3A00%3A00.000Z');
    expect(paths[1]).toMatch(
      /^\/market-intelligence\/regime-records\/list\?tradeSignalId=4401&from=/,
    );
    expect(paths[2]).toBe(
      '/strategy/77/parity/timeline?fromUtc=1970-01-01T00%3A00%3A00.000Z&toUtc=1970-01-02T00%3A00%3A00.000Z',
    );
    expect(paths[3]).toBe('/trade-signal/4401/rejections?currentPage=1&itemCountPerPage=100');
  });

  it('reads -14 as hidden, a refusal in the engine’s words, no body as not found', () => {
    const id = (x: unknown) => x;
    expect(
      fromEnvelope({ data: null, status: false, message: 'x', responseCode: '-14' }, 'Dossier', id),
    ).toMatchObject({ reason: 'hidden', text: 'Dossier: hidden from you or does not exist' });
    expect(
      fromEnvelope(
        { data: null, status: false, message: 'Module off', responseCode: '-11' },
        'Chain',
        id,
      ),
    ).toMatchObject({ reason: 'failed', text: 'Chain: Module off' });
    expect(
      fromEnvelope({ data: null, status: true, message: null, responseCode: '00' }, 'Order', id),
    ).toMatchObject({ reason: 'not-found' });
  });

  it('tells a missing route from a missing record', async () => {
    const notFound = new HttpErrorResponse({ status: 404 });
    let { reads } = setup(notFound);
    expect(await firstValueFrom(reads.order(1).pipe(last()))).toMatchObject({
      reason: 'not-found',
    });
    expect(await firstValueFrom(reads.chain(1).pipe(last()))).toMatchObject({
      reason: 'not-on-engine',
      text: 'Execution chain: unavailable on this engine',
    });
    TestBed.resetTestingModule();
    ({ reads } = setup(new HttpErrorResponse({ status: 403 })));
    expect(await firstValueFrom(reads.story(1).pipe(last()))).toMatchObject({
      reason: 'not-entitled',
    });
  });

  it('treats a story the engine says does not exist as not found', async () => {
    const { reads } = setup(env({ id: 9, exists: false }));
    expect(await firstValueFrom(reads.story(9).pipe(last()))).toMatchObject({
      reason: 'not-found',
    });
  });

  it('names the engine gaps without asking the engine', async () => {
    const { reads, get } = setup(env(null));
    expect(await firstValueFrom(reads.decisionRecord())).toMatchObject({ reason: 'engine-gap' });
    expect(await firstValueFrom(reads.competitors())).toMatchObject({ reason: 'engine-gap' });
    expect(get).not.toHaveBeenCalled();
  });
});
