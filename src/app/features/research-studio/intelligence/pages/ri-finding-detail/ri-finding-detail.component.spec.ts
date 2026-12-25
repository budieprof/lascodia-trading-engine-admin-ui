import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiFindingDetailPageComponent } from './ri-finding-detail.component';
import {
  RI_URL,
  ok,
  refused,
  riComputation,
  riFinding,
  riLink,
  typeInto,
} from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';

const NOT_FOUND = { status: 404, statusText: 'Not Found' } as const;

const FINDING = `${RI_URL}/findings/101`;
const LINKS = `${RI_URL}/links?kind=Finding&id=101`;

describe('RiFindingDetailPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read'], url = '/ri/findings/101'): Promise<void> {
    p = await routedPage(RiFindingDetailPageComponent, 'findings/:id', url, perms);
  }
  const button = (text: string) =>
    [...p.el().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === text,
    ) as HTMLButtonElement;

  async function loaded(perms = ['intel.read'], links = [riLink()]): Promise<void> {
    await open(perms);
    p.http.expectOne(FINDING).flush(ok(riFinding()));
    p.http.expectOne(LINKS).flush(ok(links));
    await p.render();
  }

  it('shows the statement, the rules’ verdict and verified vs suppressed numbers; a computation opens in the drawer', async () => {
    await loaded();
    expect(p.q('ri-finding-statement')!.textContent).toContain('Compression adds no Brier skill');
    expect(p.q('ri-finding-state')!.textContent).toContain('Rejected in scope');
    expect(p.q('ri-finding-rule')!.textContent).toContain('never by the LLM');
    expect(p.q('ri-finding-rule')!.textContent).toContain('0.001 < 0.01');
    expect(p.q('ri-finding-verified')!.textContent).toContain('Brier skill (candidate)');
    expect(p.q('ri-finding-verified')!.textContent).not.toContain('Win rate');
    const sup = p.q('ri-finding-suppressed')!;
    expect(sup.textContent).toContain('Win rate');
    expect(sup.textContent).toContain('unverified');
    expect(sup.textContent).toContain('unbound claim');
    p.q('ri-finding-comp-7001')!.click();
    await p.render();
    p.http.expectOne(`${RI_URL}/computations/7001`).flush(ok(riComputation()));
    await p.render();
    const c = p.q('ri-finding-computation')!;
    expect(c.textContent).toContain('Metric');
    expect(c.textContent).toContain('in42');
    expect(c.textContent).toContain('0.031');
    expect(c.textContent).toContain('UTC');
  });

  it('leads with the record: trail to its question, facts incl. the import candidate, dependents in the rail', async () => {
    await open();
    p.http.expectOne(FINDING).flush(ok(riFinding({ importCandidateId: 31 })));
    p.http.expectOne(LINKS).flush(ok([riLink()]));
    await p.render();
    const trail = p.el().querySelector('nav[aria-label="Related records"]')!;
    expect(
      trail.querySelector('a[href="/research-studio/intelligence/questions/41"]'),
    ).not.toBeNull();
    const main = p.q('ri-finding-main')!;
    expect(main.textContent).toContain('Import candidate');
    expect(main.querySelector('a[href="/research-studio/intelligence/imports"]')).not.toBeNull();
    expect(main.textContent).toContain('Lineage');
    const rail = p.q('ri-finding-rail-links')!;
    const deps = [...rail.querySelectorAll('a')].find((a) =>
      a.textContent!.includes('What depends on this'),
    )!;
    expect(deps.getAttribute('href')).toBe(
      '/research-studio/intelligence/dependencies?kind=Finding&id=101',
    );
    expect(
      rail.querySelector('a[href="/research-studio/intelligence/imports?candidate=31"]'),
    ).not.toBeNull();
    // Times are UTC and say so.
    expect(main.textContent).toContain('UTC');
  });

  it('opens the verifier report', async () => {
    await loaded();
    p.q('ri-finding-verifier')!.click();
    await p.render();
    p.http.expectOne(`${RI_URL}/verifier-reports/61`).flush(
      ok({
        id: 61,
        subjectKind: 'Finding',
        subjectId: 101,
        textDigest: 'd',
        claims: [],
        verified: 2,
        suppressed: 1,
        identifiers: 1,
        executionClaims: 0,
        serviceVersion: 'ri-verifier/1',
        createdAtUtc: '2026-12-16T08:00:00Z',
      }),
    );
    await p.render();
    expect(p.q('ri-finding-verifier-report')!.textContent).toContain('2 verified, 1 suppressed');
  });

  it('draws the links graph with contradictions highlighted and an accessible list', async () => {
    await loaded(
      ['intel.read'],
      [
        riLink(),
        riLink({
          id: 2,
          relation: 'Contradicts',
          fromKind: 'Finding',
          fromId: 102,
          toKind: 'Finding',
          toId: 101,
        }),
      ],
    );
    const svg = p.q('ri-finding-graph')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toContain('2 link(s)');
    expect(svg.querySelectorAll('line.contra')).toHaveLength(1);
    const list = p.q('ri-finding-relations')!;
    expect(list.querySelector('h4')!.textContent).toContain('Contradicts — contradicting evidence');
    expect(list.textContent).toContain('Finding #102');
    expect(list.textContent).toContain('StudyRun #41');
  });

  it('read failures are their own states; a plain 404 is not-found, never pending', async () => {
    await open();
    p.http
      .expectOne(FINDING)
      .flush(refused('Finding not found', '-14'), { status: 404, statusText: 'Not Found' });
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('rs-panel-notFound')!.textContent).toContain('Finding not found');
    TestBed.resetTestingModule();
    await open();
    // A plain 404 (no envelope) is the same not-found state — never "not available yet".
    p.http.expectOne(FINDING).flush('', NOT_FOUND);
    p.http.expectOne(LINKS).flush('', NOT_FOUND);
    await p.render();
    expect(p.q('ri-pending')).toBeNull();
    // (The links panel sits inside the finding, so only the finding's state shows.)
    expect(p.q('rs-panel-notFound')).not.toBeNull();
  });

  it('review actions are not offered without intel.review', async () => {
    await loaded();
    expect(p.q('ri-finding-invalidate')).toBeNull();
    expect(p.el().textContent).toContain('needs intel.review');
  });

  it('invalidate needs a reason AND the typed word; the body carries the action', async () => {
    await loaded(['intel.read', 'intel.review']);
    p.q('ri-finding-invalidate')!.click();
    await p.render();
    typeInto(p.q('rs-reason'), 'The cost model was wrong for this window');
    await p.render();
    const confirm = p.q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    // Nothing typed yet: the confirm is blocked without an error, and focus starts on Cancel.
    expect(p.el().textContent).not.toContain('Type INVALIDATE to confirm.');
    expect(p.q('rs-reason-cancel')!.hasAttribute('data-autofocus')).toBe(true);
    typeInto(p.q('typed-confirm'), 'INVALID');
    await p.render();
    expect(p.el().textContent).toContain('Type INVALIDATE to confirm.');
    typeInto(p.q('typed-confirm'), 'INVALIDATE');
    await p.render();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    await p.render();
    const req = p.http.expectOne(`${FINDING}/dispose`);
    expect(req.request.body).toEqual({
      action: 'invalidate',
      reason: 'The cost model was wrong for this window',
    });
    req.flush(ok('Invalidated'));
    await p.render();
    p.http.expectOne(FINDING).flush(ok(riFinding({ evidenceState: 'Invalidated' })));
    await p.render();
    expect(p.q('ri-finding-notice')!.textContent).toContain('evidence state now Invalidated');
  });

  it('a dispute refusal stays in the dialog', async () => {
    await loaded(['intel.read', 'intel.review']);
    p.q('ri-finding-dispute')!.click();
    await p.render();
    expect(p.q('typed-confirm')).toBeNull();
    typeInto(p.q('rs-reason'), 'Interval crosses the minimum');
    await p.render();
    (p.q('rs-reason-confirm') as HTMLButtonElement).click();
    await p.render();
    p.http.expectOne(`${FINDING}/dispose`).flush(refused('reason too long', '-11'));
    await p.render();
    expect(p.q('rs-reason-error')!.textContent).toContain('reason too long');
  });

  it('supersede sends the corrected version and navigates to the new finding', async () => {
    await loaded(['intel.read', 'intel.review']);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    p.q('ri-finding-supersede')!.click();
    await p.render();
    const form = p.q('ri-finding-supersede-form')!;
    typeInto(p.q('ri-sup-statement'), '');
    await p.render();
    expect((p.q('ri-sup-review') as HTMLButtonElement).disabled).toBe(true);
    typeInto(p.q('ri-sup-statement'), 'Compression adds 0.001 Brier skill (not material).');
    await p.render();
    expect(form.querySelectorAll('fieldset')).toHaveLength(2);
    button('Add a number').click();
    await p.render();
    expect((p.q('ri-sup-review') as HTMLButtonElement).disabled).toBe(true);
    form.querySelectorAll('fieldset')[2].querySelector('button')!.click();
    await p.render();
    (p.q('ri-sup-review') as HTMLButtonElement).click();
    await p.render();
    typeInto(p.q('rs-reason'), 'Clarify materiality');
    await p.render();
    (p.q('rs-reason-confirm') as HTMLButtonElement).click();
    await p.render();
    const req = p.http.expectOne(`${FINDING}/supersede`);
    const body = req.request.body as Record<string, unknown>;
    expect(body['statement']).toBe('Compression adds 0.001 Brier skill (not material).');
    expect(body['reason']).toBe('Clarify materiality');
    expect(body['numbers']).toEqual([
      {
        label: 'Brier skill (candidate)',
        value: 0.031,
        unit: null,
        reference: 'computation:7001',
        population: 'test folds 0–2',
        role: 'Calculated',
      },
      {
        label: 'Brier skill difference',
        value: 0.001,
        unit: null,
        reference: 'computation:7002',
        population: 'test folds 0–2',
        role: 'Calculated',
      },
    ]);
    req.flush(ok(150));
    await p.render();
    expect(nav).toHaveBeenCalledWith(['/research-studio/intelligence/findings', 150]);
    p.http.expectOne(FINDING).flush(ok(riFinding()));
  });

  it('LEAK CHECK: a sealed finding is marked for intel.admin; for anyone else it reads exactly like -14', async () => {
    await open(['intel.read', 'intel.admin']);
    p.http
      .expectOne(FINDING)
      .flush(ok(riFinding({ statement: 'SEALED-FINDING statement', sealedForEvaluation: true })));
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('ri-sealed-badge')).not.toBeNull();
    TestBed.resetTestingModule();
    await open();
    p.http
      .expectOne(FINDING)
      .flush(ok(riFinding({ statement: 'SEALED-FINDING statement', sealedForEvaluation: true })));
    p.http.expectOne(LINKS).flush(ok([]));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    expect(p.q('ri-finding-main')).toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-FINDING');
  });
});
