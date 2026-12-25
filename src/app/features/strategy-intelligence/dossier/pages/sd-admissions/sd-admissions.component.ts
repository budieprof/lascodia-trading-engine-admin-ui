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
  num,
  spaced,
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
  envelopeOf,
  evidenceTradesOf,
  strategyLabel,
  stringsOf,
  words,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import {
  ADMISSION_SOURCES,
  ADMISSION_STAGES,
  type StrategyAdmission,
} from '../../types/dossier.types';

const PAGE_SIZE = 50;

/**
 * Admission records (`GET strategy-admissions/list`, smx.read): every version, filterable by strategy, source, stage,
 * backfilled and as-of, paged by the engine. Every filter, the page and the as-of live in the URL (read and written).
 */
@Component({
  selector: 'app-sd-admissions',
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
  template: `
    <rk-page-shell
      eyebrow="Admission records · every version"
      title="What each strategy was admitted on"
      lede="One record per version: the hypothesis as an author stated it, the behaviour envelope it is judged against, and every evidence gap named. A backfilled record was reconstructed after the fact."
    >
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </ng-container>
      <app-sd-asof
        rkNotice
        [value]="appliedAsOf()"
        [read]="readAt()"
        [withForm]="false"
        nowTestId="sd-a-asof-now"
        (changed)="asOfNow()"
      />

      <rk-section
        title="Admission records"
        [count]="total()"
        countNoun="records"
        hint="Newest first. Times in UTC."
        [flush]="true"
      >
        <form class="sd-toolbar pad" (ngSubmit)="apply()" aria-label="Filter admission records">
          <label>
            Strategy id
            <input
              class="input narrow"
              name="sid"
              inputmode="numeric"
              [(ngModel)]="strategy"
              data-testid="sd-a-strategy"
            />
          </label>
          <label>
            Source
            <select class="input" name="src" [(ngModel)]="source" data-testid="sd-a-source">
              <option value="">Any</option>
              @for (s of sources; track s) {
                <option [value]="s">{{ label(s) }}</option>
              }
            </select>
          </label>
          <label>
            Stage
            <select class="input" name="stage" [(ngModel)]="stage" data-testid="sd-a-stage">
              <option value="">Any</option>
              @for (s of stages; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
          </label>
          <label>
            Backfilled
            <select class="input" name="bf" [(ngModel)]="backfilled" data-testid="sd-a-backfilled">
              <option value="">Either</option>
              <option value="true">Backfilled only</option>
              <option value="false">Recorded at the time</option>
            </select>
          </label>
          <label>
            As of (UTC)
            <input
              class="input"
              type="datetime-local"
              name="asof"
              [(ngModel)]="asOf"
              data-testid="sd-a-asof"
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
            emptyTitle="No admission record matches"
            emptyText="The engine writes one when a strategy is admitted, and backfills older strategies."
            [skeletonCount]="6"
            loadingLabel="Loading admission records…"
            (retry)="load()"
          />
        </div>
        @if (rows().length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Admission records table"
          >
            <table class="rk-table" data-testid="sd-a-table">
              <caption class="sr-only">Admission records, newest first · times in UTC</caption>
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Strategy</th>
                  <th scope="col">Source</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Admitted (UTC)</th>
                  <th scope="col">Hypothesis</th>
                  <th scope="col">Envelope</th>
                  <th scope="col" class="num">Evidence trades</th>
                  <th scope="col" class="num">Gaps</th>
                  <th scope="col">Known (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (a of rows(); track a.id) {
                  <tr [attr.data-testid]="'sd-a-row-' + a.id">
                    <th scope="row">
                      <a
                        [routerLink]="[area, 'admissions', a.id]"
                        [attr.data-testid]="'sd-a-link-' + a.id"
                        >#{{ a.id }} v{{ a.version }}</a
                      >
                      @if (a.backfilled) {
                        <span class="sd-sub"
                          ><rk-chip tone="warn" label="Backfilled" size="sm"
                        /></span>
                      }
                    </th>
                    <td>
                      <a
                        [routerLink]="[area, 'strategies', a.strategyId]"
                        [queryParams]="asOfQuery()"
                        [attr.data-testid]="'sd-a-strategy-' + a.id"
                        >{{ strategyOf(a) }}</a
                      >
                      @if (a.rehabilitationId) {
                        <a
                          class="sd-sub"
                          [routerLink]="[area, 'rehabilitations', a.rehabilitationId]"
                          >rehabilitation #{{ a.rehabilitationId }}</a
                        >
                      }
                    </td>
                    <td>
                      {{ label(a.source) }}
                      @if (a.sourceDetail) {
                        <span class="sd-sub">{{ a.sourceDetail }}</span>
                      }
                    </td>
                    <td
                      ><rk-chip
                        [tone]="a.stage === 'Admitted' ? 'ok' : 'info'"
                        [label]="a.stage"
                        size="sm"
                    /></td>
                    <td class="num">{{
                      a.admittedAtUtc ? stamp(a.admittedAtUtc) : 'candidate'
                    }}</td>
                    <td>
                      @if (a.hypothesis) {
                        <span class="sd-clamp" [attr.title]="a.hypothesis"
                          >“{{ a.hypothesis }}”</span
                        >
                      } @else {
                        <rk-chip tone="neutral" label="Not stated" size="sm" />
                      }
                    </td>
                    <td>
                      <span class="sd-chips">
                        {{ words(a.envelopeBasis) }}
                        <rk-chip
                          [tone]="usable(a) ? 'ok' : 'warn'"
                          [label]="usable(a) ? 'Usable' : 'Not usable'"
                          size="sm"
                        />
                      </span>
                    </td>
                    <td class="num" [attr.title]="tradesReason(a)">{{ trades(a) }}</td>
                    <td class="num" [attr.title]="gapText(a)">
                      @if (gaps(a)) {
                        <rk-chip tone="warn" [label]="gaps(a)" kind="count" size="sm" />
                      } @else {
                        0
                      }
                    </td>
                    <td class="num">{{ stamp(a.knownAtUtc) }}</td>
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
          noun="records"
          [busy]="loading()"
          testId="sd-a-pager"
          (go)="goPage($event)"
        />
      </rk-section>
    </rk-page-shell>
  `,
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
})
export class SdAdmissionsPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly words = words;
  readonly sources = ADMISSION_SOURCES;
  readonly stages = ADMISSION_STAGES;
  readonly pageSize = PAGE_SIZE;
  strategy = '';
  source = '';
  stage = '';
  backfilled = '';
  asOf = '';
  readonly page = signal(1);
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<PagedData<StrategyAdmission>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? null);
  readonly asOfQuery = computed(() => asOfParams(this.appliedAsOf()));

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    this.strategy = q?.get('strategyId') ?? '';
    this.source = q?.get('source') ?? '';
    this.stage = q?.get('stage') ?? '';
    const bf = q?.get('backfilled') ?? '';
    this.backfilled = bf === 'true' || bf === 'false' ? bf : '';
    const a = asOfIso(q?.get('asOf'));
    this.asOf = a ? a.slice(0, 16) : '';
    this.page.set(Math.max(1, Number(q?.get('page')) || 1));
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('admissions')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  label(s: string): string {
    return spaced(s);
  }
  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  usable(a: StrategyAdmission): boolean {
    return !!envelopeOf(a)?.usable;
  }
  trades(a: StrategyAdmission): string {
    // Unknown is "unknown", never 0 (release fix).
    const n = evidenceTradesOf(a).value;
    return n === null ? 'unknown' : num(n);
  }
  /** The engine's reason a count is unknown (a tooltip on "unknown"). */
  tradesReason(a: StrategyAdmission): string | null {
    return evidenceTradesOf(a).reason;
  }
  strategyOf(a: StrategyAdmission): string {
    return strategyLabel(a.strategyId, a.strategyName, a.strategySymbol, a.strategyNameState);
  }
  gaps(a: StrategyAdmission): number {
    return stringsOf(a.evidenceGaps).length;
  }
  gapText(a: StrategyAdmission): string | null {
    const g = stringsOf(a.evidenceGaps);
    return g.length ? g.join('\n') : null;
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
          source: this.source || null,
          stage: this.stage || null,
          backfilled: this.backfilled || null,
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
      .admissions({
        strategyId: s ? Number(s) : null,
        source: this.source || null,
        stage: this.stage || null,
        backfilled: this.backfilled === '' ? null : this.backfilled === 'true',
        asOf,
        currentPage: this.page(),
        itemCountPerPage: PAGE_SIZE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(
            r,
            'The engine refused the admission records.',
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
          const next = failureState<PagedData<StrategyAdmission>>(
            e,
            'Could not load the admission records.',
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
