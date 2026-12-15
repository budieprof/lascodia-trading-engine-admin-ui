import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { TabsComponent, type TabItem } from '@shared/components/ui/tabs/tabs.component';
import { MdEpisodesPanelComponent } from '../components/md-episodes-panel.component';
import { MdLiveFallbackPanelComponent } from '../components/md-live-fallback-panel.component';
import { MdReconciliationPanelComponent } from '../components/md-reconciliation-panel.component';
import { MdSettingsPanelComponent } from '../components/md-settings-panel.component';
import { MdViolationsPanelComponent } from '../components/md-violations-panel.component';

const TABS: TabItem[] = [
  { value: 'live', label: 'Live fallback' },
  { value: 'episodes', label: 'Episodes' },
  { value: 'reconciliation', label: 'Reconciliation' },
  { value: 'violations', label: 'Violations' },
  { value: 'settings', label: 'Settings' },
];
const TAB_KEYS = new Set(TABS.map((t) => t.value));

/**
 * Market-data integrity (engine 2026-12-14, runbook `live-price-fallback-and-stream-reconciliation.md`): the live-price
 * fallback — which symbols' live consumers (risk, order validation, signal pricing) read a trusted secondary while the
 * designated source is late, pauses and pins, the episode ledger — and the stream reconciliation that proves stored
 * history came only from each symbol's designated source. Page: `platform.marketdata.integrity.read`; every change:
 * `platform.marketdata.integrity.manage`, with a reason. The tab is in the URL (`?tab=`).
 */
@Component({
  selector: 'app-md-integrity-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageHeaderComponent,
    TabsComponent,
    MdLiveFallbackPanelComponent,
    MdEpisodesPanelComponent,
    MdReconciliationPanelComponent,
    MdViolationsPanelComponent,
    MdSettingsPanelComponent,
  ],
  styleUrls: ['../../../iam/shared/iam-page.scss'],
  styles: [
    `
      .panel {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .btn-ghost {
        color: var(--accent);
        text-decoration: none;
      }
    `,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Market-data integrity"
        subtitle="Live-price fallback while a designated feed is late, and the reconciliation proving stored history came only from each symbol's designated source."
      >
        @if (canSeeSources()) {
          <a class="btn btn-ghost" routerLink="/market-data/sources">Feed health</a>
        }
        @if (canSeeGaps()) {
          <a class="btn btn-ghost" routerLink="/market-data/accepted-gaps">Accepted data gaps</a>
        }
      </app-page-header>

      @if (!canManage()) {
        <p class="note" data-testid="mdi-read-only">
          You can see everything here; pausing, pinning, running a reconciliation, acknowledging or
          resolving violations and changing settings need platform.marketdata.integrity.manage.
        </p>
      }

      <ui-tabs [tabs]="tabs" [activeTab]="tab()" (tabChange)="select($event)">
        <div class="panel" role="tabpanel" [attr.aria-label]="tabLabel()">
          @switch (tab()) {
            @case ('episodes') {
              <app-md-episodes-panel />
            }
            @case ('reconciliation') {
              <app-md-reconciliation-panel (showViolations)="showViolations($event)" />
            }
            @case ('violations') {
              <app-md-violations-panel [initialSeverity]="violationSeverity()" />
            }
            @case ('settings') {
              <app-md-settings-panel />
            }
            @default {
              <app-md-live-fallback-panel />
            }
          }
        </div>
      </ui-tabs>
    </div>
  `,
})
export class MarketDataIntegrityPageComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly tabs = TABS;
  readonly tab = signal(this.initialTab());
  readonly tabLabel = computed(() => TABS.find((t) => t.value === this.tab())?.label ?? '');
  readonly violationSeverity = signal<string | null>(null);

  readonly canManage = computed(() =>
    this.auth.hasPermission(Permission.PlatformMarketdataIntegrityManage),
  );
  readonly canSeeSources = computed(() => this.auth.canSeePath('/market-data/sources'));
  readonly canSeeGaps = computed(() => this.auth.canSeePath('/market-data/accepted-gaps'));

  private initialTab(): string {
    const t = this.route.snapshot.queryParamMap.get('tab') ?? 'live';
    return TAB_KEYS.has(t) ? t : 'live';
  }

  select(tab: string): void {
    if (!TAB_KEYS.has(tab)) return;
    this.tab.set(tab);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'live' ? null : tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  showViolations(severity: string): void {
    this.violationSeverity.set(severity);
    this.select('violations');
  }
}
