import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { KeyValuePipe } from '@angular/common';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { RkKpiStripComponent, age, type RkKpi } from '@shared/components/research-kit';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
  StudyPlan,
} from '../../research-studio.types';
import type { StudioCapabilitiesW5 } from '../../types/models.types';
import { StudioModelsApiService } from '../../services/studio-models-api.service';
import {
  IDLE,
  LOADING,
  type PanelState,
  envelopeState,
  failureState,
} from '../../model/panel-state';
import { type LearnerState, type StudyModel, buildStudyModel } from '../../model/study-model';
import {
  ALL_FIELDS,
  LIMITS,
  PREPROCESS_IMPUTE,
  PREPROCESS_SCALE,
  SEARCH_MODES,
  type SearchMode,
  isAdaptiveMode,
} from '../../model/study-schema';
import {
  clearLearnerPreprocess,
  parseNumberList,
  setField,
  setLearnerPreprocess,
  setLearnerSearch,
  setRobustness,
} from '../../model/study-edits';
import {
  type AdapterRow,
  POOL_STATUS_LABEL,
  adapterRows,
  filterAdapterRows,
  memoryBasisText,
  memoryRatio,
  num,
  poolIsStale,
  preprocessProblems,
  preprocessSummary,
  ratioText,
  robustnessProblems,
  searchCandidates,
  searchProblems,
  searchWithMode,
  stackingProblems,
  studyTaskType,
} from '../../model/models-logic';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { StudioUtcPipe } from '../studio-pipes';

const VALIDATION_TYPE = ALL_FIELDS.find((f) => f.path.join('.') === 'validation.type')!;

/**
 * Models & validation (W5, plan §7): the ONE adapter catalogue as the engine declares it next to what the live
 * research worker pool can actually run, and the study document's model settings — validation scheme (rolling /
 * expanding), each learner's fitted-on-fit-rows preprocessing and search mode (grid / random / halving / tpe with the
 * adaptive settings), the stacking ensembles and the robustness lists — every change a byte-preserving edit of the
 * ONE document text (emitted as `edit`, so undo, recovery and validation apply). Plan estimates come from the
 * editor's validation plan.
 */
