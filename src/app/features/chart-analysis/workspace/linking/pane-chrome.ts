/**
 * C14 (P1-LINK): what each pane of a multi-chart layout says about itself: whether it is the active pane, its link
 * group, which charts it is linked with and what they share. Pure: the page and host render it.
 *
 * Every state has words. Colour may mark a link group, but the label and the accessible name always say it too.
 */

export const MAIN_CHART_KEYS = 'Digits, M, / and Alt shortcuts control the main chart.';

/** The panes of a layout: the main chart and the split panels, in order. */
export interface PaneRef {
  /** 'main' or the split panel's id. */
  id: string;
  symbol: string;
  resolution: string;
  /** Link group 1 … 3; 0: not linked. */
  link: number;
}

export interface LinkSyncFlags {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  time: boolean;
  /** Synchronised drawings (C14). Absent: off. */
  drawings?: boolean;
}

export interface PaneChrome {
  id: string;
  /** "Chart 1" for the main chart, "Chart 2" … for the panels, in layout order. */
  label: string;
  active: boolean;
  /** 0 … 3. */
  link: number;
  /** "Link 1" … or "Not linked". */
  linkLabel: string;
  /** A design-token name for the group's marker (never the only signal); null when not linked. */
  linkTone: 'link-1' | 'link-2' | 'link-3' | null;
  /** The labels of the other panes in this pane's group. */
  linkedWith: string[];
  /** What the group shares, in words ("symbol, crosshair, time range"), or why nothing is shared. */
  shares: string;
  /** One sentence for a title or `aria-label`. */
  description: string;
}

/** The pane that is active: the requested one if it still exists, else the main chart. */
export function resolveActivePane(
  requested: string | null | undefined,
  panes: readonly PaneRef[],
): string {
  if (requested && panes.some((p) => p.id === requested)) return requested;
  return 'main';
}

/** The pane after (or before) `current`, wrapping: Ctrl+Tab style focus moves. */
export function stepActivePane(current: string, panes: readonly PaneRef[], dir: 1 | -1): string {
  if (panes.length === 0) return 'main';
  const i = panes.findIndex((p) => p.id === current);
  if (i < 0) return panes[0].id;
  return panes[(i + dir + panes.length) % panes.length].id;
}

export function paneLabel(id: string, panes: readonly PaneRef[]): string {
  const i = panes.findIndex((p) => p.id === id);
  return i < 0 ? 'A closed chart' : `Chart ${i + 1}`;
}

export function linkLabel(link: number): string {
  return link >= 1 && link <= 3 ? `Link ${link}` : 'Not linked';
}

const SHARE_WORDS: ReadonlyArray<[keyof LinkSyncFlags, string]> = [
  ['symbol', 'symbol'],
  ['interval', 'interval'],
  ['crosshair', 'crosshair'],
  ['time', 'time range'],
  ['drawings', 'drawings'],
];

/** What a link group shares, in words. Price scales are never shared: each chart keeps its own. */
export function sharesText(sync: LinkSyncFlags): string {
  const on = SHARE_WORDS.filter(([k]) => sync[k] === true).map(([, w]) => w);
  return on.length ? on.join(', ') : 'nothing (every sync switch is off)';
}

/** The chrome of every pane, in layout order. */
export function paneChrome(
  panes: readonly PaneRef[],
  activeId: string | null,
  sync: LinkSyncFlags,
): PaneChrome[] {
  const active = resolveActivePane(activeId, panes);
  return panes.map((p) => {
    const label = paneLabel(p.id, panes);
    const link = p.link >= 1 && p.link <= 3 ? p.link : 0;
    const linkedWith = link
      ? panes.filter((o) => o.id !== p.id && o.link === link).map((o) => paneLabel(o.id, panes))
      : [];
    const shares = !link
      ? 'nothing: this chart is not linked'
      : linkedWith.length === 0
        ? 'nothing yet: no other chart is in this group'
        : sharesText(sync);
    const isActive = p.id === active;
    const where = `${label}, ${p.symbol || 'no symbol'} ${p.resolution}`.trim();
    const group = link
      ? `${linkLabel(link)}${linkedWith.length ? ` with ${linkedWith.join(', ')}` : ''}; shares ${shares}`
      : 'not linked';
    return {
      id: p.id,
      label,
      active: isActive,
      link,
      linkLabel: linkLabel(link),
      linkTone: link ? (`link-${link}` as PaneChrome['linkTone']) : null,
      linkedWith,
      shares,
      description: `${where}${isActive ? ' (active)' : ''}: ${group}. Own price scale.`,
    };
  });
}
