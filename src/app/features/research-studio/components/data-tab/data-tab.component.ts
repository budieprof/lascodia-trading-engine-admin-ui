import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { DataSourcesComponent } from '../data-sources/data-sources.component';
import { InputsEditorComponent } from '../inputs-editor/inputs-editor.component';
import { CostModelComponent } from '../cost-model/cost-model.component';
import { CostScenariosComponent } from '../cost-scenarios/cost-scenarios.component';
import { RunDatasetComponent } from '../run-dataset/run-dataset.component';
import { docValue } from '../../model/data-edits';
import type { DataSourceSort } from '../../model/data-coverage';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import type { StudyDataSources, TargetCatalog } from '../../types/data.types';

/** Typeahead wait after the last keystroke in a symbol field (each new term aborts the previous search). */
export const SYMBOL_DEBOUNCE_MS = 250;
/** Suggestions per search (the engine's page; the status line says when there are more). */
export const SYMBOL_SUGGESTIONS = 25;

/**
 * The study's Data & costs tab (W3): the data sources it can read, its declared inputs (source assertion, context
 * series, side inputs), the cost model and cost scenarios — all edited over the one study text — and, per run, what it
 * actually read (dataset snapshots, coverage per feed and session, corrections) and cost-scenario replays.
 */
@Component({
  selector: 'app-rs-data-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DataSourcesComponent,
    InputsEditorComponent,
    CostModelComponent,
    CostScenariosComponent,
    RunDatasetComponent,
  ],
  template: `
    <div data-testid="rs-data-tab">
      <!-- Sub-sections in the order a person checks data (brief §9): what the study reads, at what cost, how a
           cost replay changes a run, what a run actually read, then the instrument catalogue. The in-page nav
           scrolls to a section and moves focus to it (plain #fragments would leave the Angular route). -->
      <nav class="secnav" aria-label="Data and costs sections">
        @for (s of sections; track s.id) {
          <button
            type="button"
            class="secnav__btn"
            [attr.data-testid]="'rs-data-nav-' + s.id"
            (click)="jump(s.id)"
          >
            {{ s.label }}
          </button>
        }
      </nav>
      <div class="grid2">
        <div class="sec" id="rs-data-sec-inputs" tabindex="-1">
          <app-rs-inputs-editor
            [studyJson]="studyJson()"
            [readOnly]="readOnly()"
            [sideInputFields]="catalog()?.sideInputFields ?? null"
            [sideInputFieldDescriptions]="catalog()?.sideInputFieldDescriptions ?? null"
            [sideInputKinds]="catalog()?.sideInputKinds ?? sources()?.sideInputKinds ?? null"
            [countries]="countries()"
            [countryNames]="catalog()?.economicCountryNames ?? null"
            [symbols]="symbols()"
            [symbolSearchStatus]="symbolStatus()"
            (symbolQuery)="symbolQueries.next($event)"
            (edit)="edit.emit($event)"
          />
        </div>
        <div class="sec" id="rs-data-sec-costs" tabindex="-1">
          <app-rs-cost-model
            [studyJson]="studyJson()"
            [readOnly]="readOnly()"
            (edit)="edit.emit($event)"
          />
        </div>
      </div>
      <!-- Full width: the replay results table has 11 columns (it was clipped in a half-width card). -->
      <div class="sec" id="rs-data-sec-replay" tabindex="-1">
        <app-rs-cost-scenarios
          [runs]="runs()"
          [run]="run()"
          [studyJson]="studyJson()"
          [canReplay]="canReplay()"
          (openRun)="openRun.emit($event)"
        />
      </div>
      <div class="sec" id="rs-data-sec-read" tabindex="-1">
        <app-rs-run-dataset [runs]="runs()" [run]="run()" (openRun)="openRun.emit($event)" />
      </div>
      <div class="sec" id="rs-data-sec-instruments" tabindex="-1">
        <app-rs-data-sources
          [studySymbol]="studySymbol()"
          [initialSort]="sourceSort()"
          (sortChanged)="sourceSortChanged.emit($event)"
          (loaded)="sourcesLoaded($event)"
        />
      </div>
    </div>
  `,
  styleUrl: './w34-panel.scss',
})
export class DataTabComponent implements OnInit {
  readonly sections = [
    { id: 'inputs', label: 'Inputs' },
    { id: 'costs', label: 'Costs' },
    { id: 'replay', label: 'Cost replay' },
    { id: 'read', label: 'What a run read' },
    { id: 'instruments', label: 'Instruments' },
  ] as const;
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);

  private readonly api = inject(StudioDataApiService);
  private readonly auth = inject(AuthService);

  readonly studyId = input(0);
  readonly study = input<ResearchStudyDetail | null>(null);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  readonly readOnly = input(true);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  /** Gaps round 2: the data-source grid's sort from the page URL (`?dsSort=&dsDir=&dsTf=`), and each new one asked for. */
  readonly sourceSort = input<DataSourceSort | null>(null);
  readonly sourceSortChanged = output<DataSourceSort>();
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

  /** The data-sources panel's latest answer (side-input kinds, economic countries, the first page's symbols). */
  readonly sources = signal<StudyDataSources | null>(null);
  readonly catalog = signal<TargetCatalog | null>(null);
  /** Economic countries: the catalogue's named list, else the data-sources answer's codes. */
  readonly countries = computed<readonly string[]>(() => {
    const named = this.catalog()?.economicCountryNames;
    const codes = this.sources()?.economicCountries ?? [];
    return named ? [...new Set([...Object.keys(named), ...codes])].sort() : codes;
  });
  /**
   * Symbol suggestions for the context-series / side-input symbol fields: searched BY THE ENGINE as the person types
   * (debounced, the previous request aborted) — never a capped list filtered here. Before any typing: the first page.
   */
  readonly symbolQueries = new Subject<string>();
  private readonly searched = signal<{ term: string; symbols: string[]; total: number } | null>(
    null,
  );
  private readonly symbolSearching = signal(false);
  readonly symbols = computed<readonly string[]>(
    () => this.searched()?.symbols ?? (this.sources()?.instruments ?? []).map((i) => i.symbol),
  );
  readonly symbolStatus = computed(() => {
    const s = this.searched();
    if (this.symbolSearching()) return 'Searching instruments…';
    if (!s) return '';
    if (s.total < 0) return `Instruments could not be searched for “${s.term}”.`;
    if (!s.total) return `No instrument matches “${s.term}”.`;
    return s.total > s.symbols.length
      ? `${s.symbols.length} of ${s.total} instruments matching “${s.term}” suggested — type more to narrow.`
      : `${s.total} instrument(s) match “${s.term}”.`;
  });
  readonly studySymbol = computed(() =>
    String(docValue(this.studyJson(), ['dataset', 'symbol']) ?? ''),
  );
  /**
   * Cost replays need studio.run on a study the person may write (a read-only share recipient never replays) — and,
   * like every other write in the editor, not on an archived study.
   */
  readonly canReplay = computed(() => {
    const s = this.study();
    return (
      this.auth.hasPermission('studio.run') &&
      !!s &&
      !s.isArchived &&
      s.access?.canWrite !== false &&
      !s.quarantineId
    );
  });

  constructor() {
    this.symbolQueries
      .pipe(
        map((t) => t.trim()),
        debounceTime(SYMBOL_DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap((term) => {
          if (!term) return of(null);
          this.symbolSearching.set(true);
          return this.api
            .searchDataSources({
              search: term,
              currentPage: 1,
              itemCountPerPage: SYMBOL_SUGGESTIONS,
            })
            .pipe(
              map((r) =>
                r.status && r.data
                  ? {
                      term,
                      symbols: r.data.instruments.map((i) => i.symbol),
                      total: r.data.pager?.totalItemCount ?? r.data.instruments.length,
                    }
                  : { term, symbols: [], total: -1 },
              ),
              catchError(() => of({ term, symbols: [], total: -1 })),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((r) => {
        this.symbolSearching.set(false);
        this.searched.set(r);
      });
  }

  ngOnInit(): void {
    this.api.targetCatalog().subscribe({
      next: (r) => this.catalog.set(r.status ? r.data : null),
      error: () => this.catalog.set(null),
    });
  }

  /** Scrolls a sub-section into view and moves focus to it (keyboard users land where they asked). */
  jump(id: string): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>(`#rs-data-sec-${id}`);
    if (!el) return;
    el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }

  sourcesLoaded(d: StudyDataSources): void {
    // Kinds and countries are the same on every page; keep the first unsearched page's symbols as the default list.
    const prev = this.sources();
    if (!prev || (!d.pager?.filter && (d.pager?.currentPage ?? 1) === 1)) this.sources.set(d);
    else
      this.sources.set({
        ...prev,
        sideInputKinds: d.sideInputKinds,
        economicCountries: d.economicCountries,
      });
  }
}
