import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { FeatureActivityService } from '../../services/feature-activity.service';

interface Tab {
  path: string;
  label: string;
  id: string;
  exact?: boolean;
  manage?: boolean;
}

const TABS: Tab[] = [
  { path: '.', label: 'Status & coverage', exact: true, id: 'status' },
  { path: 'entries', label: 'Catalogue', id: 'entries' },
  { path: 'equivalences', label: 'Equivalences', id: 'equivalences' },
  { path: 'evaluations', label: 'Evaluations', id: 'evaluations' },
  { path: 'declare', label: 'Declare a feature', id: 'declare', manage: true },
];

/**
 * SMX SX-3 feature catalogue (engine feat/sx3 48805af81, area doc `docs/claude/smx.md` "Feature catalogue"): every Studio,
 * symbolic, vector and declared feature with its meaning, lineage, timing class (predictor / diagnostic — decided by code),
 * equivalents (REPORTED, never merged), add/remove evidence, operational history and search accounting. Route `smx.read`;
 * declare and queue an evaluation `smx.manage`; rebuild `smx.admin`. A private study's features are not shown to anyone
 * who cannot open the study (the engine removes them before anything is counted).
 */
@Component({
  selector: 'app-feature-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageHeaderComponent],
  providers: [FeatureActivityService],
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
      title="Feature catalogue"
      subtitle="Every feature with its meaning, lineage, timing and evidence — equivalents are reported, never merged. Optional observer views: the catalogue builds itself."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="fc-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <nav aria-label="Feature catalogue">
      <ul class="tabs">
        @for (t of tabs; track t.id) {
          <li>
            <a
              [routerLink]="t.path"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: !!t.exact }"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="'fc-tab-' + t.id"
              >{{ t.label }}</a
            >
          </li>
        }
      </ul>
    </nav>
    <router-outlet />
  `,
})
export class FeatureShellComponent {
  readonly activity = inject(FeatureActivityService);
  private readonly auth = inject(AuthService);
  readonly tabs = TABS.filter((t) => !t.manage || this.auth.hasPermission(Permission.SmxManage));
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
