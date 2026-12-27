import { describe, expect, it } from 'vitest';

import { ResizeView, viewAtWidth, type TimeView } from './resize-view';

const BARS = 400;
const VIEW: TimeView = { spacing: 8, position: 5 };

/** A time scale as the library keeps it: it cuts a view the width has no room for, and leaves it cut. */
function scale(view: ResizeView, start: TimeView) {
  let now = start;
  view.changed(now, 940, BARS);
  return {
    now: () => now,
    set: (next: TimeView, width: number) => {
      now = viewAtWidth(next, width, BARS);
      return view.changed(now, width, BARS);
    },
    resize: (width: number) => {
      now = viewAtWidth(now, width, BARS);
      const back = view.changed(now, width, BARS);
      if (back) {
        now = back;
        view.changed(now, width, BARS);
      }
    },
  };
}

describe('the view of a chart that is too narrow for a moment', () => {
  it('comes back as the sidebar slides away, and is what gets saved meanwhile', () => {
    const view = new ResizeView();
    const s = scale(view, VIEW);
    s.resize(2);
    expect(s.now()).toEqual({ spacing: 1, position: 0 });
    expect(view.held).toEqual(VIEW);
    s.resize(40);
    expect(s.now()).toEqual({ spacing: 8, position: 3 });
    expect(view.held).toEqual(VIEW);
    for (const width of [74, 102, 182]) s.resize(width);
    expect(s.now()).toEqual(VIEW);
    expect(view.held).toBeNull();
  });

  it('is replaced by a zoom or a scroll the operator makes on the narrow chart', () => {
    const view = new ResizeView();
    const s = scale(view, { spacing: 200, position: 5 });
    s.resize(182);
    expect(s.now().spacing).toBe(91);
    expect(s.set({ spacing: 20, position: 2 }, 182)).toBeNull();
    expect(view.held).toBeNull();
    s.resize(940);
    expect(s.now()).toEqual({ spacing: 20, position: 2 });
  });

  it('keeps a saved view that never fitted', () => {
    const view = new ResizeView();
    const s = scale(view, VIEW);
    view.want({ spacing: 200, position: 5 });
    s.set({ spacing: 200, position: 5 }, 182);
    expect(s.now().spacing).toBe(91);
    expect(view.held).toEqual({ spacing: 200, position: 5 });
  });

  it('leaves an ordinary resize alone', () => {
    const view = new ResizeView();
    const s = scale(view, VIEW);
    for (const width of [600, 300, 700]) s.resize(width);
    expect(s.now()).toEqual(VIEW);
    expect(view.held).toBeNull();
  });
});
