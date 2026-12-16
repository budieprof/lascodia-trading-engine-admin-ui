import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { FormsModule } from '@angular/forms';
import type { ResponseData } from '@core/api/api.types';
import { Subject, catchError, map, of, switchMap, tap, timer } from 'rxjs';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import { sourcesPage, storedHistory } from '../../model/data-coverage';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type { StudyDataSource, StudyDataSources } from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/** Wait after the last keystroke before asking the engine (each new search aborts the previous request). */
export const DATA_SOURCES_DEBOUNCE_MS = 300;
export const DATA_SOURCES_PAGE_SIZES = [25, 50, 100, 200] as const;

interface SourcesRequest {
  search: string;
  page: number;
  size: number;
  /** Typed searches wait for the debounce; paging, retry and page-size changes ask at once. */
  debounce: boolean;
}

/**
 * W3 `GET data-sources` — every instrument the organisation's studies can read, with its identity (asset class, price
 * basis, feed, settlement currency, calendar, time zone, pip size) — searched and paged BY THE ENGINE
 * (`?search=&currentPage=&itemCountPerPage=`: case-insensitive "contains", separators ignored, exact match first). The
 * console never filters a capped list: typing is debounced, the previous request is aborted, and the pager shows the
 * engine's total. An older engine that answers the whole list without a pager is filtered locally (its own limit).
 * Each successful answer is emitted (`loaded`): the Data tab reads side-input kinds and economic countries from it.
 */
