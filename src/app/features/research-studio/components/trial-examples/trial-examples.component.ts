import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';

import type { ResearchStudyTrial } from '../../research-studio.types';
import { trialExampleRows } from '../../model/study-graph';

/**
 * A model's training examples (plan §1 "Selecting a model opens its training examples, split plan and evaluation"):
 * per fold, the windows its fit / calibration / test rows came from, how many rows each partition held and what was
 * excluded (purge, embargo, unlabelled), from the trial's stored fold results. The rows themselves (feature values of
 * the FIT partition) are served only by the custom-trainer training-data route — `studio.import` and the data rights —
 * so the link to them is offered only when the person holds that key.
 */
@Component({
  selector: 'app-rs-trial-examples',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    <section
      class="mt"
      aria-labelledby="rs-examples-title"
      data-testid="rs-trial-examples"
      id="rs-trial-examples"
      tabindex="-1"
    >
      <h4 id="rs-examples-title">Training examples of {{ trial().key }}</h4>
      @if (rows().length) {
        <table class="tbl">
          <caption class="small">
            Rows each fold's model was fitted on, calibrated on and tested on (out-of-sample). Purge
            and embargo drop rows whose label horizon overlaps a boundary.
          </caption>
          <thead>
            <tr>
              <th scope="col">Fold</th>
              <th scope="col">Fit window</th>
              <th scope="col">Fit rows</th>
              <th scope="col">Calibration window</th>
              <th scope="col">Calibration rows</th>
              <th scope="col">Test window</th>
              <th scope="col">Test rows</th>
              <th scope="col">Excluded</th>
              <th scope="col">Training event rate</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.fold) {
              <tr>
                <th scope="row">{{ r.fold }}</th>
                <td>
                  {{ r.fitFrom | date: 'd MMM y' : 'UTC' }} →
                  {{ r.fitTo | date: 'd MMM y' : 'UTC' }}
                </td>
                <td>{{ r.fitRows }}</td>
                <td>
                  {{ r.calFrom | date: 'd MMM y' : 'UTC' }} →
                  {{ r.calTo | date: 'd MMM y' : 'UTC' }}
                </td>
                <td>{{ r.calibrationRows }}</td>
                <td>
                  {{ r.testFrom | date: 'd MMM y' : 'UTC' }} →
                  {{ r.testTo | date: 'd MMM y' : 'UTC' }}
                </td>
                <td>{{ r.testRows }}</td>
                <td>{{ r.excluded }}</td>
                <td>{{ r.eventRate }}</td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted small" role="status">
          This trial stores no fold results (an ensemble blend or a legacy trial).
        </p>
      }
      <p class="small">
        @if (canImport()) {
          The FIT rows themselves (feature values and labels, per fold) are served for custom
          trainers:
          <button
            type="button"
            class="link"
            (click)="openTrainingData.emit()"
            data-testid="rs-examples-rows"
          >
            prepare them in Notebooks
          </button>
          (a data-access event; needs the row-level and input export rights).
        } @else {
          The fit rows themselves are served only with <code>studio.import</code> (custom trainers).
        }
      </p>
    </section>
  `,
  styles: [
    `
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
      }
      .tbl th,
      .tbl td {
        border-bottom: 1px solid var(--border);
        padding: 2px 4px;
        text-align: left;
      }
      .link {
        background: none;
        border: none;
        color: var(--accent, #0071e3);
        cursor: pointer;
        padding: 0;
        font: inherit;
        text-decoration: underline;
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: 0.8rem;
      }
      .mt {
        margin-top: 10px;
      }
      section:focus-visible {
        outline: 2px solid var(--accent, #0071e3);
      }
    `,
  ],
})
export class TrialExamplesComponent {
  readonly trial = input.required<ResearchStudyTrial>();
  readonly canImport = input(false);
  readonly openTrainingData = output<void>();

  readonly rows = computed(() => trialExampleRows(this.trial()));
}
