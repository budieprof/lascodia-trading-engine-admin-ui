import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  parseTemplate,
  TmplAstRecursiveVisitor,
  tmplAstVisitAll,
  type TmplAstElement,
} from '@angular/compiler';
import { describe, expect, it } from 'vitest';

import { SPLIT_LAYOUTS } from '../../compare/split-panels.controller';

// Inspect the real bindings, including the controls behind @if and @for.
// The mocked C11 journey checks the rendered accessibility tree at both breakpoints.
function controls(file: string) {
  const path = resolve(
    process.cwd(),
    'src/app/features/chart-analysis/pages/chart-analysis-page',
    file,
  );
  const template = parseTemplate(readFileSync(path, 'utf8'), path);
  expect(template.errors).toBeNull();
  const elements: TmplAstElement[] = [];
  class Collect extends TmplAstRecursiveVisitor {
    override visitElement(node: TmplAstElement): void {
      elements.push(node);
      super.visitElement(node);
    }
  }
  tmplAstVisitAll(new Collect(), template.nodes);
  return elements;
}

const toolbar = controls('chart-analysis-page.component.html');
const overlays = controls('chart-overlays-menu.component.html');
const attr = (el: TmplAstElement, name: string) =>
  el.attributes.find((a) => a.name === name)?.value ??
  el.inputs
    .find((i) => i.name === name)
    ?.valueSpan?.toString()
    .trim();
const find = (name: string, value: string, items = toolbar) => {
  const el = items.find((item) => attr(item, name) === value);
  expect(el, value).toBeDefined();
  return el!;
};

