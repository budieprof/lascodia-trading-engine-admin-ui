/** Zoom (bar spacing, px) and scroll (offset from the realtime edge, bars) of a time scale. */
export interface TimeView {
  spacing: number;
  position: number;
}

const same = (a: TimeView, b: TimeView): boolean =>
  Math.abs(a.spacing - b.spacing) < 0.01 && Math.abs(a.position - b.position) < 0.01;

/**
 * What Lightweight Charts makes of a view at a width: a bar takes at most half of the time scale,
 * and at least two bars stay in it. It keeps the reduced values when the width comes back.
 */
export function viewAtWidth(view: TimeView, width: number, bars: number): TimeView {
  const spacing = Math.min(view.spacing, width / 2);
  return { spacing, position: Math.min(view.position, width / spacing - Math.min(2, bars)) };
}

/**
 * Keeps the operator's zoom and scroll while the chart is too narrow for them. The page's sidebar
 * slides, so a window made phone-sized leaves the chart 2px wide for a moment: the library cut the
 * zoom to 1px a bar, it stayed so, and the layout was saved with it.
 */
export class ResizeView {
  /** The view as the operator, or the page, last set it. */
  private wanted: TimeView | null = null;
  private last: TimeView | null = null;
  private narrowed = false;

  /** The view to save instead of the one on screen; null when they are the same. */
  get held(): TimeView | null {
    return this.narrowed ? this.wanted : null;
  }

  /** The page puts a saved view on the chart, which may be too narrow for all of it. */
  want(view: TimeView): void {
    this.wanted = view;
    this.narrowed = false;
  }

  /** The time scale reports a range. Returns the view to put back, when the width allows more of it. */
  changed(now: TimeView, width: number, bars: number): TimeView | null {
    const { wanted, last } = this;
    this.last = now;
    if (!wanted || width <= 0) {
      if (width > 0) this.wanted = now;
      return null;
    }
    const fitting = viewAtWidth(wanted, width, bars);
    if (same(now, fitting)) {
      this.narrowed = !same(fitting, wanted);
      return null;
    }
    // Still as the narrow chart left it, or cut further: the width did this, nobody moved it.
    if (this.narrowed && last && same(now, viewAtWidth(last, width, bars))) return fitting;
    this.wanted = now;
    this.narrowed = false;
    return null;
  }
}
