import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AgGridAngular } from 'ag-grid-angular';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PagedData, PagerRequest } from '@core/api/api.types';
import { DataTableComponent } from './data-table.component';
import { TableStateService } from './table-state.service';

const row = { symbol: 'EURUSD', lots: 2 };
const key = 'spec.positions';

describe('DataTableComponent', () => {
  afterEach(() => {
    TestBed.inject(TableStateService).clear(key);
  });

  async function render(selectable = false) {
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
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const grid = fixture.debugElement.query(By.directive(AgGridAngular));
    return { fixture, root, grid, fetchData };
  }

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

  it('fetches the next page and updates the active page on a pager click', async () => {
    const { fixture, root, fetchData } = await render();
    root.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    fixture.detectChanges();
    expect(fetchData).toHaveBeenCalledTimes(2);
    expect(fetchData).toHaveBeenLastCalledWith(expect.objectContaining({ currentPage: 2 }));
    expect(root.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
  });
});
