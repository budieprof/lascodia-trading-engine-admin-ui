/**
 * C13: snapping feedback. The magnet moves a point onto a bar's open, high, low or close, and Shift holds a segment to
 * 45° steps; until now neither said so. This works out what a snap did, in words, from what the drawing controller
 * already has at hand — the raw and the snapped point and the bar — without changing either.
 */

export type OhlcField = 'open' | 'high' | 'low' | 'close';

export type SnapFeedback =
  | { kind: 'ohlc'; field: OhlcField; price: number; time: number }
  | { kind: 'angle'; degrees: number };

const FIELD_LABEL: Readonly<Record<OhlcField, string>> = {
  open: 'Open',
  high: 'High',
  low: 'Low',
  close: 'Close',
};

/**
 * What a magnet snap landed on: the bar field the snapped price equals (high and low before open and close when they
 * coincide — the extreme is what a magnet is for), or null when the magnet left the price where it was or there is no
 * bar. A price equal to a field by chance, unsnapped, is not a snap.
 */
export function ohlcSnap(
  raw: { time: number; price: number },
  snapped: { time: number; price: number },
  bar: { time: number; open: number; high: number; low: number; close: number } | null,
): SnapFeedback | null {
  if (!bar || !Number.isFinite(snapped.price)) return null;
  if (raw.price === snapped.price && raw.time === snapped.time) return null;
  for (const field of ['high', 'low', 'open', 'close'] as const)
    if (bar[field] === snapped.price)
      return { kind: 'ohlc', field, price: snapped.price, time: bar.time };
  return null;
}

/**
 * The screen angle of a Shift-held segment from `origin` to `p` (pane pixels, y down), as the 45° step it snapped to:
 * 0 = flat to the right, 90 = straight up, -90 = straight down, 180 = flat to the left. Null for a zero-length segment.
 */
export function angleSnap(
  origin: { x: number; y: number },
  p: { x: number; y: number },
): SnapFeedback | null {
  const dx = p.x - origin.x;
  const dy = origin.y - p.y;
  if (!dx && !dy) return null;
  let deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI / 45) * 45;
  if (deg === -180) deg = 180;
  return { kind: 'angle', degrees: deg };
}

/** The words beside the snapped point: "High 1.08520", "45°". `formatPrice` is the instrument's own formatter. */
export function snapLabel(f: SnapFeedback, formatPrice: (p: number) => string = String): string {
  return f.kind === 'ohlc' ? `${FIELD_LABEL[f.field]} ${formatPrice(f.price)}` : `${f.degrees}°`;
}
