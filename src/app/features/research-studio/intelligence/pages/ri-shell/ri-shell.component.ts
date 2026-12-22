import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { RiFeedStatusComponent } from '../../components/ri-feed-status/ri-feed-status.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type { ResearchPolicy } from '../../types/ri.types';

interface Tab {
  path: string;
  label: string;
  exact?: boolean;
  permission?: string;
}

const TABS: Tab[] = [
  { path: '.', label: 'Briefing', exact: true },
  { path: 'programmes', label: 'Programmes & mandates' },
  { path: 'agents', label: 'Agent activity' },
  { path: 'findings', label: 'Findings' },
  { path: 'freshness', label: 'Freshness' },
  { path: 'dependencies', label: 'Dependencies' },
  { path: 'proposals', label: 'Proposals' },
  { path: 'performance', label: 'Research performance' },
  { path: 'deployment', label: 'Autonomous deployment' },
  { path: 'imports', label: 'Imports' },
  { path: 'descriptors', label: 'Descriptors' },
  { path: 'related', label: 'Related work' },
  { path: 'benchmark', label: 'Benchmark' },
  { path: 'design', label: 'Design & critique' },
  { path: 'stops', label: 'Stops & reopening' },
  { path: 'decisions', label: 'Decisions' },
  { path: 'method', label: 'Method learning' },
  { path: 'boundary-checks', label: 'Decision boundary' },
  { path: 'sealing', label: 'Sealing', permission: Permission.IntelAdmin },
  { path: 'admin', label: 'Admin', permission: Permission.IntelAdmin },
];

/**
 * Research Intelligence inside Research Studio (engine module RI; plan §10, FR-16/FR-17). The research system runs with
 * nobody watching: every view here is for an OPTIONAL observer, and every action is an optional override or a kill
 * switch — nothing in the research flow waits for it. The shell holds the area's navigation, the standing policy's
 * state (off / paused / platform switch) and the realtime feed (`RiActivityService`, provided here so every page shares
 * one subscription and one safety poll).
 */
@Component({
  selector: 'app-ri-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageHeaderComponent, RiFeedStatusComponent],
  providers: [RiActivityService],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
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
        border-radius: 6px 6px 0 0;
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
      title="Research Intelligence"
      subtitle="Autonomous research: agents, findings and unseen history. Optional observer views — nothing waits for you."
    >
      <app-ri-feed-status [mode]="activity.mode()" />
    </app-page-header>

    @if (banner(); as b) {
      <p
        class="notice"
        [class]="'notice notice--' + b.tone"
        role="status"
        data-testid="ri-shell-banner"
      >
        <span>{{ b.text }}</span>
      </p>
    }

    <nav aria-label="Research Intelligence">
      <ul class="tabs">
        @for (t of tabs(); track t.path) {
          <li>
            <a
              [routerLink]="t.path"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: !!t.exact }"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="'ri-tab-' + (t.path === '.' ? 'briefing' : t.path)"
              >{{ t.label }}</a
            >
          </li>
        }
      </ul>
    </nav>

    <router-outlet />
  `,
})
export class RiShellComponent implements OnInit {
  readonly activity = inject(RiActivityService);
  private readonly api = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly policy = signal<ResearchPolicy | null>(null);
  readonly tabs = computed(() =>
    TABS.filter((t) => !t.permission || this.auth.hasPermission(t.permission)),
  );

  readonly banner = computed<{ tone: 'warn' | 'bad'; text: string } | null>(() => {
    const p = this.policy();
    if (!p) return null;
    if (p.effective && !p.effective.platformEnabled)
      return {
        tone: 'warn',
        text: 'Research agents are switched off platform-wide (ResearchAgentRuntimeOptions:AgentsEnabled). The ledger and memory still record everything.',
      };
    if (!p.enabled)
      return {
        tone: 'warn',
        text: 'Research is off for this organisation (standing policy). The exposure ledger keeps recording; agents start when the policy is enabled.',
      };
    if (p.paused)
      return {
        tone: 'bad',
        text: `Research is paused for this organisation${p.pausedReason ? `: “${p.pausedReason}”` : ''}.`,
      };
    return null;
  });

  ngOnInit(): void {
    this.load();
    const sub = this.activity.changes('admin').subscribe(() => this.load());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  private load(): void {
    // The banner is advisory: a failed read leaves it out (each page shows its own state).
    this.api.policy().subscribe({
      next: (r) => this.policy.set(r.status ? r.data : null),
      error: () => undefined,
    });
  }
}
