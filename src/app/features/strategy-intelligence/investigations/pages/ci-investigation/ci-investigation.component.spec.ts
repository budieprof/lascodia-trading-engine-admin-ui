import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { CiInvestigationPageComponent } from './ci-investigation.component';
import {
  CI_URL,
  ciIncomplete,
  ciInvestigation,
  ciTimeline,
} from '../../testing/investigation-fixtures';

describe('CiInvestigationPageComponent (SX-6 investigation detail)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<CiInvestigationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('cause, required evidence, actions within authority, effects, next budget, justification, Critic and the timeline', async () => {
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: '71' } });
    s.http.expectOne(`${CI_URL}/investigations/71`).flush(ok(ciInvestigation()));
    await s.render();
    s.http.expectOne(`${CI_URL}/investigations/71/timeline`).flush(ok(ciTimeline()));
    await s.render();
    expect(s.q('ci-d-cause')!.textContent).toContain('Only execution costs changed');
    expect(s.q('ci-d-state')!.textContent).toContain('Actions applied within authority');
    expect(s.q('ci-d-ev-execution-divergence')!.textContent).toContain('present');
    expect(s.q('ci-d-incomplete')).toBeNull();
    expect(s.q('ci-d-action-0')!.textContent).toContain('applied');
    expect(s.q('ci-d-action-0')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/301',
    );
    expect(s.q('ci-d-effect-501')).not.toBeNull();
    expect(s.q('ci-d-budget-selected')!.textContent).toContain('cost-assumption-update');
    expect(s.q('ci-d-justified')!.textContent).toContain('change justified');
    expect(s.q('ci-d-verdict')!.textContent).toContain('agrees');
    expect(s.q('ci-d-reopen')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/stops/7',
    );
    expect(s.q('ci-tl-withheld')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ci-tl-area-investigation')!.textContent).toContain('0');
  });

  it('an incomplete case says no action was taken; nothing deserves the budget; the Critic blocks', async () => {
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: '72' } });
    s.http.expectOne(`${CI_URL}/investigations/72`).flush(ok(ciIncomplete()));
    await s.render();
    s.http
      .expectOne(`${CI_URL}/investigations/72/timeline`)
      .flush(ok(ciTimeline({ withheld: [] })));
    await s.render();
    expect(s.q('ci-d-incomplete')!.textContent).toContain('no downstream action');
    expect(s.q('ci-d-ev-mechanism-failures')!.textContent).toContain('missing');
    expect(s.q('ci-d-action-0')!.textContent).toContain('not taken');
    expect(s.q('ci-d-budget-selected')!.textContent).toContain('Nothing deserves the budget now');
    expect(s.q('ci-d-verdict')!.textContent).toContain('blocked');
    expect(s.q('ci-d-objection-0')!.textContent).toContain('Blocking');
    expect(s.q('ci-d-justification')).toBeNull();
  });

  it('hidden or missing (-14) reads "hidden from you or does not exist"; a bad id never calls', async () => {
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: '99' } });
    s.http
      .expectOne(`${CI_URL}/investigations/99`)
      .flush(refused('Investigation not found', '-14'));
    await s.render();
    expect(s.q('rs-panel-notFound')!.textContent).toContain('hidden from you or does not exist');
    teardown(s);
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: 'abc' } });
    await s.render();
    expect(s.q('rs-panel-notFound')).not.toBeNull();
  });
});
