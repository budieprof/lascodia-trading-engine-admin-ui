import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { RkTabNavComponent, utcStamp, type RkTab } from '@shared/components/research-kit';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { RiFeedStatusComponent } from '../../components/ri-feed-status/ri-feed-status.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type { ResearchPolicy } from '../../types/ri.types';
import type { ResearchRunState } from '../../types/ri-totals.types';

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
  imports: [
    RouterOutlet,
    RouterLink,
    RkTabNavComponent,
    PageHeaderComponent,
    RiFeedStatusComponent,
  ],
  providers: [RiActivityService],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [``],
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
    @if (halt(); as h) {
      <p class="notice notice--bad" role="status" data-testid="ri-shell-halt">
        <span>
          Autonomous deployment is halted{{
            h.deploymentHaltedReason ? ': “' + h.deploymentHaltedReason + '”' : ''
          }}
          @if (h.deploymentHaltedBy || h.deploymentHaltedAtUtc) {
            <span class="small"
              >({{ h.deploymentHaltedBy ? 'by ' + h.deploymentHaltedBy : ''
              }}{{ h.deploymentHaltedAtUtc ? ' ' + stamp(h.deploymentHaltedAtUtc) : '' }})</span
            >
          }
          — no research strategy goes live until it is resumed.
          <a routerLink="deployment" data-testid="ri-shell-halt-link">Autonomous deployment</a>
        </span>
      </p>
    }

    <rk-tab-nav label="Research Intelligence" [tabs]="navTabs()" testIdPrefix="ri-tab-" />

    <router-outlet />
  `,
})
export class RiShellComponent implements OnInit {
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs().map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'ri-tab-' + (t.path === '.' ? 'briefing' : t.path),
    })),
  );
  readonly activity = inject(RiActivityService);
  private readonly api = inject(RiGovernanceApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly policy = signal<ResearchPolicy | null>(null);
  /** Engine gaps/ri `GET run-state` (intel.read): the area's run state; null = not read (the row is advisory). */
  readonly runState = signal<ResearchRunState | null>(null);
  readonly stamp = utcStamp;
  readonly halt = computed(() => (this.runState()?.deploymentHalted ? this.runState() : null));
  readonly tabs = computed(() =>
    TABS.filter((t) => !t.permission || this.auth.hasPermission(t.permission)),
  );

  readonly banner = computed<{ tone: 'warn' | 'bad'; text: string } | null>(() => {
    // The run state answers first (one engine read for the whole row); the policy is the fallback for an older engine.
    const rs = this.runState();
    if (rs) {
      if (rs.globalPaused)
        return {
          tone: 'bad',
          text: 'Research is paused platform-wide (the platform kill switch). Runs stop at their next check; the ledger and memory still record everything.',
        };
      if (!rs.platformAgentsEnabled)
        return {
          tone: 'warn',
          text: 'Research agents are switched off platform-wide (ResearchAgentRuntimeOptions:AgentsEnabled). The ledger and memory still record everything.',
        };
      if (!rs.enabled)
        return {
          tone: 'warn',
          text: 'Research is off for this organisation (standing policy). The exposure ledger keeps recording; agents start when the policy is enabled.',
        };
      if (rs.paused)
        return {
          tone: 'bad',
          text: `Research is paused for this organisation${rs.pausedReason ? `: “${rs.pausedReason}”` : ''}.`,
        };
      return null;
    }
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
    const halt = this.activity.changes('deployment').subscribe(() => this.loadRunState());
    this.destroyRef.onDestroy(() => halt.unsubscribe());
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  private load(): void {
    // The banner is advisory: a failed read leaves it out (each page shows its own state).
    this.api.policy().subscribe({
      next: (r) => this.policy.set(r.status ? r.data : null),
      error: () => undefined,
    });
    this.loadRunState();
  }

  private loadRunState(): void {
    // Advisory: a failed read leaves the row out (an older engine answers 404 → the policy banner stands).
    this.api.runState().subscribe({
      next: (r) => this.runState.set(r.status ? r.data : null),
      error: () => this.runState.set(null),
    });
  }
}
