import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { rkNumberCol, rkTextCol, utcStamp } from '@shared/components/research-kit';

import { failureState, type PanelState } from '../../model/panel-state';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import {
  type SourcesPageView,
  sourceRowId,
  sourcesGridPage,
  storedHistory,
  storedHistoryText,
} from '../../model/data-coverage';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type { StudyDataSource, StudyDataSources } from '../../types/data.types';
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
      <!-- Follow-up (2026-12-23): the shared server-paged grid (compact, column chooser). The ENGINE searches and pages
           (\`?search=&currentPage=&itemCountPerPage=\`); a failed read is the grid's error state with Retry, never "no
           instrument". The engine has no sort key for this list, so columns keep its order (exact matches first). -->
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
        [columnDefs]="columns"
        [fetchData]="fetch"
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
export class DataSourcesComponent {
  private readonly api = inject(StudioDataApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly grid = viewChild(DataTableComponent);

  readonly studySymbol = input('');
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
  readonly columns: ColDef<StudyDataSource>[] = [
    {
      ...rkTextCol<StudyDataSource>({
        header: 'Symbol',
        field: 'symbol',
        colId: 'symbol',
        minWidth: 110,
      }),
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
    rkTextCol<StudyDataSource>({ header: 'Asset class', field: 'assetClass', colId: 'assetClass' }),
    rkTextCol<StudyDataSource>({ header: 'Price basis', field: 'priceBasis', colId: 'priceBasis' }),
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
  ];

  /** The grid's page request → the engine's searched page (the grid sends `filter: { search }`). */
  readonly fetch = (params: PagerRequest): Observable<PagedData<StudyDataSource>> => {
    const search = ((params.filter as { search?: string } | null)?.search ?? '').trim();
    const page = params.currentPage ?? 1;
    const size = params.itemCountPerPage ?? 25;
    return this.api.searchDataSources({ search, currentPage: page, itemCountPerPage: size }).pipe(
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
        this.failure.set(failureState<StudyDataSources>(e, 'The data sources could not be read.'));
        return throwError(() => e);
      }),
    );
  };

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
