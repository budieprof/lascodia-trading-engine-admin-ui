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
  signed,
  utcStamp,
  type RkFact,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { FC_AREA, equivalenceText, isoOf, labelledFacts, localOf } from '../../model/feature-logic';
import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';
import type { FeatureEquivalence } from '../../types/feature.types';

const PAGE = 50;

/**
 * Equivalences (`equivalences/list`): which features carry the same information, on what evidence and population.
 * Identical definitions (name-free canonical form) or the same ranking (Spearman |ρ| ≥ 0.95 on ≥ 250 rows) — REPORTED,
 * never merged: both features keep their own entry and history. Filters, the page and the as-of live in the URL. An
 * empty answer never claims novelty unless a scan is known to have run ("Never scanned — coverage unknown").
 */
@Component({
  selector: 'app-feature-equivalences',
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
      .bad {
        color: var(--rk-tone-bad);
        font-size: 12px;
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
      code {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
      }
      .num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .muted {
        color: var(--text-secondary);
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
        background: color-mix(in srgb, var(--rk-tone-warn) 6%, transparent);
      }
      .sk {
        padding: 12px 14px;
      }
      .detail-links {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 14px;
        margin: 12px 0 0;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="SMX · Feature catalogue"
      title="Equivalences"
      lede="Which features carry the same information, on what evidence and population. Reported, never merged: both features keep their own entry and history."
      [asOf]="scanAt() || undefined"
      [source]="scanSource()"
      testId="fc-eq-shell"
    >
      <ng-container rkStatus>
        @if (appliedAsOf(); as at) {
          <rk-chip tone="warn" [label]="'Viewing as known at ' + stamp(at)" />
          <button type="button" class="btn btn-sm" (click)="backToNow()" data-testid="fc-eq-now">
            Back to now
          </button>
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="loading()" (refresh)="load(state().status === 'ready')" />
      </ng-container>

      <rk-section
        title="Equivalent pairs"
        [count]="state().data ? total() : null"
        countNoun="equivalences"
        [flush]="true"
        hint="Identical definition (name-free canonical form) or the same ranking: Spearman |ρ| ≥ 0.95 on at least 250 common rows. A mirror image is ρ ≤ −0.95."
      >
        <form rkToolbar class="filters" (ngSubmit)="apply()" aria-label="Filter equivalences">
          <label>
            Feature key
            <input
              class="input"
              name="key"
              maxlength="300"
              [(ngModel)]="featureKey"
              data-testid="fc-eq-key"
            />
          </label>
          <label>
            Method
            <select class="input" name="method" [(ngModel)]="method" data-testid="fc-eq-method">
              <option value="">Any</option>
              <option value="Definition">Definition</option>
              <option value="RankCorrelation">Rank correlation</option>
            </select>
          </label>
          <label>
            As of (UTC)
            <input
              class="input"
              type="datetime-local"
              name="asOf"
              [(ngModel)]="asOf"
              data-testid="fc-eq-asof"
            />
          </label>
          <label class="check">
            <input
              type="checkbox"
              name="renamed"
              [(ngModel)]="renamedOnly"
              data-testid="fc-eq-renamed"
            />
            Renamed copies only
          </label>
          <button type="submit" class="btn btn-sm" data-testid="fc-eq-apply">Apply</button>
          @if (problem()) {
            <span class="bad" role="alert">{{ problem() }}</span>
          }
        </form>

        @if (refreshError(); as e) {
          <p class="stale" role="status" data-testid="fc-eq-stale">
            Could not refresh — the rows below are from the last answer. {{ e }}
            <button type="button" class="btn btn-sm" (click)="load(true)">Retry</button>
          </p>
        }

        @if (state().status === 'loading') {
          <div class="sk"
            ><rk-skeleton shape="table" [count]="6" label="Loading equivalences…"
          /></div>
        } @else if (state().status === 'empty') {
          <div class="sk">
            <rk-state status="empty" [title]="emptyTitle()" [emptyText]="emptyText()" />
          </div>
        } @else if (state().status !== 'ready') {
          <div class="sk">
            <rk-state
              [panel]="state()"
              permission="smx.read"
              why="equivalences are an smx.read view"
              (retry)="load()"
            />
          </div>
        }

        @if (rows().length) {
          <rk-split-view
            [open]="!!selected()"
            [title]="selected() ? 'Equivalence #' + selected()!.id : 'Equivalence'"
            eyebrow="Equivalence · reported, never merged"
            testId="fc-eq-detail"
            (closed)="selected.set(null)"
          >
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Equivalences table">
              <table class="rk-table" data-testid="fc-eq-table">
                <caption class="sr-only">
                  Equivalent feature pairs with their method, statistic and population, newest first
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Feature A</th>
                    <th scope="col">Feature B</th>
                    <th scope="col">Method</th>
                    <th scope="col" class="num">ρ (Spearman)</th>
                    <th scope="col">Mirror</th>
                    <th scope="col">Renamed</th>
                    <th scope="col">Market</th>
                    <th scope="col">Population (UTC)</th>
                    <th scope="col" class="num">Rows</th>
                    <th scope="col">Known (UTC)</th>
                    <th scope="col"><span class="sr-only">Detail</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of rows(); track e.id) {
                    <tr [attr.data-testid]="'fc-eq-row-' + e.id" [title]="text(e)">
                      <td>
                        <a
                          [routerLink]="[area, 'entries', e.entryIdA]"
                          [attr.data-testid]="'fc-eq-link-a-' + e.id"
                          ><code>{{ e.featureKeyA }}</code></a
                        >
                      </td>
                      <td>
                        <a
                          [routerLink]="[area, 'entries', e.entryIdB]"
                          [attr.data-testid]="'fc-eq-link-b-' + e.id"
                          ><code>{{ e.featureKeyB }}</code></a
                        >
                      </td>
                      <td>
                        <rk-chip
                          [tone]="e.method === 'Definition' ? 'accent' : 'info'"
                          [label]="
                            e.method === 'Definition' ? 'Identical definition' : 'Same ranking'
                          "
                          size="sm"
                        />
                      </td>
                      <td class="num">{{ e.method === 'Definition' ? '—' : rho(e.statistic) }}</td>
                      <td>{{ e.inverse ? 'mirror image' : '—' }}</td>
                      <td>
                        @if (e.renamed) {
                          <rk-chip tone="info" label="renamed copy" size="sm" />
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>{{
                        e.symbol ? e.symbol + ' ' + (e.timeframe ?? '') : 'the definition itself'
                      }}</td>
                      <td>
                        @if (e.populationFromUtc || e.populationToUtc) {
                          {{ day(e.populationFromUtc) }} – {{ day(e.populationToUtc) }}
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td class="num">{{ e.symbol ? num(e.rows) : '—' }}</td>
                      <td class="num">{{ stampNoUtc(e.knownAtUtc) }}</td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-sm btn-ghost"
                          [attr.aria-label]="'Detail of equivalence ' + e.id"
                          (click)="selected.set(e)"
                        >
                          Detail
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div rkDetail>
              @if (selected(); as e) {
                <p>{{ text(e) }}{{ e.renamed ? ' — a renamed copy' : '' }}.</p>
                <rk-fact-grid [facts]="detailFacts(e)" [columns]="2" />
                <div class="detail-links">
                  <a [routerLink]="[area, 'entries', e.entryIdA]">Open {{ e.featureKeyA }}</a>
                  <a [routerLink]="[area, 'entries', e.entryIdB]">Open {{ e.featureKeyB }}</a>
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
            <span data-testid="fc-eq-total"
              >{{ num(total()) }} equivalences · page {{ page() }} of {{ pages() }}</span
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
export class FeatureEquivalencesPageComponent implements OnInit {
  private readonly api = inject(FeatureApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly activity = inject(FeatureActivityService, { optional: true });
  private readonly shared = inject(FeatureStatusStore, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  /** The area's status read (the shell's), or this page's own: the empty state needs the last scan. */
  readonly statusStore = this.shared ?? new FeatureStatusStore(this.api);

  readonly area = FC_AREA;
  readonly num = num;
  featureKey = '';
  method = '';
  asOf = '';
  renamedOnly = false;
  readonly page = signal(1);
  readonly appliedAsOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly refreshError = signal<string | null>(null);
  readonly selected = signal<FeatureEquivalence | null>(null);
  readonly state = signal<PanelState<PagedData<FeatureEquivalence>>>(LOADING);
  readonly rows = computed(() => this.state().data?.data ?? []);
  readonly total = computed(() => this.state().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE)));
  /** The last scan: undefined = not known on this page yet, null = never scanned. */
  readonly scanAt = computed<string | null | undefined>(() => {
    const s = this.statusStore.status();
    return s ? s.lastScanAtUtc : undefined;
  });
  readonly scanSource = computed(() => {
    const at = this.scanAt();
    if (at === null) return 'the equivalence scan has never run';
    return at ? 'last equivalence scan (engine status)' : null;
  });
  readonly emptyTitle = computed(() => {
    const at = this.scanAt();
    if (at === null) return 'Never scanned — coverage unknown';
    if (at === undefined) return 'No equivalence for this filter';
    return `No equivalence — last scan ${utcStamp(at)}`;
  });
  readonly emptyText = computed(() => {
    const at = this.scanAt();
    if (at === null)
      return 'The equivalence scan has not run yet, so nothing is known about equivalents: this is not a claim of novelty.';
    if (at === undefined)
      return 'Whether the equivalence scan has run is not known here (see Status & coverage); no novelty is claimed.';
    return 'On the populations that scan covered, no feature in this filter has an equivalent.';
  });

  ngOnInit(): void {
    const q = this.route?.snapshot?.queryParamMap;
    this.featureKey = (q?.get('featureKey') ?? '').slice(0, 300);
    const m = q?.get('method');
    if (m === 'Definition' || m === 'RankCorrelation') this.method = m;
    this.renamedOnly = q?.get('renamed') === 'true';
    const at = q?.get('asOf');
    if (at) {
      this.asOf = localOf(at);
      if (!this.asOf)
        this.problem.set('The as-of in the address is not a date and time; showing now.');
    }
    const p = Number(q?.get('page'));
    if (Number.isInteger(p) && p > 1) this.page.set(p);
    this.load();
    if (this.activity) {
      const sub = this.activity.changes().subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  text(e: FeatureEquivalence): string {
    return equivalenceText(e.method, e.statistic, e.inverse);
  }
  rho(v: number | null): string {
    return signed(v, '', 3);
  }
  day(iso: string | null): string {
    return iso ? utcStamp(iso, false) : '—';
  }
  stamp(iso: string): string {
    return utcStamp(iso);
  }
  stampNoUtc(iso: string): string {
    return utcStamp(iso).replace(' UTC', '');
  }

  detailFacts(e: FeatureEquivalence): RkFact[] {
    const detail = labelledFacts(e.detail).map((f) => ({ label: f.label, value: f.value }));
    return [
      {
        label: 'Method',
        value: e.method === 'Definition' ? 'Identical definition' : 'Same ranking (Spearman)',
      },
      {
        label: 'ρ',
        value: e.method === 'Definition' ? null : this.rho(e.statistic),
        empty: 'not applicable',
      },
      {
        label: 'Market',
        value: e.symbol ? `${e.symbol} ${e.timeframe ?? ''}` : 'the definition itself',
      },
      {
        label: 'Population',
        value:
          e.populationFromUtc || e.populationToUtc
            ? `${this.day(e.populationFromUtc)} – ${this.day(e.populationToUtc)}`
            : null,
        empty: 'not a data population',
      },
      { label: 'Rows', value: e.symbol ? num(e.rows) : null, empty: 'not a data comparison' },
      { label: 'Known', value: utcStamp(e.knownAtUtc) },
      ...detail,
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

  private writeUrl(): void {
    void this.router
      .navigate([], {
        replaceUrl: true,
        queryParams: {
          featureKey: this.featureKey.trim() || null,
          method: this.method || null,
          renamed: this.renamedOnly ? true : null,
          asOf: isoOf(this.asOf),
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
      .equivalences({
        featureKey: this.featureKey.trim() || null,
        method: this.method || null,
        renamedOnly: this.renamedOnly,
        asOf,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const next = envelopeState(r, 'The engine refused the filter.', (d) => !d?.data?.length);
          if (quiet && had && next.status !== 'ready' && next.status !== 'empty') {
            this.refreshError.set(next.message);
            return;
          }
          this.refreshError.set(null);
          this.appliedAsOf.set(asOf);
          this.state.set(next);
          // An empty answer needs the last scan to say "never scanned" instead of claiming novelty.
          if (next.status === 'empty') this.statusStore.ensure();
        },
        error: (e) => {
          this.loading.set(false);
          const next = failureState<PagedData<FeatureEquivalence>>(
            e,
            'Could not load the equivalences.',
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
