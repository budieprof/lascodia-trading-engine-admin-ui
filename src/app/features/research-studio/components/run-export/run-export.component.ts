import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';

import { AuthService } from '@core/auth/auth.service';

import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { GOVERNANCE_STYLES } from '../governance-styles';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { StudioDownloadRefusal, saveDownloadedFile } from '../../services/studio-http.service';
import {
  PART_TEXT,
  exportEligibility,
  exportFileName,
  exportOutcome,
  type ExportOutcome,
} from '../../model/governance';
import { writeFailure } from '../../model/panel-state';
import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import { EXPORT_PARTS, type DownloadedFile, type ExportPart } from '../../types/governance.types';

let nextId = 0;

/** The share right that carries an export part (a recipient's export withholds a part their share lacks). */
const PART_RIGHT: Record<ExportPart, string> = {
  Source: 'Source',
  Predictions: 'Predictions',
  Weights: 'Weights',
  Inputs: 'LicensedInputs',
};

/**
 * A run's evidence, as permitted (W8): the JSON export (`studio.export`, completed runs) with the parts the person
 * asks for — manifest, fold table, negative results, evidence gaps, dependency list and replay commands are ALWAYS
 * included; Source / Predictions / Weights / Inputs are each decided separately (share right → policy → dataset rule →
 * quarantine) and a withheld part is shown with its reason — and the server-rendered HTML/PDF report (`studio.read`,
 * any finished run; never weights or input rows) with its SHA-256 headers. Every export and report is a data-access
 * event in the study's history.
 */
