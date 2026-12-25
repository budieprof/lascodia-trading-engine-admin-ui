import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RkFactGridComponent, utcStamp, type RkFact } from '@shared/components/research-kit';

import { EXECUTION_AREA, RI_INVESTIGATION, RI_QUESTION } from '../../model/execution-logic';
import { classState, routeStateOf } from '../../model/execution-view';
import type { ExecutionRoute } from '../../types/execution.types';

export const RI_STOP = '/research-studio/intelligence/stops';
export const RI_PROGRAMME = '/research-studio/intelligence/programmes';

/**
 * A divergence's route to research (FR-X20) as a fact grid: ONE RI question per strategy | symbol | venue | class, ever,
 * with its Queued investigation on the `execution` track, its programme and — once back within the assumption — the
 * RI-10 stop; a recurrence after a stop is one reopen event. Every record is a link (RI pages need `intel.read`: the
 * aside says so when the viewer lacks it). SMX proposes and never applies.
 */
@Component({
  selector: 'app-ei-route-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RkFactGridComponent],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
    `,
  ],
  template: `
    <div [attr.data-testid]="'ei-route-' + route().id">
      <rk-fact-grid [facts]="facts()" [columns]="columns()" />
    </div>
  `,
})
export class EiRouteCardComponent {
  readonly route = input.required<ExecutionRoute>();
  /** Link the route's own id to the routes page (`?id=`); off on the routes page itself. */
  readonly linkSelf = input(true);
  /** Fact-grid columns (the split view on the routes page uses 2). */
  readonly columns = input(3);
  private readonly auth = inject(AuthService);
  private readonly canIntel = this.auth.hasPermission(Permission.IntelRead);

  readonly facts = computed<RkFact[]>(() => {
    const r = this.route();
    const needs = this.canIntel ? undefined : 'needs intel.read to open';
    const stamp = (v: string | null) => (v ? utcStamp(v) : null);
    return [
      {
        label: 'Route',
        value: `Route #${r.id}`,
        // Deep link: the routes page opens the route by id (engine GET routes/{id}) whatever page or filter it shows.
        route: this.linkSelf() ? [EXECUTION_AREA, 'routes'] : undefined,
        queryParams: this.linkSelf() ? { id: r.id } : undefined,
        testId: 'ei-route-id',
      },
      { label: 'State', value: r.state, state: routeStateOf(r.state), testId: 'ei-route-state' },
      { label: 'Class', value: r.classification, state: classState(r.classification) },
      {
        label: 'Research question',
        value: r.researchQuestionId ? `Question #${r.researchQuestionId}` : null,
        route: r.researchQuestionId ? [RI_QUESTION, r.researchQuestionId] : undefined,
        empty: 'not created yet (the route is pending)',
        aside: r.researchQuestionId ? needs : undefined,
        testId: 'ei-route-question',
      },
      {
        label: 'Investigation',
        value: r.investigationId ? `Investigation #${r.investigationId}` : null,
        route: r.investigationId ? [RI_INVESTIGATION, r.investigationId] : undefined,
        empty: 'none yet',
        aside: r.investigationId ? needs : undefined,
        testId: 'ei-route-investigation',
      },
      {
        label: 'Programme',
        value: r.programmeId ? `Programme #${r.programmeId}` : null,
        route: r.programmeId ? [RI_PROGRAMME, r.programmeId] : undefined,
        empty: 'none',
        aside: r.programmeId ? needs : undefined,
        testId: 'ei-route-programme',
      },
      {
        label: 'Stop (RI-10)',
        value: r.stopRecordId ? `Stop #${r.stopRecordId}` : null,
        route: r.stopRecordId ? [RI_STOP, r.stopRecordId] : undefined,
        aside: r.stoppedAtUtc
          ? `stopped ${utcStamp(r.stoppedAtUtc)}`
          : r.stopRecordId
            ? needs
            : undefined,
        empty: r.stoppedAtUtc ? `stopped ${utcStamp(r.stoppedAtUtc)}` : 'not stopped',
        testId: 'ei-route-stop',
      },
      {
        label: 'First divergence',
        value: `Divergence #${r.firstDivergenceId}`,
        route: [EXECUTION_AREA, 'divergences', r.firstDivergenceId],
      },
      {
        label: 'Latest divergence',
        value: `Divergence #${r.lastDivergenceId}`,
        route: [EXECUTION_AREA, 'divergences', r.lastDivergenceId],
      },
      {
        label: 'Reopened',
        value: `${r.reopenCount} ${r.reopenCount === 1 ? 'time' : 'times'}`,
        aside: r.lastReopenEventKey
          ? `last ${r.lastReopenEventKey}${r.lastReopenDecision ? ': ' + r.lastReopenDecision : ''}`
          : undefined,
      },
      {
        label: 'Strategy',
        value: `Strategy #${r.strategyId}`,
        route: ['/strategies', r.strategyId],
        aside: `${r.symbol} · ${r.isPaperAccount ? 'paper' : 'live'}`,
      },
      { label: 'Fingerprint', value: r.fingerprint, mono: true },
      { label: 'Created', value: stamp(r.createdAtUtc) },
      { label: 'Updated', value: stamp(r.updatedAtUtc) },
    ];
  });
}
