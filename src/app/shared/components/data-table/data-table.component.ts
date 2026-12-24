import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  TemplateRef,
  computed,
  contentChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { AgGridAngular } from 'ag-grid-angular';
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';
import type {
  ColDef,
  GridApi,
  GridReadyEvent,
  IRowNode,
  RowClickedEvent,
  RowSelectedEvent,
  SelectionChangedEvent,
  SortChangedEvent,
} from 'ag-grid-community';

ModuleRegistry.registerModules([AllCommunityModule]);

import {
  Observable,
  Subject,
  Subscription,
  debounceTime,
  distinctUntilChanged,
  takeUntil,
} from 'rxjs';
import type { PagedData, PagerRequest } from '@core/api/api.types';
import { structuralEqual } from '@core/signals/structural-equal';
import { loadErrorMessage } from '@core/api/load-error';
import { ErrorStateComponent } from '@shared/components/feedback/error-state.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { TableStateService } from './table-state.service';

type SortDir = 'asc' | 'desc';

@Component({
  selector: 'app-data-table',
  standalone: true,
  imports: [
    AgGridAngular,
    FormsModule,
    NgTemplateOutlet,
    DecimalPipe,
    ErrorStateComponent,
    ModalA11yDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="data-table-wrapper" [class.dense]="density() === 'compact'">
      @if (searchable() || columnChooser()) {
        <div class="table-toolbar">
          @if (searchable()) {
            <div class="search-wrap">
              <label class="search-box">
                <span class="search-icon" aria-hidden="true">⌕</span>
                <span class="sr-only">Search within table</span>
                <input
                  type="search"
                  [ngModel]="searchTerm()"
                  (ngModelChange)="onSearchChange($event)"
                  [attr.placeholder]="searchPlaceholder()"
                  class="search-input"
                  aria-label="Search within table"
                  [attr.aria-describedby]="searchHint() ? searchHintId : null"
                  autocomplete="off"
                />
              </label>
              @if (searchHint(); as hint) {
                <span class="search-hint" [id]="searchHintId">{{ hint }}</span>
              }
            </div>
          } @else {
            <span></span>
          }
          <div class="toolbar-actions">
            <ng-content select="[toolbar]" />
            @if (columnChooser()) {
              <div class="col-chooser">
                <button
                  type="button"
                  class="btn btn-sm"
                  [attr.aria-expanded]="chooserOpen()"
                  aria-haspopup="true"
                  data-testid="table-columns"
                  (click)="chooserOpen.set(!chooserOpen())"
                >
                  Columns
                  <span class="col-count"
                    >{{ visibleColumnCount() }}/{{ chooserColumns().length }}</span
                  >
                </button>
                @if (chooserOpen()) {
                  <div
                    class="col-menu"
                    role="group"
                    aria-label="Show columns"
                    appModalA11y
                    [appModalA11yTrap]="false"
                    (dismiss)="chooserOpen.set(false)"
                  >
                    @for (c of chooserColumns(); track c.key) {
                      <label class="col-opt">
                        <input
                          type="checkbox"
                          [checked]="!hiddenColumns().has(c.key)"
                          [disabled]="!hiddenColumns().has(c.key) && visibleColumnCount() === 1"
                          (change)="toggleColumn(c.key)"
                        />
                        {{ c.label }}
                      </label>
                    }
                  </div>
                }
              </div>
            }
          </div>
        </div>
      }

      @if (selectable() && selectedRows().length > 0) {
        <div class="selection-toolbar" role="toolbar" aria-label="Bulk actions">
          <span class="selection-count">
            <strong>{{ selectedRows().length }}</strong>
            selected
          </span>
          @if (bulkActionsTpl()) {
            <div class="selection-actions">
              <ng-container
                [ngTemplateOutlet]="bulkActionsTpl()!"
                [ngTemplateOutletContext]="{
                  $implicit: selectedRows(),
                  clear: clearSelection.bind(this),
                }"
              />
            </div>
          }
          <button
            type="button"
            class="selection-clear"
            (click)="clearSelection()"
            aria-label="Clear selection"
          >
            Clear
          </button>
        </div>
      }

      <!-- A failed read is never an empty one: with no rows the table shows the failure (the
           engine's words + retry) instead of "No data found"; with rows from an earlier read it
           keeps them and says they are stale. -->
      @if (!loading() && shownError(); as err) {
        @if (totalItems() > 0) {
          <div class="table-error-banner" role="alert">
            <span
              >Could not refresh: {{ err }} Showing the rows from the last successful read.</span
            >
            <button type="button" class="table-error-retry" (click)="onRetry()">Retry</button>
          </div>
        }
      }

      <div
        class="grid-wrapper"
        [class.hidden]="!loading() && totalItems() === 0"
        [attr.role]="gridLabel() ? 'region' : null"
        [attr.aria-label]="gridLabel()"
      >
        <ag-grid-angular
          class="ag-theme-alpine"
          [theme]="'legacy'"
          [rowData]="rowData()"
          [columnDefs]="effectiveColumnDefs()"
          [defaultColDef]="defaultColDef"
          [domLayout]="maxHeight() ? 'normal' : 'autoHeight'"
          [rowHeight]="density() === 'compact' ? 30 : undefined"
          [headerHeight]="density() === 'compact' ? 32 : undefined"
          [suppressMovableColumns]="true"
          [animateRows]="true"
          [loading]="loading()"
          [rowSelection]="rowSelectionOptions()"
          (gridReady)="onGridReady($event)"
          (firstDataRendered)="fitToContent()"
          (rowDataUpdated)="fitToContent()"
          (gridSizeChanged)="fitToContent()"
          [tooltipShowDelay]="400"
          [getRowId]="getRowIdFn()"
          [getRowClass]="getRowClassFn()"
          (sortChanged)="onSortChanged($event)"
          (rowClicked)="onRowClicked($event)"
          (rowSelected)="onRowSelected($event)"
          (selectionChanged)="onSelectionChanged($event)"
          [style.width]="'100%'"
          [style.height]="gridHeight()"
        />
      </div>
      @if (!loading() && totalItems() === 0 && shownError(); as err) {
        <app-error-state
          class="table-error-state"
          [title]="errorTitle()"
          [message]="err"
          retryLabel="Retry"
          (retry)="onRetry()"
        />
      } @else if (!loading() && totalItems() === 0) {
        <div class="empty-state" role="status" aria-live="polite">
          <div class="empty-icon" aria-hidden="true">◌</div>
          <h3 class="empty-title">{{ emptyTitle() }}</h3>
          @if (emptyDescription(); as description) {
            <p class="empty-description">{{ description }}</p>
          }
        </div>
      }

      @if (!loading() && totalItems() > 0) {
        <nav class="pagination" aria-label="Table pagination">
          <span class="pagination-info" aria-live="polite">
            Showing {{ startItem() | number }}–{{ endItem() | number }} of
            {{ totalItems() | number }}
          </span>
          <div class="pagination-controls" role="group" aria-label="Pagination controls">
            <button
              type="button"
              class="page-btn"
              (click)="goToPage(currentPage() - 1)"
              [disabled]="currentPage() <= 1"
              aria-label="Previous page"
            >
              ‹
            </button>
            @for (p of visiblePages(); track p) {
              <button
                type="button"
                class="page-btn"
                [class.active]="p === currentPage()"
                (click)="goToPage(p)"
                [attr.aria-label]="'Page ' + p"
                [attr.aria-current]="p === currentPage() ? 'page' : null"
              >
                {{ p }}
              </button>
            }
            <button
              type="button"
              class="page-btn"
              (click)="goToPage(currentPage() + 1)"
              [disabled]="currentPage() >= totalPages()"
              aria-label="Next page"
            >
              ›
            </button>
          </div>
          <label class="page-size">
            <span class="sr-only">Rows per page</span>
            <select
              class="page-size-select"
              [ngModel]="pageSize()"
              (ngModelChange)="onPageSizeChange($event)"
              aria-label="Rows per page"
            >
              @for (n of pageSizes(); track n) {
                <option [value]="n">{{ n }}</option>
              }
            </select>
          </label>
        </nav>
      }
    </div>
  `,
  styles: [
    `
      .data-table-wrapper {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }

      .table-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-4);
        border-bottom: 1px solid var(--border);
        gap: var(--space-3);
      }

      .search-box {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        height: 36px;
        padding: 0 var(--space-3);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        min-width: 240px;
      }

      .search-icon {
        color: var(--text-tertiary);
        font-size: 14px;
      }

      .search-input {
        border: none;
        background: none;
        color: var(--text-primary);
        font-size: var(--text-sm);
        font-family: inherit;
        outline: none;
        flex: 1;
      }
      .search-input::placeholder {
        color: var(--text-tertiary);
      }

      .search-wrap {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        min-width: 0;
      }
      .search-hint {
        font-size: 12px;
        color: var(--text-secondary);
      }
      :host ::ng-deep .ag-theme-alpine .rk-row-active {
        background: color-mix(in srgb, var(--accent) 9%, transparent);
        box-shadow: inset 3px 0 0 var(--accent);
      }
      :host ::ng-deep .ag-theme-alpine .rk-row-muted {
        color: var(--text-secondary);
      }
      .toolbar-actions {
        display: flex;
        gap: var(--space-2);
        align-items: center;
      }

      /* Research kit dense preset (docs/design/research-ui-kit.md §6.4). */
      .data-table-wrapper.dense {
        background: var(--rk-surface, var(--bg-secondary));
        border-color: var(--rk-hairline, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
      }
      .dense .table-toolbar {
        padding: 8px 10px;
      }
      .dense .search-box {
        height: 30px;
        min-width: min(240px, 100%);
      }
      .dense :is(.pagination) {
        padding-block: 6px;
      }
      :host ::ng-deep .dense .ag-theme-alpine {
        --ag-font-size: 12.5px;
        --ag-cell-horizontal-padding: 8px;
        --ag-header-background-color: var(--rk-surface-sunken, var(--bg-tertiary));
        --ag-background-color: var(--rk-surface, var(--bg-primary));
        --ag-row-hover-color: var(--rk-surface-hover, var(--bg-secondary));
      }
      :host ::ng-deep .dense .ag-header-cell-label {
        font-size: 10.5px;
      }
      .col-chooser {
        position: relative;
      }
      .col-count {
        margin-left: 4px;
        font-size: 11px;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .col-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 4px);
        z-index: 20;
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 200px;
        max-height: 320px;
        overflow: auto;
        padding: 6px;
        background: var(--bg-primary);
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 8px;
        box-shadow: var(--shadow-lg);
      }
      .col-opt {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 6px;
        border-radius: 5px;
        font-size: 12.5px;
        cursor: pointer;
      }
      .col-opt:hover {
        background: var(--rk-surface-hover, var(--bg-secondary));
      }

      .selection-toolbar {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        background: rgba(0, 113, 227, 0.08);
        border-bottom: 1px solid var(--border);
        animation: slideDown 0.15s ease-out;
      }
      .selection-count {
        font-size: var(--text-sm);
        color: var(--accent);
      }
      .selection-count strong {
        font-weight: var(--font-semibold);
      }
      .selection-actions {
        display: flex;
        gap: var(--space-2);
        flex: 1;
      }
      .selection-clear {
        padding: 4px 12px;
        border-radius: var(--radius-full);
        border: 1px solid var(--border);
        background: transparent;
        color: var(--text-secondary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        cursor: pointer;
      }
      .selection-clear:hover {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .selection-clear:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      @keyframes slideDown {
        from {
          transform: translateY(-4px);
          opacity: 0;
        }
        to {
          transform: translateY(0);
          opacity: 1;
        }
      }

      /*
       * Auto-height, not a fixed 480px. The grid used to render a 480px viewport with its own
       * inner scrollbar, so a 25-row page showed ~10 rows under a footer reading "Showing 1–25
       * of N" — every reviewer read that as the table lying about its page size. With
       * domLayout="autoHeight" the grid grows to the page's rows and the browser scrolls.
       */
      .grid-wrapper {
        width: 100%;
        /* A wide column set scrolls inside the card instead of running past
           its right edge ("STARTI", "ELIGIE" clipped headers). */
        overflow-x: auto;
      }
      .grid-wrapper.hidden {
        display: none;
      }

      .table-error-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        padding: 8px 12px;
        background: rgba(255, 59, 48, 0.08);
        border-left: 3px solid var(--loss);
        border-bottom: 1px solid var(--border);
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .table-error-retry {
        flex: none;
        padding: 4px 12px;
        border-radius: var(--radius-full);
        border: 1px solid var(--border);
        background: transparent;
        color: var(--text-primary);
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        cursor: pointer;
      }
      .table-error-retry:hover {
        background: var(--bg-tertiary);
      }

      .empty-state {
        text-align: center;
        padding: var(--space-16) var(--space-8);
      }
      .empty-icon {
        font-size: 48px;
        margin-bottom: var(--space-4);
      }
      .empty-title {
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
        color: var(--text-primary);
        margin: 0 0 var(--space-2);
      }
      .empty-description {
        font-size: var(--text-sm);
        color: var(--text-secondary);
        margin: 0;
      }

      .pagination {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3) var(--space-4);
        border-top: 1px solid var(--border);
        font-size: var(--text-sm);
      }
      .pagination-info {
        color: var(--text-secondary);
      }
      .pagination-controls {
        display: flex;
        gap: var(--space-1);
      }

      .page-btn {
        width: 32px;
        height: 32px;
        border: none;
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--text-secondary);
        font-size: var(--text-sm);
        font-family: inherit;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }
      .page-btn:hover:not(:disabled) {
        background: var(--bg-tertiary);
      }
      .page-btn.active {
        background: var(--accent);
        color: white;
      }
      .page-btn:disabled {
        opacity: 0.3;
        cursor: not-allowed;
      }
      .page-btn:focus-visible,
      .page-size-select:focus-visible,
      .search-input:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      .page-size-select {
        height: 32px;
        padding: 0 var(--space-2);
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: var(--text-sm);
        font-family: inherit;
        cursor: pointer;
      }

      :host ::ng-deep .ag-theme-alpine {
        --ag-border-color: var(--border);
        --ag-header-background-color: var(--bg-tertiary);
        --ag-row-hover-color: var(--bg-secondary);
        --ag-selected-row-background-color: rgba(0, 113, 227, 0.08);
        --ag-font-family: inherit;
        --ag-font-size: 13px;
      }
    `,
  ],
})
export class DataTableComponent<T> implements OnInit, OnDestroy {
  private readonly tableState = inject(TableStateService);

  columnDefs = input.required<ColDef[]>();
  fetchData = input.required<(params: PagerRequest) => Observable<PagedData<T>>>();
  searchable = input(true);
  /**
   * Empty-state copy. The default suits a filtered list; a page whose empty
   * table is a fact rather than a filter result ("No signals yet for this
   * strategy") overrides both so the reader is not told to adjust filters
   * that do not exist.
   */
  emptyTitle = input('No data found');
  emptyDescription = input<string | null>('Try adjusting your search or filters');
  selectable = input(false);
  /**
   * An error the PAGE knows about (e.g. the window a client-paginated table slices could not be
   * read). It wins over the table's own fetch error. Either one replaces the empty state — a failed
   * read must never render as "No data found".
   */
  error = input<string | null>(null);
  /** Heading of the error state shown when there are no rows to fall back on. */
  errorTitle = input('Could not load');
  /** Emitted when the operator presses Retry; the table refetches by itself as well. */
  retry = output<void>();

  // AG Grid v33 replaced the string `rowSelection` + `suppressRowClickSelection`
  // pair with an options object. Clicks never toggle selection in this app —
  // row-click is reserved for navigating to the detail page — so `enableClickSelection`
  // stays false and the checkbox column handles multi-select explicitly.
  readonly rowSelectionOptions = computed(() =>
    this.selectable()
      ? { mode: 'multiRow' as const, enableClickSelection: false, checkboxes: true }
      : undefined,
  );
  /**
   * Persist filter/pagination/sort to sessionStorage under this key. Set empty
   * to opt out. Defaults to the current pathname (one state slot per route).
   */
  stateKey = input<string | null>(null);
  /**
   * The sort to start with when none is restored (a page that keeps its sort in the URL seeds it here); read once on
   * init, sent with the first fetch and shown on the column header. Null (default) = no initial sort.
   */
  initialSort = input<{ sortBy: string; sortDirection: SortDir } | null>(null);

  rowClick = output<T>();
  selectionChange = output<T[]>();

  /** Research kit: `compact` = 30 px rows / 32 px header on the kit surface (docs/design/research-ui-kit.md §6.4). */
  density = input<'comfortable' | 'compact'>('comfortable');
  /** A "Columns" menu in the toolbar that shows / hides columns (for this visit; nothing is stored). */
  columnChooser = input(false);
  /**
   * Bound the grid's height (CSS length, e.g. `'560px'`): the grid then scrolls inside and its header stays in view.
   * The grid is never taller than its rows; null (default) keeps today's auto-height layout.
   */
  maxHeight = input<string | null>(null);
  /** Accessible name of the grid ("Studies"). */
  gridLabel = input<string | null>(null);
  /**
   * Research kit v3: a stable id per row (`row-id="…"` on the row element; specs find a record's row by it, and a
   * refresh keeps selection and focus on the same record). Null = ag-grid's own ids.
   */
  rowId = input<((row: T) => string) | null>(null);
  /**
   * Research kit v4: class(es) for a row from its record (`rk-row-active` for the record open in a drawer,
   * `rk-row-muted` for an archived one). Null = none. The kit styles `rk-row-active` / `rk-row-muted`.
   */
  rowClass = input<((row: T) => string | string[] | undefined) | null>(null);
  readonly getRowClassFn = computed(() => {
    const f = this.rowClass();
    return f ? (p: { data?: T }) => (p.data ? f(p.data) : undefined) : undefined;
  });
  /** Research kit v4: the page sizes offered (up to 200 — the engine's paged-list ceiling). */
  pageSizes = input<readonly number[]>([10, 25, 50, 100, 200]);
  /** Research kit v4: the search box's placeholder — say what it searches ("Name, symbol or id"). */
  searchPlaceholder = input('Search…');
  /** Research kit v4: one line beside the search box about what the search matches (read with the box). */
  searchHint = input<string | null>(null);
  static nextHintId = 0;
  readonly searchHintId = `dt-search-hint-${DataTableComponent.nextHintId++}`;
  readonly getRowIdFn = computed(() => {
    const f = this.rowId();
    return f ? (p: { data: T }) => f(p.data) : undefined;
  });

  readonly chooserOpen = signal(false);
  readonly hiddenColumns = signal<ReadonlySet<string>>(new Set());
  readonly chooserColumns = computed(() =>
    this.columnDefs()
      .map((c) => ({ key: (c.colId ?? c.field ?? '') as string, label: c.headerName ?? '' }))
      .filter((c) => c.key && c.label),
  );
  readonly visibleColumnCount = computed(
    () => this.chooserColumns().filter((c) => !this.hiddenColumns().has(c.key)).length,
  );
  readonly gridHeight = computed(() => {
    const max = this.maxHeight();
    if (!max) return '100%';
    const row = this.density() === 'compact' ? 30 : 44;
    const head = this.density() === 'compact' ? 32 : 44;
    const rows = Math.max(3, this.rowData().length);
    return `min(${max}, ${head + rows * row + 2}px)`;
  });

  /**
   * Research kit "no clipped data" (docs/design/research-ui-kit.md §6.4): in the compact preset a column is never
   * narrower than its header (headers do not wrap mid-word), sizes to its content, and any cell still cut by its
   * column (a long name) carries its full text as a tooltip; the cell text itself stays whole in the DOM for screen
   * readers. Wider than the card, the grid scrolls inside it. The comfortable preset is unchanged.
   */
  readonly effectiveColumnDefs = computed<ColDef[]>(() => {
    const defs = this.columnDefs();
    if (this.density() !== 'compact') return defs;
    return defs.map((c) => {
      const header = c.headerName ?? '';
      // 10.5px uppercase semibold with 0.05em tracking ≈ 7px a character, + the cell padding (2 × 8px) and the sort icon.
      const headerMin = Math.ceil(header.length * 7 + 32);
      const tooltip =
        c.tooltipValueGetter || c.tooltipField || c.cellRenderer
          ? {}
          : {
              tooltipValueGetter: (p: { valueFormatted?: string | null; value?: unknown }) =>
                p.valueFormatted ?? (p.value == null ? null : String(p.value)),
            };
      return {
        ...c,
        flex: undefined,
        wrapHeaderText: false,
        autoHeaderHeight: false,
        minWidth: Math.max(c.minWidth ?? 0, headerMin),
        maxWidth: c.maxWidth ?? 440,
        ...tooltip,
      } as ColDef;
    });
  });

  /** Compact preset: size columns to their content (headers included), then fill the card if there is room. */
  fitToContent(): void {
    if (this.density() !== 'compact' || !this.gridApi) return;
    const api = this.gridApi;
    // After the rows have painted (autosize measures rendered cells).
    setTimeout(() => {
      if (api.isDestroyed?.()) return;
      const range = api.getHorizontalPixelRange();
      const avail = range.right - range.left;
      if (avail <= 0) return;
      api.autoSizeAllColumns(false);
      const used = (api.getAllDisplayedColumns() ?? []).reduce(
        (n, col) => n + col.getActualWidth(),
        0,
      );
      // Room to spare: fill the card. A little short (≤ 20 %): squeeze to fit — no column goes below its header, and a
      // cut cell keeps its tooltip and its full DOM text. Far wider: the grid scrolls inside the card instead.
      if (used <= avail * 1.2) api.sizeColumnsToFit();
      // Wrapped columns (wrapText + autoHeight) measured their rows at the old widths.
      api.resetRowHeights();
    }, 0);
  }

  toggleColumn(key: string): void {
    const next = new Set(this.hiddenColumns());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.hiddenColumns.set(next);
    this.gridApi?.setColumnsVisible([key], !next.has(key));
    this.fitToContent();
  }

  /**
   * Row clicks are the table's primary "open this" gesture, but a click that
   * landed on an interactive control inside the row (an action button in a
   * cell renderer, the selection checkbox, a link) already has its own
   * meaning — firing `rowClick` on top of it would run two actions from one
   * click. Cell renderers can opt an element out explicitly with
   * `data-no-row-click`.
   */
  protected onRowClicked(event: RowClickedEvent<T>): void {
    const target = event.event?.target as HTMLElement | null;
    if (
      target?.closest(
        'button, input, select, textarea, a[href], .ag-selection-checkbox, [data-no-row-click]',
      )
    ) {
      return;
    }
    if (event.data) this.rowClick.emit(event.data);
  }

  /** Template projected via `<ng-template #bulkActions let-rows let-clear="clear">…</ng-template>`. */
  bulkActionsTpl = contentChild<TemplateRef<{ $implicit: T[]; clear: () => void }>>('bulkActions');

  // Structural equality: a refetch always returns a fresh array, and binding a
  // new array into ag-grid replaces every row. On a background refresh that is a
  // full-table repaint for data that did not change — the flicker on any live
  // table. Identical rows now end the update here and the grid is not touched.
  rowData = signal<T[]>([], { equal: structuralEqual });
  /**
   * True only until the first fetch settles. It drives ag-grid's `[loading]`
   * overlay, so raising it on every background refresh dimmed the grid on every
   * poll. `refreshing` is the quiet flag for background work.
   */
  loading = signal(true);
  refreshing = signal(false);
  private hasLoadedOnce = false;
  /** The last fetch failed (the engine's words); null after a successful fetch. */
  readonly loadError = signal<string | null>(null);
  /** The error to show: the page's own, else the table's last fetch failure. */
  readonly shownError = computed(() => this.error() ?? this.loadError());
  totalItems = signal(0);
  currentPage = signal(1);
  pageSize = signal(25);
  searchTerm = signal('');
  sortBy = signal<string | undefined>(undefined);
  sortDirection = signal<SortDir | undefined>(undefined);
  selectedRows = signal<T[]>([]);

  defaultColDef: ColDef = {
    sortable: true,
    resizable: true,
    suppressHeaderMenuButton: true,
    // Headers wrap onto a second line instead of truncating to "STRA…" / "CONSISTEN…", and no
    // column is squeezed below a readable width by sizeColumnsToFit — when the page is narrower
    // than the sum of minimums the grid scrolls horizontally, which beats clipping the last
    // column at the card edge with no scrollbar (the orders table lost CREATED and its status
    // pill that way).
    wrapHeaderText: true,
    autoHeaderHeight: true,
    minWidth: 88,
  };

  private gridApi?: GridApi;
  private search$ = new Subject<string>();
  private destroy$ = new Subject<void>();
  /**
   * The fetch in flight, and a sequence number for the latest one. Each loadData() cancels the
   * previous request and ignores anything but the newest answer: a slow page-1 response arriving
   * after a fast page-2 one (or after a search / account-scope change) used to overwrite the newer
   * rows with the older ones.
   */
  private loadSub: Subscription | null = null;
  private loadSeq = 0;

  totalPages = signal(1);
  startItem = signal(0);
  endItem = signal(0);
  visiblePages = signal<number[]>([]);

  readonly resolvedStateKey = computed(() => {
    const explicit = this.stateKey();
    if (explicit === '') return null;
    return explicit ?? this.tableState.defaultKey();
  });

  ngOnInit() {
    // Columns a page hides by default (`hide: true`) start unticked in the column chooser.
    this.hiddenColumns.set(
      new Set(
        this.columnDefs()
          .filter((c) => c.hide)
          .map((c) => (c.colId ?? c.field ?? '') as string)
          .filter(Boolean),
      ),
    );
    this.restoreState();
    const seed = this.initialSort();
    if (seed && !this.sortBy()) {
      this.sortBy.set(seed.sortBy);
      this.sortDirection.set(seed.sortDirection);
    }

    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((term) => {
        this.searchTerm.set(term);
        this.currentPage.set(1);
        this.persistState();
        this.loadData();
      });

    this.loadData();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /**
   * Mutate a single row in place and refresh just the affected cells. Cheaper
   * than `loadData()` when realtime push only changes one row's columns —
   * e.g. updating a per-strategy sparkline without re-paginating the entire
   * grid. Caller passes a predicate that picks the row, then a mutator that
   * edits the row data, plus the column field names that should re-render.
   *
   * No-op when the gridApi isn't ready or the row isn't visible (filtered out
   * or on a different page) — push events for off-screen rows would be wasted
   * work, the next pagination/refresh cycle will catch them.
   */
  updateRowInPlace(
    predicate: (row: T) => boolean,
    mutate: (row: T) => void,
    refreshColumns: string[],
  ): void {
    if (!this.gridApi) return;
    const matched: IRowNode<T>[] = [];
    this.gridApi.forEachNode((node) => {
      if (node.data && predicate(node.data)) {
        mutate(node.data);
        matched.push(node);
      }
    });
    if (matched.length > 0) {
      this.gridApi.refreshCells({ rowNodes: matched, columns: refreshColumns, force: true });
    }
  }

  loadData() {
    // Only the very first load blanks the grid; later fetches refresh in place.
    if (!this.hasLoadedOnce) this.loading.set(true);
    this.refreshing.set(true);
    // Engine's PagerRequestWithFilterType<TFilter,...> setter typechecks the
    // body's `filter` as a TFilter object, so a bare string fails STJ binding
    // with a 400. Wrap as `{ search }` — every TFilter that supports search
    // exposes that property name, and unknown properties are tolerated by the
    // server-side Newtonsoft deserialization in `GetFilter<T>()`.
    const term = this.searchTerm();
    // Sort is sent to the server on every refetch — ag-grid's onSortChanged
    // already calls loadData(), but until we forward sortBy/sortDirection the
    // server returns its default order and ag-grid only sorts the current
    // page in memory. Server-side handler safelists the column name.
    const sortBy = this.sortBy();
    const sortDir = this.sortDirection();
    const params: PagerRequest = {
      currentPage: this.currentPage(),
      itemCountPerPage: this.pageSize(),
      filter: term ? { search: term } : null,
      sortBy: sortBy,
      sortDirection: sortDir === 'asc' || sortDir === 'desc' ? sortDir : undefined,
    };

    const seq = ++this.loadSeq;
    this.loadSub?.unsubscribe();
    const sub = this.fetchData()(params)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          if (seq !== this.loadSeq) return;
          const totalPages = result.pager.pageNo || 1;
          // Guard against a stale out-of-range page: if the dataset shrank
          // below the current page (account-scope switch, a filter that
          // narrows the set, positions closing, etc.) the page would render
          // empty ("Showing 26–7 of 7"). Snap back to the last valid page and
          // refetch instead of showing nothing. Converges in one hop because
          // the refetch runs with currentPage == totalPages.
          if (this.currentPage() > totalPages) {
            this.currentPage.set(totalPages);
            this.loadData();
            return;
          }
          const previousRows = this.rowData();
          this.rowData.set(result.data);
          // Reference-identical means structuralEqual rejected the write: same
          // rows, nothing repainted.
          const rowsChanged = this.rowData() !== previousRows;

          this.totalItems.set(result.pager.totalItemCount);
          this.totalPages.set(totalPages);
          this.startItem.set((this.currentPage() - 1) * this.pageSize() + 1);
          this.endItem.set(
            Math.min(this.currentPage() * this.pageSize(), result.pager.totalItemCount),
          );
          this.updateVisiblePages();
          // Loading a genuinely different page invalidates previously-selected
          // rows. A background refresh that returned the same rows must NOT —
          // that silently wiped the operator's selection every poll.
          if (rowsChanged) this.clearSelection();
          this.hasLoadedOnce = true;
          this.loadError.set(null);
          this.loading.set(false);
          this.refreshing.set(false);
        },
        error: (err: unknown) => {
          if (seq !== this.loadSeq) return;
          this.loadError.set(loadErrorMessage(err, 'The list could not be loaded.'));
          // Settle both flags, and keep whatever rows are already on screen —
          // a failed refresh must not blank a table the operator is reading.
          this.hasLoadedOnce = true;
          this.loading.set(false);
          this.refreshing.set(false);
        },
      });
    // A synchronous source may already have answered (and even started a newer load from its
    // page-snap branch): only remember this subscription while it is still the newest.
    if (seq === this.loadSeq) this.loadSub = sub;
  }

  /** Retry from the error state / stale banner: tell the page, then refetch. */
  onRetry(): void {
    this.retry.emit();
    this.loadData();
  }

  onGridReady(event: GridReadyEvent) {
    this.gridApi = event.api;
    // Defer auto-sizing until the grid container actually has a width.
    // When the DataTable is mounted inside a hidden tab or a conditional
    // `@if` branch that hasn't painted yet, `sizeColumnsToFit()` runs
    // against a 0-width container and AG Grid logs warning #29. The
    // microtask lets Angular finish its initial paint before we size.
    queueMicrotask(() => {
      if (!this.gridApi) return;
      const range = this.gridApi.getHorizontalPixelRange();
      if (this.density() === 'compact') this.fitToContent();
      else if (range.right - range.left > 0) this.gridApi.sizeColumnsToFit();
    });
    // Re-apply a restored sort model, if any.
    if (this.sortBy()) {
      event.api.applyColumnState({
        state: [{ colId: this.sortBy()!, sort: this.sortDirection() ?? null }],
        defaultState: { sort: null },
      });
    }
  }

  onSortChanged(event: SortChangedEvent) {
    const sortModel = event.api.getColumnState().filter((c) => c.sort);
    const nextBy = sortModel.length > 0 ? sortModel[0].colId : undefined;
    const nextDir = sortModel.length > 0 ? (sortModel[0].sort as SortDir) : undefined;
    // Re-applying the restored / seeded sort on grid-ready fires sortChanged with the sort already in use: the first
    // request has gone out with it, so do not send the same page twice.
    if (nextBy === this.sortBy() && nextDir === this.sortDirection()) return;
    this.sortBy.set(nextBy);
    this.sortDirection.set(nextDir);
    this.persistState();
    this.loadData();
  }

  onSearchChange(term: string) {
    this.search$.next(term);
  }

  goToPage(page: number) {
    if (page < 1 || page > this.totalPages()) return;
    this.currentPage.set(page);
    this.persistState();
    this.loadData();
  }

  onPageSizeChange(size: number) {
    this.pageSize.set(Number(size));
    this.currentPage.set(1);
    this.persistState();
    this.loadData();
  }

  onRowSelected(_event: RowSelectedEvent) {
    /* reserved */
  }

  onSelectionChanged(event: SelectionChangedEvent) {
    const rows = (event.api.getSelectedRows() as T[]) ?? [];
    this.selectedRows.set(rows);
    this.selectionChange.emit(rows);
  }

  clearSelection(): void {
    this.gridApi?.deselectAll();
    this.selectedRows.set([]);
    this.selectionChange.emit([]);
  }

  private updateVisiblePages() {
    const total = this.totalPages();
    const current = this.currentPage();
    const pages: number[] = [];
    const start = Math.max(1, current - 2);
    const end = Math.min(total, current + 2);
    for (let i = start; i <= end; i++) pages.push(i);
    this.visiblePages.set(pages);
  }

  // ── Persisted state ───────────────────────────────────────────────

  private restoreState(): void {
    const key = this.resolvedStateKey();
    if (!key) return;
    const saved = this.tableState.read(key);
    if (!saved) return;
    this.currentPage.set(saved.currentPage);
    this.pageSize.set(saved.pageSize);
    this.searchTerm.set(saved.searchTerm);
    this.sortBy.set(saved.sortBy);
    this.sortDirection.set(saved.sortDirection);
  }

  private persistState(): void {
    const key = this.resolvedStateKey();
    if (!key) return;
    this.tableState.write(key, {
      currentPage: this.currentPage(),
      pageSize: this.pageSize(),
      searchTerm: this.searchTerm(),
      sortBy: this.sortBy(),
      sortDirection: this.sortDirection(),
    });
  }
}