@Component({
  selector: 'app-rs-run-export',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    @if (run(); as r) {
      @if (elig().reportable) {
        <details
          class="rx"
          [attr.data-testid]="'rs-run-export-' + r.id"
          (toggle)="onToggle($event)"
        >
          <summary class="btn btn-sm">Export &amp; report</summary>
          <div class="rx__panel" role="group" [attr.aria-labelledby]="headId">
            <h4 [id]="headId">Evidence of run #{{ r.id }}</h4>
            @if (elig().note) {
              <p class="note small">{{ elig().note }}</p>
            }
            <fieldset>
              <legend>Parts beyond the always-included summary, manifest and fold tables</legend>
              @for (p of parts; track p) {
                <label class="check">
                  <input
                    type="checkbox"
                    [name]="'part-' + p"
                    [ngModel]="chosen().includes(p)"
                    (ngModelChange)="toggle(p, $event)"
                    [attr.data-testid]="'rs-export-part-' + p"
                  />
                  <span
                    >{{ partText[p] }}
                    @if (lacksRight(p)) {
                      <span class="muted small">
                        — your share does not carry this right: it will be withheld</span
                      >
                    }
                  </span>
                </label>
              }
            </fieldset>
            <div class="row">
              @if (canExport() && elig().exportable) {
                <button
                  type="button"
                  class="btn btn-primary"
                  [disabled]="busy()"
                  (click)="exportJson()"
                  data-testid="rs-export-json"
                >
                  {{ busy() === 'export' ? 'Exporting…' : 'Export JSON bundle' }}
                </button>
              }
              <button
                type="button"
                class="btn"
                [disabled]="busy()"
                (click)="report('html')"
                data-testid="rs-report-html"
              >
                {{ busy() === 'html' ? 'Preparing…' : 'Report (HTML)' }}
              </button>
              <button
                type="button"
                class="btn"
                [disabled]="busy()"
                (click)="report('pdf')"
                data-testid="rs-report-pdf"
              >
                {{ busy() === 'pdf' ? 'Preparing…' : 'Report (PDF)' }}
              </button>
            </div>
            @if (!canExport() && elig().exportable) {
              <p class="muted small">
                The JSON export needs studio.export; the report needs only studio.read.
              </p>
            }
            <p class="muted small">
              A report never carries weights or input rows (asked for, they are named as withheld).
            </p>
            @if (error()) {
              @if (disabled()) {
                <p class="err" role="alert" data-testid="rs-export-disabled">
                  <strong>Disabled by a platform operator</strong> — {{ error() }}
                </p>
              } @else {
                <p class="err" role="alert" data-testid="rs-export-error">{{ error() }}</p>
              }
            }
            @if (outcome(); as o) {
              <div class="out" role="status" data-testid="rs-export-outcome">
                <p class="ok">
                  Saved {{ savedName() }}. Included:
                  {{ o.included.length ? o.included.join(', ') : 'the summary only' }}.
                </p>
                @if (o.withheld.length) {
                  <table class="tbl" data-testid="rs-export-withheld">
                    <caption>
                      Withheld parts
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Part</th>
                        <th scope="col">Why</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (w of o.withheld; track w.part) {
                        <tr>
                          <th scope="row">{{ w.part }}</th>
                          <td>{{ w.reason }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                }
                @if (o.unaccounted.length) {
                  <p class="err">The engine did not account for: {{ o.unaccounted.join(', ') }}.</p>
                }
                @if (manifestSha()) {
                  <p class="small">
                    Manifest SHA-256
                    <code data-testid="rs-export-manifest-sha">{{ manifestSha() }}</code>
                  </p>
                }
              </div>
            }
            @if (file(); as f) {
              <div class="out" role="status" data-testid="rs-report-saved">
                <p class="ok">Saved {{ f.fileName }} ({{ f.contentType }}).</p>
                @if (f.sha256) {
                  <p class="small">
                    Content SHA-256 <code data-testid="rs-report-sha">{{ f.sha256 }}</code>
                  </p>
                }
                @if (f.manifestSha256) {
                  <p class="small">
                    Manifest SHA-256 <code>{{ f.manifestSha256 }}</code>
                  </p>
                }
              </div>
            }
          </div>
        </details>
      }
    }
  `,
  styles: [
    GOVERNANCE_STYLES,
    `
      :host {
        display: inline-block;
      }
      .rx summary {
        list-style: none;
        cursor: pointer;
      }
      .rx summary::-webkit-details-marker {
        display: none;
      }
      .rx[open] .rx__panel {
        position: absolute;
        z-index: 20;
        right: 1rem;
        max-width: min(36rem, 92vw);
        background: var(--bg-primary, #fff);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 0.75rem 1rem;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.15);
      }
      .rx__panel h4 {
        margin: 0 0 0.4rem;
        font-size: 0.95rem;
      }
      .out {
        margin-top: 0.5rem;
      }
    `,
  ],
})
export class RunExportComponent {
  private readonly gov = inject(StudioGovernanceApiService);
  private readonly auth = inject(AuthService);

  // The editor page's contract (only studyId, study and run are used here).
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

  protected readonly headId = `rs-run-export-${nextId++}`;
  readonly parts = EXPORT_PARTS;
  readonly partText = PART_TEXT;

  readonly chosen = signal<ExportPart[]>([]);
  readonly busy = signal<false | 'export' | 'html' | 'pdf'>(false);
  readonly error = signal<string | null>(null);
  /** The failure is an operator's capability switch (HTTP 503 `-503`), not a refusal of this run. */
  readonly disabled = signal(false);
  readonly outcome = signal<ExportOutcome | null>(null);
  readonly manifestSha = signal<string | null>(null);
  readonly savedName = signal('');
  readonly file = signal<DownloadedFile | null>(null);

  readonly canExport = computed(() => this.auth.hasPermission('studio.export'));
  readonly elig = computed(() => exportEligibility(this.run() ?? { status: 'Queued' }));

  lacksRight(p: ExportPart): boolean {
    const a = this.study()?.access;
    return !!a && a.level === 'Shared' && !a.rights.includes(PART_RIGHT[p]);
  }

  onToggle(e: Event): void {
    if (!(e.target as HTMLDetailsElement).open) return;
    this.error.set(null);
  }

  toggle(p: ExportPart, on: boolean): void {
    this.chosen.update((xs) => (on ? [...new Set([...xs, p])] : xs.filter((x) => x !== p)));
  }

  private clear(): void {
    this.error.set(null);
    this.disabled.set(false);
    this.outcome.set(null);
    this.manifestSha.set(null);
    this.file.set(null);
  }

  exportJson(): void {
    const r = this.run();
    if (!r || this.busy()) return;
    this.clear();
    this.busy.set('export');
    const parts = [...this.chosen()];
    this.gov.exportRun(r.id, parts).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (!res.status || !res.data) {
          this.disabled.set(res.responseCode === '-503');
          this.error.set(res.message ?? 'The export was refused.');
          return;
        }
        const name = exportFileName(this.studyId() || r.researchStudyId, r.id);
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
        saveDownloadedFile({
          blob,
          fileName: name,
          contentType: 'application/json',
          sha256: null,
          manifestSha256: null,
        });
        this.savedName.set(name);
        this.outcome.set(exportOutcome(parts, res.data));
        this.manifestSha.set(res.data.manifest?.manifestSha256 ?? null);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const f = writeFailure(e, 'The export failed.');
        this.disabled.set(f.status === 'disabled');
        this.error.set(f.message);
      },
    });
  }

  report(format: 'html' | 'pdf'): void {
    const r = this.run();
    if (!r || this.busy()) return;
    this.clear();
    this.busy.set(format);
    this.gov.report(r.id, format, this.chosen()).subscribe({
      next: (f) => {
        this.busy.set(false);
        saveDownloadedFile(f);
        this.file.set(f);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        if (e instanceof StudioDownloadRefusal) {
          void e.message$().then((m) => {
            this.disabled.set(m.code === '-503');
            this.error.set(m.message ?? 'The report was refused.');
          });
          return;
        }
        // An error status with a blob body: the body is still the engine's envelope.
        if (e instanceof HttpErrorResponse && e.error instanceof Blob) {
          void new StudioDownloadRefusal(e.error).message$().then((m) => {
            this.disabled.set(e.status === 503 || m.code === '-503');
            this.error.set(
              m.message ?? writeFailure(e, 'The report could not be downloaded.').message,
            );
          });
          return;
        }
        const f = writeFailure(e, 'The report could not be downloaded.');
        this.disabled.set(f.status === 'disabled');
        this.error.set(f.message);
      },
    });
  }
}
