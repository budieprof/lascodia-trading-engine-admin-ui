import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  admissionsHeadline,
  contentOf,
  monthKey,
  pctText,
  resourceText,
} from '../../model/discovery-logic';
import type { DiscoveryReport } from '../../types/discovery.types';

/**
 * One monthly discovery report (FR-X06), every section as the engine wrote it: admissions first — ZERO admissions is a
 * valid outcome and said so —, per queue (allotted / charged / reserved / headroom, admitted / refused / would-refuse,
 * outcomes by kind, searches, refused attempts, deferred for budget, whether more spending would help and why), ruled
 * out, uncertainty (with the smallest next observation), refused revisits, reopens, preserved information and the data
 * limits. Deterministic text; no model.
 */
@Component({
  selector: 'app-discovery-report-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let r = report();
    <p class="small" data-testid="dq-rep-meta">
      {{ month(r.report.periodStartUtc) }} · version {{ r.report.version
      }}{{ r.stored ? '' : ' — month to date, built now and NOT stored' }} ·
      {{ r.report.mode }} mode · policy v{{ r.report.policyVersion }} · generated
      {{ utc(r.report.generatedAtUtc) }} by {{ r.report.generatedBy }} · digest
      <code>{{ r.contentDigest.slice(0, 12) }}</code>
    </p>
    @if (c(); as c) {
      <p class="notice notice--ok" role="status" data-testid="dq-rep-admissions">
        <span
          ><strong>{{ headline() }}</strong></span
        >
      </p>
      @if (c.admittedStrategies.length) {
        <ul class="small">
          @for (a of c.admittedStrategies; track a.handoffId) {
            <li>
              <a [routerLink]="['/strategies', a.strategyId]">strategy #{{ a.strategyId }}</a> ({{
                a.queue
              }}, handoff #{{ a.handoffId }}) ·
              {{ utc(a.atUtc) }}
            </li>
          }
        </ul>
      }
      <p class="small" data-testid="dq-rep-summary">{{ c.summary }}</p>

      <h3>Per queue</h3>
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Per-queue section">
        <table class="tbl" data-testid="dq-rep-queues">
          <caption class="sr-only">
            Per queue: budget, admissions, outcomes and spending advice
          </caption>
          <thead>
            <tr>
              <th scope="col">Queue</th>
              <th scope="col">Budget</th>
              <th scope="col">Admitted / refused / would refuse</th>
              <th scope="col">Outcomes</th>
              <th scope="col">Searches</th>
              <th scope="col">More spending?</th>
            </tr>
          </thead>
          <tbody>
            @for (q of c.queues; track q.queue) {
              <tr [attr.data-testid]="'dq-rep-queue-' + q.queue">
                <th scope="row">
                  {{ q.queue }} <span class="small muted">{{ pct(q.share) }}</span>
                </th>
                <td class="small">
                  allotted {{ res(q.allotted) }}<br />charged {{ res(q.charged) }}<br />reserved
                  {{ res(q.openReserved) }}<br />headroom {{ res(q.headroom) }} · compute used
                  {{ pct(q.computeUtilisation) }}
                </td>
                <td>
                  {{ q.admitted }} / {{ q.refused }} / {{ q.wouldRefuse }} · {{ q.ended }} ended,
                  {{ q.open }} open
                </td>
                <td class="small">
                  @for (o of entries(q.outcomes); track o[0]) {
                    {{ o[0] }} {{ o[1] }}{{ $last ? '' : ' · ' }}
                  } @empty {
                    none
                  }
                </td>
                <td class="small">
                  {{ q.searches }} searches · {{ q.refusedAttempts }} refused attempts ·
                  {{ q.freshnessReportOnlyCharges }} report-only ·
                  {{ q.deferredForBudget }} deferred for budget
                </td>
                <td class="small">
                  <strong>{{ q.wouldHelp ? 'would help' : 'would not help' }}</strong>
                  <ul>
                    @for (s of q.spendingReasons; track $index) {
                      <li>{{ s }}</li>
                    }
                  </ul>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="small" data-testid="dq-rep-spending">
        Further spending {{ c.furtherSpendingWouldHelp ? 'would help' : 'would not help' }}:
        {{ c.furtherSpending }}
      </p>

      <h3>Ruled out ({{ c.ruledOutCount }})</h3>
      <ul class="small" data-testid="dq-rep-ruled-out">
        @for (x of c.ruledOut; track x.investigationId) {
          <li>
            <a [routerLink]="['/research-studio/intelligence/investigations', x.investigationId]"
              >#{{ x.investigationId }}</a
            >
            {{ x.title }} ({{ x.queue }}) — {{ x.statement ?? 'no statement'
            }}{{ x.reopenCondition ? ' · reopen if ' + x.reopenCondition : '' }} ·
            {{ x.variantsRun }} variant(s)
          </li>
        } @empty {
          <li class="muted">Nothing ruled out this month.</li>
        }
      </ul>

      <h3>Uncertainty ({{ c.uncertainCount }})</h3>
      <ul class="small" data-testid="dq-rep-uncertainty">
        @for (x of c.uncertainty; track x.investigationId) {
          <li>
            <a [routerLink]="['/research-studio/intelligence/investigations', x.investigationId]"
              >#{{ x.investigationId }}</a
            >
            ({{ x.queue }}) — {{ x.why }}
            @if (x.smallestNextObservation) {
              · smallest next observation: {{ x.smallestNextObservation }}
            }
            · {{ x.instrument ?? '' }} fresh history
            {{ x.freshHistoryRemains ? 'remains' : 'spent' }}
          </li>
        } @empty {
          <li class="muted">No inconclusive result this month.</li>
        }
      </ul>

      <h3>Refused revisits ({{ c.refusedRevisitCount }})</h3>
      <ul class="small" data-testid="dq-rep-refused">
        @for (x of c.refusedRevisits; track x.admissionId) {
          <li>
            <a [routerLink]="['/strategy-intelligence/discovery/admissions', x.admissionId]"
              >admission #{{ x.admissionId }}</a
            >
            {{ x.title }} — {{ x.reason }} ({{ x.enforced ? 'refused' : 'would refuse' }},
            {{ utc(x.atUtc) }})
          </li>
        } @empty {
          <li class="muted">No revisit refused.</li>
        }
      </ul>

      <h3>Reopens</h3>
      <ul class="small">
        @for (x of c.reopens; track x.correctionKey) {
          <li>
            #{{ x.priorInvestigationId }} <code>{{ x.correctionKey }}</code> — {{ x.decision
            }}{{ x.reopenedInvestigationId ? ' → #' + x.reopenedInvestigationId : '' }}:
            {{ x.reason }}
          </li>
        } @empty {
          <li class="muted">No reopen decision.</li>
        }
      </ul>

      <h3>Preserved information</h3>
      <p class="small" data-testid="dq-rep-preserved">
        {{ c.preserved.findingsRecorded }} finding(s) ({{ c.preserved.negativeFindings }} negative,
        {{ c.preserved.inconclusiveFindings }} inconclusive) ·
        {{ c.preserved.variantsRun }} variant(s) · {{ c.preserved.exposuresCharged }} exposure(s),
        {{ c.preserved.trialsCharged }} trial(s), {{ c.preserved.historyBucketsCharged }} history
        bucket(s) charged · outside the queues:
        {{ c.preserved.exposuresOutsideQueues }} exposure(s),
        {{ c.preserved.trialsOutsideQueues }} trial(s)
      </p>
      @if (c.preserved.freshHistory.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Fresh history">
          <table class="tbl">
            <caption class="sr-only">
              Fresh history per instrument and family
            </caption>
            <thead>
              <tr>
                <th scope="col">Instrument</th>
                <th scope="col">Family</th>
                <th scope="col">Untouched</th>
                <th scope="col">Development used</th>
                <th scope="col">Spent</th>
              </tr>
            </thead>
            <tbody>
              @for (f of c.preserved.freshHistory; track f.symbol + f.family) {
                <tr>
                  <td>{{ f.symbol }}</td>
                  <td>{{ f.family }}</td>
                  <td>{{ f.untouched }}</td>
                  <td>{{ f.developmentUsed }}</td>
                  <td>{{ f.spent }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <h3>Data limits</h3>
      <ul class="small" data-testid="dq-rep-limits">
        @for (l of c.limits; track $index) {
          <li>{{ l }}</li>
        }
      </ul>
    } @else {
      <p class="small muted" role="status">
        The report content cannot be read by this console: unavailable (never guessed).
      </p>
    }
  `,
})
export class DiscoveryReportViewComponent {
  readonly report = input.required<DiscoveryReport>();
  readonly c = computed(() => contentOf(this.report().content));
  readonly headline = computed(() => (this.c() ? admissionsHeadline(this.c()!) : ''));
  readonly utc = utc;
  readonly month = monthKey;
  readonly pct = pctText;
  readonly res = resourceText;
  entries(o: Record<string, number>): [string, number][] {
    return Object.entries(o ?? {});
  }
}
