import { describe, expect, it } from 'vitest';

import { ResizeView, viewAtWidth, type TimeView } from './resize-view';

const BARS = 400;
const VIEW: TimeView = { spacing: 8, position: 5 };

/**
 * A time scale and its host, frame by frame, as the library keeps them. A draw takes the width first (it cuts a view
 * the width has no room for, and leaves it cut; it ignores width 0), then a view put before it. It tells of every
 * width, and of a range only when that is another one. The host's own frame comes after the draw, and a new width
 * puts it off to the next frame (seen in a trace of the real host).
 */
function scale(start: TimeView, startWidth = 940) {
  const view = new ResizeView();
  let now = start;
  let width = startWidth;
  let shown = '';
  let queued: TimeView | null = null;
  let settling = false;
  const report = () => {
    const range = [now.position - width / now.spacing, now.position]
      .map((x) => x.toFixed(6))
      .join();
    if (range === shown) return;
    shown = range;
    if (!settling) view.changed(now, width, BARS);
  };
  const put = (next: TimeView) => {
    settling = true;
    view.put(next, width, BARS);
    queued = next;
  };
  const frame = () => {
    settling = false;
    const back = view.changed(now, width, BARS);
    if (back) put(view.view ?? back);
  };
  const draw = (next = width) => {
    if (next !== width) {
      width = next;
      view.resized(width, BARS);
      if (width > 0) now = viewAtWidth(now, width, BARS);
    }
    if (queued && width > 0) now = viewAtWidth(queued, width, BARS);
    queued = null;
    if (width > 0) report();
  };
  const step = () => {
    if (queued) draw();
    frame();
  };
  report();
  return {
    view,
    put,
    now: () => now,
    /** What a layout would be saved with. */
    saved: () => (settling ? view.view : view.held) ?? now,
    /** The operator moves the chart. */
    set: (next: TimeView) => {
      now = viewAtWidth(next, width, BARS);
      report();
    },
    /** A new width, and `frames` until the next one. */
    resize: (next: number, frames = 1) => {
      draw(next);
      for (let i = 1; i < frames; i++) step();
    },
    rest: () => {
      for (let i = 0; i < 4; i++) step();
    },
  };
}

describe('the view of a chart that is too narrow for a moment', () => {
  it.each<[string, TimeView, number[]]>([
    ['sliding from 2 px', VIEW, [2, 40, 74, 102]],
    ['cut twice with the same two bars on screen', VIEW, [10, 2, 40]],
    ['growing a little on every frame', VIEW, [2, 10, 20, 30, 40, 50, 100]],
    ['growing with a wide zoom', { spacing: 200, position: 0 }, [100, 150, 200, 300, 500]],
    [
      'growing with a wide zoom, once without any width',
      { spacing: 200, position: 0 },
      [150, 0, 200, 300, 500],
    ],
    ['without any width', VIEW, [10, 0]],
    ['without any width in between', VIEW, [2, 0, 40]],
    [
      'the widest zoom, whose range a narrower chart does not change',
      { spacing: 470, position: 0 },
      [182],
    ],
    ['a price scale that takes a few px more', { spacing: 200, position: 0 }, [182, 176]],
  ])('is kept and comes back: %s', (_, wanted, widths) => {
    for (const frames of [1, 2, 3]) {
      const s = scale(wanted);
      for (const width of widths) {
        s.resize(width, frames);
        expect(s.saved()).toEqual(wanted);
      }
      s.rest();
      expect(s.saved()).toEqual(wanted);
      s.resize(940);
      s.rest();
      expect(s.now()).toEqual(wanted);
      expect(s.view.held).toBeNull();
    }
  });

  it('is replaced by a zoom the operator makes on the narrow chart', () => {
    const s = scale({ spacing: 200, position: 2 });
    s.resize(182);
    s.rest();
    expect(s.now().spacing).toBe(91);
    s.set({ spacing: 20, position: 2 });
    expect(s.view.held).toBeNull();
    s.resize(940);
    s.rest();
    expect(s.now()).toEqual({ spacing: 20, position: 2 });
  });

  it('takes a scroll on the narrow chart without the cut zoom', () => {
    const s = scale({ spacing: 200, position: -10 });
    s.resize(182);
    s.rest();
    s.set({ spacing: 91, position: -11 });
    expect(s.saved()).toEqual({ spacing: 200, position: -11 });
    s.resize(940);
    s.rest();
    expect(s.now()).toEqual({ spacing: 200, position: -11 });
  });

  it('keeps a saved view that never fitted', () => {
    const s = scale(VIEW, 182);
    const saved = { spacing: 200, position: 5 };
    s.put(saved);
    expect(s.saved()).toEqual(saved);
    s.rest();
    expect(s.now()).toEqual({ spacing: 91, position: 0 });
    expect(s.saved()).toEqual(saved);
  });

  it('keeps a layout opened while the chart gets another width', () => {
    const s = scale(VIEW, 182);
    const saved = { spacing: 200, position: 5 };
    s.put(saved);
    s.resize(300);
    s.rest();
    expect(s.now()).toEqual({ spacing: 150, position: 0 });
    expect(s.saved()).toEqual(saved);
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
