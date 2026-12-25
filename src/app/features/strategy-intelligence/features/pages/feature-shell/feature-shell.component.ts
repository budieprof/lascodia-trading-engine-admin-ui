import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
} from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkTabNavComponent,
  type RkState,
  type RkTab,
} from '@shared/components/research-kit';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { FeatureActivityService } from '../../services/feature-activity.service';
import { FeatureApiService } from '../../services/feature-api.service';
import { FeatureStatusStore } from '../../services/feature-status.store';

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

/** The other SMX areas and the research areas every feature comes from (routes verified in `app.routes.ts`). */
const RELATED = [
  { label: 'Discovery queues', route: '/strategy-intelligence/discovery' },
  { label: 'Strategy dossier', route: '/strategy-intelligence/dossier' },
  { label: 'Execution', route: '/strategy-intelligence/execution' },
  { label: 'Investigations', route: '/strategy-intelligence/investigations' },
  { label: 'Research Studio', route: '/research-studio' },
  { label: 'Symbolic features', route: '/ml-models/symbolic-features' },
] as const;

/** One factory for the area's status store (the shell provides it; a page without the shell makes its own). */
export function provideFeatureStatus() {
  return {
    provide: FeatureStatusStore,
    useFactory: () => new FeatureStatusStore(inject(FeatureApiService)),
  };
}

/**
 * SMX SX-3 feature catalogue (engine feat/sx3 48805af81, area doc `docs/claude/smx.md` "Feature catalogue"): every Studio,
 * symbolic, vector and declared feature with its meaning, lineage, timing class (predictor / diagnostic — decided by code),
 * equivalents (REPORTED, never merged), add/remove evidence, operational history and search accounting. Route `smx.read`;
 * declare and queue an evaluation `smx.manage`; rebuild `smx.admin`. A private study's features are not shown to anyone
 * who cannot open the study (the engine removes them before anything is counted). The shell owns the area's h1, the
 * feed chip and the catalogue's effective switch (read once from `GET status`, shared with every page).
 */
@Component({
  selector: 'app-feature-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RkTabNavComponent, RkPageShellComponent, RkChipComponent],
  providers: [FeatureActivityService, provideFeatureStatus()],
  styles: [
    `
      .related {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 12px;
        margin: 4px 0 0;
        padding: 0;
        list-style: none;
        font-size: 12px;
      }
      .related a {
        color: var(--accent);
        text-decoration: none;
      }
      .related a:hover {
        text-decoration: underline;
      }
      .related a:focus-visible {
        outline: 2px solid var(--rk-focus, var(--accent));
        outline-offset: 2px;
        border-radius: 3px;
      }
      .off {
        margin: 0;
        padding: 8px 12px;
        font-size: 12.5px;
        border: 1px solid color-mix(in srgb, var(--rk-tone-warn) 45%, transparent);
        border-left-width: 3px;
        border-left-color: var(--rk-tone-warn);
        border-radius: 8px;
        background: color-mix(in srgb, var(--rk-tone-warn) 6%, var(--rk-surface-sunken));
      }
      .off a {
        color: var(--accent);
      }
    `,
  ],
  template: `
    <rk-page-shell
      [level]="1"
      eyebrow="Strategy intelligence · SX-3"
      title="Feature catalogue"
      lede="Every feature with its meaning, lineage, timing and evidence — equivalents are reported, never merged. Optional observer views: the catalogue builds itself and nothing waits for you."
      testId="fc-shell"
    >
      <ng-container rkStatus>
        <span data-testid="fc-feed" role="status"><rk-chip [state]="feed()" /></span>
        @if (switchState(); as sw) {
          <span data-testid="fc-switch"><rk-chip [state]="sw" /></span>
        }
      </ng-container>
      <nav rkLede aria-label="Related areas">
        <ul class="related">
          @for (r of related; track r.route) {
            <li>
              <a [routerLink]="r.route">{{ r.label }}</a>
            </li>
          }
        </ul>
      </nav>
      <ng-container rkNotice>
        @if (offText(); as t) {
          <p class="off" role="status" data-testid="fc-shell-off">
            {{ t }} <a routerLink="." data-testid="fc-shell-off-status">See the status</a>
          </p>
        }
      </ng-container>
      <rk-tab-nav label="Feature catalogue" [tabs]="navTabs()" testIdPrefix="fc-tab-" />
      <router-outlet />
    </rk-page-shell>
  `,
})
export class FeatureShellComponent implements OnInit {
  readonly activity = inject(FeatureActivityService);
  readonly store = inject(FeatureStatusStore);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  readonly related = RELATED;
  readonly tabs = TABS.filter((t) => !t.manage || this.auth.hasPermission(Permission.SmxManage));
  /** The area's tabs for the compact row (research kit v2): same routes, labels and test ids. */
  readonly navTabs = computed<RkTab[]>(() =>
    this.tabs.map((t) => ({
      path: t.path,
      label: t.label,
      exact: !!t.exact,
      testId: 'fc-tab-' + t.id,
    })),
  );

  /** The feed is a health chip: polling is the designed fallback (information), never red. */
  readonly feed = computed<RkState>(() => {
    const m = this.activity.mode();
    if (m === 'live') return { tone: 'ok', label: 'Live updates' };
    if (m === 'polling')
      return {
        tone: 'info',
        label: 'Refreshing every 10 s',
        hint: 'Live updates are reconnecting; the pages re-read every 10 seconds meanwhile.',
      };
    return { tone: 'warn', label: 'Offline — retrying' };
  });

  /** The catalogue's effective switch, from the status read (nothing until it answered). */
  readonly switchState = computed<RkState | null>(() => {
    const s = this.store.status();
    if (!s) return null;
    if (!s.platformEnabled) return { tone: 'warn', label: 'Off for the platform' };
    if (!s.enabled) return { tone: 'warn', label: 'Off for this organisation' };
    return { tone: 'ok', label: 'On' };
  });

  readonly offText = computed(() => {
    const s = this.store.status();
    if (!s || (s.platformEnabled && s.enabled)) return null;
    return `The catalogue is off ${!s.platformEnabled ? 'for the platform' : 'for this organisation'} (${s.source}): nothing is built or evaluated, and a declaration or evaluation request is refused.`;
  });

  ngOnInit(): void {
    this.store.ensure();
    const sub = this.activity.changes().subscribe(() => this.store.load(true));
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }
}
