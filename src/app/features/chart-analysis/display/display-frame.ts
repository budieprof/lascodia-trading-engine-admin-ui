import type { DisplayState } from './display-state';
import type { DisplayMark, MarkSource, Obstacle, PlacementRequest } from './mark-model';
import { MARK_SOURCES } from './mark-model';
import {
  assertClusterMembership,
  clusterLabel,
  clusterMarks,
  type MarkCluster,
  type ProjectedMark,
} from './clusters';
import { densityFor, type DensityReading } from './density';
import { markAlpha } from './fade';
import { placeLabels, type Pane, type Placement, type PlacedLabel } from './placement/placement';
import { overlaps } from './placement/grid';
import { includesMark } from './strategy-filter/strategy-filter';

export interface FrameViewport extends Pane {
  readonly from: number;
  readonly to: number;
  readonly referenceY: readonly [number, number];
  readonly pixelRatio: number;
  readonly barSpacing: number;
  readonly head: number;
  /** Exclusive end of the last observable bar in replay. */
  readonly cutMs?: number;
  readonly project: (mark: DisplayMark) => { x: number; y: number; index: number } | null;
  readonly measure: (text: string) => { text: string; width: number };
  readonly obstacles: readonly Obstacle[];
  readonly inspector?: (required: readonly PlacedLabel[]) => Obstacle | null;
  /** DOM/Pine change revision (a frame can be asked for by several primitives in either order). */
  readonly obstacleRevision: number;
}

export interface FrameFocus {
  selected?: string;
  hovered?: string;
  focused?: string;
  linked?: ReadonlySet<string>;
}

export interface MarkGlyph {
  cluster: MarkCluster;
  alpha: number;
  selected: boolean;
}

export interface FrameResult extends Placement {
  readonly glyphs: ReadonlyMap<string, MarkGlyph>;
  /** Includes suppressed density and overflow rows, so keyboard inspection loses no record. */
  readonly records: readonly DisplayMark[];
  readonly hidden: readonly DisplayMark[];
}

type History = Map<MarkSource, DensityReading>;
const HEIGHT = 16;
const ICON = 10;

/** Shared, lazy solve for a price pane. Call invalidate for font or theme changes.
 * Only historical console marks enter the clustering pass. Line labels are separate
 * requests, and the economic event lane and Pine footprints are fixed obstacles. */
export class DisplayFrame {
  private records: readonly DisplayMark[] = [];
  private state: DisplayState = {};
  private focus: FrameFocus = {};
  private opacity = 1;
  private eventOpacity = 1;
  private readonly history: History = new Map();
  private readonly fallback = new Map<MarkSource, number>();
  private tags: readonly PlacementRequest[] = [];
  private tagsChanged = false;
  private unavailable: ReadonlySet<number> = new Set();
  private key = '';
  private result?: FrameResult;

  constructor(private readonly verify = false) {}

  invalidate(): void {
    this.result = undefined;
  }

  setRecords(records: readonly DisplayMark[]): void {
    this.records = records;
    this.invalidate();
  }

  setState(
    state: DisplayState,
    opacity: number,
    unavailable: ReadonlySet<number> = new Set(),
    eventOpacity = 1,
  ): void {
    for (const source of MARK_SOURCES) {
      if (this.state.density?.[source] !== state.density?.[source]) {
        this.history.delete(source);
        this.fallback.delete(source);
      }
    }
    this.state = state;
    this.opacity = opacity;
    this.eventOpacity = eventOpacity;
    this.unavailable = unavailable;
    this.invalidate();
  }

  setFocus(focus: FrameFocus): void {
    this.focus = focus;
    this.invalidate();
  }

  setPriceTags(tags: readonly PlacementRequest[]): void {
    this.tags = tags;
    this.tagsChanged = true;
  }

  placed(view: FrameViewport): FrameResult {
    const key = [
      view.from,
      view.to,
      ...view.referenceY,
      view.width,
      view.height,
      view.pixelRatio,
      view.barSpacing,
      view.head,
      view.cutMs,
      view.obstacleRevision,
    ].join('/');
    if (this.result && this.key === key) {
      if (!this.tagsChanged) return this.result;
      const updated = this.moveTags(view, this.result);
      if (updated) {
        this.tagsChanged = false;
        return (this.result = updated);
      }
    }
    this.key = key;
    this.tagsChanged = false;
    this.result = this.solve(view);
    return this.result;
  }

