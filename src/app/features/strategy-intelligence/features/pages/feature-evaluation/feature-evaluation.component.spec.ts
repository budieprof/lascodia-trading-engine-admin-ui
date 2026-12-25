import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPiAsync,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { RkMiniChartComponent } from '@shared/components/research-kit';

import { FeatureEvaluationPageComponent } from './feature-evaluation.component';
import { FC_URL, fcEvaluation, fcRefusedEvaluation } from '../../testing/feature-fixtures';

describe('FeatureEvaluationPageComponent (windows, decision comparison, forecast only)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureEvaluationPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  /** The kit's mini-chart wraps the chart card: stubbed there (no canvas in jsdom), as the PI timeline spec does. */
  async function open(id: string) {
    s = await setupPiAsync(
      FeatureEvaluationPageComponent,
      {
        permissions: ['smx.read'],
        stubCharts: true,
        providers: [
          { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
        ],
      },
      [RkMiniChartComponent],
    );
  }

  it('forecast only is its own outcome; every window with the decision comparison; NaN is "—"', async () => {
    await open('81');
    s!.http.expectOne(`${FC_URL}/evaluations/81`).flush(ok(fcEvaluation()));
    await s!.render();
    expect(s!.q('fc-ev-verdict')!.textContent).toContain('Forecast only');
    expect(s!.q('fc-ev-verdict')!.textContent).toContain('trading claim is unresolved');
    expect(s!.q('fc-ev-claim')!.textContent).toContain('unresolved');
    expect(s!.q('fc-ev-decisions')!.textContent).toContain('0');
    expect(s!.q('fc-ev-delta')!.textContent).toContain('4 of 5 windows improved');
    expect(s!.q('fc-ev-delta')!.textContent).toContain('mean per-window Δ −0.004000');
    expect(s!.q('fc-ev-pooled')!.textContent).toContain('−0.004500');
    expect(s!.q('fc-ev-improved')!.textContent).toContain('4 of 5');
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('improves');
    // log loss and AUC per window, and when the record became known
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('0.690 → 0.680');
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('0.520 → 0.550');
    expect(s!.el.textContent).toContain('Known');
    // the Studio study and its revision history are linked
    expect(s!.q('fc-ev-revision')!.getAttribute('href')).toBe('/research-studio/7?tab=history');
    // Brier by window: the kit chart with the windows as its table (NaN a gap, "—" in the table)
    expect(s!.q('fc-ev-chart')).not.toBeNull();
    (
      s!.el.querySelector('[data-testid="fc-ev-chart"] button[aria-pressed]') as HTMLButtonElement
    ).click();
    await s!.render();
    expect(s!.q('fc-ev-chart')!.textContent).toContain('W3');
    expect(s!.q('fc-ev-chart')!.textContent).toContain('—');
    expect(s!.q('fc-ev-win-2')!.textContent).toContain('—');
    expect(s!.q('fc-ev-win-0')!.textContent).toContain('40 → 40');
  });

  it('a refused evaluation shows the engine’s reason and no windows', async () => {
    await open('82');
    s!.http.expectOne(`${FC_URL}/evaluations/82`).flush(ok(fcRefusedEvaluation()));
    await s!.render();
    expect(s!.q('fc-ev-status')!.textContent).toContain('Refused');
    expect(s!.q('fc-ev-refusal')!.textContent).toContain('DIAGNOSTIC');
    expect(s!.q('fc-ev-windows')).toBeNull();
  });

  it('a queued evaluation says it is pending; a hidden one is not found', async () => {
    await open('83');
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
    await open('99');
    s!.http.expectOne(`${FC_URL}/evaluations/99`).flush(refused('Evaluation not found', '-14'));
    await s!.render();
    expect(s!.q('rs-panel-notFound')).not.toBeNull();
  });
});
