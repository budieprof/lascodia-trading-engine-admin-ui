import { afterEach, describe, expect, it } from 'vitest';

import { RkMiniChartComponent } from '@shared/components/research-kit';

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
    s = await setupPiAsync(
      PiAlternativesComponent,
      { inputs: { comparison: piComparison(), currency: 'USD' } },
      [RkMiniChartComponent],
    );
    await s.render();
    expect(s.q('pi-alt-row-Keep')).not.toBeNull();
    // Keep is pinned first and marked as the baseline
    const body = s.q('pi-alt-table')!.querySelectorAll('tbody tr');
    expect(body[0].getAttribute('data-testid')).toBe('pi-alt-row-Keep');
    expect(body[0].textContent).toContain('Keep · baseline');
    expect(s.q('pi-alt-delta-Keep')!.textContent!.trim()).toBe('—');
    // every money cell carries the account currency
    expect(s.q('pi-alt-delta-AddSubstitute')!.textContent).toContain('-800.00 USD');
    expect(s.q('pi-alt-delta-ReduceLeaveUnused')!.textContent).toContain('-1,300.00 USD');
    expect(s.q('pi-alt-table')!.querySelector('thead')!.textContent).toContain('(USD)');
    expect(s.q('pi-alt-row-AddSubstitute')!.textContent).toContain('Compliance incomplete');
    expect(s.q('pi-alt-row-Defer')!.textContent).toContain('Ruled out');
    // three kit charts (Δ vs Keep, underwater, margin) — the bar charts that repeated the table are gone
    expect(s.el.querySelectorAll('rk-mini-chart').length).toBe(3);
    expect(s.q('pi-alt-chart-delta')).not.toBeNull();
    // secondary columns behind "More columns"
    expect(s.q('pi-alt-table')!.textContent).not.toContain('Peak concentration');
    s.q('pi-alt-more')!.click();
    await s.render();
    expect(s.q('pi-alt-table')!.textContent).toContain('Peak concentration');
  });

  it('formats the uncertainty with the currency', async () => {
    s = await setupPiAsync(
      PiAlternativesComponent,
      { inputs: { comparison: piComparison(), currency: 'USD' } },
      [RkMiniChartComponent],
    );
    await s.render();
    const u = s.q('pi-alt-uncertainty')!.textContent!;
    expect(u).toContain('-5.20 USD');
    expect(u).toContain('[-12.00, +1.50] USD');
  });

  it('shows refused statistic comparisons with the engine’s reason', async () => {
    s = await setupPiAsync(
      PiAlternativesComponent,
      { inputs: { comparison: piComparison() } },
      [RkMiniChartComponent],
    );
    await s.render();
    expect(s.q('pi-alt-refused')!.textContent).toContain('Refused:');
    expect(s.q('pi-alt-uncertainty')!.textContent).toContain('includes zero');
    expect(s.q('pi-alt-uncertainty')!.textContent).toContain('provisional');
    expect(s.q('pi-alt-members')!.textContent).toContain('not in this path');
    expect(s.q('pi-alt-compliance')!.textContent).toContain('trailing loss rule');
  });

  it('no alternative yet is said plainly', async () => {
    s = await setupPiAsync(
      PiAlternativesComponent,
      { inputs: { comparison: piComparison({ alternatives: [] }) } },
      [RkMiniChartComponent],
    );
    await s.render();
    expect(s.el.textContent).toContain('No alternative has been replayed yet.');
  });
});
