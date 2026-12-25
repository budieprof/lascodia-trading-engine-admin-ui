import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { RkChipComponent } from '@shared/components/research-kit';

import { eligibilityOf, eligibilityState } from '../../model/dossier-logic';

/**
 * A rehabilitation's eligibility checks: every check the engine decided on, passed (ok ●) or failed (bad ■) — a refusal
 * records them too. `failedFirst` puts the failed checks on top (a refusal's answer); otherwise the engine's order.
 */
@Component({
  selector: 'app-sd-eligibility',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkChipComponent],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .cid {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        font-weight: 400;
        color: var(--text-secondary);
      }
      .none {
        margin: 0;
        font-size: 12.5px;
        font-style: italic;
        color: var(--text-tertiary);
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
  template: `
    @if (rows().length) {
      <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Eligibility checks table">
        <table class="rk-table" data-testid="sd-eligibility">
          <caption class="sr-only">
            Eligibility checks of the proposal: {{ passedCount() }} of {{ rows().length }} passed
          </caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Result</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            @for (c of rows(); track c.id) {
              <tr [attr.data-testid]="'sd-elig-' + c.id">
                <th scope="row"
                  >{{ c.question }} <span class="cid">({{ c.id }})</span></th
                >
                <td><rk-chip [state]="result(c.passed)" size="sm" /></td>
                <td>{{ c.detail || '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="none">No eligibility check recorded.</p>
    }
  `,
})
export class SdEligibilityComponent {
  readonly eligibility = input<unknown>(null);
  readonly failedFirst = input(false);
  readonly result = eligibilityState;
  readonly rows = computed(() => {
    const r = eligibilityOf(this.eligibility());
    return this.failedFirst() ? [...r.filter((c) => !c.passed), ...r.filter((c) => c.passed)] : r;
  });
  readonly passedCount = computed(() => this.rows().filter((c) => c.passed).length);
}
