import { afterEach, describe, expect, it } from 'vitest';

import { PiAlternativesComponent } from './pi-alternatives.component';
import { piComparison } from '../../testing/pi-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';

describe('PiAlternativesComponent (alternatives side by side, FR-P06)', () => {
  let s: PiSetup<PiAlternativesComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('every alternative with its difference from Keep, ruled-out and compliance states', async () => {
    s = await setupPiAsync(PiAlternativesComponent, {
      inputs: { comparison: piComparison(), currency: 'USD' },
    });
    await s.render();
    expect(s.q('pi-alt-row-Keep')).not.toBeNull();
    expect(s.q('pi-alt-delta-Keep')!.textContent!.trim()).toBe('—');
    expect(s.q('pi-alt-delta-AddSubstitute')!.textContent).toContain('-800.00');
    expect(s.q('pi-alt-delta-ReduceLeaveUnused')!.textContent).toContain('-1,300.00');
    expect(s.q('pi-alt-row-AddSubstitute')!.textContent).toContain('Compliance incomplete');
    expect(s.q('pi-alt-row-Defer')!.textContent).toContain('Ruled out');
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(6);
  });

  it('shows refused statistic comparisons with the engine’s reason', async () => {
    s = await setupPiAsync(PiAlternativesComponent, { inputs: { comparison: piComparison() } });
    await s.render();
    expect(s.q('pi-alt-refused')!.textContent).toContain('Refused:');
    expect(s.q('pi-alt-uncertainty')!.textContent).toContain('includes zero');
    expect(s.q('pi-alt-uncertainty')!.textContent).toContain('provisional');
    expect(s.q('pi-alt-members')!.textContent).toContain('not in this path');
    expect(s.q('pi-alt-compliance')!.textContent).toContain('trailing loss rule');
  });

  it('no alternative yet is said plainly', async () => {
    s = await setupPiAsync(PiAlternativesComponent, {
      inputs: { comparison: piComparison({ alternatives: [] }) },
    });
    await s.render();
    expect(s.el.textContent).toContain('No alternative has been replayed yet.');
  });
});
