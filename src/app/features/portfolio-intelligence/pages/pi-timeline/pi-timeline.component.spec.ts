import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { RkMiniChartComponent } from '@shared/components/research-kit';

import { PiTimelinePageComponent } from './pi-timeline.component';
import { PI_URL, ok, piTimeline, refused } from '../../testing/pi-fixtures';
import { setupPiAsync, teardown, type PiSetup } from '../../testing/pi-testbed';

const TL = `${PI_URL}/accounts/7/timeline`;
/** The research kit's mini-chart wraps the chart card: stub it there too (no canvas in jsdom). */
const KIT_CHARTS = [RkMiniChartComponent];
const isTimeline = (r: { url: string }) => r.url.startsWith(TL);

describe('PiTimelinePageComponent (FR-P02, one declared clock)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiTimelinePageComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  it('labels the one clock and shows every series with gaps as gaps', async () => {
    s = await setupPiAsync(PiTimelinePageComponent, { stubCharts: true }, KIT_CHARTS);
    expect(s.q('rs-panel-loading')).not.toBeNull();
    const req = s.http.expectOne(isTimeline);
    expect(req.request.urlWithParams).toContain('from=');
    expect(req.request.urlWithParams).toContain('to=');
    req.flush(ok(piTimeline()));
    await s.render();
    expect(s.q('pi-timeline-clock')!.textContent).toContain('New York trading day');
    expect(s.q('pi-timeline-clock')!.textContent).toContain('UTC');
    expect(s.q('pi-timeline-gaps')!.textContent).toContain('1');
    expect(s.q('pi-timeline-refused')!.textContent).toContain('3 / 6');
    expect(s.q('pi-timeline-reasons')!.textContent).toContain('capacity.max_open');
    expect(s.q('pi-timeline-members')!.textContent).toContain('Strategy #1208');
    const days = s.q('pi-timeline-days')!.textContent!;
    expect(days).toContain('unavailable');
    expect(days).toContain('balances: feed unavailable');
    // Seven charts, each subtitled with the clock.
    expect(s.el.querySelectorAll('app-chart-card').length).toBe(7);
  });

  it('a window of no days is empty (not an error); refusals are errors', async () => {
    s = await setupPiAsync(PiTimelinePageComponent, { stubCharts: true }, KIT_CHARTS);
    s.http.expectOne(isTimeline).flush(ok(piTimeline({ days: [] })));
    await s.render();
    expect(s.q('rs-panel-empty')).not.toBeNull();
    (s.q('pi-timeline-preset-90') as HTMLButtonElement).click();
    s.http.expectOne(isTimeline).flush(refused('The window is at most 400 days.', '-11'));
    await s.render();
    expect(s.q('rs-panel-error')!.textContent).toContain('400 days');
  });

  it('reloads on a timeline push for its account only', async () => {
    s = await setupPiAsync(
      PiTimelinePageComponent,
      { stubCharts: true, withActivity: true },
      KIT_CHARTS,
    );
    s.http.expectOne(isTimeline).flush(ok(piTimeline()));
    await s.render();
    s.activity.tickles.next({
      views: ['timeline'],
      cause: 'push',
      event: { kind: 'timeline.updated', tradingAccountId: 99 },
    });
    s.http.expectNone(isTimeline);
    s.activity.tickles.next({
      views: ['timeline'],
      cause: 'push',
      event: { kind: 'timeline.updated', tradingAccountId: 7 },
    });
    s.http.expectOne(isTimeline).flush(ok(piTimeline()));
    await s.render();
    expect(s.q('pi-timeline-clock')).not.toBeNull();
  });
});
