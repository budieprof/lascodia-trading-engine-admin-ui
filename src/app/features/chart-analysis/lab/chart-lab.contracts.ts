/**
 * P2 · the laboratory entry point from the chart (plan `docs/chart-impl/P2-PLAN.md`). Shared contracts, owned by the
 * P2 lead. Track agents code against these and do not change them; a change request goes to the lead.
 *
 * The chart captures, links and renders. Every evaluation is the laboratory's, reached only through the engine's
 * `alpha-lab/*` gateways, so each one is a recorded trial. Nothing under `chart-analysis/lab/**` computes a
 * similarity, event study, attribution, backtest or replay (static guard `lab-no-evaluator.spec.ts`).
 */
import type { ISeriesPrimitive, Time } from 'lightweight-charts';

/** Feature flag of the whole P2 surface. Default off in `public/config.json`; main switches it on after the gate. */
export const CHART_LAB_FLAG = 'chart-lab';

/** Permissions the chart may use. `lab.admin` is never requested, checked or offered from the chart. */
export const CHART_LAB_PERMISSIONS = {
  labRead: 'lab.read',
  labInvestigate: 'lab.investigate',
  intelRead: 'intel.read',
  intelReview: 'intel.review',
  intelRegister: 'intel.register',
} as const;

/** Schema of a captured chart selection. */
export const CHART_SELECTION_SCHEMA = 'chart-selection/1';

/**
 * A chart selection: what the operator pointed at, never what the chart concluded. Times are UTC epoch ms.
 * `clockCutoffMs` is the information cut: the replay head when replaying, else the capture time. Nothing after it is
 * shown for this selection, in capture or in reopen.
 */
export interface ChartSelection {
  schema: typeof CHART_SELECTION_SCHEMA;
  symbol: string;
  timeframe: string;
  fromMs: number;
  toMs: number;
  /** Optional price band (both or neither). */
  priceLow: number | null;
  priceHigh: number | null;
  clockCutoffMs: number;
  /** Strategies isolated on the chart when captured (may be empty). */
  strategyIds: number[];
  /** Operator's own words; optional. */
  note: string | null;
  capturedAtMs: number;
  /** Stable digest of the fields above except `note` and `capturedAtMs` (see `selectionDigest`). */
  digest: string;
}

/** A viewport the chart can return to (from a selection, an attribution, a trial or a finding). */
export interface ChartViewportTarget {
  symbol: string;
  timeframe: string;
  fromMs: number;
  toMs: number;
  /** Optional mark to emphasise (e.g. an attribution's first fill divergence). */
  focusMs?: number | null;
  /** Why the chart moved, worded for the operator. */
  label: string;
}

/**
 * What the page gives the lab surface. Implemented once by the lead in the page wiring (`chart-lab-port.ts`), so no
 * track edits the page or the host. Every method is a read of chart state or a display-only action.
 */
export interface ChartLabPort {
  symbol(): string;
  timeframe(): string;
  visibleRangeMs(): { fromMs: number; toMs: number } | null;
  /** The replay head in ms while replaying, else null. */
  replayHeadMs(): number | null;
  /** Strategies currently isolated on the chart. */
  isolatedStrategyIds(): number[];
  /** Ask the operator to click a time (and optionally a price) on the chart; null when cancelled. */
  pickPoint(kind: 'time' | 'price'): Promise<{ timeMs: number; price: number | null } | null>;
  cancelPick(): void;
  /** Hang a primitive on the price series (kept across rebuilds). Returns the detach function. */
  attachPricePrimitive(primitive: ISeriesPrimitive<Time>): () => void;
  /** Move the chart to a viewport (changes symbol / timeframe when needed). Display only. */
  goTo(target: ChartViewportTarget): void;
  /**
   * The display-zone shift the chart applies at a UTC instant (ms; 0 on a UTC chart). A primitive maps a UTC time to
   * the chart's time axis as `utcMs + timezoneShiftMs(utcMs)`, exact across DST. Optional for fakes in specs.
   */
  timezoneShiftMs?(utcMs: number): number;
  /** The chart canvas for a snapshot; the caller redacts account details before anything leaves the browser. */
  snapshotCanvas(title: string): HTMLCanvasElement | null;
}

/** How a lab capability reads for this operator on this engine. Every non-`ready` state is worded in the UI. */
export type LabCapabilityState =
  | { kind: 'ready' }
  | { kind: 'needs-permission'; permission: string }
  | { kind: 'switched-off'; reason: string }
  | { kind: 'not-on-engine' }
  /** Waits for an engine capability that does not exist yet (AL-2 scanner, E7, E9 …). Never faked. */
  | { kind: 'not-available-yet'; waitsFor: string };

/**
 * Overlay layer ids (P2-D). Opt-in: all off by default. `freshness` = RI `GET freshness` buckets; `exposure` = the RI
 * exposure ledger on this symbol; `lab-trials` = the same ledger filtered to `producerKind=LaboratoryTrial`.
 */
export const CHART_LAB_OVERLAYS = ['freshness', 'exposure', 'lab-trials'] as const;
export type ChartLabOverlayId = (typeof CHART_LAB_OVERLAYS)[number];
