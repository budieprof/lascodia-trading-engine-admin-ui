import { expect, test } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';

test.use({ serviceWorkers: 'block', deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });

// The footer is sometimes painted once after it is created and before its first values are filled in. Its text then
// moved into place on a half pixel, and stayed one pixel higher than in a page that never showed that frame.
test('the footer looks the same when its values arrive a frame late', async ({
  page,
  baseURL,
  context,
}) => {
  await chartDenseEngine(page, baseURL!, { enabled: true, orderedScripts: true });
  const open = async (target: typeof page) => {
    await target.goto('/chart-analysis');
    const footer = target.locator('app-footer-version-pill footer');
    await expect(footer.locator('.base')).not.toBeEmpty();
    await expect(footer.locator('.cluster.engine')).toContainText('…');
    await target.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const tops = await footer
      .locator('.cluster, .label, .base')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
    return {
      tops,
      late: await target.evaluate(() => (window as unknown as { lateFrames?: number }).lateFrames),
      picture: await footer.screenshot({ animations: 'disabled' }),
    };
  };
  const usual = await open(page);

  const late = await context.newPage();
  await chartDenseEngine(late, baseURL!, { enabled: true, orderedScripts: true });
  await late.addInitScript(() => {
    // Whatever would fill in the new footer waits until the empty one has been painted.
    const w = window as unknown as { lateFrames: number };
    w.lateFrames = 0;
    const frame = window.requestAnimationFrame.bind(window);
    const timer = window.setTimeout.bind(window);
    const microtask = window.queueMicrotask.bind(window);
    const wait = (run: () => void): void => {
      const api = document.querySelector('app-footer-version-pill .base');
      if (!api || api.textContent!.trim() || w.lateFrames >= 3) return run();
      frame(() => {
        w.lateFrames++;
        timer(() => wait(run));
      });
    };
    // Angular fills it in from a microtask when the footer was created right after another update.
    window.queueMicrotask = (run) => microtask(() => wait(run));
    window.requestAnimationFrame = (run) => frame((now) => wait(() => run(now)));
    window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) =>
      timer(
        () => wait(() => (typeof run === 'function' ? run(...args) : undefined)),
        ms,
      )) as typeof window.setTimeout;
  });
  const delayed = await open(late);

  expect(delayed.late, 'the empty footer was painted first').toBeGreaterThan(0);
  // Soft: a failure shows both the positions and whether the picture moved.
  expect.soft(usual.tops.every(Number.isInteger), usual.tops.join()).toBe(true);
  expect.soft(delayed.tops).toEqual(usual.tops);
  expect.soft(delayed.picture.equals(usual.picture), 'same picture').toBe(true);
});
