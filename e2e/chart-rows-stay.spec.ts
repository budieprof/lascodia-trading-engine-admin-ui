import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';
import { instrumentChart } from './support/chart-matrix';
import { DENSE_NOW } from '../src/app/features/chart-analysis/overlays/__fixtures__/eurusd-h1-dense';

/**
 * Nothing that comes or goes by itself may move the plot or the ladder: a click then lands on another price than the
 * one under the pointer. All engine traffic is mocked.
 */
const KILL = '**/admin/kill-switch/global';
const SIZES = [
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [820, 1180],
  [390, 844],
  [360, 740],
] as const;

/** RAIL_MIN.right of the full-screen workspace. */
const WIDTH = '220px';

type Notice = 'offline' | 'connection' | 'kill switch' | 'kill switch unread';

class Shell {
  private hold = false;
  private kill: 'off' | 'on' | 'fails' = 'off';
  private readonly live = new Set<WebSocketRoute>();
  private readonly waiting: WebSocketRoute[] = [];

  async open(page: Page, baseURL: string, kill: 'off' | 'on' | 'fails' = 'off') {
    this.kill = kill;
    await chartDenseEngine(page, baseURL, { enabled: true });
    // After the fixture, which always says offline.
    await page.addInitScript(() => {
      let online = true;
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        get: () => online,
      });
      (window as unknown as { setOnline(on: boolean): void }).setOnline = (on) => {
        online = on;
        window.dispatchEvent(new Event(on ? 'online' : 'offline'));
      };
    });
    await page.route(KILL, (route) =>
      this.kill === 'fails'
        ? route.fulfill({
            json: {
              status: false,
              responseCode: '-11',
              data: null,
              message:
                'The engine could not read the switch because its database did not answer within thirty seconds.',
            },
          })
        : route.fulfill({
            json: { status: true, responseCode: '00', message: '', data: this.kill === 'on' },
          }),
    );
    await page.routeWebSocket(/\/api\/hubs\/trading/, (ws) => {
      ws.onMessage((m) => {
        for (const frame of String(m).split('\x1e').filter(Boolean)) {
          const p = JSON.parse(frame) as { protocol?: string; invocationId?: string };
          if (p.protocol) {
            if (this.hold) this.waiting.push(ws);
            else {
              ws.send('{}\x1e');
              this.live.add(ws);
            }
          } else if (p.invocationId)
            ws.send(JSON.stringify({ type: 3, invocationId: p.invocationId }) + '\x1e');
        }
      });
      ws.onClose(() => void this.live.delete(ws));
    });
    await page.goto('/chart-analysis');
    await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => this.live.size, { timeout: 15_000 }).toBeGreaterThan(0);
    const ladder = page.getByTestId('ladder-button');
    // A second visit finds it open: the page remembers it.
    const open = await ladder.evaluate((b) => b.classList.contains('active'));
    if ((await ladder.isVisible()) && !open) await ladder.click();
    await expect(page.getByTestId('exposure-strip')).toBeVisible();
    await expect(page.locator('.main-area .banner')).toHaveCount(kill === 'on' ? 1 : 0);
    await page.waitForTimeout(1_000);
  }

  async connection(up: boolean) {
    this.hold = !up;
    if (up)
      for (const ws of this.waiting.splice(0)) {
        ws.send('{}\x1e');
        this.live.add(ws);
      }
    else
      for (const ws of [...this.live]) {
        this.live.delete(ws);
        await ws.close({ code: 1011, reason: 'test' });
      }
  }
}

const online = (page: Page, on: boolean) =>
  page.evaluate((v) => (window as unknown as { setOnline(on: boolean): void }).setOnline(v), on);

/** Where the plot, the ladder's rows and the exposure strip are. */
const places = (page: Page) =>
  page.evaluate(() =>
    ['.chart-host', '[data-testid=ladder-grid]', '[data-testid=exposure-strip]'].map((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r ? [s, r.top, r.height] : [s, 'missing'];
    }),
  );
/** How far the chart area is scrolled. Bringing a rail button into view scrolls it, and then the places say nothing. */
const scrolled = (page: Page) =>
  page.locator('.chart-body').evaluate((e) => [e.scrollTop, e.scrollLeft]);
/** The places before anything comes or goes. The ladder may be missing on the narrow window only, and is then named. */
async function start(page: Page, width: number) {
  const before = await places(page);
  const missing = before.filter((p) => p[1] === 'missing').map((p) => p[0]);
  if (width >= 1000) expect(missing).toEqual([]);
  else console.log(`${width} px: not on the page: ${missing.join(', ') || 'nothing'}`);
  return before;
}

const text: Record<Notice, RegExp> = {
  offline: /You are offline/,
  connection: /reconnecting/i,
  'kill switch': /Global Kill Switch is engaged/,
  'kill switch unread': /Global Kill Switch state is unknown/,
};
const notice = (page: Page, n: Notice) =>
  page.locator('.main-area .banner').filter({ hasText: text[n] });

