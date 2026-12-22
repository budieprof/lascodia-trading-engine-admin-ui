import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Location } from '@angular/common';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { CommandPaletteService } from '@shared/components/command-palette/command-palette.service';
import { WallModeService } from '@core/wall-mode/wall-mode.service';
import { AssistantDockService } from '@core/assistant/assistant-dock.service';
import { AccountScopePillComponent } from '@core/scope/account-scope-pill.component';
import { NotificationBellComponent } from './notification-bell.component';
import { OrgSwitcherComponent } from './org-switcher.component';
import { TenantBrandingService } from '@core/branding/tenant-branding.service';
import { LucideDynamicIcon } from '@lucide/angular';
import { navIcon } from '../sidebar/nav-icons';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [
    OrgSwitcherComponent,
    AccountScopePillComponent,
    NotificationBellComponent,
    LucideDynamicIcon,
  ],
  template: `
    <header class="header" role="banner">
      <div class="header-left">
        <button
          type="button"
          class="menu-btn"
          aria-label="Open navigation menu"
          [attr.aria-expanded]="mobileNavOpen()"
          (click)="openMobileNav.emit()"
        >
          <span aria-hidden="true">☰</span>
        </button>
        <button
          type="button"
          class="icon-btn back-btn"
          (click)="goBack()"
          [disabled]="!canGoBack()"
          aria-label="Go back to previous page"
          title="Back"
        >
          <span aria-hidden="true">←</span>
        </button>
        <h2 class="header-title">{{ branding.displayName() ?? 'Admin Console' }}</h2>
      </div>

      <div class="header-center">
        <button
          type="button"
          class="search-trigger"
          (click)="onSearch()"
          aria-keyshortcuts="Meta+K Control+K"
        >
          <svg
            class="search-icon"
            [lucideIcon]="icons.Search"
            [size]="16"
            [strokeWidth]="2"
            aria-hidden="true"
          ></svg>
          <span class="search-text">Search…</span>
          <span class="search-shortcut" aria-hidden="true">
            <kbd>{{ modKey }}</kbd><kbd>K</kbd>
          </span>
        </button>
      </div>

      <div class="header-right">
        <app-org-switcher />
        <app-account-scope-pill />
        <!-- The feed (GET admin/notifications/feed) needs access.operator: without it the bell only polled refusals. -->
        @if (canSeeNotifications()) {
          <app-notification-bell />
        }
        <!-- The assistant's launcher, docked here (research kit 2026-12-22): the floating bubble it replaces covered
             page content in the bottom-right corner of every page. ⌘/ toggles it too. -->
        <button
          type="button"
          class="ask-btn"
          data-testid="header-ask"
          (click)="assistantDock.requestOpen()"
          [attr.aria-expanded]="assistantDock.open()"
          aria-label="Ask the assistant"
          title="Ask the assistant about this page (⌘/)"
        >
          <span class="ask-glyph" aria-hidden="true">✦</span><span class="ask-label">Ask</span>
        </button>
        @if (auth.user(); as user) {
          <!-- No aria-label: a plain div has no role that may carry one (axe aria-prohibited-attr), so a
               reader could skip it. The visible name follows a visually hidden "Signed in as". -->
          <div class="user-pill">
            <!--
              Optional-chained: a session restored from an older token shape, or a user record
              without a last name, threw "charAt of undefined" from the header on EVERY change
              detection pass — which spammed the global error handler on every page.
            -->
            <div class="user-avatar" aria-hidden="true">
              {{ (user.firstName || user.email || '?').charAt(0)
              }}{{ (user.lastName || '').charAt(0) }}
            </div>
            <span class="sr-only">Signed in as </span>
            <span class="user-name">{{ user.firstName || user.email }}</span>
          </div>
        }
        <button
          type="button"
          class="icon-btn wall-btn"
          (click)="wallMode.toggle()"
          [attr.aria-pressed]="wallMode.enabled()"
          aria-label="Toggle wall mode"
          title="Wall mode (kiosk view) · Esc to exit"
        >
          <span aria-hidden="true">{{ wallMode.enabled() ? '⛶' : '⛶' }}</span>
        </button>
        <button
          type="button"
          class="icon-btn logout"
          (click)="onLogout()"
          aria-label="Sign out"
          title="Sign out"
        >
          <span aria-hidden="true">⏻</span>
        </button>
      </div>
    </header>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .header {
        height: 56px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 var(--space-6);
        border-bottom: 1px solid var(--border);
        background: var(--bg-primary);
        position: sticky;
        top: 0;
        z-index: 50;
      }

      .header-left {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }

      .menu-btn {
        display: none;
        width: 36px;
        height: 36px;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: var(--text-secondary);
        font-size: 18px;
        cursor: pointer;
        align-items: center;
        justify-content: center;
      }
      .menu-btn:hover {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .menu-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }

      @media (max-width: 768px) {
        .menu-btn {
          display: inline-flex;
        }
      }

      .header-title {
        font-size: var(--text-base);
        font-weight: var(--font-semibold);
        color: var(--text-primary);
        margin: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .header-center {
        flex: 1;
        display: flex;
        justify-content: center;
        padding: 0 var(--space-3);
      }

      .search-trigger {
        display: flex;
        align-items: center;
        gap: 10px;
        height: 38px;
        padding: 0 6px 0 14px;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
        color: var(--text-tertiary);
        font-size: var(--text-sm);
        font-family: inherit;
        cursor: pointer;
        min-width: 280px;
        box-shadow: inset 0 1px 0 color-mix(in srgb, #fff 4%, transparent);
        transition:
          border-color var(--dur-fast) ease,
          background var(--dur-fast) ease,
          box-shadow var(--dur-fast) ease,
          color var(--dur-fast) ease;
      }

      .search-trigger:hover {
        border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
        background: var(--bg-primary);
        color: var(--text-secondary);
        box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 10%, transparent);
      }
      .search-trigger:focus-visible,
      .logout-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }

      .search-icon {
        flex: none;
        color: var(--text-secondary);
      }

      .search-text {
        flex: 1;
        text-align: left;
      }

      .search-shortcut {
        display: inline-flex;
        gap: 3px;
      }
      .search-shortcut kbd {
        display: inline-grid;
        place-items: center;
        min-width: 22px;
        height: 24px;
        padding: 0 6px;
        font-family: inherit;
        font-size: 11px;
        font-weight: var(--font-medium);
        color: var(--text-secondary);
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-bottom-width: 2px;
        border-radius: 7px;
      }

      .header-right {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-3);
      }

      .user-pill {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        padding: 4px 12px 4px 4px;
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
      }

      .user-avatar {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--accent);
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: var(--font-semibold);
      }

      .user-name {
        white-space: nowrap;
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        color: var(--text-primary);
      }

      .icon-btn,
      .ask-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 32px;
        padding: 0 12px 0 10px;
        border-radius: 16px;
        border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
        background: color-mix(in srgb, var(--accent) 10%, transparent);
        color: var(--accent);
        font: inherit;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
        cursor: pointer;
        flex-shrink: 0;
      }
      .ask-btn:hover {
        background: color-mix(in srgb, var(--accent) 16%, transparent);
      }
      .ask-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .ask-btn[aria-expanded='true'] {
        background: var(--accent);
        color: #fff;
      }
      .ask-glyph {
        font-size: 15px;
        line-height: 1;
      }
      .logout-btn {
        width: 36px;
        height: 36px;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: var(--text-secondary);
        font-size: 18px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }
      .icon-btn:hover {
        background: var(--bg-tertiary);
        color: var(--text-primary);
      }
      .icon-btn[aria-pressed='true'] {
        background: var(--accent);
        color: white;
      }
      .icon-btn[aria-pressed='true']:hover {
        background: var(--accent-hover, var(--accent));
      }
      .icon-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }
      .icon-btn:disabled {
        opacity: 0.3;
        cursor: default;
      }
      .icon-btn:disabled:hover {
        background: transparent;
        color: var(--text-secondary);
      }
      .back-btn {
        font-size: 20px;
      }
      .icon-btn.logout:hover,
      .logout-btn:hover {
        background: var(--bg-tertiary);
        color: var(--loss);
      }

      /* Tablet widths. The full header — a 240px search box, the account pill as wide as its
         longest option, the operator's name — needs ~990px; on a 712px or 800px portrait screen it
         ran past the edge, the whole page panned sideways, and the Ask button (fixed to the right
         edge of that wider page) sat off-screen. The search box keeps its icon below 1025px, and
         below 1280px the name goes (the avatar stays) and the spacing tightens; the account pill
         compacts itself. Desktop, 1280px and up, is unchanged. */
      @media (max-width: 1279.98px) {
        .header {
          padding: 0 var(--space-4);
        }
        .header-left,
        .header-right {
          gap: var(--space-2);
        }
        .user-pill {
          padding: 4px;
        }
        .user-name {
          display: none;
        }
      }

      @media (max-width: 1024px) {
        /* An icon now: it no longer needs a third of the header, which the title can use. */
        .header-center {
          flex: none;
        }
        .search-trigger {
          min-width: auto;
          padding: 0 11px;
        }
        .search-shortcut {
          display: none;
        }
        /* Visually hidden, not display:none: it is the button's accessible name (its label must contain the
           visible text — axe label-content-name-mismatch — so the button carries no aria-label). */
        .search-text {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip-path: inset(50%);
          white-space: nowrap;
        }
      }

      /* Phones. A staff header carries menu, back, search, organisation, account scope, bell,
         avatar, wall mode and sign-out: at 390px that was ~470px, so every page panned sideways
         and the menu and back buttons were squeezed to 16px and overlapped. Wall mode (a kiosk
         view) and the avatar (decoration) leave, the back arrow gives way to the phone's own back
         gesture and the console title to the page's own heading, the controls stop shrinking,
         and the two pills shorten their text instead. */
      @media (max-width: 600px) {
        .header {
          padding: 0 var(--space-3);
        }
        .header-left,
        .header-right {
          gap: var(--space-1);
        }
        /* Sized by its (capped) contents: allowed to shrink, it slid under the search icon. */
        .header-right {
          flex: none;
        }
        .menu-btn,
        .search-trigger,
        .header-right > .icon-btn {
          flex-shrink: 0;
        }
        .ask-label {
          display: none;
        }
        .back-btn,
        .header-title,
        .wall-btn,
        .user-pill {
          display: none;
        }
      }
    `,
  ],
})
export class HeaderComponent {
  auth = inject(AuthService);
  /** The organisation's display name replaces the title when it set its branding (multi-tenancy Phase 7, LC.4). */
  protected readonly branding = inject(TenantBrandingService);
  readonly wallMode = inject(WallModeService);
  protected readonly assistantDock = inject(AssistantDockService);
  private router = inject(Router);
  private location = inject(Location);
  private palette = inject(CommandPaletteService);
  // Named one by one: scripts/generate-nav-icons.mjs bundles only the `navIcon.<Name>` it can see.
  protected readonly icons = { Search: navIcon.Search };
  /** The palette shortcut as this keyboard writes it: ⌘ on Apple devices, Ctrl elsewhere. */
  protected readonly modKey =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
      ? '⌘'
      : 'Ctrl';

