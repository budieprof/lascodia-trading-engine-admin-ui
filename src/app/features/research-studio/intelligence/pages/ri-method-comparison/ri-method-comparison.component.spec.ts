import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiMethodComparisonPageComponent } from './ri-method-comparison.component';
import { RI_URL, ok, paged } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import {
  riAssignment,
  riComparison,
  riEvaluation,
  riShadowCycle,
} from '../../testing/ri-fixtures-method';

const C = `${RI_URL}/method-learning/comparisons/5`;
const starts = (p: string) => (r: { urlWithParams: string }) => r.urlWithParams.startsWith(p);

describe('RiMethodComparisonPageComponent (RI-11 Director comparison)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(): Promise<void> {
    p = await routedPage(
      RiMethodComparisonPageComponent,
      'method/comparisons/:id',
      '/ri/method/comparisons/5',
      ['intel.read'],
    );
  }

  it('protocol digest verified, arms, assignments with logged probabilities, shadow cycles, evaluations', async () => {
    await open();
    p.http.expectOne(C).flush(ok(riComparison()));
    await p.render();
    p.http.expectOne(starts(`${C}/assignments?`)).flush(ok(paged([riAssignment()])));
    p.http.expectOne(starts(`${C}/shadow-cycles?`)).flush(ok(paged([riShadowCycle()])));
    p.http.expectOne(starts(`${C}/evaluations?`)).flush(ok(paged([riEvaluation()])));
    await p.render();
    expect(p.q('ri-mc-phase')!.textContent).toContain('Shadow');
    expect(p.q('ri-mc-verified')!.textContent).toContain('reproduces its digest');
    expect(p.q('ri-mc-digest')!.textContent).toContain('r1r2r3');
    expect(p.q('ri-mc-arms')!.textContent).toContain('simple rule');
    const a = p.q('ri-mc-assignment-61')!;
    expect(a.textContent).toContain('Incumbent 0.333');
    expect(a.textContent).toContain('draw 0.5123');
    expect(a.textContent).toContain('held-out instrument');
    expect(p.q('ri-mc-cycle-81')!.textContent).toContain('50.0 %');
    expect(p.q('ri-mc-eval-91')!.textContent).toContain('held');
    // the rate's unit is visible, not only in an sr-only caption; the lifecycle is a timeline
    expect(p.el().textContent).toContain('per 100 units');
    expect(p.q('ri-mc-events')!.textContent).toContain('Registered from the committed template.');
    expect(p.q('ri-mc-events')!.textContent).toContain('not reached yet');
    expect(p.el().textContent).toContain('Improvement');
  });

  it('a registration that does not reproduce its digest makes no claim', async () => {
    await open();
    p.http
      .expectOne(C)
      .flush(
        ok(riComparison({ registrationVerified: false, verificationProblem: 'digest mismatch' })),
      );
    await p.render();
    for (const r of p.http.match(() => true)) r.flush(ok(paged([])));
    await p.render();
    expect(p.q('ri-mc-verified')!.textContent).toContain(
      'does NOT reproduce its digest: digest mismatch',
    );
  });

  it('filtering assignments by arm re-reads with arm=', async () => {
    await open();
    p.http.expectOne(C).flush(ok(riComparison()));
    await p.render();
    for (const r of p.http.match(() => true)) r.flush(ok(paged([])));
    await p.render();
    const sel = p.q('ri-mc-arm') as HTMLSelectElement;
    sel.value = sel.options[2].value;
    sel.dispatchEvent(new Event('change'));
    await p.render();
    expect(p.http.expectOne(starts(`${C}/assignments?`)).request.urlWithParams).toContain(
      'arm=Challenger',
    );
  });
});
