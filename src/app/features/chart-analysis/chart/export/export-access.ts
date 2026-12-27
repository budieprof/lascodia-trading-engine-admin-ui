import type { ChartSource } from '../../datafeed/chart-facts';
import type { InformationCut } from '../../replay/cut/information-cut';

export interface ExportAccess {
  reader: string;
  loadedBy: string;
  signedIn: boolean;
  marketData: boolean;
  accounts: string;
  permissions: readonly string[];
  loading: boolean;
  refused: boolean;
  seriesMatches: boolean;
  replay: boolean;
  cut: InformationCut;
}

/** Account selection can reuse the same candles. A new user or organisation
 * must first get its own successful candle response. */
export function exportAccessKey(a: ExportAccess): string | null {
  if (
    !a.reader ||
    a.reader !== a.loadedBy ||
    !a.signedIn ||
    !a.marketData ||
    a.loading ||
    a.refused ||
    !a.seriesMatches ||
    a.replay !== (a.cut.basis !== 'live') ||
    (a.replay && !Number.isFinite(new Date(a.cut.until).getTime()))
  )
    return null;
  return JSON.stringify([
    a.reader,
    a.accounts,
    [...a.permissions].sort(),
    a.cut.basis,
    a.cut.until,
  ]);
}

export function exportSource(
  cut: InformationCut,
  candles: ChartSource | null | undefined,
  live: string | null,
  tape: string | null,
): string {
  const base = candles?.label?.trim() || candles?.id?.trim() || 'Candle source unknown';
  if (cut.basis === 'tick') return base + ' · Recording ' + (tape?.trim() || 'source unknown');
  return cut.basis === 'live' && live && live !== candles?.id ? base + ' · Live ' + live : base;
}
