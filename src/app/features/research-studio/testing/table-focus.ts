import { expect } from 'vitest';

/** Check the table's own scroller, even inside another region or a disclosure. */
export function expectTableFocus(table: Element | null, name: string | RegExp): void {
  expect(table?.tagName).toBe('TABLE');
  const region = table!.parentElement!;
  for (let ancestor = region.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  expect(region.matches('.rk-table-wrap, .tbl-wrap, .scroll')).toBe(true);
  expect(region.getAttribute('role')).toBe('region');
  expect(region.getAttribute('aria-label')).toMatch(name);
  expect(region.tabIndex).toBe(0);
  region.focus();
  expect(document.activeElement).toBe(region);
}
