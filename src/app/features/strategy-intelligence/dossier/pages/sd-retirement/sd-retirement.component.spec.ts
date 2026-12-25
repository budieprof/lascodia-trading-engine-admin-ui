import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { SdRetirementPageComponent } from './sd-retirement.component';
import { SD_URL, sdAwaitingRetirement, sdRetirement } from '../../testing/dossier-fixtures';

describe('SdRetirementPageComponent (FR-X15/X16)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<SdRetirementPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('the mandatory response first, then the diagnosis: checks in order, claims, negative knowledge, reopen triggers, SX-5 links', async () => {
    s = setupPi(SdRetirementPageComponent, { permissions: ['smx.read'], params: { id: '501' } });
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(ok(sdRetirement()));
    await s.render();
    expect(s.q('sd-ret-mandatory-501')!.textContent).toContain('never pauses, resumes or retires');
    const ids = [...s.q('sd-ret-checks-501')!.querySelectorAll('tbody tr th')].map(
      (t) => t.textContent,
    );
    expect(ids[0]).toContain('(data)');
    expect(ids[4]).toContain('(repeatedly)');
    expect(s.q('sd-ret-claims-501')!.textContent).toContain('Survived');
    expect(s.q('sd-ret-negative-501')).not.toBeNull();
    expect(s.q('sd-ret-reopen-501')!.textContent).toContain('new registration');
    expect(s.q('sd-ret-stops-501')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/stops/7',
    );
    expect(
      s.el.querySelector('a[href="/strategy-intelligence/execution/divergences/61"]'),
    ).not.toBeNull();
  });

  it('awaiting its mandatory response: nothing is diagnosed; as of an instant before the diagnosis reads awaiting', async () => {
    s = setupPi(SdRetirementPageComponent, {
      permissions: ['smx.read', 'smx.manage'],
      params: { id: '501' },
      query: { asOf: '2026-12-20T10:00:00.000Z' },
    });
    const req = s.http.expectOne((r) => r.url.startsWith(`${SD_URL}/retirements/501?`));
    expect(req.request.url).toContain('asOf=');
    req.flush(ok({ ...sdAwaitingRetirement(), id: 501 }));
    await s.render();
    expect(s.q('sd-ret-awaiting-501')).not.toBeNull();
    expect(s.el.textContent).toContain('diagnosed only once its protection is in effect');
    expect(s.q('sd-ret-propose-501')).toBeNull();
  });

  it('SX-2: the regime-detector check links its decline flag; an unknown outcome says untested and links the list', async () => {
    s = setupPi(SdRetirementPageComponent, { permissions: ['smx.read'], params: { id: '501' } });
    const base = sdRetirement();
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(
      ok({
        ...base,
        checks: [
          ...(base.checks as unknown[]),
          {
            id: 'regime-detector',
            question: 'Was the regime detector wrong?',
            outcome: 'passed',
            numbers: { declineFlagId: 3, errorRateRise: 0.24 },
            detail: 'SX-2 decline flag',
          },
        ],
      }),
    );
    await s.render();
    expect(s.q('sd-ret-decline-3')!.getAttribute('href')).toBe(
      '/strategy-intelligence/market/declines/3',
    );
    teardown(s);
    s = setupPi(SdRetirementPageComponent, { permissions: ['smx.read'], params: { id: '501' } });
    s.http.expectOne(`${SD_URL}/retirements/501`).flush(
      ok({
        ...base,
        checks: [
          {
            id: 'regime-detector',
            question: 'Was the regime detector wrong?',
            outcome: 'unknown',
            numbers: {},
            detail: '',
          },
        ],
      }),
    );
    await s.render();
    expect(s.q('sd-ret-decline-untested')!.textContent).toContain('untested: no SX-2 decline flag');
    expect(s.q('sd-ret-decline-untested')!.querySelector('a')!.getAttribute('href')).toContain(
      '/strategy-intelligence/market/declines?strategyId=',
    );
  });
});
