import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { KeyValuePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, type ParamMap, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, type Subscription, debounceTime, skip } from 'rxjs';
import type { EChartsOption } from 'echarts';

import { AuthService } from '@core/auth/auth.service';
import { appStorage } from '@core/storage/app-storage';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { PineEditorComponent } from '@features/scripting/components/pine-editor/pine-editor.component';
import {
  type HasUnsavedChanges,
  warnBeforeUnload,
} from '@features/scripting/shared/unsaved-changes';
import { errorText } from '@features/iam/iam.logic';
import { linkedRevisionOf, linkedRevisionPresent } from '../../model/revision-link';
import type { ResponseData } from '@core/api/api.types';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  TypedConfirmComponent,
  typedMatches,
} from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RkChipComponent,
  RkFactGridComponent,
  RkKpiStripComponent,
  RkPageShellComponent,
  RkSegmentedComponent,
  RkTabListComponent,
  RkTimelineComponent,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkSegment,
  type RkTabItem,
  type RkTimelineItem,
  shortSha,
  utcStamp,
} from '@shared/components/research-kit';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import { NotebookTokenComponent } from '../../components/notebook-token/notebook-token.component';
import {
  calibrationChartOptions,
  comparisonVerdict,
  coverageText,
  documentDiagnostics,
  checkSummary,
  plural,
  eventHorizonRow,
  eventStudyHeading,
  fmt,
  isNotebooksDisabled,
  isPooledStudy,
  isEnsembleTrial,
  isNegativeControl,
  isReleasableTrial,
  isTerminal,
  outcomeRows,
  pct,
  phaseText,
  pineDiagnostics,
  releaseActions,
  releaseGate,
  type ReleaseGate,
  replaySentences,
  signed,
  studySymbols,
  type ReleaseAction,
} from '../../research-studio.logic';
import type {
  FoldWindow,
  PredictionRow,
  RequestedNotebook,
  ReplayResult,
  ResearchHoldout,
  ResearchModelScore,
  ResearchRelease,
  ResearchStudyDetail,
  ResearchStudyEvent,
  ResearchStudyRun,
  ResearchStudyTrial,
  StageHashes,
  StudioCapabilities,
  StudyPreview,
  StudyValidation,
} from '../../research-studio.types';
import { StudyActivityService } from '../../services/study-activity.service';
import { type StudyModel, buildStudyModel, normalizeStudy } from '../../model/study-model';
import { setJsonValue } from '../../model/json-source';
import { readContextSeries } from '../../model/data-edits';
import {
  type ConfirmCopy,
  type ForkRequest,
  archiveConfirm,
  cancelRunConfirm,
  forkCopy,
  forkDefaultName,
  discardRecoveryConfirm,
  dropCopyConfirm,
  loadRevisionConfirm,
  notebookConfirm,
  releaseActionConfirm,
  releaseTrialConfirm,
  resetTemplateConfirm,
  spendHoldoutConfirm,
} from '../../model/editor-confirm';
import {
  headerKpis,
  holdoutState,
  marketText,
  ratePct,
  releaseState,
  runRow,
  skillPct,
  studyEyebrow,
  studyMarket,
  visibilityState,
} from '../../model/editor-header';
import {
  type DraftSnapshot,
  type EditOrigin,
  type EditorHistory,
  canRedo,
  canUndo,
  record,
  redo,
  redoLabel,
  sameSnapshot,
  startHistory,
  undo,
  undoLabel,
} from '../../model/editor-history';
import {
  type ConflictCopy,
  type RecoveryOffer,
  clearRecovery,
  dropConflictCopy,
  keepConflictCopy,
  newTabId,
  readConflictCopies,
  readRecovery,
  recoveryOffer,
  saveRecovery,
} from '../../model/draft-recovery';
import {
  type DraftConflictState,
  buildConflict,
  staleDraftVersion,
} from '../../model/draft-conflict';
import { StudyTabSync, type TabMessage } from '../../model/tab-sync';
import { PreviewSequencer, contentKey } from '../../model/preview-sequencer';
import {
  blockText,
  canWrite,
  gateRefusal,
  studyBlock,
  type WriteGate,
} from '../../model/write-gate';
import {
  envelopeState,
  failureState,
  IDLE,
  LOADING,
  type PanelState,
} from '../../model/panel-state';
import { PanelStateComponent } from '../../components/panel-state/panel-state.component';
import { holdoutAnswer } from '../../model/change-impact';
import { ChangeImpactComponent } from '../../components/change-impact/change-impact.component';
import { PreviewInputsComponent } from '../../components/preview-inputs/preview-inputs.component';
import {
  type BarInspection,
  type InspectorContext,
  inspectBar,
  pipSizeFor,
} from '../../model/bar-inspector';
import type { DecisionRef } from '../../model/run-decision';
import {
  NO_WINDOW_TEXT,
  finalEvaluationState,
  reservationOrigin,
} from '../../model/final-evaluation';
import { RunDecisionComponent } from '../../components/run-decision/run-decision.component';
import { NotebookQuotaGateComponent } from '../../components/notebook-quota-gate/notebook-quota-gate.component';
import type { QuotaGate } from '../../model/notebook-logic';
import type { TargetTrace } from '../../types/data.types';
import {
  type MetricPopulation,
  type ReplayMetric,
  type TrialMetric,
  replayMetricPopulation,
  trialMetricPopulation,
} from '../../model/metric-population';
import {
  type EvidenceStage,
  readPreview,
  readScore,
  STAGE_INFO,
  releaseStage,
  releaseStageChipNeeded,
  runStage,
} from '../../model/study-status';
import { combinedEffects, eventTarget, runAttempts, savedDraftVersion } from '../../model/activity';
import {
  type DraftVsRun,
  baselineRun,
  draftVsRun,
  needsFits,
  remainingEstimate,
} from '../../model/run-watch';
import {
  type ShortcutAction,
  isInCodeEditor,
  isMacPlatform,
  isTypingTarget,
  matchShortcut,
} from '../../model/shortcuts';
import { plotLineOf } from '../../model/studio-charts';
import {
  VisualEditorComponent,
  type VisualEdit,
} from '../../components/visual-editor/visual-editor.component';
import { TargetChartComponent } from '../../components/target-chart/target-chart.component';
import { BarInspectorComponent } from '../../components/bar-inspector/bar-inspector.component';
import { FoldTimelineComponent } from '../../components/fold-timeline/fold-timeline.component';
import {
  ConflictPanelComponent,
  type ConflictChoice,
} from '../../components/conflict-panel/conflict-panel.component';
import { RevisionDiffComponent } from '../../components/revision-diff/revision-diff.component';
import { MetricPopulationComponent } from '../../components/metric-population/metric-population.component';
import { PreflightPanelComponent } from '../../components/preflight-panel/preflight-panel.component';
import { ComparePanelComponent } from '../../components/compare-panel/compare-panel.component';
import { RunComparisonComponent } from '../../components/run-comparison/run-comparison.component';
import { RunPairComponent } from '../../components/run-pair/run-pair.component';
import { TargetEditorComponent } from '../../components/target-editor/target-editor.component';
import {
  TRIAL_VIEWS,
  type TrialView,
  isTrialView,
  revisionTimeline,
  revisionLinkOf,
  targetRedirect,
} from '../../model/editor-followups';
import {
  type DataSourceSort,
  parseSourceSort,
  sourceSortQuery as sourceSortParams,
} from '../../model/data-coverage';
import { ActivityFeedComponent } from '../../components/activity-feed/activity-feed.component';
import { PredictionsTableComponent } from '../../components/predictions-table/predictions-table.component';
import { StageChipComponent } from '../../components/stage-chip/stage-chip.component';
import { ShortcutsHelpComponent } from '../../components/shortcuts-help/shortcuts-help.component';
import { DataTabComponent } from '../../components/data-tab/data-tab.component';
import { FeatureStudioComponent } from '../../components/feature-studio/feature-studio.component';
import { ModelsTabComponent } from '../../components/models-tab/models-tab.component';
import { RunInsightsComponent } from '../../components/run-insights/run-insights.component';
import { ReproductionPanelComponent } from '../../components/run-insights/reproduction-panel.component';
import { RunExportComponent } from '../../components/run-export/run-export.component';
import { DeployTabComponent } from '../../components/deploy-tab/deploy-tab.component';
import { SharingTabComponent } from '../../components/sharing-tab/sharing-tab.component';
import { NotebooksTabComponent } from '../../components/notebooks-tab/notebooks-tab.component';
import { StudyGraphComponent, attrValue } from '../../components/study-graph/study-graph.component';
import { TrialExamplesComponent } from '../../components/trial-examples/trial-examples.component';
import type { GraphOpen } from '../../model/study-graph';
import { StudioFoldPipe, StudioRPipe, StudioUtcPipe } from '../../components/studio-pipes';
import { formatUtc } from '../../model/studio-format';
import { admissionNoticeText } from '../../model/models-logic';
import { RiEntryComponent } from '../../intelligence/components/ri-entry/ri-entry.component';

export type Tab =
  | 'features'
  | 'study'
  | 'data'
  | 'featureStudio'
  | 'models'
  | 'results'
  | 'compare'
  | 'final'
  | 'releases'
  | 'deploy'
  | 'sharing'
  | 'notebooks'
  | 'history'
  | 'activity'
  | 'target';
export const TABS: readonly { label: string; value: Tab }[] = [
  // W7's eight tabs keep their places, so Alt+1 … Alt+8 still open the same tabs.
  { label: 'Features', value: 'features' },
  { label: 'Study', value: 'study' },
  { label: 'Runs & results', value: 'results' },
  { label: 'Compare', value: 'compare' },
  { label: 'Final evaluation', value: 'final' },
  { label: 'Releases', value: 'releases' },
  { label: 'History', value: 'history' },
  { label: 'Activity', value: 'activity' },
  // W3: data sources, coverage, side inputs, context series, cost model and scenarios.
  { label: 'Data & costs', value: 'data' },
  // W4: diagnostics, metadata, ablation, mined features, targets.
  { label: 'Feature studio', value: 'featureStudio' },
  // W5: adapter catalogue + worker pool, learners, validation, preprocessing, search, stacking, robustness.
  { label: 'Models', value: 'models' },
  // W6: candidates, bindings, qualification, rollback, inspector.
  { label: 'Deploy', value: 'deploy' },
  // W8: sharing, visibility, proposals and schedules.
  { label: 'Sharing & experiments', value: 'sharing' },
  // W9: manifests, quotas, model imports, custom trainers.
  { label: 'Notebooks', value: 'notebooks' },
  // Owner decision 2026-12-23: THE target editor, shown in Build; appended LAST so Alt+1 … Alt+8 and 9–14 keep their tabs.
  { label: 'Target', value: 'target' },
];

/**
 * Console UX redesign (2026-12-22): the 15 tabs (Target since 2026-12-23) are shown in four groups in workflow order — build the study, read its
 * results, ship a model, keep the record. The NUMBERS stay those of `TABS` (Alt+1 … Alt+8, "Alt+G then 12" = Deploy), so
 * shortcuts, deep links (`?tab=`) and the help keep working; arrow keys move in the order shown.
 */
export const TAB_GROUPS: readonly { label: string; hint: string; tabs: readonly Tab[] }[] = [
  {
    label: 'Build',
    hint: 'the program, the document, its data, features and models',
    tabs: ['features', 'study', 'target', 'data', 'featureStudio', 'models'],
  },
  {
    label: 'Results',
    hint: 'runs, candidates and paired comparisons',
    tabs: ['results', 'compare'],
  },
  { label: 'Ship', hint: 'holdout, releases and bindings', tabs: ['final', 'releases', 'deploy'] },
  {
    label: 'Record',
    hint: 'revisions, the audit trail, sharing and notebooks',
    tabs: ['history', 'activity', 'sharing', 'notebooks'],
  },
];
/** The tabs in the order they are shown (arrow keys, Home / End). */
export const TAB_ORDER: readonly Tab[] = TAB_GROUPS.flatMap((g) => g.tabs);

const MODE_KEY = 'lascodia.researchStudio.editorMode';
const FIX_ERRORS = 'Fix the errors before freezing a revision.';
const GRAPH_KEY = 'lascodia.researchStudio.graphOpen';
const pinKey = (studyId: number) => `lascodia.researchStudio.pins.${studyId}`;
const PREVIEW_BARS = 2000;
/** What each release action is called where it is offered. */
const RELEASE_ACTION_NAME: Record<ReleaseAction, string> = {
  Shadow: 'Start shadow',
  Paper: 'Move to paper',
  Released: 'Release',
  Withdrawn: 'Withdraw',
  Rollback: 'Roll back',
};

