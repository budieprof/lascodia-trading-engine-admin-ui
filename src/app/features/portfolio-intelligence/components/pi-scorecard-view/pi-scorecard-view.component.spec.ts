import { beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiScorecardViewComponent } from './pi-scorecard-view.component';
import { piScorecard } from '../../testing/pi-observe-fixtures';

describe('PiScorecardViewComponent (FR-P24 with denominators)', () => {
  beforeAll(async () => resolveJitResources());

  it('the population first, every measure with its denominator, by objective and by market environment', () => {
    TestBed.configureTestingModule({ imports: [PiScorecardViewComponent] });
    const f = TestBed.createComponent(PiScorecardViewComponent);
    f.componentRef.setInput('report', piScorecard());
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    expect(q('pi-sc-population')!.textContent).toContain('startStateUnreconstructable');
    expect(q('pi-sc-scored')!.textContent).toContain('12');
    expect(q('pi-sc-m-netMean')!.textContent).toContain('(n = 5)');
    expect(q('pi-sc-m-missed')!.textContent).toContain('none of 0');
    expect(q('pi-sc-m-nothing')!.textContent).toContain('2 of 12');
    expect(q('pi-sc-calibration')!.textContent).toContain('10 of 12 intervals hit');
    expect(q('pi-sc-objective')!.textContent).toContain('preserve drawdown buffer');
    expect(q('pi-sc-environment')!.textContent).toContain('trend-high-vol');
    TestBed.resetTestingModule();
  });
});
