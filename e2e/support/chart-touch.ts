import { expect, type CDPSession, type Locator } from '@playwright/test';
import type { Probe } from './chart-matrix';
import { DENSE_ORDER, DENSE_POSITION } from '../../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

export type Point = { x: number; y: number };

/** Dispatch real touch contacts. Finger order and IDs stay fixed across the move events. */
export async function gesture(
  session: CDPSession,
  start: Point[],
  moves: Point[][] = [],
  hold = 0,
) {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(({ x, y }, id) => ({ id: id + 1, x, y })),
    });
  await send('touchStart', start);
  try {
    for (const step of moves) await send('touchMove', step);
    if (hold) await new Promise(resolve => setTimeout(resolve, hold));
  } finally {
    await send('touchEnd', []);
  }
}

/** Use actual paint coordinates. Keep both ordinary zoom contacts clear of trade levels,
 * hit regions, the event lane and any floating DOM controls, including with the flag off. */
export async function chartTouchPoints(probe: Probe) {
  return probe.evaluate(async ({ host, settle }, prices) => {
    await settle();
    const plot = document.querySelector('app-chart-host .chart-host')!;
    const bounds = plot.getBoundingClientRect();
    const pane = host.chart.paneSize(0);
    const left = bounds.left + host.chart.priceScale('left').width();
    const hits = host.readable()?.hits;
    const targets = [...(hits?.marks ?? []), ...(hits?.edges ?? [])];
    const avoid = [...targets, ...(hits?.lines.flatMap(h => h.box ? [h.box] : []) ?? [])];
    const lines = [
      ...prices.map(p => host.price.priceToCoordinate(p)),
      ...(hits?.lines.map(line => line.y) ?? []),
    ];
    const screen = (x: number, y: number) => ({ x: left + x, y: bounds.top + y });
    const clear = (x: number, y: number) =>
      plot.contains(document.elementFromPoint(left + x, bounds.top + y)) &&
      !avoid.some(b => x >= b.x - 4 && x <= b.x + b.width + 4 && y >= b.y - 4 && y <= b.y + b.height + 4);
    for (let y = 32; y < pane.height - 32; y += 8) {
      if (lines.some(ly => ly !== null && Math.abs(ly - y) < 16)) continue;
      for (let x = 36; x < pane.width - 112; x += 12) {
        if (clear(x, y) && clear(x + 72, y)) {
          const tag = hits?.lines.find(h => h.line.source === 'external')?.box;
          return {
            first: screen(x, y),
            second: screen(x + 72, y),
            external: tag && screen(tag.x + tag.width / 2, tag.y + tag.height / 2),
          };
        }
      }
    }
    throw new Error('No unobstructed pair of touch points in the price pane');
  }, [DENSE_POSITION.averageEntryPrice, DENSE_POSITION.stopLoss, DENSE_POSITION.takeProfit, DENSE_ORDER.price]);
}

export async function scrollMarkDetails(session: CDPSession, dialog: Locator) {
  const scroll = await dialog.evaluateHandle(el => {
    const area = el.getAttribute('data-scroll')!;
    return area === 'dialog' ? el : el.querySelector<HTMLElement>('.' + area)!;
  });
  const { x, y, travel } = await scroll.evaluate(el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.bottom - 8, travel: Math.min(140, r.height - 16) };
  });
  expect(travel).toBeGreaterThan(24);
  const before = await scroll.evaluate(el => el.scrollTop);
  await gesture(session, [{ x, y }], [0.3, 0.6, 1].map(f => [{ x, y: y - f * travel }]), 200);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(before);
  await scroll.dispose();
}
