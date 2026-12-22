import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { RkSkeletonComponent, RkStateComponent } from '@shared/components/research-kit';

interface PanelLike {
  readonly status: string;
  readonly message: string | null;
}

/**
 * The SX-4 panel states on the research kit (docs/design/research-ui-kit.md §9), keeping the `rs-panel-*` test ids:
 *  - loading   → `rk-skeleton` in the shape of what comes (first paint);
 *  - notFound  → HIDDEN: dashed ⊘ "hidden from you or does not exist", no Retry (a `-14` is the same for a record you
 *                may not see and one that does not exist — never the red error box);
 *  - forbidden → no permission, naming the key (`smx.read` by default);
 *  - empty / disabled / error → `rk-state` (disabled and error keep Retry).
 */
@Component({
  selector: 'app-sd-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkStateComponent, RkSkeletonComponent],
  template: `
    @switch (status()) {
      @case ('loading') {
        <div data-testid="rs-panel-loading">
          <rk-skeleton [shape]="skeleton()" [count]="skeletonCount()" [label]="loadingLabel()" />
        </div>
      }
      @case ('notFound') {
        <div data-testid="rs-panel-notFound">
          <rk-state
            status="hidden"
            title="Not found, or not visible to you"
            [message]="state()?.message ?? 'Hidden from you or does not exist.'"
          />
        </div>
      }
      @case ('forbidden') {
        <div data-testid="rs-panel-forbidden">
          <rk-state
            status="noPermission"
            [permission]="permission()"
            [why]="why()"
            [message]="state()?.message ?? null"
          />
        </div>
      }
      @case ('empty') {
        <rk-state status="empty" [title]="emptyTitle()" [emptyText]="emptyText()" />
      }
      @case (null) {}
      @default {
        <rk-state [panel]="state()" (retry)="retry.emit()" />
      }
    }
  `,
})
export class SdStateComponent {
  readonly state = input<PanelLike | null>(null);
  readonly emptyTitle = input<string | null>(null);
  readonly emptyText = input<string | null>(null);
  readonly permission = input('smx.read');
  readonly why = input('it lets you read strategy intelligence records');
  readonly skeleton = input<'kpis' | 'facts' | 'table' | 'chart'>('table');
  readonly skeletonCount = input(6);
  readonly loadingLabel = input('Loading…');
  readonly retry = output<void>();

  /** null for idle / ready: nothing is rendered. */
  readonly status = computed(() => {
    const s = this.state()?.status ?? null;
    return s === 'idle' || s === 'ready' ? null : s;
  });
}
