import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  num,
  signed,
  utcStamp,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import { forecastVerdict } from '../../model/sd-logic';
import { SdCampaignContext } from '../../services/sd-campaign-context';
import type { ForecastValue } from '../../types/sd.types';

/**
 * Forecast (vision §3.5 "Follow the forecast", PI-5 Observe): what the selected strategy was expected to do, registered
 * BEFORE the window; what happened at the promised horizon; whether later evidence changed the conclusion — and the
 * outcome of leaving things alone (the unchanged alternative registered beside it). Discrepancies are attributed to
 * data, signal, fill, sizing or portfolio; missing events make it indeterminate, never a guess.
 */
@Component({
  selector: 'app-sd-forecast',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
  ],
  styleUrls: [
    '../../../styles/rs-ops.scss',
    '../../../intelligence/styles/ri.scss',
    '../../styles/sd.scss',
  ],
  template: `
    @if (!rep() || rep()!.status === 'loading') {
      <rk-skeleton shape="facts" [count]="4" label="Loading the forecast…" />
    } @else if (rep()!.data; as r) {
      @if (r.forecast; as f) {
        @let v = verdict()!;
        <rk-section
          title="At the horizon"
          [tone]="v.state.tone === 'warn' ? 'warn' : null"
          testId="sd-forecast-verdict"
        >
          <div class="chips"><rk-chip [state]="v.state" /></div>
          <p class="big" style="margin-top: 6px">{{ v.sentence }}</p>
          <p class="side">
            Registered {{ stamp(f.registeredAtUtc) }} · horizon {{ stamp(f.horizonUtc) }}
            @if (f.strategyId) {
              · <a [routerLink]="['/strategies', f.strategyId]">strategy #{{ f.strategyId }}</a>
            }
          </p>
        </rk-section>

        <div
          class="rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Forecast against outcome table"
        >
          <table class="rk-table" data-testid="sd-forecast-table">
            <caption>
              Expected against what happened — the selected strategy and leaving things alone
            </caption>
            <thead>
              <tr>
                <th scope="col">Path</th>
                <th scope="col">Metric</th>
                <th scope="col" class="num">Expected</th>
                <th scope="col" class="num">Expected range</th>
                <th scope="col" class="num">At the horizon</th>
              </tr>
            </thead>
            <tbody>
              <tr data-testid="sd-forecast-selected">
                <th scope="row">Selected strategy</th>
                <td>{{ f.expected.metric }}</td>
                <td class="num">{{ val(f.expected) }}</td>
                <td class="num">{{ range(f.expected) }}</td>
                <td class="num">{{ f.actual ? val(f.actual) : 'not yet' }}</td>
              </tr>
              <tr data-testid="sd-forecast-unchanged">
                <th scope="row">
                  Leave things alone
                  <div class="cell-sub">{{ f.unchangedAlternative.description }}</div>
                </th>
                <td>{{ f.unchangedAlternative.expected.metric }}</td>
                <td class="num">{{ val(f.unchangedAlternative.expected) }}</td>
                <td class="num">{{ range(f.unchangedAlternative.expected) }}</td>
                <td class="num">
                  {{
                    f.unchangedAlternative.actual ? val(f.unchangedAlternative.actual) : 'not yet'
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        @if (v.versusUnchanged !== null) {
          <p class="side" data-testid="sd-forecast-diff">
            Selected minus leaving things alone: {{ sgn(v.versusUnchanged) }} {{ f.expected.unit }}
          </p>
        }

        <div class="pair" style="margin-top: 12px">
          <rk-section title="Where the difference came from" testId="sd-forecast-attribution">
            <ul class="list">
              @for (a of f.attribution; track $index) {
                <li>
                  <strong>{{ a.cause }}</strong> — {{ a.detail }}
                </li>
              } @empty {
                <li class="muted">
                  {{
                    f.status === 'Matured'
                      ? 'No discrepancy was attributed.'
                      : 'Attributed once the outcome is in.'
                  }}
                </li>
              }
            </ul>
          </rk-section>
          <rk-section title="Later evidence" testId="sd-forecast-later">
            <rk-timeline [items]="later()" emptyText="No later evidence yet." />
          </rk-section>
        </div>
      } @else {
        <rk-state
          status="empty"
          emptyText="No forecast: one is registered at handoff, before the observation window, with the unchanged alternative beside it."
        />
      }
    } @else {
      <rk-state [panel]="rep()!" (retry)="c.loadReport(true)" />
    }
  `,
})
export class SdForecastTabComponent implements OnInit {
  readonly c = inject(SdCampaignContext);
  readonly rep = this.c.report;
  readonly verdict = computed(() => {
    const f = this.rep()?.data?.forecast;
    return f ? forecastVerdict(f, Date.now()) : null;
  });
  readonly later = computed<RkTimelineItem[]>(() =>
    (this.rep()?.data?.forecast?.laterEvidence ?? []).map((e, i): RkTimelineItem => ({
      id: i,
      at: e.atUtc,
      title: e.summary,
      kind: 'Evidence',
      state: e.changedConclusion
        ? { tone: 'warn', label: 'Changed the conclusion' }
        : { tone: 'neutral', label: 'Conclusion unchanged' },
    })),
  );

  ngOnInit(): void {
    this.c.loadReport();
  }

  val(v: ForecastValue): string {
    return v.value === null ? 'unknown' : `${num(v.value, 2)} ${v.unit}`;
  }
  range(v: ForecastValue): string {
    return v.low === null || v.high === null
      ? 'not sent'
      : `${num(v.low, 2)} – ${num(v.high, 2)} ${v.unit}`;
  }
  sgn(v: number): string {
    return signed(v, '', 2);
  }
  stamp(s: string): string {
    return utcStamp(s);
  }
}
