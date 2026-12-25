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
    expect(s.q('ci-d-state')!.textContent).toContain('Actions applied');
    expect(s.q('ci-d-ev-execution-divergence')!.textContent).toMatch(/present/i);
    expect(s.q('ci-d-incomplete')).toBeNull();
    expect(s.q('ci-d-action-0')!.textContent).toMatch(/applied/i);
    expect(s.q('ci-d-action-0')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/301',
    );
    expect(s.q('ci-d-effect-501')).not.toBeNull();
    expect(s.q('ci-d-budget-selected')!.textContent).toContain('cost-assumption-update');
    expect(s.q('ci-d-justified')!.textContent).toMatch(/change justified/i);
    expect(s.q('ci-d-verdict')!.textContent).toMatch(/agrees/i);
    expect(s.q('ci-d-reopen')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/stops/7',
    );
    expect(s.q('ci-tl-withheld')!.textContent).toContain('hidden from you or does not exist');
    expect(s.q('ci-tl-area-investigation')!.textContent).toContain('0');
    // Kit anatomy: the title is the cause, the strip counts, whole counts print without decimals.
    expect(s.q('ci-d-kpis')).not.toBeNull();
    expect(s.q('ci-d-facts')).not.toBeNull();
    expect(s.q('ci-d-rail')).not.toBeNull();
    expect(s.q('ci-d-kpi-evidence')!.textContent).toContain('3 of 3');
    expect(s.q('ci-d-kpi-timeline')!.textContent).toContain('9');
    // UX gaps 2026-12-23: the engine's `units` map gives each check number its unit; a ratio reads as a percentage.
    const checks = s.q('ci-d-check-execution-material')!.textContent!;
    expect(checks).toContain('Fills 34 fills');
    expect(checks).not.toContain('34.000');
    expect(checks).toContain('Excess 66.7 %');
    expect(checks).not.toContain('unit not sent');
    // A check whose numbers have no catalogued unit still says so, naming them.
    expect(s.q('ci-d-check-forecast-held')!.textContent).toContain(
      'unit not sent: brier now, brier at admission',
    );
    // The strategy by name, and the RI investigation it was asked from.
    expect(s.q('ci-d-strategy')!.textContent).toContain('EURUSD H1 compression (#1209, EURUSD)');
    expect(s.q('ci-d-asked-from')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/investigations/640',
    );
    // Refs are labelled by their area; effects are joined to their action by key.
    expect(s.q('ci-d-action-0')!.textContent).toContain('RI investigation #301');
    expect(s.q('ci-d-effect-key-501')!.textContent).toContain('x6:1209:ExecutionCostOnly:queue:70');
    expect(s.q('ci-d-effect-501')!.textContent).toContain('Action 1');
    // Compute is a duration, not seconds.
    expect(s.q('ci-d-budget-cost-assumption-update')!.textContent).toContain('15 min 00 s');
    // Related records carry the strategy into SX-4 and SX-5.
    expect(s.q('ci-d-retirements')!.getAttribute('href')).toBe(
      '/strategy-intelligence/dossier/retirements?strategyId=1209&situation=ExecutionCostOnly',
    );
    expect(s.q('ci-d-digest')!.textContent).toBe('a1b2c3d4e5f60718293a4b5c6d7e8f90');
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
    expect(s.q('ci-d-ev-mechanism-failures')!.textContent).toMatch(/missing/i);
    expect(s.q('ci-d-action-0')!.textContent).toMatch(/not taken/i);
    expect(s.q('ci-d-budget-selected')!.textContent).toContain('Nothing deserves the budget now');
    expect(s.q('ci-d-verdict')!.textContent).toMatch(/blocked/i);
    expect(s.q('ci-d-objection-0')!.textContent).toContain('Blocking');
    expect(s.q('ci-d-justification')).toBeNull();
  });

  it('hidden or missing (-14) reads "hidden from you or does not exist"; a bad id never calls', async () => {
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: '99' } });
    s.http
      .expectOne(`${CI_URL}/investigations/99`)
      .flush(refused('Investigation not found', '-14'));
    await s.render();
    expect(s.q('rk-state-hidden')!.textContent).toContain('hidden from you or does not exist');
    // Hidden is not an error: no Retry.
    expect(s.q('rk-state-hidden')!.querySelector('button')).toBeNull();
    teardown(s);
    s = setupPi(CiInvestigationPageComponent, { permissions: ['smx.read'], params: { id: 'abc' } });
    await s.render();
    expect(s.q('rk-state-hidden')).not.toBeNull();
  });
});
