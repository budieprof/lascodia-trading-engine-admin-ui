import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureEvaluationPageComponent } from './feature-evaluation.component';
import { FC_URL, fcEvaluation, fcRefusedEvaluation } from '../../testing/feature-fixtures';

describe('FeatureEvaluationPageComponent (windows, decision comparison, forecast only)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEvaluationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function open(id: string) {
    s = setupPi(FeatureEvaluationPageComponent, {
      permissions: ['smx.read'],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
      ],
    });
  }

  it('forecast only is its own outcome; every window with the decision comparison; NaN is "—"', async () => {
    open('81');
    s!.http.expectOne(`${FC_URL}/evaluations/81`).flush(ok(fcEvaluation()));
    await s!.render();
    expect(s!.q('fc-ev-verdict')!.textContent).toContain('Forecast only');
    expect(s!.q('fc-ev-verdict')!.textContent).toContain('trading claim is unresolved');
    expect(s!.q('fc-ev-claim')!.textContent).toContain('unresolved');
    expect(s!.q('fc-ev-decisions')!.textContent).toContain('0');
    expect(s!.q('fc-ev-delta')!.textContent).toContain('4/5 windows improved');
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('improves');
    expect(s!.q('fc-ev-win-2')!.textContent).toContain('—');
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('40 → 40');
  });

  it('a refused evaluation shows the engine’s reason and no windows', async () => {
    open('82');
    s!.http.expectOne(`${FC_URL}/evaluations/82`).flush(ok(fcRefusedEvaluation()));
    await s!.render();
    expect(s!.q('fc-ev-status')!.textContent).toContain('Refused');
    expect(s!.q('fc-ev-refusal')!.textContent).toContain('DIAGNOSTIC');
    expect(s!.q('fc-ev-windows')).toBeNull();
  });

  it('a queued evaluation says it is pending; a hidden one is not found', async () => {
    open('83');
    s!.http.expectOne(`${FC_URL}/evaluations/83`).flush(
      ok(
        fcEvaluation({
          id: 83,
          status: 'Queued',
          verdict: 'None',
          result: null,
          completedAtUtc: null,
        }),
      ),
    );
    await s!.render();
    expect(s!.q('fc-ev-pending')!.textContent).toContain('next pass');
    teardown(s);
    open('99');
    s!.http.expectOne(`${FC_URL}/evaluations/99`).flush(refused('Evaluation not found', '-14'));
    await s!.render();
    expect(s!.q('rs-panel-notFound')).not.toBeNull();
  });
});