  openMobileNav = output<void>();
  protected readonly canSeeNotifications = computed(() =>
    this.auth.hasPermission(Permission.AccessOperator),
  );
  /** Whether the narrow-screen navigation drawer is open (the menu button's `aria-expanded`). */
  readonly mobileNavOpen = input(false);

  /**
   * True once there's at least one prior in-app page to return to. Disabling
   * the button below that threshold keeps `location.back()` from escaping the
   * SPA (back to the login page or the browser's previous site) — important in
   * wall mode, where this is often the only visible navigation control.
   */
  readonly canGoBack = signal(false);

  /**
   * Depth of the in-app navigation stack. Forward navigations (router links,
   * imperative `navigate`) push; browser back/forward (popstate) pops. The
   * header is instantiated once for the app's lifetime, so this survives
   * across route changes.
   */
  private navDepth = 0;
  private pendingPop = false;

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationStart || e instanceof NavigationEnd))
      .subscribe((e) => {
        if (e instanceof NavigationStart) {
          this.pendingPop = e.navigationTrigger === 'popstate';
          return;
        }
        // NavigationEnd: adjust the stack depth based on how we got here.
        this.navDepth = this.pendingPop ? Math.max(0, this.navDepth - 1) : this.navDepth + 1;
        this.pendingPop = false;
        this.canGoBack.set(this.navDepth > 1);
      });
  }

  goBack() {
    if (this.canGoBack()) this.location.back();
  }

  onSearch() {
    // The palette is this header's sibling in the layout, so it is reached through a root
    // service: injecting the component directly always resolved to null and the click did nothing.
    this.palette.open();
  }

  onLogout() {
    // Legacy: clears the session and leaves for /login with a full navigation. BFF: ends the session at the engine and
    // leaves for Keycloak's end-session page, which comes back to the console.
    this.auth.logout();
  }
}
