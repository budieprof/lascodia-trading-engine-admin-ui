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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  num,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  FC_AREA,
  PREDICTOR_STATUS_TEXT,
  PARITY_TEXT,
  TIMING_TEXT,
  equivalentsText,
  isoOf,
  localOf,
  parityState,
  predictorState,
  studyIdOfKey,
  timingState,
  trialsText,
} from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';
import { FEATURE_KINDS, type FeatureCatalogEntrySummary } from '../../types/feature.types';

const PAGE = 50;

/**
 * The catalogue (`entries/list`): which features exist (for this kind / market / instant) and which can be trusted as
 * predictors. Filtered by kind, timing, symbol, timeframe and text; current versions by default, every version on
 * request, or the version current AS OF an instant (NFR-X02). Every filter, the page and the as-of live in the URL
 * (read and written), so other areas deep-link a filtered view. The engine filters and counts; the console never
 * derives a total from the rows it was sent. Equivalents read the engine's scan state: "not scanned" is never shown as 0.
 */
@Component({
  selector: 'app-feature-entries',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkChipComponent,
    RkStateComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkFactGridComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss'],
  styles: [
    `
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 8px 10px;
        min-width: 0;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .filters .check {
        flex-direction: row;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        color: var(--text-primary);
      }
      .filters .sep {
        align-self: stretch;
        width: 1px;
        background: var(--rk-hairline, var(--border));
      }
      .bad {
        color: var(--rk-tone-bad);
        font-size: 12px;
      }
      .hint {
        margin: 0;
        padding: 6px 14px;
        font-size: 12px;
        color: var(--text-secondary);
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .rk-table-wrap {
        overflow: auto;
        max-height: 70vh;
      }
      .rk-table-wrap:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: -2px;
      }
      .rk-table td,
      .rk-table th {
        white-space: nowrap;
      }
      .rk-table td.name {
        white-space: normal;
        min-width: 160px;
      }
      code,
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      a:not(.btn):not(.rk-chip) {
        color: var(--accent);
        /* Links in text look like links (WCAG 1.4.1): a quiet underline, firmer on hover. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      a:not(.btn):not(.rk-chip):hover {
        text-decoration-color: currentColor;
      }
      a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
      .muted {
        color: var(--text-secondary);
      }
      .pager {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 12px;
        padding: 8px 14px;
        border-top: 1px solid var(--rk-hairline, var(--border));
        font-size: 12px;
      }
      .stale {
        margin: 0;
        padding: 6px 14px;
        font-size: 12px;
        border-bottom: 1px solid color-mix(in srgb, var(--rk-tone-warn) 45%, transparent);
        background: color-mix(in srgb, var(--rk-tone-warn) 6%, transparent);
      }
      .detail-links {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        margin: 12px 0 0;
        font-size: 12.5px;
      }
      .sk {
        padding: 12px 14px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="SMX · Feature catalogue"
      title="Catalogue"
      lede="Which features exist for this kind, market or instant — and which can be trusted as predictors. The timing class is decided by code; a diagnostic is never evaluated as a predictor."
      testId="fc-ent-shell"
    >
      <ng-container rkStatus>
        @if (appliedAsOf(); as at) {
          <span data-testid="fc-ent-asof-chip"
            ><rk-chip tone="warn" [label]="'Viewing as known at ' + stamp(at)"
          /></span>
          <button type="button" class="btn btn-sm" (click)="backToNow()" data-testid="fc-ent-now">
            Back to now
          </button>
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(state().status === 'ready')" />
      </ng-container>

      <rk-section
        title="Features"
        [count]="state().data ? total() : null"
        countNoun="feature versions"
        [flush]="true"
        [hint]="sectionHint()"
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter the catalogue">
          <label>
            Kind
            <select class="input" name="kind" [(ngModel)]="kind" data-testid="fc-ent-kind">
              <option value="">Any</option>
              @for (k of kinds; track k) {
                <option [value]="k">{{ k }}</option>
              }
            </select>
          </label>
          <label [title]="diagnosticHint">
            Timing
            <select class="input" name="timing" [(ngModel)]="timing" data-testid="fc-ent-timing">
              <option value="">Any</option>
              <option value="Predictor">Predictor</option>
              <option value="Diagnostic">Diagnostic (never a predictor)</option>
            </select>
          </label>
          <label>
            Name or key contains
            <input
              class="input"
              name="search"
              type="search"
              [(ngModel)]="search"
              maxlength="200"
              data-testid="fc-ent-search"
            />
          </label>
          <label>
            Symbol
            <input
              class="input"
              name="symbol"
              [(ngModel)]="symbol"
              maxlength="20"
              size="8"
              data-testid="fc-ent-symbol"
            />
          </label>
          <label>
            Timeframe
            <input
              class="input"
              name="tf"
              [(ngModel)]="timeframe"
              maxlength="10"
              size="5"
              data-testid="fc-ent-tf"
            />
          </label>
          <span class="sep" aria-hidden="true"></span>
          <label>
            As of (UTC)
            <input
              class="input"
              type="datetime-local"
              name="asOf"
              [(ngModel)]="asOf"
              data-testid="fc-ent-asof"
            />
          </label>
          <label class="check">
            <input type="checkbox" name="all" [(ngModel)]="allVersions" data-testid="fc-ent-all" />
            Every version
          </label>
          <button type="submit" class="btn btn-sm" data-testid="fc-ent-apply">Apply</button>
          @if (problem()) {
            <span class="bad" role="alert">{{ problem() }}</span>
          }
        </form>

        @if (refreshError(); as e) {
          <p class="stale" role="status" data-testid="fc-ent-stale">
            Could not refresh — the rows below are from the last answer. {{ e }}
            <button type="button" class="btn btn-sm" (click)="load(true)">Retry</button>
          </p>
        }

        @if (state().status === 'loading') {
          <div class="sk"
            ><rk-skeleton shape="table" [count]="8" label="Loading the catalogue…"
          /></div>
        } @else if (state().status !== 'ready') {
          <div class="sk">
            <rk-state
              [panel]="state()"
              permission="smx.read"
              why="the catalogue is an smx.read view"
              emptyText="No feature matches this filter. The catalogue builds itself from Studio, symbolic and vector sources; declared features appear once declared."
              (retry)="load()"
            />
          </div>
        }

        @if (rows().length) {
          <rk-split-view
            [open]="!!selected()"
            [title]="selected()?.displayName ?? 'Feature'"
            [eyebrow]="
              selected() ? 'Feature · ' + selected()!.kind + ' · v' + selected()!.version : null
            "
            testId="fc-ent-detail"
            (closed)="selected.set(null)"
          >
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Catalogue entries table"
            >
              <table class="rk-table" data-testid="fc-ent-table">
                <caption class="sr-only">
                  Catalogue entries: name, key, kind, version, timing, predictor status, serving,
                  equivalents and search trials
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Feature</th>
                    <th scope="col">Key</th>
                    <th scope="col">Kind</th>
                    <th scope="col" class="num">Version</th>
                    <th scope="col">Timing</th>
                    <th scope="col">Predictor status</th>
                    <th scope="col">Serving</th>
                    <th scope="col" class="num">Equivalents</th>
                    <th scope="col" class="num">Search trials</th>
                    <th scope="col">Trial family</th>
                    <th scope="col">Market</th>
                    <th scope="col">Known (UTC)</th>
                    <th scope="col"><span class="sr-only">Preview</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of rows(); track e.id) {
                    <tr [attr.data-testid]="'fc-ent-row-' + e.id">
                      <td class="name">
                        <a
                          [routerLink]="[area, 'entries', e.id]"
                          [attr.data-testid]="'fc-ent-link-' + e.id"
                          >{{ e.displayName }}</a
                        >
                      </td>
                      <td
                        ><code>{{ e.featureKey }}</code></td
                      >
                      <td>{{ e.kind }}</td>
                      <td class="num">
                        v{{ e.version }}
                        @if (!e.isCurrent) {
                          <rk-chip tone="neutral" label="superseded" size="sm" />
                        }
                      </td>
                      <td><rk-chip [state]="timing$(e.timingClass)" size="sm" /></td>
                      <td><rk-chip [state]="predictor$(e.predictorStatus)" size="sm" /></td>
                      <td><rk-chip [state]="parity$(e.servingParity)" size="sm" /></td>
                      <td
                        class="num"
                        [attr.data-testid]="'fc-ent-eq-' + e.id"
                        [attr.title]="
                          e.equivalentsState === 'notScanned'
                            ? 'Not scanned for equivalents yet: nothing is known about them.'
                            : null
                        "
                      >
                        @if (e.equivalents > 0) {
                          <a
                            [routerLink]="[area, 'equivalences']"
                            [queryParams]="{ featureKey: e.featureKey }"
                            [attr.aria-label]="e.equivalents + ' equivalents of ' + e.displayName"
                            >{{ eq(e) }}</a
                          >
                        } @else {
                          <span class="muted">{{ eq(e) }}</span>
                        }
                      </td>
                      <td class="num">{{ trials(e.searchTrials) }}</td>
                      <td>
                        @if (e.trialFamily) {
                          <code>{{ e.trialFamily }}</code>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>{{ e.symbol ? e.symbol + ' ' + (e.timeframe ?? '') : 'any symbol' }}</td>
                      <td class="num">{{ day(e.knownAtUtc) }}</td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-sm btn-ghost"
                          [attr.aria-label]="'Preview ' + e.displayName"
                          (click)="selected.set(e)"
                          [attr.data-testid]="'fc-ent-preview-' + e.id"
                        >
                          Preview
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div rkDetail>
              @if (selected(); as e) {
                <rk-fact-grid [facts]="factsOf(e)" [columns]="2" />
                <p class="muted">{{ timingText[e.timingClass] ?? '' }}</p>
                <div class="detail-links">
                  <a [routerLink]="[area, 'entries', e.id]" data-testid="fc-ent-detail-open"
                    >Open feature</a
                  >
                  <a
                    [routerLink]="[area, 'evaluations']"
                    [queryParams]="{ featureKey: e.featureKey }"
                    >Its evaluations</a
                  >
                  <a
                    [routerLink]="[area, 'equivalences']"
                    [queryParams]="{ featureKey: e.featureKey }"
                    >Its equivalences</a
                  >
                  @if (studyOf(e); as sid) {
                    <a [routerLink]="['/research-studio', sid]">Studio study #{{ sid }}</a>
                  }
                  @if (e.kind === 'Symbolic') {
                    <a routerLink="/ml-models/symbolic-features">Symbolic features</a>
                  }
                </div>
              }
            </div>
          </rk-split-view>
          <div class="pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() <= 1"
              (click)="go(page() - 1)"
            >
              Previous
            </button>
            <span data-testid="fc-ent-total"
              >{{ range() }} of {{ num(total()) }} feature versions visible to you · page
              {{ page() }} of {{ pages() }}</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="page() >= pages()"
              (click)="go(page() + 1)"
            >
              Next
            </button>
          </div>
        }
      </rk-section>
    </rk-page-shell>
  `,
})
export class FeatureEntriesPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly statusStore = inject(FeatureStatusStore, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = FC_AREA;
  readonly kinds = FEATURE_KINDS;
  readonly num = num;
  readonly timingText = TIMING_TEXT;
  readonly diagnosticHint =
    'A diagnostic depends on something observed after the decision: never evaluated as a predictor.';
  readonly size = PAGE;
  kind = '';
  timing = '';
  symbol = '';
  timeframe = '';
  search = '';
  asOf = '';
  allVersions = false;
  readonly page = signal(1);
  /** The as-of the rows were read at (ISO), null = now. */
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly refreshError = signal<string | null>(null);
  readonly selected = signal<FeatureCatalogEntrySummary | null>(null);
  readonly state = signal<PanelState<PagedData<FeatureCatalogEntrySummary>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  sectionHint(): string {
    return `${this.allVersions ? 'Every version' : 'Current versions'}${this.appliedAsOf() ? ' as current then' : ''} · visible to you (a private study’s features are in no list or count).`;
  }
  readonly range = computed(() => {
    const n = this.rows().length;
    if (!n) return '0';
    const from = (this.page() - 1) * PAGE + 1;
    return `${num(from)}–${num(from + n - 1)}`;
  });

  ngOnInit(): void {
    const q = this.route?.snapshot?.queryParamMap;
    const k = q?.get('kind');
    if (k && (FEATURE_KINDS as readonly string[]).includes(k)) this.kind = k;
    const t = q?.get('timing');
    if (t === 'Predictor' || t === 'Diagnostic') this.timing = t;
    this.search = (q?.get('search') ?? '').slice(0, 200);
    this.symbol = (q?.get('symbol') ?? '').slice(0, 20);
    this.timeframe = (q?.get('timeframe') ?? '').slice(0, 10);
    this.allVersions = q?.get('all') === 'true';
    const at = q?.get('asOf');
    if (at) {
      this.asOf = localOf(at);
      if (!this.asOf)
        this.problem.set('The as-of in the address is not a date and time; showing now.');
    }
    const p = Number(q?.get('page'));
    if (Number.isInteger(p) && p > 1) this.page.set(p);
    this.statusStore?.ensure();
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  timing$(t: string) {
    return timingState(t);
  }
  predictor$(p: string) {
    return predictorState(p);
  }
  parity$(p: string) {
    return parityState(p);
  }
  trials(n: number | null): string {
    return n === null ? trialsText(null) : num(n);
  }
  /** The engine's scan state decides: "not scanned" vs "none found" (UX gaps 2026-12-23). */
  eq(e: FeatureCatalogEntrySummary): string {
    return equivalentsText(e);
  }
  studyOf(e: FeatureCatalogEntrySummary): number | null {
    return studyIdOfKey(e.featureKey);
  }
  stamp(iso: string): string {
    return utcStamp(iso);
  }
  day(iso: string | null): string {
    return iso ? utcStamp(iso).replace(' UTC', '') : '—';
  }

  factsOf(e: FeatureCatalogEntrySummary): RkFact[] {
    return [
      { label: 'Key', value: e.featureKey, mono: true, wide: true },
      {
        label: 'Kind',
        value: e.kind,
        aside: `version ${e.version}${e.isCurrent ? ', current' : ', superseded'}`,
      },
      { label: 'Timing', value: null, state: timingState(e.timingClass) },
      {
        label: 'Predictor status',
        value: PREDICTOR_STATUS_TEXT[e.predictorStatus] ?? e.predictorStatus,
      },
      { label: 'Serving', value: PARITY_TEXT[e.servingParity] ?? e.servingParity },
      { label: 'Market', value: e.symbol ? `${e.symbol} ${e.timeframe ?? ''}` : 'any symbol' },
      { label: 'Equivalents', value: this.eq(e) },
      {
        label: 'Search trials',
        value: trialsText(e.searchTrials),
        aside: e.trialFamily ?? undefined,
      },
      { label: 'Recorded name', value: e.name, mono: true },
      { label: 'Known', value: utcStamp(e.knownAtUtc) },
    ];
  }

  apply(): void {
    if (this.asOf.trim() && !isoOf(this.asOf)) {
      this.problem.set('As of is a date and time (UTC).');
      return;
    }
    this.problem.set(null);
    this.page.set(1);
    this.writeUrl();
    this.load();
  }

  backToNow(): void {
    this.asOf = '';
    this.page.set(1);
    this.writeUrl();
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.writeUrl();
    this.load();
  }

  /** Filters, page and as-of into the query string (defaults omitted), so Back and deep links keep the view. */
  private writeUrl(): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          kind: this.kind || null,
          timing: this.timing || null,
          search: this.search.trim() || null,
          symbol: this.symbol.trim().toUpperCase() || null,
          timeframe: this.timeframe.trim() || null,
          asOf: isoOf(this.asOf),
          all: this.allVersions ? true : null,
          page: this.page() > 1 ? this.page() : null,
        },
      })
      .catch(() => undefined);
  }

  load(quiet = false): void {
    const had = this.state().status === 'ready';
    const asOf = isoOf(this.asOf);
    this.loading.set(true);
    if (!quiet || !had) this.state.set(LOADING);
    this.api
      .entries({
        kind: this.kind || null,
        timing: this.timing || null,
        symbol: this.symbol.trim().toUpperCase() || null,
        timeframe: this.timeframe.trim() || null,
        search: this.search.trim() || null,
        currentOnly: !this.allVersions,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(
            r,
            'The engine refused the catalogue filter.',
            (d) => !d?.data?.length,
          );
          if (quiet && had && next.status !== 'ready' && next.status !== 'empty') {
            this.refreshError.set(next.message);
            return;
          }
          this.refreshError.set(null);
          this.appliedAsOf.set(asOf);
          this.state.set(next);
        },
        error: (e) => {
          this.loading.set(false);
          const next = failureState<PagedData<FeatureCatalogEntrySummary>>(
            e,
            'Could not load the catalogue.',
          );
          if (quiet && had) {
            this.refreshError.set(next.message);
            return;
          }
          this.state.set(next);
        },
      });
  }
}
