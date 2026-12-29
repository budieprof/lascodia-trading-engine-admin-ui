import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  HostListener,
  effect,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { SidebarComponent } from './sidebar/sidebar.component';
import { HeaderComponent } from './header/header.component';
import { BreadcrumbsComponent } from './breadcrumbs/breadcrumbs.component';
import { OfflineBannerComponent } from '@shared/components/feedback/offline-banner.component';
import { RealtimeStatusBannerComponent } from '@shared/components/feedback/realtime-status-banner.component';
import { PaperModeBannerComponent } from '@shared/components/feedback/paper-mode-banner.component';
import { KillSwitchBannerComponent } from '@shared/components/feedback/kill-switch-banner.component';
import { CommandPaletteComponent } from '@shared/components/command-palette/command-palette.component';
import { KeyboardHelpComponent } from '@shared/components/keyboard-help/keyboard-help.component';
import { KeyboardShortcutsService } from '@core/keyboard/keyboard-shortcuts.service';
import { LayoutNavigation } from './layout-navigation';
import { WallModeService } from '@core/wall-mode/wall-mode.service';
import { AssistantDockService } from '@core/assistant/assistant-dock.service';
import { AssistantDockComponent } from '@shared/components/assistant-dock/assistant-dock.component';
import { FooterVersionPillComponent } from './footer-version-pill/footer-version-pill.component';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { StepUpBannerComponent } from '@core/auth/step-up-banner.component';
import { ImpersonationBannerComponent } from './impersonation-banner.component';
import { ShowcaseBannerComponent } from '@features/demo/showcase-banner.component';
import { TenantBrandingService } from '@core/branding/tenant-branding.service';
import { InstrumentsService } from '@core/instruments/instruments.service';
import { OnboardingLandingService } from '@features/onboarding/onboarding-landing.service';

