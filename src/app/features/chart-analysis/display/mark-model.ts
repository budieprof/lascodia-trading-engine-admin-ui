/** Density belongs to a layer. A layer such as the parity timeline can contain several
 * execution classes, which must never be clustered together. */
export const MARK_SOURCES = [
  'account',
  'external',
  'paper',
  'closed',
  'timeline',
  'replay',
  'events',
] as const;
export type MarkSource = (typeof MARK_SOURCES)[number];
export type SourceClass = 'broker' | 'external' | 'paper' | 'replay' | 'backtest' | 'script';
export type BarSide = 'above' | 'below';
export type Priority = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** One immutable record anchor. Projection onto the nearest bar is never written back here.
 * Multiple legs of a trade have distinct ids and share the original recordId. */
export interface DisplayMark {
  readonly id: string;
  readonly recordId: string | number;
  readonly source: MarkSource;
  /** Economic events have no execution class and use their own lane. */
  readonly sourceClass: SourceClass | null;
  readonly kind: 'entry' | 'exit' | 'stop' | 'target' | 'pending' | 'event';
  /** Non-execution chart annotations retain their own symbol and grouping. */
  readonly annotation?: { type: 'Signal' | 'Rung' | 'Analysis' | 'Rollover'; glyph: string };
  readonly symbol: string;
  readonly timeMs: number;
  readonly price: number | null;
  readonly side: 'buy' | 'sell' | null;
  readonly barSide: BarSide;
  readonly quantity?: number;
  readonly quantityUnit?: string;
  readonly strategyId?: number;
  readonly strategyName?: string;
  readonly open: boolean;
  readonly color: string;
  readonly compact: string;
  readonly label: string;
}

/** Coordinates and measurements throughout placement are in pane CSS pixels. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Obstacle extends Rect {
  readonly kind: 'legend' | 'ohlc' | 'controls' | 'axis' | 'events' | 'pine' | 'inspector';
}

/** The solver moves a box, never its anchor. Price tags move vertically along their own edge. */
export interface PlacementRequest extends Rect {
  readonly id: string;
  readonly timeMs: number;
  readonly priority: Priority;
  readonly side: BarSide | 'left' | 'right';
  readonly text: string;
  /** A shorter text tag if a full one cannot clear a fixed obstacle. */
  readonly compact?: { text: string; width: number };
}
