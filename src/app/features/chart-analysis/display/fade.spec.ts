import { describe, expect, it } from 'vitest';
import { ageAlpha, markAlpha } from './fade';

describe('historical fading', () => {
  const context = { head: 600, enabled: true, opacity: 1 };
  const mark = { id: 'a', open: false, kind: 'exit' };

  it('uses the exact fade curve and the separate event step', () => {
    expect([0, 50, 275, 500, 900].map((age) => ageAlpha(age))).toEqual([1, 1, 0.675, 0.35, 0.35]);
    expect(ageAlpha(200, true)).toBe(1);
    expect(ageAlpha(201, true)).toBe(0.5);
  });

  it('keeps open positions, protection, focus, hover, selection and linked legs at group opacity', () => {
    for (const override of [
      { selected: 'a' },
      { hovered: 'a' },
      { focused: 'a' },
      { linked: new Set(['a']) },
      { enabled: false },
    ])
      expect(markAlpha(mark, 1, { ...context, opacity: 0.6, ...override })).toBe(0.6);
    for (const kind of ['pending', 'entry', 'stop', 'target'])
      expect(markAlpha({ ...mark, open: true, kind }, 1, context)).toBe(1);
  });

  it('measures age from the replay head, multiplying the layer opacity once', () => {
    expect(markAlpha(mark, 100, context)).toBe(0.35);
    expect(markAlpha(mark, 100, { ...context, head: 150 })).toBe(1);
    expect(markAlpha(mark, 100, { ...context, head: 375, opacity: 0.4 })).toBe(0.675 * 0.4);
  });
});
