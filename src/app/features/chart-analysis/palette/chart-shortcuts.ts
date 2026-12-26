import { toolFor } from '../drawings/model';
import { CHART_HOTKEYS, DRAWING_HOTKEYS } from '../pages/chart-analysis-page/chart-page.config';
import type { PaletteAction } from './chart-palette';

export interface ShortcutGroup {
  title: string;
  rows: { keys: string; label: string }[];
}

/** Read-only help. Use the palette's concrete choices and the keyboard's
 * physical bindings. Pane focus and mark inspection have no command. */
export function chartShortcuts(actions: readonly PaletteAction[]): ShortcutGroup[] {
  const has = (id: string) => actions.some((a) => a.commandId === id);
  const rows = (title: string): ShortcutGroup => ({ title, rows: [] });
  const workspace = rows('Workspace');
  const main = rows('Main chart');
  const inspection = rows('Inspection');
  const drawings = rows('Drawings');
  const replay = rows('Bar Replay');
  const add = (group: ShortcutGroup, keys: string, label: string) =>
    group.rows.push({ keys, label });

  add(workspace, 'Ctrl+Shift+K', 'Open chart commands');
  if (has('chart.setSplit')) {
    add(workspace, 'F6', 'Focus next pane in a split layout');
    add(workspace, 'Shift+F6', 'Focus previous pane in a split layout');
  }
  add(workspace, 'Ctrl+Shift+M', 'Maximise or restore the open Pine dock');
  add(workspace, 'Ctrl+Z', 'Undo chart edit');
  add(workspace, 'Ctrl+Shift+Z or Ctrl+Y', 'Redo chart edit');

  if (has('chart.setTimeframe')) add(main, '0–9', 'Start typing an interval');
  if (has('chart.addIndicator')) add(main, '/', 'Open indicators');
  if (has('chart.setMagnet')) add(main, 'M', 'Toggle magnet');
  for (const [code, action] of Object.entries(CHART_HOTKEYS)) {
    const keys = 'Alt+' + code.slice(3);
    switch (action) {
      case 'reset':
        if (
          actions.some((a) => a.commandId === 'chart.navigate' && a.args['mode'] === 'resetScales')
        )
          add(main, keys, 'Reset scales');
        break;
      case 'invert':
        add(main, keys, 'Invert price scale');
        break;
      case 'log':
      case 'percent':
        if (actions.some((a) => a.commandId === 'chart.setScaleMode' && a.args['mode'] === action))
          add(main, keys, action === 'log' ? 'Toggle logarithmic scale' : 'Toggle percent scale');
        break;
      case 'snapshot': {
        const snapshot = actions.find((a) => a.commandId === 'chart.snapshot');
        if (snapshot) add(main, keys, snapshot.title);
      }
    }
  }
  add(inspection, 'Alt+[', 'Select previous mark');
  add(inspection, 'Alt+]', 'Select next mark');
  add(inspection, 'Enter', 'Pin a mark or bring off-screen orders into view');
  add(inspection, 'Shift+Enter', 'Open the trade inspector for a focused fill');
  add(inspection, 'Esc', 'Close the preview or clear the highlight');

  for (const [code, kind] of Object.entries(DRAWING_HOTKEYS)) {
    const label = toolFor(kind)?.label;
    if (
      label &&
      actions.some((a) => a.commandId === 'chart.selectTool' && a.args['tool'] === label)
    )
      add(drawings, 'Alt+' + code.slice(3), label);
  }
  add(drawings, 'Enter', 'Finish the drawing');
  add(drawings, 'Esc', 'Cancel or deselect');
  add(drawings, 'Ctrl+C', 'Copy selected drawing');
  add(drawings, 'Ctrl+V', 'Paste drawing');
  add(drawings, 'Arrows', 'Nudge selected drawing');
  add(drawings, 'Delete or Backspace', 'Remove unlocked selections');
  if (has('chart.replay')) {
    add(replay, 'Shift+Right', 'Step forward one bar');
    add(replay, 'Shift+Left', 'Step back one bar');
    add(replay, 'Shift+Down', 'Play or pause');
  }
  return [workspace, main, inspection, drawings, replay].filter((group) => group.rows.length);
}

export function filterShortcuts(groups: ShortcutGroup[], query: string): ShortcutGroup[] {
  if (!query.trim()) return groups;
  const words = query
    .trim()
    .toLowerCase()
    .replace(/\b(cmd|command|control)\b|⌘/g, 'ctrl')
    .replace(/\boption\b|⌥/g, 'alt')
    .split(/\s+/);
  return groups
    .map(({ title, rows }) => ({
      title,
      rows: rows.filter(({ keys, label }) => {
        const text = [title, label, keys].join(' ').toLowerCase();
        return words.every((word) =>
          word.length === 1 ? text.split(/[ +]/).includes(word) : text.includes(word),
        );
      }),
    }))
    .filter((group) => group.rows.length);
}
