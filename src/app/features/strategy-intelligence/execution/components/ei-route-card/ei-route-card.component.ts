import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { utc } from '@features/portfolio-intelligence/model/pi-logic';

import {
  CLASS_LABEL,
  EXECUTION_AREA,
  RI_INVESTIGATION,
  RI_QUESTION,
  ROUTE_STATE_TONE,
} from '../../model/execution-logic';
import type { ExecutionRoute } from '../../types/execution.types';

/**
 * A divergence's route to research (FR-X20): ONE RI question per strategy | symbol | mode | class, ever, with its Queued
 * investigation on the `execution` track — admitted by SX-1's discovery queues like any question. Back within the
 * assumption the investigation is ended and RI-10 records the stop; a recurrence after a stop is one reopen event.
 * SMX proposes and never applies.
 */
@Component({
  selector: 'app-ei-route-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @let r = route();
    <dl class="kv" [attr.data-testid]="'ei-route-' + r.id">
      <dt>Route</dt>
      <dd>
        #{{ r.id }}
        <span
          class="pill"
          [class]="'pill tone-' + (tone[r.state] ?? 'muted')"
          data-testid="ei-route-state"
          >{{ r.state }}</span
        >
        · {{ classLabel[r.classification] ?? r.classification }} · <code>{{ r.fingerprint }}</code>
      </dd>
      <dt>Research question</dt>
      <dd data-testid="ei-route-question">
        @if (r.researchQuestionId) {
          <a [routerLink]="[question, r.researchQuestionId]"
            >Question #{{ r.researchQuestionId }}</a
          >
        } @else {
          not created yet (the route is pending)
        }
      </dd>
      <dt>Investigation</dt>
      <dd>
        @if (r.investigationId) {
          <a [routerLink]="[investigation, r.investigationId]"
            >Investigation #{{ r.investigationId }}</a
          >
        } @else {
          none yet
        }
      </dd>
      <dt>Divergences</dt>
      <dd>
        first
        <a [routerLink]="[area, 'divergences', r.firstDivergenceId]">#{{ r.firstDivergenceId }}</a
        >, latest
        <a [routerLink]="[area, 'divergences', r.lastDivergenceId]">#{{ r.lastDivergenceId }}</a>
      </dd>
      @if (r.stopRecordId || r.stoppedAtUtc) {
        <dt>Stopped</dt>
        <dd>
          {{ utc(r.stoppedAtUtc) }}{{ r.stopRecordId ? ' · RI-10 stop #' + r.stopRecordId : '' }}
        </dd>
      }
      <dt>Reopened</dt>
      <dd>
        {{ r.reopenCount }} time(s)
        @if (r.lastReopenEventKey) {
          · last <code>{{ r.lastReopenEventKey }}</code>{{
            r.lastReopenDecision ? ': ' + r.lastReopenDecision : ''
          }}
        }
      </dd>
      <dt>Updated</dt>
      <dd>{{ utc(r.updatedAtUtc) }}</dd>
    </dl>
  `,
})
export class EiRouteCardComponent {
  readonly route = input.required<ExecutionRoute>();
  readonly tone = ROUTE_STATE_TONE;
  readonly classLabel = CLASS_LABEL;
  readonly area = EXECUTION_AREA;
  readonly question = RI_QUESTION;
  readonly investigation = RI_INVESTIGATION;
  readonly utc = utc;
}
