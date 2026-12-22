import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiComparisonAuthorComponent } from './pi-comparison-author.component';
import { PI_URL, ok, piComparison } from '../../testing/pi-fixtures';
import { piAuthorComparison, piReproduction } from '../../testing/pi-author-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiComparisonAuthorComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiComparisonAuthorComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('policy provenance, DiagnoseFirst with its reason, the playbook findings', async () => {
    s = setupPi(PiComparisonAuthorComponent, {
      inputs: { comparison: piAuthorComparison(piComparison()) },
    });
    await s.render();
    expect(s.q('pi-cmp-policy')!.textContent).toContain('policy #41 v2');
    expect(s.q('pi-cmp-diagnose-first-2')!.textContent).toContain('minimum lot rounding');
    expect(s.q('pi-cmp-finding-little-capital')!.textContent).toContain('Blocks reallocation');
  });

  it('reproduce (portfolio.manage) shows the digest match', async () => {
    s = setupPi(PiComparisonAuthorComponent, {
      permissions: ['portfolio.read', 'portfolio.manage'],
      inputs: { comparison: piAuthorComparison(piComparison()) },
    });
    await s.render();
    expect(s.q('pi-cmp-reproduce')).not.toBeNull();
    s.fixture.componentInstance.reproduce();
    const req = s.http.expectOne(`${PI_URL}/comparisons/91/reproduce`);
    expect(req.request.method).toBe('POST');
    req.flush(ok(piReproduction()));
    await s.render();
    expect(s.q('pi-cmp-reproduction')!.textContent).toContain('Reproduced: digests match.');
    expect(s.q('pi-cmp-repro-result')!.textContent).toContain('(match)');
  });

  it('a reader has no reproduce action; a stale comparison says why', async () => {
    const c = {
      ...piAuthorComparison(piComparison()),
      invalidatedAtUtc: '2026-12-21T00:00:00Z',
      invalidatedByPolicyVersion: 3,
      invalidationReason: 'policy 41 v3 changed caps since v2',
    };
    s = setupPi(PiComparisonAuthorComponent, { inputs: { comparison: c } });
    await s.render();
    expect(s.q('pi-cmp-reproduce')).toBeNull();
    expect(s.q('pi-cmp-stale')!.textContent).toContain('changed caps');
  });
});
