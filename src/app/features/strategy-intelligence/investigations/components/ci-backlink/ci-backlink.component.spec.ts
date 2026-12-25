import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { CiBacklinkComponent } from './ci-backlink.component';
import { CI_URL, ciInvestigation, ciPaged } from '../../testing/investigation-fixtures';

const isList = (r: { url: string }) => r.url.startsWith(`${CI_URL}/investigations/list`);

describe('CiBacklinkComponent (UX gaps 2026-12-23: RI / PI → SX-6)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<CiBacklinkComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('an RI investigation lists the SX-6 investigations tied to it, by name', async () => {
    s = setupPi(CiBacklinkComponent, {
      permissions: ['smx.read'],
      inputs: { researchInvestigationId: 640 },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('researchInvestigationId=640');
    req.flush(ok(ciPaged([ciInvestigation()])));
    await s.render();
    expect(s.q('ci-backlink-71')!.getAttribute('href')).toBe(
      '/strategy-intelligence/investigations/71',
    );
    expect(s.q('ci-backlink-71')!.textContent).toContain('EURUSD H1 compression');
  });

  it('a PI comparison asks by comparison; nothing renders when none, refused, or without smx.read', async () => {
    s = setupPi(CiBacklinkComponent, {
      permissions: ['smx.read'],
      inputs: { portfolioComparisonId: 9 },
    });
    const req = s.http.expectOne(isList);
    expect(req.request.url).toContain('portfolioComparisonId=9');
    req.flush(ok(ciPaged([])));
    await s.render();
    expect(s.q('ci-backlink')).toBeNull();
    teardown(s);
    s = setupPi(CiBacklinkComponent, {
      permissions: ['portfolio.read'],
      inputs: { portfolioComparisonId: 9 },
    });
    expect(s.http.match(isList)).toHaveLength(0);
    await s.render();
    expect(s.q('ci-backlink')).toBeNull();
  });
});
