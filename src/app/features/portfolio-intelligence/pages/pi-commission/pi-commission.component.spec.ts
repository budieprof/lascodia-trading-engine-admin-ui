import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiCommissionPageComponent } from './pi-commission.component';
import { PI_URL, ok, paged, refused } from '../../testing/pi-fixtures';
import { piCommission, piProposal } from '../../testing/pi-investigate-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const RI_URL = 'http://test/api/v1/lascodia-trading-engine/research-intelligence';

describe('PiCommissionPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiCommissionPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(permissions: string[], c = piCommission()) {
    s = setupPi(PiCommissionPageComponent, { permissions, params: { id: String(c.id) } });
    s.http.expectOne(`${PI_URL}/commissions/${c.id}`).flush(ok(c));
    return s;
  }

  it('the bounded question: rivals, alternatives with Keep and the reduce-only control, test, stopping rule, return, forecast', async () => {
    const t = open(['portfolio.read']);
    await t.render();
    t.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`))
      .flush(ok(paged([piProposal()])));
    await t.render();
    expect(t.q('pi-cm-question')!.textContent).toContain('strategy 1300');
    expect(t.q('pi-cm-outcome')!.textContent).toContain('Commissioned');
    expect(t.q('pi-cm-alt-keep')!.textContent).toContain('Keep (the incumbent)');
    expect(t.q('pi-cm-alt-reduce')!.textContent).toContain('Reduce-only control');
    expect(t.q('pi-cm-rivals')!.textContent).toContain('minimum lot rounding');
    expect(t.q('pi-cm-first-test')!.textContent).toContain('0 new freshness bucket(s)');
    expect(t.q('pi-cm-first-test-compute')!.textContent).toContain('120 s compute');
    expect(t.q('pi-cm-stopping-rule')!.textContent).toContain('at most 3 iteration(s)');
    expect(t.q('pi-cm-fc-value')!.textContent).toContain('0.42');
    expect(t.q('pi-cm-fc-change')!.textContent).toContain('30 %');
    expect(t.q('pi-cm-kpi-change')!.textContent).toContain('30 %');
    expect(t.q('pi-cm-ri10')!.textContent).toContain('RI-10');
    expect(t.q('pi-cm-comparison-link')!.textContent).toContain('#95');
    expect(t.q('pi-cm-applied')!.textContent).toContain('applied: false');
    expect(t.q('pi-cm-investigation-link')).not.toBeNull();
    // The pre-registration comes with the commission (portfolio.read): no RI read, no intel.read needed.
    expect(t.q('pi-cm-prereg-state')!.textContent).toContain('Available');
    expect(t.q('pi-cm-decision-rule')!.textContent).toContain('incrementalNetPctOfEquity >= 0.5');
    expect(t.q('pi-cm-decision-rule')!.textContent).toContain('pi-commission-plan/1');
    t.http.expectNone((r) => r.url.includes('/research-intelligence/'));
    expect(t.q('pi-cm-proposals')!.textContent).toContain('Held');
  });

  it('a first test / forecast without compute or buckets says "not recorded", never 0', async () => {
    const t = open(
      ['portfolio.read'],
      piCommission({
        firstTest: { description: 'Replay', method: 'portfolio.compare', history: 'dev' },
        forecast: { decisionValue: 0.42 },
      }),
    );
    await t.render();
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`)).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-cm-first-test-compute')!.textContent).toContain('not recorded');
    expect(t.q('pi-cm-first-test-buckets')!.textContent).toContain('not recorded');
    expect(t.q('pi-cm-first-test')!.textContent).not.toContain(' 0 ');
    expect(t.q('pi-cm-fc-tokens')!.textContent).toContain('tokens: not recorded');
    // The release fix's "change probability not recorded", pointed at the redesign's fact cell.
    expect(t.q('pi-cm-fc-change')!.textContent).toContain('not recorded');
    expect(t.q('pi-cm-forecast')!.textContent).not.toContain('undefined');
    expect(t.q('pi-cm-forecast')!.textContent).not.toContain('NaN');
    const f = t.q('pi-cm-forecast')!.textContent!.replace(/\s+/g, ' ');
    expect(f).toContain('tokens: not recorded');
    expect(f).not.toContain('undefined');
  });

  it('an unavailable pre-registration is shown as such, never fetched another way', async () => {
    const t = open(
      ['portfolio.read', 'intel.read'],
      piCommission({
        preRegistration: {
          state: 'unavailable',
          researchQuestionId: 701,
          decision: null,
          decisionRule: null,
          declaredAtUtc: null,
          sealed: false,
        },
      }),
    );
    await t.render();
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`)).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-cm-prereg-state')!.textContent).toContain('Unavailable to you');
    expect(t.q('pi-cm-decision-rule')!.textContent).toContain(
      'private, sealed for evaluation, or gone',
    );
    t.http.expectNone(`${RI_URL}/questions/701`);
  });

  it('a refused duplicate names no research it did not commission', async () => {
    const t = open(
      ['portfolio.read'],
      piCommission({
        status: 'RefusedDuplicate',
        researchQuestionId: null,
        investigationId: null,
        findingId: null,
        duplicateOfInvestigationId: 790,
        returnVerdict: null,
        returnComparisonId: null,
        // a refused duplicate created no research question: the engine answers the pre-registration as `none`
        preRegistration: {
          state: 'none',
          researchQuestionId: null,
          decision: null,
          decisionRule: null,
          declaredAtUtc: null,
          sealed: false,
        },
      }),
    );
    await t.render();
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`)).flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-cm-outcome')!.textContent).toContain('Duplicate refused');
    expect(t.q('pi-cm-links')!.textContent).toContain('Duplicate of');
    expect(t.q('pi-cm-decision-rule')!.textContent).toContain('no research question was created');
  });

  it('I3 F-4: a commission of hidden research is withheld whole; a duplicate whose investigation is hidden says so', async () => {
    s = setupPi(PiCommissionPageComponent, {
      permissions: ['portfolio.read'],
      params: { id: '99' },
    });
    s.http.expectOne(`${PI_URL}/commissions/99`).flush(refused('Commission not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain(
      'This commission is hidden from you or does not exist.',
    );
    teardown(s);
    const t = open(
      ['portfolio.read'],
      piCommission({ status: 'RefusedDuplicate', duplicateOfInvestigationId: null }),
    );
    await t.render();
    for (const r of t.http.match((x) => x.url.startsWith(`${PI_URL}/proposals/list`)))
      r.flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-cm-duplicate-hidden')!.textContent).toContain(
      'hidden from you or does not exist',
    );
  });

  it('engine 5381633de: withheld related / duplicate links say "hidden from you"; none shows nothing', async () => {
    const t = open(
      ['portfolio.read'],
      piCommission({
        status: 'RefusedDuplicate',
        duplicateOfInvestigationId: null,
        duplicateOfInvestigationLink: 'withheld',
        relatedCommissionId: null,
        relatedCommissionLink: 'withheld',
      }),
    );
    await t.render();
    for (const r of t.http.match((x) => x.url.startsWith(`${PI_URL}/proposals/list`)))
      r.flush(ok(paged([])));
    await t.render();
    expect(t.q('pi-cm-duplicate-hidden')!.textContent!.trim()).toBe('hidden from you');
    expect(t.q('pi-cm-related-hidden')!.textContent!.trim()).toBe('hidden from you');
    teardown(t);
    const u = open(
      ['portfolio.read'],
      piCommission({
        status: 'RefusedDuplicate',
        duplicateOfInvestigationId: null,
        duplicateOfInvestigationLink: 'none',
        relatedCommissionId: null,
        relatedCommissionLink: 'none',
        replayCount: 2,
      }),
    );
    await u.render();
    for (const r of u.http.match((x) => x.url.startsWith(`${PI_URL}/proposals/list`)))
      r.flush(ok(paged([])));
    await u.render();
    expect(u.q('pi-cm-duplicate-hidden')).toBeNull();
    expect(u.q('pi-cm-related-hidden')).toBeNull();
  });

  it('the answer comes first: verdict, applied: no and the stopping outcome sit above the plan', async () => {
    const t = open(['portfolio.read']);
    await t.render();
    t.http.expectOne((r) => r.url.startsWith(`${PI_URL}/proposals/list`)).flush(ok(paged([])));
    await t.render();
    const answer = t.q('pi-cm-answer')!;
    const plan = t.q('pi-cm-first-test')!;
    expect(answer.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(answer.textContent).toContain('Applied: no');
    expect(t.q('pi-cm-stopping')!.textContent).toContain('Supported in scope');
    expect(t.q('pi-cm-outcome')!.textContent).toContain('replayed 2×');
    expect(t.q('pi-cm-links')!.textContent).toContain('programme #12');
    expect(t.q('pi-cm-links')!.textContent).toContain('comparison #91');
  });

  it('an id that is not a number is hidden-or-missing with no engine call', async () => {
    s = setupPi(PiCommissionPageComponent, {
      permissions: ['portfolio.read'],
      params: { id: 'abc' },
    });
    await s.render();
    expect(s.q('pi-cm-invalid')!.textContent).toContain('Hidden from you or does not exist');
    expect(s.q('pi-cm-invalid')!.textContent).toContain('“abc” is not a commission id.');
  });
});
