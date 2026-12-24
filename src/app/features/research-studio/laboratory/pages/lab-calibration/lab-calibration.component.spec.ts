import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LAB_URL, labCalibration } from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabCalibrationPageComponent } from './lab-calibration.component';

describe('LabCalibrationPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabCalibrationPageComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  it('a curve per protocol and k, null points against the 5% bar, the raw evidence', async () => {
    s = setupLab(LabCalibrationPageComponent, { params: { id: '3' }, stubCharts: true });
    s.http.expectOne(`${LAB_URL}/calibrations/3`).flush(ok(labCalibration()));
    await s.render();
    expect(s.q('lab-cal-status')!.textContent).toContain('Completed');
    for (const p of ['sd-eval/1', 'sd-eval/2'])
      for (const k of [1, 10, 50])
        expect(s.q(`lab-cal-chart-${p}-k${k}`), `${p} k${k}`).not.toBeNull();
    expect(s.q('lab-cal-null-sd-eval/1-null-e40-k50')!.textContent).toContain(
      '3 of 20 admitted · above 5 %',
    );
    expect(s.q('lab-cal-null-sd-eval/2-null-e40-k50')!.textContent).toContain('within 5 %');
    expect(s.q('lab-cal-kpi-nulls-sd-eval/1')!.textContent).toContain('8');
    expect(s.q('lab-cal-kpi-trials')!.textContent).toContain('9920');
    expect(s.q('lab-cal-evidence')!.textContent).toContain('calibration-run-3.json');
  });

  it('no curve yet is an empty state; a switched-off capability is disabled, not empty', async () => {
    s = setupLab(LabCalibrationPageComponent, { params: { id: '3' }, stubCharts: true });
    s.http
      .expectOne(`${LAB_URL}/calibrations/3`)
      .flush(ok(labCalibration({ status: 'Running', curveJson: null })));
    await s.render();
    expect(s.q('lab-cal-empty')).not.toBeNull();
    s.activity.poll();
    s.http.expectOne(`${LAB_URL}/calibrations/3`).flush(ok(labCalibration()));
    teardownLab(s);
    s = setupLab(LabCalibrationPageComponent, { params: { id: '3' } });
    s.http
      .expectOne(`${LAB_URL}/calibrations/3`)
      .flush(refused('Calibration runs are switched off.', '-503'));
    await s.render();
    expect(s.el.querySelector('[data-testid="rs-panel-disabled"]')).not.toBeNull();
  });
});