  /** A quote-only change normally needs just the axis column. If a tag would now
   * cover a mark, use the full priority solve so the lower-priority mark moves. */
  private moveTags(view: FrameViewport, last: FrameResult): FrameResult | null {
    if (last.requiredOverflow.length || last.overflow.some((r) => !last.glyphs.has(r.id)))
      return null;
    const tags = placeLabels(view, this.tags, view.obstacles);
    const marks = last.placed.filter((p) => last.glyphs.has(p.request.id));
    for (const tag of tags.placed) {
      if (last.inspector && overlaps(last.inspector, tag.box)) return null;
      if (marks.some((p) => overlaps(p.box, tag.box))) return null;
    }
    return {
      ...last,
      placed: [...tags.placed, ...marks],
      overflow: [...tags.overflow, ...last.overflow],
      requiredOverflow: tags.requiredOverflow,
    };
  }

  private solve(view: FrameViewport): FrameResult {
    for (const source of MARK_SOURCES) {
      this.history.set(
        source,
        densityFor(
          source,
          this.state.density?.[source],
          view.barSpacing,
          this.history.get(source),
          this.fallback.get(source),
        ),
      );
    }
    const records: DisplayMark[] = [],
      hidden: DisplayMark[] = [];
    const visible: ProjectedMark[] = [];
    const indices = new Map<string, number>();
    const labels = new Map<string, string>();
    const filter = this.state.strategyFilter;
    for (const mark of this.records) {
      if (view.cutMs !== undefined && mark.timeMs >= view.cutMs) continue;
      if (filter && !includesMark(filter, mark, this.unavailable)) continue;
      const point = view.project(mark);
      if (!point || point.x < 0 || point.x > view.width) continue;
      records.push(mark);
      const level = this.history.get(mark.source)!.level;
      if (
        level === 'off' ||
        point.y < 0 ||
        point.y > view.height ||
        (mark.annotation ? this.eventOpacity : this.opacity) <= 0
      ) {
        hidden.push(mark);
        continue;
      }
      const text =
        level === 'markers' && this.focus.selected !== mark.id
          ? ''
          : level === 'compact'
            ? mark.compact
            : mark.label;
      const label = text ? view.measure(text) : null;
      const height = label ? HEIGHT : ICON;
      visible.push({
        mark,
        x: point.x,
        y: point.y - height / 2,
        height,
        width: label ? label.width + 14 : ICON,
      });
      indices.set(mark.id, point.index);
      labels.set(mark.id, label?.text ?? '');
    }
    const clusters = clusterMarks(visible, this.focus.selected);
    if (this.verify) assertClusterMembership(visible, clusters);
    const requests = [...this.tags];
    const glyphs = new Map<string, MarkGlyph>();
    const fade = {
      ...this.focus,
      head: view.head,
      enabled: this.state.fade?.on !== false,
      opacity: this.opacity,
    };
    const eventFade = { ...fade, opacity: this.eventOpacity };
    const counts = new Map<MarkSource, number>();
    for (const cluster of clusters) {
      const p = cluster.primary;
      const { mark } = p;
      const selected = mark.id === this.focus.selected;
      const badge = cluster.members.length > 1 ? view.measure(clusterLabel(cluster)) : null;
      const text = badge?.text ?? labels.get(mark.id)!;
      if (text) counts.set(mark.source, (counts.get(mark.source) ?? 0) + 1);
      const age = view.head - indices.get(mark.id)!;
      requests.push({
        id: mark.id,
        timeMs: mark.timeMs,
        text,
        x: p.x,
        y: p.y + p.height / 2,
        width: badge ? badge.width + 10 : p.width,
        height: badge ? HEIGHT : p.height,
        priority: selected ? 2 : mark.annotation ? 5 : mark.open ? 3 : age <= 50 ? 4 : 5,
        side: mark.barSide,
      });
      let alpha = 0;
      for (const item of cluster.members)
        alpha = Math.max(
          alpha,
          markAlpha(item.mark, indices.get(item.mark.id)!, item.mark.annotation ? eventFade : fade),
        );
      glyphs.set(mark.id, { cluster, alpha, selected });
    }
    const solved = placeLabels(view, requests, view.obstacles, view.inspector);
    this.fallback.clear();
    for (const { request, icon } of solved.placed) {
      const source = glyphs.get(request.id)?.cluster.primary.mark.source;
      if (source && icon && request.text)
        this.fallback.set(source, (this.fallback.get(source) ?? 0) + 1);
    }
    for (const [source, n] of this.fallback) this.fallback.set(source, n / counts.get(source)!);
    for (const item of [...solved.overflow, ...solved.requiredOverflow]) {
      const group = glyphs.get(item.id);
      if (group) for (const member of group.cluster.members) hidden.push(member.mark);
    }
    return { ...solved, glyphs, records, hidden };
  }
}
