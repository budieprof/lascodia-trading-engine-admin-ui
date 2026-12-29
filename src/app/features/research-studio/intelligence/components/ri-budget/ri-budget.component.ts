import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { budgetRows } from '../../model/ri-logic';
import type { ResearchBudget } from '../../types/ri.types';

/** A mandate's budgets: spent (+ reserved) against the budget and what is left, per dimension, as meters with text. */
@Component({
  selector: 'app-ri-budget',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="tbl-wrap rk-table-wrap" tabindex="0" role="region" aria-label="Mandate budgets">
      <table class="tbl" data-testid="ri-budget">
        <caption class="sr-only"> Budgets: spent versus remaining </caption>
        <thead>
          <tr>
            <th scope="col">Budget</th>
            <th scope="col">Used</th>
            <th scope="col">Spent vs remaining</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.key) {
            <tr [attr.data-testid]="'ri-budget-' + r.key">
              <th scope="row">{{ r.label }}</th>
              <td>
                @if (r.used !== null) {
                  <meter
                    min="0"
                    max="1"
                    low="0.8"
                    high="0.99"
                    optimum="0"
                    [value]="r.used > 1 ? 1 : r.used"
                    [attr.aria-label]="r.label + ' used ' + pct(r.used)"
                  ></meter>
                  <span [class]="'tone-' + r.tone"> {{ pct(r.used) }}</span>
                } @else {
                  <span class="muted">—</span>
                }
              </td>
              <td class="small">{{ r.text }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class RiBudgetComponent {
  readonly budget = input.required<ResearchBudget>();
  readonly spent = input.required<ResearchBudget>();
  readonly reserved = input<ResearchBudget>({
    computeSeconds: 0,
    llmTokens: 0,
    trials: 0,
    exposureBuckets: 0,
  });
  readonly rows = computed(() =>
    budgetRows({ budget: this.budget(), spent: this.spent(), reserved: this.reserved() }),
  );
  pct(v: number): string {
    return `${Math.round(v * 100)} %`;
  }
}
