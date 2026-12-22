import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { eligibilityOf } from '../../model/dossier-logic';

/** A rehabilitation's eligibility checks: every check the engine decided on, passed or failed (a refusal records them too). */
@Component({
  selector: 'app-sd-eligibility',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Eligibility checks">
        <table class="tbl" data-testid="sd-eligibility">
          <caption class="sr-only">
            Eligibility checks of the proposal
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
                <th scope="row">
                  {{ c.question }} <span class="small muted">({{ c.id }})</span>
                </th>
                <td>
                  <span class="pill" [class.tone-ok]="c.passed" [class.tone-bad]="!c.passed">{{
                    c.passed ? 'passed' : 'failed'
                  }}</span>
                </td>
                <td class="small">{{ c.detail || '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <p class="small muted">No eligibility check recorded.</p>
    }
  `,
})
export class SdEligibilityComponent {
  readonly eligibility = input<unknown>(null);
  readonly rows = computed(() => eligibilityOf(this.eligibility()));
}
