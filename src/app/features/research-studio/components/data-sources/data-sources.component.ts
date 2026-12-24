import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { ColDef } from 'ag-grid-community';
import { type Observable, catchError, map, throwError } from 'rxjs';

import {
  ApiError,
  type PagedData,
  type PagerRequest,
  type ResponseData,
} from '@core/api/api.types';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';
import { rkDateCol, rkNumberCol, rkTextCol, utcStamp } from '@shared/components/research-kit';

import { failureState, type PanelState } from '../../model/panel-state';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import {
  type DataSourceSort,
  DEFAULT_SOURCE_SORT,
  type SourcesPageView,
  lastCandle,
  sameSourceSort,
  sourceRowId,
  sourceSortKeyOf,
  sourceSortText,
  sourcesGridPage,
  storedHistory,
  storedHistoryText,
  storedSpanDays,
  timeframesStored,
} from '../../model/data-coverage';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import {
  DATA_SOURCE_SORT_TIMEFRAMES,
  type DataSourceSortTimeframe,
  type StudyDataSource,
  type StudyDataSources,
} from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/** The grid waits this long after the last keystroke before asking the engine (`app-data-table`'s own debounce). */
export const DATA_SOURCES_DEBOUNCE_MS = 300;

/**
 * W3 `GET data-sources` — every instrument the organisation's studies can read, with its identity (asset class, price
 * basis, feed, settlement currency, calendar, time zone, pip size) — searched and paged BY THE ENGINE
 * (`?search=&currentPage=&itemCountPerPage=`: case-insensitive "contains", separators ignored, exact match first), shown in
 * the shared server-paged grid (`app-data-table` compact + column chooser; follow-up 2026-12-23). The console never
 * filters a capped list: the grid debounces typing, aborts the previous request and pages on the engine's total. An
 * older engine that answers the whole list without a pager is paged locally (its own limit) and says so.
 * Gaps round 2: the ENGINE sorts the whole searched list (`sortBy` = symbol | timeframes | coverage | lastUpdate,
 * `sortDirection`, `sortTimeframe` for the coverage keys); exactly those columns are sortable, the grid shows the engine's
 * order (no client re-sort of the page) and the sort is kept in the page URL (`?dsSort=&dsDir=&dsTf=`).
 * Each successful answer is emitted (`loaded`): the Data tab reads side-input kinds and economic countries from it.
 */
