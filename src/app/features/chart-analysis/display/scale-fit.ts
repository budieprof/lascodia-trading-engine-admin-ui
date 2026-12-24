import type { FitMode } from './display-state';

export type ScaleLayer =
  'candles' | 'account' | 'external' | 'paper' | 'history' | 'study' | 'script' | 'independent';

export const FIT_CHOICES: readonly { id: FitMode; label: string }[] = [
  { id: 'candles', label: 'Fit visible candles' },
  { id: 'orders', label: 'Include active orders' },
  { id: 'all', label: 'Fit all visible layers' },
];

/** Price space only. Independent axes never contribute to the candle axis,
 * but their own providers must continue to work. The library owns transforms. */
export function contributes(mode: FitMode, layer: ScaleLayer): boolean {
  return (
    mode === 'all' ||
    layer === 'candles' ||
    layer === 'independent' ||
    (mode === 'orders' && (layer === 'account' || layer === 'external'))
  );
}

export function rangeFor(mode: FitMode, layer: ScaleLayer, values: ArrayLike<number>) {
  if (!contributes(mode, layer)) return null;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const price = values[i];
    if (!Number.isFinite(price)) continue;
    if (price < minValue) minValue = price;
    if (price > maxValue) maxValue = price;
  }
  return minValue <= maxValue ? { minValue, maxValue } : null;
}
