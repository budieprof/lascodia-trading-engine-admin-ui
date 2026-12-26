import { withoutDeviceSizes } from '../device-sizes';
import { linkLabel, sharesText } from '../linking/pane-chrome';
import { linkGroupOf, restoredSync, type ChartWorkspaceState } from '../workspace-state';

/**
 * C15 · a visible conflict. Today `ChartWorkspaceSync` answers a `-409` (the layout was saved elsewhere since this tab
 * read it) by re-sending this tab's edit on top, silently. Instead the sync service stops and raises a
 * {@link LayoutConflict}; the operator sees what differs and chooses:
 *
 * - **mine**: keep my edit (sent against the other side's version); the other side is kept as a previous version;
 * - **theirs**: take the other change; my edit is kept as a previous version;
 * - **both**: my edit becomes a NEW layout, named so, and the original keeps the other change.
 *
 * Every choice keeps both sides somewhere, so nothing is lost. Device sizes are never part of a conflict: they are
 * this screen's (`device-sizes.ts`) and are stripped before comparing and before any copy.
 */
export type ConflictChoice = 'mine' | 'theirs' | 'both';

export interface ConflictDifference {
  section: string;
  label: string;
  mine: string;
  theirs: string;
}

export interface LayoutConflict {
  layoutId: number;
  name: string;
  /** This tab's unsent edit. */
  mine: ChartWorkspaceState;
  /** The engine's current state (`-409` data). */
  theirs: ChartWorkspaceState;
  theirsVersion: number;
  /** ISO time the other change was saved, when the engine said. */
  theirsUpdatedAt: string | null;
  differences: ConflictDifference[];
}

export type ConflictPlan =
  | {
      kind: 'overwrite';
      layoutId: number;
      expectedVersion: number;
      state: ChartWorkspaceState;
      keepCopy: { state: ChartWorkspaceState; reason: 'conflict-theirs' };
    }
  | {
      kind: 'adopt';
      layoutId: number;
      state: ChartWorkspaceState;
      keepCopy: { state: ChartWorkspaceState; reason: 'conflict-mine' };
    }
  | {
      kind: 'fork';
      layoutId: number;
      /** The new layout's name; the copy is opened. */
      name: string;
      state: ChartWorkspaceState;
    };