describe('C11 chart toolbar', () => {
  it('provides a visible return target for dialogs launched from a folding toolbar action', () => {
    const dialogs = toolbar.filter((el) => attr(el, 'appChartToolbarReturn') !== undefined);
    expect(dialogs.map((el) => [el.name, attr(el, 'appChartToolbarReturn')])).toEqual([
      ['app-undo-list', "readability ? 'history' : null"],
      ['app-compare-dialog', "readability ? 'compare' : null"],
      ['app-chart-palette', "readability ? 'settings' : null"],
      ['app-chart-settings-dialog', "readability ? 'settings' : null"],
    ]);
  });

  it('anchors all four mixed pickers to the wrapped toolbar with the existing dismissal boundary', () => {
    const menus = toolbar.filter((el) => attr(el, 'role') === "readability ? 'group' : 'menu'");
    expect(menus).toHaveLength(4);
    for (const menu of menus) {
      expect(attr(menu, 'style')).toBe('toolbar.pickerStyles()');
      expect(attr(menu, 'appClickBoundary')).toBe('');
      expect(attr(menu, 'appModalA11y')).toBe('');
      expect(attr(menu, 'appModalA11yTrap')).toBe('false');
      const anchor = toolbar.find(
        (el) =>
          attr(el, 'class') === 'tb-menu-anchor' &&
          el.sourceSpan.start.offset < menu.sourceSpan.start.offset &&
          el.sourceSpan.end.offset > menu.sourceSpan.end.offset,
      );
      expect(attr(anchor!, 'position')).toBe("toolbar.pickerStyles() ? 'static' : null");
    }
  });

  it('pairs every wide action with its More item only on the readable toolbar', () => {
    const bar = find('class', 'toolbar');
    expect(attr(bar, 'appChartToolbarFocus')).toBe('readability');
    expect(bar.outputs.map((o) => o.name)).toContain('moreHidden');
    const wide = toolbar.filter(
      (el) => el.name === 'button' && attr(el, 'class')?.split(' ').includes('tb-wide'),
    );
    const items = toolbar.filter((el) => attr(el, 'role') === 'menuitem');
    expect(wide).toHaveLength(9);
    const actions = wide.map((el) => attr(el, 'data-tb-action'));
    expect(new Set(actions).size).toBe(wide.length);
    for (const action of actions) {
      expect(action).toMatch(/^readability \? '[a-z-]+' : null$/);
      expect(items.filter((el) => attr(el, 'data-tb-action') === action)).toHaveLength(1);
    }
  });

  it('marks the current favourite without relying on colour in the row or picker', () => {
    const favourites = toolbar.filter((el) => attr(el, 'aria-pressed') === 'resolution() === r');
    expect(favourites).toHaveLength(2);
    for (const button of favourites) {
      expect(attr(button, 'style')).toContain('color: var(--tv-ink)');
      expect(attr(button, 'text-decoration-line')).toBe("resolution() === r ? 'underline' : null");
    }
    expect(attr(find('data-testid', 'interval-note'), 'color')).toBe(
      "readability ? 'inherit' : null",
    );
  });

  it('groups the primary and workspace commands without changing their tab order', () => {
    const bar = find('class', 'toolbar');
    const groups = toolbar.filter(
      (el) =>
        attr(el, 'role') === 'group' &&
        el.sourceSpan.start.offset > bar.sourceSpan.start.offset &&
        el.sourceSpan.end.offset < bar.sourceSpan.end.offset &&
        attr(el, 'style') === 'display: contents',
    );
    expect(groups.map((el) => attr(el, 'aria-label'))).toEqual([
      'Analysis tools',
      'Alerts and analysis',
      'Trading and replay',
      'Edit and zoom',
      'Chart workspace',
    ]);
    for (const group of groups) {
      const outlet = group.sourceSpan.toString().match(/\[ngTemplateOutlet\]="(\w+)"/)?.[1];
      expect(outlet).toBeTruthy();
      // Flag off uses the same controls, without a grouping element.
      expect(bar.sourceSpan.toString().split(`[ngTemplateOutlet]="${outlet}"`)).toHaveLength(3);
    }
  });

  it('keeps all starred intervals in the picker when the shortcut row runs out of room', () => {
    const row = find('appChartIntervalShortcuts', 'favouriteIntervals()');
    expect(attr(row, 'returnFocus')).toBe('intervalButton');
    const list = find('aria-label', 'Favourite intervals');
    const option = list.sourceSpan.toString();
    expect(option).toContain('of favouriteIntervals()');
    expect(option).toContain('selectResolution(r)');
    expect(option).not.toContain('toggleFavourite');
  });

  it('gives folded actions a stable name independent of their text span or count badge', () => {
    for (const [id, name] of [
      ['open-analysis', 'Analyse'],
      ['open-ticket', 'Trade'],
      ['open-compare', 'Compare'],
    ]) {
      expect(attr(find('data-testid', id), 'aria-label')).toBe(`readability ? '${name}' : null`);
    }
    expect(attr(find('title', 'Bar replay'), 'aria-label')).toBe("readability ? 'Replay' : null");
    expect(attr(find('title', 'Create price alert'), 'aria-label')).toBe(
      "readability ? 'Alert' : null",
    );
    const layers = find('data-testid', 'overlays-button', overlays);
    expect(attr(layers, 'aria-label')).toBe("strategyPicker() ? 'Chart overlays' : null");
    expect(attr(layers, 'aria-expanded')).toBe('strategyPicker() ? open() : null');
  });

  it('announces each toolbar picker and the state already used to paint it', () => {
    for (const key of ['interval', 'style', 'templates', 'split']) {
      const open = `openMenu() === '${key}'`;
      const trigger = find('open', open);
      expect(attr(trigger, 'aria-expanded')).toBe(`readability ? ${open} : null`);
    }
    for (const selected of [
      'resolution() === r.id',
      'isStyleSelected(s.id)',
      'splitLayout() === l.id',
    ]) {
      const button = find('selected', selected);
      expect(attr(button, 'aria-pressed')).toBe(`readability ? ${selected} : null`);
      if (selected !== 'splitLayout() === l.id') {
        expect(attr(button, 'role')).toBe("readability ? null : 'menuitemradio'");
      }
    }
    expect(attr(find('aria-pressed', 'isFavourite(r.id)'), 'aria-label')).toContain('r.name');
  });

  it('uses named groups for mixed controls including the single-chart layout picker', () => {
    const groups = toolbar.filter((el) => attr(el, 'role') === "readability ? 'group' : 'menu'");
    expect(groups.map((group) => attr(group, 'aria-label'))).toEqual([
      "readability ? 'Chart interval' : null",
      "readability ? 'Price style' : null",
      "readability ? 'Indicator templates' : null",
      "readability ? 'Chart layout and links' : null",
    ]);
  });

  it('distinguishes every chart arrangement, including the two pairs', () => {
    const names = SPLIT_LAYOUTS.map((layout) => layout.name);
    expect(new Set(names).size).toBe(SPLIT_LAYOUTS.length);
    expect(names).toContain('2 charts side by side');
    expect(names).toContain('2 charts stacked');
    const choice = find('class', 'tb-split');
    expect(attr(choice, 'aria-label')).toBe("readability ? l.name : l.panels + 1 + ' chart(s)'");
    expect(attr(choice, 'title')).toBe(attr(choice, 'aria-label'));
  });
});
