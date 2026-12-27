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
  private width = 0;
  /** The library has yet to draw the view that was put. */
  private pending = false;

  /** The view last set, whatever the width shows of it. */
  get view(): TimeView | null {
    return this.wanted;
  }

  /** The view to save instead of the one on screen; null when they are the same. */
  get held(): TimeView | null {
    return this.wanted && this.last && !same(this.wanted, this.last) ? this.wanted : null;
  }

  /**
   * The time scale takes a new width. Told of every one: the library reports a range only when it
   * changes, and a view cut twice can show the same two bars.
   */
  resized(width: number, bars: number): void {
    if (width <= 0) return;
    this.width = width;
    // A draw takes the new width first and then the view put before it, so nothing was cut from that yet.
    const from = this.pending ? this.wanted : this.last;
    if (from) this.last = viewAtWidth(from, width, bars);
  }

  /**
   * The page puts a view on the chart: what the width cuts from it is still wanted. The library takes
   * it on its next draw, so this says what will be there; {@link changed} then sees whether it is.
   */
  put(view: TimeView, width: number, bars: number): void {
    // It keeps the width it had while it is given none.
    if (width > 0) this.width = width;
    this.wanted = view;
    this.pending = true;
    this.last = this.width > 0 ? viewAtWidth(view, this.width, bars) : view;
  }

  /** The view on screen, after a change. Returns the one to put back, if the width allows more of it. */
  changed(now: TimeView, width: number, bars: number): TimeView | null {
    this.pending = false;
    // The library leaves its view alone at width 0, still cut from the width before.
    if (width <= 0) return null;
    this.width = width;
    const { wanted, last } = this;
    this.last = now;
    if (!wanted || !last) {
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
