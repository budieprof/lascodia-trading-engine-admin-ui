import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AgGridAngular } from 'ag-grid-angular';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type PagedData, type PagerRequest } from '@core/api/api.types';
import { DataTableComponent } from './data-table.component';
import { TableStateService } from './table-state.service';

const row = { symbol: 'EURUSD', lots: 2 };
const key = 'spec.positions';

describe('DataTableComponent', () => {
  afterEach(() => {
    TestBed.inject(TableStateService).clear(key);
  });

  async function render(
    selectable = false,
    initialSort: { sortBy: string; sortDirection: 'asc' | 'desc' } | null = null,
  ) {
    const fixture = TestBed.createComponent(DataTableComponent<typeof row>);
    const fetchData = vi.fn(({ currentPage = 1, itemCountPerPage = 25, filter }: PagerRequest) => {
      const page: PagedData<typeof row> = {
        data: [row],
        pager: {
          currentPage,
          itemCountPerPage,
          filter,
          pageSize: itemCountPerPage,
          pageNo: Math.ceil(100 / itemCountPerPage),
          totalItemCount: 100,
        },
      };
      return of(page);
    });
    fixture.componentRef.setInput('columnDefs', [
      { field: 'symbol', headerName: 'Instrument' },
      { field: 'lots', headerName: 'Quantity' },
    ]);
    fixture.componentRef.setInput('fetchData', fetchData);
    fixture.componentRef.setInput('selectable', selectable);
    fixture.componentRef.setInput('stateKey', key);
    if (initialSort) fixture.componentRef.setInput('initialSort', initialSort);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const grid = fixture.debugElement.query(By.directive(AgGridAngular));
    return { fixture, root, grid, fetchData };
  }

  it('research kit v4: row classes, page sizes up to 200 and a custom search hint', async () => {
    const { fixture, root } = await render();
    const select = root.querySelector('select[aria-label="Rows per page"]') as HTMLSelectElement;
    expect(Array.from(select.options, (o) => o.value)).toEqual(['10', '25', '50', '100', '200']);
    fixture.componentRef.setInput('rowClass', (r: typeof row) =>
      r.lots > 1 ? 'rk-row-active' : undefined,
    );
    fixture.componentRef.setInput('searchPlaceholder', 'Symbol or id');
    fixture.componentRef.setInput('searchHint', 'Matches the symbol and the id.');
    fixture.detectChanges();
    const fn = fixture.componentInstance.getRowClassFn()!;
    expect(fn({ data: row })).toBe('rk-row-active');
    expect(fn({ data: { ...row, lots: 1 } })).toBeUndefined();
    const search = root.querySelector('input[type="search"]') as HTMLInputElement;
    expect(search.getAttribute('placeholder')).toBe('Symbol or id');
    const hint = root.querySelector('.search-hint')!;
    expect(hint.textContent).toContain('Matches the symbol');
    expect(search.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('renders the supplied column headers', async () => {
    const { root } = await render();
    const headers = root.querySelectorAll('.ag-header-cell-text');
    expect(Array.from(headers, (h) => h.textContent)).toEqual(['Instrument', 'Quantity']);
  });

  it('fetches the first page once on load', async () => {
    const { fetchData } = await render();
    expect(fetchData).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ currentPage: 1, itemCountPerPage: 25, filter: null }),
    );
  });

  it('forwards row clicks but not clicks on controls inside the row', async () => {
    const { fixture, grid } = await render();
    const clicked = vi.fn();
    fixture.componentInstance.rowClick.subscribe(clicked);
    grid.triggerEventHandler('rowClicked', {
      data: row,
      event: { target: document.createElement('button') },
    });
    expect(clicked).not.toHaveBeenCalled();
    grid.triggerEventHandler('rowClicked', {
      data: row,
      event: { target: document.createElement('span') },
    });
    expect(clicked).toHaveBeenCalledExactlyOnceWith(row);
  });

  it('shows bulk actions only while rows are selected and clears the selection', async () => {
    const { fixture, root, grid } = await render(true);
    const changed = vi.fn();
    fixture.componentInstance.selectionChange.subscribe(changed);
    const toolbar = () => root.querySelector('[role="toolbar"][aria-label="Bulk actions"]');
    expect(toolbar()).toBeNull();
    grid.triggerEventHandler('selectionChanged', { api: { getSelectedRows: () => [row] } });
    fixture.detectChanges();
    expect(toolbar()?.querySelector('strong')?.textContent).toBe('1');
    expect(changed).toHaveBeenLastCalledWith([row]);
    toolbar()!.querySelector<HTMLButtonElement>('[aria-label="Clear selection"]')!.click();
    fixture.detectChanges();
    expect(changed).toHaveBeenLastCalledWith([]);
    expect(toolbar()).toBeNull();
  });

  it('persists pagination under the supplied key in session storage', async () => {
    const { root } = await render();
    root.querySelector<HTMLButtonElement>('[aria-label="Page 3"]')!.click();
    // A fresh service cannot read the component's in-memory cache.
    expect(new TableStateService().read(key)).toMatchObject({ currentPage: 3, pageSize: 25 });
  });

  it('restores pagination and search before issuing the first request', async () => {
    new TableStateService().write(key, { currentPage: 2, pageSize: 10, searchTerm: 'EUR' });
    const { fetchData, root } = await render();
    expect(fetchData).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ currentPage: 2, itemCountPerPage: 10, filter: { search: 'EUR' } }),
    );
    expect(root.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe('EUR');
    expect(root.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
  });

  it('sends a seeded initial sort with the first request; a restored sort wins over it', async () => {
    const { fetchData } = await render(false, { sortBy: 'lots', sortDirection: 'desc' });
    expect(fetchData).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sortBy: 'lots', sortDirection: 'desc' }),
    );
    new TableStateService().write(key, {
      currentPage: 1,
      pageSize: 25,
      searchTerm: '',
      sortBy: 'symbol',
      sortDirection: 'asc',
    });
    const again = await render(false, { sortBy: 'lots', sortDirection: 'desc' });
    expect(again.fetchData).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sortBy: 'symbol', sortDirection: 'asc' }),
    );
  });

  it('fetches the next page and updates the active page on a pager click', async () => {
    const { fixture, root, fetchData } = await render();
    root.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    fixture.detectChanges();
    expect(fetchData).toHaveBeenCalledTimes(2);
    expect(fetchData).toHaveBeenLastCalledWith(expect.objectContaining({ currentPage: 2 }));
    expect(root.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
  });
  describe('failure is not empty', () => {
    const emptyPage = (): PagedData<typeof row> => ({
      data: [],
      pager: {
        currentPage: 1,
        itemCountPerPage: 25,
        filter: null,
        pageSize: 25,
        pageNo: 0,
        totalItemCount: 0,
      },
    });

    async function renderWith(
      fetchData: (p: PagerRequest) => Observable<PagedData<typeof row>>,
      error: string | null = null,
    ) {
      const fixture = TestBed.createComponent(DataTableComponent<typeof row>);
      fixture.componentRef.setInput('columnDefs', [{ field: 'symbol', headerName: 'Instrument' }]);
      fixture.componentRef.setInput('fetchData', fetchData);
      fixture.componentRef.setInput('stateKey', key);
      fixture.componentRef.setInput('emptyTitle', 'No open positions');
      if (error !== null) fixture.componentRef.setInput('error', error);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return { fixture, root: fixture.nativeElement as HTMLElement };
    }

    it('shows the empty state only for a successful empty answer', async () => {
      const { root } = await renderWith(() => of(emptyPage()));
      expect(root.querySelector('.empty-state')?.textContent).toContain('No open positions');
      expect(root.querySelector('app-error-state')).toBeNull();
    });

    it("shows the engine's refusal with a retry instead of the empty state", async () => {
      const fetchData = vi.fn(() =>
        throwError(
          () =>
            new ApiError('-11', 'Account is deactivated', {
              data: null,
              status: false,
              message: 'Account is deactivated',
              responseCode: '-11',
            }),
        ),
      );
      const { fixture, root } = await renderWith(fetchData);
      expect(root.querySelector('.empty-state')).toBeNull();
      const state = root.querySelector('app-error-state');
      expect(state?.textContent).toContain('Could not load');
      expect(state?.textContent).toContain('Account is deactivated');

      const retried = vi.fn();
      fixture.componentInstance.retry.subscribe(retried);
      fetchData.mockImplementation(
        () =>
          of({
            ...emptyPage(),
            data: [row],
            pager: { ...emptyPage().pager, totalItemCount: 1, pageNo: 1 },
          }) as never,
      );
      state!.querySelector<HTMLButtonElement>('button')!.click();
      fixture.detectChanges();
      expect(retried).toHaveBeenCalledOnce();
      expect(fetchData).toHaveBeenCalledTimes(2);
      expect(root.querySelector('app-error-state')).toBeNull();
      expect(fixture.componentInstance.loadError()).toBeNull();
    });

    it('says the engine could not be reached on a transport failure', async () => {
      const { root } = await renderWith(() =>
        throwError(() => new HttpErrorResponse({ status: 0 })),
      );
      expect(root.querySelector('app-error-state')?.textContent).toContain(
        'The engine could not be reached.',
      );
    });

    it('keeps the last rows on a failed refresh and marks them stale', async () => {
      let fail = false;
      const { fixture, root } = await renderWith(() =>
        fail
          ? throwError(() => new HttpErrorResponse({ status: 502 }))
          : of({
              data: [row],
              pager: {
                currentPage: 1,
                itemCountPerPage: 25,
                filter: null,
                pageSize: 25,
                pageNo: 1,
                totalItemCount: 1,
              },
            }),
      );
      fail = true;
      fixture.componentInstance.loadData();
      fixture.detectChanges();
      expect(fixture.componentInstance.rowData()).toEqual([row]);
      expect(root.querySelector('.table-error-banner')?.textContent).toContain('Could not refresh');
      expect(root.querySelector('app-error-state')).toBeNull();
    });

    it('shows a page-supplied error over an empty result', async () => {
      const { root } = await renderWith(
        () => of(emptyPage()),
        'The closed-position window could not be read.',
      );
      expect(root.querySelector('.empty-state')).toBeNull();
      expect(root.querySelector('app-error-state')?.textContent).toContain(
        'closed-position window',
      );
    });
  });
});