@Component({
  selector: 'app-layout',
  providers: [LayoutNavigation],
  standalone: true,
  imports: [
    RouterOutlet,
    SidebarComponent,
    HeaderComponent,
    BreadcrumbsComponent,
    OfflineBannerComponent,
    RealtimeStatusBannerComponent,
    PaperModeBannerComponent,
    KillSwitchBannerComponent,
    CommandPaletteComponent,
    KeyboardHelpComponent,
    AssistantDockComponent,
    FooterVersionPillComponent,
    StepUpBannerComponent,
    ImpersonationBannerComponent,
    ShowcaseBannerComponent,
  ],
  template: `
    <!-- Handled in code: with <base href="/"> a bare "#main-content" resolves to "/#main-content", so following
         the link left the page for the console's root instead of moving focus to the content. -->
    <a class="skip-link" href="#main-content" (click)="skipToMain($event)">Skip to main content</a>
    <div
      class="layout"
      [class.sidebar-collapsed]="sidebarCollapsed()"
      [class.mobile-nav-open]="mobileNavOpen()"
      [class.wall-mode]="wallMode.enabled()"
      [class.folded]="navigation.folded()"
    >
      @if (mobileNavOpen()) {
        <button
          type="button"
          class="mobile-scrim"
          aria-label="Close navigation"
          (click)="closeMobileNav()"
        ></button>
      }
      <app-sidebar
        [collapsed]="sidebarCollapsed()"
        (toggleCollapse)="sidebarCollapsed.set(!sidebarCollapsed())"
      />
      <div class="main-area" [class.notices-beside]="navigation.noticesBeside()">
        <!-- These come and go by themselves. On the chart page, with its ladder, they stand beside
             the breadcrumbs, where they take no height: nothing under the pointer may move because one appears. -->
        <div class="notices" data-testid="shell-notices">
          <div class="notices-row">
            <app-kill-switch-banner class="first" />
            <app-offline-banner />
            <app-realtime-status-banner />
          </div>
        </div>
        @if (bffMode) {
          <app-impersonation-banner />
          <app-showcase-banner />
          <app-step-up-banner />
        }
        <app-paper-mode-banner />
        <app-header [mobileNavOpen]="mobileNavOpen()" (openMobileNav)="openMobileNav()" />
        <main id="main-content" class="content" tabindex="-1">
          <app-breadcrumbs />
          <router-outlet />
        </main>
        <app-footer-version-pill />
      </div>
      <app-command-palette />
      <app-keyboard-help />
      <app-assistant-dock />
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .skip-link {
        position: absolute;
        top: -100px;
        left: var(--space-4);
        z-index: 2000;
        padding: 10px var(--space-4);
        background: var(--accent);
        color: white;
        border-radius: var(--radius-sm);
        font-weight: var(--font-semibold);
        text-decoration: none;
        box-shadow: var(--shadow-lg);
        transition: top 0.15s ease;
      }
      .skip-link:focus {
        top: var(--space-3);
      }

      .layout {
        display: flex;
        min-height: 100vh;
        background: var(--bg-primary);
      }

      .main-area {
        flex: 1;
        margin-left: var(--sidebar-width);
        transition: margin-left 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        display: flex;
        flex-direction: column;
        min-width: 0;
      }

      .layout.folded:not(.mobile-nav-open) > app-sidebar {
        display: none;
      }
      .layout.folded .main-area {
        margin-left: 0;
      }
      .sidebar-collapsed .main-area {
        margin-left: var(--sidebar-collapsed);
      }

      .content {
        flex: 1;
        padding: var(--space-6) var(--space-8);
        width: 100%;
      }
      .content:focus {
        outline: none;
      }

      /* A page that fills the screen (the chart workstation) sizes itself height: 100% of
         .content — which also holds the breadcrumbs. In block flow that 100% starts below
         them, so the page ran past .content by their height less the bottom padding (12px,
         20px under 768px) and under the footer pill, which comes later in the tree and so
         paints and hit-tests on top: taps on the lower part of the chart's bottom bar, and
         under 768px on its middle, landed on the pill and did nothing. As a column flexbox
         .content gives such a page what the breadcrumbs leave. Other pages are untouched. */
      .content:has(> .fill-height) {
        display: flex;
        flex-direction: column;
      }

      /* Elsewhere they are lines above the page, in their old order. */
      .notices-row {
        display: flex;
        flex-direction: column;
      }
      .notices-row > .first {
        order: 1;
      }
      .main-area.notices-beside > .notices,
      .main-area.notices-beside > app-header,
      .main-area.notices-beside > .content,
      .main-area.notices-beside > app-footer-version-pill {
        order: 1;
      }
      .main-area.notices-beside > .notices {
        position: relative;
        height: 0;
        z-index: 2;
      }
      /* The band between the header (56px) and the page: the content's padding, the breadcrumbs, their margin. */
      .main-area.notices-beside .notices-row {
        position: absolute;
        top: 56px;
        right: var(--space-8);
        height: 58px;
        max-width: calc(100% - 2 * var(--space-8) - 240px);
        flex-flow: row wrap;
        /* What is too high (the kill switch's full text) grows down over the page, never up under the header. */
        align-content: safe center;
        align-items: center;
        justify-content: flex-end;
        gap: 4px 8px;
        pointer-events: none;
      }
      .main-area.notices-beside .notices-row > * {
        pointer-events: auto;
        min-width: 0;
        max-width: 100%;
      }
      .main-area.notices-beside .notices-row > .first {
        order: -1;
      }
      /* A notice that is not there takes no gap: the others end at the page's edge. */
      .main-area.notices-beside .notices-row > :empty {
        display: none;
      }
      /* No room for all three in one line: the kill switch above, the two others below it, cut short rather than
         wrapped. The band holds two lines, not three. */
      @media (max-width: 1150px) {
        .main-area.notices-beside .notices-row {
          display: grid;
          grid-template-columns: minmax(0, auto) minmax(0, auto);
          justify-content: end;
          justify-items: end;
          gap: 2px 0;
          max-width: calc(100% - 2 * var(--space-8) - 56px);
        }
        .main-area.notices-beside .notices-row > .first {
          grid-column: 1 / -1;
        }
        .main-area.notices-beside .notices-row > :last-child {
          margin-left: 8px;
        }
      }
      @media (max-width: 768px) {
        .main-area.notices-beside .notices-row {
          right: var(--space-4);
          height: 50px;
          max-width: calc(100% - 2 * var(--space-4) - 56px);
        }
      }

      .mobile-scrim {
        display: none;
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.35);
        backdrop-filter: blur(2px);
        border: none;
        padding: 0;
        margin: 0;
        z-index: 95;
        cursor: pointer;
        animation: scrimIn 0.15s ease-out;
      }

      @media (max-width: 1024px) {
        .main-area {
          margin-left: var(--sidebar-collapsed);
        }
      }

      @media (max-width: 768px) {
        .main-area {
          margin-left: 0;
        }

        .content {
          padding: var(--space-4);
        }

        .mobile-nav-open .mobile-scrim {
          display: block;
        }

        :host ::ng-deep .mobile-nav-open app-sidebar .sidebar {
          transform: translateX(0);
          visibility: visible;
          width: min(280px, 90vw);
          box-shadow: var(--shadow-lg);
          z-index: 100;
        }
      }

      @keyframes scrimIn {
        from {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }

      /* Wall mode is a pure browser-fullscreen toggle — the app chrome
         (sidebar, header, breadcrumbs) stays visible so the operator
         keeps navigation. The header's wall-mode button doubles as the
         exit control, plus Esc. */
    `,
  ],
})
export class LayoutComponent {
  readonly navigation = inject(LayoutNavigation);
  sidebarCollapsed = this.navigation.collapsed;
  mobileNavOpen = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  readonly wallMode = inject(WallModeService);
  private readonly assistantDock = inject(AssistantDockService);
  // Inject eagerly so the global keydown listener starts on layout init.
  private readonly _shortcuts = inject(KeyboardShortcutsService);
  private readonly router = inject(Router);
  /** Step-up and impersonation exist only with `bffAuth` on. */
  readonly bffMode = inject(AuthService).mode === 'bff';

