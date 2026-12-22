import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { InvestigationActivityService } from '../../services/investigation-activity.service';

const TABS = [
  { path: '.', label: 'Investigations', exact: true, id: 'list', manage: false },
  { path: 'strategies', label: 'Strategy timeline', id: 'timeline', manage: false },
  { path: 'ask', label: 'Ask a question', id: 'ask', manage: true },
];

/**
 * SMX SX-6 cross-capability investigations (engine feat/ri 9326a5566, area doc `docs/claude/smx.md` "SX-6"): "why has the
 * strategy weakened, and which investigation deserves the next budget?" — answered by deterministic code across every
 * capability. The diagnosed cause (SX-4's situation), the evidence it requires (present / missing), the actions applied
 * within authority and their effects, the Director's next budget, the justification of a changed conclusion, the Critic's
 * check and ONE stitched timeline. SMX proposes, never applies: nothing here touches an order, a size or a lifecycle.
 * Route `smx.read`; asking a question `smx.manage`.
 */
@Component({
  selector: 'app-ci-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageHeaderComponent],
  providers: [InvestigationActivityService],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  styles: [
    `
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        border-bottom: 1px solid var(--border);
        margin: 4px 0 12px;
        padding: 0;
        list-style: none;
      }
      .tabs a {
        display: inline-block;
        padding: 6px 10px;
        color: var(--text-secondary);
        text-decoration: none;
        border-bottom: 2px solid transparent;
      }
      .tabs a.active {
        color: var(--text-primary, inherit);
        border-bottom-color: var(--accent, #2563eb);
        font-weight: 600;
      }
    `,
  ],
  template: `
    <app-page-header
      title="Cross-capability investigations"
      subtitle="Why a strategy weakened and which investigation deserves the next budget — the cause, the evidence it requires, the actions within authority and one timeline across every capability. Proposals only: nothing here changes an order, a size or a strategy's lifecycle."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="ci-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <nav aria-label="Cross-capability investigations">
      <ul class="tabs">
        @for (t of visibleTabs; track t.id) {
          <li>
            <a
              [routerLink]="t.path"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: !!t.exact }"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="'ci-tab-' + t.id"
              >{{ t.label }}</a
            >
          </li>
        }
      </ul>
    </nav>
    <router-outlet />
  `,
})
export class CiShellComponent {
  readonly activity = inject(InvestigationActivityService);
  private readonly auth = inject(AuthService);
  /** "Ask a question" is offered only with smx.manage (the route is guarded too). */
  readonly visibleTabs = TABS.filter(
    (t) => !t.manage || this.auth.hasPermission(Permission.SmxManage),
  );
  readonly feedText = computed(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? 'Live updates'
      : m === 'polling'
        ? 'Refreshing every 10 s'
        : 'Offline — retrying';
  });
  readonly feedTone = computed(() => {
    const m = this.activity.mode();
    return m === 'live' ? 'ok' : m === 'polling' ? 'warn' : 'bad';
  });
}
