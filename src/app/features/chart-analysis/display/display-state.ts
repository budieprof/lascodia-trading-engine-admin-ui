import type { MarkSource } from './mark-model';

export type DensityChoice = 'off' | 'markers' | 'compact' | 'full' | 'auto';
export type FitMode = 'candles' | 'orders' | 'all';
export interface StrategyScope {
  paper?: boolean;
  backtest?: boolean;
  script?: boolean;
  account?: boolean;
}

export interface StrategyFilter {
  ids: number[];
  scope?: StrategyScope;
}

/** Sparse v3 preferences only. Selection, hysteresis and device measurements are transient. */
export interface DisplayState {
  density?: Partial<Record<MarkSource, DensityChoice>>;
  fade?: { on?: boolean; scripts?: string[] };
  fit?: FitMode;
  strategyFilter?: StrategyFilter;
  exposureStrip?: { collapsed?: boolean };
}
