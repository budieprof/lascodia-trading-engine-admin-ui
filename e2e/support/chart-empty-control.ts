import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { chartDenseEngine } from './chart-dense-engine';

/** Replay just the network cadence of a rotating run. All requests are local
 * GETs answered in Playwright. No app bundle, credentials or recorded bodies. */
export async function emptyControl(page: Page, baseURL: string, file: string, duration: number) {
  const trace: { duration: number; traffic: [number, 'xhr' | 'fetch'][] } = JSON.parse(
    readFileSync(file, 'utf8'),
  );
  expect(trace.duration).toBe(duration);
  expect(trace.traffic.length).toBeGreaterThan(0);
  expect(
    trace.traffic.every(
      ([ms, kind], i, all) =>
        Number.isInteger(ms) &&
        ms >= 0 &&
        ms >= (all[i - 1]?.[0] ?? 0) &&
        (kind === 'xhr' || kind === 'fetch'),
    ),
  ).toBe(true);
  const mock = await chartDenseEngine(page, baseURL, { syntheticFeed: true, emptyControl: true });
  const blank = new URL('/chart-empty', baseURL).href;
  let requests = 0;
  await page.route('**/*', (route) => {
    const r = route.request();
    if (r.method() !== 'GET') return route.abort();
    if (r.url() === blank)
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Empty</title>',
      });
    if (r.url() !== blank + '/poll') return route.abort();
    requests++;
    return route.fulfill({ json: {} });
  });
  await page.goto(blank);
  const driver = await page.evaluateHandle((traffic) => {
    let bid = 0;
    let index = 0;
    let errors = 0;
    let started = 0;
    let layout = 0;
    const socket = new WebSocket('ws://' + location.host + '/chart-empty/hub');
    socket.onopen = () => socket.send('{"protocol":"json","version":1}\x1e');
    socket.onmessage = ({ data }) => {
      const frame = JSON.parse(data.slice(0, -1));
      if (frame.target === 'priceUpdated') bid = frame.arguments[0].bid;
    };
    const fail = () => errors++;
    const replay = () => {
      while (index < traffic.length) {
        const [ms, kind] = traffic[index];
        const delay = started + ms - performance.now();
        if (delay > 0) {
          setTimeout(replay, Math.ceil(delay));
          return;
        }
        index++;
        if (kind === 'xhr') {
          const request = new XMLHttpRequest();
          request.open('GET', '/chart-empty/poll');
          request.onerror = fail;
          request.send();
        } else {
          void fetch('/chart-empty/poll')
            .then((r) => r.json())
            .catch(fail);
        }
      }
    };
    // Hold the trace for all three samples so the control never recovers
    // heap merely because its prerecorded input was consumed.
    return {
      start: () => {
        started = performance.now();
        replay();
      },
      switchLayout: (id: number) => (layout = id),
      status: () => ({ bid, layout, index, errors, total: traffic.length }),
    };
  }, trace.traffic);
  const quote = async (bid: number) => {
    await expect.poll(() => mock.pushQuote(bid)).toBe(true);
    await expect.poll(() => driver.evaluate((d) => d.status().bid)).toBe(bid);
  };
  let next = 103;
  const switchLayout = async (alternate: boolean) => {
    const id = mock.nextLayout(alternate, next, alternate ? '15' : '60');
    next += 2;
    await driver.evaluate((d, id) => d.switchLayout(id), id);
    expect(await driver.evaluate((d) => d.status().layout)).toBe(id);
  };
  return { mock, quote, driver, switchLayout, requests: () => requests };
}