function prettyJson(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

interface TrialPredictionsState {
  trialId: number;
  key: string;
  featureSet: string;
  threshold: number;
  rows: PredictionRow[];
  total: number;
}

/** A `?run=` / `?trial=` id: a positive safe integer, else null (never NaN or a negative id). */
function positiveIdOrNull(v: string | null): number | null {
  const n = Number(v);
  return v && Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * One study: the Pine feature program and the study document — edited visually or as source over ONE typed
 * representation — a bounded preview with an interactive target chart and bar inspector, freeze with a named note,
 * preflight and run, live progress resumed after reconnects, a comparison panel that keeps the previous result while
 * a new run executes, paired comparison of any two trials, metric populations, final evaluation, releases, revision
 * diff and the append-only audit history. Undo/redo, keyboard shortcuts, local draft recovery and multi-tab conflict
 * handling protect the draft; the engine's edit token means no save ever overwrites another. Research only.
 */
@Component({
  selector: 'app-study-editor-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    StudioUtcPipe,
    ChangeImpactComponent,
    PreviewInputsComponent,
    KeyValuePipe,
    ChartCardComponent,
    PineEditorComponent,
    NotebookTokenComponent,
    VisualEditorComponent,
    TargetChartComponent,
    BarInspectorComponent,
    RunDecisionComponent,
    FoldTimelineComponent,
    ConflictPanelComponent,
    RevisionDiffComponent,
    MetricPopulationComponent,
    PreflightPanelComponent,
    ComparePanelComponent,
    RunComparisonComponent,
    ActivityFeedComponent,
    PredictionsTableComponent,
    StageChipComponent,
    ShortcutsHelpComponent,
    DataTabComponent,
    FeatureStudioComponent,
    ModelsTabComponent,
    RunInsightsComponent,
    ReproductionPanelComponent,
    RunExportComponent,
    DeployTabComponent,
    SharingTabComponent,
    NotebooksTabComponent,
    StudyGraphComponent,
    TrialExamplesComponent,
    ConfirmDialogComponent,
    NotebookQuotaGateComponent,
    ModalA11yDirective,
    StudioFoldPipe,
    StudioRPipe,
    RiEntryComponent,
    NgTemplateOutlet,
    RouterLink,
    TypedConfirmComponent,
    RkPageShellComponent,
    RkChipComponent,
    RkFactGridComponent,
    RkKpiStripComponent,
    RkTabListComponent,
    RkSegmentedComponent,
    RkTimelineComponent,
    RunPairComponent,
    TargetEditorComponent,
    PanelStateComponent,
  ],
  providers: [StudyActivityService],
  templateUrl: './study-editor-page.component.html',
  styleUrl: './study-editor-page.component.scss',
})
export class StudyEditorPageComponent implements OnInit, HasUnsavedChanges {
  private readonly api = inject(ResearchStudioApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  readonly activity = inject(StudyActivityService);

  readonly fmt = fmt;
  readonly pct = pct;
  readonly signed = signed;
  readonly outcomeRows = outcomeRows;
  readonly comparisonVerdict = comparisonVerdict;
  readonly replaySentences = replaySentences;
  readonly coverageText = coverageText;
  readonly phaseText = phaseText;
  readonly releaseActions = releaseActions;
  readonly isEnsembleTrial = isEnsembleTrial;
  readonly isNegativeControl = isNegativeControl;
  readonly isReleasableTrial = isReleasableTrial;
  readonly eventHorizonRow = eventHorizonRow;
  readonly eventStudyHeading = eventStudyHeading;
  readonly runStage = runStage;
  readonly releaseStage = releaseStage;
  readonly tabs = TABS;
  readonly tabLabels = TABS.map((t) => t.label);
  /** The grouped tab row: each tab keeps its number (its place in `TABS`) for the shortcuts. */
  readonly tabGroups = TAB_GROUPS.map((g) => ({
    ...g,
    items: g.tabs.map((v) => {
      const n = TABS.findIndex((t) => t.value === v);
      return { value: v, label: TABS[n].label, n: n + 1 };
    }),
  }));
  readonly activeGroup = computed(
    () => TAB_GROUPS.find((g) => g.tabs.includes(this.tab()))?.label ?? null,
  );
  readonly skillPct = skillPct;
  readonly ratePct = ratePct;
  readonly utcStamp = utcStamp;
  readonly shortSha = shortSha;
  readonly releaseState = releaseState;
  readonly holdoutState = holdoutState;
  readonly plural = plural;
  readonly isMac = isMacPlatform();
  readonly paramText = (p: { name: string; default: number; min: number; max: number }) =>
    `${p.name} ${p.default} [${p.min}–${p.max}]`;

  private readonly pine = viewChild<PineEditorComponent>('pine');
  private readonly jsonArea = viewChild<ElementRef<HTMLTextAreaElement>>('jsonArea');

  readonly id = signal(0);
  readonly study = signal<ResearchStudyDetail | null>(null);

  /** `?revision=` (SMX UX gaps 2026-12-23): the frozen revision another area linked to, marked in the History tab. */
  readonly linkedRevisionId = signal<number | null>(null);
  private linkedRevisionScrolled = false;
  /** Brings the linked revision's row into view once, when the History tab shows it. */
  private readonly scrollToLinkedRevision = effect(() => {
    const id = this.linkedRevisionId();
    if (
      this.tab() !== 'history' ||
      !linkedRevisionPresent(this.study()?.revisions, id) ||
      this.linkedRevisionScrolled
    )
      return;
    this.linkedRevisionScrolled = true;
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-revision-id="${id}"]`)
        ?.scrollIntoView({ block: 'center' }),
    );
  });
  readonly caps = signal<StudioCapabilities | null>(null);
  readonly loadError = signal<string | null>(null);

  // ── Draft: one representation, three editors ─────────────────────────────

  readonly source = signal('');
  readonly studyJson = signal('');
  readonly name = signal('');
  readonly draftVersion = signal(0);
  /** The server draft this editor last loaded or saved: what "unsaved" is measured against, and the merge base. */
  readonly baseline = signal<DraftSnapshot>({ studyJson: '', featureSource: '', name: '' });
  readonly snapshot = computed<DraftSnapshot>(() => ({
    studyJson: this.studyJson(),
    featureSource: this.source(),
    name: this.name(),
  }));
  readonly dirty = computed(() => !sameSnapshot(this.snapshot(), this.baseline()));
  readonly history = signal<EditorHistory>(
    startHistory({ studyJson: '', featureSource: '', name: '' }),
  );
  readonly canUndo = computed(() => canUndo(this.history()));
  readonly canRedo = computed(() => canRedo(this.history()));
  readonly undoLabel = computed(() => undoLabel(this.history()));
  readonly redoLabel = computed(() => redoLabel(this.history()));
  readonly mode = signal<'visual' | 'source'>(
    appStorage.getItem(MODE_KEY) === 'source' ? 'source' : 'visual',
  );
  private modelCache: StudyModel | null = null;
  readonly model = computed<StudyModel>(() => {
    const m = buildStudyModel(this.studyJson(), this.modelCache, {
      learners: this.caps()?.learners,
      timeframes: this.caps()?.timeframes,
    });
    this.modelCache = m;
    return m;
  });
  readonly saving = signal(false);
  readonly banner = signal<{ kind: 'error' | 'info'; text: string } | null>(null);

  // Recovery, conflicts, other tabs.
  readonly tabId = newTabId();
  readonly recovery = signal<RecoveryOffer>({ kind: 'none' });
  readonly conflict = signal<DraftConflictState | null>(null);
  readonly conflictCopies = signal<ConflictCopy[]>([]);
  readonly peers = signal(0);
  readonly remoteNotice = signal<string | null>(null);
  private tabSync: StudyTabSync | null = null;
  private readonly mySavedVersions = new Set<number>();
  private readonly autosave = new Subject<void>();

  readonly validation = signal<StudyValidation | null>(null);
  readonly validating = signal(false);
  /** When the shown check answered (its as-of; the DTO carries no time). */
  readonly validatedAt = signal<string | null>(null);

  // Preview + inspector.
  readonly preview = signal<StudyPreview | null>(null);
  readonly previewing = signal(false);
  /** When the shown preview's answer arrived (the DTO carries no computed-at): its as-of. */
  readonly previewAt = signal<string | null>(null);
  readonly previewFeatures = signal<string[]>([]);
  readonly autoPreview = signal(true);
  private readonly sequencer = new PreviewSequencer();
  /** Roadmap S1 draft recovery: set when the engine flagged a preview as stale (an older draft than the saved one). */
  readonly stalePreviewNote = signal<string | null>(null);
  private previewSub: Subscription | null = null;
  readonly previewKeyTick = signal(0);
  readonly previewStale = computed(() => {
    this.previewKeyTick();
    return this.sequencer.isStale(this.draftVersion(), contentKey(this.studyJson(), this.source()));
  });
  readonly previewReading = computed(() =>
    readPreview(this.preview(), { loading: this.previewing(), stale: this.previewStale() }),
  );
  readonly selectedBar = signal<number | null>(null);
  /** A prediction's bar to select once the preview window containing it arrives. */

  readonly runs = signal<ResearchStudyRun[]>([]);
  readonly selectedRun = signal<ResearchStudyRun | null>(null);
  readonly selectedTrialId = signal<number | null>(null);
  /** Follow-up (2026-12-23): the selected model's sub-tab (`?trialView=`), and the tabs mounted so far for this model. */
  readonly trialView = signal<TrialView>('evaluation');
  readonly trialVisited = signal<ReadonlySet<TrialView>>(new Set<TrialView>(['evaluation']));
  readonly threshold = signal(0.6);
  readonly replay = signal<ReplayResult | null>(null);
  readonly replaying = signal(false);
  readonly ledger = signal<ResearchStudyTrial[]>([]);
  readonly holdouts = signal<ResearchHoldout[]>([]);
  /**
   * Release review (failure ≠ empty): each list's read has its own loading / empty / failure state, so a refused or
   * failed read is never shown as "No runs yet". A failed REFRESH keeps the rows already shown beside the failure.
   */
  readonly runsState = signal<PanelState<unknown>>(LOADING);
  readonly ledgerState = signal<PanelState<unknown>>(LOADING);
  /** The selected run's detail read (IDLE until a run is selected). */
  readonly runState = signal<PanelState<unknown>>(IDLE);
  private lastRunRequest: { runId: number; trialId: number | null } | null = null;
  /** Re-review B2: the family's reservations decide whether the holdout can be spent — never offered blind. */
  readonly holdoutsState = signal<'loading' | 'ready' | 'error'>('loading');
  readonly holdoutsError = signal<string | null>(null);
  /** Revisions whose document could not be read (final evaluation window). */
  private readonly revisionErrors = signal<Record<number, string>>({});
  private readonly revisionsLoading = new Set<number>();
  readonly runDetails = signal<Record<number, ResearchStudyRun>>({});
  readonly runEventsOf = signal<{ runId: number; events: ResearchStudyEvent[] } | null>(null);
  readonly predictions = signal<TrialPredictionsState | null>(null);
  readonly predictionsLoading = signal(false);
  readonly metricPopulation = signal<{ metric: MetricPopulation; subject: string } | null>(null);
  readonly pins = signal<{ runId: number | null; trialId: number | null }>({
    runId: null,
    trialId: null,
  });
  readonly compareRequest = signal<{ controlId: number; candidateId: number } | null>(null);
  readonly diffFrom = signal<string | null>(null);
  readonly diffTo = signal<string | null>(null);
  /** Revision content by id (for the draft-vs-run check). */
  private readonly revisionContent = signal<
    Record<number, { studyJson: string; featureSource: string; stages: StageHashes | null }>
  >({});

  /** The completed development run the final candidate is chosen from (latest one). */
  readonly sourceRun = computed(
    () => this.runs().find((r) => r.kind === 'Development' && r.status === 'Completed') ?? null,
  );
  readonly finalCandidate = signal<string>('');
  readonly confirmingSpend = signal(false);
  readonly spendAcknowledged = signal(false);
  readonly canEvaluate = computed(() => this.gate('evaluate'));

  readonly tab = signal<Tab>('features');
  readonly helpOpen = signal(false);
  readonly preflightOpen = signal(false);
  readonly preflightRevisionId = signal<number | null>(null);
  readonly freezing = signal(false);
  readonly freezeError = signal<string | null>(null);
  readonly freezeNoteOpen = signal(false);
  readonly freezeNote = signal('');

  /**
   * W8: a read-only share recipient (`access.canWrite === false`) never writes, runs, forks or releases, whatever keys
   * they hold — the engine refuses it (`-403`); the console does not offer it. A quarantined study is read-only too.
   */
  readonly writable = computed(() => !!this.study() && this.studyBlock() === null);
  /**
   * Release fix (console UX review 2026-12-22): ONE gate for every write — permission, archived, read-only share and
   * quarantine (`model/write-gate.ts`). `writable()` is the study's own state (now archived-aware); each can* adds its key.
   */
  readonly studyBlock = computed(() => studyBlock(this.study()));
  /** The study's own block in words, for the tabs' read-only notice (empty when the study is open to writes). */
  readonly readOnlyReason = computed(() => blockText(this.studyBlock()));
  private readonly has = (k: string) => this.auth.hasPermission(k);
  gate(g: WriteGate): boolean {
    return canWrite(g, this.study(), this.has);
  }
  /** The refusal of one gate naming the actual block (archived / shared read-only / quarantined / the missing key). */
  refusal(g: WriteGate): string {
    return gateRefusal(g, this.study(), this.has);
  }
  readonly readOnlyShare = computed(() => this.study()?.access?.level === 'Shared');
  readonly canEdit = computed(() => this.gate('edit'));
  readonly canRun = computed(() => this.gate('run'));

  // ── Header (console UX redesign 2026-12-22: what the study is and where it stands) ─────────────────
  readonly market = computed(() => studyMarket(this.normalized()));
  readonly eyebrow = computed(() => studyEyebrow(this.id(), this.market()));
  readonly marketLine = computed(() => marketText(this.market()));
  readonly visibility = computed(() => visibilityState(this.study()?.visibility));
  /** Related records above the title: the studies list and, for a fork, the study and revision it came from. */
  readonly trail = computed<RkCrumb[]>(() => {
    const s = this.study();
    if (!s) return [];
    // Kit §3: a trail of RELATED records, not the URL — the console's breadcrumbs already name the Studio.
    if (!s.forkedFromStudyId) return [];
    const out: RkCrumb[] = [{ label: 'Research Studio', route: '/research-studio' }];
    out.push({
      kind: 'Forked from',
      label: `study #${s.forkedFromStudyId}${s.forkedFromRevisionId ? ` (revision id ${s.forkedFromRevisionId})` : ''}`,
      route: ['/research-studio', s.forkedFromStudyId],
    });
    out.push({ label: s.name });
    return out;
  });
  /** Set once the runs list has answered (a list that was never read reads "—", never 0). */
  readonly runsRead = signal(false);
  readonly headerKpis = computed<RkKpi[]>(() => {
    const s = this.study();
    if (!s) return [];
    return headerKpis({
      study: s,
      runs: this.runs(),
      runsKnown: this.runsRead(),
      holdouts: this.holdouts(),
      holdoutsKnown: this.holdoutsState() === 'ready',
      releases: this.releases(),
      releasesKnown: this.releasesLoaded(),
    });
  });
  /** The provenance line under the strip: who owns it, who made it, when the engine record last changed. */
  readonly provenance = computed(() => {
    const s = this.study();
    if (!s) return null;
    return [
      `draft v${this.draftVersion()}`,
      `owner ${s.ownerDisplayName ?? s.createdBy}`,
      `created by ${s.createdBy} ${utcStamp(s.createdAtUtc, false)}`,
      `engine record updated ${utcStamp(s.updatedAtUtc)}`,
    ].join(' · ');
  });
  /** One row per run from its list summary (W11c), newest first as the engine sends them. */
  readonly runRows = computed(() => this.runs().map(runRow));
  /** One read-only reason (archived / shared read-only / quarantined), most binding first — the notice says only this. */
  readonly readOnlyNotice = computed<{
    kind: 'shared' | 'quarantined' | 'archived';
    tone: 'info' | 'warn' | 'neutral';
  } | null>(() => {
    const s = this.study();
    if (!s) return null;
    if (this.readOnlyShare()) return { kind: 'shared', tone: 'info' };
    if (s.quarantineId) return { kind: 'quarantined', tone: 'warn' };
    if (s.isArchived) return { kind: 'archived', tone: 'neutral' };
    return null;
  });
  readonly moreOpen = signal(false);
  /** The KPI strip is open on a wide screen and one line at 200 % zoom (it can be opened there too). */
  readonly glanceOpen = signal(
    typeof window === 'undefined' || (window.innerWidth ?? 1024) >= 1000,
  );
  readonly glanceLine = computed(() => {
    const s = this.study();
    const parts = this.headerKpis().map(
      (k) => `${k.label} ${k.value ?? '—'}${k.unit ? ' ' + k.unit : ''}`,
    );
    return parts.join(' · ') + (s ? ` · as of ${utcStamp(s.updatedAtUtc)}` : '');
  });
  /** The selected run's identity and timeline (queued, started and completed times used to be hidden). */
  runFacts(run: ResearchStudyRun): RkFact[] {
    const d = run.summary?.dataset;
    const holdoutRun = run.kind === 'FinalEvaluation';
    return [
      {
        label: 'Kind',
        value: run.kind === 'FinalEvaluation' ? 'Final evaluation (holdout)' : run.kind,
      },
      {
        label: 'Revision',
        value: `R${run.revisionNumber}`,
        aside: `revision id ${run.researchStudyRevisionId}`,
      },
      { label: 'Status', value: null, state: runRow(run).state },
      { label: 'Queued', value: utcStamp(run.queuedAtUtc), aside: run.queuedBy },
      {
        label: 'Started',
        value: run.startedAtUtc ? utcStamp(run.startedAtUtc) : null,
        empty: 'not yet',
      },
      {
        label: 'Completed',
        value: run.completedAtUtc ? utcStamp(run.completedAtUtc) : null,
        empty: run.cancelRequestedAtUtc
          ? 'cancel requested ' + utcStamp(run.cancelRequestedAtUtc)
          : 'not yet',
      },
      { label: 'Fits', value: `${run.fitsExecuted} executed · ${run.fitsReused} reused` },
      ...(d
        ? [
            {
              label: 'Data (UTC)',
              value: `${d.symbol} ${d.timeframe} · ${utcStamp(d.firstBarUtc, false)} → ${utcStamp(d.lastBarUtc, false)}`,
              aside: `${d.decisionBars} decision bars · ${d.gaps} gaps`,
              wide: true,
            } as RkFact,
            {
              label: 'Data hash',
              value: shortSha(d.contentHash, 8),
              mono: true,
              hint: d.contentHash,
            } as RkFact,
          ]
        : []),
      ...(holdoutRun && run.researchHoldoutEvaluationId
        ? [{ label: 'Holdout evaluation', value: `#${run.researchHoldoutEvaluationId}` } as RkFact]
        : []),
    ];
  }
  /** The resolved plan as numbers (fit counts used to be inside sentences). */
  readonly planKpis = computed<RkKpi[]>(() => {
    const p = this.validation()?.plan;
    if (!p) return [];
    return [
      {
        label: 'Candidates',
        value: p.candidates,
        unit: p.candidates === 1 ? 'config' : 'configs',
        caption: 'feature set × learner',
      },
      {
        label: 'Folds',
        value: p.folds.length,
        unit: p.folds.length === 1 ? 'fold' : 'folds',
        caption: 'outer, walk-forward',
      },
      { label: 'Outer fits', value: p.outerFits, unit: 'fits', caption: 'candidates × folds' },
      {
        label: 'Baseline fits',
        value: p.baselineFits,
        unit: 'fits',
        caption: 'training-only baseline',
      },
      {
        label: 'Calibration fits',
        value: p.calibrationFits,
        unit: 'fits',
        caption: 'one per fold and candidate',
      },
    ];
  });
  // `readOnlyReason` (the study's block in words) is the write gate's — declared with `writable()` above.
  /** Why the editors are read-only, naming the actual block (not a permission key when the study's state is the cause). */
  readonly readOnlyWhy = computed(() => {
    const ro = this.readOnlyNotice();
    if (ro?.kind === 'shared') return 'the study is shared with you read-only.';
    if (ro?.kind === 'quarantined') return 'the study is quarantined for review.';
    if (ro?.kind === 'archived') return 'the study is archived — restore it to edit.';
    return this.auth.hasPermission('studio.edit') ? '' : 'editing needs studio.edit.';
  });
  /** The preview's data window as facts (the window END used to be missing). */
  readonly previewFacts = computed<RkFact[]>(() => {
    const p = this.preview();
    const d = p?.dataset;
    if (!p || !d) return [];
    return [
      { label: 'Market', value: `${d.symbol} ${d.timeframe}` },
      {
        label: 'Window (UTC)',
        value: `${utcStamp(d.firstBarUtc ?? p.times[0] ?? null)} → ${utcStamp(d.lastBarUtc ?? p.times[p.times.length - 1] ?? null)}`,
        aside: p.truncated ? 'capped at ' + p.times.length + ' bars' : undefined,
        wide: true,
      },
      { label: 'Decision bars', value: d.decisionBars, unit: 'bars' },
      { label: 'Warm-up', value: d.warmupBarsLoaded, unit: 'bars' },
      {
        label: 'Gaps',
        value: d.gaps,
        unit: d.gaps === 1 ? 'unexpected gap' : 'unexpected gaps',
        aside: `${d.weekendGaps} weekend`,
        state: d.gaps > 0 ? { tone: 'warn', label: `${d.gaps} unexpected` } : undefined,
      },
      {
        label: 'Development cutoff',
        value: utcStamp(d.developmentCutoffUtc, false),
        aside: 'nothing on or after it is read',
      },
      { label: 'Content hash', value: shortSha(d.contentHash, 8), mono: true, hint: d.contentHash },
    ];
  });
  readonly previewKpis = computed<RkKpi[]>(() => {
    const p = this.preview();
    if (!p) return [];
    const l = p.labels;
    const present = p.coverage.filter((c) => c.present > 0).length;
    return [
      {
        label: 'Event rate',
        value: l?.eventRate == null ? '—' : ratePct(l.eventRate).replace(' %', ''),
        unit: l?.eventRate == null ? undefined : '%',
        caption: l ? `over ${l.labelled} labelled bars` : 'no target labels',
      },
      {
        label: 'Mean net R',
        value:
          l?.meanNetR == null
            ? '—'
            : (l.meanNetR >= 0 ? '+' : '−') + Math.abs(l.meanNetR).toFixed(3),
        unit: l?.meanNetR == null ? undefined : 'R',
        caption: 'per labelled bar, after costs',
      },
      {
        label: 'Labelled',
        value: l ? `${l.labelled} of ${p.times.length}` : '—',
        unit: 'bars',
        caption: 'bars whose outcome resolved',
      },
      {
        label: 'Features present',
        value: `${present} of ${p.coverage.length}`,
        caption: 'outputs with at least one value',
        tone: present < p.coverage.length ? 'warn' : undefined,
      },
    ];
  });
  /** Facts of the selected release (protocol, phases, bundle) for its fact grid. */
  releaseFacts(r: ResearchRelease): RkFact[] {
    const facts: RkFact[] = [
      { label: 'Market', value: `${r.symbol} ${r.timeframe}` },
      { label: 'Trial', value: `#${r.trialId}`, aside: r.candidateKey },
      { label: 'Revision', value: `R${r.revisionNumber}` },
      { label: 'Training cutoff', value: utcStamp(r.trainingCutoffUtc) },
      { label: 'Created', value: utcStamp(r.createdAtUtc), aside: r.createdBy },
      {
        label: 'Bundle',
        value: r.bundleHash ? shortSha(r.bundleHash, 8) : null,
        empty: 'not built yet',
        mono: true,
        hint: r.bundleHash ?? undefined,
      },
      {
        label: 'Shadow since',
        value: r.shadowStartedAtUtc ? utcStamp(r.shadowStartedAtUtc) : null,
        empty: 'not started',
      },
      {
        label: 'Paper since',
        value: r.paperStartedAtUtc ? utcStamp(r.paperStartedAtUtc) : null,
        empty: 'not started',
      },
      {
        label: 'Released since',
        value: r.releasedAtUtc ? utcStamp(r.releasedAtUtc) : null,
        empty: 'not released',
      },
      { label: 'Ended', value: r.endedAtUtc ? utcStamp(r.endedAtUtc) : null, empty: 'live' },
      { label: 'Version', value: r.version, aside: 'edit token' },
    ];
    const p = r.protocol as unknown as Record<string, unknown> | null;
    if (p) {
      for (const [k, v] of Object.entries(p)) {
        if (v === null || v === undefined || typeof v === 'object') continue;
        facts.push({
          label: 'Protocol · ' + k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(),
          value: typeof v === 'string' && /Utc$/.test(k) ? utcStamp(v) : String(v),
          mono: /hash|key|seed/i.test(k),
        });
      }
    }
    return facts;
  }
  readonly pineDiags = computed(() => pineDiagnostics(this.validation()?.diagnostics ?? []));
  readonly docDiags = computed(() => documentDiagnostics(this.validation()?.diagnostics ?? []));
  /** One reading of the validation for the header AND the Checks panel (they used to disagree). */
  readonly checks = computed(() => checkSummary(this.validation()?.diagnostics ?? []));
  readonly errors = computed(() => this.checks().errors);
  readonly latestRevision = computed(() => this.study()?.revisions[0] ?? null);
  /** The draft's declared context series: the only series `request.security()` may read (engine FeatureRequestPolicy). */
  readonly contextSeries = computed(() => readContextSeries(this.studyJson()));
  readonly normalized = computed(() =>
    normalizeStudy(this.studyJson(), { learners: this.caps()?.learners }),
  );
  readonly selectedTrial = computed(() => {
    const id = this.selectedTrialId();
    return this.selectedRun()?.trials.find((t) => t.id === id) ?? null;
  });
  readonly calibrationOptions = computed<EChartsOption | null>(() => {
    const t = this.selectedTrial();
    return t?.metrics ? calibrationChartOptions(t.metrics.calibration, t.key) : null;
  });
  readonly activeRun = computed(() => this.runs().find((r) => !isTerminal(r.status)) ?? null);
  readonly activeRunDetail = computed(() => {
    const a = this.activeRun();
    return a ? (this.runDetails()[a.id] ?? null) : null;
  });
  readonly baselineSummary = computed(() =>
    baselineRun(this.runs(), this.activeRun(), this.pins().runId),
  );
  readonly baselineDetail = computed(() => {
    const b = this.baselineSummary();
    return b ? (this.runDetails()[b.id] ?? null) : null;
  });
  readonly draftChange = computed<DraftVsRun | null>(() => {
    const run = this.activeRun();
    if (!run) return null;
    const content = this.revisionContent()[run.researchStudyRevisionId] ?? null;
    return draftVsRun(run, content, {
      studyJson: this.studyJson(),
      featureSource: this.source(),
      stages: this.validation()?.plan?.stages ?? null,
    });
  });
  readonly needsFits = needsFits;
  readonly remaining = computed(() => {
    const a = this.activeRun();
    return a ? remainingEstimate(a, null) : null;
  });

  // ── Inspector context ─────────────────────────────────────────────────────

  readonly timeframe = computed(() => {
    const ds = this.normalized()?.['dataset'] as Record<string, unknown> | undefined;
    return typeof ds?.['timeframe'] === 'string'
      ? (ds['timeframe'] as string)
      : (this.preview()?.dataset?.timeframe ?? 'H1');
  });
  /** W11c: the engine's trace of the selected decision (read by the bar inspector), merged into the inspection. */
  readonly engineTrace = signal<TargetTrace | null>(null);
  readonly inspectorContext = computed<InspectorContext | null>(() => {
    const p = this.preview();
    const doc = this.normalized();
    if (!p || !p.times.length || !doc) return null;
    const ds = (doc['dataset'] ?? {}) as Record<string, unknown>;
    const t = (doc['target'] ?? {}) as Record<string, unknown>;
    const v = (doc['validation'] ?? {}) as Record<string, unknown>;
    const costs = ((doc['evaluation'] as Record<string, unknown> | undefined)?.['costs'] ??
      {}) as Record<string, unknown>;
    const symbol = String(ds['symbol'] ?? p.dataset?.symbol ?? '');
    const pip = pipSizeFor(symbol, typeof costs['pipSize'] === 'number' ? costs['pipSize'] : null);
    const preds = this.predictions();
    return {
      preview: p,
      timeframe: this.timeframe(),
      symbol,
      target: {
        type: String(t['type'] ?? 'longBarrierFirst'),
        atrPeriod: Number(t['atrPeriod'] ?? 14),
        profitAtr: Number(t['profitAtr'] ?? 2),
        stopAtr: Number(t['stopAtr'] ?? 1),
        horizonBars: Number(t['horizonBars'] ?? 24),
        returnAtr: typeof t['returnAtr'] === 'number' ? t['returnAtr'] : null,
        spreadPrice: Number(costs['spreadPips'] ?? 1) * pip,
        commissionPrice: Number(costs['commissionPips'] ?? 0) * pip,
      },
      validation: {
        purgeBars: Number(v['purgeBars'] ?? 24),
        embargoBars: Number(v['embargoBars'] ?? 24),
        horizonBars: Number(t['horizonBars'] ?? 24),
        holdoutFromUtc: typeof v['holdoutFromUtc'] === 'string' ? v['holdoutFromUtc'] : null,
      },
      folds: this.validation()?.plan?.folds ?? [],
      featureSets: ((doc['features'] as Record<string, unknown> | undefined)?.['sets'] ??
        {}) as Record<string, string[]>,
      trial: preds
        ? {
            key: preds.key,
            featureSet: preds.featureSet,
            threshold: preds.threshold,
            rows: preds.rows,
            complete: preds.rows.length >= preds.total,
          }
        : null,
    } satisfies InspectorContext;
  });
  readonly inspection = computed<BarInspection | null>(() => {
    const ctx = this.inspectorContext();
    const i = this.selectedBar();
    return ctx && i != null ? inspectBar(ctx, i, this.engineTrace()) : null;
  });

  private readonly edits = new Subject<void>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private validateSub: Subscription | null = null;

  constructor() {
    warnBeforeUnload(() => this.dirty() || this.saving(), this.destroyRef);
    // Re-review B2: the Final evaluation tab needs the source run's frozen revision (its holdout window) and candidates
    // — also when the page OPENS on that tab, before the runs have arrived.
    effect(() => {
      const run = this.sourceRun();
      if (this.tab() !== 'final' || !run) return;
      untracked(() => {
        this.loadFinalRevision();
        if (this.sourceTrials()?.runId !== run.id) this.loadSourceRunTrials();
      });
    });
    // "?" opens THIS editor's shortcuts (with its 15 tabs). The console-wide overlay listens on the document too and
    // used to take the key first (preventDefault), so the editor's help never opened from the keyboard. Capture
    // phase, "?" only — every other shortcut keeps its bubbling order (CodeMirror owns its own keys).
    if (typeof document !== 'undefined') {
      const onHelpKey = (e: KeyboardEvent) => {
        if (!this.study() || e.defaultPrevented || this.helpOpen()) return;
        if (matchShortcut(e, this.isMac, isTypingTarget(e.target)) !== 'help') return;
        e.preventDefault();
        e.stopPropagation();
        this.helpOpen.set(true);
      };
      document.addEventListener('keydown', onHelpKey, true);
      this.destroyRef.onDestroy(() => document.removeEventListener('keydown', onHelpKey, true));
    }
  }

  // ── HasUnsavedChanges (route guard) ────────────────────────────────────────

  hasUnsavedChanges(): boolean {
    return this.dirty() || this.saving();
  }

  unsavedChangesNote(): string {
    return 'The study draft has unsaved changes (they are also kept in this browser and offered back next time)';
  }

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    // Re-review B6: the route matcher admits only a study id; should anything else arrive, read nothing (no
    // `studies/NaN`) and show the Studio's not-found page under the same address.
    if (!Number.isSafeInteger(id) || id <= 0) {
      void this.router.navigate(['/research-studio', 'not-found'], { skipLocationChange: true });
      return;
    }
    this.id.set(id);
    const q = this.route.snapshot.queryParamMap;
    const tab = targetRedirect(q.get('tab'), q.get('section')) as Tab | null;
    if (tab && TABS.some((t) => t.value === tab)) this.tab.set(tab);
    if (tab === 'target' && q.get('section')) this.patchQuery({ tab: 'target', section: null });
    this.runPairQuery.set({
      a: positiveIdOrNull(q.get('runA')),
      b: positiveIdOrNull(q.get('runB')),
    });
    // Gaps round 2: the Data tab's data-source sort (`?dsSort=&dsDir=&dsTf=`), seeded into the grid once.
    if (q.get('dsSort') || q.get('dsTf'))
      this.sourceSortQuery.set(parseSourceSort(q.get('dsSort'), q.get('dsDir'), q.get('dsTf')));
    this.revisionLinkQuery.set(q.get('revision'));
    const tv = q.get('trialView');
    if (isTrialView(tv)) {
      this.trialView.set(tv);
      this.trialVisited.set(new Set([tv]));
    }
    this.readPins();
    this.conflictCopies.set(readConflictCopies(appStorage, id));
    this.api.capabilities().subscribe((r) => this.caps.set(r.data));
    this.loadStudy(true);
    this.loadRuns(false, positiveIdOrNull(q.get('run')), positiveIdOrNull(q.get('trial')));
    if (this.tab() === 'final') this.onTab('final');
    this.followRevisionLink(q.get('revision'));
    // The header names the furthest release, so the list is read once on open (its polling still runs only while a
    // release is Building). `?release=` selects one.
    this.pendingReleaseId = positiveIdOrNull(q.get('release'));
    this.loadReleases();
    // Links inside the editor change only the query (`?tab=…&run=…&trial=…&release=…`): follow them without a remount.
    this.route.queryParamMap
      .pipe(skip(1), takeUntilDestroyed(this.destroyRef))
      .subscribe((m) => this.followQuery(m));
    this.edits.pipe(debounceTime(600)).subscribe(() => this.validate());
    this.autosave.pipe(debounceTime(400)).subscribe(() => this.writeRecovery());
    this.activity.start(id);
    this.activity.arrivals.subscribe((events) => this.onActivity(events));
    this.activity.reconnected.subscribe(() => this.loadRuns());
    this.tabSync = new StudyTabSync(id, this.tabId, (m, peers) => this.onTabMessage(m, peers));
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
      this.stopReleasePolling();
      this.edits.complete();
      this.autosave.complete();
      this.validateSub?.unsubscribe();
      this.previewSub?.unsubscribe();
      this.tabSync?.close();
      if (this.dirty()) this.writeRecovery();
    });
  }

  // ── Tabs ─────────────────────────────────────────────────────────────────

  /** `?release=` asked for on open, selected once the list arrives. */
  private pendingReleaseId: number | null = null;

  /** Apply a query the editor did not write itself (an in-editor link, Back / Forward). */
  private followQuery(m: ParamMap): void {
    // Keys the URL now carries are no longer pending (see patchQuery).
    const rest = Object.entries(this.queryPatch).filter(
      ([k, v]) => (m.get(k) ?? null) !== (v == null ? null : String(v)),
    );
    if (rest.length !== Object.keys(this.queryPatch).length)
      this.queryPatch = Object.fromEntries(rest);
    const tab = targetRedirect(m.get('tab'), m.get('section')) as Tab | null;
    if (tab && TABS.some((t) => t.value === tab) && tab !== this.tab()) this.onTab(tab);
    this.followRevisionLink(m.get('revision'));
    const run = positiveIdOrNull(m.get('run'));
    const trial = positiveIdOrNull(m.get('trial'));
    if (run && run !== this.selectedRun()?.id) this.selectRun(run, trial);
    else if (trial && trial !== this.selectedTrialId()) {
      const t = this.selectedRun()?.trials.find((x) => x.id === trial);
      if (t) this.selectTrial(t);
    }
    const rv = m.get('revision');
    if (rv && rv !== this.followedRevisionLink && rv !== this.revisionLinkQuery())
      this.revisionLinkQuery.set(rv);
    const tv = m.get('trialView') ?? 'evaluation';
    if (isTrialView(tv) && tv !== this.trialView()) this.setTrialView(tv);
    const rel = positiveIdOrNull(m.get('release'));
    if (rel && rel !== this.selectedReleaseId()) {
      if (this.releases().some((x) => x.id === rel)) this.selectRelease(rel);
      else this.pendingReleaseId = rel;
    }
  }

  /** Keep the selection (run, trial, release) in the URL so a view can be linked, shared and reloaded. */
  private writeQuery(params: Record<string, number | string | null>): void {
    const cur = this.route.snapshot.queryParamMap;
    const want = (k: string): string | null => {
      const v = k in this.queryPatch ? this.queryPatch[k] : (cur.get(k) ?? null);
      return v == null ? null : String(v);
    };
    if (Object.entries(params).every(([k, v]) => want(k) === (v == null ? null : String(v))))
      return;
    this.patchQuery(params);
  }

  /**
   * Every query write of the editor goes through one patch. A navigation still in flight is CANCELLED by the next one,
   * and `merge` resolves against the URL as it is: opening a run from History wrote `tab=results`, then `run` merged
   * into the old `tab=history`, and following that query switched the editor back (integration gate 2026-12-23). The
   * patch accumulates until a navigation carrying it lands, so a later write always repeats every pending key.
   */
  private queryPatch: Record<string, number | string | null> = {};
  private patchQuery(params: Record<string, number | string | null>): void {
    const patch = { ...this.queryPatch, ...params };
    this.queryPatch = patch;
    void this.router
      .navigate([], {
        relativeTo: this.route,
        queryParams: patch,
        queryParamsHandling: 'merge',
        replaceUrl: true,
      })
      .then((done) => {
        if (done && this.queryPatch === patch) this.queryPatch = {};
      });
  }

  /** `?revision=`: open History with that revision marked (an invalid value is ignored). */
  private followRevisionLink(v: string | null): void {
    const id = linkedRevisionOf(v);
    if (id === null || id === this.linkedRevisionId()) return;
    this.linkedRevisionId.set(id);
    this.linkedRevisionScrolled = false;
    if (this.tab() !== 'history') this.onTab('history');
  }

  onTab(t: Tab, focus = false): void {
    // A page banner belongs to the tab it was raised on (review 2026-12-16: one stayed on every tab). Conflicts,
    // recovery, the remote-save notice, the archived/quarantine notices and the notebook token are separate and stay.
    if (t !== this.tab()) this.banner.set(null);
    if (t !== 'featureStudio') this.inspectionToOpen.set(null);
    // The data-source sort belongs to the Data tab (its URL keys go below): coming back starts from the engine's order.
    if (t !== 'data') this.sourceSortQuery.set(null);
    this.tabMenuOpen.set(false);
    this.tab.set(t);
    if (t === 'final') {
      this.loadSourceRunTrials();
      this.loadHoldouts();
    }
    if (t === 'releases') this.loadReleases();
    // Releases reads the ledger too: a release names its trial, the ledger names that trial's run (for the link).
    if (t === 'compare' || t === 'history' || t === 'deploy' || t === 'releases') this.loadLedger();
    // A sub-selection belongs to its tab: Feature studio's section and Compare's pair go when their tab is left.
    this.patchQuery({
      tab: t,
      ...(t !== 'featureStudio' ? { section: null } : {}),
      ...(t !== 'compare' ? { a: null, b: null, runA: null, runB: null } : {}),
      ...(t !== 'data' ? { dsSort: null, dsDir: null, dsTf: null } : {}),
    });
    if (focus)
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`#rs-tab-${t}`)?.focus());
  }

  /** Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern, automatic activation). */
  onTabKey(e: KeyboardEvent, tab: Tab): void {
    const index = TAB_ORDER.indexOf(tab);
    const n = TAB_ORDER.length;
    let next: number | null = null;
    if (e.key === 'ArrowRight') next = (index + 1) % n;
    else if (e.key === 'ArrowLeft') next = (index - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next == null) return;
    e.preventDefault();
    this.onTab(TAB_ORDER[next], true);
  }

  setMode(m: 'visual' | 'source'): void {
    this.mode.set(m);
    appStorage.setItem(MODE_KEY, m);
  }

  // ── Keyboard shortcuts ─────────────────────────────────────────────────────

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (!this.study() || e.defaultPrevented) return;
    // Alt+G then a number typed at once: the list takes focus a tick after it opens, so digits typed before then (outside
    // the list) still pick the tab instead of being lost.
    if (
      this.tabMenuOpen() &&
      /^[0-9]$/.test(e.key) &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !(e.target instanceof Node && document.getElementById('rs-tab-menu')?.contains(e.target))
    ) {
      this.onTabMenuKey(e);
      return;
    }
    const typing = isTypingTarget(e.target);
    const action = matchShortcut(e, this.isMac, typing);
    if (!action) return;
    // CodeMirror keeps its own undo history and Mod-S/Mod-Enter bindings inside the Pine editor.
    if ((action === 'undo' || action === 'redo') && isInCodeEditor(e.target)) return;
    if (this.runShortcut(action)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  private runShortcut(a: ShortcutAction): boolean {
    switch (a) {
      case 'save':
        this.save();
        return true;
      case 'undo':
        this.undo();
        return true;
      case 'redo':
        this.redo();
        return true;
      case 'preview':
        this.runPreview();
        return true;
      case 'freezeRun':
        if (this.canEdit() && this.canRun()) this.openPreflight();
        return true;
      case 'toggleMode':
        this.setMode(this.mode() === 'visual' ? 'source' : 'visual');
        if (this.tab() !== 'study') this.onTab('study');
        return true;
      case 'help':
        this.helpOpen.set(true);
        return true;
      case 'goToTab':
        this.openTabMenu();
        return true;
      case 'nextBar':
      case 'prevBar':
      case 'firstBar':
      case 'lastBar':
        return this.moveBar(a);
      case 'closePanel':
        if (this.selectedBar() != null) {
          this.selectedBar.set(null);
          return true;
        }
        return false;
      default: {
        const m = /^tab(\d)$/.exec(a);
        if (!m) return false;
        const t = TABS[Number(m[1]) - 1];
        if (t) this.onTab(t.value, true);
        return !!t;
      }
    }
  }

  private moveBar(a: 'nextBar' | 'prevBar' | 'firstBar' | 'lastBar'): boolean {
    const p = this.preview();
    if (!p || !p.times.length || this.tab() !== 'features') return false;
    const cur = this.selectedBar() ?? -1;
    const n = p.times.length;
    const next =
      a === 'nextBar'
        ? Math.min(n - 1, cur + 1)
        : a === 'prevBar'
          ? Math.max(0, cur - 1)
          : a === 'firstBar'
            ? 0
            : n - 1;
    this.selectBar(next);
    return true;
  }

  // ── Loading ──────────────────────────────────────────────────────────────

  loadStudy(initial = false): void {
    this.api.get(this.id()).subscribe({
      next: (r) => {
        if (!r.status || !r.data) {
          this.loadError.set(r.message ?? 'Study not found.');
          return;
        }
        const s = r.data;
        this.study.set(s);
        if (initial) {
          this.adoptServerDraft(s);
          const offer = recoveryOffer(readRecovery(appStorage, s.id), {
            studyJson: s.draftStudyJson,
            featureSource: s.draftFeatureSource,
            name: s.name,
            draftVersion: s.draftVersion,
          });
          if (offer.kind === 'none') clearRecovery(appStorage, s.id);
          this.recovery.set(offer);
          this.validate();
        }
      },
      error: (e: unknown) =>
        this.loadError.set(e instanceof Error ? e.message : 'The study could not be loaded.'),
    });
  }

  /** Takes the server draft as both the content and the baseline (only ever when nothing unsaved would be lost). */
  private adoptServerDraft(s: ResearchStudyDetail): void {
    const snap: DraftSnapshot = {
      studyJson: s.draftStudyJson,
      featureSource: s.draftFeatureSource,
      name: s.name,
    };
    this.draftVersion.set(s.draftVersion);
    this.baseline.set(snap);
    this.studyJson.set(snap.studyJson);
    this.source.set(snap.featureSource);
    this.name.set(snap.name);
    this.history.set(
      this.history().past.length || this.history().future.length
        ? record(this.history(), snap, 'load', 'Loaded the saved draft', Date.now(), 0)
        : startHistory(snap),
    );
    this.sequencer.invalidate();
  }

  loadRuns(selectLatest = false, runId: number | null = null, trialId: number | null = null): void {
    if (!this.runs().length) this.runsState.set(LOADING);
    this.api.runs(this.id()).subscribe({
      next: (r) => this.onRuns(r, selectLatest, runId, trialId),
      error: (e: unknown) => this.runsState.set(failureState(e, 'The runs could not be read.')),
    });
    this.loadLedger();
    this.loadHoldouts();
  }

  private onRuns(
    r: ResponseData<ResearchStudyRun[]>,
    selectLatest: boolean,
    runId: number | null,
    trialId: number | null,
  ): void {
    this.runsState.set(envelopeState(r, 'The runs could not be read.'));
    if (!r || r.status === false) return;
    const runs = r.data ?? [];
    this.runs.set(runs);
    this.runsRead.set(true);
    // Review fix (memory admission): the engine's queued sentence names time only; once the queued run is listed,
    // its stored admission adds the memory estimate and both bases to the notice.
    const notice = this.admissionNoticeFor;
    if (notice) {
      const queued = runs.find((x) => x.id === notice.runId);
      if (queued) {
        this.admissionNoticeFor = null;
        if (queued.admission)
          this.banner.set({
            kind: 'info',
            text: admissionNoticeText(notice.message, queued.admission),
          });
      }
    }
    if (runId && runs.some((x) => x.id === runId)) this.selectRun(runId, trialId);
    else if ((selectLatest || !this.selectedRun()) && runs.length) this.selectRun(runs[0].id);
    if (runs.some((x) => !isTerminal(x.status))) this.startPolling();
    this.refreshComparisonRuns();
  }

  /** The trial ledger, with its own loading / empty / failure state (a failure is never "0 trials"). */
  loadLedger(): void {
    if (!this.ledger().length) this.ledgerState.set(LOADING);
    this.api.trials(this.id()).subscribe({
      next: (r) => {
        this.ledgerState.set(envelopeState(r, 'The trial ledger could not be read.'));
        if (r && r.status !== false) this.ledger.set(r.data ?? []);
      },
      error: (e: unknown) =>
        this.ledgerState.set(failureState(e, 'The trial ledger could not be read.')),
    });
  }

  /** Keeps full details of the active run and its baseline (comparison panel) and the active run's revision. */
  private refreshComparisonRuns(): void {
    const active = this.activeRun();
    const base = this.baselineSummary();
    for (const run of [active, base]) {
      if (!run) continue;
      const known = this.runDetails()[run.id];
      if (
        known &&
        known.status === run.status &&
        known.progressDone === run.progressDone &&
        isTerminal(run.status)
      )
        continue;
      this.api.run(run.id).subscribe((d) => {
        if (d.data) this.runDetails.update((m) => ({ ...m, [d.data!.id]: d.data! }));
      });
    }
    if (active && !this.revisionContent()[active.researchStudyRevisionId]) {
      this.api.revision(active.researchStudyRevisionId).subscribe((rv) => {
        if (rv.data)
          this.revisionContent.update((m) => ({
            ...m,
            [rv.data!.id]: {
              studyJson: rv.data!.studyJson,
              featureSource: rv.data!.featureSource,
              stages: rv.data!.stages,
            },
          }));
      });
    }
  }

  // ── Editing ──────────────────────────────────────────────────────────────

  /** Every edit, from any editor, goes through here: one history, one recovery copy, one validation. */
  applyEdit(next: DraftSnapshot, origin: EditOrigin, label: string): void {
    if (sameSnapshot(next, this.snapshot())) return;
    this.studyJson.set(next.studyJson);
    this.source.set(next.featureSource);
    this.name.set(next.name);
    this.history.set(record(this.history(), next, origin, label));
    this.afterChange();
  }

  private afterChange(): void {
    this.edits.next();
    this.autosave.next();
    this.previewKeyTick.update((n) => n + 1);
    this.tabSync?.editing(this.draftVersion());
  }

  onSource(v: string): void {
    this.applyEdit({ ...this.snapshot(), featureSource: v }, 'pine', 'Edit the feature program');
  }

  onJson(v: string): void {
    this.applyEdit({ ...this.snapshot(), studyJson: v }, 'source', 'Edit the study document');
  }

  onName(v: string): void {
    this.applyEdit({ ...this.snapshot(), name: v }, 'name', 'Rename the study');
  }

  onVisualEdit(e: VisualEdit): void {
    this.applyEdit({ ...this.snapshot(), studyJson: e.text }, 'visual', e.label);
  }

  /**
   * The server draft changed outside this editor (a target-only save, a mined feature copied into it, an accepted
   * proposal): reload it as the new baseline. Callers only offer such actions while nothing is unsaved here.
   */
  onDraftReplaced(note: string): void {
    this.banner.set({ kind: 'info', text: note });
    this.api.get(this.id()).subscribe({
      next: (r) => {
        if (!r.status || !r.data) {
          this.banner.set({ kind: 'error', text: r.message ?? 'The study could not be reloaded.' });
          return;
        }
        this.study.set(r.data);
        // Never drop unsaved local edits: they stay, and the next save meets the engine's edit token (conflict panel).
        if (!this.dirty()) {
          this.adoptServerDraft(r.data);
          this.validate();
        }
      },
      error: (e: unknown) =>
        this.banner.set({
          kind: 'error',
          text: e instanceof Error ? e.message : 'The study could not be reloaded.',
        }),
    });
  }

  /** A tab asked to open a run (and optionally one trial) in Runs & results. */
  openRunFromTab(e: { runId: number; trialId?: number | null }): void {
    this.onTab('results');
    this.loadRuns(false, e.runId, e.trialId ?? null);
  }

  undo(): void {
    if (!this.canUndo()) return;
    this.history.set(undo(this.history()));
    this.restorePresent();
  }

  redo(): void {
    if (!this.canRedo()) return;
    this.history.set(redo(this.history()));
    this.restorePresent();
  }

  private restorePresent(): void {
    const s = this.history().present.snapshot;
    this.studyJson.set(s.studyJson);
    this.source.set(s.featureSource);
    this.name.set(s.name);
    this.afterChange();
  }

  /** Moves focus to one part of the selected model (split plan, evaluation, training examples, predictions). */
  jumpTo(id: string): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>(`[id="${attrValue(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.focus();
  }

  /** The selected model's sub-tabs (follow-up 2026-12-23); the predictions tab carries the engine's row total. */
  readonly trialTabs = computed<RkTabItem[]>(() => {
    const t = this.selectedTrial();
    const p = this.predictions();
    return TRIAL_VIEWS.map((v) => ({
      id: v.id,
      label: v.label,
      testId: v.testId,
      count: v.id === 'predictions' && t && p?.trialId === t.id ? p.total : null,
    }));
  });

  /** Switch the selected model's sub-tab (kept in `?trialView=`); `focus` moves to the section it opens. */
  setTrialView(v: string | null, focus = false): void {
    if (!isTrialView(v)) return;
    this.trialView.set(v);
    if (!this.trialVisited().has(v)) this.trialVisited.update((s) => new Set([...s, v]));
    if (this.tab() === 'results') this.writeQuery({ trialView: v === 'evaluation' ? null : v });
    if (focus) {
      const anchor = TRIAL_VIEWS.find((x) => x.id === v)!.anchor;
      setTimeout(() => this.jumpTo(anchor));
    }
  }

  /** The study graph above the visual editor (plan §1 "editable graph"); remembered per person. */
  readonly graphOpen = signal(appStorage.getItem(GRAPH_KEY) === '1');

  toggleGraph(): void {
    const next = !this.graphOpen();
    this.graphOpen.set(next);
    appStorage.setItem(GRAPH_KEY, next ? '1' : '0');
  }

  /** A graph node opened: its visual-editor form, another tab's editor, or its source line (source-only nodes). */
  openGraphNode(o: GraphOpen): void {
    if (o.kind === 'source') {
      this.revealSourceLine(o.line);
      return;
    }
    if (o.kind === 'tab') {
      this.onTab(o.tab, true);
      return;
    }
    if (this.mode() !== 'visual') this.setMode('visual');
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>(
        `[data-node="${attrValue(o.node)}"]`,
      );
      if (!el) return;
      el.scrollIntoView({ block: 'nearest' });
      const target =
        el.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button') ?? el;
      if (target === el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      target.focus();
    });
  }

  /** Build › Target: "edit it in the source" opens the Study tab's source editor on that line. */
  revealSourceFromTab(line: number): void {
    this.onTab('study');
    setTimeout(() => this.revealSourceLine(line));
  }

  /** Build › Target: "stored as inspection #N" opens it under Feature studio › Past inspections. */
  readonly inspectionToOpen = signal<number | null>(null);
  openInspectionFromTarget(id: number): void {
    this.inspectionToOpen.set(id);
    this.onTab('featureStudio');
    this.patchQuery({ section: 'inspections' });
  }

  /** Puts the caret of the document editor on `line` (from a source-only node or a JSON error). */
  revealSourceLine(line: number): void {
    this.setMode('source');
    setTimeout(() => {
      const ta = this.jsonArea()?.nativeElement;
      if (!ta) return;
      const lines = ta.value.split('\n');
      const offset = lines.slice(0, Math.max(0, line - 1)).reduce((n, l) => n + l.length + 1, 0);
      ta.focus();
      ta.setSelectionRange(offset, offset + (lines[line - 1]?.length ?? 0));
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 16;
      ta.scrollTop = Math.max(0, (line - 4) * lh);
    });
  }

  validate(): void {
    this.validateSub?.unsubscribe();
    this.validating.set(true);
    this.validateSub = this.api
      .validate(this.id(), this.studyJson(), this.source(), this.latestRevision()?.id ?? null)
      .subscribe({
        next: (r) => {
          this.validating.set(false);
          if (r.data) {
            this.validation.set(r.data);
            // The engine's compute time (2026-12-23), not when this browser received it.
            this.validatedAt.set(r.data.computedAtUtc ?? null);
            if (this.errors() === 0 && this.banner()?.text === FIX_ERRORS) this.banner.set(null);
            if (!this.previewFeatures().length)
              this.previewFeatures.set(r.data.featureOutputs.slice(0, 2));
            this.maybeAutoPreview(r.data);
          }
        },
        error: () => this.validating.set(false),
      });
  }

  /** A feature or target edit shows its effect on the chart before anything is fitted (plan §1 success 2). */
  private maybeAutoPreview(v: StudyValidation): void {
    if (!this.autoPreview() || !this.preview() || !this.canEdit()) return;
    const blocking = v.diagnostics.some(
      (d) =>
        d.severity === 'Error' &&
        (d.path.startsWith('$.dataset') ||
          d.path.startsWith('$.target') ||
          d.path === 'features.pine' ||
          d.path === '$'),
    );
    if (!blocking && this.previewStale()) this.runPreview({ keepWindow: true });
  }

  // ── Saving, recovery and conflicts ─────────────────────────────────────────

  save(then?: () => void, failed?: (message: string) => void): void {
    if (!this.canEdit() || this.saving()) return;
    if (this.conflict()) {
      const msg = 'Resolve the two versions of the draft first.';
      this.banner.set({ kind: 'error', text: msg });
      failed?.(msg);
      return;
    }
    if (!this.dirty()) {
      then?.();
      return;
    }
    const sent = this.snapshot();
    this.saving.set(true);
    this.banner.set(null);
    this.api
      .saveDraft(this.id(), {
        draftVersion: this.draftVersion(),
        name: sent.name,
        studyJson: sent.studyJson,
        featureSource: sent.featureSource,
      })
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          if (r.status && r.data) {
            this.draftVersion.set(r.data);
            this.mySavedVersions.add(r.data);
            this.baseline.set(sent);
            this.tabSync?.saved(r.data);
            if (sameSnapshot(sent, this.snapshot())) clearRecovery(appStorage, this.id());
            else this.writeRecovery();
            this.previewKeyTick.update((n) => n + 1);
            then?.();
            return;
          }
          const stale = staleDraftVersion(r);
          if (stale !== null) {
            this.openConflict('saveRefused');
            failed?.('The draft changed elsewhere; resolve the two versions first.');
            return;
          }
          const msg = r.message ?? 'The draft was not saved.';
          this.banner.set({ kind: 'error', text: msg });
          failed?.(msg);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          const msg = errorText(e, 'The draft was not saved.');
          this.banner.set({ kind: 'error', text: msg });
          failed?.(msg);
        },
      });
  }

  private writeRecovery(): void {
    if (!this.study()) return;
    if (!this.dirty()) {
      clearRecovery(appStorage, this.id());
      return;
    }
    saveRecovery(appStorage, {
      studyId: this.id(),
      baseDraftVersion: this.draftVersion(),
      savedAtUtc: new Date().toISOString(),
      tabId: this.tabId,
      ...this.snapshot(),
    });
  }

  /** Recovery offer: restore the local edits (they become unsaved edits; previews are never restored). */
  restoreRecovery(): void {
    const offer = this.recovery();
    if (offer.kind === 'none') return;
    this.recovery.set({ kind: 'none' });
    this.preview.set(null);
    this.selectedBar.set(null);
    this.sequencer.invalidate();
    this.sequencer.clearShown();
    if (offer.kind === 'restore') {
      this.applyEdit(
        {
          studyJson: offer.draft.studyJson,
          featureSource: offer.draft.featureSource,
          name: offer.draft.name,
        },
        'restore',
        'Restore unsaved edits',
      );
      this.banner.set({
        kind: 'info',
        text: `Restored unsaved edits from ${formatUtc(offer.draft.savedAtUtc, 'd MMM y, HH:mm:ss')}. Save to keep them.`,
      });
    } else {
      // The draft moved on since: show both, merge-free (no common base is known).
      const mine = {
        studyJson: offer.draft.studyJson,
        featureSource: offer.draft.featureSource,
        name: offer.draft.name,
      };
      this.studyJson.set(mine.studyJson);
      this.source.set(mine.featureSource);
      this.name.set(mine.name);
      this.history.set(
        record(this.history(), mine, 'restore', 'Restore unsaved edits', Date.now(), 0),
      );
      this.afterChange();
      const theirs = this.baseline();
      this.keepBoth(mine, theirs, offer.serverDraftVersion, 'Recovered edits vs the saved draft');
      this.conflict.set(
        buildConflict(
          { studyJson: '', featureSource: '', name: '' },
          mine,
          theirs,
          offer.serverDraftVersion,
          'recovery',
        ),
      );
    }
  }

  discardRecovery(): void {
    clearRecovery(appStorage, this.id());
    this.recovery.set({ kind: 'none' });
  }

  /** Compare the recovered edits with the saved draft without restoring them. */
  compareRecovery(): void {
    const offer = this.recovery();
    if (offer.kind === 'none') return;
    const copy = this.keepCopy(
      {
        studyJson: offer.draft.studyJson,
        featureSource: offer.draft.featureSource,
        name: offer.draft.name,
      },
      'mine',
      offer.draft.baseDraftVersion,
      'Recovered unsaved edits',
    );
    this.diffFrom.set('draft');
    this.diffTo.set(`copy:${copy.id}`);
    this.onTab('history');
  }

  /** Loads the saved draft and shows both versions (save refused, or another tab/session saved over us). */
  private openConflict(cause: DraftConflictState['cause']): void {
    const mine = this.snapshot();
    const base = this.baseline();
    this.api.get(this.id()).subscribe({
      next: (r) => {
        if (!r.data) {
          this.banner.set({
            kind: 'error',
            text: r.message ?? 'The saved draft could not be loaded.',
          });
          return;
        }
        const s = r.data;
        this.study.set(s);
        const theirs: DraftSnapshot = {
          studyJson: s.draftStudyJson,
          featureSource: s.draftFeatureSource,
          name: s.name,
        };
        if (sameSnapshot(theirs, mine)) {
          this.draftVersion.set(s.draftVersion);
          this.baseline.set(theirs);
          return;
        }
        const by = [...this.activity.events()]
          .reverse()
          .find((e) => e.kind === 'study.draftSaved' && savedDraftVersion(e) === s.draftVersion);
        this.keepBoth(
          mine,
          theirs,
          s.draftVersion,
          cause === 'saveRefused' ? 'Save refused' : 'Saved elsewhere',
        );
        this.conflict.set(
          buildConflict(
            base,
            mine,
            theirs,
            s.draftVersion,
            cause,
            by?.actor ?? null,
            by?.atUtc ?? null,
          ),
        );
        this.writeRecovery();
      },
      error: (e: unknown) =>
        this.banner.set({
          kind: 'error',
          text: errorText(e, 'The saved draft could not be loaded.'),
        }),
    });
  }

  private keepBoth(
    mine: DraftSnapshot,
    theirs: DraftSnapshot,
    theirsVersion: number,
    note: string,
  ): void {
    this.keepCopy(mine, 'mine', this.draftVersion(), `${note} — this browser`);
    this.keepCopy(theirs, 'theirs', theirsVersion, `${note} — saved draft v${theirsVersion}`);
  }

  private keepCopy(
    snap: DraftSnapshot,
    side: 'mine' | 'theirs',
    version: number | null,
    note: string,
  ): ConflictCopy {
    const copy: ConflictCopy = {
      id: `${Date.now().toString(36)}-${side}`,
      studyId: this.id(),
      side,
      draftVersion: version,
      keptAtUtc: new Date().toISOString(),
      note,
      ...snap,
    };
    this.conflictCopies.set(keepConflictCopy(appStorage, copy));
    return copy;
  }

  dropCopy(id: string): void {
    this.conflictCopies.set(dropConflictCopy(appStorage, this.id(), id));
  }

  restoreCopy(c: ConflictCopy): void {
    this.applyEdit(
      { studyJson: c.studyJson, featureSource: c.featureSource, name: c.name },
      'restore',
      `Restore kept copy (${c.note})`,
    );
    this.onTab('study');
  }

  /** Resolves two versions: the choice is saved against the version just compared (a third save is refused again). */
  resolveConflict(choice: ConflictChoice): void {
    const c = this.conflict();
    if (!c) return;
    this.draftVersion.set(c.theirsVersion);
    this.baseline.set(c.theirs);
    this.conflict.set(null);
    if (choice === 'theirs') {
      this.applyEdit(c.theirs, 'load', 'Take the saved draft');
      clearRecovery(appStorage, this.id());
      return;
    }
    const next = choice === 'merged' ? c.merge.snapshot : c.mine;
    this.applyEdit(
      next,
      'merge',
      choice === 'merged' ? 'Merge both edits' : 'Keep this tab’s version',
    );
    this.save();
  }

  private onTabMessage(m: TabMessage, peers: number): void {
    this.peers.set(peers);
    if (m.type !== 'saved' || m.draftVersion <= this.draftVersion()) return;
    this.onRemoteSave(m.draftVersion, 'otherTab');
  }

  /** The draft was saved elsewhere: a clean editor follows it; an editor with unsaved edits shows both. */
  private onRemoteSave(version: number, cause: 'otherTab' | 'otherSession'): void {
    if (this.mySavedVersions.has(version) || version <= this.draftVersion()) return;
    if (!this.dirty()) {
      this.api.get(this.id()).subscribe((r) => {
        if (!r.data || this.dirty()) return;
        this.study.set(r.data);
        this.adoptServerDraft(r.data);
        this.validate();
        this.remoteNotice.set(
          `The draft was updated ${cause === 'otherTab' ? 'in another tab' : 'elsewhere'} (version ${r.data.draftVersion}); this editor now shows it.`,
        );
      });
      return;
    }
    if (!this.conflict()) this.openConflict(cause);
  }

  private onActivity(events: ResearchStudyEvent[]): void {
    const fx = combinedEffects(events.map((e) => e.kind));
    if (fx.runs) this.loadRuns();
    if (fx.releases && this.tab() === 'releases') this.loadReleases();
    if (fx.study) {
      this.api.get(this.id()).subscribe((r) => {
        if (r.data) this.study.set({ ...r.data });
      });
    }
    for (const e of events) {
      const v = savedDraftVersion(e);
      if (v != null) this.onRemoteSave(v, 'otherSession');
    }
  }

  openActivity(e: ResearchStudyEvent): void {
    const t = eventTarget(e);
    if (!t) return;
    this.onTab(t.tab as Tab);
    if (t.tab === 'results' && t.id) this.selectRun(t.id);
    if (t.tab === 'releases' && t.id) this.selectRelease(t.id);
  }

  // ── Preview and bar inspector ──────────────────────────────────────────────

  /**
   * Runs the bounded preview. The request carries the draft version and a sequence number; the previous request
   * is aborted, and only the newest answer may replace the chart.
   */
  runPreview(opts: { fromUtc?: string | null; keepWindow?: boolean } = {}): void {
    this.previewSub?.unsubscribe(); // aborts the obsolete HTTP request
    const studyJson = this.studyJson();
    const featureSource = this.source();
    const ticket = this.sequencer.issue(this.draftVersion(), contentKey(studyJson, featureSource));
    const fromUtc =
      opts.fromUtc ??
      (opts.keepWindow && this.preview()?.times.length ? this.preview()!.times[0] : null);
    this.previewing.set(true);
    this.previewSub = this.api
      .preview(this.id(), {
        studyJson,
        featureSource,
        maxBars: PREVIEW_BARS,
        fromUtc,
        draftVersion: ticket.draftVersion,
        sequence: ticket.sequence,
      })
      .subscribe({
        next: (r) => {
          const verdict = this.sequencer.judge(ticket, {
            sequence: r.data?.sequence,
            draftVersion: r.data?.draftVersion,
            stale: r.data?.stale,
            currentDraftVersion: r.data?.currentDraftVersion,
          });
          if (verdict === 'stale-draft' && (r.data?.stale || r.data?.currentDraftVersion != null)) {
            // Roadmap S1: the engine says this preview belongs to an older draft than the saved one — discard it.
            this.previewing.set(false);
            this.stalePreviewNote.set(
              `A preview for draft version ${ticket.draftVersion} was discarded: the saved draft is version ${r.data?.currentDraftVersion ?? 'newer'}. Reload or save to preview it.`,
            );
            return;
          }
          if (verdict !== 'accept') return;
          this.stalePreviewNote.set(null);
          this.previewing.set(false);
          this.previewKeyTick.update((n) => n + 1);
          if (!r.data) {
            this.banner.set({ kind: 'error', text: r.message ?? 'The preview failed.' });
            return;
          }
          this.clearStaleError();
          const prevTime =
            this.selectedBar() != null ? this.preview()?.times[this.selectedBar()!] : null;
          this.preview.set(r.data);
          // The engine's compute time (2026-12-23), not when this browser received it.
          this.previewAt.set(r.data.computedAtUtc ?? null);
          if (!this.previewFeatures().length)
            this.previewFeatures.set(Object.keys(r.data.features).slice(0, 2));
          if (prevTime) {
            const i = r.data.times.indexOf(prevTime);
            this.selectedBar.set(i >= 0 ? i : null);
          }
        },
        error: (e: unknown) => {
          if (this.sequencer.judge(ticket, {}) !== 'accept') return;
          this.previewing.set(false);
          this.banner.set({ kind: 'error', text: errorText(e, 'The preview failed.') });
        },
      });
  }

  cancelPreview(): void {
    this.previewSub?.unsubscribe();
    this.sequencer.invalidate();
    this.previewing.set(false);
  }

  toggleFeature(name: string): void {
    const cur = this.previewFeatures();
    this.previewFeatures.set(cur.includes(name) ? cur.filter((f) => f !== name) : [...cur, name]);
  }

  selectBar(i: number | null): void {
    this.selectedBar.set(i);
  }

  stepBar(d: -1 | 1): void {
    const n = this.preview()?.times.length ?? 0;
    const cur = this.selectedBar() ?? 0;
    if (n) this.selectBar(Math.min(n - 1, Math.max(0, cur + d)));
  }

  /** Feature on a chart → its definition in the program (linked tabs). */
  openFeature(name: string): void {
    const line = plotLineOf(this.source(), name);
    this.onTab('features');
    if (line == null) {
      this.banner.set({
        kind: 'info',
        text: `No titled plot “${name}” was found in the feature program.`,
      });
      return;
    }
    setTimeout(() => this.pine()?.revealPosition(line, 1));
  }

  /**
   * Review fix (2026-12-16, finding 3): the decision a prediction or training example names, inspected AS THE RUN SAW IT
   * (`GET trials/{id}/decisions/{decisionIndex}` — development or final evaluation, the run's own bars, feature values,
   * trace, folds and stored prediction). It never re-previews the draft, so a decision outside any preview window or inside
   * a spent holdout opens too, and a refusal is shown in the inspector itself (no page banner left behind).
   */
  readonly runDecision = signal<DecisionRef | null>(null);

  /** W11d: a training example → the run decision with that row id (fit, calibration and test rows alike). */
  openExampleRow(
    e: { rowId: number; decisionTimeUtc: string; prediction: boolean },
    trialId: number,
  ): void {
    this.openRunDecision({ trialId, decisionIndex: e.rowId, decisionTimeUtc: e.decisionTimeUtc });
  }

  openPredictionBar(row: PredictionRow, trialId: number): void {
    this.openRunDecision({
      trialId,
      decisionIndex: row.decisionIndex,
      decisionTimeUtc: row.decisionTimeUtc,
    });
  }

  private openRunDecision(ref: DecisionRef): void {
    this.banner.set(null);
    this.runDecision.set(ref);
    setTimeout(() =>
      document.getElementById('rs-run-decision')?.scrollIntoView({ block: 'nearest' }),
    );
  }

  // ── Freeze and run (named versions, preflight) ─────────────────────────────

  openFreezeNote(): void {
    if (this.errors() > 0) {
      this.banner.set({ kind: 'error', text: FIX_ERRORS });
      return;
    }
    this.freezeNote.set('');
    this.freezeNoteOpen.set(true);
  }

  /** Freezes with a note (a named version), without running. */
  freezeOnly(): void {
    const note = this.freezeNote().trim() || null;
    this.freezeNoteOpen.set(false);
    this.freeze(note, (revId) =>
      this.banner.set({
        kind: 'info',
        text: `Revision frozen${note ? ` as “${note}”` : ''} (id ${revId}).`,
      }),
    );
  }

  openPreflight(): void {
    if (this.errors() > 0) {
      this.banner.set({ kind: 'error', text: FIX_ERRORS });
      return;
    }
    this.rerunOf.set(null);
    this.preflightRevisionId.set(null);
    this.freezeError.set(null);
    this.preflightOpen.set(true);
  }

  onPreflightFreeze(note: string | null): void {
    this.freezeError.set(null);
    this.freeze(
      note,
      (revId) => this.preflightRevisionId.set(revId),
      (msg) => this.freezeError.set(msg),
    );
  }

  onSubmitted(e: { runId: number; message: string }): void {
    this.closePreflight();
    this.onTab('results');
    this.banner.set({ kind: 'info', text: e.message });
    this.admissionNoticeFor = { runId: e.runId, message: e.message };
    this.loadRuns(false, e.runId);
  }

  /** The submission whose notice gains the memory estimate once its run is listed. */
  private admissionNoticeFor: { runId: number; message: string } | null = null;

  closePreflight(): void {
    this.preflightOpen.set(false);
    this.rerunOf.set(null);
  }

  // ── Run again (review 2026-12-16) ──────────────────────────────────────────

  /** The cancelled / failed run being resubmitted: the preflight panel then checks ITS revision (no new freeze). */
  readonly rerunOf = signal<{ runId: number; status: string; revisionNumber: number } | null>(null);

  /** A cancelled or failed run can be submitted again by someone who may run this study (not archived). */
  canRunAgain(run: ResearchStudyRun): boolean {
    return (
      (run.status === 'Cancelled' || run.status === 'Failed') &&
      this.canRun() &&
      !this.study()?.isArchived
    );
  }

  /**
   * Resubmits the run's frozen revision through the normal path: preflight of THAT revision (the plan, data, estimate
   * and refusals shown again), the person confirms with "Run revision N", and the panel submits with the plan digest
   * and a NEW idempotency key (a fresh panel, so a fresh key — it is a new run, not a retry of the old request).
   */
  runAgain(run: ResearchStudyRun): void {
    if (!this.canRunAgain(run)) return;
    this.rerunOf.set({ runId: run.id, status: run.status, revisionNumber: run.revisionNumber });
    this.freezeError.set(null);
    this.preflightRevisionId.set(run.researchStudyRevisionId);
    this.preflightOpen.set(true);
  }

  /** Saves if needed, then freezes the draft as a revision (an unchanged draft returns the existing revision). */
  private freeze(
    note: string | null,
    done: (revisionId: number) => void,
    failed?: (msg: string) => void,
  ): void {
    const fail = (msg: string) =>
      failed ? failed(msg) : this.banner.set({ kind: 'error', text: msg });
    this.freezing.set(true);
    const proceed = () =>
      this.api.freeze(this.id(), this.draftVersion(), note).subscribe({
        next: (r) => {
          this.freezing.set(false);
          if (!r.status || !r.data) {
            if (staleDraftVersion(r) !== null) this.openConflict('saveRefused');
            fail(r.message ?? 'The revision was not frozen.');
            return;
          }
          this.clearStaleError();
          this.loadStudy();
          done(r.data);
        },
        error: (e: unknown) => {
          this.freezing.set(false);
          fail(errorText(e, 'The revision was not frozen.'));
        },
      });
    if (this.dirty()) {
      this.save(proceed, (msg) => {
        this.freezing.set(false);
        fail(msg);
      });
    } else proceed();
  }

  /** Asks first (review 2026-12-16: one click cancelled a run). */
  cancelRun(runId: number): void {
    const run = this.runs().find((r) => r.id === runId);
    if (!run || !this.canRun()) return;
    this.ask(cancelRunConfirm(run), () => this.doCancelRun(runId));
  }

  private doCancelRun(runId: number): void {
    this.api.cancelRun(runId).subscribe({
      next: (r) => {
        this.banner.set({
          kind: r.status ? 'info' : 'error',
          text:
            r.message ||
            (r.status ? `Run #${runId} cancelled.` : `Run #${runId} was not cancelled.`),
        });
        this.loadRuns();
      },
      error: (e: unknown) =>
        this.banner.set({ kind: 'error', text: errorText(e, `Run #${runId} was not cancelled.`) }),
    });
  }

  // ── Confirmations of one-click consequential actions ───────────────────────

  readonly pendingConfirm = signal<
    (ConfirmCopy & { action: (input: { reason: string }) => void }) | null
  >(null);
  /** The typed word, reason and acknowledgement of the open confirmation (reset each time one opens). */
  readonly confirmTyped = signal('');
  readonly confirmReason = signal('');
  readonly confirmAck = signal(false);

  /** Re-review B3: the notebook quota read inside a confirmation that needs it (null = none read yet). */
  readonly confirmQuota = signal<QuotaGate | null>(null);
  readonly confirmBlocked = computed(() => {
    const c = this.pendingConfirm();
    if (!c) return false;
    if (c.notebookQuota && !this.confirmQuota()?.canConfirm) return true;
    if (c.word && !typedMatches(this.confirmTyped(), c.word)) return true;
    if (c.reason?.required && this.confirmReason().trim().length < 1) return true;
    if (c.ack && !this.confirmAck()) return true;
    return false;
  });

  private ask(copy: ConfirmCopy, action: (input: { reason: string }) => void): void {
    this.confirmQuota.set(null);
    this.confirmTyped.set('');
    this.confirmReason.set('');
    this.confirmAck.set(false);
    this.pendingConfirm.set({ ...copy, action });
  }

  confirmPending(): void {
    const c = this.pendingConfirm();
    if (this.confirmBlocked()) return;
    const reason = this.confirmReason().trim();
    this.pendingConfirm.set(null);
    c?.action({ reason });
  }

  // ── One click never writes (console UX redesign): local replacements and deletions ask first ──────

  askDiscardRecovery(): void {
    const rec = this.recovery();
    if (rec.kind === 'none') return;
    this.ask(
      discardRecoveryConfirm(formatUtc(rec.draft.savedAtUtc, 'd MMM y, HH:mm') + ' UTC'),
      () => this.discardRecovery(),
    );
  }

  askUseTemplate(): void {
    this.ask(resetTemplateConfirm(), () => this.useTemplate());
  }

  askLoadRevision(rev: { id: number; revisionNumber: number }): void {
    this.ask(loadRevisionConfirm(rev.revisionNumber, this.dirty()), () =>
      this.loadRevisionIntoDraft(rev.id),
    );
  }

  askDropCopy(c: ConflictCopy): void {
    this.ask(dropCopyConfirm(c.note), () => this.dropCopy(c.id));
  }

  /** A later success leaves no stale error behind (review 2026-12-16). */
  private clearStaleError(): void {
    if (this.banner()?.kind === 'error') this.banner.set(null);
  }

  // ── Go to tab (all 15; Alt+1 … Alt+8 reach only the first eight) ──────────

  readonly tabMenuOpen = signal(false);
  /** The study description folds to two lines in a narrow editor; this unfolds it. */
  readonly descOpen = signal(false);

  /** The menu closes when focus leaves it (a click elsewhere, Tab out); Escape is the modal directive's. */
  onTabMenuBlur(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    const box = e.currentTarget as HTMLElement | null;
    if (!to || !box?.contains(to)) this.tabMenuOpen.set(false);
  }

  onMoreBlur(e: FocusEvent): void {
    const to = e.relatedTarget as Node | null;
    const box = e.currentTarget as HTMLElement | null;
    if (!to || !box?.contains(to)) this.moreOpen.set(false);
  }

  openTabMenu(): void {
    // Digits typed in an earlier opening never prefix this one's (Alt+G, 1, 5 is tab 15 however fast it follows).
    this.typedDigits = '';
    this.typedAt = 0;
    this.tabMenuPick.set(null);
    this.tabMenuOpen.set(true);
  }

  /** Keys inside the "All tabs" list: ↑ ↓ Home End move, a digit 1–9 (or 1 then 0–4 quickly) jumps, Enter opens. */
  /** The tab number typed in the open list (it takes the list's initial focus when typed before the list rendered). */
  readonly tabMenuPick = signal<number | null>(null);
  private typedDigits = '';
  private typedAt = 0;
  onTabMenuKey(e: KeyboardEvent): void {
    const items = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('[data-tab-menu-item]'),
    );
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (/^[0-9]$/.test(e.key)) {
      const now = Date.now();
      this.typedDigits = now - this.typedAt < 800 ? this.typedDigits + e.key : e.key;
      this.typedAt = now;
      // The menu is grouped; a digit still names the tab's number (12 = Deploy), not its place in the list. Typed digits
      // that name no tab start over from this key (1, 2, then 5 quickly is tab 5, not "125").
      const named = (d: string) =>
        this.tabGroups.some((g) => g.items.some((t) => t.n === Number(d)));
      if (!named(this.typedDigits) && this.typedDigits.length > 1) this.typedDigits = e.key;
      if (named(this.typedDigits)) {
        const n = Number(this.typedDigits);
        // Typed before the list has rendered: it opens focused on that tab instead (its initial focus).
        this.tabMenuPick.set(n);
        const at2 = items.findIndex((it) => it.dataset['tabN'] === String(n));
        if (at2 >= 0) next = at2;
        else e.preventDefault();
      }
    }
    if (next == null) return;
    e.preventDefault();
    items[next]?.focus();
  }

  compareDraftWithRun(run: ResearchStudyRun): void {
    this.diffFrom.set(`rev:${run.researchStudyRevisionId}`);
    this.diffTo.set('draft');
    this.onTab('history');
  }

  // ── Results ──────────────────────────────────────────────────────────────

  selectRun(runId: number, trialId: number | null = null): void {
    this.lastRunRequest = { runId, trialId };
    if (this.selectedRun()?.id !== runId) this.runState.set(LOADING);
    this.api.run(runId).subscribe({
      next: (r) => this.onRun(r, runId, trialId),
      error: (e: unknown) => {
        if (this.lastRunRequest?.runId === runId)
          this.runState.set(failureState(e, `Run #${runId} could not be read.`));
      },
    });
  }

  /** Retry the last run-detail read that failed. */
  retryRun(): void {
    const last = this.lastRunRequest;
    if (last) this.selectRun(last.runId, last.trialId);
  }

  private onRun(r: ResponseData<ResearchStudyRun>, runId: number, trialId: number | null): void {
    if (this.lastRunRequest?.runId !== runId) return;
    const state = envelopeState(r, `Run #${runId} could not be read.`, () => false);
    const run = r?.data;
    if (state.status !== 'ready' || !run) {
      // A successful answer without a run is a failure here (the list named it): never a silent no-op.
      this.runState.set(
        state.status === 'empty'
          ? { status: 'notFound', data: null, message: `Run #${runId} was not returned.` }
          : state,
      );
      return;
    }
    this.runState.set(IDLE);
    this.selectedRun.set(run);
    if (this.tab() === 'results') this.writeQuery({ run: run.id });
    this.runDetails.update((m) => ({ ...m, [run.id]: run }));
    this.loadRunSymbols(run.researchStudyRevisionId);
    const wanted = trialId != null ? run.trials.find((t) => t.id === trialId) : null;
    const first = wanted ?? run.trials[0];
    if (first && (wanted || !run.trials.some((t) => t.id === this.selectedTrialId())))
      this.selectTrial(first);
    this.api
      .runEvents(runId)
      .subscribe((ev) => this.runEventsOf.set({ runId, events: ev.data?.events ?? [] }));
  }

  readonly selectedRunAttempts = computed(() => {
    const e = this.runEventsOf();
    return e && e.runId === this.selectedRun()?.id ? runAttempts(e.events) : [];
  });
  readonly selectedRunEvents = computed(() => {
    const e = this.runEventsOf();
    return e && e.runId === this.selectedRun()?.id ? e.events : [];
  });

  selectTrial(t: ResearchStudyTrial): void {
    // Another model: only the open sub-tab mounts again (a hidden one would read its examples for nothing).
    if (t.id !== this.selectedTrialId()) this.trialVisited.set(new Set([this.trialView()]));
    this.selectedTrialId.set(t.id);
    if (this.tab() === 'results')
      this.writeQuery({ run: this.selectedRun()?.id ?? null, trial: t.id });
    this.replay.set(t.metrics?.replay ?? null);
    if (t.metrics) this.threshold.set(t.metrics.replay.threshold);
    this.loadPredictions(t);
  }

  private loadPredictions(t: ResearchStudyTrial, skip = 0): void {
    if (skip === 0) this.predictions.set(null);
    this.predictionsLoading.set(true);
    this.api.predictions(t.id, null, { skip, take: 5000 }).subscribe({
      next: (r) => {
        this.predictionsLoading.set(false);
        if (!r.data || this.selectedTrialId() !== t.id) return;
        const prev = skip > 0 ? (this.predictions()?.rows ?? []) : [];
        this.predictions.set({
          trialId: t.id,
          key: t.key,
          featureSet: t.featureSet,
          threshold: t.metrics?.replay.threshold ?? this.threshold(),
          rows: [...prev, ...r.data.rows],
          total: r.data.total,
        });
      },
      error: () => this.predictionsLoading.set(false),
    });
  }

  loadMorePredictions(): void {
    const t = this.selectedTrial();
    const p = this.predictions();
    if (t && p) this.loadPredictions(t, p.rows.length);
  }

  /** Metric → population, exclusions, numerator and denominator. */
  showTrialMetric(t: ResearchStudyTrial, metric: TrialMetric): void {
    const preds = this.predictions();
    const m = trialMetricPopulation(
      t,
      metric,
      preds && preds.trialId === t.id ? { rows: preds.rows, total: preds.total } : null,
    );
    if (m) this.metricPopulation.set({ metric: m, subject: t.key });
  }

  showReplayMetric(r: ReplayResult, policy: 'model' | 'takeAll', metric: ReplayMetric): void {
    this.metricPopulation.set({
      metric: replayMetricPopulation(r, policy, metric),
      subject: policy === 'model' ? `model ≥ ${r.threshold}` : 'take every opportunity',
    });
  }

  /** Replays the threshold over stored predictions — zero fits. */
  runReplay(): void {
    const t = this.selectedTrial();
    const thr = this.threshold();
    if (!t || !(thr > 0 && thr < 1)) return;
    this.replaying.set(true);
    this.api.replay(t.id, thr).subscribe({
      next: (r) => {
        this.replaying.set(false);
        if (r.data) {
          this.replay.set(r.data);
          const p = this.predictions();
          if (p && p.trialId === t.id) this.predictions.set({ ...p, threshold: thr });
        }
      },
      error: () => this.replaying.set(false),
    });
  }

  /** Threshold change written into the study document (an evaluation-stage edit: zero fits on the next run). */
  adoptThreshold(): void {
    const thr = this.threshold();
    if (!this.canEdit() || !(thr > 0 && thr < 1) || !this.model().visualAvailable) return;
    this.applyEdit(
      {
        ...this.snapshot(),
        studyJson: setJsonValue(this.studyJson(), ['evaluation', 'decisionThreshold'], thr),
      },
      'visual',
      `Decision threshold → ${thr}`,
    );
    this.banner.set({
      kind: 'info',
      text: `Decision threshold ${thr} written into the draft. A run of it re-uses every fit (evaluation stage only).`,
    });
  }

  foldWindows(folds: readonly { window: FoldWindow }[]): FoldWindow[] {
    return folds.map((f) => f.window);
  }

  progress(run: ResearchStudyRun): number {
    return run.progressTotal > 0 ? Math.round((100 * run.progressDone) / run.progressTotal) : 0;
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (document.hidden) return;
      this.api.runs(this.id()).subscribe((r) => {
        const runs = r.data ?? [];
        this.runs.set(runs);
        const sel = this.selectedRun();
        if (sel) {
          const fresh = runs.find((x) => x.id === sel.id);
          if (fresh && (fresh.status !== sel.status || fresh.progressDone !== sel.progressDone))
            this.selectRun(sel.id, this.selectedTrialId());
        }
        this.refreshComparisonRuns();
        if (!runs.some((x) => !isTerminal(x.status))) {
          this.stopPolling();
          this.loadLedger();
        }
      });
    }, 3000);
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  // ── Pins (baseline run, baseline trial) ────────────────────────────────────

  private readPins(): void {
    try {
      const raw = appStorage.getItem(pinKey(this.id()));
      if (raw) this.pins.set({ runId: null, trialId: null, ...(JSON.parse(raw) as object) });
    } catch {
      /* no pins */
    }
  }

  pinRun(runId: number | null): void {
    this.pins.update((p) => ({ ...p, runId }));
    appStorage.setItem(pinKey(this.id()), JSON.stringify(this.pins()));
  }

  pinTrial(trialId: number | null): void {
    this.pins.update((p) => ({ ...p, trialId }));
    appStorage.setItem(pinKey(this.id()), JSON.stringify(this.pins()));
  }

  compareTrials(req: { controlId: number; candidateId: number }): void {
    this.compareRequest.set({ ...req });
    this.onTab('compare');
  }

  /**
   * Follow-up (2026-12-23): two finished runs side by side on the Compare tab, the pair kept in `?runA=&runB=`. The
   * query is read when the tab opens; the component seeds itself from it once.
   */
  readonly runPairQuery = signal<{ a: number | null; b: number | null }>({ a: null, b: null });

  onRunPair(p: { a: number | null; b: number | null }): void {
    this.runPairQuery.set(p);
    if (this.tab() === 'compare') this.writeQuery({ runA: p.a, runB: p.b });
  }

  /**
   * Gaps round 2: the data-source grid's sort, kept in `?dsSort=&dsDir=&dsTf=` while the Data tab is open (the grid seeds
   * itself from it once; leaving the tab removes it, like Compare's pair).
   */
  readonly sourceSortQuery = signal<DataSourceSort | null>(null);

  onSourceSort(s: DataSourceSort): void {
    this.sourceSortQuery.set(s);
    if (this.tab() === 'data') this.writeQuery(sourceSortParams(s));
  }

  /** From a run's detail: Compare with this run as A (B = the newest other finished run, chosen by the component). */
  compareRunWith(runId: number): void {
    const other = this.runs().find(
      (r) => r.id !== runId && (r.status === 'Completed' || r.status === 'Cancelled'),
    );
    this.runPairQuery.set({ a: runId, b: other?.id ?? null });
    this.onTab('compare');
    this.writeQuery({ runA: runId, runB: other?.id ?? null });
  }

  compareWithBaseline(t: ResearchStudyTrial): void {
    const base = this.pins().trialId;
    if (base && base !== t.id) this.compareTrials({ controlId: base, candidateId: t.id });
    else this.onTab('compare');
  }

  // ── Final evaluation ─────────────────────────────────────────────────────

  readonly sourceTrials = signal<{
    runId: number;
    keys: string[];
    /** Each candidate's development figures, so the choice is made with its skill in view. */
    rows?: { id: number; key: string; skill: number | null; testRows: number; learner: string }[];
  } | null>(null);
  readonly candidateRows = computed(() => {
    const run = this.sourceRun();
    const loaded = this.sourceTrials();
    return run && loaded?.runId === run.id
      ? (loaded.rows ??
          loaded.keys.map((key, i) => ({ id: -i - 1, key, skill: null, testRows: 0, learner: '' })))
      : [];
  });
  readonly candidateKeys = computed(() => {
    const run = this.sourceRun();
    const loaded = this.sourceTrials();
    return run && loaded?.runId === run.id ? loaded.keys : [];
  });

  /** Re-review B2: the family's holdout reservations, with their own loading and error states. */
  loadHoldouts(): void {
    if (!this.holdouts().length) this.holdoutsState.set('loading');
    this.api.holdouts(this.id()).subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.holdouts.set(r.data);
          this.holdoutsState.set('ready');
          this.holdoutsError.set(null);
        } else {
          this.holdoutsState.set('error');
          this.holdoutsError.set(r.message || null);
        }
      },
      error: (e: unknown) => {
        this.holdoutsState.set('error');
        this.holdoutsError.set(
          errorText(e, 'The study family’s holdout reservations could not be read.'),
        );
      },
    });
  }

  /** The frozen document of the final evaluation's revision (for its holdout window). */
  private loadFinalRevision(): void {
    const run = this.sourceRun();
    if (!run) return;
    const revId = run.researchStudyRevisionId;
    if (this.revisionContent()[revId] || this.revisionsLoading.has(revId)) return;
    this.revisionsLoading.add(revId);
    this.revisionErrors.update((m) => {
      const next = { ...m };
      delete next[revId];
      return next;
    });
    this.api.revision(revId).subscribe({
      next: (rv) => {
        this.revisionsLoading.delete(revId);
        if (rv.data)
          this.revisionContent.update((m) => ({
            ...m,
            [rv.data!.id]: {
              studyJson: rv.data!.studyJson,
              featureSource: rv.data!.featureSource,
              stages: rv.data!.stages,
            },
          }));
        else
          this.revisionErrors.update((m) => ({
            ...m,
            [revId]: rv.message || 'The revision could not be read.',
          }));
      },
      error: (e: unknown) => {
        this.revisionsLoading.delete(revId);
        this.revisionErrors.update((m) => ({
          ...m,
          [revId]: errorText(e, 'The revision could not be read.'),
        }));
      },
    });
  }

  /**
   * Re-review B2: whether the selected revision's holdout can still be spent. A reservation of the study family that
   * overlaps its window (any status) means spent / being spent: shown, with no evaluate action.
   */
  readonly finalState = computed(() => {
    const run = this.sourceRun();
    if (!run) return null;
    const revId = run.researchStudyRevisionId;
    const content = this.revisionContent()[revId];
    const err = this.revisionErrors()[revId];
    return finalEvaluationState({
      revisionJson: content ? content.studyJson : err ? null : undefined,
      revisionError: err ?? null,
      holdouts: this.holdouts(),
      holdoutsState: this.holdoutsState(),
      holdoutsError: this.holdoutsError(),
    });
  });
  readonly noWindowText = NO_WINDOW_TEXT;
  reservationOrigin(h: ResearchHoldout): string {
    return reservationOrigin(h, this.id());
  }

  retryFinalState(): void {
    this.loadFinalRevision();
    this.loadHoldouts();
  }

  /** Opens a reservation's final run: in this page, or in the study that reserved it. */
  openHoldoutRun(h: ResearchHoldout): void {
    if (!h.runId) return;
    if (h.studyId === this.id()) {
      this.onTab('results');
      this.selectRun(h.runId);
    } else
      void this.router.navigate(['/research-studio', h.studyId], {
        queryParams: { tab: 'results', run: h.runId },
      });
  }

  /** The source run whose candidates are being read (one request at a time). */
  private sourceTrialsLoading: number | null = null;

  loadSourceRunTrials(): void {
    const run = this.sourceRun();
    if (!run) return;
    this.loadFinalRevision();
    if (this.sourceTrialsLoading === run.id) return;
    this.sourceTrialsLoading = run.id;
    this.api.run(run.id).subscribe({
      next: (r) => {
        this.sourceTrialsLoading = null;
        if (!r.data) return;
        const keys = r.data.trials.map((t) => t.key);
        this.sourceTrials.set({
          runId: r.data.id,
          keys,
          rows: r.data.trials.map((t) => ({
            id: t.id,
            key: t.key,
            skill: t.metrics?.pooled?.brierSkill ?? null,
            testRows: t.testRows,
            learner: t.learnerType,
          })),
        });
        if (!keys.includes(this.finalCandidate())) this.finalCandidate.set(keys[0] ?? '');
      },
      error: () => (this.sourceTrialsLoading = null),
    });
  }

  /** Opens the typed confirmation (SPEND) for the irreversible spend; its confirm is `spendHoldout`. */
  askSpendHoldout(): void {
    const run = this.sourceRun();
    const key = this.finalCandidate();
    const fs = this.finalState();
    if (!run || !key || fs?.kind !== 'open' || !this.canEvaluate()) return;
    this.ask(
      spendHoldoutConfirm(
        key,
        {
          symbol: fs.window.symbol,
          timeframe: fs.window.timeframe,
          from: utcStamp(fs.window.fromUtc, false),
          to: utcStamp(fs.window.toExclusiveUtc, false),
        },
        run.id,
      ),
      () => {
        this.spendAcknowledged.set(true);
        this.spendHoldout();
      },
    );
  }

  /** Second step of a two-step, irreversible action: spends the holdout for the study family. */
  spendHoldout(): void {
    const run = this.sourceRun();
    const key = this.finalCandidate();
    if (!run || !key || !this.spendAcknowledged()) return;
    // Re-review B2: never spend a window the family already spent (or is spending) — the engine would refuse it.
    if (this.finalState()?.kind !== 'open') return;
    const [featureSet, learnerId] = key.split('/');
    this.api
      .reserveHoldout(this.id(), {
        revisionId: run.researchStudyRevisionId,
        featureSet,
        learnerId,
        confirmSpend: true,
      })
      .subscribe({
        next: (r) => {
          this.confirmingSpend.set(false);
          this.spendAcknowledged.set(false);
          // The engine's words as returned — incl. a shared-window refusal ending "Another study's claim on this window
          // committed first." (roadmap S2: simultaneous claims; exactly one wins).
          this.banner.set(holdoutAnswer(r));
          if (r.status) this.loadRuns(true);
          else this.loadHoldouts();
        },
        error: (e: unknown) =>
          this.banner.set({ kind: 'error', text: errorText(e, 'The holdout was not reserved.') }),
      });
  }

  // ── History ──────────────────────────────────────────────────────────────

  /** Fork (and archive) need studio.edit on a study this person may write (a read-only share never forks). */
  readonly canFork = computed(() => this.gate('fork'));
  readonly forkDialog = signal<(ForkRequest & { name: string }) | null>(null);
  readonly forkBusy = signal(false);
  readonly forkError = signal<string | null>(null);
  readonly forkText = computed(() => {
    const f = this.forkDialog();
    const s = this.study();
    if (!f || !s) return null;
    return forkCopy(f, {
      studyId: s.id,
      draftVersion: this.draftVersion(),
      dirty: this.dirty(),
      private: s.visibility === 'Private',
    });
  });

  /** Opens the fork question: what is copied (the saved draft or one frozen revision), with an editable name. */
  fork(revisionId: number | null): void {
    const s = this.study();
    if (!s || !this.canFork()) return;
    const rev = revisionId == null ? null : (s.revisions.find((r) => r.id === revisionId) ?? null);
    this.forkError.set(null);
    this.forkDialog.set({
      revisionId,
      revisionNumber: rev?.revisionNumber ?? null,
      revisionNote: rev?.note ?? null,
      name: forkDefaultName(s.name),
    });
  }

  setForkName(name: string): void {
    const f = this.forkDialog();
    if (f) this.forkDialog.set({ ...f, name });
  }

  cancelFork(): void {
    if (this.forkBusy()) return;
    this.forkDialog.set(null);
    this.forkError.set(null);
  }

  /** `saveFirst`: the unsaved edits are saved, then the (now saved) draft is forked. */
  confirmFork(saveFirst = false): void {
    const f = this.forkDialog();
    if (!f || this.forkBusy()) return;
    this.forkError.set(null);
    if (saveFirst) {
      this.forkBusy.set(true);
      this.save(
        () => {
          this.forkBusy.set(false);
          this.doFork(f);
        },
        (msg) => {
          this.forkBusy.set(false);
          this.forkError.set(msg);
        },
      );
      return;
    }
    this.doFork(f);
  }

  private doFork(f: ForkRequest & { name: string }): void {
    this.forkBusy.set(true);
    this.api.fork(this.id(), f.revisionId, f.name.trim() || null).subscribe({
      next: (r) => {
        this.forkBusy.set(false);
        if (r.status && r.data) {
          this.forkDialog.set(null);
          // A fresh editor opens for the fork (the `:id` route remounts on a new id).
          void this.router.navigate(['/research-studio', r.data]);
        } else this.forkError.set(r.message ?? 'The study was not forked.');
      },
      error: (e: unknown) => {
        this.forkBusy.set(false);
        this.forkError.set(errorText(e, 'The study was not forked.'));
      },
    });
  }

  /** Archive / restore — asks first (review 2026-12-16). */
  setArchived(archived: boolean): void {
    const s = this.study();
    if (!s || !this.canFork()) return;
    this.ask(archiveConfirm(s, archived), () => this.doSetArchived(archived));
  }

  private doSetArchived(archived: boolean): void {
    this.api.setArchived(this.id(), archived).subscribe({
      next: (r) => {
        this.banner.set({
          kind: r.status ? 'info' : 'error',
          text:
            r.message ||
            (r.status
              ? archived
                ? 'Study archived.'
                : 'Study restored.'
              : 'The study was not changed.'),
        });
        this.loadStudy();
      },
      error: (e: unknown) =>
        this.banner.set({ kind: 'error', text: errorText(e, 'The study was not changed.') }),
    });
  }

  /** Copies a frozen revision into the editor; it becomes a normal (unsaved, undoable) draft edit. */
  loadRevisionIntoDraft(revisionId: number): void {
    this.api.revision(revisionId).subscribe((r) => {
      if (!r.data) {
        this.banner.set({ kind: 'error', text: r.message ?? 'The revision could not be loaded.' });
        return;
      }
      this.applyEdit(
        {
          ...this.snapshot(),
          studyJson: prettyJson(r.data.studyJson),
          featureSource: r.data.featureSource,
        },
        'revision',
        `Load revision ${r.data.revisionNumber}`,
      );
      this.onTab('study');
      this.banner.set({
        kind: 'info',
        text: `Revision ${r.data.revisionNumber} loaded into the draft. Save to keep it (undo to go back).`,
      });
    });
  }

  // ── History: revisions on the kit timeline (follow-up 2026-12-23) ──────────

  readonly historyViews: readonly RkSegment[] = [
    { value: 'timeline', label: 'Timeline', testId: 'rs-rev-view-timeline' },
    { value: 'table', label: 'Table', testId: 'rs-rev-view-table' },
  ];
  readonly historyView = signal<'timeline' | 'table'>('timeline');
  /** The revision the timeline's actions act on (default: the newest). */
  readonly historyRevId = signal<number | null>(null);
  readonly historyRev = computed(() => {
    const revs = this.study()?.revisions ?? [];
    return revs.find((r) => r.id === this.historyRevId()) ?? revs[0] ?? null;
  });
  /**
   * `?revision={revisionId}` (the release/gaps deep link, SMX UX gaps 2026-12-23): once the study's revisions are read,
   * History opens on its Table view (where release/gaps marks the linked row) with that revision chosen in the
   * timeline's action row. An id the study does not have is ignored (never an error, never a guess).
   */
  readonly revisionLinkQuery = signal<string | null>(null);
  /** The link already followed (later query changes that keep it do not re-open the table). */
  private followedRevisionLink: string | null = null;
  private readonly applyRevisionLink = effect(() => {
    const v = this.revisionLinkQuery();
    const revs = this.study()?.revisions;
    untracked(() => {
      const id = revisionLinkOf(v, revs);
      if (id === null) return;
      this.historyRevId.set(id);
      this.historyView.set('table');
      this.followedRevisionLink = v;
      this.revisionLinkQuery.set(null);
    });
  });

  readonly revisionItems = computed<RkTimelineItem[]>(() => {
    const s = this.study();
    return s ? revisionTimeline(s, this.runs(), this.draftVersion(), this.dirty()) : [];
  });

  diffRevision(revisionId: number): void {
    this.diffFrom.set(`rev:${revisionId}`);
    this.diffTo.set('draft');
  }

  // ── Releases (S7) ────────────────────────────────────────────────────────

  readonly canRelease = computed(() => this.gate('release'));
  readonly releases = signal<ResearchRelease[]>([]);
  /** The releases list read: loading / empty / failure distinct (a failure no longer reads "Loading…" forever). */
  readonly releasesState = signal<PanelState<unknown>>(LOADING);
  /** The releases list has answered (ready or empty): the header's count is known (never 0 while unread / failed). */
  readonly releasesLoaded = computed(() => {
    const st = this.releasesState().status;
    return st === 'ready' || st === 'empty';
  });
  readonly selectedReleaseId = signal<number | null>(null);
  readonly selectedRelease = computed(
    () => this.releases().find((r) => r.id === this.selectedReleaseId()) ?? null,
  );
  readonly releaseScores = signal<ResearchModelScore[]>([]);
  readonly releaseScoresState = signal<PanelState<unknown>>(IDLE);
  readonly releaseBusy = signal(false);
  /** The engine's refusal of the last release action, shown beside the release (not only as the page banner). */
  readonly releaseRefusal = signal<{ releaseId: number; action: string; text: string } | null>(
    null,
  );

  /** The gate of an action, read from the release DTO before anything is sent (`releaseGate`). */
  releaseGateOf(r: ResearchRelease, action: ReleaseAction): ReleaseGate {
    return releaseGate(r, action);
  }

  releaseActionName(a: ReleaseAction): string {
    return RELEASE_ACTION_NAME[a];
  }
  readonly confirmAction = signal<{ releaseId: number; action: ReleaseAction } | null>(null);
  readonly releaseAck = signal(false);
  readonly releaseReason = signal('');
  readonly copiedReleaseId = signal<number | null>(null);
  private releasePollTimer: ReturnType<typeof setInterval> | null = null;

  readScore(s: ResearchModelScore) {
    return readScore(s);
  }

  stageOfRelease(status: string): EvidenceStage {
    return releaseStage(status);
  }
  releaseChipNeeded(status: string): boolean {
    return releaseStageChipNeeded(status);
  }
  /** The stage's description stays available on the status badge when the chip is not repeated. */
  stageDescription(status: string): string {
    return STAGE_INFO[releaseStage(status)].description;
  }

  loadReleases(): void {
    if (!this.releases().length) this.releasesState.set(LOADING);
    this.api.releases(this.id()).subscribe({
      next: (r) => {
        this.releasesState.set(envelopeState(r, 'The releases could not be read.'));
        if (!r || r.status === false) {
          this.stopReleasePolling();
          return;
        }
        const list = r.data ?? [];
        this.releases.set(list);
        const wanted = this.pendingReleaseId;
        if (wanted && list.some((x) => x.id === wanted)) {
          this.pendingReleaseId = null;
          this.selectRelease(wanted);
        } else if (!list.some((x) => x.id === this.selectedReleaseId()) && list.length)
          this.selectRelease(list[0].id);
        if (list.some((x) => x.status === 'Building')) this.startReleasePolling();
        else this.stopReleasePolling();
      },
      error: (e: unknown) => {
        this.releasesState.set(failureState(e, 'The releases could not be read.'));
        this.stopReleasePolling();
      },
    });
  }

  selectRelease(id: number): void {
    this.selectedReleaseId.set(id);
    if (this.tab() === 'releases') this.writeQuery({ release: id });
    this.releaseScores.set([]);
    this.releaseScoresState.set(LOADING);
    this.api.releaseScores(id, 0, 200).subscribe({
      next: (r) => {
        if (this.selectedReleaseId() !== id) return;
        this.releaseScoresState.set(envelopeState(r, 'The release’s scores could not be read.'));
        if (r && r.status !== false) this.releaseScores.set(r.data ?? []);
      },
      error: (e: unknown) => {
        if (this.selectedReleaseId() === id)
          this.releaseScoresState.set(failureState(e, 'The release’s scores could not be read.'));
      },
    });
  }

  retryReleaseScores(): void {
    const id = this.selectedReleaseId();
    if (id != null) this.selectRelease(id);
  }

  /** The holdout reservations list as a panel state (the final-evaluation gate reads `holdoutsState`). */
  readonly holdoutsPanel = computed<PanelState<unknown>>(() => {
    const st = this.holdoutsState();
    if (st === 'loading') return LOADING;
    if (st === 'error')
      return {
        status: 'error',
        data: null,
        message:
          this.holdoutsError() || 'The study family’s holdout reservations could not be read.',
      };
    return this.holdouts().length
      ? { status: 'ready', data: null, message: null }
      : { status: 'empty', data: null, message: null };
  });

  private readonly revisionSymbols = signal<{ revisionId: number; symbols: string[] } | null>(null);
  readonly runSymbols = computed(() => {
    const run = this.selectedRun();
    const loaded = this.revisionSymbols();
    if (run && loaded?.revisionId === run.researchStudyRevisionId) return loaded.symbols;
    return studySymbols(this.studyJson());
  });
  readonly runIsPooled = computed(() => isPooledStudy(this.runSymbols()));
  readonly releasePick = signal<{ trialId: number; symbol: string } | null>(null);

  private loadRunSymbols(revisionId: number): void {
    if (this.revisionSymbols()?.revisionId === revisionId) return;
    this.api.revision(revisionId).subscribe((r) => {
      if (r.data) this.revisionSymbols.set({ revisionId, symbols: studySymbols(r.data.studyJson) });
    });
  }

  startRelease(t: ResearchStudyTrial, event?: Event): void {
    event?.stopPropagation();
    if (!this.canRelease() || !isReleasableTrial(t)) return;
    if (this.runIsPooled()) {
      this.releasePick.set({ trialId: t.id, symbol: this.runSymbols()[0] });
      return;
    }
    this.confirmCreateRelease(t, null);
  }

  /** "Release this trial" queues a refit: asks first (review 2026-12-16). */
  confirmCreateRelease(t: ResearchStudyTrial, symbol: string | null, event?: Event): void {
    event?.stopPropagation();
    if (!this.canRelease() || !isReleasableTrial(t)) return;
    this.ask(releaseTrialConfirm(t, symbol), () => this.createRelease(t, symbol));
  }

  setReleaseSymbol(symbol: string): void {
    const p = this.releasePick();
    if (p) this.releasePick.set({ ...p, symbol });
  }

  createRelease(t: ResearchStudyTrial, symbol: string | null = null, event?: Event): void {
    event?.stopPropagation();
    if (!this.canRelease() || !isReleasableTrial(t)) return;
    this.releasePick.set(null);
    this.api.createRelease(t.id, symbol).subscribe({
      next: (r) => {
        if (r.status && r.data) {
          this.selectedReleaseId.set(r.data);
          this.onTab('releases');
        }
        this.banner.set({
          kind: r.status ? 'info' : 'error',
          text: r.message ?? (r.status ? 'Release queued.' : 'The release was not created.'),
        });
      },
      error: (e: unknown) =>
        this.banner.set({
          kind: 'error',
          text: e instanceof Error ? e.message : 'The release was not created.',
        }),
    });
  }

  startReleaseAction(r: ResearchRelease, action: ReleaseAction): void {
    if (!this.canRelease() || releaseGate(r, action).blocked) return;
    this.releaseRefusal.set(null);
    // Every transition asks first, Shadow and Paper included (review 2026-12-16: "Start shadow" fired on one click).
    this.releaseAck.set(false);
    this.releaseReason.set('');
    this.confirmAction.set({ releaseId: r.id, action });
    // Console UX redesign: one dialog for every transition — Withdraw needs the typed word and a reason, Release the
    // acknowledgement and a reason (kit §10). The confirm re-checks the gate and sends the reason typed there.
    this.ask(releaseActionConfirm(r, action), ({ reason }) => {
      this.releaseReason.set(reason);
      if (action === 'Released') this.releaseAck.set(true);
      this.confirmReleaseAction(r);
    });
  }

  cancelReleaseAction(): void {
    this.confirmAction.set(null);
    this.releaseAck.set(false);
    this.releaseReason.set('');
    if (this.pendingConfirm()) this.pendingConfirm.set(null);
  }

  confirmReleaseAction(r: ResearchRelease): void {
    const c = this.confirmAction();
    if (!c || c.releaseId !== r.id || releaseGate(r, c.action).blocked) return;
    const reason = this.releaseReason().trim();
    if (c.action === 'Rollback') {
      if (!reason) return;
      this.rollback(r, reason);
    } else if (c.action === 'Released') {
      if (!this.releaseAck()) return;
      this.transition(r, 'Released', reason || null);
    } else if (c.action === 'Withdrawn') {
      if (!reason) return;
      this.transition(r, 'Withdrawn', reason);
    } else if (c.action === 'Shadow' || c.action === 'Paper') {
      this.transition(r, c.action, reason || null);
    }
  }

  private transition(
    r: ResearchRelease,
    target: 'Shadow' | 'Paper' | 'Released' | 'Withdrawn',
    reason: string | null = null,
  ): void {
    this.releaseBusy.set(true);
    this.api.transitionRelease(r.id, { target, expectedVersion: r.version, reason }).subscribe({
      next: (res) =>
        this.afterReleaseWrite(
          res.status,
          res.message,
          `Release #${r.id} is now ${target}.`,
          r.id,
          RELEASE_ACTION_NAME[target],
        ),
      error: (e: unknown) =>
        this.afterReleaseWrite(
          false,
          e instanceof Error ? e.message : null,
          '',
          r.id,
          RELEASE_ACTION_NAME[target],
        ),
    });
  }

  private rollback(r: ResearchRelease, reason: string): void {
    this.releaseBusy.set(true);
    this.api.rollbackRelease(r.id, { reason }).subscribe({
      next: (res) =>
        this.afterReleaseWrite(
          res.status,
          res.message,
          `Release #${r.id} rolled back.`,
          r.id,
          RELEASE_ACTION_NAME.Rollback,
        ),
      error: (e: unknown) =>
        this.afterReleaseWrite(
          false,
          e instanceof Error ? e.message : null,
          '',
          r.id,
          RELEASE_ACTION_NAME.Rollback,
        ),
    });
  }

  private afterReleaseWrite(
    ok: boolean,
    message: string | null | undefined,
    fallback: string,
    releaseId: number,
    action: string,
  ): void {
    this.releaseBusy.set(false);
    if (ok) {
      this.cancelReleaseAction();
      this.releaseRefusal.set(null);
      this.banner.set({ kind: 'info', text: message || fallback });
    } else {
      // A refusal is shown where the action was taken, in the engine's words (the gate it hit, the numbers).
      this.releaseRefusal.set({
        releaseId,
        action,
        text: message || `Release #${releaseId} was not changed.`,
      });
    }
    this.loadReleases();
    if (this.selectedReleaseId() === releaseId) this.selectRelease(releaseId);
  }

  copyPineUsage(r: ResearchRelease): void {
    void navigator.clipboard?.writeText(r.pineUsage).then(
      () => {
        this.copiedReleaseId.set(r.id);
        setTimeout(() => {
          if (this.copiedReleaseId() === r.id) this.copiedReleaseId.set(null);
        }, 1500);
      },
      () => this.copyFailedId.set(r.id),
    );
  }
  /** The release whose alias could not be copied (the browser refused the clipboard): say so, never fail silently. */
  readonly copyFailedId = signal<number | null>(null);
  /** A copied hash's key (the revision whose hash was copied), for the "copied" word. */
  readonly copiedKey = signal<string | null>(null);
  copyText(text: string, key: string): void {
    void navigator.clipboard?.writeText(text).then(
      () => {
        this.copiedKey.set(key);
        setTimeout(() => {
          if (this.copiedKey() === key) this.copiedKey.set(null);
        }, 1500);
      },
      () =>
        this.banner.set({
          kind: 'error',
          text: 'The browser refused the clipboard: select the hash and copy it.',
        }),
    );
  }
  /** The run a release's trial came from (from the trial ledger or a run already read), null when not known yet. */
  releaseRunId(r: ResearchRelease): number | null {
    const t = this.ledger().find((x) => x.id === r.trialId);
    if (t) return t.researchStudyRunId;
    for (const run of Object.values(this.runDetails()))
      if (run.trials.some((x) => x.id === r.trialId)) return run.id;
    return null;
  }

  private startReleasePolling(): void {
    if (this.releasePollTimer) return;
    this.releasePollTimer = setInterval(() => {
      if (document.hidden) return;
      this.loadReleases();
    }, 3000);
  }

  private stopReleasePolling(): void {
    if (this.releasePollTimer) clearInterval(this.releasePollTimer);
    this.releasePollTimer = null;
  }

  // ── Notebook (S9) ────────────────────────────────────────────────────────

  readonly canNotebook = computed(() => this.gate('notebook'));
  readonly notebookBusy = signal(false);
  readonly issuedNotebook = signal<RequestedNotebook | null>(null);
  /** Bumped after a session started, so the Notebooks tab reads its list again (follow-up 2026-12-23). */
  readonly notebookTick = signal(0);

  /** Starting a notebook session costs quota: asks first (review 2026-12-16). */
  openInNotebook(): void {
    const s = this.study();
    if (!s || !this.canNotebook() || this.notebookBusy()) return;
    this.ask(notebookConfirm(s), () => this.startNotebook());
  }

  private startNotebook(): void {
    if (!this.canNotebook() || this.notebookBusy()) return;
    this.notebookBusy.set(true);
    this.api.requestNotebook({ studyId: this.id() }).subscribe({
      next: (r) => {
        this.notebookBusy.set(false);
        if (r.status && r.data) {
          this.issuedNotebook.set(r.data);
          this.notebookTick.update((n) => n + 1);
          this.banner.set({ kind: 'info', text: r.message ?? 'Notebook requested.' });
        } else {
          const msg = r.message ?? 'The notebook was not started.';
          this.banner.set({ kind: isNotebooksDisabled(msg) ? 'info' : 'error', text: msg });
        }
      },
      error: (e: unknown) => {
        this.notebookBusy.set(false);
        const msg = errorText(e, 'The notebook was not started.');
        this.banner.set({ kind: isNotebooksDisabled(msg) ? 'info' : 'error', text: msg });
      },
    });
  }

  useTemplate(): void {
    const c = this.caps();
    if (!c) return;
    this.applyEdit(
      {
        ...this.snapshot(),
        studyJson: c.templateStudyJson,
        featureSource: c.templateFeatureSource,
      },
      'template',
      'Reset to the worked example',
    );
  }
}
