import type { Obstacle, Rect } from '../mark-model';

/** Intersect measured DOM bounds with the pane, in CSS pixels. Axis chips on
 * the other side of a pane boundary reserve only their actual spill. */
export function paneObstacle(kind: Obstacle['kind'], pane: Rect, bounds: Rect): Obstacle | null {
  const x = Math.max(0, bounds.x - pane.x);
  const y = Math.max(0, bounds.y - pane.y);
  const width = Math.min(pane.width, bounds.x + bounds.width - pane.x) - x;
  const height = Math.min(pane.height, bounds.y + bounds.height - pane.y) - y;
  return width > 0 && height > 0 ? { kind, x, y, width, height } : null;
}

/** DOM observations are shared by all drawing primitives. Avoid reading layout
 * during each candidate test or subscribing once per record. */
export class PaneObstacles {
  private readonly elements = new Map<Element, Obstacle['kind']>();
  private readonly observer: ResizeObserver;
  private current: Obstacle[] = [];
  private revision = 0;

  constructor(
    private readonly pane: Element,
    private readonly redraw: () => void,
  ) {
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(pane);
  }

  watch(kind: Obstacle['kind'], element: Element): void {
    this.elements.set(element, kind);
    this.observer.observe(element);
    this.measure();
  }

  unwatch(element: Element): void {
    this.observer.unobserve(element);
    this.elements.delete(element);
    this.measure();
  }

  measure(): void {
    const pane = this.pane.getBoundingClientRect();
    const next: Obstacle[] = [];
    for (const [element, kind] of this.elements) {
      const clipped = paneObstacle(kind, pane, element.getBoundingClientRect());
      if (clipped) next.push(clipped);
    }
    if (
      next.length === this.current.length &&
      next.every((r, i) => {
        const old = this.current[i];
        return (
          r.kind === old.kind &&
          r.x === old.x &&
          r.y === old.y &&
          r.width === old.width &&
          r.height === old.height
        );
      })
    )
      return;
    this.current = next;
    this.revision++;
    this.redraw();
  }

  snapshot(): { obstacles: readonly Obstacle[]; obstacleRevision: number } {
    return { obstacles: this.current, obstacleRevision: this.revision };
  }

  destroy(): void {
    this.observer.disconnect();
    this.elements.clear();
    this.current = [];
  }
}
