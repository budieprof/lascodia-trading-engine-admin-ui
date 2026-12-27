import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';

import {
  StudioDownloadRefusal,
  saveDownloadedFile,
} from '@features/research-studio/services/studio-http.service';
import { writeFailure } from '@features/research-studio/model/panel-state';
import { shortSha } from '@shared/components/research-kit';

import { REPLAY_COST, copyBundle } from '../../model/sd-logic';
import { SdApiService } from '../../services/sd-api.service';
import type { DiscoveryRuleDesignDto } from '../../types/sd.types';

/**
 * The source and its replay manifest, together (vision §3.4 "Download the source and a replay manifest together"):
 * Download the `sd-replay/1` package (sd.build; the manifest digest from its `X-Manifest-SHA256` header) or — where
 * downloads are blocked — Copy the exact stored source with its hashes (and the manifest digest once a download read
 * it; the manifest itself travels only in the package — the engine serves no separate manifest route).
 * Inline styles: used on the builder and the result.
 */
@Component({
  selector: 'app-sd-export',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .sub {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    <div class="row">
      <button
        type="button"
        class="btn btn-sm"
        [disabled]="!canBuild() || downloading()"
        data-testid="sd-export-download"
        (click)="download()"
      >
        {{ downloading() ? 'Downloading…' : 'Download source + replay manifest' }}
      </button>
      <button
        type="button"
        class="btn btn-sm"
        [disabled]="!design().emittedSource || copying()"
        data-testid="sd-export-copy"
        (click)="copy()"
      >
        {{ copied() ? 'Copied' : 'Copy source' }}
      </button>
    </div>
    @if (!canBuild()) {
      <p class="sub">
        The package download needs the permission <code>sd.build</code>; Copy works with sd.read.
      </p>
    } @else {
      <p class="sub" data-testid="sd-export-cost">{{ cost }}</p>
    }
    @if (manifestDigest(); as m) {
      <p class="sub" data-testid="sd-export-manifest">
        Manifest SHA-256 <code [title]="m">{{ short(m) }}</code> (from the package header)
      </p>
    }
    <p class="sub" role="status" data-testid="sd-export-status">{{ status() }}</p>
  `,
})
export class SdExportComponent {
  private readonly api = inject(SdApiService);
  readonly design = input.required<DiscoveryRuleDesignDto>();
  readonly canBuild = input(false);
  readonly cost = REPLAY_COST;
  readonly downloading = signal(false);
  readonly copying = signal(false);
  readonly copied = signal(false);
  readonly status = signal('');
  /** The manifest digest of the last download (the `X-Manifest-SHA256` header). */
  readonly manifestDigest = signal<string | null>(null);

  download(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.status.set('');
    this.api.replayPackage(this.design().designId).subscribe({
      next: (file) => {
        this.downloading.set(false);
        saveDownloadedFile(file);
        this.manifestDigest.set(file.manifestSha256 ?? null);
        this.status.set(
          `Saved ${file.fileName}` +
            (file.sha256 ? ` · SHA-256 ${shortSha(file.sha256, 12)}` : '') +
            (file.manifestSha256 ? ` · manifest ${shortSha(file.manifestSha256, 12)}` : ''),
        );
      },
      error: (e) => {
        this.downloading.set(false);
        if (e instanceof StudioDownloadRefusal)
          void e
            .message$()
            .then((m) => this.status.set(m.message ?? 'The engine refused the download.'));
        else
          this.status.set(`${writeFailure(e, 'The download failed.').message} Use Copy instead.`);
      },
    });
  }

  copy(): void {
    const d = this.design();
    this.copying.set(true);
    this.status.set('');
    const digest = this.manifestDigest();
    this.write(copyBundle(d, digest), !!digest);
  }

  short(h: string): string {
    return shortSha(h, 12);
  }

  private write(text: string, withManifest: boolean): void {
    const done = (ok: boolean) => {
      this.copying.set(false);
      this.copied.set(ok);
      this.status.set(
        ok
          ? withManifest
            ? 'The exact source, its hashes and the manifest digest are on the clipboard.'
            : 'The exact source and its hashes are on the clipboard; the manifest is in the downloaded package.'
          : 'The clipboard is not available in this browser.',
      );
      if (ok) setTimeout(() => this.copied.set(false), 1500);
    };
    if (!navigator.clipboard?.writeText) return done(false);
    navigator.clipboard.writeText(text).then(
      () => done(true),
      () => done(false),
    );
  }
}