@Component({
  selector: 'app-rs-data-sources',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, PanelStateComponent],
  template: `
    <section class="panel" aria-labelledby="rs-ds-title" data-testid="rs-data-sources">
      <header class="panel__head">
        <h3 id="rs-ds-title">Data sources</h3>
        <span class="row" role="search">
          <label class="field">
            <span>Search symbols</span>
            <input
              class="input"
              type="search"
              [ngModel]="search()"
              (ngModelChange)="onSearch($event)"
              placeholder="EURUSD, EUR/USD, XAU…"
              aria-describedby="rs-ds-search-hint"
              maxlength="64"
              data-testid="rs-ds-filter"
            />
          </label>
          <label class="field">
            <span>Per page</span>
            <select
              class="input"
              [ngModel]="size()"
              (ngModelChange)="setSize(+$event)"
              data-testid="rs-ds-page-size"
            >
              @for (n of pageSizes; track n) {
                <option [ngValue]="n">{{ n }}</option>
              }
            </select>
          </label>
          <button
            type="button"
            class="btn btn-sm"
            (click)="reload()"
            [disabled]="state().status === 'loading'"
          >
            Refresh
          </button>
        </span>
      </header>
      <p id="rs-ds-search-hint" class="small muted">
        The engine searches every instrument (separators ignored: EUR/USD finds EURUSD); exact
        matches first.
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
      <app-rs-panel-state
        [state]="state()"
        [emptyText]="emptyText()"
        loadingText="Searching the engine's instruments…"
        (retry)="reload()"
      />
      @if (state().data; as d) {
        @let p = page();
        <div class="tbl-wrap">
          <table class="tbl" data-testid="rs-ds-table">
            <caption data-testid="rs-ds-count">
              @if (p.total === 0) {
                No instrument
              } @else {
                {{ p.from }}–{{ p.to }} of {{ p.total.toLocaleString('en-GB') }} instrument(s)
              }
              @if (p.search) {
                matching “{{ p.search }}”
              }
              @if (!p.server) {
                <span class="muted">(this engine lists without a pager: filtered here)</span>
              }
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Asset class</th>
                <th scope="col">Price basis</th>
                <th scope="col">Feed</th>
                <th scope="col">Settles in</th>
                <th scope="col">Calendar (time zone)</th>
                <th scope="col">Pip</th>
                <th scope="col">Status</th>
                <th scope="col">Stored history</th>
              </tr>
            </thead>
            <tbody>
              @for (s of p.rows; track s.symbol + s.source) {
                <tr [class.sel]="s.symbol.toUpperCase() === studySymbol().toUpperCase()">
                  <th scope="row">{{ s.symbol }}</th>
                  <td>{{ s.assetClass }}</td>
                  <td>{{ s.priceBasis }}</td>
                  <td>
                    <code>{{ s.source }}</code>
                  </td>
                  <td>{{ s.settlementCurrency }}</td>
                  <td>{{ s.calendar }} ({{ s.timeZone }})</td>
                  <td>{{ s.pipSize }}</td>
                  <td>{{ s.status ?? '—' }}</td>
                  <td [attr.data-testid]="'rs-ds-history-' + s.symbol">
                    @let h = history(s);
                    @switch (h.kind) {
                      @case ('spans') {
                        @if (h.kind === 'spans') {
                          @for (c of h.spans; track c.timeframe) {
                            <div class="small nowrap">
                              {{ c.timeframe }}: {{ c.first ? (c.first | rsUtc: 'MMM y') : '—' }} →
                              {{ c.last ? (c.last | rsUtc: 'd MMM y') : '—' }}
                            </div>
                          }
                        }
                      }
                      @case ('none') {
                        <span class="muted small">none stored</span>
                      }
                      @default {
                        <span class="muted small">not reported by this engine</span>
                      }
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="9" class="muted" data-testid="rs-ds-none">
                    @if (p.search) {
                      No instrument matches “{{ p.search }}”.
                    } @else {
                      The engine lists no instrument on this page.
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (p.pages > 1) {
          <nav class="row" aria-label="Data source pages" data-testid="rs-ds-pager">
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="p.page <= 1"
              (click)="go(1)"
              aria-label="First page"
            >
              «
            </button>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="p.page <= 1"
              (click)="go(p.page - 1)"
              data-testid="rs-ds-prev"
            >
              Previous
            </button>
            <span class="small" aria-live="polite" data-testid="rs-ds-page"
              >Page {{ p.page }} of {{ p.pages }}</span
            >
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="p.page >= p.pages"
              (click)="go(p.page + 1)"
              data-testid="rs-ds-next"
            >
              Next
            </button>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="p.page >= p.pages"
              (click)="go(p.pages)"
              aria-label="Last page"
            >
              »
            </button>
          </nav>
        }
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

  readonly studySymbol = input('');
  /** Every successful answer (the Data tab reads side-input kinds and economic countries from it). */
  readonly loaded = output<StudyDataSources>();

  readonly pageSizes = DATA_SOURCES_PAGE_SIZES;
  readonly search = signal('');
  readonly size = signal<number>(50);
  readonly pageNo = signal(1);
  readonly state = signal<PanelState<StudyDataSources>>(LOADING);
  /** The search the shown answer belongs to (not the one being typed). */
  private readonly answered = signal('');
  private readonly requests = new Subject<SourcesRequest>();

  readonly page = computed(() =>
    sourcesPage(this.state().data, this.answered(), this.pageNo(), this.size()),
  );
  readonly emptyText = computed(() =>
    this.answered().trim()
      ? `No instrument matches “${this.answered().trim()}”.`
      : 'The engine lists no instruments for this organisation.',
  );
  /** Re-review B5: each row's stored history from its own coverage (server order kept: no client re-sort). */
  readonly history = storedHistory;
  /** Stored history of the STUDY's symbol (`?symbol=` detail — the paged list carries no per-timeframe coverage). */
  readonly studyCoverage = signal<StudyDataSource | null>(null);
  readonly coverageError = signal<string | null>(null);

  ngOnInit(): void {
    this.requests
      .pipe(
        // switchMap: a newer search or page cancels the pending debounce AND aborts the request in flight.
        switchMap((q) =>
          (q.debounce ? timer(DATA_SOURCES_DEBOUNCE_MS) : of(0)).pipe(
            tap(() => this.state.set(LOADING)),
            switchMap(() =>
              this.api
                .searchDataSources({
                  search: q.search,
                  currentPage: q.page,
                  itemCountPerPage: q.size,
                })
                .pipe(
                  map((r) => ({ q, state: this.toState(r) })),
                  catchError((e: unknown) =>
                    of({
                      q,
                      state: failureState<StudyDataSources>(
                        e,
                        'The data sources could not be read.',
                      ),
                    }),
                  ),
                ),
            ),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ q, state }) => {
        this.answered.set(q.search);
        this.state.set(state);
        if (state.data) this.loaded.emit(state.data);
      });
    this.ask(false);
  }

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

  onSearch(value: string): void {
    this.search.set(value ?? '');
    this.pageNo.set(1);
    this.ask(true);
  }

  setSize(n: number): void {
    this.size.set(n);
    this.pageNo.set(1);
    this.ask(false);
  }

  go(page: number): void {
    const p = this.page();
    const next = Math.min(Math.max(1, page), Math.max(1, p.pages));
    if (next === this.pageNo()) return;
    this.pageNo.set(next);
    // An older engine (no pager) answered everything: paging is local.
    if (p.server) this.ask(false);
  }

  reload(): void {
    this.ask(false);
  }

  private ask(debounce: boolean): void {
    this.requests.next({
      search: this.search().trim(),
      page: this.pageNo(),
      size: this.size(),
      debounce,
    });
  }

  private toState(r: ResponseData<StudyDataSources>): PanelState<StudyDataSources> {
    return envelopeState(
      r,
      'The data sources could not be read.',
      (d) => !d.instruments.length && !d.externalDependencies.length && !d.pager?.totalItemCount,
    );
  }
}
