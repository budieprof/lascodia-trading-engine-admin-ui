import { Injectable, signal } from '@angular/core';

import type { ChartSelection } from './chart-lab.contracts';

/**
 * State shared by the four P2 tabs, provided by `ChartLabPanelComponent` (one per chart page). Owned by the P2 lead.
 * Every field is an id or the operator's own selection: no result, score or evaluation is ever kept here.
 */
@Injectable()
export class ChartLabState {
  /** The selection captured (P2-A) or reopened read-only. */
  readonly selection = signal<ChartSelection | null>(null);
  /** True when the selection was reopened from a stored record: nothing may change it. */
  readonly selectionReadOnly = signal(false);
  /** The RI question the selection was recorded in (P2-A), when one was. */
  readonly questionId = signal<number | null>(null);
  /** The investigation the operator is looking at (P2-B opens / lists it; P2-C shows its results). */
  readonly investigationId = signal<number | null>(null);
  /** The attribution shown on the chart (P2-B runs it; P2-C draws it). */
  readonly attributionId = signal<number | null>(null);
  /** Which tab is showing; a track may move the operator on (e.g. after an attribution completes). */
  readonly tab = signal<'selection' | 'lab' | 'results' | 'overlays'>('selection');
}
