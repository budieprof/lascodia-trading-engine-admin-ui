import { expect, test, type Page } from '@playwright/test';
import { chartDenseEngine } from './support/chart-dense-engine';

test.use({ serviceWorkers: 'block' });

/** The drawing rail, its separators, and every button with its icon, unscrolled. Then the last button, scrolled to. */
const measure = (page: Page) =>
  page.locator('.draw-rail').evaluate((rail) => {
    rail.scrollTop = 0;
    const box = (el: Element) => {
      const { top, height } = el.getBoundingClientRect();
      return { top, height };
    };
    const separators = [...rail.querySelectorAll('.rail-sep')].map((sep) => ({
      name: 'separator',
      ...box(sep),
    }));
    const result = {
      room: rail.clientHeight,
      needed: rail.scrollHeight,
      fixed: [{ name: 'rail', ...box(rail) }, ...separators],
      buttons: [...rail.querySelectorAll('.rail-tool')].map((button) => ({
        name: button.getAttribute('aria-label'),
        ...box(button),
        icon: box(button.querySelector('svg')!),
      })),
      reachable: false,
    };
    rail.scrollTop = rail.scrollHeight;
    const last = box(rail.querySelector('.rail-tool:last-child')!);
    const own = rail.getBoundingClientRect();
    result.reachable = last.top >= own.top && last.top + last.height <= own.bottom;
    rail.scrollTop = 0;
    return result;
  });

for (const enabled of [true, false]) {
  const flag = enabled ? 'on' : 'off';

  test(
    'drawing rail buttons sit on whole pixels, readability ' + flag,
    async ({ page, baseURL }) => {
      const mock = await chartDenseEngine(page, baseURL!, { enabled });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/chart-analysis');
      await expect(page.locator('app-chart-host canvas').first()).toBeVisible({ timeout: 20_000 });
      if (enabled)
        await expect(page.getByTestId('exposure-strip')).toContainText('EXT 1 on EURUSD');
      await expect(page.locator('.draw-rail .rail-tool')).toHaveCount(enabled ? 14 : 13);

      // The two recorded sizes, then heights around every step.
      for (const [width, height] of [
        [1440, 900],
        [1280, 720],
        ...Array.from({ length: 23 }, (_, i) => [1440, 860 + i * 7]),
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(async () => {
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
        const rail = await measure(page);
        const where = width + ' x ' + height + ', rail ' + rail.room + ' px';
        const whole = (box: { top: number; height: number }) =>
          Number.isInteger(box.top) && Number.isInteger(box.height);
        const fractions = [
          ...rail.fixed.filter((box) => !whole(box)),
          ...rail.buttons.filter((button) => !whole(button) || !whole(button.icon)),
        ];
        expect(fractions, where).toEqual([]);
        const heights = [...new Set(rail.buttons.map((b) => b.height))];
        expect(heights, where).toHaveLength(1);
        expect([38, 36, 34, 32], where).toContain(heights[0]);
        expect(rail.reachable, where).toBe(true);
        // It scrolls only when even the smallest buttons do not fit.
        if (rail.needed > rail.room) expect(heights, where).toEqual([32]);
        if (height >= 900) expect(rail.needed, where).toBe(rail.room);
      }
      expect(mock.errors).toEqual([]);
    },
  );
}
