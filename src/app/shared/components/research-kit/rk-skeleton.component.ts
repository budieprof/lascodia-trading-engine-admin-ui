import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { SkeletonComponent } from '../ui/skeleton/skeleton.component';

/**
 * A first-paint placeholder in the SHAPE of what is coming (docs/design/research-ui-kit.md §9): `kpis` (a strip of
 * tiles), `facts` (a fact grid), `table` (a header and rows at the dense row height), `chart` (a plot area). Built from
 * `ui-skeleton`; announced once as a polite "Loading …" status so a screen reader is not read a row of blanks.
 */
@Component({
  selector: 'rk-skeleton',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkeletonComponent],
  template: `
    <div class="sk" role="status" aria-live="polite" [attr.data-testid]="'rk-skeleton-' + shape()">
      <span class="sr-only">{{ label() }}</span>
      @switch (shape()) {
        @case ('kpis') {
          <div class="kpis" aria-hidden="true">
            @for (i of slots(); track i) {
              <div class="tile">
                <ui-skeleton width="55%" height="9px" borderRadius="4px" />
                <ui-skeleton width="75%" height="18px" borderRadius="5px" />
              </div>
            }
          </div>
        }
        @case ('facts') {
          <div class="facts" aria-hidden="true">
            @for (i of slots(); track i) {
              <div>
                <ui-skeleton width="40%" height="9px" borderRadius="4px" />
                <ui-skeleton width="80%" height="13px" borderRadius="4px" />
              </div>
            }
          </div>
        }
        @case ('chart') {
          <div aria-hidden="true">
            <ui-skeleton width="30%" height="11px" borderRadius="4px" />
            <ui-skeleton width="100%" [height]="height()" borderRadius="8px" />
          </div>
        }
        @default {
          <div class="rows" aria-hidden="true">
            <ui-skeleton width="100%" height="26px" borderRadius="6px" />
            @for (i of slots(); track i) {
              <ui-skeleton
                [width]="i % 3 === 2 ? '82%' : '100%'"
                height="18px"
                borderRadius="4px"
              />
            }
          </div>
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .sk > div {
        display: grid;
        gap: 8px;
      }
      .kpis {
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 138px), 1fr));
      }
      .tile {
        display: grid;
        gap: 8px;
        padding: 10px 12px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 10px;
      }
      .facts {
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
        gap: 12px 16px;
      }
      .facts > div {
        display: grid;
        gap: 5px;
      }
      .rows {
        gap: 9px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
    `,
  ],
})
export class RkSkeletonComponent {
  readonly shape = input<'kpis' | 'facts' | 'table' | 'chart'>('table');
  /** Tiles, facts or rows to draw. */
  readonly count = input(6);
  readonly height = input('180px');
  readonly label = input('Loading…');
  readonly slots = computed(() => Array.from({ length: this.count() }, (_, i) => i));
}
