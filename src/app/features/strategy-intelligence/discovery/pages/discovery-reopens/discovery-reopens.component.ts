import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, type ParamMap } from '@angular/router';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { RkChipComponent, RkSectionComponent } from '@shared/components/research-kit';

import { DqPagerComponent } from '../../components/dq-pager/dq-pager.component';
import { DqStateComponent } from '../../components/dq-state/dq-state.component';
import { asOfIso } from '../../model/discovery-logic';
import { REOPEN_LABEL, asOfInput, reopenState, type QueryValue } from '../../model/discovery-view';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryReopen } from '../../types/discovery.types';
import { DqListPage } from '../dq-list-page';

const RI = '/research-studio/intelligence';

/**
 * Reopen decisions: each correction (an A2 dependency flag or a superseded finding) that reached an ENDED investigation,
 * and what the engine decided — reopened once as a new Revisit investigation, not material, already open or already
 * revisited. A real engine pager (`?decision&asOf&page`, 50 a page, the engine's total) — nothing is cut off silently.
 */
@Component({
  selector: 'app-discovery-reopens',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkSectionComponent,
    DqPagerComponent,
    DqStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../discovery-lists.scss'],
  template: `
    <rk-section
      title="Corrections that reached an ended investigation"
      [count]="total()"
      countNoun="reopen decisions"
      [hint]="
        asOfLine() + ' · a material correction reopens the investigation once, as a new Revisit.'
      "
      [flush]="true"
      testId="dq-ro"
    >
      <ng-container rkToolbar>
        @if (sentAsOf()) {
          <rk-chip tone="warn" size="sm" [label]="'Viewing as known at ' + stamp(sentAsOf())" />
          <button type="button" class="btn btn-sm" (click)="readNow()">Back to now</button>
        }
        <app-refresh-button [refreshing]="loading()" (refresh)="load(true)" />
      </ng-container>
      <form class="filters" (ngSubmit)="apply()" aria-label="Filter reopen decisions">
        <label>
          Decision
          <select class="input" name="decision" [(ngModel)]="decision" data-testid="dq-ro-decision">
            <option value="">Any</option>
            @for (d of decisions; track d[0]) {
              <option [value]="d[0]">{{ d[1] }}</option>
            }
          </select>
        </label>
        <label>
          As of (UTC)
          <input
            class="input"
            type="datetime-local"
            name="asOf"
            [(ngModel)]="asOf"
            data-testid="dq-ro-asof"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
      </form>
      <dq-state
        [state]="state()"
        what="the reopen decisions"
        emptyText="No correction has reached an ended investigation. The reopener records one when a dependency flag or a superseded finding touches an ended investigation."
        [stale]="stale()"
        [readAt]="readAt()"
        (retry)="load(true)"
      />
      @if (rows().length) {
        <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Reopen decisions table">
          <table class="rk-table" data-testid="dq-ro-table">
            <caption class="sr-only"> Reopen decisions, newest first </caption>
            <thead>
              <tr>
                <th scope="col">Prior investigation</th>
                <th scope="col">Correction key</th>
                <th scope="col">Finding</th>
                <th scope="col">Dependency flag</th>
                <th scope="col">Decision</th>
                <th scope="col">Reopened as</th>
                <th scope="col">Reason</th>
                <th scope="col">Raised (UTC)</th>
                <th scope="col">Known (UTC)</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr [attr.data-testid]="'dq-ro-row-' + r.id">
                  <td>
                    <a
                      [routerLink]="[ri + '/investigations', r.priorInvestigationId]"
                      [attr.data-testid]="'dq-ro-link-' + r.id"
                      >#{{ r.priorInvestigationId }}</a
                    >
                  </td>
                  <td
                    ><code>{{ r.correctionKey }}</code></td
                  >
                  <td>
                    @if (r.findingId) {
                      <a [routerLink]="[ri + '/findings', r.findingId]"
                        >finding #{{ r.findingId }}</a
                      >
                    } @else {
                      <span class="muted">none</span>
                    }
                  </td>
                  <td>
                    @if (r.dependencyFlagId) {
                      <a
                        [routerLink]="ri + '/dependencies'"
                        [attr.title]="
                          'Dependency flag ' + r.dependencyFlagId + ' on RI Dependencies'
                        "
                        >flag #{{ r.dependencyFlagId }}</a
                      >
                    } @else {
                      <span class="muted">none</span>
                    }
                  </td>
                  <td><rk-chip [state]="decisionOf(r.decision)" size="sm" /></td>
                  <td>
                    @if (r.reopenedInvestigationId) {
                      <a [routerLink]="[ri + '/investigations', r.reopenedInvestigationId]"
                        >#{{ r.reopenedInvestigationId }}</a
                      >
                    } @else {
                      <span class="muted">none</span>
                    }
                  </td>
                  <td class="wrap-cell">{{ r.reason }}</td>
                  <td class="num">{{ stampShort(r.correctionRaisedAtUtc) }}</td>
                  <td class="num">{{ stampShort(r.knownAtUtc) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <dq-pager
          [page]="page()"
          [size]="size"
          [total]="total()"
          noun="reopen decision"
          label="Reopen decision pages"
          [busy]="loading()"
          testId="dq-ro-pager"
          (go)="go($event)"
        />
      }
    </rk-section>
  `,
})
export class DiscoveryReopensPageComponent extends DqListPage<DiscoveryReopen> {
  private readonly api = inject(DiscoveryApiService);
  protected override readonly keys = ['decision', 'asOf', 'page'] as const;
  protected override readonly what = 'the reopen decisions';
  override readonly size = 50;
  readonly ri = RI;
  readonly decisions = Object.entries(REOPEN_LABEL);
  readonly decisionOf = reopenState;
  decision = '';

  protected override fromParams(m: ParamMap): void {
    this.decision = m.get('decision') ?? '';
    this.asOf = asOfInput(m.get('asOf'));
  }

  protected override params(): Record<string, QueryValue> {
    return { decision: this.decision, asOf: asOfIso(this.asOf) };
  }

  protected override problemOf(): string | null {
    return null;
  }

  protected override fetch() {
    return this.api.reopens({
      decision: this.decision || null,
      asOf: asOfIso(this.asOf),
      currentPage: this.page(),
      itemCountPerPage: this.size,
    });
  }
}
