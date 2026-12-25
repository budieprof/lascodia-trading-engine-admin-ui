import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

import { RkTabNavComponent, type RkTab } from '@shared/components/research-kit';

import { SWITCH_LABELS } from '../../model/lab.logic';
import { LabActivityService, LabContextService } from '../../services/lab-context.service';

const TABS: RkTab[] = [
  {
    path: '/research-studio/lab',
    label: 'Investigations',
    exact: true,
    testId: 'lab-tab-investigations',
  },
  { path: '/research-studio/lab/synthetic-sets', label: 'Synthetic sets', testId: 'lab-tab-sets' },
];

/**
 * Alpha Research Laboratory (engine plan §5.12). The area shell: the header, the module state — NOT AVAILABLE YET while the
 * engine does not serve `alpha-lab/*`, OFF while the effective master switch is off (everything ships off), PAUSED —, the
 * tab row, and the area services every page shares. Inside a mandate investigations run from trigger to decision with no
 * human action: every view here is for an optional observer, and the only actions are stopping work and the switches.
 */
@Component({
  selector: 'app-lab-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RkTabNavComponent],
  providers: [LabActivityService, LabContextService],
  styleUrls: ['../../../styles/rs-ops.scss', '../../../intelligence/styles/ri.scss'],
  // A compact area band (kit: one title, the feed state, one line) instead of the tall page header.
  styles: [
    `
      .lab-band {
        margin: 0 0 8px;
      }
      .lab-band-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 12px;
      }
      .lab-band-title {
        margin: 0;
        font-size: 20px;
        font-weight: 650;
        line-height: 1.25;
      }
      .lab-band-lede {
        margin: 2px 0 0;
        font-size: 13px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <header class="lab-band">
      <div class="lab-band-row">
        <h1 class="lab-band-title">Alpha Research Laboratory</h1>
        <span
          class="pill"
          [class]="'pill tone-' + feedTone()"
          role="status"
          data-testid="lab-feed"
          >{{ feedText() }}</span
        >
      </div>
      <p class="lab-band-lede">
        Where an effect was lost and how well the evaluator finds one — it runs on its own inside a
        mandate; nothing here waits for you.
      </p>
    </header>

    @switch (ctx.module().kind) {
      @case ('unavailable') {
        <p class="notice notice--info" role="status" data-testid="lab-shell-unavailable">
          <span
            ><strong>Not available yet.</strong> This engine does not serve the laboratory. The page
            checks again every minute — nothing to do.</span
          >
        </p>
      }
      @case ('off') {
        <p class="notice notice--warn" role="status" data-testid="lab-shell-off">
          <span
            ><strong>The laboratory is switched off.</strong> Nothing evaluates; stored records stay
            readable. The switches are on
            <a routerLink="/research-studio/lab" fragment="lab-switches">Investigations</a>.</span
          >
        </p>
      }
      @case ('unknown') {
        <p class="notice notice--warn" role="alert" data-testid="lab-shell-unknown">
          <span
            ><strong>Could not read the laboratory switches</strong> — whether it is on is unknown.
            {{ ctx.module().message ?? '' }}</span
          >
          <button
            type="button"
            class="btn btn-sm"
            (click)="ctx.load()"
            data-testid="lab-shell-retry"
          >
            Retry
          </button>
        </p>
      }
      @case ('paused') {
        <p class="notice notice--bad" role="status" data-testid="lab-shell-paused">
          <span
            ><strong>The laboratory is paused for this organisation:</strong> no investigation
            starts and no new evaluation begins.</span
          >
        </p>
      }
      @case ('on') {
        @if (capabilitiesOff().length) {
          <p class="notice notice--info" role="status" data-testid="lab-shell-capabilities">
            <span>Switched off: {{ capabilitiesOff() }}.</span>
          </p>
        }
      }
    }

    <rk-tab-nav label="Alpha Research Laboratory" [tabs]="tabs" testIdPrefix="lab-tab-" />
    <router-outlet />
  `,
})
export class LabShellComponent {
  readonly ctx = inject(LabContextService);
  readonly activity = inject(LabActivityService);
  readonly feedText = computed(() => {
    // While the engine does not serve the laboratory, the one cadence that matters is the minute re-probe.
    if (this.ctx.module().kind === 'unavailable') return 'Checking every minute';
    const m = this.activity.mode();
    return m === 'live'
      ? 'Live updates'
      : m === 'polling'
        ? 'Refreshing every 15 s'
        : 'Offline — refreshing every 15 s';
  });
  readonly feedTone = computed(() => {
    if (this.ctx.module().kind === 'unavailable') return 'neutral';
    const m = this.activity.mode();
    return m === 'live' ? 'ok' : m === 'polling' ? 'warn' : 'bad';
  });
  readonly tabs = TABS;
  readonly capabilitiesOff = computed(() =>
    this.ctx
      .module()
      .capabilitiesOff.map((k) => SWITCH_LABELS[k])
      .join(', '),
  );
}
