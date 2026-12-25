import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { teardown, type PiSetup } from '@features/portfolio-intelligence/testing/pi-testbed';

import { MiComparisonPageComponent } from './mi-comparison.component';
import {
  MI_URL,
  miComparison,
  miComparisonEpisodeDependent,
  miComparisonFailed,
  miComparisonNoInterval,
  miComparisonQueued,
  miStatus,
} from '../../testing/market-fixtures';
import { setupMi } from '../../testing/market-testbed';

describe('MiComparisonPageComponent (SX-2 one comparison)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<MiComparisonPageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const open = async (id: string, body: object) => {
    s = await setupMi(MiComparisonPageComponent, { status: miStatus(), params: { id } });
    s.http.expectOne(`${MI_URL}/regime-comparisons/${id}`).flush(body);
    await s.render();
  };

  it('verdict in words, the engine’s difference in the frozen currency, interval, episodes, delay, sources, policy', async () => {
    await open('4', ok(miComparison()));
    expect(s!.q('mi-comparison-title')!.textContent).toContain(
      'Regime-aware is better after switching costs',
    );
    expect(s!.q('mi-comparison-kpi-diff')!.textContent).toContain('+412.50');
    expect(s!.el.textContent).toContain('USD');
    expect(s!.q('mi-comparison-interval')).not.toBeNull();
    expect(s!.q('mi-comparison-no-interval')).toBeNull();
    expect(s!.q('mi-comparison-episode-table')!.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(s!.q('mi-comparison-sources')!.textContent).toContain('not what the strategy saw');
    expect(s!.q('mi-comparison-aware-fills')!.textContent).toContain('3 hypothetical');
    expect(s!.q('mi-comparison-policy')!.textContent).toContain('s42');
    expect(s!.q('mi-comparison-links')!.textContent).toContain('Account #7');
    // The members and the subject strategy are named by the engine (gap G6); no "as known now" any more.
    expect(s!.q('mi-comparison-member-s42')!.textContent).toContain('EURUSD breakout (#42)');
    expect(s!.el.textContent).not.toContain('as known now');
    expect(s!.el.textContent).not.toContain('Strategy #');
  });

  it('as of a time: the as-of goes to the engine; a comparison not finished then reads Queued and does not poll', async () => {
    s = await setupMi(MiComparisonPageComponent, {
      status: miStatus(),
      params: { id: '4' },
      query: { asOf: '2026-12-21T09:00:30.000Z' },
    });
    s.http
      .expectOne(`${MI_URL}/regime-comparisons/4?asOf=2026-12-21T09%3A00%3A30.000Z`)
      .flush(ok({ ...miComparisonQueued(), id: 4, asOfUtc: '2026-12-21T09:00:30Z' }));
    await s.render();
    expect(s.q('mi-comparison-status')!.textContent).toContain('Queued');
    expect(s.q('mi-comparison-polling')).toBeNull();
    expect(s.q('mi-asof-active')!.textContent).toContain('Viewing as known at');
  });

  it('no interval says so in the engine’s words (never a zero-width bar); episode dependence names the flipping episode', async () => {
    await open('9', ok(miComparisonNoInterval()));
    expect(s!.q('mi-comparison-no-interval')!.textContent).toContain(
      'No interval: Only 12 comparable',
    );
    teardown(s);
    await open('10', ok(miComparisonEpisodeDependent()));
    expect(s!.q('mi-comparison-title')!.textContent).toContain('Depends on one episode');
    expect(s!.q('mi-comparison-episode-table')!.textContent).toContain('flips the sign');
  });

  it('Queued polls (notice), Failed shows the error, -14 is hidden', async () => {
    await open('5', ok(miComparisonQueued()));
    expect(s!.q('mi-comparison-polling')!.textContent).toContain('every 10 s');
    s!.fixture.destroy();
    teardown(s);
    await open('8', ok(miComparisonFailed()));
    expect(s!.q('mi-comparison-failed')!.textContent).toContain('stored no opportunities');
    teardown(s);
    await open('77', refused('Regime comparison not found', '-14'));
    expect(s!.q('mi-cmp-hidden')!.textContent).toContain('Hidden from you or does not exist');
  });
});
