import type { ChartScriptItem, SavedChartScript } from './chart-script.service';

// Session only. Layout ids, pane ids and library keys can all be reused.
// Keep the sequence outside the page so navigation cannot reset it.
let lastAttachment = 0;
export function nextScriptAttachment(): number {
  return ++lastAttachment;
}

export type ScriptState = 'current' | 'reading' | 'calculating' | 'failed';

export type SavedSource = Pick<SavedChartScript, 'id' | 'name' | 'source' | 'kind'>;

/** A pane can need the main read after an input change. A copied row
 * keeps the confirmation only for its own number and uninterrupted grant. */
export interface PaneConfirmation {
  readonly attachment: number;
  readonly access: object;
  /** Detect an unverified definition copied onto a different number. Never grants access. */
  readonly original?: ChartScriptItem;
  retry?: ChartScriptItem;
}
