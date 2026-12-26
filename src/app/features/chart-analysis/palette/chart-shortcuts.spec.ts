import { describe, expect, it, vi } from 'vitest';
import { chartCommands, type ChartCommandHost } from '../chart-commands';
import { TOOLS, toolFor } from '../drawings/model';
import { CHART_HOTKEYS, DRAWING_HOTKEYS } from '../pages/chart-analysis-page/chart-page.config';
import { buildPaletteActions } from './chart-palette';
import { chartShortcuts, filterShortcuts } from './chart-shortcuts';

const hostCall = vi.fn();
const commands = chartCommands(
  new Proxy({}, { get: () => hostCall }) as unknown as ChartCommandHost,
);
const actions = buildPaletteActions(commands, {
  symbols: ['EURUSD'],
  indicators: [{ id: 'ema', name: 'Exponential Moving Average' }],
  active: [],
  tools: TOOLS,
  timezones: [],
});
const groups = chartShortcuts(actions);
const search = (query: string) => filterShortcuts(groups, query).flatMap((g) => g.rows);

describe('C11 chart shortcut reference', () => {
  it('matches every physical Alt binding to the tool or scale it controls', () => {
    const main = groups.find((g) => g.title === 'Main chart')!.rows;
    const chartKeys = Object.keys(CHART_HOTKEYS).map((code) => 'Alt+' + code.slice(3));
    expect(
      main
        .filter((r) => r.keys.startsWith('Alt+'))
        .map((r) => r.keys)
        .sort(),
    ).toEqual(chartKeys.sort());
    for (const [code, kind] of Object.entries(DRAWING_HOTKEYS)) {
      const tool = toolFor(kind)!;
      expect(search('drawings').find((r) => r.keys === 'Alt+' + code.slice(3))?.label).toBe(
        tool.label,
      );
    }
    expect(search('Alt+L')).toEqual([{ label: 'Toggle logarithmic scale', keys: 'Alt+L' }]);
    expect(search('Alt+S')).toEqual([{ label: 'Take a snapshot', keys: 'Alt+S' }]);
  });

  it('follows available commands and choices without publishing a runnable action', () => {
    const subset = actions.filter(
      (a) =>
        !['chart.setMagnet', 'chart.snapshot', 'chart.replay'].includes(a.commandId) &&
        a.args['tool'] !== 'Trend Line' &&
        a.args['mode'] !== 'log',
    );
    const reduced = chartShortcuts(subset);
    expect(reduced.some((g) => g.title === 'Bar Replay')).toBe(false);
    const rows = reduced.flatMap((g) => g.rows);
    expect(rows.some((r) => ['M', 'Alt+S', 'Alt+T', 'Alt+L'].includes(r.keys))).toBe(false);
    expect(rows.find((r) => r.keys === 'Alt+H')?.label).toBe('Horizontal Line');
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['keys', 'label']);
    expect(hostCall).not.toHaveBeenCalled();
  });

  it('finds focus, inspection and replay keys by group, action, or Mac and PC keys', () => {
    expect(search('focus next')[0].keys).toBe('F6');
    expect(search('previous pane')[0].keys).toBe('Shift+F6');
    expect(search('trade inspector')[0].keys).toBe('Shift+Enter');
    expect(search('Replay forward')[0].keys).toBe('Shift+Right');
    expect(search('cmd shift k')).toEqual(search('Ctrl+Shift+K'));
    expect(search('⌘+Shift+K')[0].label).toBe('Open chart commands');
    expect(search('option+t')[0].label).toBe('Trend Line');
    expect(search('no such action')).toEqual([]);
    expect(filterShortcuts(groups, '  ')).toEqual(groups);
    expect(hostCall).not.toHaveBeenCalled();
  });
});
