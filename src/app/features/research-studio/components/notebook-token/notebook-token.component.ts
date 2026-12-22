import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';

import type { RequestedNotebook } from '../../research-studio.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * The one-time answer of a notebook request: the access token and (when the server has a notebook gateway) the full
 * URL with the token. The engine stores only the token's hash, so this is the only time it can be read — say so.
 */
@Component({
  selector: 'app-notebook-token',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe],
  template: `
    @let n = notebook();
    <div class="once" role="group" aria-label="Notebook access token">
      <p class="once__warn">
        <strong>Shown once.</strong> Copy the access token now — the engine keeps only its hash and
        cannot show it again. Anyone with it can open notebook #{{ n.id }} until it ends ({{
          n.expiresAtUtc | rsUtc: 'd MMM y, HH:mm'
        }}).
      </p>
      <div class="row">
        <span class="lbl">Access token</span>
        <code class="val">{{ n.accessToken }}</code>
        <button type="button" class="btn" (click)="copy('token', n.accessToken)">
          {{ copied() === 'token' ? 'Copied' : 'Copy' }}
        </button>
      </div>
      @if (n.urlWhenRunning) {
        <div class="row">
          <span class="lbl">URL</span>
          <code class="val">{{ n.urlWhenRunning }}</code>
          <button type="button" class="btn" (click)="copy('url', n.urlWhenRunning)">
            {{ copied() === 'url' ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <p class="muted small">
          The URL opens once the session is Running (the Notebooks tab shows its status and expiry).
        </p>
      } @else {
        <p class="muted small">
          This server has no notebook gateway URL configured; open the notebook where your launcher
          serves it and give this token.
        </p>
      }
      <button type="button" class="btn" (click)="dismissed.emit()">I have copied it — hide</button>
    </div>
  `,
  styles: [
    `
      .once {
        border: 1px solid var(--warning, #c90);
        border-radius: 8px;
        padding: 10px 12px;
        margin: 8px 0;
      }
      .once__warn {
        margin: 0 0 8px;
      }
      .row {
        display: flex;
        gap: 8px;
        align-items: center;
        margin-bottom: 6px;
        flex-wrap: wrap;
      }
      .lbl {
        font-size: 0.8rem;
        color: var(--text-tertiary);
        min-width: 90px;
      }
      .val {
        word-break: break-all;
        flex: 1;
        min-width: 0;
        font-size: 0.82rem;
      }
      .muted {
        color: var(--text-tertiary);
      }
      .small {
        font-size: 0.78rem;
      }
    `,
  ],
})
export class NotebookTokenComponent {
  readonly notebook = input.required<RequestedNotebook>();
  readonly dismissed = output<void>();
  readonly copied = signal<'token' | 'url' | null>(null);

  copy(which: 'token' | 'url', text: string): void {
    void navigator.clipboard?.writeText(text).then(
      () => {
        this.copied.set(which);
        setTimeout(() => {
          if (this.copied() === which) this.copied.set(null);
        }, 1500);
      },
      () => undefined,
    );
  }
}
