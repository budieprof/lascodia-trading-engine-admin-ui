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

import { AuthService } from '@core/auth/auth.service';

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

/**
 * The study's Notebooks tab (W9): the organisation's notebook quotas, the person's sessions of this study with their
 * reproducibility manifests, model imports through the supported inference adapter, and custom trainer runs. Starting a
 * session stays on the header's "Open in notebook" (W7). Reads need `studio.notebook` (sessions, quota, manifests) or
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
  ],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    @if (canNotebook()) {
      <div class="grid2">
        <section class="panel" aria-labelledby="rs-nb-quota" data-testid="rs-nb-quota">
          <div class="panel__head">
            <h3 id="rs-nb-quota">Organisation notebook quota</h3>
            <button type="button" class="btn btn-sm" (click)="loadQuota()">Refresh</button>
          </div>
          <app-rs-panel-state [state]="quota()" (retry)="loadQuota()" />
          @if (quota().data; as q) {
            @for (m of meters(); track m.id) {
              <div class="meter" [attr.data-testid]="'rs-nb-meter-' + m.id">
                <span>{{ m.label }}</span>
                <span
                  class="meter__bar"
                  role="meter"
                  [attr.aria-label]="m.label"
                  [attr.aria-valuenow]="m.used"
                  aria-valuemin="0"
                  [attr.aria-valuemax]="m.limit"
                  [attr.aria-valuetext]="m.text"
                >
                  <span
                    class="meter__fill"
                    [class.meter__fill--warn]="m.tone === 'warn'"
                    [class.meter__fill--bad]="m.tone === 'bad'"
                    [style.width.%]="(m.ratio ?? 0) * 100"
                  ></span>
                </span>
                <span [class]="m.tone">{{ m.text }}</span>
              </div>
            }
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
            </span>
          </div>
          <app-rs-panel-state
            [state]="sessionsState()"
            [emptyText]="
              showAll()
                ? 'You have no notebook session.'
                : 'No notebook session of this study. Start one with “Open in notebook”.'
            "
            (retry)="loadSessions()"
          />
          @if (visibleSessions().length) {
            <ul class="plain">
              @for (s of visibleSessions(); track s.id) {
                <li class="row" [attr.data-testid]="'rs-nb-session-' + s.id">
                  <button
                    type="button"
                    class="btn btn-sm"
                    [class.btn-primary]="selectedSession() === s.id"
                    [attr.aria-pressed]="selectedSession() === s.id"
                    (click)="selectSession(s.id)"
                  >
                    #{{ s.id }}
                  </button>
                  <span
                    >{{ s.status }} · {{ s.image }} · {{ s.requestedAtUtc | rsUtc: 'd MMM, HH:mm' }}
                    @if (s.researchStudyId !== studyId()) {
                      · <span class="muted">study {{ s.researchStudyId ?? 'none' }}</span>
                    }
                  </span>
                </li>
              }
            </ul>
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

    @if (readOnly() && readOnlyReason()) {
      <p class="notice notice--info" role="status" data-testid="rs-nb-readonly">
        {{ readOnlyReason() }} Model imports are not offered.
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
        <div class="tbl-wrap">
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
                    {{ i.revisionId ? 'rev. id ' + i.revisionId : '—' }} {{ i.featureSet ?? '' }}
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
  /** Why the study is read-only (archived / shared read-only / quarantined) — `model/write-gate.ts`. */
  readonly readOnlyReason = input('');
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

  /** Reading quota / sessions / manifests needs studio.notebook; STARTING one is the editor header's gate (write-gate). */
  readonly canNotebook = computed(() => this.auth.hasPermission('studio.notebook'));
  readonly canImport = computed(() => this.auth.hasPermission('studio.import') && !this.readOnly());

  readonly quota = signal<PanelState<NotebookQuota>>(IDLE);
  readonly meters = computed(() => (this.quota().data ? quotaMeters(this.quota().data!) : []));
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
      next: (r) => this.quota.set(envelopeState(r, 'The notebook quota could not be read.')),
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
