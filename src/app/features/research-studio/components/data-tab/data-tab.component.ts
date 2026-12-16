import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { AuthService } from '@core/auth/auth.service';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { DataSourcesComponent } from '../data-sources/data-sources.component';
import { InputsEditorComponent } from '../inputs-editor/inputs-editor.component';
import { CostModelComponent } from '../cost-model/cost-model.component';
import { CostScenariosComponent } from '../cost-scenarios/cost-scenarios.component';
import { RunDatasetComponent } from '../run-dataset/run-dataset.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../model/panel-state';
import { docValue } from '../../model/data-edits';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import type { StudyDataSources, TargetCatalog } from '../../types/data.types';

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
    <div class="grid2" data-testid="rs-data-tab">
      <div>
        <app-rs-inputs-editor
          [studyJson]="studyJson()"
          [readOnly]="readOnly()"
          [sideInputFields]="catalog()?.sideInputFields ?? null"
          [sideInputKinds]="catalog()?.sideInputKinds ?? sources().data?.sideInputKinds ?? null"
          [countries]="sources().data?.economicCountries ?? []"
          [symbols]="symbols()"
          (edit)="edit.emit($event)"
        />
        <app-rs-cost-model
          [studyJson]="studyJson()"
          [readOnly]="readOnly()"
          (edit)="edit.emit($event)"
        />
      </div>
      <div>
        <app-rs-run-dataset [runs]="runs()" [run]="run()" />
        <app-rs-cost-scenarios
          [runs]="runs()"
          [run]="run()"
          [studyJson]="studyJson()"
          [canReplay]="canReplay()"
        />
      </div>
    </div>
    <app-rs-data-sources
      [state]="sources()"
      [studySymbol]="studySymbol()"
      (reload)="loadSources()"
    />
  `,
  styleUrl: './w34-panel.scss',
})
export class DataTabComponent implements OnInit {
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
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

  readonly sources = signal<PanelState<StudyDataSources>>(LOADING);
  readonly catalog = signal<TargetCatalog | null>(null);
  readonly symbols = computed(() => (this.sources().data?.instruments ?? []).map((i) => i.symbol));
  readonly studySymbol = computed(() =>
    String(docValue(this.studyJson(), ['dataset', 'symbol']) ?? ''),
  );
  /** Cost replays need studio.run on a study the person may write (a read-only share recipient never replays). */
  readonly canReplay = computed(() => {
    const s = this.study();
    return (
      this.auth.hasPermission('studio.run') &&
      !!s &&
      s.access?.canWrite !== false &&
      !s.quarantineId
    );
  });

  ngOnInit(): void {
    this.loadSources();
    this.api.targetCatalog().subscribe({
      next: (r) => this.catalog.set(r.status ? r.data : null),
      error: () => this.catalog.set(null),
    });
  }

  loadSources(): void {
    this.sources.set(LOADING);
    this.api.dataSources().subscribe({
      next: (r) =>
        this.sources.set(
          envelopeState(
            r,
            'The data sources could not be read.',
            (d) => !d.instruments.length && !d.externalDependencies.length,
          ),
        ),
      error: (e: unknown) =>
        this.sources.set(failureState(e, 'The data sources could not be read.')),
    });
  }
}
