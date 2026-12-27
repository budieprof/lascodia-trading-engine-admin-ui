import { describe, expect, it } from 'vitest';

import { ResizeView, viewAtWidth, type TimeView } from './resize-view';

const BARS = 400;
const VIEW: TimeView = { spacing: 8, position: 5 };

/**
 * A time scale as the library keeps it: it cuts a view the width has no room for and leaves it cut, tells of every
 * width, and tells of a range only when the range is another one. The host puts a view back on the next frame.
 */
function scale(start: TimeView, startWidth = 940) {
  const view = new ResizeView();
  let now = start;
  let width = startWidth;
  let shown = '';
  const report = () => {
    const range = [now.position - width / now.spacing, now.position]
      .map((x) => x.toFixed(6))
      .join();
    if (range === shown) return;
    shown = range;
    view.changed(now, width, BARS);
  };
  const frame = () => {
    const back = view.changed(now, width, BARS);
    if (!back) return;
    view.put(view.view!, width, BARS);
    now = back;
    shown = '';
    report();
  };
  report();
  return {
    view,
    now: () => now,
    set: (next: TimeView) => {
      now = viewAtWidth(next, width, BARS);
      report();
    },
    /** `frames`: whether the host's next frame comes before the next width. */
    resize: (next: number, frames = true) => {
      width = next;
      view.resized(width, BARS);
      // The library ignores width 0 and keeps its view as it was.
      if (width > 0) {
        now = viewAtWidth(now, width, BARS);
        report();
      }
      if (frames) frame();
    },
  };
}

describe('the view of a chart that is too narrow for a moment', () => {
  it.each([true, false])('comes back as the sidebar slides away (a frame each: %s)', (frames) => {
    const s = scale(VIEW);
    s.resize(2, frames);
    expect(s.now()).toEqual({ spacing: 1, position: 0 });
    expect(s.view.held).toEqual(VIEW);
    for (const width of [40, 74, 102]) {
      s.resize(width, frames);
      expect(s.view.held ?? s.now()).toEqual(VIEW);
    }
    s.resize(182);
    expect(s.now()).toEqual(VIEW);
    expect(s.view.held).toBeNull();
  });

  it.each([true, false])(
    'is cut twice with the same two bars on screen (a frame each: %s)',
    (frames) => {
      const s = scale(VIEW);
      for (const width of [10, 2, 40]) {
        s.resize(width, frames);
        expect(s.view.held).toEqual(VIEW);
      }
      s.resize(400);
      expect(s.now()).toEqual(VIEW);
      expect(s.view.held).toBeNull();
    },
  );

  it.each([
    [[10, 0], true],
    [[10, 0], false],
    [[2, 0, 40], true],
    [[2, 0, 40], false],
  ])('comes back after no width at all: %s, a frame each: %s', (widths, frames) => {
    const s = scale(VIEW);
    for (const width of widths) {
      s.resize(width, frames);
      expect(s.view.held).toEqual(VIEW);
    }
    s.resize(400);
    expect(s.now()).toEqual(VIEW);
    expect(s.view.held).toBeNull();
  });

  it('keeps the widest zoom, whose range a narrower chart does not change', () => {
    const widest = { spacing: 470, position: 0 };
    const s = scale(widest);
    s.resize(182, false);
    expect(s.now().spacing).toBe(91);
    expect(s.view.held).toEqual(widest);
    s.resize(940);
    expect(s.now()).toEqual(widest);
  });

  it('keeps a wide zoom when the price scale takes a few px more', () => {
    const wide = { spacing: 200, position: 0 };
    const s = scale(wide);
    s.resize(182, false);
    s.resize(176, false);
    expect(s.now().spacing).toBe(88);
    expect(s.view.held).toEqual(wide);
    s.resize(844);
    expect(s.now()).toEqual(wide);
  });

  it('is replaced by a zoom the operator makes on the narrow chart', () => {
    const s = scale({ spacing: 200, position: 5 });
    s.resize(182);
    expect(s.now().spacing).toBe(91);
    s.set({ spacing: 20, position: 2 });
    expect(s.view.held).toBeNull();
    s.resize(940);
    expect(s.now()).toEqual({ spacing: 20, position: 2 });
  });

  it('takes a scroll on the narrow chart without the cut zoom', () => {
    const s = scale({ spacing: 200, position: -10 });
    s.resize(182);
    s.set({ spacing: 91, position: -11 });
    expect(s.view.held).toEqual({ spacing: 200, position: -11 });
    s.resize(940);
    expect(s.now()).toEqual({ spacing: 200, position: -11 });
  });

  it('keeps a saved view that never fitted', () => {
    const s = scale(VIEW, 182);
    const saved = { spacing: 200, position: 5 };
    s.view.put(saved, 182, BARS);
    expect(s.view.held).toEqual(saved);
    s.set(saved);
    expect(s.now()).toEqual({ spacing: 91, position: 0 });
    expect(s.view.held).toEqual(saved);
  });

  it('gives up a saved scroll the bars do not reach', () => {
    const s = scale(VIEW);
    s.view.put({ spacing: 8, position: -900 }, 940, BARS);
    // What the library makes of it.
    s.set({ spacing: 8, position: -398 });
    expect(s.view.held).toBeNull();
    expect(s.view.view).toEqual({ spacing: 8, position: -398 });
  });

  it('leaves an ordinary resize alone', () => {
    const s = scale(VIEW);
    for (const width of [600, 300, 700]) s.resize(width);
    expect(s.now()).toEqual(VIEW);
    expect(s.view.held).toBeNull();
  });
});
