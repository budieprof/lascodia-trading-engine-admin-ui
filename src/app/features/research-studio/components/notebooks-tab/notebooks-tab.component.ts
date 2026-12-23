import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkKpiStripComponent,
  progressState,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';

import { AuthService } from '@core/auth/auth.service';
import { errorText } from '@features/iam/iam.logic';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { ResearchStudioApiService } from '../../research-studio-api.service';
import type {
  NotebookSession,
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import {
  formatBytes,
  quotaBlocker,
  quotaMeters,
  verificationRows,
} from '../../model/notebook-logic';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type {
  CustomTrainerContract,
  NotebookManifest,
  NotebookQuota,
  ResearchModelImport,
} from '../../types/governance.types';
import { PanelStateComponent } from '../panel-state/panel-state.component';
import { ManifestViewComponent } from '../manifest-view/manifest-view.component';
import { ModelImportComponent } from '../model-import/model-import.component';
import { CustomTrainerComponent } from '../custom-trainer/custom-trainer.component';
import { StudioUtcPipe } from '../studio-pipes';
import { canStopNotebook } from '../../research-studio.logic';
import type { ConfirmCopy } from '../../model/editor-confirm';
import { stopNotebookConfirm } from '../../model/editor-followups';

/**
 * The study's Notebooks tab (W9): the organisation's notebook quotas, the person's sessions of this study with their
 * reproducibility manifests, model imports through the supported inference adapter, and custom trainer runs. Follow-up
 * (2026-12-23): a session is started HERE too ("Start a session…" asks the page, which runs the header's confirmation
 * with the quota gate — one flow, one token display) and stopped here (`POST notebooks/{id}/stop`, confirmed). Reads need `studio.notebook` (sessions, quota, manifests) or
 * `studio.read` (imports, contract, custom trials); imports and custom trainers need `studio.import`.
 */
@Component({
  selector: 'app-rs-notebooks-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    StudioUtcPipe,
    FormsModule,
    PanelStateComponent,
    ManifestViewComponent,
    ModelImportComponent,
    CustomTrainerComponent,
    RouterLink,
    RkChipComponent,
    RkKpiStripComponent,
    ConfirmDialogComponent,
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    @if (readOnlyReason()) {
      <p class="notice notice--warn small" role="status" data-testid="rs-nb-readonly">
        {{ readOnlyReason() }}
        @if (readOnly()) {
          Model imports are not offered.
        }
      </p>
    }
    @if (canNotebook()) {
      <div class="grid2">
        <section class="panel" aria-labelledby="rs-nb-quota" data-testid="rs-nb-quota">
          <div class="panel__head">
            <h3 id="rs-nb-quota">Organisation notebook quota</h3>
            <button type="button" class="btn btn-sm" (click)="loadQuota()">Refresh</button>
          </div>
          <app-rs-panel-state [state]="quota()" (retry)="loadQuota()" />
          @if (quota().data; as q) {
            <!-- Kit KPI strip: each quota with its denominator and unit; one as-of (when the engine answered). -->
            <rk-kpi-strip
              [kpis]="quotaKpis()"
              [asOf]="quotaReadAt()"
              source="read from the engine when this tab opened or refreshed"
              label="Organisation notebook quota"
            />
            <p
              class="small"
              [class.ok]="q.notebooksAllowedByPolicy"
              [class.bad]="!q.notebooksAllowedByPolicy"
            >
              Research data-use policy: notebooks
              {{ q.notebooksAllowedByPolicy ? 'allowed' : 'NOT allowed' }}.
            </p>
            @if (blocker(); as b) {
              <p class="notice notice--warn small" role="status">{{ b }}</p>
            }
            <p class="muted small">
              Over the storage quota a manifest keeps its record and hashes but drops its script
              bytes.
            </p>
          }
        </section>

        <section class="panel" aria-labelledby="rs-nb-sessions" data-testid="rs-nb-sessions">
          <div class="panel__head">
            <h3 id="rs-nb-sessions">Your notebook sessions</h3>
            <span class="row">
              <label class="small"
                ><input
                  type="checkbox"
                  [ngModel]="showAll()"
                  (ngModelChange)="showAll.set($event)"
                />
                all my sessions</label
              >
              <button type="button" class="btn btn-sm" (click)="loadSessions()">Refresh</button>
              @if (canStart()) {
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [disabled]="startBusy()"
                  (click)="startRequested.emit()"
                  data-testid="rs-nb-tab-start"
                >
                  {{ startBusy() ? 'Starting…' : 'Start a session…' }}
                </button>
              }
            </span>
          </div>
          @if (!canStart() && startRefusal()) {
            <p class="muted small" data-testid="rs-nb-start-refusal">{{ startRefusal() }}</p>
          }
          @if (stopError(); as e) {
            <p class="notice notice--bad small" role="alert" data-testid="rs-nb-stop-error">
              {{ e }}
            </p>
          }
          <app-rs-panel-state
            [state]="sessionsState()"
            [emptyText]="
              showAll()
                ? 'You have no notebook session.'
                : canStart()
                  ? 'No notebook session of this study. “Start a session…” opens one bound to it.'
                  : 'No notebook session of this study.'
            "
            (retry)="loadSessions()"
          />
          @if (visibleSessions().length) {
            <div class="tbl-wrap" tabindex="0" role="region" aria-label="Notebook sessions table">
              <table class="tbl">
                <caption class="sr-only">
                  Notebook sessions
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Session</th>
                    <th scope="col">Status</th>
                    <th scope="col">Image</th>
                    <th scope="col">Requested (UTC)</th>
                    <th scope="col">Started (UTC)</th>
                    <th scope="col">Expires (UTC)</th>
                    <th scope="col" class="num">CPU (cores)</th>
                    <th scope="col" class="num">Memory (MB)</th>
                    <th scope="col"><span class="sr-only">Open or stop</span></th>
                  </tr>
                </thead>
                <tbody>
                  @for (s of visibleSessions(); track s.id) {
                    <tr [attr.data-testid]="'rs-nb-session-' + s.id">
                      <th scope="row">
                        <button
                          type="button"
                          class="btn btn-sm"
                          [class.btn-primary]="selectedSession() === s.id"
                          [attr.aria-pressed]="selectedSession() === s.id"
                          (click)="selectSession(s.id)"
                        >
                          #{{ s.id }}
                        </button>
                        <div class="muted small">by {{ s.requestedBy || 'unknown' }}</div>
                        @if (s.researchStudyId !== studyId()) {
                          <div class="small">
                            @if (s.researchStudyId) {
                              <a [routerLink]="['/research-studio', s.researchStudyId]"
                                >study #{{ s.researchStudyId }}</a
                              >
                            } @else {
                              <span class="muted">no study</span>
                            }
                          </div>
                        }
                      </th>
                      <td>
                        <rk-chip [state]="sessionState(s.status)" size="sm" />
                        @if (s.stopReason) {
                          <div class="muted small">{{ s.stopReason }}</div>
                        }
                      </td>
                      <td>
                        <code>{{ s.image }}</code>
                      </td>
                      <td>{{ stamp(s.requestedAtUtc) }}</td>
                      <td>{{ s.startedAtUtc ? stamp(s.startedAtUtc) : 'not started' }}</td>
                      <td>
                        {{ s.endedAtUtc ? 'ended ' + stamp(s.endedAtUtc) : stamp(s.expiresAtUtc) }}
                      </td>
                      <td class="num">{{ s.cpuLimit ?? 'unknown' }}</td>
                      <td class="num">{{ s.memoryMb ?? 'unknown' }}</td>
                      <td>
                        @if (s.url && !s.endedAtUtc) {
                          <a
                            [href]="s.url"
                            target="_blank"
                            rel="noopener noreferrer"
                            [attr.data-testid]="'rs-nb-open-' + s.id"
                            >Open session</a
                          >
                        }
                        @if (canStopSession(s.status)) {
                          <button
                            type="button"
                            class="btn btn-sm"
                            [disabled]="stopping() === s.id"
                            (click)="askStop(s)"
                            [attr.data-testid]="'rs-nb-stop-' + s.id"
                            [attr.aria-label]="'Stop session #' + s.id + '…'"
                          >
                            {{ stopping() === s.id ? 'Stopping…' : 'Stop…' }}
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <p class="muted small">
              “Open session” opens the gateway without its access token (shown once, when the
              session was requested). “Stop…” ends a session (it asks first); the Research Studio
              list shows the same sessions.
            </p>
          }
        </section>
      </div>

      @if (selectedSession(); as sid) {
        <section class="panel" aria-labelledby="rs-nb-manifests" data-testid="rs-nb-manifests">
          <div class="panel__head">
            <h3 id="rs-nb-manifests">Reproducibility manifests — session #{{ sid }}</h3>
            <button type="button" class="btn btn-sm" (click)="loadManifests()">Refresh</button>
          </div>
          <p class="muted small">
            Captured FROM the kernel by the launcher (periodically and at teardown): the image
            digest it ran, the package lock, executed cells in order, the engine reads it made and a
            script export.
          </p>
          <app-rs-panel-state
            [state]="manifests()"
            emptyText="No manifest yet (older launchers do not send them; a new session sends its first within minutes)."
            (retry)="loadManifests()"
          />
          @for (m of manifests().data ?? []; track m.id) {
            <app-rs-manifest-view [manifest]="m" />
          }
        </section>
      }
    } @else {
      <p class="notice notice--warn" role="status">
        Notebook sessions, quotas and manifests need <code>studio.notebook</code>.
      </p>
    }

    <app-rs-model-import
      [studyId]="studyId()"
      [revisions]="study()?.revisions ?? []"
      [sessions]="visibleSessions()"
      [contract]="contract()"
      [readOnly]="!canImport()"
      (imported)="loadImports()"
    />

    <section class="panel" aria-labelledby="rs-nb-imports" data-testid="rs-nb-imports">
      <div class="panel__head">
        <h3 id="rs-nb-imports">
          Model imports of this study <span class="badge badge--research">Research only</span>
        </h3>
        <button type="button" class="btn btn-sm" (click)="loadImports()">Refresh</button>
      </div>
      <app-rs-panel-state
        [state]="imports()"
        emptyText="No model was imported into this study."
        (retry)="loadImports()"
      />
      @if (imports().data?.length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Model imports table">
          <table class="tbl">
            <caption class="sr-only">
              Model imports
            </caption>
            <thead>
              <tr>
                <th scope="col">Import</th>
                <th scope="col">Status</th>
                <th scope="col">Format</th>
                <th scope="col">Bound to</th>
                <th scope="col">Trainer</th>
                <th scope="col">Content SHA-256</th>
                <th scope="col">Size</th>
                <th scope="col">Imported</th>
                <th scope="col">Verification</th>
              </tr>
            </thead>
            <tbody>
              @for (i of imports().data!; track i.id) {
                <tr [attr.data-testid]="'rs-nb-import-' + i.id">
                  <th scope="row">#{{ i.id }}</th>
                  <td [class.ok]="i.status === 'Verified'" [class.bad]="i.status !== 'Verified'">
                    {{ i.status }}
                    @if (i.rejectReason) {
                      — {{ i.rejectReason }}
                    }
                  </td>
                  <td>{{ i.format }}</td>
                  <td>
                    @if (i.revisionId) {
                      <a
                        [routerLink]="['/research-studio', studyId()]"
                        [queryParams]="{ tab: 'history' }"
                        [attr.data-testid]="'rs-nb-import-rev-' + i.id"
                        >{{ revisionText(i.revisionId) }}</a
                      >
                    } @else {
                      not bound
                    }
                    {{ i.featureSet ?? '' }}
                    <div class="muted small">{{ i.featureNames.join(', ') }}</div>
                  </td>
                  <td>
                    {{ i.trainerName }} {{ i.trainerVersion }}
                    <span class="muted small">({{ i.contractVersion }})</span>
                  </td>
                  <td>
                    <code [title]="i.contentHash">{{ i.contentHash.slice(0, 16) }}…</code>
                  </td>
                  <td>{{ formatBytes(i.sizeBytes) }}</td>
                  <td>{{ i.importedAtUtc | rsUtc: 'd MMM, HH:mm' }} · {{ i.importedBy }}</td>
                  <td>
                    <details>
                      <summary>record</summary>
                      <ul class="plain small">
                        @for (v of verification(i); track v.check) {
                          <li [class.ok]="v.passed === true" [class.bad]="v.passed === false">
                            <strong>{{ v.check }}</strong>: {{ v.detail }}
                          </li>
                        } @empty {
                          <li class="muted">no verification record</li>
                        }
                      </ul>
                    </details>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <app-rs-custom-trainer
      [runs]="runs()"
      [imports]="imports().data ?? []"
      [sessions]="visibleSessions()"
      [contract]="contract()"
      [readOnly]="!canImport()"
    />
    @if (contractError()) {
      <p class="small err" role="alert">Custom-trainer contract: {{ contractError() }}</p>
    }

    <!-- Stopping a session ends its kernel: asks first, focus on the safe choice (keep it running). -->
    <app-confirm-dialog
      [open]="!!stopAsk()"
      [title]="stopAsk()?.copy?.title ?? ''"
      [message]="stopAsk()?.copy?.message ?? ''"
      [confirmLabel]="stopAsk()?.copy?.confirmLabel ?? 'Stop'"
      [cancelLabel]="stopAsk()?.copy?.cancelLabel ?? 'Cancel'"
      confirmVariant="destructive"
      [loading]="stopping() !== null"
      (confirm)="stopConfirmed()"
      (cancelled)="stopAsk.set(null)"
    >
      @if (stopAsk(); as a) {
        <ul class="list small" data-testid="rs-nb-stop-details">
          @for (d of a.copy.details; track $index) {
            <li>{{ d }}</li>
          }
        </ul>
      }
    </app-confirm-dialog>
  `,
})
export class NotebooksTabComponent {
  private readonly studio = inject(ResearchStudioApiService);
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly auth = inject(AuthService);

  // Inputs the study editor binds (the foundation contract); unused ones are accepted for a uniform tab API.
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
  /** The study's own block in words (archived / shared read-only / quarantined); empty when it is open to writes. */
  readonly readOnlyReason = input<string>('');
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();
  /** Follow-up (2026-12-23): the page's notebook gate (`write-gate` 'notebook': permission, archived, share, quarantine). */
  readonly canStart = input(false);
  /** Why a session cannot be started here (the gate's refusal, naming the real block); empty when it can. */
  readonly startRefusal = input('');
  /** The page's start request is in flight. */
  readonly startBusy = input(false);
  /** Bumped by the page after it started a session: the list is read again. */
  readonly sessionsTick = input(0);
  /** Ask the page to start a session bound to this study (its confirmation reads the quota first). */
  readonly startRequested = output<void>();

  /** Reading quota / sessions / manifests needs studio.notebook; STARTING one is the editor header's gate (write-gate). */
  readonly canNotebook = computed(() => this.auth.hasPermission('studio.notebook'));
  readonly canImport = computed(() => this.auth.hasPermission('studio.import') && !this.readOnly());

  readonly quota = signal<PanelState<NotebookQuota>>(IDLE);
  readonly meters = computed(() => (this.quota().data ? quotaMeters(this.quota().data!) : []));
  /** When the quota answer arrived (the DTO carries no time of its own). */
  readonly quotaReadAt = signal<string | null | undefined>(undefined);
  readonly quotaKpis = computed<RkKpi[]>(() =>
    this.meters().map((m) => ({
      label: m.label,
      value: m.text,
      unit: m.id === 'sessions' ? 'sessions' : m.id === 'cpu' ? 'CPU-min' : undefined,
      caption:
        m.ratio == null
          ? 'no limit sent'
          : `${Math.round(m.ratio * 100)} % used${m.id === 'cpu' ? ' this month (UTC)' : ''}`,
      tone: m.tone,
      testId: 'rs-nb-meter-' + m.id,
    })),
  );
  readonly stamp = utcStamp;
  sessionState(status: string) {
    return progressState(status);
  }
  /** "revision 2" for a revision id this study lists; else the raw id, said as an id. */
  revisionText(id: number): string {
    const r = this.study()?.revisions.find((x) => x.id === id);
    return r ? `revision ${r.revisionNumber}` : `revision id ${id}`;
  }
  readonly blocker = computed(() => (this.quota().data ? quotaBlocker(this.quota().data!) : null));

  readonly sessionsState = signal<PanelState<NotebookSession[]>>(IDLE);
  readonly showAll = signal(false);
  readonly visibleSessions = computed(() => {
    const all = this.sessionsState().data ?? [];
    return this.showAll() ? all : all.filter((s) => s.researchStudyId === this.studyId());
  });
  readonly selectedSession = signal<number | null>(null);
  readonly manifests = signal<PanelState<NotebookManifest[]>>(IDLE);

  readonly imports = signal<PanelState<ResearchModelImport[]>>(IDLE);
  readonly contract = signal<CustomTrainerContract | null>(null);
  readonly contractError = signal<string | null>(null);

  readonly formatBytes = formatBytes;

  readonly canStopSession = canStopNotebook;
  readonly stopAsk = signal<{ session: NotebookSession; copy: ConfirmCopy } | null>(null);
  readonly stopping = signal<number | null>(null);
  readonly stopError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.studyId();
      untracked(() => {
        if (id <= 0) return;
        if (this.canNotebook()) {
          this.loadQuota();
          this.loadSessions();
        }
        this.loadImports();
        this.loadContract();
      });
    });
    // A session the page just started: read the list again (skip the first run — the effect above read it).
    let first = true;
    effect(() => {
      this.sessionsTick();
      untracked(() => {
        if (first) {
          first = false;
          return;
        }
        if (this.canNotebook()) {
          this.loadSessions();
          this.loadQuota();
        }
      });
    });
    // The filtered list decides the empty state words; recompute the panel state from the full list.
    effect(() => {
      this.showAll();
      untracked(() => {
        const s = this.sessionsState();
        if (s.status === 'ready' || s.status === 'empty')
          this.sessionsState.set({
            ...s,
            status: this.visibleSessions().length ? 'ready' : 'empty',
          });
      });
    });
  }

  verification(i: ResearchModelImport) {
    return verificationRows(i.verification);
  }

  loadQuota(): void {
    this.quota.set(LOADING);
    this.gov.notebookQuota().subscribe({
      next: (r) => {
        this.quota.set(envelopeState(r, 'The notebook quota could not be read.'));
        // The engine's measurement time (2026-12-23), not this console's clock.
        this.quotaReadAt.set(r.data?.computedAtUtc ?? null);
      },
      error: (e: unknown) =>
        this.quota.set(failureState(e, 'The notebook quota could not be read.')),
    });
  }

  loadSessions(): void {
    this.sessionsState.set(LOADING);
    this.studio.myNotebooks().subscribe({
      next: (r) => {
        const s = envelopeState(r, 'Your notebook sessions could not be read.');
        const visible = (s.data ?? []).filter(
          (x) => this.showAll() || x.researchStudyId === this.studyId(),
        );
        this.sessionsState.set(
          s.status === 'ready' && !visible.length ? { ...s, status: 'empty' } : s,
        );
        if (this.selectedSession() == null && visible.length) this.selectSession(visible[0].id);
      },
      error: (e: unknown) =>
        this.sessionsState.set(failureState(e, 'Your notebook sessions could not be read.')),
    });
  }

  askStop(s: NotebookSession): void {
    if (!canStopNotebook(s.status)) return;
    this.stopError.set(null);
    this.stopAsk.set({ session: s, copy: stopNotebookConfirm(s) });
  }

  /** `POST notebooks/{id}/stop`; the dialog stays (busy) until the engine answers, then the list is read again. */
  stopConfirmed(): void {
    const a = this.stopAsk();
    if (!a || this.stopping() !== null) return;
    const id = a.session.id;
    this.stopping.set(id);
    this.studio.stopNotebook(id).subscribe({
      next: (r) => {
        this.stopping.set(null);
        this.stopAsk.set(null);
        if (!r.status) this.stopError.set(r.message ?? `Notebook session #${id} was not stopped.`);
        this.loadSessions();
        this.loadQuota();
      },
      error: (e: unknown) => {
        this.stopping.set(null);
        this.stopAsk.set(null);
        this.stopError.set(errorText(e, `Notebook session #${id} was not stopped.`));
        this.loadSessions();
      },
    });
  }

  selectSession(id: number): void {
    this.selectedSession.set(id);
    this.loadManifests();
  }

  loadManifests(): void {
    const id = this.selectedSession();
    if (id == null) return;
    this.manifests.set(LOADING);
    this.gov.notebookManifests(id).subscribe({
      next: (r) => this.manifests.set(envelopeState(r, 'The manifests could not be read.')),
      error: (e: unknown) =>
        this.manifests.set(failureState(e, 'The manifests could not be read.')),
    });
  }

  loadImports(): void {
    const id = this.studyId();
    if (id <= 0) return;
    if (!this.imports().data) this.imports.set(LOADING);
    this.gov.modelImports(id).subscribe({
      next: (r) => this.imports.set(envelopeState(r, 'The model imports could not be read.')),
      error: (e: unknown) =>
        this.imports.set(failureState(e, 'The model imports could not be read.')),
    });
  }

  private loadContract(): void {
    this.gov.customTrainerContract().subscribe({
      next: (r) => {
        if (r.status && r.data) this.contract.set(r.data);
        else this.contractError.set(r.message ?? 'not available');
      },
      error: (e: unknown) => this.contractError.set(failureState(e, 'not available').message),
    });
  }
}
