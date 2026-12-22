import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { type StudioEntry, entryQueryParams } from '../../research-studio.entry';

/** The one visible label of every entry into the Studio (console UX 2026-12-22: it used to have five). */
export const ENTRY_LABEL = 'Study in Research Studio';
/** What a person without `studio.edit` sees instead — visible text, not only a tooltip. */
export const ENTRY_LABEL_READ_ONLY = 'Open Research Studio (read only)';

/** "for GBPUSD H4, feature 12" — the context a screen reader hears after the visible label. Pure. */
export function entryContext(e: StudioEntry): string {
  const parts: string[] = [];
  const market = [e.symbol, e.timeframe].filter(Boolean).join(' ');
  if (market) parts.push(`for ${market}`);
  if (e.featureId != null) parts.push(`feature ${e.featureId}`);
  if (e.backtestId != null) parts.push(`backtest ${e.backtestId}`);
  if (e.trainingRunId != null) parts.push(`training run ${e.trainingRunId}`);
  if (e.strategyId != null && e.backtestId == null) parts.push(`strategy ${e.strategyId}`);
  return parts.join(', ');
}

/**
 * A link into Research Studio from another page, opening a prefilled "New study" (with `studio.edit`) or the studies
 * list (read only). Shown only to people who may read the studio. One pattern everywhere (research kit §3): a global
 * `.btn btn-sm` secondary in headers and action rows (`variant="button"`), the same smaller button as a row action
 * (`variant="link"`). The visible text is always "Study in Research Studio" — or, read only, "Open Research Studio
 * (read only)" — and the accessible name starts with it, then names the context (label-in-name).
 */
@Component({
  selector: 'app-rs-entry-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <a
        class="btn btn-sm btn-secondary rs-entry"
        [class.rs-entry--row]="variant() === 'link'"
        routerLink="/research-studio"
        [queryParams]="params()"
        [attr.aria-label]="ariaLabel()"
        [title]="hint()"
        data-testid="rs-entry-link"
        ><span class="glyph" aria-hidden="true">⚗</span>{{ text() }}</a
      >
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        min-width: 0;
      }
      .rs-entry {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        text-decoration: none;
        white-space: nowrap;
      }
      .rs-entry--row {
        min-height: 22px;
        padding: 1px 7px;
        font-size: 0.75rem;
      }
      .glyph {
        font-size: 0.9em;
        color: var(--accent);
      }
    `,
  ],
})
export class StudioEntryLinkComponent {
  private readonly auth = inject(AuthService);

  readonly entry = input.required<StudioEntry>();
  /**
   * Kept for template compatibility; ignored — the label is fixed (console UX 2026-12-22) so the Studio entry reads the
   * same on every page.
   */
  readonly label = input<string | null>(null);
  /** `button` in a header or action row, `link` as a row action (smaller). */
  readonly variant = input<'button' | 'link'>('button');

  readonly visible = computed(() => this.auth.hasPermission(Permission.StudioRead));
  readonly canCreate = computed(() => this.auth.hasPermission(Permission.StudioEdit));
  readonly text = computed(() => (this.canCreate() ? ENTRY_LABEL : ENTRY_LABEL_READ_ONLY));
  readonly params = computed(() => (this.canCreate() ? entryQueryParams(this.entry()) : {}));
  readonly hint = computed(() =>
    this.canCreate()
      ? 'Opens a private study prefilled from this page — nothing is created until you press Create'
      : 'Opens the studies list; creating a study needs the studio.edit permission',
  );
  readonly ariaLabel = computed(() => {
    const ctx = this.canCreate() ? entryContext(this.entry()) : '';
    return ctx ? `${this.text()} ${ctx}` : this.text();
  });
}
