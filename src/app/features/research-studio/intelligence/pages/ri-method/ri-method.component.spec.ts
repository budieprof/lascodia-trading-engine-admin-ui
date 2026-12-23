import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMethodPageComponent } from './ri-method.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import {
  riComparison,
  riComparisonProtocol,
  riDirectorPolicy,
  riScorecard,
  riScorecardSummary,
} from '../../testing/ri-fixtures-method';

const ML = `${RI_URL}/method-learning`;
const starts = (p: string) => (r: { urlWithParams: string }) => r.urlWithParams.startsWith(p);

describe('RiMethodPageComponent (RI-11 method learning)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiMethodPageComponent, 'method', '/ri/method', perms);
  }

  function flushAll(): void {
    p.http.expectOne(`${ML}/protocol`).flush(ok(riComparisonProtocol()));
    p.http.expectOne(`${ML}/scorecard`).flush(ok(riScorecard()));
    p.http.expectOne(starts(`${ML}/comparisons/list?`)).flush(ok(paged([riComparison().summary])));
    p.http.expectOne(`${ML}/policy`).flush(ok(riDirectorPolicy()));
    p.http.expectOne(starts(`${ML}/scorecards/list?`)).flush(ok(paged([riScorecardSummary()])));
  }

  it('protocol with its external exit status, the three-forecast scorecard, comparisons, policy and reversions', async () => {
    await open();
    flushAll();
    await p.render();
    expect(p.q('ri-ml-exit')!.textContent).toContain('starts with the first House run');
    expect(p.q('ri-ml-digest')!.textContent).toContain('d1d2d3');
    expect(p.q('ri-ml-switches')!.textContent).toContain('prospective assignment off');
    expect(p.q('ri-sc-forecast-DecisionChange')).not.toBeNull();
    expect(p.q('ri-sc-coverage-DecisionChange')!.textContent).toContain('20 scored of 24');
    expect(p.q('ri-sc-skill-Resolution')!.className).toContain('tone-bad');
    expect(p.q('ri-sc-missing-DecisionChange')!.textContent).toContain('never counted as 0');
    // Calibration is a reliability chart first; its band table sits behind the Table toggle (same test id).
    const rel = p.q('ri-sc-reliability-DecisionChange')!;
    expect(rel).not.toBeNull();
    expect(p.q('ri-sc-bands-DecisionChange')).toBeNull();
    (rel.querySelector('button[aria-pressed]') as HTMLButtonElement).click();
    await p.render();
    expect(p.q('ri-sc-bands-DecisionChange')!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(p.q('ri-sc-band-DecisionChange-0')).not.toBeNull();
    expect(p.q('ri-sc-group-family:compression')).not.toBeNull();
    expect(p.q('ri-sc-group-EURUSD')).not.toBeNull();
    expect(p.q('ri-sc-group-paired-comparison')).not.toBeNull();
    expect(p.q('ri-ml-comparison-5')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/method/comparisons/5',
    );
    expect(p.q('ri-ml-version-1')!.textContent).toContain('falling coverage');
    expect(p.q('ri-ml-version-1')!.textContent).toContain('retry eligible after');
    expect(p.q('ri-ml-register-form')).toBeNull(); // intel.read only
  });

  it('a window whose end is not after its start is refused in place; the engine -11 is its own state', async () => {
    await open();
    flushAll();
    await p.render();
    typeInto(p.q('ri-ml-from'), '2026-12-20T00:00');
    typeInto(p.q('ri-ml-to'), '2026-12-19T00:00');
    await p.render();
    p.el()
      .querySelector<HTMLButtonElement>(
        '[data-testid="ri-ml-scorecard"] form button[type="submit"]',
      )!
      .click();
    await p.render();
    expect(p.el().textContent).toContain('The end must be after the start.');
    typeInto(p.q('ri-ml-to'), '2026-12-21T00:00');
    await p.render();
    p.el()
      .querySelector<HTMLButtonElement>(
        '[data-testid="ri-ml-scorecard"] form button[type="submit"]',
      )!
      .click();
    const req = p.http.expectOne(starts(`${ML}/scorecard?`));
    expect(req.request.urlWithParams).toContain('fromUtc=2026-12-20T00%3A00%3A00.000Z');
    req.flush(refused('toUtc must be after fromUtc.', '-11'));
    await p.render();
    expect(p.q('ri-ml-scorecard')!.textContent).toContain('toUtc must be after fromUtc.');
  });

  it('without intel.admin the override is named with its key; the answer leads (active policy, skill KPIs)', async () => {
    await open();
    flushAll();
    await p.render();
    expect(p.q('ri-ml-register-needs')!.textContent).toContain('intel.admin');
    expect(p.el().textContent).toContain('Active policy:');
    expect(p.el().textContent).toContain('Skill · decision change');
    // published scorecards show their window and coverage as a percentage
    expect(p.q('ri-ml-published')!.textContent).toMatch(/coverage \d/);
    // a family links to its recorded decisions
    expect(
      p.q('ri-sc-group-family:compression')!.querySelector('a')!.getAttribute('href'),
    ).toContain('/research-studio/intelligence/method/decisions?familyKey=');
  });

  it('intel.admin registers a comparison with a reason and the typed word REGISTER (engine gaps/ri); -11 stays in the dialog', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    typeInto(p.q('ri-ml-key'), 'Bad Key');
    await p.render();
    (p.q('ri-ml-register') as HTMLButtonElement).click();
    await p.render();
    expect(p.el().textContent).toContain('lower-case letters, digits and hyphens');
    typeInto(p.q('ri-ml-key'), 'retry-1');
    await p.render();
    (p.q('ri-ml-register') as HTMLButtonElement).click();
    await p.render();
    const doc = p.el().ownerDocument;
    const confirm = () =>
      doc.querySelector('[role="dialog"] .dialog-actions .btn-primary') as HTMLButtonElement;
    expect(doc.querySelector('[data-testid="ri-ml-reason"]')).not.toBeNull();
    expect(confirm().disabled).toBe(true);
    // No problem line yet (the typed field's own label reads "Type REGISTER to confirm"; a problem is a `.bad` line).
    expect(doc.querySelector('[data-testid="ri-ml-confirm"] .bad')).toBeNull();
    typeInto(doc.querySelector('[data-testid="typed-confirm"]'), 'REGISTER');
    await p.render();
    // the reason is required (5–1000): without it the confirm stays disabled
    expect(confirm().disabled).toBe(true);
    typeInto(
      doc.querySelector('[data-testid="ri-ml-reason"]'),
      'fresh evidence after the reversion',
    );
    await p.render();
    confirm().click();
    await p.render();
    const post = p.http.expectOne((r) => r.method === 'POST' && r.url === `${ML}/comparisons`);
    expect(post.request.body).toEqual({
      key: 'retry-1',
      freshEvidenceAfterUtc: null,
      reason: 'fresh evidence after the reversion',
    });
    post.flush(refused('Method learning is off (ResearchMethodLearningOptions:Enabled).', '-11'));
    await p.render();
    expect(doc.querySelector('[data-testid="ri-ml-error"]')!.textContent).toContain(
      'Method learning is off',
    );
    confirm().click();
    await p.render();
    p.http
      .expectOne((r) => r.method === 'POST')
      .flush(ok(6, 'Comparison #6 registered (retry-1); digest abc.'));
    await p.render();
    p.http.expectOne(starts(`${ML}/comparisons/list?`)).flush(ok(paged([riComparison().summary])));
    await p.render();
    expect(p.q('ri-ml-notice')!.textContent).toContain('Comparison #6 registered');
  });
});
