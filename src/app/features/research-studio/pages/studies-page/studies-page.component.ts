import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Observable, map } from 'rxjs';
import type { ColDef } from 'ag-grid-community';

import type { PagedData, Pager, PagerRequest } from '@core/api/api.types';
import { LscCanDirective } from '@core/auth/can.directive';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { ResearchStudySummary } from '../../research-studio.types';

function emptyPager(): Pager {
  return { totalItemCount: 0, filter: null, currentPage: 1, itemCountPerPage: 20, pageNo: 1, pageSize: 20 };
}

/**
 * Research Studio — the organisation's private studies. A study turns Pine indicator outputs into
 * features, builds a barrier target, plans chronological folds and compares candidate models on
 * identical rows. Nothing here changes a platform model, live score, setting or order.
 */
@Component({
  selector: 'app-research-studies-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PageHeaderComponent, DataTableComponent, LscCanDirective],
  template: `
    <app-page-header
      title="Research Studio"
      subtitle="Private studies: Pine features, barrier targets, chronological folds and model comparisons on development data"
    >
      <div class="flex gap-2 items-center">
        <label class="text-sm flex items-center gap-1">
          <input type="checkbox" [ngModel]="includeArchived()" (ngModelChange)="toggleArchived($event)" />
          Show archived
        </label>
        <button *lscCan="'studio.edit'" type="button" class="btn btn-primary" (click)="creating.set(!creating())">
          New study
        </button>
      </div>
    </app-page-header>

    @if (creating()) {
      <section class="card p-4 mb-4 create" aria-label="New study">
        <p class="text-sm mb-3 muted">
          A new study starts from the worked example — EURUSD H1, momentum vs momentum + volatility
          compression, a 2-ATR / 1-ATR long barrier over 24 bars, eight rolling folds and 2024 reserved.
          Change anything in the editor.
        </p>
        <div class="flex gap-2 items-end flex-wrap">
          <label class="flex flex-col text-sm">
            Name
            <input class="input" [(ngModel)]="name" maxlength="200" placeholder="Compression beyond momentum" />
          </label>
          <label class="flex flex-col text-sm grow">
            Question (optional)
            <input class="input" [(ngModel)]="description" maxlength="4000"
                   placeholder="Does volatility compression add information beyond momentum?" />
          </label>
          <button type="button" class="btn btn-primary" [disabled]="!name.trim() || busy()" (click)="create()">Create</button>
          <button type="button" class="btn" (click)="creating.set(false)">Cancel</button>
        </div>
        @if (error()) {
          <p class="error mt-2" role="alert">{{ error() }}</p>
        }
      </section>
    }

    <app-data-table
      [columnDefs]="columnDefs"
      [fetchData]="fetch"
      [searchable]="true"
      emptyTitle="No studies yet"
      emptyDescription="Create a study to test whether a feature adds predictive information."
      (rowClick)="open($event)"
    />
  `,
  styles: [
    `
      .muted { color: var(--text-tertiary); }
      .error { color: var(--loss); }
      .input { border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; background: transparent; }
      .create { border: 1px solid var(--border); border-radius: 10px; }
    `,
  ],
})
export class StudiesPageComponent {
  private readonly api = inject(ResearchStudioApiService);
  private readonly router = inject(Router);
  private readonly date = new DatePipe('en-GB');
  private readonly table = viewChild(DataTableComponent);

  readonly creating = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly includeArchived = signal(false);
  name = '';
  description = '';

  readonly columnDefs: ColDef<ResearchStudySummary>[] = [
    { field: 'name', headerName: 'Study', flex: 2, sortable: true },
    {
      headerName: 'Market',
      valueGetter: (p) => (p.data?.symbol ? `${p.data.symbol} ${p.data.timeframe ?? ''}` : '—'),
      width: 130,
    },
    { field: 'latestRevisionNumber', headerName: 'Revisions', width: 110 },
    { field: 'runCount', headerName: 'Runs', width: 90 },
    { field: 'trialCount', headerName: 'Trials', width: 90, headerTooltip: 'Every candidate ever run counts toward the trial history.' },
    { field: 'lastRunStatus', headerName: 'Last run', width: 120, valueFormatter: (p) => p.value ?? '—' },
    {
      field: 'updatedAtUtc',
      headerName: 'Updated',
      width: 160,
      sortable: true,
      valueFormatter: (p) => this.date.transform(p.value, 'd MMM y, HH:mm') ?? '',
    },
    { field: 'isArchived', headerName: '', width: 100, valueFormatter: (p) => (p.value ? 'Archived' : '') },
  ];

  readonly fetch = (params: PagerRequest): Observable<PagedData<ResearchStudySummary>> =>
    this.api
      .list({
        ...params,
        filter: { search: (params.filter as { search?: string } | null)?.search, includeArchived: this.includeArchived() },
        sortBy: params.sortBy ?? 'UpdatedAtUtc',
        sortDirection: params.sortDirection ?? 'desc',
      })
      .pipe(map((res) => res.data ?? { pager: emptyPager(), data: [] }));

  toggleArchived(v: boolean): void {
    this.includeArchived.set(v);
    this.table()?.loadData();
  }

  open(row: ResearchStudySummary): void {
    void this.router.navigate(['/research-studio', row.id]);
  }

  create(): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.create({ name: this.name.trim(), description: this.description.trim() || null }).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (res.status && res.data) void this.router.navigate(['/research-studio', res.data]);
        else this.error.set(res.message ?? 'The study could not be created.');
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(e instanceof Error ? e.message : 'The study could not be created.');
      },
    });
  }
}
