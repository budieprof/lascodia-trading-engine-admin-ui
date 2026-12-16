import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { type StudioEntry, entryQueryParams } from '../../research-studio.entry';

/**
 * A link into Research Studio from another ML page, opening a prefilled "New study" (with `studio.edit`) or the
 * studies list (read only). Shown only to people who may read the studio.
 */
@Component({
  selector: 'app-rs-entry-link',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (visible()) {
      <a
        [class]="variant() === 'button' ? 'btn btn-secondary rs-entry' : 'rs-entry rs-entry--link'"
        routerLink="/research-studio"
        [queryParams]="params()"
        [attr.aria-label]="ariaLabel()"
        [title]="hint()"
        >{{ label() }}</a
      >
    }
  `,
  styles: [
    `
      .btn {
        display: inline-flex;
        align-items: center;
        padding: 6px 12px;
        border-radius: var(--radius-sm, 6px);
        border: 1px solid var(--border);
        background: var(--bg-secondary, transparent);
        color: var(--text-primary, inherit);
        font-size: 13px;
        font-weight: 500;
        text-decoration: none;
        white-space: nowrap;
      }
      .btn:hover {
        border-color: var(--accent, #0071e3);
      }
      .rs-entry--link {
        color: var(--accent, #0071e3);
        font-size: 0.8rem;
        text-decoration: none;
        white-space: nowrap;
      }
      .rs-entry--link:hover {
        text-decoration: underline;
      }
      .rs-entry:focus-visible {
        outline: 2px solid var(--accent, #0071e3);
        outline-offset: 2px;
      }
    `,
  ],
})
export class StudioEntryLinkComponent {
  private readonly auth = inject(AuthService);

  readonly entry = input.required<StudioEntry>();
  readonly label = input('Research Studio');
  readonly variant = input<'button' | 'link'>('button');

  readonly visible = computed(() => this.auth.hasPermission(Permission.StudioRead));
  readonly canCreate = computed(() => this.auth.hasPermission(Permission.StudioEdit));
  readonly params = computed(() => (this.canCreate() ? entryQueryParams(this.entry()) : {}));
  readonly hint = computed(() =>
    this.canCreate()
      ? 'Open a private Research Studio study prefilled from this page (nothing is created until you press Create)'
      : 'Open Research Studio (read only)',
  );
  readonly ariaLabel = computed(() => {
    const e = this.entry();
    const what = [e.symbol, e.timeframe].filter(Boolean).join(' ');
    return `${this.label()}${what ? ` for ${what}` : ''}${e.featureId ? `, feature ${e.featureId}` : ''}`;
  });
}
