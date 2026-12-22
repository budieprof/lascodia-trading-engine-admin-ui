import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { FeedCoverageComponent } from '../feed-coverage/feed-coverage.component';
import { contextProblems, inputsVerdict, missingFeeds } from '../../model/preview-inputs';
import type { StreamInputsReport } from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * The preview's data readings (roadmap S1): the primary feed's coverage — missing open-market slots and the LONGEST missing
 * intervals by date —, each declared context feed's alignment and coverage, and the side inputs. This is where a missing
 * feed is diagnosed, before any run.
 */
@Component({
  selector: 'app-rs-preview-inputs',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FeedCoverageComponent, StudioUtcPipe],
  template: `
    @let inp = inputs();
    @if (verdict(); as v) {
      <p [class]="'verdict verdict--' + v.tone" role="status" data-testid="rs-pi-verdict">
        {{ v.text }}
      </p>
    }
    @for (m of missing(); track m.feed + m.label) {
      <div
        class="tbl-wrap"
        tabindex="0"
        role="region"
        [attr.aria-label]="'Longest missing intervals of ' + m.label"
        [attr.data-testid]="'rs-pi-missing-' + m.feed"
      >
        <table class="tbl">
          <caption>
            {{
              m.label
            }}
            ·
            {{
              m.feed
            }}
            —
            {{
              m.missingSlots
            }}
            missing open-market slot(s), longest first
          </caption>
          <thead>
            <tr>
              <th scope="col">From (UTC)</th>
              <th scope="col">To (UTC, exclusive)</th>
              <th scope="col">Slots</th>
            </tr>
          </thead>
          <tbody>
            @for (g of m.longest; track g.fromUtc) {
              <tr>
                <td>{{ g.fromUtc | rsUtc: 'd MMM y, HH:mm' }}</td>
                <td>{{ g.toExclusiveUtc | rsUtc: 'd MMM y, HH:mm' }}</td>
                <td>{{ g.slots }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    <details data-testid="rs-pi-details">
      <summary>Coverage of {{ inp.symbol }} and its context feeds</summary>
      <app-rs-feed-coverage [coverage]="inp.coverage" />
      @for (cc of inp.contextCoverage; track cc.feed + cc.symbol + cc.timeframe) {
        <app-rs-feed-coverage [coverage]="cc" />
      }
    </details>
    @if (inp.context.length) {
      <div
        class="tbl-wrap"
        tabindex="0"
        role="region"
        aria-label="Context feed alignment"
        data-testid="rs-pi-context"
      >
        <table class="tbl">
          <caption>
            Context feed alignment over the preview's decisions
          </caption>
          <thead>
            <tr>
              <th scope="col">Series</th>
              <th scope="col">Decisions</th>
              <th scope="col">Fresh</th>
              <th scope="col">Fallback</th>
              <th scope="col">Stale (excluded)</th>
              <th scope="col">No bar yet</th>
              <th scope="col">Max age (min)</th>
            </tr>
          </thead>
          <tbody>
            @for (x of inp.context; track x.id) {
              <tr [class.warn]="flagged().includes(x)">
                <th scope="row">
                  {{ x.id }} <span class="small muted">{{ x.symbol }} {{ x.timeframe }}</span>
                </th>
                <td>{{ x.decisions }}</td>
                <td>{{ x.fresh }}</td>
                <td>{{ x.fallback }}{{ x.fallbackReason ? ' — ' + x.fallbackReason : '' }}</td>
                <td>{{ x.stale }}</td>
                <td>{{ x.noBarYet }}</td>
                <td>{{ x.maxAgeMinutes.toFixed(0) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @for (j of inp.sideInputs; track j.id) {
      <p class="small" [attr.data-testid]="'rs-pi-side-' + j.id">
        <code>{{ j.id }}</code>: {{ j.values }} values over {{ j.decisions }} decisions ·
        {{ j.noFactYet }} no fact yet · {{ j.stale }} stale · {{ j.ambiguous }} ambiguous
      </p>
    }
  `,
  styleUrls: ['../../styles/rs-ops.scss'],
  styles: [
    `
      .verdict {
        font-weight: 600;
        margin: 0.25rem 0;
      }
      .verdict--bad {
        color: var(--bad, #b3261e);
      }
      .verdict--warn {
        color: var(--warn, #8a5a00);
      }
      .verdict--ok {
        color: var(--ok, #1b7f3b);
      }
      tr.warn {
        background: var(--warn-bg, rgba(255, 191, 0, 0.12));
      }
    `,
  ],
})
export class PreviewInputsComponent {
  readonly inputs = input.required<StreamInputsReport>();
  readonly verdict = computed(() => inputsVerdict(this.inputs()));
  readonly missing = computed(() => missingFeeds(this.inputs()));
  readonly flagged = computed(() => contextProblems(this.inputs().context));
}
