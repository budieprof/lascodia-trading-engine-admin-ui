import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  admissionRows,
  attemptUsageNote,
  estimateVerdict,
  resourceRows,
} from '../../model/models-logic';
import type { ResearchStudyRun } from '../../research-studio.types';

/**
 * A run's execution record (W10 admission + W11a/c): the admission estimate stored at submission, the resources the
 * finished run actually used (queue wait, wall/CPU, peak memory, actual ÷ estimate, slot, worker, trace id), its
 * fine-grained state and every attempt (claim cause, worker, the first time each state was reached, outcome). Read
 * from the run DTO itself — nothing is fetched.
 */
@Component({
  selector: 'app-rs-run-resources',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    @if (run(); as r) {
      <p class="small" data-testid="rs-run-state">
        State <strong>{{ r.state || r.stage || r.status }}</strong> · {{ verdict() }}
      </p>
      @if (attemptNote(); as note) {
        <p class="small" data-testid="rs-run-attempt-usage">{{ note }}</p>
      }
      <div class="charts2">
        <table class="tbl" data-testid="rs-run-admission">
          <caption>
            Admission estimate (at submission)
          </caption>
          <tbody>
            @for (row of admission(); track row.label) {
              <tr>
                <th scope="row">{{ row.label }}</th>
                <td>{{ row.value }}</td>
              </tr>
            } @empty {
              <tr>
                <td colspan="2" class="muted">No admission estimate recorded.</td>
              </tr>
            }
          </tbody>
        </table>
        <table class="tbl" data-testid="rs-run-resources">
          <caption>
            Resources used
          </caption>
          <tbody>
            @for (row of resources(); track row.label) {
              <tr>
                <th scope="row">{{ row.label }}</th>
                <td>
                  @if (row.label === 'Trace id') {
                    <code>{{ row.value }}</code>
                  } @else {
                    {{ row.value }}
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="2" class="muted">
                  {{
                    r.status === 'Queued' || r.status === 'Running'
                      ? 'Recorded when the run finishes.'
                      : 'No resource use recorded.'
                  }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (r.attempts?.length) {
        <div class="scroll">
          <table class="tbl" data-testid="rs-run-attempts">
            <caption>
              Attempts (each claim of the run)
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Cause</th>
                <th scope="col">Worker</th>
                <th scope="col">Claimed</th>
                <th scope="col">Fitting</th>
                <th scope="col">Publishing</th>
                <th scope="col">Ended</th>
                <th scope="col">Heartbeats</th>
                <th scope="col">Fits (executed / reused)</th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              @for (a of r.attempts; track a.attempt) {
                <tr>
                  <th scope="row">{{ a.attempt }}</th>
                  <td>{{ a.cause }}</td>
                  <td>{{ a.workerId }}</td>
                  <td>{{ a.claimedAtUtc | date: 'd MMM HH:mm:ss' : 'UTC' }}</td>
                  <td>{{ a.fittingAtUtc ? (a.fittingAtUtc | date: 'HH:mm:ss' : 'UTC') : '—' }}</td>
                  <td>
                    {{ a.publishingAtUtc ? (a.publishingAtUtc | date: 'HH:mm:ss' : 'UTC') : '—' }}
                  </td>
                  <td>
                    {{ a.endedAtUtc ? (a.endedAtUtc | date: 'd MMM HH:mm:ss' : 'UTC') : 'running' }}
                  </td>
                  <td>{{ a.heartbeats }}</td>
                  <td>{{ a.fitsExecuted ?? '—' }} / {{ a.fitsReused ?? '—' }}</td>
                  <td>
                    {{ a.outcome || a.state }}
                    @if (a.errorCode) {
                      <span class="muted small"> — {{ a.errorCode }}: {{ a.errorMessage }}</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class RunResourcesComponent {
  readonly run = input<ResearchStudyRun | null>(null);
  readonly admission = computed(() => admissionRows(this.run()?.admission));
  readonly resources = computed(() => resourceRows(this.run()?.resourceUsage));
  readonly attemptNote = computed(() => attemptUsageNote(this.run()?.listSummary));
  readonly verdict = computed(() =>
    estimateVerdict(
      this.run()?.admission,
      this.run()?.resourceUsage,
      this.run()?.state ?? this.run()?.listSummary?.state,
    ),
  );
}
