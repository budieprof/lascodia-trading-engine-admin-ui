import type { DensityChoice } from './display-state';
import type { MarkSource } from './mark-model';

export type DensityLevel = Exclude<DensityChoice, 'auto'>;
type VisibleLevel = Exclude<DensityLevel, 'off'>;

export interface DensityReading {
  readonly level: DensityLevel;
  /** The spacing level before a measured reduction. Never persisted. */
  readonly spacing?: VisibleLevel;
  readonly reduced?: boolean;
}

function spacingLevel(px: number, last?: VisibleLevel): VisibleLevel {
  const compact = 6 * (last === undefined ? 1 : last === 'markers' ? 1.15 : 0.85);
  const full = 14 * (last === undefined ? 1 : last === 'full' ? 0.85 : 1.15);
  return px >= full ? 'full' : px >= compact ? 'compact' : 'markers';
}

/** Evaluate once per source and viewport. Fallback is a fraction measured at the
 * previous level. A measured reduction must not bounce back on the next frame. */
export function densityFor(
  source: MarkSource,
  choice: DensityChoice | undefined,
  barSpacing: number,
  previous?: DensityReading,
  fallback = 0,
): DensityReading {
  const exposure = source === 'account' || source === 'external';
  const requested = choice ?? (exposure ? 'full' : 'auto');
  if (requested !== 'auto') {
    return { level: exposure && requested === 'off' ? 'markers' : requested };
  }
  const spacing = spacingLevel(barSpacing, previous?.spacing);
  // Crossing down to the reduced level ends the override. Jumping up two
  // levels (markers → full) also releases it.
  if (spacing === 'markers') return { level: spacing, spacing };
  const reduced = previous?.spacing === spacing && (previous.reduced || fallback > 0.3);
  if (reduced) {
    return { level: spacing === 'full' ? 'compact' : 'markers', spacing, reduced: true };
  }
  return { level: spacing, spacing };
}
