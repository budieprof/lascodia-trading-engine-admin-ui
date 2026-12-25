import { describe, expect, it } from 'vitest';
import { TOOLS, type Drawing } from '../model';
import { behaviorFor } from '../tools/registry';
import type { ToolOption } from '../tools/types';
import { QUICK_LIMIT, quickToggles } from './contextual-options';

const d = (over: Partial<Drawing> = {}) =>
  ({ kind: 'trend-line', options: {}, ...over }) as Drawing;
const bool = (key: string, def = false): ToolOption => ({
  key,
  label: key,
  type: 'bool',
  default: def,
});

describe('quickToggles (C13 contextual editing)', () => {
  it('lists the tool’s on / off settings, most used first, with the drawing’s values over the defaults', () => {
    const options: ToolOption[] = [
      bool('showMiddlePoint'),
      { key: 'smooth', label: 'Smooth', type: 'number', default: 1 },
      bool('extendRight'),
      bool('showPriceLabels', true),
      bool('extendLeft'),
    ];
    expect(
      quickToggles(d({ options: { extendRight: true, showPriceLabels: false } }), options),
    ).toEqual([
      { key: 'extendLeft', label: 'extendLeft', on: false },
      { key: 'extendRight', label: 'extendRight', on: true },
      { key: 'showPriceLabels', label: 'showPriceLabels', on: false },
      { key: 'showMiddlePoint', label: 'showMiddlePoint', on: false },
    ]);
  });

  it('none for a tool without on / off settings', () => {
    expect(quickToggles(d(), [])).toEqual([]);
    expect(quickToggles(d(), undefined)).toEqual([]);
  });

  it('at most the limit, the rest stay in Settings', () => {
    const many = Array.from({ length: 10 }, (_, i) => bool(`k${i}`));
    expect(quickToggles(d(), many)).toHaveLength(QUICK_LIMIT);
  });

  it('reads every tool’s own option list from the registry', () => {
    for (const t of TOOLS) {
      const keys = new Set((behaviorFor(t.kind)?.options ?? []).map((o) => o.key));
      for (const q of quickToggles(d({ kind: t.kind }))) expect(keys.has(q.key)).toBe(true);
    }
  });
});