/** What a notice covers: every other thing to press or read whose middle it lies on. */
const covered = (page: Page) =>
  page.evaluate(() => {
    const notes = [...document.querySelectorAll<HTMLElement>('.main-area .banner')];
    const boxes = notes.map((n) => n.getBoundingClientRect());
    const others = document.querySelectorAll<HTMLElement>(
      'button, a, input, select, canvas, .crumb, [data-testid=ladder-grid], [role=button]',
    );
    return [...others]
      .filter((o) => !notes.some((n) => n.contains(o)) && o.checkVisibility())
      .filter((o) => {
        const r = o.getBoundingClientRect();
        return boxes.some(
          (b) =>
            r.width > 0 &&
            b.left < r.right - 0.5 &&
            b.right > r.left + 0.5 &&
            b.top < r.bottom - 0.5 &&
            b.bottom > r.top + 0.5,
        );
      })
      .map((o) => o.getAttribute('aria-label') ?? o.textContent?.trim().slice(0, 40) ?? o.tagName);
  });

/** Notices that reach up under the header. */
const underHeader = (page: Page) =>
  page.evaluate(() => {
    const edge = document.querySelector('app-header header')!.getBoundingClientRect().bottom;
    return [...document.querySelectorAll('.main-area .banner')]
      .map((b) => ({
        top: b.getBoundingClientRect().top,
        header: edge,
        text: b.textContent?.trim(),
      }))
      .filter((b) => b.top < b.header - 0.01);
  });

/** How far the last notice ends from the edge they share: none that is missing may leave a gap. */
const short = (page: Page) =>
  page.evaluate(() => {
    const row = document.querySelector('.main-area .notices-row');
    const ends = [...document.querySelectorAll('.main-area .banner')].map(
      (b) => b.getBoundingClientRect().right,
    );
    return row && ends.length
      ? Math.round(row.getBoundingClientRect().right - Math.max(...ends))
      : 0;
  });

