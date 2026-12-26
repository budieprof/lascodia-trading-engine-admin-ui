import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { LayoutPreview } from './layout-preview';

/**
 * C15 · one layout's preview card, shown beside the layout menu's row on hover or focus. Read-only: opening,
 * copying or deleting stay the menu's own buttons. `null` = still loading, said in words.
 */
@Component({
  selector: 'app-layout-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lp" role="status" aria-live="polite" data-testid="layout-preview">
      @if (preview(); as p) {
        <div class="lp-name">{{ p.name }}</div>
        @if (p.state === 'ready') {
          <div class="lp-saved">{{ p.saved }}</div>
          <dl class="lp-lines">
            @for (l of p.lines; track l.label) {
              <dt>{{ l.label }}</dt>
              <dd>{{ l.value }}</dd>
            }
          </dl>
          @for (n of p.notes; track n) {
            <p class="lp-note">{{ n }}</p>
          }
        } @else {
          <p class="lp-note" data-testid="layout-preview-unavailable"
            >Preview unavailable: {{ p.reason }}</p
          >
        }
      } @else {
        <p class="lp-note" data-testid="layout-preview-loading">Reading the layout…</p>
      }
    </div>
  `,
  styles: [
    `
      :host {
        position: fixed;
        left: var(--preview-left);
        top: var(--preview-top);
        max-height: 65vh;
        overflow: auto;
        overflow-wrap: anywhere;
        background: var(--tv-bg);
        color: var(--tv-ink);
        box-shadow: var(--tv-menu-shadow);
        border: 1px solid var(--tv-line);
        border-radius: 6px;
      }
      @media (max-width: 900px) {
        :host {
          position: static;
          flex: none;
          max-height: 26vh;
        }
      }
      .lp {
        width: 260px;
        padding: 8px 10px;
        font-size: 12px;
      }
      .lp-name {
        font-size: 13px;
        font-weight: 600;
      }
      .lp-saved,
      .lp-note {
        margin: 2px 0 6px;
        color: var(--tv-muted, #787b86);
      }
      .lp-lines {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 2px 8px;
        margin: 0;
      }
      .lp-lines dt {
        color: var(--tv-muted, #787b86);
      }
      .lp-lines dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class LayoutPreviewComponent {
  readonly preview = input<LayoutPreview | null>(null);
}
