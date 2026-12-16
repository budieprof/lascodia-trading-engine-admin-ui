/**
 * Wire shape of `GET admin/md/sources/feed-health` (engine `FeedHealthReport`, `platform.data.manage`):
 * price-feed cadence, ingest delay and status per symbol over the last 5 minutes, measured by the
 * engine process that ingests ticks.
 */

/** `ok` | `slow` | `stale` | `closed` | `idle`. */
export type FeedHealthStatus = 'ok' | 'slow' | 'stale' | 'closed' | 'idle';

export interface FeedHealthSymbolRow {
  symbol: string;
  status: FeedHealthStatus;
  /** Plain-language reason for a status other than ok. */
  reason: string | null;
  marketOpen: boolean;
  /** Normally streams (or configured as expected): silence during market hours is alerted. */
  expected: boolean;
  excluded: boolean;
  /**
   * Live-price fallback (engine 2026-12-14): the symbol's live consumers (risk, validation, signal pricing) are on a
   * fallback episode while its designated source is late. `fallbackSourceId` serves them; null = no secondary passes
   * the guards right now, so the live price is stale. History stays on the designated source. Absent on older engines.
   */
  onFallback?: boolean;
  fallbackSourceId?: string | null;
  fallbackSinceUtc?: string | null;
  lastReceivedUtc: string | null;
  secondsSinceLast: number | null;
  /** The EA instance that delivered it last. */
  instanceId: string | null;
  sources: number;
  cadenceSamples: number;
  cadenceP50Ms: number | null;
  cadenceP95Ms: number | null;
  cadenceMaxMs: number | null;
  delayP50Ms: number | null;
  delayP95Ms: number | null;
  delayMaxMs: number | null;
}

export interface FeedHealthInstanceRow {
  instanceId: string;
  lastBatchUtc: string | null;
  secondsSinceLast: number | null;
  symbols: number;
  batchSamples: number;
  batchCadenceP50Ms: number | null;
  batchCadenceP95Ms: number | null;
  delayP95Ms: number | null;
  /** Rolling minimum of (engine receipt − EA tick time); negative = the EA clock runs ahead. */
  clockOffsetMs: number | null;
  clockSkewed: boolean;
}

export interface FeedHealthReport {
  generatedAtUtc: string;
  windowSeconds: number;
  staleSeconds: number;
  slowCadenceMs: number;
  slowDelayMs: number;
  alertsEnabled: boolean;
  quietWindow: boolean;
  ok: number;
  slow: number;
  stale: number;
  closed: number;
  idle: number;
  /** Symbols on a live-price fallback episode (engine 2026-12-14; absent on older engines). */
  onFallback?: number;
  symbols: FeedHealthSymbolRow[];
  instances: FeedHealthInstanceRow[];
}
