import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';

import { ExecutionActivityService } from '../../services/execution-activity.service';

const TABS = [
  { path: '.', label: 'Status', exact: true, id: 'status' },
  { path: 'chains', label: 'Execution chains', id: 'chains' },
  { path: 'strategy', label: 'Strategy decomposition', id: 'strategy' },
  { path: 'divergences', label: 'Divergences', id: 'divergences' },
  { path: 'routes', label: 'Routes to research', id: 'routes' },
  { path: 'replay', label: 'Cost replay', id: 'replay' },
];

/**
 * SMX SX-5 Execution Intelligence (engine feat/sx5 51ada99af, area doc `docs/claude/smx.md` "SX-5 · Execution
 * Intelligence"): the gap between the research cost assumptions and realised execution — per-order chains (decision →
 * quote → claim → submission → acknowledgement → fill, each with its clock), the exact cost decomposition (spread +
 * delay + slippage + commission), divergences with their materiality evidence, routes to RI questions, the strategy-health
 * input and the cost-only replay. STRICTLY READ-SIDE: nothing here places, changes or sizes an order or changes a
 * strategy. Route `smx.read`; running the pass now `smx.admin`.
 */
@Component({
  selector: 'app-ei-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageHeaderComponent],
  providers: [ExecutionActivityService],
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
      title="Execution intelligence"
      subtitle="Where realised execution departs from the research cost assumptions — decomposed exactly, routed to research. Read-side only: nothing here changes an order or a strategy."
    >
      <span class="pill" [class]="'pill tone-' + feedTone()" role="status" data-testid="ei-feed">{{
        feedText()
      }}</span>
    </app-page-header>
    <nav aria-label="Execution intelligence">
      <ul class="tabs">
        @for (t of tabs; track t.id) {
          <li>
            <a
              [routerLink]="t.path"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: !!t.exact }"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="'ei-tab-' + t.id"
              >{{ t.label }}</a
            >
          </li>
        }
      </ul>
    </nav>
    <router-outlet />
  `,
})
export class EiShellComponent {
  readonly activity = inject(ExecutionActivityService);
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
