import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import {
  RkSkeletonComponent,
  RkStateComponent,
  utcStamp,
} from '@shared/components/research-kit';
import type { PanelState } from '@features/research-studio/model/panel-state';

/**
 * The discovery area's states on the research kit (docs/design/research-ui-kit.md §9), one place for every page:
 *  - first paint → `rk-skeleton` in the shape of what comes;
 *  - `-14` / 404 → hidden ("Hidden from you or does not exist", dashed ⊘, no Retry — the engine answers the same for a
 *    missing and a withheld record, on purpose);
 *  - forbidden → names `smx.read`;
 *  - switched off (`-503`) and real errors → the engine's words + Retry;
 *  - empty → who fills it and when;
 *  - a QUIET refresh that failed (`stale`) keeps the rows on screen and shows a "could not refresh" bar instead.
 * Renders nothing while the panel is ready.
 */
@Component({
  selector: 'dq-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkSkeletonComponent, RkStateComponent],
  template: `
    @switch (status()) {
      @case ('loading') {
        @if (skeleton(); as sh) {
          <rk-skeleton [shape]="sh" [count]="count()" [label]="'Loading ' + what() + '…'" />
        } @else {
          <rk-state status="loading" [title]="'Loading ' + what() + '…'" />
        }
      }
      @case ('notFound') {
        <rk-state status="hidden" [message]="state().message" />
      }
      @case ('forbidden') {
        <rk-state
          status="forbidden"
          permission="smx.read"
          [why]="'it lets you read the discovery queues'"
          [message]="state().message"
        />
      }
      @case ('empty') {
        <rk-state status="empty" [emptyText]="emptyText()" />
      }
      @case ('error') {
        <rk-state status="error" [message]="state().message" (retry)="retry.emit()" />
      }
      @case ('disabled') {
        <rk-state status="disabled" [message]="state().message" (retry)="retry.emit()" />
      }
    }
    @if (stale() && status() !== 'loading') {
      <div class="stale" role="status" data-testid="dq-stale">
        <span
          ><strong>Could not refresh.</strong> {{ stale() }} Showing what was read{{
            readAt() ? ' at ' + stamp(readAt()) : ''
          }}.</span
        >
        <button type="button" class="btn btn-sm" (click)="retry.emit()">Retry</button>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      :host:empty {
        display: none;
      }
      .stale {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        margin: 0 0 8px;
        padding: 6px 12px;
        font-size: 12.5px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-left: 3px solid var(--rk-tone-warn, var(--warning));
        border-radius: 8px;
        background: color-mix(in srgb, var(--rk-tone-warn, var(--warning)) 7%, transparent);
      }
    `,
  ],
})
export class DqStateComponent {
  readonly state = input.required<PanelState<unknown>>();
  readonly emptyText = input<string | null>(null);
  readonly skeleton = input<'table' | 'facts' | 'kpis' | 'chart' | null>('table');
  readonly count = input(6);
  /** What is loading ("the admissions"). */
  readonly what = input('the discovery records');
  /** A quiet refresh failed: the engine's words (the rows on screen stay). */
  readonly stale = input<string | null>(null);
  readonly readAt = input<string | null>(null);
  readonly retry = output<void>();
  readonly status = computed(() => this.state().status);
  readonly stamp = utcStamp;
}