@Component({
  selector: 'app-rs-models-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SelectValueDirective,
    StudioUtcPipe,
    KeyValuePipe,
    PanelStateComponent,
    RkKpiStripComponent,
  ],
  templateUrl: './models-tab.component.html',
  styleUrl: './w5-panels.scss',
})
export class ModelsTabComponent {
  private readonly api = inject(StudioModelsApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // Inputs the editor page binds (kept from the foundation stub).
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
  /** Optional: the editor's current validation plan (its `estimates` are shown). */
  readonly plan = input<StudyPlan | null>(null);
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

  readonly limits = LIMITS;

  /** W10/W11c: estimate vs measured cost per run (from the runs list: `admission`, `resourceUsage`, `listSummary`). */
  readonly measuredRuns = computed(() =>
    this.runs()
      .filter((r) => r.admission || r.resourceUsage || r.listSummary?.wallSeconds != null)
      .slice(0, 20)
      .map((r) => {
        const sec = (v: number | null | undefined) =>
          v == null ? '—' : v < 90 ? `${v.toFixed(1)} s` : `${(v / 60).toFixed(1)} min`;
        const peak = r.resourceUsage?.peakWorkingSetMb ?? r.listSummary?.peakWorkingSetMb ?? null;
        const estMb =
          r.admission?.estimatedMemoryMb ??
          r.listSummary?.estimatedMemoryMb ??
          r.resourceUsage?.estimatedMemoryMb ??
          null;
        const memRatio =
          r.resourceUsage?.memoryActualOverEstimate ??
          r.listSummary?.memoryActualOverEstimate ??
          memoryRatio(r.resourceUsage, estMb);
        const timeRatio =
          r.resourceUsage?.actualOverEstimate ??
          (r.listSummary?.wallSeconds != null && (r.listSummary?.estimatedSeconds ?? 0) > 0
            ? r.listSummary.wallSeconds / r.listSummary.estimatedSeconds!
            : null);
        return {
          id: r.id,
          status: r.status,
          estimated: sec(r.admission?.estimatedSeconds ?? r.listSummary?.estimatedSeconds),
          estimatedMemory: estMb == null ? '—' : `${estMb.toFixed(0)} MB`,
          memoryBasis:
            memoryBasisText(r.admission) ?? (r.admission ? 'memory basis not recorded' : null),
          wall: sec(r.resourceUsage?.wallSeconds ?? r.listSummary?.wallSeconds),
          cpu: sec(r.resourceUsage?.cpuSeconds ?? r.listSummary?.cpuSeconds),
          peak: peak == null ? '—' : `${peak.toFixed(0)} MB`,
          ratio: ratioText(timeRatio),
          memoryRatio: ratioText(memRatio),
        };
      }),
  );
  readonly searchModes = SEARCH_MODES;
  readonly imputeOptions = PREPROCESS_IMPUTE;
  readonly scaleOptions = PREPROCESS_SCALE;
  readonly poolLabel = POOL_STATUS_LABEL;
  readonly num = num;
  readonly preprocessSummary = preprocessSummary;
  readonly searchCandidates = searchCandidates;
  readonly isAdaptiveMode = isAdaptiveMode;

  readonly capsState = signal<PanelState<StudioCapabilitiesW5>>(IDLE);
  readonly taskFilter = signal('');
  readonly originFilter = signal('');
  readonly showUnavailable = signal(true);
  readonly formErrors = signal<Record<string, string>>({});
  private sub: Subscription | null = null;
  private modelCache: StudyModel | null = null;

  /** Document edits need studio.edit AND an editable study (the page's `readOnly`: archived, shared read-only…). */
  readonly canEdit = computed(() => !this.readOnly() && this.auth.hasPermission('studio.edit'));

  readonly capabilities = computed(() => this.capsState().data);
  readonly learnerSpecs = computed(
    () => this.capabilities()?.learners ?? this.caps()?.learners ?? null,
  );
  readonly model = computed<StudyModel>(() => {
    const m = buildStudyModel(this.studyJson(), this.modelCache, {
      learners: this.learnerSpecs(),
    });
    this.modelCache = m;
    return m;
  });
  readonly task = computed(() => studyTaskType(this.model().value));

  readonly rows = computed<AdapterRow[]>(() =>
    adapterRows(this.capabilities()?.adapters ?? [], this.capabilities()?.workerPool),
  );
  readonly visibleRows = computed(() =>
    filterAdapterRows(this.rows(), this.taskFilter(), this.originFilter()).filter(
      (r) => this.showUnavailable() || r.status !== 'unavailable',
    ),
  );
  readonly taskTypes = computed(
    () =>
      this.capabilities()?.taskTypes ??
      [...new Set(this.rows().flatMap((r) => r.adapter.taskTypes))].sort(),
  );
  readonly pool = computed(() => this.capabilities()?.workerPool ?? null);
  readonly poolStale = computed(() => poolIsStale(this.pool()));
  /**
   * The pool at a glance, from the capabilities answer only: live workers, the newest report's age, and how many
   * catalogue architectures the pool can run now (of the catalogue). Unknown stays "—", never 0.
   */
  readonly poolKpis = computed<RkKpi[]>(() => {
    const p = this.pool();
    const rows = this.rows();
    const runnable = rows.filter((r) => r.status === 'runnable').length;
    return [
      {
        label: 'Live workers',
        value: p ? p.liveWorkers : null,
        unit: 'workers',
        caption: p
          ? p.liveWorkers === 0
            ? 'none: runs wait'
            : 'reporting now'
          : 'pool view not sent',
        tone: p && p.liveWorkers === 0 ? 'bad' : undefined,
      },
      {
        label: 'Newest report',
        value: p ? (p.newestReportUtc ? age(p.newestReportUtc) : 'never') : null,
        caption: this.poolStale()
          ? `stale: older than ${p?.staleAfterSeconds} s`
          : 'worker probe-fits',
        tone: this.poolStale() ? 'warn' : undefined,
      },
      {
        label: 'Runnable architectures',
        value: p ? runnable : null,
        caption: p ? `of ${rows.length} in the catalogue` : 'needs the pool view',
      },
      {
        label: 'Learners in this study',
        value: this.model().learners.length,
        unit: 'learners',
        caption: `task: ${this.task()}`,
      },
    ];
  });

  readonly validationType = computed(() => {
    const v = (this.model().value?.['validation'] ?? {}) as Record<string, unknown>;
    return typeof v['type'] === 'string' ? v['type'] : 'rolling';
  });
  readonly validationTypes = computed(
    () => this.capabilities()?.validationTypes ?? ['rolling', 'expanding'],
  );

  readonly robustness = computed(() => {
    const ev = (this.model().value?.['evaluation'] ?? {}) as Record<string, unknown>;
    const r = (ev['robustness'] ?? null) as Record<string, unknown> | null;
    const list = (k: string) =>
      r && Array.isArray(r[k])
        ? (r[k] as unknown[]).filter((x): x is number => typeof x === 'number')
        : null;
    return { costStressPips: list('costStressPips'), entryDelays: list('entryDelays') };
  });

  readonly stacking = computed(() =>
    this.model().ensembles.map((e) => ({ e, problems: stackingProblems(e) })),
  );

  readonly estimates = computed(() => this.plan()?.estimates ?? null);

  constructor() {
    effect(() => {
      this.studyId();
      untracked(() => this.load());
    });
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  load(): void {
    this.sub?.unsubscribe();
    this.capsState.set(LOADING);
    this.sub = this.api.capabilities().subscribe({
      next: (r) =>
        this.capsState.set(
          envelopeState(r, 'The capabilities could not be read.', (d) => !d.adapters?.length),
        ),
      error: (e: unknown) =>
        this.capsState.set(failureState(e, 'The capabilities could not be read.')),
    });
  }

  /** The pool row for a learner's type (warn when the live pool cannot run it). */
  rowFor(type: string): AdapterRow | null {
    return this.rows().find((r) => r.adapter.architecture === type) ?? null;
  }

  taskMismatch(type: string): boolean {
    const a = this.rowFor(type)?.adapter;
    return !!a && !a.taskTypes.includes(this.task());
  }

  paramsText(r: AdapterRow): string {
    return (
      r.adapter.parameters.map((p) => `${p.name} ${p.default} [${p.min}–${p.max}]`).join('; ') ||
      '—'
    );
  }

  // ── Edits (each one byte-preserving, emitted) ─────────────────────────────

  private emit(text: string, label: string): void {
    if (!this.canEdit() || text === this.model().text) return;
    this.edit.emit({ text, label });
  }

  private setError(key: string, msg: string | null): void {
    this.formErrors.update((e) => {
      const { [key]: _drop, ...rest } = e;
      return msg ? { ...rest, [key]: msg } : rest;
    });
  }

  setValidationType(type: string): void {
    if (!this.validationTypes().includes(type) || type === this.validationType()) return;
    this.emit(
      setField(this.model().text, VALIDATION_TYPE, type === 'rolling' ? undefined : type),
      `Validation scheme: ${type}`,
    );
  }

  commitPreprocess(
    l: LearnerState,
    key: 'impute' | 'winsorize' | 'scale' | 'selectTopK',
    raw: string,
  ): void {
    const errKey = `${l.id}.preprocess.${key}`;
    const text = raw.trim();
    let value: string | number | undefined = text === '' ? undefined : text;
    if (value !== undefined && (key === 'winsorize' || key === 'selectTopK')) value = Number(text);
    const next = {
      impute: l.preprocess?.impute ?? null,
      winsorize: l.preprocess?.winsorize ?? null,
      scale: l.preprocess?.scale ?? null,
      selectTopK: l.preprocess?.selectTopK ?? null,
      [key]: value ?? null,
    };
    const problem = preprocessProblems(next).find((p) => p.toLowerCase().startsWith(PRE_WORD[key]));
    if (problem) return this.setError(errKey, problem);
    this.setError(errKey, null);
    this.emit(
      setLearnerPreprocess(this.model().text, l.index, key, value),
      `${l.learnerId}: preprocess ${key} ${value ?? 'removed'}`,
    );
  }

  clearPreprocess(l: LearnerState): void {
    this.emit(
      clearLearnerPreprocess(this.model().text, l.index),
      `${l.learnerId}: no preprocessing`,
    );
  }

  setSearchMode(l: LearnerState, mode: string): void {
    if (!(SEARCH_MODES as readonly string[]).includes(mode)) return;
    if (!l.search) {
      const spec = this.learnerSpecs()?.find((s) => s.type === l.type);
      const first = spec?.parameters[0];
      if (!first) return this.setError(`${l.id}.search`, `${l.type} has no parameter to search.`);
      const base = {
        mode: 'grid' as const,
        budget: null,
        space: { [first.name]: [first.default] },
      };
      return this.emit(
        setLearnerSearch(this.model().text, l.index, searchWithMode(base, mode as SearchMode)),
        `${l.learnerId}: add a ${mode} search`,
      );
    }
    this.emit(
      setLearnerSearch(this.model().text, l.index, searchWithMode(l.search, mode as SearchMode)),
      `${l.learnerId}: search mode ${mode}`,
    );
  }

  removeSearch(l: LearnerState): void {
    this.emit(
      setLearnerSearch(this.model().text, l.index, null),
      `${l.learnerId}: remove the search`,
    );
  }

  commitSearchNumber(
    l: LearnerState,
    key: 'budget' | 'innerFolds' | 'seeds' | 'eta' | 'patience' | 'minImprovement',
    raw: string,
  ): void {
    if (!l.search) return;
    const errKey = `${l.id}.search.${key}`;
    const text = raw.trim();
    const v = text === '' ? null : Number(text);
    if (v !== null && !Number.isFinite(v)) return this.setError(errKey, 'Enter a number.');
    const next = { ...l.search, [key]: v };
    const problems = searchProblems(next).filter((p) => p.toLowerCase().includes(SEARCH_WORD[key]));
    if (problems.length) return this.setError(errKey, problems[0]);
    this.setError(errKey, null);
    this.emit(
      setLearnerSearch(this.model().text, l.index, next),
      `${l.learnerId}: search ${key} ${v ?? 'default'}`,
    );
  }

  commitRobustness(key: 'costStressPips' | 'entryDelays', raw: string): void {
    const errKey = `robustness.${key}`;
    if (raw.trim() === '') {
      this.setError(errKey, null);
      return this.emit(
        setRobustness(this.model().text, key, undefined),
        `Robustness: ${key} back to the default`,
      );
    }
    const values = parseNumberList(raw);
    if (!values) return this.setError(errKey, 'Numbers separated by commas.');
    const problem = robustnessProblems(key, values);
    if (problem) return this.setError(errKey, problem);
    this.setError(errKey, null);
    this.emit(
      setRobustness(this.model().text, key, values),
      `Robustness: ${key} [${values.join(', ')}]`,
    );
  }

  learnerProblems(l: LearnerState): string[] {
    return [
      ...(l.search ? searchProblems(l.search) : []),
      ...(l.preprocess ? preprocessProblems(l.preprocess) : []),
    ];
  }
}

const PRE_WORD: Record<'impute' | 'winsorize' | 'scale' | 'selectTopK', string> = {
  impute: 'impute',
  winsorize: 'winsorize',
  scale: 'scale',
  selectTopK: 'select',
};

const SEARCH_WORD: Record<
  'budget' | 'innerFolds' | 'seeds' | 'eta' | 'patience' | 'minImprovement',
  string
> = {
  budget: 'budget',
  innerFolds: 'inner folds',
  seeds: 'seeds',
  eta: 'eta',
  patience: 'patience',
  minImprovement: 'improvement',
};
