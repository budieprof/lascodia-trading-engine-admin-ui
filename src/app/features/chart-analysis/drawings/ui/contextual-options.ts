import { behaviorFor } from '../tools/registry';
import type { ToolOption } from '../tools/types';
import type { Drawing } from '../model';

/**
 * C13: contextual editing. The floating drawing toolbar shows the same controls for every tool (colours, width,
 * style); what differs between a trend line, a Fib and a measure lived only in the Settings dialog. This picks the
 * on / off settings of the selected drawing's own tool for a "quick options" menu on the toolbar — extend left /
 * right, labels, background, middle line… — read from the tool's own option list, so a new tool's toggles appear
 * without a change here.
 */
export interface QuickToggle {
  key: string;
  label: string;
  on: boolean;
}

/** Shown first when a tool has them: the toggles operators reach for most. */
const PRIORITY = [
  'extendLeft',
  'extendRight',
  'extendLines',
  'showPriceLabels',
  'showLabel',
  'showPrices',
  'showBackground',
  'showMiddleLine',
  'trendLine',
  'alwaysShowStats',
];

/** At most this many toggles on the menu; the rest stay in Settings. */
export const QUICK_LIMIT = 6;

/** The selected drawing's on / off settings for the toolbar's quick menu, most used first; none for most tools. */
export function quickToggles(
  d: Drawing,
  // An explicit `undefined` means "this tool has no options"; leave the argument out to read the tool's registry.
  ...given: [options?: readonly ToolOption[] | undefined]
): QuickToggle[] {
  const options = given.length ? given[0] : behaviorFor(d.kind)?.options;
  const bools = (options ?? []).filter(
    (o): o is Extract<ToolOption, { type: 'bool' }> => o.type === 'bool',
  );
  if (!bools.length) return [];
  // As optionsOf resolves them: the tool's default, then what the drawing stores.
  const values: Record<string, unknown> = {};
  for (const o of bools) values[o.key] = o.default;
  Object.assign(values, d.options ?? {});
  const rank = (k: string) => {
    const i = PRIORITY.indexOf(k);
    return i < 0 ? PRIORITY.length : i;
  };
  return bools
    .map((o, i) => ({ o, i }))
    .sort((a, b) => rank(a.o.key) - rank(b.o.key) || a.i - b.i)
    .slice(0, QUICK_LIMIT)
    .map(({ o }) => ({ key: o.key, label: o.label, on: values[o.key] === true }));
}
