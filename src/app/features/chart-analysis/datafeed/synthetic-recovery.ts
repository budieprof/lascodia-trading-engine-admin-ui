import { syntheticBars, type SyntheticSpec } from '../compare/synthetic';
import type { CandleFeedService, SessionBar } from './candle-feed.service';
import type { TvResolution } from './resolution';

/** A spread or ratio exists only in the console. Recover the two real
 * instruments against the same selection and use the history join so a
 * closed market holds its last close on the other market's grid. */
export async function syntheticSessionTail(
  feed: Pick<CandleFeedService, 'sessionTail'>,
  spec: SyntheticSpec,
  resolution: TvResolution,
  since: number,
  signal: AbortSignal,
  current: () => boolean,
): Promise<SessionBar[] | null> {
  const read = (leg: string) => feed.sessionTail(leg, resolution, since, signal, current);
  const [a, b] = await Promise.all([read(spec.a), read(spec.b)]);
  // Both reads must reach the held bar. Otherwise a missing predecessor
  // would silently lose every bar before the later leg's first result.
  if (!current() || !a?.length || !b?.length || a[0].time > since || b[0].time > since) return null;
  const { bars } = syntheticBars(spec, a, b);
  const newest = bars.at(-1);
  if (!newest || newest.time < since) return null;
  const forming = [a.at(-1), b.at(-1)].some((last) => last?.forming && last.time === newest.time);
  return bars.map((bar) => ({ ...bar, forming: forming && bar === newest }));
}
