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
  /** The view the time scale has when nobody but the width touched it since. */
  private last: TimeView | null = null;

  /** The view to save instead of the one on screen; null when they are the same. */
  get held(): TimeView | null {
    return this.wanted && this.last && !same(this.wanted, this.last) ? this.wanted : null;
  }

  /**
   * The time scale takes a new width. Told of every one: the library reports a range only when it
   * changes, and a view cut twice can show the same two bars.
   */
  resized(width: number, bars: number): void {
    if (this.last && width > 0) this.last = viewAtWidth(this.last, width, bars);
  }

  /** The page put a view on the chart: what the width cuts from it is still wanted. */
  put(view: TimeView, now: TimeView, width: number, bars: number): void {
    // Cut for another reason (a scroll to before the oldest bar): what is on screen counts.
    const fits = width <= 0 || same(now, viewAtWidth(view, width, bars));
    this.wanted = fits ? view : now;
    this.last = now;
  }

  /** The view on screen, after a change. Returns the one to put back, if the width allows more of it. */
  changed(now: TimeView, width: number, bars: number): TimeView | null {
    const { wanted, last } = this;
    this.last = now;
    if (!wanted || !last || width <= 0) {
      this.wanted = now;
      return null;
    }
    if (same(now, last)) {
      const back = viewAtWidth(wanted, width, bars);
      return same(now, back) ? null : back;
    }
    // Somebody moved it. A scroll alone (also the one bar the library adds for a new candle) is no zoom.
    const scrolled = Math.abs(now.spacing - last.spacing) < 0.01;
    this.wanted = scrolled ? { spacing: wanted.spacing, position: now.position } : now;
    return null;
  }
}
