import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * Shared checks for the accessibility specs (roadmap UI5).
 *
 * Viewports. "200% zoom" is emulated the way the browser's own zoom lays a page out: a 1280×800 window at
 * 200% gives the page a 640×400 CSS-pixel viewport at device pixel ratio 2, so the spec uses exactly that
 * (`viewport` 640×400, `deviceScaleFactor` 2). It is not the browser's zoom control itself, and not CSS
 * `zoom` (which keeps the 1280 px layout). "Narrow" is a 375×812 phone; WCAG 1.4.10 reflow asks for 320 px.
 */
export const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  narrow: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 },
  zoom200: { viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 },
} as const;

export type ViewportName = keyof typeof VIEWPORTS;

/** WCAG 2.1 A + AA, colour contrast INCLUDED (the older smoke specs switch it off). */
export async function axeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} — ${n.failureSummary ?? ''}`),
  }));
}

/** Waits for the console shell and the page's first reads, so axe scans a settled DOM. */
export async function settled(page: Page): Promise<void> {
  await expect(page.locator('main#main-content')).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  // Let route-entry animations and skeleton → empty-state swaps finish.
  await page.waitForTimeout(300);
}

/** WCAG 1.4.10: the document itself never scrolls sideways (wide tables scroll inside their own box). */
export async function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** What the keyboard is on: a readable key and whether a focus indicator is drawn. */
export interface FocusStop {
  key: string;
  inMain: boolean;
  indicator: boolean;
}

export async function focusStop(page: Page): Promise<FocusStop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const shadow = style.boxShadow !== 'none';
    // ag-Grid draws its cell / header focus ring with a ::after pseudo-element.
    const after = getComputedStyle(el, '::after');
    const pseudo =
      (after.content !== 'none' && after.borderStyle !== 'none' && parseFloat(after.borderWidth) > 0) ||
      (after.content !== 'none' && after.outlineStyle !== 'none' && parseFloat(after.outlineWidth) > 0);
    return {
      key: `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}|${name.slice(0, 50)}`,
      inMain: !!document.querySelector('main')?.contains(el),
      indicator: outline || shadow || pseudo,
    };
  });
}

/** Every control in `main` the Tab key should reach: visible, enabled, not removed from the order. */
export async function tabbableInMain(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector('main')!;
    const selector =
      'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable="true"]';
    return [...main.querySelectorAll<HTMLElement>(selector)]
      .filter(
        (el) =>
          el.tabIndex >= 0 &&
          !(el as HTMLButtonElement).disabled &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility !== 'hidden' &&
          !el.closest('[inert], [aria-hidden="true"]') &&
          // ag-Grid manages its own roving focus: one Tab stop into the grid, arrows inside it.
          !el.closest('.ag-root-wrapper .ag-center-cols-viewport, .ag-header-viewport, .ag-pinned-right-cols-container, .ag-pinned-right-header'),
      )
      .map((el) => {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ');
        return `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}|${name.slice(0, 50)}`;
      });
  });
}
