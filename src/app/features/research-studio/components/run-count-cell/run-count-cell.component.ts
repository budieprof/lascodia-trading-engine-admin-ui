import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import type { ICellRendererAngularComp } from 'ag-grid-angular';
import type { ICellRendererParams } from 'ag-grid-community';

import { runCountsText } from '../../model/study-list';
import type { ResearchStudySummary } from '../../research-studio.types';

/**
 * The studies list's Runs cell (review fix 2026-12-16): the engine's count of every run the caller can see, with its
 * breakdown by kind and status as the tooltip AND the accessible name (a screen reader hears the breakdown, not "8").
 */
@Component({
  selector: 'app-rs-run-count-cell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [attr.title]="text()" [attr.aria-label]="text()" data-testid="rs-run-count">{{
    count()
  }}</span>`,
})
export class RunCountCellComponent implements ICellRendererAngularComp {
  readonly count = signal(0);
  readonly text = signal('');

  agInit(params: ICellRendererParams<ResearchStudySummary>): void {
    this.set(params);
  }

  refresh(params: ICellRendererParams<ResearchStudySummary>): boolean {
    this.set(params);
    return true;
  }

  private set(params: ICellRendererParams<ResearchStudySummary>): void {
    const d = params.data;
    this.count.set(d?.runCount ?? 0);
    this.text.set(d ? runCountsText(d) : '');
  }
}