test.describe('readability chart rows stay', () => {
  test.use({ serviceWorkers: 'block' });
  for (const [width, height] of SIZES) {
    test.describe(`${width} x ${height}`, () => {
      test.use({ viewport: { width, height } });

      test('the counts of hidden marks and cut labels never change a height', async ({
        page,
        baseURL,
      }) => {
        await new Shell().open(page, baseURL!);
        const probe = await instrumentChart(page);
        const seen = await probe.evaluate(async ({ host }) => {
          const layer = (
            host as unknown as {
              readable(): Record<'hiddenCount' | 'overflowCount', { set(n: number): void }>;
            }
          ).readable();
          const box = (s: string) => document.querySelector(s)!.getBoundingClientRect().height;
          const out: { hidden: number; cut: number; strip: number; plot: number }[] = [];
          for (const cut of [0, 1, 10, 1000])
            for (const hidden of [0, 1, 9, 10, 99, 100, 999, 1000]) {
              layer.hiddenCount.set(hidden);
              layer.overflowCount.set(cut);
              for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
              out.push({
                hidden,
                cut,
                strip: box('[data-testid=exposure-strip]'),
                plot: box('.chart-host'),
              });
            }
          return out;
        });
        expect(Math.min(...seen.map((s) => s.plot))).toBeGreaterThan(50);
        expect(new Set(seen.map((s) => `${s.strip} ${s.plot}`)).size, JSON.stringify(seen)).toBe(1);
      });

      if (width >= 1000)
        test('the narrowest ladder: a refusal names what is there now without scrolling', async ({
          page,
          baseURL,
        }) => {
          await new Shell().open(page, baseURL!);
          await start(page, width);
          const say = (text: string) =>
            page.evaluate((hint) => {
              const ng = (
                window as unknown as {
                  ng: { getComponent(e: Element): Record<string, { set(v: unknown): void }> };
                }
              ).ng;
              ng.getComponent(document.querySelector('app-ladder-panel')!)['hint'].set(hint);
            }, text);
          // The full-screen workspace may make its right column this narrow; elsewhere the ladder is wider.
          await page
            .locator('.chart-body')
            .evaluate(
              (e, w) => (e as HTMLElement).style.setProperty('--immersive-right', w),
              WIDTH,
            );
          await expect(page.locator('.side-pane')).toHaveCSS('width', WIDTH);
          await say('');
          const narrow = await places(page);
          const named = 'cancel order 1234567';
          await say(
            `Nothing sent: the rows moved. Now here: ${named}. Wait a second, then click again.`,
          );
          const slot = page.getByTestId('ladder-say');
          await expect(slot).toContainText(named);
          const inside = await slot.evaluate((e, name) => {
            const text = e.querySelector('[data-testid=ladder-hint]')!.firstChild!;
            const at = text.textContent!.indexOf(name);
            const range = document.createRange();
            range.setStart(text, at);
            range.setEnd(text, at + name.length);
            const box = e.getBoundingClientRect();
            return [...range.getClientRects()].every(
              (r) => r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5,
            );
          }, named);
          expect(inside).toBe(true);
          expect(await places(page), 'a refusal').toEqual(narrow);
          await say(
            'Orders at a price are live only (paper tickets fill at market). Switch the ladder to Live, or use Buy/Sell MKT.',
          );
          await expect(slot).toContainText('Buy/Sell MKT');
          expect(await places(page), 'the longest message').toEqual(narrow);
        });

      // Fresh to stale, at 60 s, is another text and may still wrap the strip once.
      test('the age of the account snapshot counts on without a jump', async ({
        page,
        baseURL,
      }) => {
        await new Shell().open(page, baseURL!);
        const strip = page.getByTestId('exposure-strip');
        // The fixture's snapshot was taken 5 s before its clock.
        const at = async (age: number) => {
          await page.clock.setFixedTime(new Date(DENSE_NOW - 5_000 + age * 1_000));
          // The exact age is in the text, or in the title once the text says "99+".
          await expect
            .poll(() => strip.evaluate((e) => e.textContent + e.innerHTML), { timeout: 15_000 })
            .toMatch(new RegExp(`snapshot\\s+${age} s old`, 'i'));
          const words = strip.locator('span, strong').filter({ hasText: /\d\+? s old/ });
          const width = await words.last().evaluate((e) => e.getBoundingClientRect().width);
          return { width, places: await places(page) };
        };
        // The width too: at some sizes the strip has room to spare and would not wrap anyway.
        for (const [a, b] of [
          [9, 10],
          [70, 100],
          [999, 1000],
        ]) {
          const [before, after] = [await at(a), await at(b)];
          expect.soft(after.width, `width, ${a} s to ${b} s`).toBeCloseTo(before.width, 1);
          expect.soft(after.places, `places, ${a} s to ${b} s`).toEqual(before.places);
        }
      });

      test('offline and connection notices come and go', async ({ page, baseURL }) => {
        // The first visit opens the ladder with a click, which may scroll the chart area out of view. Compare on the second.
        await new Shell().open(page, baseURL!);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        const shell = new Shell();
        await shell.open(page, baseURL!);
        const before = await start(page, width);
        const at = await scrolled(page);
        const same = async (what: string) => {
          await page.waitForTimeout(300);
          expect(await scrolled(page), what).toEqual(at);
          expect(await places(page), what).toEqual(before);
          expect(await covered(page), what).toEqual([]);
          expect(await underHeader(page), what).toEqual([]);
          expect(await short(page), what).toBe(0);
        };
        await online(page, false);
        await expect(notice(page, 'offline')).toBeVisible();
        await same('offline');
        await shell.connection(false);
        await expect(notice(page, 'connection')).toBeVisible();
        await same('offline and connection');
        await online(page, true);
        await expect(notice(page, 'offline')).toHaveCount(0);
        await same('connection');
        await shell.connection(true);
        await expect(notice(page, 'connection')).toHaveCount(0);
        await same('none');
      });

      for (const kill of ['on', 'fails'] as const)
        test(`the kill switch ${kill === 'on' ? 'is engaged' : 'cannot be read'}, with both others`, async ({
          page,
          baseURL,
        }) => {
          // The first visit opens the ladder with a click, which may scroll the chart area. The visits compared find it open.
          await new Shell().open(page, baseURL!);
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await new Shell().open(page, baseURL!);
          const before = await start(page, width);
          const at = await scrolled(page);
          const shell = new Shell();
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await page.clock.install();
          await shell.open(page, baseURL!, kill);
          const n = notice(page, kill === 'on' ? 'kill switch' : 'kill switch unread');
          // Unknown only after the second failed read, 30 s later.
          if (kill === 'fails') await page.clock.runFor(31_000);
          await expect(n).toBeVisible();
          await expect(n).toHaveAttribute('role', kill === 'on' ? 'alert' : 'status');
          expect(await scrolled(page), 'alone').toEqual(at);
          expect(await places(page), 'alone').toEqual(before);
          expect(await covered(page), 'alone').toEqual([]);
          expect(await underHeader(page), 'alone').toEqual([]);
          expect(await short(page), 'alone').toBe(0);
          await online(page, false);
          await shell.connection(false);
          await expect(notice(page, 'offline')).toBeVisible();
          await expect(notice(page, 'connection')).toBeVisible();
          await page.waitForTimeout(300);
          expect(await scrolled(page), 'all three').toEqual(at);
          expect(await places(page), 'all three').toEqual(before);
          expect(await covered(page), 'all three').toEqual([]);
          expect(await underHeader(page), 'all three').toEqual([]);
          expect(await short(page), 'all three').toBe(0);
          // First of the three, and its full text one press away.
          const tops = await page
            .locator('.main-area .banner')
            .evaluateAll((all) =>
              all.map((b) => b.getBoundingClientRect()).map((r) => r.top * 1e4 + r.left),
            );
          expect(tops[0]).toBe(Math.min(...tops));
          await n.getByRole('button', { name: 'Full text' }).click();
          await expect(n.getByRole('button', { name: 'Less' })).toBeVisible();
          const words = n.locator('> span');
          await expect(words).toBeVisible();
          expect(await words.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
          expect(await scrolled(page), 'full text').toEqual(at);
          expect(await places(page), 'full text').toEqual(before);
          expect(await underHeader(page), 'full text').toEqual([]);
        });
    });
  }
});