  /**
   * Snapshot of the operator's pre-wall-mode sidebar state, restored on
   * exit so toggling wall mode doesn't permanently change their layout.
   */
  private sidebarCollapsedBeforeWall: boolean | null = null;

  constructor() {
    // The organisation's look (multi-tenancy Phase 7, LC.4) while the console is shown; the sign-in page keeps
    // Lascodia's. A new self-served organisation opens its checklist after sign-in (LC.1).
    const branding = inject(TenantBrandingService);
    void branding.start();
    inject(DestroyRef).onDestroy(() => branding.clear());
    void inject(OnboardingLandingService).maybeLand();
    // The instrument catalogue (multi-asset WS7): every pip / price / quantity helper resolves through it. Silent; in
    // front of an engine without `instruments` it is derived from the currency pairs (FX values unchanged).
    // Only with marketdata.read (GET instruments / POST currency-pair/list): without it every page raised two refusals
    // ("Access denied" toasts and audit rows) for a catalogue the person's pages never use (A08 F2).
    if (inject(AuthService).hasPermission(Permission.MarketdataRead)) {
      void inject(InstrumentsService).load();
    }

    // Close the mobile drawer on any navigation.
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => this.mobileNavOpen.set(false));

    // Auto-collapse the sidebar in wall mode for maximum content area;
    // restore the operator's prior state on exit.
    effect(() => {
      const on = this.wallMode.enabled();
      if (on) {
        if (this.sidebarCollapsedBeforeWall === null) {
          this.sidebarCollapsedBeforeWall = this.sidebarCollapsed();
        }
        this.sidebarCollapsed.set(true);
      } else if (this.sidebarCollapsedBeforeWall !== null) {
        this.sidebarCollapsed.set(this.sidebarCollapsedBeforeWall);
        this.sidebarCollapsedBeforeWall = null;
      }
    });
  }

  /**
   * Esc exits wall mode. Kept on the Layout (not on a global service)
   * because the host layout is the natural owner of full-frame UI state
   * and Angular's @HostListener cleans up automatically with the
   * component lifecycle.
   */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    // Esc belongs to the innermost surface the operator has open. The assistant drawer is
    // a document-level listener too, and this handler is registered first (parent before
    // child), so without this guard one Esc both closed the drawer AND dropped the screen
    // out of wall mode.
    if (this.assistantDock.open()) return;
    if (this.mobileNavOpen()) {
      this.closeMobileNav();
      return;
    }
    if (this.wallMode.enabled()) this.wallMode.disable();
  }

  /** The skip link: focus the page content without navigating (see the template). */
  skipToMain(event: Event): void {
    event.preventDefault();
    this.host.nativeElement.querySelector<HTMLElement>('#main-content')?.focus();
  }

  /** Opens the narrow-screen navigation drawer and moves focus into it (its first link). */
  openMobileNav(): void {
    this.mobileNavOpen.set(true);
    // After the class lands: the drawer is visibility:hidden until then, and hidden elements take no focus.
    // Retried for a few frames: the style that makes it visible can land a frame after the render.
    const focusFirst = (framesLeft: number): void => {
      const first = this.host.nativeElement.querySelector<HTMLElement>(
        'app-sidebar .sidebar a[href], app-sidebar .sidebar button',
      );
      first?.focus();
      if (first && document.activeElement !== first && framesLeft > 0 && this.mobileNavOpen()) {
        requestAnimationFrame(() => focusFirst(framesLeft - 1));
      }
    };
    afterNextRender(() => focusFirst(10), { injector: this.injector });
  }

  /** Closes the drawer; focus goes back to the menu button that opened it (WCAG 2.4.3). */
  closeMobileNav(): void {
    if (!this.mobileNavOpen()) return;
    this.mobileNavOpen.set(false);
    this.host.nativeElement.querySelector<HTMLElement>('app-header .menu-btn')?.focus();
  }
}
