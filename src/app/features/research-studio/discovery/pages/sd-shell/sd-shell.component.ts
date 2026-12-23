import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

import { SdActivityService } from '../../services/sd-activity.service';
import { SdContextService } from '../../services/sd-context.service';

const TABS: RkTab[] = [
  { path: '/research-studio/discover', label: 'Start', exact: true, testId: 'sd-tab-start' },
  { path: '/research-studio/campaigns', label: 'Campaigns', testId: 'sd-tab-campaigns' },
];

/**
 * Strategy discovery (engine module SD; plan §5.19, vision §3 "What it should feel like to use"). The area shell: the
 * header, the module state banner — OFF is the primary state, because every switch ships off —, the tab row and the
 * realtime feed (`SdActivityService`) and switches (`SdContextService`), provided here so every page shares them.
 * Inside a mandate the campaign runner needs no human click: every view is for an observer, and every action is optional.
 */
@Component({
  selector: 'app-sd-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RkTabNavComponent, PageHeaderComponent],
  providers: [SdActivityService, SdContextService],
  styleUrls: ['../../../styles/rs-ops.scss', '../../../intelligence/styles/ri.scss'],
  template: `
    <app-page-header
      title="Strategy discovery"
      subtitle="Shape a rule from typed blocks, search it under a mandate and read what survived — every attempt counted. Inside a mandate nothing waits for you."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="sd-feed">{{
        feedText()
      }}</span>
    </app-page-header>

    @switch (ctx.module().kind) {
      @case ('off') {
        <p class="notice notice--warn" role="status" data-testid="sd-shell-off">
          <span
            ><strong>Strategy discovery is switched off.</strong> Nothing searches, evaluates or
            hands off. The switches are on
            <a routerLink="/research-studio/discover" fragment="sd-switches">Start</a>.</span
          >
        </p>
      }
      @case ('paused') {
        <p class="notice notice--bad" role="status" data-testid="sd-shell-paused">
          <span>Strategy discovery is paused for this organisation: no new evaluation starts.</span>
        </p>
      }
    }

    <rk-tab-nav label="Strategy discovery" [tabs]="tabs" testIdPrefix="sd-tab-" />
    <router-outlet />
  `,
})
export class SdShellComponent {
  readonly ctx = inject(SdContextService);
  readonly activity = inject(SdActivityService);
  readonly tabs = TABS;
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
