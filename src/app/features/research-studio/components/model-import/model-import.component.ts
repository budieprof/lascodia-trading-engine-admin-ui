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

import { ResearchStudioApiService } from '../../research-studio-api.service';
import type { NotebookSession, ResearchStudyRevisionSummary } from '../../research-studio.types';
import {
  IMPORT_FORMATS,
  binaryKind,
  contractLimit,
  featureSetsOf,
  formatBytes,
  importProblems,
  importRefusal,
  parseFeatureNames,
  parseKnownVectors,
  sha256Hex,
} from '../../model/notebook-logic';
import { writeFailure } from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import type { CustomTrainerContract, ModelImportResult } from '../../types/governance.types';

/**
 * The supported inference adapter (W9, `studio.import`): a DECLARATIVE JSON model (studio-logistic/1, linear/1,
 * studio-bagged-logistic/1, studio-gbm/1, tree-ensemble/1) with its feature names, at least the engine's minimum of
 * known input/output vectors, the trainer that produced it and the SHA-256 the browser computes from the exact bytes
 * sent. Binary files (pickles, archives, executables, numpy, ONNX) are refused here too — the engine refuses them before
 * parsing. The ENGINE decides: its checks, errors and known-vector results are shown as it returns them. Research only.
 */
@Component({
  selector: 'app-rs-model-import',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    <section class="panel" aria-labelledby="rs-mi-title" data-testid="rs-model-import">
      <div class="panel__head">
        <h3 id="rs-mi-title">
          Import a model <span class="badge badge--research">Research only</span>
        </h3>
      </div>
      <p class="muted small">
        Declarative JSON only — the engine rebuilds it as its own model types and runs its own
        inference; no user code runs in the engine, and an imported model is never releasable.
      </p>
      <div class="row">
        <label class="col">
          Format
          <select
            [ngModel]="format()"
            (ngModelChange)="format.set($event)"
            data-testid="rs-mi-format"
          >
            @for (f of formats(); track f) {
              <option [value]="f">{{ f }}</option>
            }
          </select>
        </label>
        <label class="col">
          Bound to revision (optional)
          <select
            [ngModel]="revisionId()"
            (ngModelChange)="onRevision($event)"
            data-testid="rs-mi-revision"
          >
            <option [ngValue]="null">— none —</option>
            @for (r of revisions(); track r.id) {
              <option [ngValue]="r.id">
                Revision {{ r.revisionNumber }}{{ r.note ? ' — ' + r.note : '' }}
              </option>
            }
          </select>
        </label>
        <label class="col">
          Feature set
          <select
            [ngModel]="featureSet()"
            (ngModelChange)="onFeatureSet($event)"
            [disabled]="revisionId() === null"
            data-testid="rs-mi-set"
          >
            <option [ngValue]="null">— none —</option>
            @for (s of setNames(); track s) {
              <option [ngValue]="s">{{ s }}</option>
            }
          </select>
        </label>
        <label class="col">
          Notebook session (optional)
          <select [ngModel]="sessionId()" (ngModelChange)="sessionId.set($event)">
            <option [ngValue]="null">— none —</option>
            @for (n of sessions(); track n.id) {
              <option [ngValue]="n.id">#{{ n.id }} ({{ n.status }})</option>
            }
          </select>
        </label>
      </div>
      @if (revisionId() !== null && revisionError()) {
        <p class="small err" role="alert">{{ revisionError() }}</p>
      }
      @if (schema(); as sc) {
        <p class="small muted">
          Schema of {{ format() }}: <code>{{ sc }}</code>
        </p>
      }

      <label class="col">
        Model JSON
        <textarea
          rows="6"
          spellcheck="false"
          [ngModel]="modelJson()"
          (ngModelChange)="setModel($event)"
          data-testid="rs-mi-json"
        ></textarea>
      </label>
      <div class="row small">
        <label class="col">
          …or read a file (nothing is uploaded until you press Import)
          <input
            type="file"
            accept=".json,application/json"
            (change)="onFile($event)"
            data-testid="rs-mi-file"
          />
        </label>
        <span
          >Size {{ size() }} · SHA-256 <code data-testid="rs-mi-sha">{{ sha() || '—' }}</code></span
        >
      </div>
      @if (fileRefusal()) {
        <p class="notice notice--bad" role="alert" data-testid="rs-mi-refused">
          {{ fileRefusal() }}
        </p>
      }

      <label class="col">
        Feature names, in the model’s input order (comma or newline separated)
        <textarea
          rows="2"
          [ngModel]="featureText()"
          (ngModelChange)="featureText.set($event)"
          data-testid="rs-mi-features"
        ></textarea>
      </label>
      @if (boundColumns(); as cols) {
        <p class="small" [class.warn]="!sameColumns()">
          The bound feature set’s columns: {{ cols.join(', ')
          }}{{ sameColumns() ? ' — matches.' : ' — the engine requires exactly these, in order.' }}
          @if (!sameColumns()) {
            <button type="button" class="btn btn-sm" (click)="useColumns()">Use them</button>
          }
        </p>
      }
      <label class="col">
        Known vectors — one per line: <code>x1, x2, … =&gt; p</code> (at least {{ minVectors() }};
        the engine reproduces each within {{ tolerance() }})
        <textarea
          rows="4"
          [ngModel]="vectorText()"
          (ngModelChange)="vectorText.set($event)"
          data-testid="rs-mi-vectors"
        ></textarea>
      </label>
      <p class="small muted">{{ vectors().vectors.length }} vector(s) read.</p>
      <div class="row">
        <label class="col">
          Trainer
          <input
            class="input"
            maxlength="200"
            [ngModel]="trainerName()"
            (ngModelChange)="trainerName.set($event)"
            data-testid="rs-mi-trainer"
          />
        </label>
        <label class="col">
          Trainer version
          <input
            class="input"
            maxlength="100"
            [ngModel]="trainerVersion()"
            (ngModelChange)="trainerVersion.set($event)"
            data-testid="rs-mi-trainer-version"
          />
        </label>
      </div>

      @if (problems().length && touched()) {
        <ul class="err small" data-testid="rs-mi-problems">
          @for (p of problems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }
      <button
        type="button"
        class="btn btn-primary"
        [disabled]="busy() || readOnly() || !!fileRefusal()"
        (click)="submit()"
        data-testid="rs-mi-submit"
      >
        {{ busy() ? 'Importing…' : 'Import' }}
      </button>
      @if (readOnly()) {
        <span class="small muted">
          Importing needs <code>studio.import</code> (and write access to the study).</span
        >
      }
      @if (error()) {
        <p class="err" role="alert">{{ error() }}</p>
      }

      @if (result(); as r) {
        <div
          class="notice"
          [class.notice--ok]="r.status === 'Verified'"
          [class.notice--bad]="r.status !== 'Verified'"
          role="status"
          data-testid="rs-mi-result"
        >
          <strong>Import #{{ r.id }}: {{ r.status }}</strong> · {{ r.format }} · content
          <code>{{ r.contentHash }}</code>
          @if (r.artifactId) {
            · stored as artifact #{{ r.artifactId }}
          }
          <h4>Checks (including the known-vector check)</h4>
          <ul class="small" data-testid="rs-mi-checks">
            @for (c of r.checks; track $index) {
              <li>{{ c }}</li>
            } @empty {
              <li class="muted">none reported</li>
            }
          </ul>
          @if (r.errors.length) {
            <h4 class="bad">Errors</h4>
            <ul class="small bad" data-testid="rs-mi-errors">
              @for (e of r.errors; track $index) {
                <li>{{ e }}</li>
              }
            </ul>
          }
        </div>
      }
    </section>
  `,
})
export class ModelImportComponent {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly studio = inject(ResearchStudioApiService);

  readonly studyId = input.required<number>();
  readonly revisions = input<readonly ResearchStudyRevisionSummary[]>([]);
  readonly sessions = input<readonly NotebookSession[]>([]);
  readonly contract = input<CustomTrainerContract | null>(null);
  readonly readOnly = input(false);
  readonly imported = output<ModelImportResult>();

  readonly format = signal<string>(IMPORT_FORMATS[0]);
  readonly revisionId = signal<number | null>(null);
  readonly featureSet = signal<string | null>(null);
  readonly sessionId = signal<number | null>(null);
  readonly modelJson = signal('');
  readonly featureText = signal('');
  readonly vectorText = signal('');
  readonly trainerName = signal('');
  readonly trainerVersion = signal('');
  readonly sha = signal('');
  readonly fileRefusal = signal<string | null>(null);
  readonly sets = signal<Record<string, string[]>>({});
  readonly revisionError = signal<string | null>(null);
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<ModelImportResult | null>(null);

  readonly formats = computed(() => {
    const f = this.contract()?.artifactFormats;
    return f?.length ? f : [...IMPORT_FORMATS];
  });
  readonly schema = computed(() => this.contract()?.formatSchemas?.[this.format()] ?? null);
  readonly minVectors = computed(
    () => contractLimit(this.contract()?.limits, 'minKnownVectors') ?? 8,
  );
  readonly maxBytes = computed(() => contractLimit(this.contract()?.limits, 'maxModelBytes'));
  readonly tolerance = computed(
    () => contractLimit(this.contract()?.limits, 'knownVectorTolerance') ?? 1e-6,
  );
  readonly setNames = computed(() => Object.keys(this.sets()));
  readonly boundColumns = computed(() => {
    const s = this.featureSet();
    return s ? (this.sets()[s] ?? null) : null;
  });
  readonly features = computed(() => parseFeatureNames(this.featureText()));
  readonly sameColumns = computed(() => {
    const cols = this.boundColumns();
    const names = this.features().names;
    return !!cols && cols.length === names.length && cols.every((c, i) => c === names[i]);
  });
  readonly vectors = computed(() =>
    parseKnownVectors(this.vectorText(), this.features().names.length),
  );
  readonly size = computed(() => formatBytes(new TextEncoder().encode(this.modelJson()).length));
  readonly problems = computed(() => {
    const out = importProblems({
      format: this.format(),
      modelJson: this.modelJson(),
      featureNames: this.features().names,
      duplicates: this.features().duplicates,
      vectors: this.vectors().vectors,
      vectorProblem: this.vectors().problem,
      minKnownVectors: this.minVectors(),
      maxBytes: this.maxBytes(),
      trainerName: this.trainerName(),
      trainerVersion: this.trainerVersion(),
    });
    if (this.revisionId() != null && !this.featureSet())
      out.push('Choose the feature set the model was fitted on.');
    if (this.boundColumns() && !this.sameColumns())
      out.push('The feature names must equal the bound feature set’s columns, in order.');
    return out;
  });

  private shaSeq = 0;

  constructor() {
    // The SHA-256 of the exact bytes that will be sent, recomputed on every change of the model text.
    effect(() => {
      const text = this.modelJson();
      untracked(() => {
        const seq = ++this.shaSeq;
        if (!text) {
          this.sha.set('');
          return;
        }
        void sha256Hex(text).then(
          (h) => seq === this.shaSeq && this.sha.set(h),
          () => seq === this.shaSeq && this.sha.set(''),
        );
      });
    });
  }

  setModel(text: string): void {
    this.fileRefusal.set(null);
    this.modelJson.set(text);
  }

  onFile(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    void file.arrayBuffer().then((buf) => {
      const bytes = new Uint8Array(buf);
      const kind = binaryKind(bytes);
      if (kind) {
        this.modelJson.set('');
        this.fileRefusal.set(importRefusal(kind));
        return;
      }
      this.fileRefusal.set(null);
      this.modelJson.set(new TextDecoder('utf-8').decode(bytes));
    });
  }

  onRevision(id: number | null): void {
    this.revisionId.set(id);
    this.featureSet.set(null);
    this.sets.set({});
    this.revisionError.set(null);
    if (id == null) return;
    this.studio.revision(id).subscribe({
      next: (r) => {
        if (r.status && r.data) this.sets.set(featureSetsOf(r.data.studyJson));
        else this.revisionError.set(r.message ?? 'The revision could not be read.');
      },
      error: (err: unknown) =>
        this.revisionError.set(writeFailure(err, 'The revision could not be read.').message),
    });
  }

  onFeatureSet(s: string | null): void {
    this.featureSet.set(s);
    if (s && !this.featureText().trim()) this.useColumns();
  }

  useColumns(): void {
    const cols = this.boundColumns();
    if (cols) this.featureText.set(cols.join(', '));
  }

  submit(): void {
    this.touched.set(true);
    if (this.problems().length || this.busy() || this.readOnly()) return;
    this.busy.set(true);
    this.error.set(null);
    this.result.set(null);
    const text = this.modelJson();
    void sha256Hex(text).then((sha) => {
      this.sha.set(sha);
      this.gov
        .importModel(this.studyId(), {
          revisionId: this.revisionId(),
          featureSet: this.featureSet(),
          format: this.format(),
          modelJson: text,
          sha256: sha,
          featureNames: this.features().names,
          knownVectors: this.vectors().vectors,
          trainerName: this.trainerName().trim(),
          trainerVersion: this.trainerVersion().trim(),
          contractVersion: this.contract()?.version,
          notebookSessionId: this.sessionId(),
        })
        .subscribe({
          next: (r) => {
            this.busy.set(false);
            // A rejected import answers with its checks and errors: show them (they say what to fix).
            if (r.data) {
              this.result.set(r.data);
              this.imported.emit(r.data);
              if (!r.status && !r.data.errors.length)
                this.error.set(r.message ?? 'The import was rejected.');
            } else this.error.set(r.message ?? 'The import was refused.');
          },
          error: (err: unknown) => {
            this.busy.set(false);
            this.error.set(writeFailure(err, 'The import was refused.').message);
          },
        });
    });
  }
}
