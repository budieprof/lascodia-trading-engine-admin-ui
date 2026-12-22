import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { utc } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  DOSSIER_AREA,
  REHAB_STATE_TONE,
  eligibilityOf,
  rehabilitationFilterProblem,
  words,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import { REHABILITATION_STATES, type StrategyRehabilitation } from '../../types/dossier.types';

/**
 * Rehabilitations (`GET rehabilitations/list`, smx.read): each is a NEW strategy — a Draft + Paused candidate whose lineage is
 * the retired one — never a reactivation. `smx.manage` may propose one from a diagnosed retirement review.
 */
@Component({
  selector: 'app-sd-rehabilitations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Rehabilitations</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      A rehabilitation creates a NEW paused draft strategy with the retired one as its lineage; the
      full gate stack then decides. The retired strategy is never reactivated.
    </p>
    @if (canManage) {
      <p>
        <a
          class="btn btn-sm"
          [routerLink]="[area, 'rehabilitations', 'propose']"
          data-testid="sd-h-propose"
          >Propose a rehabilitation…</a
        >
      </p>
    }
    <form class="filters" (ngSubmit)="load()" aria-label="Filter rehabilitations">
      <label>
        Retired strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="sd-h-strategy"
        />
      </label>
      <label>
        Retirement review id
        <input
          class="input"
          name="rid"
          inputmode="numeric"
          [(ngModel)]="retirement"
          data-testid="sd-h-retirement"
        />
      </label>
      <label>
        New draft (candidate) id
        <input
          class="input"
          name="cid"
          inputmode="numeric"
          [(ngModel)]="candidate"
          data-testid="sd-h-candidate"
        />
      </label>
      <label>
        State
        <select class="input" name="state" [(ngModel)]="stateFilter" data-testid="sd-h-state">
          <option value="">Any</option>
          @for (s of states; track s) {
            <option [value]="s">{{ words(s) }}</option>
          }
        </select>
      </label>
      <label>
        As of (UTC)
        <input class="input" type="datetime-local" name="asof" [(ngModel)]="asOf" />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No rehabilitation matches." />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Rehabilitations">
        <table class="tbl" data-testid="sd-h-table">
          <caption class="sr-only">
            Rehabilitations, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Rehabilitation</th>
              <th scope="col">Retired strategy</th>
              <th scope="col">State</th>
              <th scope="col">New paused draft</th>
              <th scope="col">Eligibility</th>
              <th scope="col">Premise</th>
            </tr>
          </thead>
          <tbody>
            @for (x of rows(); track x.id) {
              <tr [attr.data-testid]="'sd-h-row-' + x.id">
                <td>
                  <a [routerLink]="[area, 'rehabilitations', x.id]">#{{ x.id }}</a>
                  <div class="small muted">{{ utc(x.createdAtUtc) }}</div>
                </td>
                <td>
                  <a [routerLink]="[area, 'strategies', x.retiredStrategyId]"
                    >#{{ x.retiredStrategyId }}</a
                  >
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[x.state] ?? 'muted')">{{
                    words(x.state)
                  }}</span>
                </td>
                <td>
                  @if (x.candidateStrategyId) {
                    <a [routerLink]="['/strategies', x.candidateStrategyId]"
                      >#{{ x.candidateStrategyId }}</a
                    >
                  } @else {
                    none
                  }
                </td>
                <td>{{ passed(x) }}</td>
                <td class="small">{{ x.premise }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <p class="small muted">{{ total() }} rehabilitation(s).</p>
    }
  `,
})
export class SdRehabilitationsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly tone = REHAB_STATE_TONE;
  readonly states = REHABILITATION_STATES;
  strategy = '';
  stateFilter = '';
  retirement = '';
  candidate = '';
  asOf = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<StrategyRehabilitation>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('retiredStrategyId') ?? '';
    this.retirement = q?.get('retirementId') ?? '';
    this.candidate = q?.get('candidateStrategyId') ?? '';
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('rehabilitations')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  passed(x: StrategyRehabilitation): string {
    const c = eligibilityOf(x.eligibility);
    return c.length ? `${c.filter((e) => e.passed).length} of ${c.length} passed` : '—';
  }

  load(quiet = false): void {
    const s = this.strategy.trim();
    const rid = this.retirement.trim();
    const cid = this.candidate.trim();
    const bad = rehabilitationFilterProblem({ strategy: s, retirement: rid, candidate: cid });
    if (bad) {
      this.problem.set(bad);
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    if (!quiet) this.state.set(LOADING);
    this.api
      .rehabilitations({
        retiredStrategyId: s ? Number(s) : null,
        retirementId: rid ? Number(rid) : null,
        candidateStrategyId: cid ? Number(cid) : null,
        state: this.stateFilter || null,
        asOf: asOfIso(this.asOf),
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the rehabilitations.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the rehabilitations.'));
        },
      });
  }
}
