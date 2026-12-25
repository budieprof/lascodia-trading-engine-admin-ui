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
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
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
  EXECUTION_AREA,
  RI_STOP,
  asOfParams,
  claimCounts,
  excerpt,
  idsOf,
  isAwaiting,
  mandatoryState,
  responseText,
  reviewState,
  situationText,
  triggerText,
  strategyLabel,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import {
  RETIREMENT_SITUATIONS,
  RETIREMENT_STATES,
  RETIREMENT_TRIGGERS,
  type StrategyRetirement,
} from '../../types/dossier.types';

const PAGE_SIZE = 50;

/**
 * Retirement reviews (`GET retirements/list`, smx.read): which reviews await their protection, what the diagnoses were,
 * and what was learned — filterable by strategy, situation, state, trigger and as-of, paged by the engine. Every filter,
 * the page and the as-of are in the URL (read and written), so the Status page can deep-link `?state=` / `?situation=`.
 */
@Component({
  selector: 'app-sd-retirements',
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
      eyebrow="Retirement reviews · every trigger"
      title="Which reviews await their protection, and what they found"
      lede="The lifecycle's own protection (the mandatory response) acts first; a review is diagnosed after it — one of five situations or insufficient evidence. SX-4 never pauses, resumes or retires."
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <app-sd-asof
        rkNotice
        [value]="appliedAsOf()"
        [read]="readAt()"
        [withForm]="false"
        nowTestId="sd-r-asof-now"
        (changed)="asOfNow()"
      />

      <rk-section
        title="Retirement reviews"
        [count]="total()"
        countNoun="reviews"
        hint="Newest first. Times in UTC."
        [flush]="true"
      >
        <form class="sd-toolbar pad" (ngSubmit)="apply()" aria-label="Filter retirement reviews">
          <label>
            Strategy id
            <input
              class="input narrow"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="sd-r-strategy"
            />
          </label>
          <label>
            Situation
            <select class="input" name="sit" [(ngModel)]="situation" data-testid="sd-r-situation">
              <option value="">Any</option>
              @for (s of situations; track s) {
                <option [value]="s">{{ situationText(s) }}</option>
              }
            </select>
          </label>
          <fieldset class="sd-seg" data-testid="sd-r-state">
            <legend>State</legend>
            <label
              ><input type="radio" name="state" value="" [(ngModel)]="stateFilter" /><span
                >Any</span
              ></label
            >
            @for (s of states; track s) {
              <label
                ><input type="radio" name="state" [value]="s" [(ngModel)]="stateFilter" /><span>{{
                  s === 'AwaitingMandatoryResponse' ? 'Awaiting' : 'Diagnosed'
                }}</span></label
              >
            }
          </fieldset>
          <label>
            Trigger
            <select class="input" name="trig" [(ngModel)]="trigger" data-testid="sd-r-trigger">
              <option value="">Any</option>
              @for (t of triggers; track t) {
                <option [value]="t">{{ trig(t) }}</option>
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
              data-testid="sd-r-asof"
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
            emptyTitle="No retirement review matches"
            emptyText="The engine opens a review when a lifecycle trigger fires."
            loadingLabel="Loading retirement reviews…"
            (retry)="load()"
          />
        </div>
        @if (rows().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Retirement reviews table"
          >
            <table class="rk-table" data-testid="sd-r-table">
              <caption class="sr-only">Retirement reviews, newest first · times in UTC</caption>
              <thead>
                <tr>
                  <th scope="col">Review</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Trigger</th>
                  <th scope="col">Triggered (UTC)</th>
                  <th scope="col">Mandatory response</th>
                  <th scope="col">Diagnosis</th>
                  <th scope="col">Response the rules take</th>
                  <th scope="col" class="num">Claims F / S / U</th>
                  <th scope="col">Negative knowledge</th>
                  <th scope="col">Diagnosed (UTC)</th>
                  <th scope="col">Linked</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.id) {
                  <tr [attr.data-testid]="'sd-r-row-' + r.id">
                    <th scope="row">
                      <a
                        [routerLink]="[area, 'retirements', r.id]"
                        [queryParams]="asOfQuery()"
                        [attr.data-testid]="'sd-r-link-' + r.id"
                        >#{{ r.id }}</a
                      >
                    </th>
                    <td>
                      <a
                        [routerLink]="[area, 'strategies', r.strategyId]"
                        [queryParams]="asOfQuery()"
                        [attr.data-testid]="'sd-r-strategy-' + r.id"
                        >{{ strategyOf(r) }}</a
                      >
                    </td>
                    <td [attr.title]="r.triggerDetail || null">
                      {{ trig(r.trigger) }}
                      @if (r.triggerDetail) {
                        <span class="sd-sub sd-clamp">{{ r.triggerDetail }}</span>
                      }
                    </td>
                    <td class="num">{{ stamp(r.triggeredAtUtc) }}</td>
                    <td><rk-chip [state]="mandatory(r.mandatoryResponse)" size="sm" /></td>
                    <td><rk-chip [state]="headline(r)" size="sm" /></td>
                    <td>{{ awaiting(r) ? '—' : response(r.response) }}</td>
                    <td class="num">{{ claims(r) }}</td>
                    <td>
                      @if (r.negativeKnowledge) {
                        <span class="sd-clamp" [attr.title]="r.negativeKnowledge">{{
                          cut(r.negativeKnowledge, 140)
                        }}</span>
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td class="num">{{
                      r.diagnosedAtUtc ? stamp(r.diagnosedAtUtc) : 'not yet'
                    }}</td>
                    <td>
                      @if (r.executionDivergenceId) {
                        <a
                          class="sd-sub"
                          [routerLink]="[execution, 'divergences', r.executionDivergenceId]"
                          >SX-5 divergence #{{ r.executionDivergenceId }}</a
                        >
                      }
                      @for (s of stops(r); track s) {
                        <a class="sd-sub" [routerLink]="[stop, s]">RI-10 stop #{{ s }}</a>
                      }
                      @if (!r.executionDivergenceId && !stops(r).length) {
                        <span class="muted">—</span>
                      }
                    </td>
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
          noun="reviews"
          [busy]="loading()"
          testId="sd-r-pager"
          (go)="goPage($event)"
        />
      </rk-section>
    </rk-page-shell>
  `,
})
export class SdRetirementsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly execution = EXECUTION_AREA;
  readonly stop = RI_STOP;
  readonly situationText = situationText;
  readonly trig = triggerText;
  readonly response = responseText;
  readonly mandatory = mandatoryState;
  readonly headline = reviewState;
  readonly awaiting = isAwaiting;
  readonly cut = excerpt;
  readonly situations = RETIREMENT_SITUATIONS;
  readonly states = RETIREMENT_STATES;
  readonly triggers = RETIREMENT_TRIGGERS;
  readonly pageSize = PAGE_SIZE;
  strategy = '';
  situation = '';
  stateFilter = '';
  trigger = '';
  asOf = '';
  readonly page = signal(1);
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<StrategyRetirement>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);
  readonly asOfQuery = computed(() => asOfParams(this.appliedAsOf()));

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.situation = q?.get('situation') ?? '';
    const st = q?.get('state') ?? '';
    this.stateFilter = (RETIREMENT_STATES as readonly string[]).includes(st) ? st : '';
    this.trigger = q?.get('trigger') ?? '';
    const a = asOfIso(q?.get('asOf'));
    this.asOf = a ? a.slice(0, 16) : '';
    this.page.set(Math.max(1, Number(q?.get('page')) || 1));
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('retirements')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  claims(r: StrategyRetirement): string {
    const c = claimCounts(r.claims);
    return c.total ? `${c.failed} / ${c.survived} / ${c.untested}` : '—';
  }
  stops(r: StrategyRetirement): number[] {
    return idsOf(r.researchStopIds);
  }

  /** The engine's name and symbol; "#id (not found)" only when the engine says so. */
  strategyOf(r: StrategyRetirement): string {
    return strategyLabel(r.strategyId, r.strategyName, r.strategySymbol, r.strategyNameState);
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
          strategyId: this.strategy.trim() || null,
          situation: this.situation || null,
          state: this.stateFilter || null,
          trigger: this.trigger || null,
          asOf: asOfIso(this.asOf),
          page: this.page() > 1 ? this.page() : null,
        },
        replaceUrl: true,
      })
      .catch(() => undefined);
  }

  load(quiet = false): void {
    const s = this.strategy.trim();
    if (s && !/^[1-9]\d*$/.test(s)) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    const keep = quiet && this.rows().length > 0;
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    if (!quiet) this.writeUrl();
    const asOf = asOfIso(this.asOf);
    this.api
      .retirements({
        strategyId: s ? Number(s) : null,
        situation: this.situation || null,
        state: this.stateFilter || null,
        trigger: this.trigger || null,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(
            r,
            'The engine refused the retirement reviews.',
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
          const next = failureState<PagedData<StrategyRetirement>>(
            e,
            'Could not load the retirement reviews.',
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
