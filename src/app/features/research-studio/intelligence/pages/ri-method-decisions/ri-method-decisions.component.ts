import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { pct, words } from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import { METHOD_DECISION_KINDS, type ResearchMethodDecision } from '../../types/ri-method.types';

/**
 * The RI-11 decision population (roadmap L1, `GET method-learning/decisions/list`, intel.read): every decision recorded BEFORE
 * the work ran — ranked questions (Funded / Deferred / Rejected), dispatches, method choices, closures — with its policy, arm and
 * assignment probability, family / market / method, the selection probability (1 or 0 for the deterministic ranking, stated), the
 * three forecasts and their horizon, and whether its content digest still verifies. Filter by investigation, kind, role, family
 * or comparison (`?investigationId=` / `?comparisonId=` deep-link).
 */
@Component({
  selector: 'app-ri-method-decisions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Decision population</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a routerLink="/research-studio/intelligence/method">Method learning</a></p>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter decisions">
      <label>
        Investigation id
        <input
          class="input"
          name="inv"
          inputmode="numeric"
          [(ngModel)]="investigation"
          data-testid="ri-mld-investigation"
        />
      </label>
      <label>
        Kind
        <select class="input" name="kind" [(ngModel)]="kind" data-testid="ri-mld-kind">
          <option value="">Any</option>
          @for (k of kinds; track k) {
            <option [value]="k">{{ words(k) }}</option>
          }
        </select>
      </label>
      <label>
        Role
        <select class="input" name="role" [(ngModel)]="role" data-testid="ri-mld-role">
          <option value="">Live and shadow</option>
          <option value="Live">Live</option>
          <option value="Shadow">Shadow</option>
        </select>
      </label>
      <label>
        Family
        <input class="input" name="family" [(ngModel)]="family" data-testid="ri-mld-family" />
      </label>
      <label>
        Comparison id
        <input class="input" name="cmp" inputmode="numeric" [(ngModel)]="comparison" />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No decision recorded." />
    @if (state().data?.data?.length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Recorded decisions">
        <table class="tbl" data-testid="ri-mld-table">
          <caption class="sr-only">
            Recorded decisions, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Decision</th>
              <th scope="col">Policy · arm</th>
              <th scope="col">Family · market · method</th>
              <th scope="col">Selection</th>
              <th scope="col">Forecasts (change · resolve · durable)</th>
              <th scope="col">Digest</th>
            </tr>
          </thead>
          <tbody>
            @for (d of state().data!.data; track d.id) {
              <tr [attr.data-testid]="'ri-mld-row-' + d.id">
                <td>
                  <a [routerLink]="['/research-studio/intelligence/method/decisions', d.id]"
                    >#{{ d.id }} {{ words(d.kind) }}</a
                  >
                  <span class="small muted">{{ d.role }}</span>
                  @if (d.investigationId) {
                    <div class="small">
                      <a
                        [routerLink]="[
                          '/research-studio/intelligence/investigations',
                          d.investigationId,
                        ]"
                        >investigation #{{ d.investigationId }}</a
                      >
                    </div>
                  }
                </td>
                <td class="small">
                  {{ d.policyKey }}
                  @if (d.arm) {
                    · {{ d.arm }} (p = {{ d.assignmentProbability ?? '—' }})
                  }
                </td>
                <td class="small">{{ d.familyKey }} · {{ d.market }} · {{ d.method ?? '—' }}</td>
                <td class="small">
                  rank {{ d.rank ?? '—' }} of {{ d.candidateCount ?? '—' }} · p
                  {{ d.selectionProbability ?? '—' }}
                </td>
                <td class="small">
                  {{ pct(d.predictedChangeProbability) }} ·
                  {{ pct(d.predictedResolutionProbability) }} ·
                  {{ pct(d.predictedDurabilityProbability) }}
                  <span class="muted">({{ d.horizonDays }} d)</span>
                </td>
                <td>
                  <span
                    class="pill"
                    [class.tone-ok]="d.digestValid"
                    [class.tone-bad]="!d.digestValid"
                    >{{ d.digestValid ? 'valid' : 'INVALID' }}</span
                  >
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="row">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small"
          >Page {{ page() }} · {{ state().data!.pager.totalItemCount }} decision(s) visible to
          you</span
        >
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() * size >= state().data!.pager.totalItemCount"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class RiMethodDecisionsPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds = METHOD_DECISION_KINDS;
  readonly words = words;
  readonly pct = pct;
  readonly size = 50;
  investigation = '';
  kind = '';
  role = '';
  family = '';
  comparison = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ResearchMethodDecision>>>(LOADING);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const inv = q?.get('investigationId');
    if (inv && /^\d+$/.test(inv)) this.investigation = inv;
    const cmp = q?.get('comparisonId');
    if (cmp && /^\d+$/.test(cmp)) this.comparison = cmp;
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('method')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const id = (s: string) => s.trim();
    for (const [v, label] of [
      [id(this.investigation), 'investigation'],
      [id(this.comparison), 'comparison'],
    ] as const)
      if (v && !/^[1-9]\d*$/.test(v)) {
        this.problem.set(`The ${label} id is a positive whole number.`);
        return;
      }
    this.problem.set(null);
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .decisions({
        investigationId: id(this.investigation) ? Number(id(this.investigation)) : null,
        kind: this.kind || null,
        role: this.role || null,
        familyKey: id(this.family) || null,
        comparisonId: id(this.comparison) ? Number(id(this.comparison)) : null,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the decisions.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the decisions.'));
        },
      });
  }
}