@Component({
  selector: 'app-rs-data-sources',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, DataTableComponent, PanelStateComponent],
  template: `
    <section class="panel" aria-labelledby="rs-ds-title" data-testid="rs-data-sources">
      <header class="panel__head">
        <h3 id="rs-ds-title">Data sources</h3>
        <button type="button" class="btn btn-sm" (click)="reload()" data-testid="rs-ds-refresh">
          Refresh
        </button>
      </header>
      <p id="rs-ds-search-hint" class="small muted">
        Search in the grid's box: the engine searches every instrument (separators ignored: EUR/USD
        finds EURUSD), exact matches first, and pages the answer.
      </p>
      @if (studySymbol()) {
        <p class="small" data-testid="rs-ds-study-coverage">
          @if (studyCoverage(); as c) {
            Stored history of {{ c.symbol }}:
            @let sh = history(c);
            @if (sh.kind === 'spans') {
              @for (t of sh.spans; track t.timeframe) {
                <span class="tag"
                  >{{ t.timeframe }} {{ t.first ? (t.first | rsUtc: 'MMM y') : '—' }} →
                  {{ t.last ? (t.last | rsUtc: 'd MMM y') : '—' }}</span
                >
              }
            } @else if (sh.kind === 'none') {
              none stored.
            } @else {
              not reported by this engine.
            }
          } @else {
            <button
              type="button"
              class="btn btn-sm"
              (click)="loadStudyCoverage()"
              data-testid="rs-ds-study-coverage-load"
            >
              Show the stored history of {{ studySymbol() }}
            </button>
            @if (coverageError()) {
              <span class="warn" role="alert">{{ coverageError() }}</span>
            }
          }
        </p>
      }
      <!-- Follow-up (2026-12-23): the shared server-paged grid (compact, column chooser). The ENGINE searches, sorts
           (gaps round 2: symbol, timeframes stored, stored span and last candle on the chosen timeframe) and pages; a
           failed read is the grid's error state with Retry, never "no instrument". Without a sort the engine's search
           ranking stands (exact matches first). -->
      <p class="small">
        <label for="rs-ds-sort-tf">Span and last candle on</label>
        <select
          id="rs-ds-sort-tf"
          class="input input-sm"
          data-testid="rs-ds-sort-timeframe"
          [value]="timeframe()"
          (change)="setTimeframe($any($event.target).value)"
        >
          @for (t of timeframes; track t) {
            <option [value]="t" [selected]="t === timeframe()">{{ t }}</option>
          }
        </select>
        <span class="muted">
          Sort by Symbol, Timeframes stored, Stored span or Last candle in their column headers: the
          engine sorts every matching instrument; one with no history on the timeframe sorts last
          either way.</span
        >
      </p>
      @if (lastView(); as p) {
        <p class="small" data-testid="rs-ds-count" aria-live="polite">
          @if (p.total === 0) {
            No instrument
          } @else {
            {{ p.from }}–{{ p.to }} of {{ p.total.toLocaleString('en-GB') }} instrument(s)
          }
          @if (p.search) {
            matching “{{ p.search }}”
          }
          @if (!p.server) {
            <span class="muted">(this engine lists without a pager: paged here)</span>
          }
          @if (sortText(); as st) {
            <span data-testid="rs-ds-sorted"> · sorted by the engine: {{ st }}</span>
          }
          <span class="muted"> · read {{ readAt() }}</span>
        </p>
      }
      <!-- Before a first successful answer a failure has its own state (error with Retry, forbidden without, disabled by an
           operator, not found) instead of the grid; after one, the grid keeps its rows with a "could not refresh" bar. -->
      @if (failure(); as f) {
        @if (!last()) {
          <app-rs-panel-state [state]="f" (retry)="reload()" />
        }
      }
      <app-data-table
        [hidden]="!!failure() && !last()"
        data-testid="rs-ds-table"
        [columnDefs]="columns()"
        [fetchData]="fetch"
        [initialSort]="gridInitialSort()"
        [searchable]="true"
        density="compact"
        [columnChooser]="true"
        maxHeight="560px"
        gridLabel="Data sources"
        stateKey=""
        [rowId]="rowId"
        [emptyTitle]="emptyTitle()"
        [emptyDescription]="emptyDescription()"
        errorTitle="The data sources could not be read"
      />
      @if (last(); as d) {
        <h4>Side-input kinds</h4>
        <p class="small">
          {{ d.sideInputKinds.join(', ') || '—' }} · economic countries:
          {{ d.economicCountries.join(', ') || '—' }}
        </p>
        @if (d.externalDependencies.length) {
          <h4>Needs an external provider</h4>
          <ul class="small" data-testid="rs-ds-external">
            @for (x of d.externalDependencies; track x) {
              <li><span class="tag tag--warn">External</span> {{ x }}</li>
            }
          </ul>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class DataSourcesComponent implements OnInit {
  private readonly api = inject(StudioDataApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly grid = viewChild(DataTableComponent);

  readonly studySymbol = input('');
  /** Gaps round 2: the sort the page URL carries (`?dsSort=&dsDir=&dsTf=`), read once on init. */
  readonly initialSort = input<DataSourceSort | null>(null);
  /** Every sort the grid asks the engine for (column header or timeframe), for the page to keep in its URL. */
  readonly sortChanged = output<DataSourceSort>();
  /** Every successful answer (the Data tab reads side-input kinds and economic countries from it). */
  readonly loaded = output<StudyDataSources>();

  /** The last successful answer and how it reads as a page (count line, externals, side-input kinds). */
  readonly last = signal<StudyDataSources | null>(null);
  readonly lastView = signal<SourcesPageView | null>(null);
  /** The last read's failure as a Studio panel state (null after a successful read). */
  readonly failure = signal<PanelState<StudyDataSources> | null>(null);
  private readonly readAtIso = signal<string | null>(null);
  readonly readAt = computed(() => utcStamp(this.readAtIso()));
  readonly emptyTitle = computed(() =>
    this.lastView()?.search
      ? `No instrument matches “${this.lastView()!.search}”`
      : 'No instrument',
  );
  readonly emptyDescription = computed(() =>
    this.lastView()?.search
      ? 'The engine found no instrument for this search (separators are ignored).'
      : 'The engine lists no instruments for this organisation.',
  );

  readonly rowId = sourceRowId;
  readonly timeframes = DATA_SOURCE_SORT_TIMEFRAMES;
  /** The timeframe the span and last-candle columns read and the engine sorts them on (`sortTimeframe`). */
  readonly timeframe = signal<DataSourceSortTimeframe>('H1');
  /** The sort of the last request (what the engine was asked for). */
  readonly sort = signal<DataSourceSort>(DEFAULT_SOURCE_SORT);
  readonly sortText = computed(() => sourceSortText(this.sort()));
  /** The URL's sort for the grid header and its first request (no direction = the engine's default for the key). */
  readonly gridInitialSort = computed(() => {
    const s = this.initialSort();
    if (!s?.by) return null;
    return {
      sortBy: s.by,
      sortDirection: s.direction ?? (s.by === 'symbol' ? 'asc' : 'desc'),
    } as const;
  });

  ngOnInit(): void {
    const s = this.initialSort();
    if (!s) return;
    this.timeframe.set(s.timeframe);
    // The grid sends the header's direction: a URL without one means the engine's default for the key.
    const g = this.gridInitialSort();
    this.sort.set({ by: s.by, direction: g?.sortDirection ?? null, timeframe: s.timeframe });
  }

  /** The engine sorts; the grid must not re-sort the page it answered (ties keep the engine's order). */
  private static readonly engineOrder = { sortable: true, comparator: () => 0 } as const;

  readonly columns = computed<ColDef<StudyDataSource>[]>(() => {
    const tf = this.timeframe();
    return [
      {
        ...rkTextCol<StudyDataSource>({
          header: 'Symbol',
          field: 'symbol',
          colId: 'symbol',
          minWidth: 110,
        }),
        ...DataSourcesComponent.engineOrder,
        valueGetter: (p) =>
          p.data
            ? p.data.symbol.toUpperCase() === this.studySymbol().trim().toUpperCase()
              ? `${p.data.symbol} (this study)`
              : p.data.symbol
            : null,
        cellClass: 'rk-wrap',
        wrapText: true,
        autoHeight: true,
      },
      // Gaps round 2: the columns the engine sorts on come first (they stay in view: the grid renders the columns it shows).
      {
        ...rkNumberCol<StudyDataSource>({
          header: 'Timeframes stored',
          unit: 'n',
          colId: 'timeframes',
          get: (r) => timeframesStored(r),
          digits: 0,
          width: 120,
          tooltip: 'Timeframes with stored history (the engine sorts on this count).',
        }),
        ...DataSourcesComponent.engineOrder,
      },
      {
        ...rkNumberCol<StudyDataSource>({
          header: `Stored span on ${tf}`,
          unit: 'days',
          colId: 'coverage',
          get: (r) => storedSpanDays(r, tf),
          digits: 1,
          width: 130,
          tooltip: `First to last closed ${tf} candle stored (the engine sorts on this span).`,
        }),
        ...DataSourcesComponent.engineOrder,
      },
      {
        ...rkDateCol<StudyDataSource>({
          header: `Last candle on ${tf}`,
          colId: 'lastUpdate',
          get: (r) => lastCandle(r, tf),
          width: 170,
          tooltip: `The last closed ${tf} candle stored (the engine sorts on it).`,
        }),
        ...DataSourcesComponent.engineOrder,
      },
      {
        ...rkTextCol<StudyDataSource>({
          header: 'Stored history (UTC)',
          colId: 'history',
          get: (r) => storedHistoryText(r),
          minWidth: 220,
        }),
        cellClass: 'rk-wrap',
        wrapText: true,
        autoHeight: true,
      },
      rkTextCol<StudyDataSource>({
        header: 'Asset class',
        field: 'assetClass',
        colId: 'assetClass',
      }),
      rkTextCol<StudyDataSource>({
        header: 'Price basis',
        field: 'priceBasis',
        colId: 'priceBasis',
      }),
      rkTextCol<StudyDataSource>({ header: 'Feed', field: 'source', colId: 'source', mono: true }),
      rkTextCol<StudyDataSource>({
        header: 'Settles in',
        field: 'settlementCurrency',
        colId: 'settlementCurrency',
      }),
      rkTextCol<StudyDataSource>({
        header: 'Calendar (time zone)',
        colId: 'calendar',
        get: (r) => `${r.calendar} (${r.timeZone})`,
      }),
      rkNumberCol<StudyDataSource>({
        header: 'Pip',
        unit: 'price',
        field: 'pipSize',
        colId: 'pipSize',
        digits: 6,
      }),
      rkTextCol<StudyDataSource>({ header: 'Status', field: 'status', colId: 'status' }),
    ];
  });

  /**
   * The grid's page request → the engine's searched, sorted page (the grid sends `filter: { search }` and the sorted
   * column's id as `sortBy`; only the engine's keys are sortable columns).
   */
  readonly fetch = (params: PagerRequest): Observable<PagedData<StudyDataSource>> => {
    const search = ((params.filter as { search?: string } | null)?.search ?? '').trim();
    const page = params.currentPage ?? 1;
    const size = params.itemCountPerPage ?? 25;
    const by = sourceSortKeyOf(params.sortBy);
    const sort: DataSourceSort = {
      by,
      direction: by ? (params.sortDirection ?? null) : null,
      timeframe: this.timeframe(),
    };
    this.noteSort(sort);
    return this.api
      .searchDataSources({
        search,
        currentPage: page,
        itemCountPerPage: size,
        sortBy: sort.by,
        sortDirection: sort.direction,
        sortTimeframe: sort.timeframe,
      })
      .pipe(
        map((r) => {
          if (!r || r.status === false || !r.data)
            throw new ApiError(
              r?.responseCode ?? '-1',
              (r?.message && r.message.trim()) || 'The data sources could not be read.',
              r as ResponseData<unknown>,
            );
          const g = sourcesGridPage(r.data, search, page, size);
          this.last.set(r.data);
          this.lastView.set(g.view);
          this.readAtIso.set(new Date().toISOString());
          this.failure.set(null);
          this.loaded.emit(r.data);
          return g.page;
        }),
        catchError((e: unknown) => {
          this.failure.set(
            failureState<StudyDataSources>(e, 'The data sources could not be read.'),
          );
          return throwError(() => e);
        }),
      );
  };

  /** Remember the sort asked for; a new one is told to the page (its URL keeps it). */
  private noteSort(sort: DataSourceSort): void {
    if (sameSourceSort(sort, this.sort())) return;
    this.sort.set(sort);
    this.sortChanged.emit(sort);
  }

  /** The span and last-candle columns read another timeframe; a sort on them is asked of the engine again. */
  setTimeframe(tf: string): void {
    const t = (DATA_SOURCE_SORT_TIMEFRAMES as readonly string[]).includes(tf)
      ? (tf as DataSourceSortTimeframe)
      : 'H1';
    if (t === this.timeframe()) return;
    this.timeframe.set(t);
    const by = this.sort().by;
    if (by === 'coverage' || by === 'lastUpdate') this.reload();
    else this.noteSort({ ...this.sort(), timeframe: t });
  }

  /** Re-review B5: each row's stored history from its own coverage (server order kept: no client re-sort). */
  readonly history = storedHistory;
  /** Stored history of the STUDY's symbol (`?symbol=` detail — the paged list carries no per-timeframe coverage). */
  readonly studyCoverage = signal<StudyDataSource | null>(null);
  readonly coverageError = signal<string | null>(null);

  /** Reads the study symbol's stored history on request (`?symbol=` detail, the one answer with coverage). */
  loadStudyCoverage(): void {
    const sym = this.studySymbol().trim();
    if (!sym) return;
    this.coverageError.set(null);
    this.api
      .dataSources(sym)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          const row = r.status ? (r.data?.instruments[0] ?? null) : null;
          this.studyCoverage.set(row);
          if (!row) this.coverageError.set(r.message || `No stored history of ${sym}.`);
        },
        error: (e: unknown) =>
          this.coverageError.set(
            failureState(e, `The stored history of ${sym} could not be read.`).message,
          ),
      });
  }

  /** Read the current page again (the grid keeps its rows while it refreshes). */
  reload(): void {
    this.grid()?.loadData();
  }
}
