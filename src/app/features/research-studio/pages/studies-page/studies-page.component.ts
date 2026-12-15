import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, map } from 'rxjs';
import type { ColDef } from 'ag-grid-community';

import type { PagedData, Pager, PagerRequest } from '@core/api/api.types';
import { LscCanDirective } from '@core/auth/can.directive';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { DataTableComponent } from '@shared/components/data-table/data-table.component';

import { NotebooksCardComponent } from '../../components/notebooks-card/notebooks-card.component';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import { MAX_LEDGER_BYTES, fmt } from '../../research-studio.logic';
import { setJsonValue } from '../../model/json-source';
import type { ResearchStudySummary, ResearchTrialCensus } from '../../research-studio.types';
import {
  type EntryDraft,
  type StudioEntry,
  entryDraft,
  parseEntry,
} from '../../research-studio.entry';

function emptyPager(): Pager {
  return {
    totalItemCount: 0,
    filter: null,
    currentPage: 1,
    itemCountPerPage: 20,
    pageNo: 1,
    pageSize: 20,
  };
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
  imports: [
    FormsModule,
    DatePipe,
    PageHeaderComponent,
    DataTableComponent,
    LscCanDirective,
    NotebooksCardComponent,
  ],
  template: `
    <app-page-header
      title="Research Studio"
      subtitle="Private studies: Pine features, barrier targets, chronological folds and model comparisons on development data"
    >
      <div class="flex gap-2 items-center">
        <label class="text-sm flex items-center gap-1">
          <input
            type="checkbox"
            [ngModel]="includeArchived()"
            (ngModelChange)="toggleArchived($event)"
          />
          Show archived
        </label>
        <button
          *lscCan="'studio.edit'"
          type="button"
          class="btn btn-primary"
          (click)="creating.set(!creating())"
        >
          New study
        </button>
      </div>
    </app-page-header>

    @if (creating()) {
      <section class="card p-4 mb-4 create" aria-label="New study">
        @if (entry(); as e) {
          <p class="text-sm mb-3" role="status">
            Prefilled from {{ entrySourceLabel(e) }}
            @if (e.symbol || e.timeframe) {
              for {{ e.symbol }} {{ e.timeframe }}
            }
            : the worked example with this market written in. Nothing is created until you press
            Create.
          </p>
        }
        <p class="text-sm mb-3 muted">
          A new study starts from the worked example — EURUSD H1, momentum vs momentum + volatility
          compression, a 2-ATR / 1-ATR long barrier over 24 bars, eight rolling folds and 2024
          reserved. Change anything in the editor.
        </p>
        <div class="flex gap-2 items-end flex-wrap">
          <label class="flex flex-col text-sm">
            Name
            <input
              class="input"
              [(ngModel)]="name"
              maxlength="200"
              placeholder="Compression beyond momentum"
            />
          </label>
          <label class="flex flex-col text-sm grow">
            Question (optional)
            <input
              class="input"
              [(ngModel)]="description"
              maxlength="4000"
              placeholder="Does volatility compression add information beyond momentum?"
            />
          </label>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="!name.trim() || busy()"
            (click)="create()"
          >
            Create
          </button>
          <button type="button" class="btn" (click)="creating.set(false)">Cancel</button>
        </div>
        @if (error()) {
          <p class="error mt-2" role="alert">{{ error() }}</p>
        }
      </section>
    }

    <section class="card p-4 mb-4 census" aria-label="Trial census">
      <header class="census__head">
        <h3>Trial census</h3>
        <button
          *lscCan="'studio.edit'"
          type="button"
          class="btn"
          (click)="importing.set(!importing())"
        >
          Import ledger
        </button>
      </header>
      @if (census(); as c) {
        <div class="tiles">
          <div>
            <strong>{{ c.studioTrials }}</strong
            ><span>studio trials</span>
          </div>
          <div>
            <strong>{{ c.studioSearchVariants }}</strong
            ><span>search variants</span>
          </div>
          <div>
            <strong>{{ c.importedTrials }}</strong
            ><span>imported trials</span>
          </div>
          <div>
            <strong>{{ c.families }}</strong
            ><span>families</span>
          </div>
          <div>
            <strong>{{ c.studioTrials + c.importedTrials }}</strong
            ><span>combined N</span>
          </div>
        </div>
        <p class="muted text-sm">{{ c.note }}</p>
        @if (c.ledgers.length) {
          <table class="tbl">
            <thead>
              <tr>
                <th>Ledger</th>
                <th>Rows</th>
                <th>Imported by</th>
                <th>When</th>
                <th>Top families</th>
              </tr>
            </thead>
            <tbody>
              @for (l of c.ledgers; track l.id) {
                <tr>
                  <td>
                    {{ l.name }}
                    @if (l.description) {
                      <span class="muted">— {{ l.description }}</span>
                    }
                  </td>
                  <td>{{ l.rowCount }}</td>
                  <td>{{ l.importedBy }}</td>
                  <td>{{ l.importedAtUtc | date: 'd MMM y, HH:mm' }}</td>
                  <td>
                    @for (f of l.families.slice(0, 3); track f.family) {
                      <span class="fam"
                        >{{ f.family }} ({{ f.trials }}
                        @if (f.bestTStat !== null) {
                          , best t {{ fmt(f.bestTStat, 2) }}
                        }
                        )</span
                      >
                    }
                    @if (l.families.length > 3) {
                      <span class="muted">+{{ l.families.length - 3 }} more</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      } @else if (censusError()) {
        <p class="error text-sm" role="alert">{{ censusError() }}</p>
      } @else {
        <p class="muted text-sm">Loading…</p>
      }

      @if (importing()) {
        <div class="import mt-3" aria-label="Import ledger">
          <p class="text-sm muted mb-2">
            A TRIALS.csv-style ledger (columns <code>trial_id</code> and
            <code>family</code> required; RFC 4180 quoting), at most 8 MB. Imported trials are
            exploratory and count toward the census; the same file twice is refused.
          </p>
          <div class="flex gap-2 items-end flex-wrap">
            <label class="flex flex-col text-sm">
              Name
              <input
                class="input"
                [(ngModel)]="ledgerName"
                maxlength="200"
                placeholder="EURUSD H1 sweep 2026-12"
              />
            </label>
            <label class="flex flex-col text-sm grow">
              Description (optional)
              <input class="input" [(ngModel)]="ledgerDescription" maxlength="2000" />
            </label>
            <label class="flex flex-col text-sm">
              CSV file
              <input type="file" accept=".csv,text/csv" (change)="onLedgerFile($event)" />
            </label>
            <button
              type="button"
              class="btn btn-primary"
              [disabled]="!ledgerName.trim() || !ledgerFile() || importBusy()"
              (click)="importLedger()"
            >
              {{ importBusy() ? 'Importing…' : 'Import' }}
            </button>
            <button type="button" class="btn" (click)="importing.set(false)">Cancel</button>
          </div>
          @if (importMessage(); as m) {
            <p class="text-sm mt-2" [class.error]="m.kind === 'error'" role="status">
              {{ m.text }}
            </p>
          }
        </div>
      }
    </section>

    <app-notebooks-card *lscCan="'studio.notebook'" />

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
      .muted {
        color: var(--text-tertiary);
      }
      .error {
        color: var(--loss);
      }
      .input {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 6px 8px;
        background: transparent;
      }
      .create,
      .census {
        border: 1px solid var(--border);
        border-radius: 10px;
      }
      .census__head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 8px;
      }
      .census__head h3 {
        font-size: 1rem;
        font-weight: 600;
        margin: 0;
      }
      .tiles {
        display: flex;
        gap: 20px;
        flex-wrap: wrap;
        margin-bottom: 6px;
      }
      .tiles div {
        display: flex;
        flex-direction: column;
      }
      .tiles strong {
        font-size: 1.25rem;
        font-variant-numeric: tabular-nums;
      }
      .tiles span {
        font-size: 0.78rem;
        color: var(--text-tertiary);
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.82rem;
        margin-top: 6px;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
        vertical-align: top;
      }
      .fam {
        margin-right: 8px;
      }
      .grow {
        flex: 1;
        min-width: 0;
      }
    `,
  ],
})
export class StudiesPageComponent implements OnInit {
  private readonly api = inject(ResearchStudioApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly date = new DatePipe('en-GB');
  private readonly table = viewChild(DataTableComponent);

  readonly creating = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly includeArchived = signal(false);
  name = '';
  description = '';

  readonly fmt = fmt;
  readonly census = signal<ResearchTrialCensus | null>(null);
  readonly censusError = signal<string | null>(null);
  readonly importing = signal(false);
  readonly importBusy = signal(false);
  readonly ledgerFile = signal<File | null>(null);
  readonly importMessage = signal<{ kind: 'error' | 'info'; text: string } | null>(null);
  ledgerName = '';
  ledgerDescription = '';

  /** A prefilled "New study" from another ML page (query parameters; see `research-studio.entry.ts`). */
  readonly entry = signal<StudioEntry | null>(null);
  private draft: EntryDraft | null = null;

  ngOnInit(): void {
    this.loadCensus();
    const q = this.route.snapshot.queryParamMap;
    const entry = parseEntry((k) => q.get(k));
    if (entry) {
      this.entry.set(entry);
      this.creating.set(true);
      this.api.capabilities().subscribe((r) => {
        this.draft = entryDraft(
          entry,
          r.data?.templateStudyJson ?? null,
          r.data?.templateFeatureSource ?? null,
        );
        if (!this.name) this.name = this.draft.name;
        if (!this.description) this.description = this.draft.description;
        this.cdr.markForCheck();
      });
    }
  }

  entrySourceLabel(e: StudioEntry): string {
    return e.source === 'symbolic-features'
      ? `Symbolic Features${e.featureId ? ` (feature #${e.featureId})` : ''}`
      : e.source === 'training-queue'
        ? `the Training Queue${e.trainingRunId ? ` (run #${e.trainingRunId})` : ''}`
        : 'ML Models';
  }

  loadCensus(): void {
    this.api.census().subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.census.set(r.data);
          this.censusError.set(null);
        } else this.censusError.set(r.message ?? 'The trial census could not be loaded.');
      },
      error: (e: unknown) =>
        this.censusError.set(
          e instanceof Error ? e.message : 'The trial census could not be loaded.',
        ),
    });
  }

  onLedgerFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.importMessage.set(null);
    if (file && file.size > MAX_LEDGER_BYTES) {
      this.ledgerFile.set(null);
      input.value = '';
      this.importMessage.set({
        kind: 'error',
        text: `The ledger must be at most ${MAX_LEDGER_BYTES / (1024 * 1024)} MB.`,
      });
      return;
    }
    this.ledgerFile.set(file);
    if (file && !this.ledgerName.trim()) this.ledgerName = file.name.replace(/\.csv$/i, '');
  }

  /** Reads the chosen CSV as text in the browser and imports it into the organisation's trial census. */
  async importLedger(): Promise<void> {
    const file = this.ledgerFile();
    const name = this.ledgerName.trim();
    if (!file || !name || this.importBusy()) return;
    this.importBusy.set(true);
    this.importMessage.set(null);
    let csv: string;
    try {
      csv = await file.text();
    } catch {
      this.importBusy.set(false);
      this.importMessage.set({ kind: 'error', text: 'The file could not be read.' });
      return;
    }
    this.api
      .importLedger({ name, description: this.ledgerDescription.trim() || null, csv })
      .subscribe({
        next: (r) => {
          this.importBusy.set(false);
          this.importMessage.set({
            kind: r.status ? 'info' : 'error',
            text: r.message ?? (r.status ? 'Ledger imported.' : 'The ledger was not imported.'),
          });
          if (r.status) {
            this.ledgerName = '';
            this.ledgerDescription = '';
            this.ledgerFile.set(null);
            this.loadCensus();
          }
        },
        error: (e: unknown) => {
          this.importBusy.set(false);
          this.importMessage.set({
            kind: 'error',
            text: e instanceof Error ? e.message : 'The ledger was not imported.',
          });
        },
      });
  }

  readonly columnDefs: ColDef<ResearchStudySummary>[] = [
    { field: 'name', headerName: 'Study', flex: 2, sortable: true },
    {
      headerName: 'Market',
      valueGetter: (p) => (p.data?.symbol ? `${p.data.symbol} ${p.data.timeframe ?? ''}` : '—'),
      width: 130,
    },
    { field: 'latestRevisionNumber', headerName: 'Revisions', width: 110 },
    { field: 'runCount', headerName: 'Runs', width: 90 },
    {
      field: 'trialCount',
      headerName: 'Trials',
      width: 90,
      headerTooltip: 'Every candidate ever run counts toward the trial history.',
    },
    {
      field: 'lastRunStatus',
      headerName: 'Last run',
      width: 120,
      valueFormatter: (p) => p.value ?? '—',
    },
    {
      field: 'updatedAtUtc',
      headerName: 'Updated',
      width: 160,
      sortable: true,
      valueFormatter: (p) => this.date.transform(p.value, 'd MMM y, HH:mm') ?? '',
    },
    {
      field: 'isArchived',
      headerName: '',
      width: 100,
      valueFormatter: (p) => (p.value ? 'Archived' : ''),
    },
  ];

  readonly fetch = (params: PagerRequest): Observable<PagedData<ResearchStudySummary>> =>
    this.api
      .list({
        ...params,
        filter: {
          search: (params.filter as { search?: string } | null)?.search,
          includeArchived: this.includeArchived(),
        },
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
    const d = this.entry() ? this.draft : null;
    this.api
      .create({
        name: this.name.trim(),
        description: this.description.trim() || null,
        studyJson: d?.studyJson ? this.withName(d.studyJson) : null,
        featureSource: d?.featureSource ?? null,
      })
      .subscribe({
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

  /** The prefilled document carries the chosen study name too (the document's `name` is required). */
  private withName(studyJson: string): string {
    try {
      return setJsonValue(studyJson, ['name'], this.name.trim());
    } catch {
      return studyJson;
    }
  }
}
