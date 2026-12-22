/**
 * Recently opened statistics (PI brief: "the statistic page reachable without typing its id"). The engine has no list of
 * statistics (engine ask `statistics?accountId|comparisonId`), so the statistic page remembers the ones THIS person opened
 * (per person and organisation through `appStorage`) and the Accounts page lists them as links. Only what the engine
 * returned for that statistic is stored; a corrupt entry is dropped, never guessed.
 */
import { appStorage } from '@core/storage/app-storage';

export interface RecentStatistic {
  id: number;
  name: string;
  tradingAccountId: number | null;
  comparisonId: number | null;
  openedAtUtc: string;
}

export const RECENT_STATISTICS_KEY = 'lascodia.portfolioIntelligence.recentStatistics';
export const RECENT_STATISTICS_MAX = 10;

function idOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

/** The remembered statistics, newest first (at most 10). Unreadable storage = none. */
export function readRecentStatistics(): RecentStatistic[] {
  let raw: string | null = null;
  try {
    raw = appStorage.getItem(RECENT_STATISTICS_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: RecentStatistic[] = [];
  for (const e of parsed) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const id = idOrNull(o['id']);
    if (id === null || out.some((x) => x.id === id)) continue;
    out.push({
      id,
      name: typeof o['name'] === 'string' && o['name'] ? (o['name'] as string) : `Statistic #${id}`,
      tradingAccountId: idOrNull(o['tradingAccountId']),
      comparisonId: idOrNull(o['comparisonId']),
      openedAtUtc: typeof o['openedAtUtc'] === 'string' ? (o['openedAtUtc'] as string) : '',
    });
    if (out.length >= RECENT_STATISTICS_MAX) break;
  }
  return out;
}

/** Remember a statistic the engine returned (moves it to the front; keeps at most 10). */
export function rememberStatistic(entry: RecentStatistic): void {
  const rest = readRecentStatistics().filter((x) => x.id !== entry.id);
  const next = [entry, ...rest].slice(0, RECENT_STATISTICS_MAX);
  try {
    appStorage.setItem(RECENT_STATISTICS_KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: nothing remembered */
  }
}
