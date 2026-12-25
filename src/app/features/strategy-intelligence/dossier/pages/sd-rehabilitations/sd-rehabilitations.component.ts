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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  utcStamp,
} from '@shared/components/research-kit';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { SdAsOfComponent } from '../../components/sd-asof/sd-asof.component';
import { SdPagerComponent } from '../../components/sd-pager/sd-pager.component';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  asOfParams,
  eligibilityOf,
  excerpt,
  premiseText,
  rehabState,
  rehabilitationFilterProblem,
  stringsOf,
  strategyLabel,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import { REHABILITATION_STATES, type StrategyRehabilitation } from '../../types/dossier.types';

const PAGE_SIZE = 50;

/**
 * Rehabilitations (`GET rehabilitations/list`, smx.read): which retired strategies have a rehabilitation in flight, from
 * which review, and how far it got. Each is a NEW strategy — a Draft + Paused candidate whose lineage is the retired one —
 * never a reactivation. Filters (retired strategy — `strategyId` or `retiredStrategyId` —, review, candidate, state,
 * as-of) and the page are in the URL. `smx.manage` may propose one; without it the action is shown disabled with why.
 */
@Component({
  selector: 'app-sd-rehabilitations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RefreshButtonComponent,
    SdAsOfComponent,
    SdPagerComponent,
    SdStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      .pad {
        padding: 10px 14px;
      }
      .pad-x {
        padding: 0 14px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Rehabilitations · new paused drafts"
      title="Which retired strategies have a rehabilitation in flight"
      lede="A rehabilitation creates a NEW paused draft strategy with the retired one as its lineage; the full gate stack then decides. The retired strategy is never reactivated."
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        @if (canManage) {
          <a
            class="btn btn-sm btn-primary"
            [routerLink]="[area, 'rehabilitations', 'propose']"
            data-testid="sd-h-propose"
            >Propose a rehabilitation…</a
          >
        } @else {
          <span class="sd-off" data-testid="sd-h-propose-off">
            <button type="button" class="btn btn-sm" disabled>Propose a rehabilitation…</button>
            <span class="why">needs <code>smx.manage</code></span>
          </span>
        }
      </ng-container>
      <app-sd-asof
        rkNotice
        [value]="appliedAsOf()"
        [read]="readAt()"
        [withForm]="false"
        nowTestId="sd-h-asof-now"
        (changed)="asOfNow()"
      />

      <rk-section
        title="Rehabilitations"
        [count]="total()"
        countNoun="rehabilitations"
        hint="Newest first. Times in UTC."
        [flush]="true"
      >
        <form class="sd-toolbar pad" (ngSubmit)="apply()" aria-label="Filter rehabilitations">
          <label>
            Retired strategy id
            <input
              class="input narrow"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="sd-h-strategy"
            />
          </label>
          <label>
            Retirement review id
            <input
              class="input narrow"
              name="rid"
              inputmode="numeric"
              [(ngModel)]="retirement"
              data-testid="sd-h-retirement"
            />
          </label>
          <label>
            New draft (candidate) id
            <input
              class="input narrow"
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
                <option [value]="s">{{ rehab(s).label }}</option>
              }
            </select>
          </label>
          <label>
            As of (UTC)
            <input
              class="input"
              type="datetime-local"
              name="asof"
              [(ngModel)]="asOf"
              data-testid="sd-h-asof"
            />
          </label>
          <button type="submit" class="btn btn-sm">Apply</button>
          @if (problem()) {
            <span class="sd-problem" role="alert">{{ problem() }}</span>
          }
        </form>
        @if (stale(); as m) {
          <p class="notice notice--warn" role="status" data-testid="sd-stale">
            <span>Could not refresh: {{ m }} Showing the rows read at {{ stamp(readAt()) }}.</span>
          </p>
        }
        <div class="pad-x">
          <app-sd-state
            [state]="state()"
            emptyTitle="No rehabilitation matches"
            emptyText="A rehabilitation is proposed from a diagnosed retirement review (smx.manage)."
            loadingLabel="Loading rehabilitations…"
            (retry)="load()"
          />
        </div>
        @if (rows().length) {
          <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Rehabilitations table">
            <table class="rk-table" data-testid="sd-h-table">
              <caption class="sr-only">Rehabilitations, newest first · times in UTC</caption>
              <thead>
                <tr>
                  <th scope="col">Rehabilitation</th>
                  <th scope="col">Answers review</th>
                  <th scope="col">Retired strategy</th>
                  <th scope="col">State</th>
                  <th scope="col">Premise changes</th>
                  <th scope="col">New paused draft</th>
                  <th scope="col" class="num">Eligibility</th>
                  <th scope="col" class="num">Inherited trials</th>
                  <th scope="col">Created (UTC)</th>
                  <th scope="col">Premise</th>
                </tr>
              </thead>
              <tbody>
                @for (x of rows(); track x.id) {
                  <tr [attr.data-testid]="'sd-h-row-' + x.id">
                    <th scope="row">
                      <a
                        [routerLink]="[area, 'rehabilitations', x.id]"
                        [attr.data-testid]="'sd-h-link-' + x.id"
                        >#{{ x.id }}</a
                      >
                    </th>
                    <td>
                      <a
                        [routerLink]="[area, 'retirements', x.retirementRecordId]"
                        [queryParams]="asOfQuery()"
                        >review #{{ x.retirementRecordId }}</a
                      >
                    </td>
                    <td>
                      <a
                        [routerLink]="[area, 'strategies', x.retiredStrategyId]"
                        [queryParams]="asOfQuery()"
                        >{{ retiredOf(x) }}</a
                      >
                    </td>
                    <td>
                      <rk-chip [state]="rehab(x.state)" size="sm" />
                      @if (x.stateReason) {
                        <span class="sd-sub sd-clamp" [attr.title]="x.stateReason">{{
                          x.stateReason
                        }}</span>
                      }
                    </td>
                    <td>
                      <span class="sd-chips">
                        @for (c of changes(x); track c) {
                          <rk-chip kind="fact" [label]="premise(c)" size="sm" />
                        } @empty {
                          <span class="muted">—</span>
                        }
                      </span>
                    </td>
                    <td>
                      @if (x.candidateStrategyId) {
                        <a [routerLink]="['/strategies', x.candidateStrategyId]">{{
                          candidateOf(x)
                        }}</a>
                        <a
                          class="sd-sub"
                          [routerLink]="[area, 'strategies', x.candidateStrategyId]"
                          [queryParams]="asOfQuery()"
                          >its dossier</a
                        >
                      } @else {
                        <span class="muted">none created</span>
                      }
                    </td>
                    <td class="num" [attr.title]="failedIds(x)">
                      @if (failed(x)) {
                        <rk-chip tone="bad" [label]="passed(x)" size="sm" />
                      } @else {
                        {{ passed(x) }}
                      }
                    </td>
                    <td class="num">{{ trials(x) }}</td>
                    <td class="num">{{ stamp(x.createdAtUtc) }}</td>
                    <td
                      ><span class="sd-clamp" [attr.title]="x.premise">{{
                        cut(x.premise, 160)
                      }}</span></td
                    >
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <app-sd-pager
          [pager]="state().data?.pager"
          [page]="page()"
          [shown]="rows().length"
          [size]="pageSize"
          noun="rehabilitations"
          [busy]="loading()"
          testId="sd-h-pager"
          (go)="goPage($event)"
        />
      </rk-section>
    </rk-page-shell>
  `,
})
export class SdRehabilitationsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly rehab = rehabState;
  readonly premise = premiseText;
  readonly cut = excerpt;
  readonly states = REHABILITATION_STATES;
  readonly pageSize = PAGE_SIZE;
  strategy = '';
  stateFilter = '';
  retirement = '';
  candidate = '';
  asOf = '';
  readonly page = signal(1);
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<StrategyRehabilitation>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);
  readonly asOfQuery = computed(() => asOfParams(this.appliedAsOf()));

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('retiredStrategyId') ?? q?.get('strategyId') ?? '';
    this.retirement = q?.get('retirementId') ?? '';
    this.candidate = q?.get('candidateStrategyId') ?? '';
    this.stateFilter = q?.get('state') ?? '';
    const a = asOfIso(q?.get('asOf'));
    this.asOf = a ? a.slice(0, 16) : '';
    this.page.set(Math.max(1, Number(q?.get('page')) || 1));
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('rehabilitations')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  changes(x: StrategyRehabilitation): string[] {
    return stringsOf(x.premiseChanges);
  }
  passed(x: StrategyRehabilitation): string {
    const c = eligibilityOf(x.eligibility);
    return c.length ? `${c.filter((e) => e.passed).length} of ${c.length} passed` : '—';
  }
  failed(x: StrategyRehabilitation): number {
    return eligibilityOf(x.eligibility).filter((e) => !e.passed).length;
  }
  failedIds(x: StrategyRehabilitation): string | null {
    const f = eligibilityOf(x.eligibility).filter((e) => !e.passed);
    return f.length ? `Failed: ${f.map((e) => e.id).join(', ')}` : null;
  }
  trials(x: StrategyRehabilitation): string {
    return x.inheritedTrialCount === null || x.inheritedTrialCount === undefined
      ? 'unknown'
      : num(x.inheritedTrialCount);
  }

  retiredOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.retiredStrategyId,
      x.retiredStrategyName,
      x.retiredStrategySymbol,
      x.retiredStrategyNameState,
    );
  }
  candidateOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.candidateStrategyId,
      x.candidateStrategyName,
      x.candidateStrategySymbol,
      x.candidateStrategyNameState,
    );
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }
  goPage(p: number): void {
    this.page.set(p);
    this.load();
  }
  asOfNow(): void {
    this.asOf = '';
    this.apply();
  }

  private writeUrl(): void {
    void this.router
      .navigate([], {
        queryParams: {
          retiredStrategyId: this.strategy.trim() || null,
          retirementId: this.retirement.trim() || null,
          candidateStrategyId: this.candidate.trim() || null,
          state: this.stateFilter || null,
          asOf: asOfIso(this.asOf),
          page: this.page() > 1 ? this.page() : null,
        },
        replaceUrl: true,
      })
      .catch(() => undefined);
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
    const keep = quiet && this.rows().length > 0;
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    if (!quiet) this.writeUrl();
    const asOf = asOfIso(this.asOf);
    this.api
      .rehabilitations({
        retiredStrategyId: s ? Number(s) : null,
        retirementId: rid ? Number(rid) : null,
        candidateStrategyId: cid ? Number(cid) : null,
        state: this.stateFilter || null,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(
            r,
            'The engine refused the rehabilitations.',
            (d) => !d?.data?.length,
          );
          if (keep && next.status !== 'ready' && next.status !== 'empty') {
            this.stale.set(next.message ?? 'no answer.');
            return;
          }
          this.stale.set(null);
          this.appliedAsOf.set(asOf);
          this.readAt.set(new Date().toISOString());
          this.state.set(next);
        },
        error: (e) => {
          this.loading.set(false);
          const next = failureState<PagedData<StrategyRehabilitation>>(
            e,
            'Could not load the rehabilitations.',
          );
          if (keep) {
            this.stale.set(next.message ?? 'no answer.');
            return;
          }
          this.state.set(next);
        },
      });
  }
}
