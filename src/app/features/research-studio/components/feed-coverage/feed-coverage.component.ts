import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { readCoverage, sessionCompleteness } from '../../model/data-coverage';
import { pct } from '../../research-studio.logic';
import type { FeedCoverage } from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * One feed's coverage against its trading calendar (W3 `FeedCoverage`): closed, missing, stale and present-while-closed
 * slots counted apart, per session, with the longest missing intervals. Tables only (no chart to replace).
 */
@Component({
  selector: 'app-rs-feed-coverage',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe],
  template: `
    @let c = coverage();
    @let r = read();
    <div
      class="tbl-wrap rk-table-wrap"
      tabindex="0"
      role="region"
      [attr.aria-label]="'Feed coverage for ' + c.feed + ' ' + c.symbol + ' ' + c.timeframe"
    >
      <table class="tbl" data-testid="rs-feed-coverage">
        <caption>
          {{ c.feed }}
          ·
          {{ c.symbol }}
          {{ c.timeframe }}
          · calendar
          {{ c.calendar || '—' }}
          @if (r.completeness !== null) {
            · {{ pct(r.completeness) }} of open-market slots present
          }
        </caption>
        <thead>
          <tr>
            <th scope="col">Present</th>
            <th scope="col">Missing (open market)</th>
            <th scope="col">Stale</th>
            <th scope="col">Closed slots</th>
            <th scope="col">Present while closed</th>
            <th scope="col">Recorded spread</th>
            <th scope="col">Warm-up</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{{ c.present }}</td>
            <td [class.bad]="c.missingSlots > 0">{{ c.missingSlots }}</td>
            <td [class.warn]="c.staleBars > 0">{{ c.staleBars }}</td>
            <td>{{ c.closedSlots }}</td>
            <td [class.warn]="c.presentWhileClosed > 0">{{ c.presentWhileClosed }}</td>
            <td>{{ c.recordedSpreadBars }}</td>
            <td>{{ c.warmupBars }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    @if (r.notes.length) {
      <ul class="note">
        @for (n of r.notes; track n) {
          <li>{{ n }}</li>
        }
      </ul>
    }
    @if (c.publication) {
      <p class="note">Publication: {{ c.publication }}</p>
    }
    @if (c.sessions.length) {
      <div
        class="tbl-wrap rk-table-wrap"
        tabindex="0"
        role="region"
        [attr.aria-label]="'Sessions for ' + c.feed + ' ' + c.symbol + ' ' + c.timeframe"
      >
        <table class="tbl">
          <caption> By session </caption>
          <thead>
            <tr>
              <th scope="col">Session</th>
              <th scope="col">Expected</th>
              <th scope="col">Present</th>
              <th scope="col">Missing</th>
              <th scope="col">Stale</th>
              <th scope="col">Complete</th>
            </tr>
          </thead>
          <tbody>
            @for (s of c.sessions; track s.session) {
              <tr>
                <th scope="row">{{ s.session }}</th>
                <td>{{ s.expected }}</td>
                <td>{{ s.present }}</td>
                <td [class.bad]="s.missing > 0">{{ s.missing }}</td>
                <td [class.warn]="s.stale > 0">{{ s.stale }}</td>
                <td>{{ pct(sessionCompleteness(s)) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (c.longestMissing.length) {
      <details>
        <summary>Longest missing intervals ({{ c.longestMissing.length }})</summary>
        <div
          class="rk-table-wrap"
          tabindex="0"
          role="region"
          [attr.aria-label]="'Missing intervals for ' + c.feed + ' ' + c.symbol + ' ' + c.timeframe"
        >
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">From (UTC)</th>
                <th scope="col">To, exclusive (UTC)</th>
                <th scope="col">Slots</th>
              </tr>
            </thead>
            <tbody>
              @for (m of c.longestMissing; track m.fromUtc) {
                <tr>
                  <td>{{ m.fromUtc | rsUtc: 'd MMM y HH:mm' }}</td>
                  <td>{{ m.toExclusiveUtc | rsUtc: 'd MMM y HH:mm' }}</td>
                  <td>{{ m.slots }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    }
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class FeedCoverageComponent {
  readonly coverage = input.required<FeedCoverage>();
  readonly read = computed(() => readCoverage(this.coverage()));
  readonly pct = pct;
  readonly sessionCompleteness = sessionCompleteness;
}
