import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';

import { FormsModule } from '@angular/forms';

import {
  cellSummary,
  filterPackages,
  formatBytes,
  imageVerdict,
  scriptUnavailableReason,
} from '../../model/notebook-logic';
import { writeFailure } from '../../model/panel-state';
import { StudioGovernanceApiService } from '../../services/studio-governance-api.service';
import { StudioDownloadRefusal, saveDownloadedFile } from '../../services/studio-http.service';
import type { NotebookManifest } from '../../types/governance.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * One notebook reproducibility manifest (W9, launcher protocol 2): what the kernel ACTUALLY ran — image digest against
 * the pin, Python, the package lock, the executed cells in execution order, the engine reads it made — and the script
 * export (executed cells in order) when its bytes were kept. Every hash is shown in full on demand.
 */
@Component({
  selector: 'app-rs-manifest-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule],
  styleUrls: ['../../styles/rs-ops.scss'],
  template: `
    @let m = manifest();
    <article
      class="panel"
      [attr.aria-label]="'Manifest ' + m.sequence"
      [attr.data-testid]="'rs-manifest-' + m.sequence"
    >
      <div class="panel__head">
        <h4>
          Manifest #{{ m.sequence }} <span class="badge">{{ m.kind }}</span>
        </h4>
        <span class="muted small"
          >captured {{ m.capturedAtUtc | rsUtc: 'd MMM y, HH:mm:ss' }} ·
          {{ formatBytes(m.sizeBytes) }}</span
        >
      </div>
      <p
        [class]="image().ok ? 'ok' : 'notice notice--bad bad'"
        [attr.role]="image().ok ? null : 'alert'"
        data-testid="rs-manifest-image"
      >
        {{ image().text }}
      </p>
      <dl class="kv">
        <dt>Image</dt>
        <dd>
          <code>{{ m.imageRef }}</code>
        </dd>
        <dt>Ran digest</dt>
        <dd>
          <code>{{ m.imageDigest || '—' }}</code>
        </dd>
        <dt>Python</dt>
        <dd>{{ m.pythonVersion || '—' }}</dd>
        <dt>Manifest SHA-256</dt>
        <dd>
          <code>{{ m.manifestSha256 }}</code>
        </dd>
        <dt>Package lock SHA-256</dt>
        <dd>
          <code>{{ m.packagesSha256 }}</code>
        </dd>
        <dt>Script SHA-256</dt>
        <dd>
          <code>{{ m.scriptSha256 || '—' }}</code>
        </dd>
        <dt>Executed cells</dt>
        <dd>
          {{ cells().total }}
          @if (cells().failed) {
            <span class="bad">({{ cells().failed }} failed)</span>
          }
        </dd>
        <dt>Engine reads</dt>
        <dd>{{ m.inputs.length }}</dd>
      </dl>
      <div class="row">
        <button
          type="button"
          class="btn"
          [disabled]="!!scriptReason() || downloading()"
          (click)="downloadScript()"
          [attr.aria-describedby]="scriptReason() ? 'rs-mf-noscript-' + m.id : null"
          data-testid="rs-manifest-script"
        >
          {{ downloading() ? 'Downloading…' : 'Download script (.py)' }}
        </button>
        @if (scriptReason(); as r) {
          <span class="small warn" [id]="'rs-mf-noscript-' + m.id">{{ r }}</span>
        }
        @if (downloadError()) {
          <span class="small err" role="alert">{{ downloadError() }}</span>
        }
        @if (downloaded()) {
          <span class="small ok" role="status">{{ downloaded() }}</span>
        }
      </div>

      <details>
        <summary>Package lock ({{ m.packages.length }})</summary>
        <label class="col small">
          Search packages
          <input
            class="input"
            type="search"
            [ngModel]="pkgQuery()"
            (ngModelChange)="pkgQuery.set($event)"
            data-testid="rs-manifest-pkg-search"
          />
        </label>
        <div
          class="tbl-wrap rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Notebook packages"
        >
          <table class="tbl">
            <caption class="sr-only"> Packages </caption>
            <thead>
              <tr>
                <th scope="col">Package</th>
                <th scope="col">Version</th>
              </tr>
            </thead>
            <tbody>
              @for (p of packages(); track p.name) {
                <tr>
                  <th scope="row">{{ p.name }}</th>
                  <td>{{ p.version }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="2" class="muted">No package matches.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>

      <details>
        <summary>Executed cells, in execution order ({{ cells().total }})</summary>
        <div
          class="tbl-wrap rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Executed notebook cells"
        >
          <table class="tbl">
            <caption class="sr-only"> Executed cells </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Notebook</th>
                <th scope="col">Cell</th>
                <th scope="col">Exec</th>
                <th scope="col">Code SHA-256</th>
                <th scope="col">OK</th>
                <th scope="col">At</th>
              </tr>
            </thead>
            <tbody>
              @for (c of m.executedCells; track c.seq) {
                <tr>
                  <th scope="row">{{ c.seq }}</th>
                  <td>{{ c.notebook ?? '—' }}</td>
                  <td>
                    <code>{{ c.cellId ?? '—' }}</code>
                  </td>
                  <td>{{ c.executionCount ?? '—' }}</td>
                  <td>
                    <code [title]="c.codeSha256">{{ c.codeSha256.slice(0, 16) }}…</code>
                  </td>
                  <td [class.bad]="c.ok === false">
                    {{ c.ok === null ? '—' : c.ok ? 'yes' : 'failed' }}
                  </td>
                  <td>{{ c.atUtc ? (c.atUtc | rsUtc: 'HH:mm:ss') : '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7" class="muted">No cell was executed.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>

      <details>
        <summary>Engine reads ({{ m.inputs.length }})</summary>
        <div
          class="tbl-wrap rk-table-wrap"
          tabindex="0"
          role="region"
          aria-label="Notebook engine reads"
        >
          <table class="tbl">
            <caption class="sr-only"> Engine reads </caption>
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Path</th>
                <th scope="col">Status</th>
                <th scope="col">Body SHA-256</th>
                <th scope="col">At</th>
              </tr>
            </thead>
            <tbody>
              @for (i of m.inputs; track $index) {
                <tr>
                  <td>{{ i.method }}</td>
                  <td>
                    <code>{{ i.path }}</code>
                  </td>
                  <td [class.bad]="i.status >= 400">{{ i.status }}</td>
                  <td>
                    <code [title]="i.bodySha256 ?? ''">{{
                      i.bodySha256 ? i.bodySha256.slice(0, 16) + '…' : '—'
                    }}</code>
                  </td>
                  <td>{{ i.atUtc ? (i.atUtc | rsUtc: 'HH:mm:ss') : '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5" class="muted">No engine read was recorded.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    </article>
  `,
})
export class ManifestViewComponent {
  private readonly api = inject(StudioGovernanceApiService);

