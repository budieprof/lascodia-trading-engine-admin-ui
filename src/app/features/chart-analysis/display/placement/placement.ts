import type { Obstacle, PlacementRequest, Rect } from '../mark-model';
import { OccupancyGrid } from './grid';

const MAX_LEADER = 24;
const GAP = 3;
const ICON = 10;

export interface PlacedLabel {
  readonly request: PlacementRequest;
  readonly box: Rect;
  readonly icon: boolean;
  /** The end nearest the anchor. The other end is always the request's original x/y. */
  readonly leader: { x: number; y: number } | null;
}

export interface Placement {
  readonly placed: PlacedLabel[];
  inspector?: Rect;
  /** Hand these to same-class grouping or the accessible list. Never discard an input. */
  readonly overflow: PlacementRequest[];
  /** The pane physically cannot accommodate one or more required labels. */
  readonly requiredOverflow: PlacementRequest[];
}

export interface Pane {
  width: number;
  height: number;
}

function order(a: PlacementRequest, b: PlacementRequest): number {
  return a.priority - b.priority || a.timeMs - b.timeMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

/** Place required labels before optional ones, so a lower priority can never claim
 * their space. All geometry is derived, and all rectangles are in pane media pixels. */
export function placeLabels(
  pane: Pane,
  requests: readonly PlacementRequest[],
  obstacles: readonly Obstacle[],
  inspector?: (required: readonly PlacedLabel[]) => Rect | null,
): Placement {
  const result: Placement = { placed: [], overflow: [], requiredOverflow: [] };
  const grid = new OccupancyGrid(pane.width, pane.height);
  for (const obstacle of obstacles) grid.add(obstacle);
  // The popover participates at priority 2. It can move out of the way of
  // required tags and the selected label, and reserves its space before history.
  const reserveInspector = () => {
    const box = inspector?.(result.placed);
    if (box) {
      result.inspector = box;
      grid.add(box);
    }
    inspector = undefined;
  };
  for (const request of [...requests].sort(order)) {
    if (inspector && request.priority > 2) reserveInspector();
    const { x, y, side, priority } = request;
    const tag = side === 'left' || side === 'right';
    const attempt = (width: number, height: number, icon: boolean, label = request) => {
      if (width > pane.width || height > pane.height || width <= 0 || height <= 0) return false;
      const box = { x: 0, y: 0, width, height };
      const offer = (left: number, top: number, natural: boolean): boolean => {
        if (top < 0 || left < 0 || top + height > pane.height || left + width > pane.width)
          return false;
        box.x = left;
        box.y = top;
        const endX = clamp(x, left, left + width);
        const endY = clamp(y, top, top + height);
        const dx = x - endX,
          dy = y - endY;
        if (dx * dx + dy * dy > MAX_LEADER * MAX_LEADER || grid.occupied(box)) return false;
        grid.add(box);
        result.placed.push({
          request: label,
          box,
          icon,
          leader: natural ? null : { x: endX, y: endY },
        });
        return true;
      };
      if (tag) {
        // The line spans the pane. Only displace the label vertically at its own edge.
        const left = side === 'left' ? x : x - width;
        const base = clamp(y - height / 2, 0, pane.height - height);
        if (offer(left, base, base === y - height / 2)) return true;
        // Fractional differences between price anchors can leave a sliver
        // of overlap at every fixed step. Try the exact adjoining edges before
        // jumping past a nearer neighbouring price. Keep the same leader bound.
        if (priority <= 2) {
          for (const other of result.placed) {
            const { y: top, height: h } = other.box;
            if (top >= base + height || top + h <= base) continue;
            if (
              base > top
                ? offer(left, top + h, false) || offer(left, top - height, false)
                : offer(left, top - height, false) || offer(left, top + h, false)
            )
              return true;
          }
        }
        for (let step = 1; step <= 3; step++) {
          const delta = height * step;
          if (offer(left, base - delta, false) || offer(left, base + delta, false)) return true;
        }
        return false;
      }
      const centered = x - width / 2;
      const left = clamp(centered, 0, pane.width - width);
      const above = side === 'above';
      for (let step = 0; step <= 3; step++) {
        const gap = GAP + step * height;
        if (gap > MAX_LEADER) break;
        const upper = y - gap - height;
        const lower = y + gap;
        const middle = clamp(y - height / 2, 0, pane.height - height);
        if (
          offer(left, above ? upper : lower, step === 0 && left === centered) ||
          offer(left, above ? lower : upper, false) ||
          offer(x + gap, middle, false) ||
          offer(x - gap - width, middle, false)
        )
          return true;
      }
      return false;
    };
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(request.width) ||
      !Number.isFinite(request.height)
    ) {
      (priority <= 2 ? result.requiredOverflow : result.overflow).push(request);
      continue;
    }
    if (attempt(request.width, request.height, false)) continue;
    if (
      tag &&
      request.compact &&
      request.compact.width < request.width &&
      attempt(request.compact.width, request.height, false, { ...request, ...request.compact })
    )
      continue;
    if (priority <= 2) result.requiredOverflow.push(request);
    else if (!attempt(ICON, ICON, true)) result.overflow.push(request);
  }
  if (inspector) reserveInspector();
  return result;
}
