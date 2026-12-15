import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, debounceTime } from 'rxjs';
import type { EChartsOption } from 'echarts';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { LscCanDirective } from '@core/auth/can.directive';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { ChartCardComponent } from '@shared/components/chart-card/chart-card.component';
import { TabsComponent, type TabItem } from '@shared/components/ui/tabs/tabs.component';
import { PineEditorComponent } from '@features/scripting/components/pine-editor/pine-editor.component';
import { errorText } from '@features/iam/iam.logic';

import { ResearchStudioApiService } from '../../research-studio-api.service';
import { NotebookTokenComponent } from '../../components/notebook-token/notebook-token.component';
import {
  calibrationChartOptions,
  comparisonVerdict,
  coverageText,
  documentDiagnostics,
  errorCount,
  eventHorizonRow,
  eventStudyHeading,
  fmt,
  isNotebooksDisabled,
  isPooledStudy,
  isEnsembleTrial,
  isNegativeControl,
  isReleasableTrial,
  isTerminal,
  newIdempotencyKey,
  outcomeRows,
  pct,
  phaseText,
  pineDiagnostics,
  previewChartOptions,
  releaseActions,
  replaySentences,
  signed,
  studySymbols,
  type ReleaseAction,
} from '../../research-studio.logic';
import type {
  RequestedNotebook,
  ReplayResult,
  ResearchHoldout,
  ResearchModelScore,
  ResearchRelease,
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
  StudyPreview,
  StudyValidation,
} from '../../research-studio.types';

type Tab = 'features' | 'study' | 'results' | 'final' | 'releases' | 'history';