  readonly manifest = input.required<NotebookManifest>();
  readonly pkgQuery = signal('');
  readonly downloading = signal(false);
  readonly downloadError = signal<string | null>(null);
  readonly downloaded = signal<string | null>(null);

  readonly formatBytes = formatBytes;
  readonly image = computed(() => imageVerdict(this.manifest()));
  readonly cells = computed(() => cellSummary(this.manifest()));
  readonly packages = computed(() =>
    filterPackages(this.manifest().packages ?? [], this.pkgQuery()),
  );
  readonly scriptReason = computed(() => scriptUnavailableReason(this.manifest()));

  downloadScript(): void {
    const m = this.manifest();
    if (this.scriptReason()) return;
    this.downloading.set(true);
    this.downloadError.set(null);
    this.downloaded.set(null);
    this.api.notebookScript(m.sessionId, m.sequence).subscribe({
      next: (f) => {
        this.downloading.set(false);
        saveDownloadedFile(f);
        this.downloaded.set(`Saved ${f.fileName}.`);
      },
      error: (e: unknown) => {
        this.downloading.set(false);
        if (e instanceof StudioDownloadRefusal)
          void e
            .message$()
            .then((r) =>
              this.downloadError.set(r.message ?? 'The engine refused the script export.'),
            );
        else this.downloadError.set(writeFailure(e, 'The script could not be downloaded.').message);
      },
    });
  }
}