type Section = {
  id: string;
  label: string;
  pick: (s: ChartWorkspaceState) => unknown;
  words: (s: ChartWorkspaceState) => string;
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (rows: { name?: string; defId?: string }[] | undefined, none: string) =>
  rows?.length
    ? `${count(rows.length, 'item')}: ${rows
        .slice(0, 3)
        .map((r) => r.name ?? r.defId ?? 'unnamed')
        .join(', ')}${rows.length > 3 ? '…' : ''}`
    : none;
const changed = (label: string) => `${label} (differs)`;

const SECTIONS: Section[] = [
  { id: 'symbol', label: 'Symbol', pick: (s) => s.symbol, words: (s) => s.symbol ?? 'Not set' },
  {
    id: 'resolution',
    label: 'Interval',
    pick: (s) => s.resolution,
    words: (s) => s.resolution ?? 'Not set',
  },
  {
    id: 'chart',
    label: 'Chart style and scale',
    pick: (s) => [
      s.style,
      s.showVolume,
      s.scaleMode,
      s.invertScale,
      s.scaleSide,
      s.sessionBreaks,
      s.countdown,
      s.appearance,
      s.priceBased,
      s.timezone,
    ],
    words: (s) => `${s.style ?? 'default style'}, ${s.scaleMode ?? 'normal'} scale`,
  },
  {
    id: 'indicators',
    label: 'Studies',
    pick: (s) => s.indicators ?? [],
    words: (s) =>
      names(
        s.indicators?.map((i) => ({ defId: i.defId })),
        'None',
      ),
  },
  {
    id: 'scripts',
    label: 'Pine scripts',
    pick: (s) => s.scripts ?? [],
    words: (s) => names(s.scripts, 'None'),
  },
  {
    id: 'compare',
    label: 'Compare series',
    pick: (s) => s.compare ?? [],
    words: (s) => (s.compare?.length ? count(s.compare.length, 'series', 'series') : 'None'),
  },
  {
    id: 'charts',
    label: 'Other charts',
    pick: (s) => [s.charts?.map(({ link: _link, ...chart }) => chart) ?? [], s.split?.layout],
    words: (s) =>
      s.charts?.length
        ? `${count(s.charts.length, 'chart')}: ${s.charts.map((c) => `${c.symbol} ${c.resolution}`).join(', ')}`
        : 'None',
  },
  {
    id: 'links',
    label: 'Chart links',
    pick: (s) => [s.link, s.charts?.map((c) => c.link) ?? [], s.sync],
    words: (s) => {
      const groups = [s.link, ...(s.charts ?? []).map((c) => c.link)];
      const names = groups.map((g, i) => 'Chart ' + (i + 1) + ' · ' + linkLabel(linkGroupOf(g)));
      return names.join(', ') + '. Sync ' + sharesText(restoredSync(s.sync, true)) + '.';
    },
  },
  {
    id: 'overlays',
    label: 'Trade and analysis layers',
    pick: (s) => s.overlays ?? {},
    words: () => 'Layer switches',
  },
  {
    id: 'display',
    label: 'Display preferences',
    pick: (s) => [s.display ?? null, s.layerGroups ?? null],
    words: () => 'Density, fading, fit or layer groups',
  },
  {
    id: 'panel',
    label: 'Watchlist and side pane',
    pick: (s) => s.panel ?? {},
    words: (s) =>
      `Watchlist ${s.panel?.watchlistOpen === false ? 'closed' : 'open'}, side pane ${s.panel?.sidePane ?? 'none'}`,
  },
  {
    id: 'editor',
    label: 'Pine editor',
    pick: (s) => [s.dock?.editorKey ?? null, s.dock?.editorText ?? null],
    words: (s) =>
      s.dock?.editorText
        ? `Unsaved buffer, ${count(s.dock.editorText.split('\n').length, 'line')}`
        : 'No unsaved buffer',
  },
  {
    id: 'dock',
    label: 'Editor and tester panels',
    pick: (s) => [s.dock?.editorOpen, s.dock?.testerOpen, s.dock?.preference],
    words: (s) =>
      `Editor ${s.dock?.editorOpen ? 'open' : 'closed'}, tester ${s.dock?.testerOpen === false ? 'closed' : 'open'}`,
  },
  {
    id: 'view',
    label: 'Zoom and scroll',
    pick: (s) => s.view ?? null,
    words: (s) =>
      s.view ? `Bar spacing ${Math.round(s.view.barSpacing * 10) / 10}` : 'Default zoom',
  },
  {
    id: 'symbolMemory',
    label: 'Layout memory per symbol',
    pick: (s) => s.symbolMemory ?? null,
    words: (s) => (s.symbolMemory?.on ? 'On' : 'Off'),
  },
];

const KNOWN = new Set([
  'v',
  'symbol',
  'resolution',
  'style',
  'showVolume',
  'scaleMode',
  'invertScale',
  'scaleSide',
  'sessionBreaks',
  'countdown',
  'appearance',
  'priceBased',
  'timezone',
  'indicators',
  'scripts',
  'compare',
  'charts',
  'split',
  'link',
  'sync',
  'overlays',
  'display',
  'layerGroups',
  'panel',
  'dock',
  'view',
  'symbolMemory',
]);

/** What differs between the two sides, section by section, in words. Device sizes are ignored. */
export function conflictDifferences(
  mineIn: ChartWorkspaceState,
  theirsIn: ChartWorkspaceState,
): ConflictDifference[] {
  const mine = withoutDeviceSizes(mineIn);
  const theirs = withoutDeviceSizes(theirsIn);
  const out: ConflictDifference[] = [];
  for (const s of SECTIONS) {
    if (JSON.stringify(s.pick(mine)) === JSON.stringify(s.pick(theirs))) continue;
    let m = s.words(mine);
    let t = s.words(theirs);
    if (m === t) {
      m = changed(m);
      t = changed(t);
    }
    out.push({ section: s.id, label: s.label, mine: m, theirs: t });
  }
  const other = (st: ChartWorkspaceState) =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(st)
          .filter(([k]) => !KNOWN.has(k))
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
  if (other(mine) !== other(theirs))
    out.push({
      section: 'other',
      label: 'Settings this console cannot show',
      mine: 'Differs',
      theirs: 'Differs (kept as saved by the newer console)',
    });
  return out;
}

export function makeConflict(input: Omit<LayoutConflict, 'differences'>): LayoutConflict {
  return { ...input, differences: conflictDifferences(input.mine, input.theirs) };
}

/** "My layout (this device)", within the engine's 100-character name limit. */
export function forkName(name: string): string {
  const suffix = ' (this device)';
  return `${name.slice(0, 100 - suffix.length)}${suffix}`;
}

/** What the sync service does for a choice. Every plan keeps both sides (as a copy or a previous version). */
export function planResolution(c: LayoutConflict, choice: ConflictChoice): ConflictPlan {
  switch (choice) {
    case 'mine':
      return {
        kind: 'overwrite',
        layoutId: c.layoutId,
        expectedVersion: c.theirsVersion,
        state: withoutDeviceSizes(c.mine),
        keepCopy: { state: c.theirs, reason: 'conflict-theirs' },
      };
    case 'theirs':
      return {
        kind: 'adopt',
        layoutId: c.layoutId,
        state: c.theirs,
        keepCopy: { state: c.mine, reason: 'conflict-mine' },
      };
    case 'both':
      return {
        kind: 'fork',
        layoutId: c.layoutId,
        name: forkName(c.name),
        state: withoutDeviceSizes(c.mine),
      };
  }
}

/** The headline: "Layout “Main” was changed on another tab or device at 14:05 UTC". */
export function conflictHeadline(c: LayoutConflict): string {
  const at = c.theirsUpdatedAt ? new Date(c.theirsUpdatedAt) : null;
  const when =
    at && Number.isFinite(at.getTime())
      ? ` at ${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')} UTC`
      : '';
  return `Layout “${c.name}” was changed on another tab or device${when}`;
}