function prettyJson(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

/**
 * One study: edit the Pine feature program and the study document, preview features and the target
 * on development data, freeze a revision, run it privately and compare candidates on identical rows.
 * A draft edit never overwrites a newer one (edit token); a queued run always executes the frozen
 * revision it was submitted with.
 */
@Component({
  selector: 'app-study-editor-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    DatePipe,
    KeyValuePipe,
    PageHeaderComponent,
    ChartCardComponent,
    TabsComponent,
    PineEditorComponent,
    LscCanDirective,
    NotebookTokenComponent,
  ],
  templateUrl: './study-editor-page.component.html',
  styleUrl: './study-editor-page.component.scss',
})
export class StudyEditorPageComponent implements OnInit {
  private readonly api = inject(ResearchStudioApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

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
  readonly paramText = (p: { name: string; default: number; min: number; max: number }) =>
    `${p.name} ${p.default} [${p.min}–${p.max}]`;

  readonly id = signal(0);
  readonly study = signal<ResearchStudyDetail | null>(null);
  readonly caps = signal<StudioCapabilities | null>(null);
  readonly loadError = signal<string | null>(null);

  readonly source = signal('');
  readonly studyJson = signal('');
  readonly name = signal('');
  readonly draftVersion = signal(0);
  readonly dirty = signal(false);
  readonly saving = signal(false);
  readonly banner = signal<{ kind: 'error' | 'info'; text: string } | null>(null);

  readonly validation = signal<StudyValidation | null>(null);
  readonly validating = signal(false);
  readonly preview = signal<StudyPreview | null>(null);
  readonly previewing = signal(false);
  readonly previewFeatures = signal<string[]>([]);

  readonly runs = signal<ResearchStudyRun[]>([]);
  readonly selectedRun = signal<ResearchStudyRun | null>(null);
  readonly selectedTrialId = signal<number | null>(null);
  readonly threshold = signal(0.6);
  readonly replay = signal<ReplayResult | null>(null);
  readonly replaying = signal(false);
  readonly ledger = signal<ResearchStudyTrial[]>([]);
  readonly holdouts = signal<ResearchHoldout[]>([]);
  /** The completed development run the final candidate is chosen from (latest one). */
  readonly sourceRun = computed(
    () => this.runs().find((r) => r.kind === 'Development' && r.status === 'Completed') ?? null,
  );
  readonly finalCandidate = signal<string>('');
  readonly confirmingSpend = signal(false);
  readonly spendAcknowledged = signal(false);
  readonly canEvaluate = computed(() => this.auth.hasPermission('studio.evaluate') && !this.study()?.isArchived);
  readonly canExport = computed(() => this.auth.hasPermission('studio.export'));

  readonly tab = signal<Tab>('features');

  onTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'final') {
      this.loadSourceRunTrials();
      this.api.holdouts(this.id()).subscribe((r) => this.holdouts.set(r.data ?? []));
    }
    if (t === 'releases') this.loadReleases();
  }
  readonly tabs: TabItem[] = [
    { label: 'Features', value: 'features' },
    { label: 'Study', value: 'study' },
    { label: 'Runs & results', value: 'results' },
    { label: 'Final evaluation', value: 'final' },
    { label: 'Releases', value: 'releases' },
    { label: 'History', value: 'history' },
  ];

  readonly canEdit = computed(() => this.auth.hasPermission('studio.edit') && !this.study()?.isArchived);
  readonly canRun = computed(() => this.auth.hasPermission('studio.run'));
  readonly pineDiags = computed(() => pineDiagnostics(this.validation()?.diagnostics ?? []));
  readonly docDiags = computed(() => documentDiagnostics(this.validation()?.diagnostics ?? []));
  readonly errors = computed(() => errorCount(this.validation()?.diagnostics ?? []));
  readonly latestRevision = computed(() => this.study()?.revisions[0] ?? null);
  readonly previewOptions = computed<EChartsOption | null>(() => {
    const p = this.preview();
    return p && p.times.length ? previewChartOptions(p, this.previewFeatures()) : null;
  });
  readonly selectedTrial = computed(() => {
    const id = this.selectedTrialId();
    return this.selectedRun()?.trials.find((t) => t.id === id) ?? null;
  });
  readonly calibrationOptions = computed<EChartsOption | null>(() => {
    const t = this.selectedTrial();
    return t?.metrics ? calibrationChartOptions(t.metrics.calibration, t.key) : null;
  });
  readonly activeRun = computed(() => this.runs().find((r) => !isTerminal(r.status)) ?? null);

  private readonly edits = new Subject<void>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private validateSub: Subscription | null = null;

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.id.set(id);
    this.api.capabilities().subscribe((r) => this.caps.set(r.data));
    this.loadStudy();
    this.loadRuns();
    this.edits.pipe(debounceTime(600)).subscribe(() => this.validate());
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
      this.stopReleasePolling();
      this.edits.complete();
      this.validateSub?.unsubscribe();
    });
  }

  // ── Loading ──────────────────────────────────────────────────────────────

  loadStudy(): void {
    this.api.get(this.id()).subscribe({
      next: (r) => {
        if (!r.status || !r.data) {
          this.loadError.set(r.message ?? 'Study not found.');
          return;
        }
        const s = r.data;
        this.study.set(s);
        this.source.set(s.draftFeatureSource);
        this.studyJson.set(s.draftStudyJson);
        this.name.set(s.name);
        this.draftVersion.set(s.draftVersion);
        this.dirty.set(false);
        this.validate();
      },
      error: (e: unknown) => this.loadError.set(e instanceof Error ? e.message : 'The study could not be loaded.'),
    });
  }

  loadRuns(selectLatest = false): void {
    this.api.runs(this.id()).subscribe((r) => {
      const runs = r.data ?? [];
      this.runs.set(runs);
      if ((selectLatest || !this.selectedRun()) && runs.length) this.selectRun(runs[0].id);
      if (runs.some((x) => !isTerminal(x.status))) this.startPolling();
    });
    this.api.trials(this.id()).subscribe((r) => this.ledger.set(r.data ?? []));
    this.api.holdouts(this.id()).subscribe((r) => this.holdouts.set(r.data ?? []));
  }

  // ── Editing ──────────────────────────────────────────────────────────────

  onSource(v: string): void {
    this.source.set(v);
    this.markDirty();
  }

  onJson(v: string): void {
    this.studyJson.set(v);
    this.markDirty();
  }

  private markDirty(): void {
    this.dirty.set(true);
    this.edits.next();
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
            if (!this.previewFeatures().length) this.previewFeatures.set(r.data.featureOutputs.slice(0, 2));
          }
        },
        error: () => this.validating.set(false),
      });
  }

  save(then?: () => void): void {
    if (!this.canEdit()) return;
    this.saving.set(true);
    this.banner.set(null);
    this.api
      .saveDraft(this.id(), {
        draftVersion: this.draftVersion(),
        name: this.name(),
        studyJson: this.studyJson(),
        featureSource: this.source(),
      })
      .subscribe({
        next: (r) => {
          this.saving.set(false);
          if (r.status && r.data) {
            this.draftVersion.set(r.data);
            this.dirty.set(false);
            then?.();
          } else {
            this.banner.set({ kind: 'error', text: r.message ?? 'The draft was not saved.' });
          }
        },
        error: (e: unknown) => {
          this.saving.set(false);
          this.banner.set({ kind: 'error', text: e instanceof Error ? e.message : 'The draft was not saved.' });
        },
      });
  }

  runPreview(): void {
    this.previewing.set(true);
    this.api.preview(this.id(), this.studyJson(), this.source(), 2000).subscribe({
      next: (r) => {
        this.previewing.set(false);
        this.preview.set(r.data);
        if (r.data && !this.previewFeatures().length) this.previewFeatures.set(Object.keys(r.data.features).slice(0, 2));
      },
      error: () => this.previewing.set(false),
    });
  }

  toggleFeature(name: string): void {
    const cur = this.previewFeatures();
    this.previewFeatures.set(cur.includes(name) ? cur.filter((f) => f !== name) : [...cur, name]);
  }

  // ── Freeze and run ───────────────────────────────────────────────────────

  /** Saves if needed, freezes the draft as a revision, then (optionally) queues a run of it. */
  freezeAndRun(run: boolean): void {
    if (this.errors() > 0) {
      this.banner.set({ kind: 'error', text: 'Fix the errors before freezing a revision.' });
      return;
    }
    const proceed = () =>
      this.api.freeze(this.id(), this.draftVersion()).subscribe({
        next: (r) => {
          if (!r.status || !r.data) {
            this.banner.set({ kind: 'error', text: r.message ?? 'The revision was not frozen.' });
            return;
          }
          const revisionId = r.data;
          this.banner.set({ kind: 'info', text: r.message ?? 'Revision frozen.' });
          this.loadStudy();
          if (run) this.submitRun(revisionId);
        },
        error: (e: unknown) => this.banner.set({ kind: 'error', text: e instanceof Error ? e.message : 'The revision was not frozen.' }),
      });
    if (this.dirty()) this.save(proceed);
    else proceed();
  }

  private submitRun(revisionId: number): void {
    this.api.submitRun(this.id(), revisionId, newIdempotencyKey()).subscribe({
      next: (r) => {
        if (!r.status || !r.data) {
          this.banner.set({ kind: 'error', text: r.message ?? 'The run was not queued.' });
          return;
        }
        this.banner.set({ kind: 'info', text: r.message ?? 'Run queued.' });
        this.tab.set('results');
        this.loadRuns(true);
      },
      error: (e: unknown) => this.banner.set({ kind: 'error', text: e instanceof Error ? e.message : 'The run was not queued.' }),
    });
  }

  cancelRun(runId: number): void {
    this.api.cancelRun(runId).subscribe((r) => {
      this.banner.set({ kind: r.status ? 'info' : 'error', text: r.message ?? '' });
      this.loadRuns();
    });
  }

  // ── Results ──────────────────────────────────────────────────────────────

  selectRun(runId: number): void {
    this.api.run(runId).subscribe((r) => {
      if (!r.data) return;
      this.selectedRun.set(r.data);
      this.loadRunSymbols(r.data.researchStudyRevisionId);
      const first = r.data.trials[0];
      if (first && !r.data.trials.some((t) => t.id === this.selectedTrialId())) this.selectTrial(first);
    });
  }

  selectTrial(t: ResearchStudyTrial): void {
    this.selectedTrialId.set(t.id);
    this.replay.set(t.metrics?.replay ?? null);
    if (t.metrics) this.threshold.set(t.metrics.replay.threshold);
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
        if (r.data) this.replay.set(r.data);
      },
      error: () => this.replaying.set(false),
    });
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
          if (fresh && (fresh.status !== sel.status || fresh.progressDone !== sel.progressDone)) this.selectRun(sel.id);
        }
        if (!runs.some((x) => !isTerminal(x.status))) {
          this.stopPolling();
          this.api.trials(this.id()).subscribe((t) => this.ledger.set(t.data ?? []));
        }
      });
    }, 3000);
  }

  private stopPolling(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  // ── Final evaluation ─────────────────────────────────────────────────────

  /** Candidate keys of the source run (featureSet/learnerId). */
  readonly sourceTrials = signal<{ runId: number; keys: string[] } | null>(null);
  readonly candidateKeys = computed(() => {
    const run = this.sourceRun();
    const loaded = this.sourceTrials();
    return run && loaded?.runId === run.id ? loaded.keys : [];
  });

  /** Loads the source run's trials (the run list carries none). */
  loadSourceRunTrials(): void {
    const run = this.sourceRun();
    if (!run) return;
    this.api.run(run.id).subscribe((r) => {
      if (!r.data) return;
      const keys = r.data.trials.map((t) => t.key);
      this.sourceTrials.set({ runId: r.data.id, keys });
      if (!keys.includes(this.finalCandidate())) this.finalCandidate.set(keys[0] ?? '');
    });
  }

  /** Second step of a two-step, irreversible action: spends the holdout for the study family. */
  spendHoldout(): void {
    const run = this.sourceRun();
    const key = this.finalCandidate();
    if (!run || !key || !this.spendAcknowledged()) return;
    const [featureSet, learnerId] = key.split('/');
    this.api
      .reserveHoldout(this.id(), { revisionId: run.researchStudyRevisionId, featureSet, learnerId, confirmSpend: true })
      .subscribe({
        next: (r) => {
          this.confirmingSpend.set(false);
          this.spendAcknowledged.set(false);
          this.banner.set({ kind: r.status ? 'info' : 'error', text: r.message ?? '' });
          if (r.status) this.loadRuns(true);
        },
        error: (e: unknown) =>
          this.banner.set({ kind: 'error', text: e instanceof Error ? e.message : 'The holdout was not reserved.' }),
      });
  }

  /** Downloads a completed run as a JSON bundle. */
  exportRun(runId: number): void {
    this.api.exportRun(runId).subscribe((r) => {
      if (!r.status || !r.data) {
        this.banner.set({ kind: 'error', text: r.message ?? 'The export failed.' });
        return;
      }
      const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `research-study-${this.id()}-run-${runId}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  // ── History ──────────────────────────────────────────────────────────────

  fork(revisionId: number | null): void {
    this.api.fork(this.id(), revisionId).subscribe((r) => {
      if (r.status && r.data) void this.router.navigate(['/research-studio', r.data]);
      else this.banner.set({ kind: 'error', text: r.message ?? 'The study was not forked.' });
    });
  }

  setArchived(archived: boolean): void {
    this.api.setArchived(this.id(), archived).subscribe((r) => {
      this.banner.set({ kind: r.status ? 'info' : 'error', text: r.message ?? '' });
      this.loadStudy();
    });
  }

  /** Copies a frozen revision into the editor; it becomes a normal (unsaved) draft edit. */
  loadRevisionIntoDraft(revisionId: number): void {
    this.api.revision(revisionId).subscribe((r) => {
      if (!r.data) {
        this.banner.set({ kind: 'error', text: r.message ?? 'The revision could not be loaded.' });
        return;
      }
      this.studyJson.set(prettyJson(r.data.studyJson));
      this.source.set(r.data.featureSource);
      this.markDirty();
      this.tab.set('study');
      this.banner.set({ kind: 'info', text: `Revision ${r.data.revisionNumber} loaded into the draft. Save to keep it.` });
    });
  }

  // ── Releases (S7) ────────────────────────────────────────────────────────

  readonly canRelease = computed(() => this.auth.hasPermission(Permission.StudioRelease));
  readonly releases = signal<ResearchRelease[]>([]);
  readonly releasesLoaded = signal(false);
  readonly selectedReleaseId = signal<number | null>(null);
  readonly selectedRelease = computed(() => this.releases().find((r) => r.id === this.selectedReleaseId()) ?? null);
  readonly releaseScores = signal<ResearchModelScore[]>([]);
  readonly releaseBusy = signal(false);
  /** The release action awaiting confirmation (Released, Withdrawn and Rollback are confirmed first). */
  readonly confirmAction = signal<{ releaseId: number; action: ReleaseAction } | null>(null);
  readonly releaseAck = signal(false);
  readonly releaseReason = signal('');
  readonly copiedReleaseId = signal<number | null>(null);
  private releasePollTimer: ReturnType<typeof setInterval> | null = null;

  loadReleases(): void {
    this.api.releases(this.id()).subscribe((r) => {
      const list = r.data ?? [];
      this.releases.set(list);
      this.releasesLoaded.set(true);
      if (!list.some((x) => x.id === this.selectedReleaseId()) && list.length) this.selectRelease(list[0].id);
      if (list.some((x) => x.status === 'Building')) this.startReleasePolling();
      else this.stopReleasePolling();
    });
  }

  selectRelease(id: number): void {
    this.selectedReleaseId.set(id);
    this.releaseScores.set([]);
    this.api.releaseScores(id, 0, 200).subscribe((r) => {
      if (this.selectedReleaseId() === id) this.releaseScores.set(r.data ?? []);
    });
  }

  /**
   * The symbols of the selected run's frozen revision, primary first (falls back to the draft until the revision
   * loads). A release of a pooled study scores ONE of them, so the release action asks which.
   */
  private readonly revisionSymbols = signal<{ revisionId: number; symbols: string[] } | null>(null);
  readonly runSymbols = computed(() => {
    const run = this.selectedRun();
    const loaded = this.revisionSymbols();
    if (run && loaded?.revisionId === run.researchStudyRevisionId) return loaded.symbols;
    return studySymbols(this.studyJson());
  });
  readonly runIsPooled = computed(() => isPooledStudy(this.runSymbols()));
  /** The trial whose release is waiting for a symbol choice (pooled studies only). */
  readonly releasePick = signal<{ trialId: number; symbol: string } | null>(null);

  private loadRunSymbols(revisionId: number): void {
    if (this.revisionSymbols()?.revisionId === revisionId) return;
    this.api.revision(revisionId).subscribe((r) => {
      if (r.data) this.revisionSymbols.set({ revisionId, symbols: studySymbols(r.data.studyJson) });
    });
  }

  /** "Release this trial": a pooled study first asks which symbol the release scores. */
  startRelease(t: ResearchStudyTrial, event?: Event): void {
    event?.stopPropagation();
    if (!this.canRelease() || !isReleasableTrial(t)) return;
    if (this.runIsPooled()) {
      this.releasePick.set({ trialId: t.id, symbol: this.runSymbols()[0] });
      return;
    }
    this.createRelease(t);
  }

  setReleaseSymbol(symbol: string): void {
    const p = this.releasePick();
    if (p) this.releasePick.set({ ...p, symbol });
  }

  /** Freezes a development trial into a release (it starts Building) and opens the Releases tab. */
  createRelease(t: ResearchStudyTrial, symbol: string | null = null, event?: Event): void {
    event?.stopPropagation();
    if (!this.canRelease() || !isReleasableTrial(t)) return;
    this.releasePick.set(null);
    this.api.createRelease(t.id, symbol).subscribe({
      next: (r) => {
        this.banner.set({ kind: r.status ? 'info' : 'error', text: r.message ?? (r.status ? 'Release queued.' : 'The release was not created.') });
        if (r.status && r.data) {
          this.selectedReleaseId.set(r.data);
          this.tab.set('releases');
          this.loadReleases();
        }
      },
      error: (e: unknown) =>
        this.banner.set({ kind: 'error', text: e instanceof Error ? e.message : 'The release was not created.' }),
    });
  }

  /** Shadow and Paper run at once; Released, Withdrawn and Rollback ask first. */
  startReleaseAction(r: ResearchRelease, action: ReleaseAction): void {
    if (!this.canRelease()) return;
    if (action === 'Shadow' || action === 'Paper') {
      this.transition(r, action);
      return;
    }
    this.releaseAck.set(false);
    this.releaseReason.set('');
    this.confirmAction.set({ releaseId: r.id, action });
  }

  cancelReleaseAction(): void {
    this.confirmAction.set(null);
    this.releaseAck.set(false);
    this.releaseReason.set('');
  }

  /** Second step of a confirmed action. */
  confirmReleaseAction(r: ResearchRelease): void {
    const c = this.confirmAction();
    if (!c || c.releaseId !== r.id) return;
    const reason = this.releaseReason().trim();
    if (c.action === 'Rollback') {
      if (!reason) return;
      this.rollback(r, reason);
    } else if (c.action === 'Released') {
      if (!this.releaseAck()) return;
      this.transition(r, 'Released', reason || null);
    } else if (c.action === 'Withdrawn') {
      this.transition(r, 'Withdrawn', reason || null);
    }
  }

  private transition(r: ResearchRelease, target: 'Shadow' | 'Paper' | 'Released' | 'Withdrawn', reason: string | null = null): void {
    this.releaseBusy.set(true);
    this.api.transitionRelease(r.id, { target, expectedVersion: r.version, reason }).subscribe({
      next: (res) => this.afterReleaseWrite(res.status, res.message, `Release #${r.id} is now ${target}.`, r.id),
      error: (e: unknown) => this.afterReleaseWrite(false, e instanceof Error ? e.message : null, '', r.id),
    });
  }

  private rollback(r: ResearchRelease, reason: string): void {
    this.releaseBusy.set(true);
    this.api.rollbackRelease(r.id, { reason }).subscribe({
      next: (res) => this.afterReleaseWrite(res.status, res.message, `Release #${r.id} rolled back.`, r.id),
      error: (e: unknown) => this.afterReleaseWrite(false, e instanceof Error ? e.message : null, '', r.id),
    });
  }

  /** A refusal (`-11`: stale version or an unmet evidence gate) shows the engine's own sentence; the list is reloaded either way. */
  private afterReleaseWrite(ok: boolean, message: string | null | undefined, fallback: string, releaseId: number): void {
    this.releaseBusy.set(false);
    if (ok) this.cancelReleaseAction();
    this.banner.set({
      kind: ok ? 'info' : 'error',
      text: message || (ok ? fallback : `Release #${releaseId} was not changed.`),
    });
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
      () => undefined,
    );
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

  readonly canNotebook = computed(() => this.auth.hasPermission(Permission.StudioNotebook));
  readonly notebookBusy = signal(false);
  /** The one-time answer of "Open in notebook" (its access token is never shown again). */
  readonly issuedNotebook = signal<RequestedNotebook | null>(null);

  /** Starts a managed notebook session bound to this study; notebooks switched off on the server is information, not an error. */
  openInNotebook(): void {
    if (!this.canNotebook() || this.notebookBusy()) return;
    this.notebookBusy.set(true);
    this.api.requestNotebook({ studyId: this.id() }).subscribe({
      next: (r) => {
        this.notebookBusy.set(false);
        if (r.status && r.data) {
          this.issuedNotebook.set(r.data);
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
    this.studyJson.set(c.templateStudyJson);
    this.source.set(c.templateFeatureSource);
    this.markDirty();
  }
}
