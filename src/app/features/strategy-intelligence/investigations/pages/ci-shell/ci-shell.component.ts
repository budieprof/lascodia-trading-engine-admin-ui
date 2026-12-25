import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkPageShellComponent,
  type RkState,
} from '@shared/components/research-kit';

import { INVESTIGATION_AREA } from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';

interface CiTab {
  readonly path: string;
  readonly label: string;
  readonly id: 'list' | 'timeline' | 'ask';
  readonly manage: boolean;
}

const TABS: readonly CiTab[] = [
  { path: '.', label: 'Investigations', id: 'list', manage: false },
  { path: 'strategies', label: 'Strategy timeline', id: 'timeline', manage: false },
  { path: 'ask', label: 'Ask a question', id: 'ask', manage: true },
];

/** Which tab a URL belongs to: an investigation (`:id`) stays under Investigations. */
export function activeTabOf(url: string): CiTab['id'] | null {
  const path = url.split(/[?#]/)[0];
  if (!path.startsWith(INVESTIGATION_AREA)) return null;
  const rest = path.slice(INVESTIGATION_AREA.length).replace(/^\/+|\/+$/g, '');
  if (rest === 'ask') return 'ask';
  if (rest === 'strategies' || rest.startsWith('strategies/')) return 'timeline';
  return 'list';
}

/**
 * SMX SX-6 cross-capability investigations (engine feat/ri 9326a5566, area doc `docs/claude/smx.md` "SX-6"): "why has the
 * strategy weakened, and which investigation deserves the next budget?" — answered by deterministic code across every
 * capability. The area shell owns the page's h1 (research kit §3), a one-sentence lede, the live-feed chip (a health tone:
 * polling is information, never red) and a segmented row of three views; an investigation (`:id`) keeps Investigations
 * current. SMX proposes, never applies: nothing here touches an order, a size or a lifecycle. Route `smx.read`; asking a
 * question `smx.manage`.
 */
@Component({
  selector: 'app-ci-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RkPageShellComponent, RkChipComponent],
  providers: [InvestigationActivityService],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .seg {
        display: flex;
        flex-wrap: wrap;
        gap: 2px;
        margin: 0;
        padding: 3px;
        list-style: none;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 10px;
        width: fit-content;
        max-width: 100%;
      }
      .seg a {
        display: inline-block;
        padding: 4px 12px;
        border-radius: 7px;
        font-size: 12.5px;
        color: var(--text-secondary);
        text-decoration: none;
        white-space: nowrap;
      }
      .seg a:hover {
        color: var(--text-primary);
        background: var(--rk-surface-hover, var(--bg-tertiary));
      }
      .seg a.active {
        color: var(--text-primary);
        background: var(--rk-surface, var(--bg-primary));
        box-shadow:
          0 1px 2px rgba(0, 0, 0, 0.08),
          0 0 0 1px var(--rk-hairline, var(--border));
        font-weight: 600;
      }
      .seg a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 1px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      title="Cross-capability investigations"
      lede="Why a strategy weakened and which investigation deserves the next budget. SMX proposes and never changes an order, a size or a lifecycle."
    >
      <span rkStatus data-testid="ci-feed" role="status"><rk-chip [state]="feed()" /></span>
      <nav aria-label="Cross-capability investigations">
        <ul class="seg">
          @for (t of visibleTabs; track t.id) {
            <li>
              <a
                [routerLink]="t.path"
                [class.active]="active() === t.id"
                [attr.aria-current]="active() === t.id ? 'page' : null"
                [attr.data-testid]="'ci-tab-' + t.id"
                >{{ t.label }}</a
              >
            </li>
          }
        </ul>
      </nav>
      <router-outlet />
    </rk-page-shell>
  `,
})
export class CiShellComponent {
  readonly activity = inject(InvestigationActivityService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** "Ask a question" is offered only with smx.manage (the route is guarded too). */
  readonly visibleTabs = TABS.filter(
    (t) => !t.manage || this.auth.hasPermission(Permission.SmxManage),
  );
  readonly active = signal<CiTab['id'] | null>(activeTabOf(this.router.url));

  /** The feed as a health chip: live ok, polling information ("Refreshing every 10 s"), offline attention. */
  readonly feed = computed<RkState>(() => {
    const m = this.activity.mode();
    return m === 'live'
      ? { tone: 'ok', label: 'Live updates' }
      : m === 'polling'
        ? {
            tone: 'info',
            label: 'Refreshing every 10 s',
            hint: 'The live feed is not connected; the pages re-read every 10 seconds.',
          }
        : { tone: 'warn', label: 'Offline — retrying' };
  });

  constructor() {
    const sub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.active.set(activeTabOf(e.urlAfterRedirects)));
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }
}
