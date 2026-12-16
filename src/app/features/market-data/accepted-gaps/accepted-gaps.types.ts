import type { Timeframe } from '@core/api/api.types';

/**
 * Wire shapes of the accepted data gaps (engine `AcceptedDataGapsController`, `admin/md/accepted-gaps`,
 * `platform.data.gaps.manage` for list, add and remove): verified, unrecoverable broker holes that backtest and
 * walk-forward candle validation treat as known closures.
 */

/** `AcceptedDataGapDto`. `timeframe` null = every timeframe of the symbol. */
export interface AcceptedDataGap {
  id: number;
  symbol: string;
  timeframe: Timeframe | null;
  fromUtc: string;
  toUtc: string;
  reason: string;
  acceptedBy: string;
  acceptedAtUtc: string;
  removed: boolean;
  removedBy: string | null;
  removedAtUtc: string | null;
  removalReason: string | null;
}

/** `POST admin/md/accepted-gaps` → the new id. */
export interface AddAcceptedDataGapBody {
  symbol: string;
  timeframe: Timeframe | null;
  fromUtc: string;
  toUtc: string;
  reason: string;
}
