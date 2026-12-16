import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDependenciesPageComponent } from './ri-dependencies.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riFinding,
  riFindingSummary,
  riLink,
  riSearch,
  typeInto,
} from '../../testing/ri-fixtures';
import { ROUTE_MISSING, routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';

const FLAGGED = `${RI_URL}/findings/list?currentOnly=true&flagged=true&currentPage=1&itemCountPerPage=20`;

const flag = (id: number, sourceKind: string, sourceKey: string, cleared = false) => ({
  id,
  sourceKind,
  sourceKey,
  path: `${sourceKey} → finding`,
  reason: `${sourceKind} reached it`,
  raisedAtUtc: '2026-12-15T00:00:00Z',
  clearedAtUtc: cleared ? '2026-12-16T00:00:00Z' : null,
  clearedReason: cleared ? 're-tested' : null,
});

describe('RiDependenciesPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(): Promise<void> {
    p = await routedPage(RiDependenciesPageComponent, 'dependencies', '/ri/dependencies', [
      'intel.read',
    ]);
  }

  it('groups the flagged findings by the source that raised the flag; a failed read is named, not hidden', async () => {
    await open();
    p.http
      .expectOne(FLAGGED)
      .flush(
        ok(
          paged([
            riFindingSummary({ id: 101 }),
            riFindingSummary({ id: 102 }),
            riFindingSummary({ id: 103 }),
          ]),
        ),
      );
    await p.render();
    p.http.expectOne(`${RI_URL}/findings/101`).flush(
      ok(
        riFinding({
          id: 101,
          dependencyStatus: 'Flagged',
          flags: [flag(1, 'DataCorrection', 'candles:EURUSD/H1:2024-02')],
        }),
      ),
    );
    p.http.expectOne(`${RI_URL}/findings/102`).flush(
      ok(
        riFinding({
          id: 102,
          statement: 'Second',
          flags: [
            flag(2, 'DataCorrection', 'candles:EURUSD/H1:2024-02'),
            flag(3, 'Quarantine', 'snapshot:9', true),
          ],
        }),
      ),
    );
    p.http.expectOne(`${RI_URL}/findings/103`).flush(refused('Finding not found', '-14'));
    await p.render();
    const dc = p.q('ri-deps-group-DataCorrection')!;
    expect(dc.textContent).toContain('candles:EURUSD/H1:2024-02');
    expect(dc.textContent).toContain('2 finding(s) affected');
    expect(dc.textContent).toContain('#101');
    expect(dc.textContent).toContain('#102');
    expect(p.q('ri-deps-group-Quarantine')).toBeNull(); // cleared flags are not open dependencies
    expect(p.q('ri-deps-failed')!.textContent).toContain('#103');
    expect(p.q('ri-deps-note')!.textContent).toContain('no dedicated');
  });

  it('nothing flagged is empty; an unpublished route is pending', async () => {
    await open();
    p.http.expectOne(FLAGGED).flush(ok(paged([])));
    await p.render();
    expect(p.q('rs-panel-empty')!.textContent).toContain('No finding is flagged');
    TestBed.resetTestingModule();
    await open();
    p.http.expectOne(FLAGGED).flush('', ROUTE_MISSING);
    await p.render();
    expect(p.q('ri-pending')!.textContent).toContain('feat/ri-a2');
  });

  it('checks a source by identity key and by record links', async () => {
    await open();
    p.http.expectOne(FLAGGED).flush(ok(paged([])));
    await p.render();
    expect((p.q('ri-deps-check') as HTMLButtonElement).disabled).toBe(true);
    typeInto(p.q('ri-deps-key'), 'dataset:eurusd/h1');
    typeInto(p.q('ri-deps-kind'), 'Dataset');
    typeInto(p.q('ri-deps-id'), '5');
    await p.render();
    (p.q('ri-deps-check') as HTMLButtonElement).click();
    await p.render();
    p.http
      .expectOne(`${RI_URL}/search?q=dataset%3Aeurusd%2Fh1&take=100`)
      .flush(ok(riSearch({ query: 'dataset:eurusd/h1' })));
    p.http.expectOne(`${RI_URL}/links?kind=Dataset&id=5`).flush(
      ok([
        riLink({
          fromKind: 'Finding',
          fromId: 101,
          toKind: 'Dataset',
          toId: 5,
          relation: 'DependsOn',
        }),
      ]),
    );
    await p.render();
    expect(p.q('ri-deps-search')!.textContent).toContain('finding #101');
    const rel = p.q('ri-deps-rel-DependsOn')!;
    expect(rel.textContent).toContain('Finding #101');
    expect(p.el().textContent).toContain('DependsOn — depends on this');
  });
});
