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
      '3 of 20 admitted · ≤ 36 % at 95 % · above 5 %',
    );
    // 0 of 20 never claims "within 5 %": the bound is shown and the chip says too few to tell.
    expect(s.q('lab-cal-null-sd-eval/2-null-e40-k50')!.textContent).toContain(
      '0 of 20 admitted · ≤ 16 % at 95 % · too few nulls to tell',
    );
    // The smallest effect each protocol recovers ≥ 80 % of the time, per episodes × k.
    expect(s.q('lab-cal-mde-sd-eval/2')!.textContent).toContain('4 pips');
    expect(s.q('lab-cal-mde-sd-eval/2')!.textContent).toContain('not reached');
    expect(s.q('lab-cal-kpi-nulls-sd-eval/1')!.textContent).toContain('8');
    expect(s.q('lab-cal-kpi-trials')!.textContent).toContain('9920');
    expect(s.q('lab-cal-evidence')!.textContent).toContain('calibration-run-3.json');
  });

  it('a bar the engine did not send is never guessed as 5 %', async () => {
    const run = labCalibration();
    const curve = { ...(run.curveJson as Record<string, unknown>) };
    delete curve['NullAdmissionBar'];
    s = setupLab(LabCalibrationPageComponent, { params: { id: '3' }, stubCharts: true });
    s.http.expectOne(`${LAB_URL}/calibrations/3`).flush(ok({ ...run, curveJson: curve }));
    await s.render();
    expect(s.el.textContent).toContain('bar not sent');
    expect(s.el.textContent).not.toContain('5 % bar');
    expect(s.q('lab-cal-null-sd-eval/2-null-e40-k50')!.textContent).not.toContain('too few');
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
