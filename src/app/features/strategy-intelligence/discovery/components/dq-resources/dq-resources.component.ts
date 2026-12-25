import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { DiscoveryResource } from '../../types/discovery.types';
import {
  RESOURCES,
  resourceFigure,
  resourceSentence,
  resourceUnit,
  resourceValue,
} from '../../model/discovery-view';

/**
 * The area's ONE resource renderer for a single amount (a reservation, a charge, what an outcome spent): four labelled
 * tiles — compute / tokens / trials / buckets — each a tabular figure with its unit; whole counts have no decimals.
 * The full sentence is kept for screen readers. Tables use the same `RESOURCES` order as four `.num` columns.
 */
@Component({
  selector: 'dq-resources',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="res" [attr.aria-label]="label() + ': ' + sentence()" [attr.data-testid]="testId()">
      @for (c of cells(); track c.key) {
        <div
          class="cell"
          [attr.data-testid]="testId() ? testId() + '-' + c.key : null"
          [attr.title]="c.hint"
        >
          <dt>{{ c.label }}</dt>
          <dd>
            <span class="fig">{{ c.figure }}</span><span class="unit">{{
              c.unit ? ' ' + c.unit : ''
            }}</span>
          </dd>
        </div>
      }
    </dl>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .res {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
        gap: 8px;
        margin: 0;
      }
      .cell {
        padding: 6px 10px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        min-width: 0;
      }
      dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      dd {
        margin: 2px 0 0;
        font-variant-numeric: tabular-nums;
      }
      .fig {
        font-size: 16px;
        font-weight: 600;
        color: var(--text-primary);
      }
      .unit {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
    `,
  ],
})
export class DqResourcesComponent {
  readonly r = input.required<DiscoveryResource | null>();
  readonly label = input('Amount');
  readonly testId = input<string | null>(null);
  readonly sentence = computed(() => resourceSentence(this.r()));
  readonly cells = computed(() =>
    RESOURCES.map((d) => ({
      key: d.key,
      label: d.label,
      hint: d.hint,
      figure: resourceFigure(d.key, resourceValue(this.r(), d.key)),
      unit: resourceUnit(d.key, resourceValue(this.r(), d.key)),
    })),
  );
}
