import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';

/** One area tab: a route relative to the shell, its label and the test id it has always had. */
export interface RkTab {
  readonly path: string;
  readonly label: string;
  readonly exact?: boolean;
  readonly testId: string;
  /** A small marker after the label (e.g. ● on a tab that acts on a live account), aria-hidden. */
  readonly marker?: string;
  /** Kit v3: query parameters of the tab (an in-page view: `?view=divergence`); active when they match. */
  readonly queryParams?: Record<string, string | number | boolean | null>;
  /** Kit v3: the group the tab belongs to; a new group starts with a divider in the row and a heading in More. */
  readonly group?: string;
}

const MORE_WIDTH = 84;

/**
 * The compact area tab row (docs/design/research-ui-kit.md §3 "Area navigation"): ONE line of links; the ones that do
 * not fit go into a "More" menu, and the active tab is always in the row (it swaps in for the last one that fits).
 * Links keep their routes, `aria-current="page"`, accessible names and test ids — a tab in the menu is the same link,
 * inside a labelled group that opens from the More button (Escape or a click outside closes it; Escape returns focus to
 * the button). The menu's links stay in the DOM while it is closed (hidden), so a test can still find every tab.
 * Without layout (jsdom, first paint) every tab is in the row.
 */
@Component({
  selector: 'rk-tab-nav',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="nav" [attr.aria-label]="label()" #nav>
      <ul class="row" #row>
        @for (t of rowTabs(); track key(t); let i = $index) {
          @if (startsGroup(rowTabs(), i)) {
            <li class="divider" aria-hidden="true"></li>
          }
          <li [attr.data-path]="key(t)">
            <!-- prettier-ignore -->
            <a
              [routerLink]="t.path"
              [queryParams]="t.queryParams ?? null"
              routerLinkActive="active"
              [routerLinkActiveOptions]="activeOptions(t)"
              ariaCurrentWhenActive="page"
              [attr.data-testid]="t.testId"
              >{{ t.label
              }}@if (t.marker) {
                <span class="marker" aria-hidden="true">{{ t.marker }}</span>
              }</a
            >
          </li>
        }
      </ul>
      @if (menuTabs().length) {
        <div class="more" (keydown.escape)="closeMenu(true)">
          <button
            #moreBtn
            type="button"
            class="more-btn"
            aria-haspopup="true"
            [attr.aria-expanded]="open()"
            [attr.data-testid]="testIdPrefix() + 'more'"
            (click)="open.set(!open())"
          >
            More <span class="count">{{ menuTabs().length }}</span>
            <span class="caret" aria-hidden="true">▾</span>
          </button>
          <ul
            class="menu"
            role="group"
            [attr.aria-label]="'More ' + label() + ' pages'"
            [hidden]="!open()"
          >
            @for (t of menuTabs(); track key(t); let i = $index) {
              @if (t.group && startsGroup(menuTabs(), i, true)) {
                <li class="group" role="presentation">{{ t.group }}</li>
              }
              <li>
                <!-- prettier-ignore -->
                <a
                  [routerLink]="t.path"
                  [queryParams]="t.queryParams ?? null"
                  routerLinkActive="active"
                  [routerLinkActiveOptions]="activeOptions(t)"
                  ariaCurrentWhenActive="page"
                  [attr.data-testid]="t.testId"
                  (click)="open.set(false)"
                  >{{ t.label
                  }}@if (t.marker) {
                    <span class="marker" aria-hidden="true">{{ t.marker }}</span>
                  }</a
                >
              </li>
            }
          </ul>
        </div>
      }
    </nav>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        margin: 2px 0 12px;
      }
      .nav {
        position: relative;
        display: flex;
        align-items: stretch;
        gap: 4px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
        min-width: 0;
      }
      .row {
        display: flex;
        flex-wrap: nowrap;
        gap: 2px;
        margin: 0;
        padding: 0;
        list-style: none;
        min-width: 0;
        overflow: hidden;
        flex: 1 1 auto;
      }
      .row li {
        flex: 0 0 auto;
      }
      .row li.divider {
        width: 1px;
        margin: 9px 6px;
        background: var(--rk-hairline-strong, var(--border));
      }
      .menu li.group {
        padding: 8px 10px 2px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      a {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 34px;
        padding: 0 10px;
        font-size: 13px;
        color: var(--text-secondary);
        text-decoration: none;
        white-space: nowrap;
        border-bottom: 2px solid transparent;
        margin-bottom: -1px;
      }
      a:hover {
        color: var(--text-primary);
      }
      a.active {
        color: var(--text-primary);
        font-weight: 600;
        border-bottom-color: var(--accent);
      }
      a:focus-visible,
      .more-btn:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
        border-radius: 6px;
      }
      .marker {
        font-size: 9px;
        color: var(--rk-tone-warn, var(--warning));
      }
      .more {
        position: relative;
        flex: 0 0 auto;
      }
      .more-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 34px;
        padding: 0 10px;
        border: 0;
        background: transparent;
        font: inherit;
        font-size: 13px;
        color: var(--text-secondary);
        cursor: pointer;
      }
      .more-btn:hover,
      .more-btn[aria-expanded='true'] {
        color: var(--text-primary);
      }
      .count {
        min-width: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        border: 1px solid var(--rk-hairline, var(--border));
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }
      .caret {
        font-size: 10px;
      }
      .menu {
        position: absolute;
        right: 0;
        top: calc(100% + 4px);
        z-index: 30;
        min-width: 220px;
        max-height: min(70vh, 480px);
        overflow: auto;
        margin: 0;
        padding: 4px;
        list-style: none;
        background: var(--bg-primary);
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: 10px;
        box-shadow: var(--shadow-lg);
      }
      .menu[hidden] {
        display: none;
      }
      .menu a {
        display: flex;
        height: 32px;
        border-radius: 6px;
        border-bottom: 0;
        margin: 0;
      }
      .menu a:hover {
        background: var(--rk-surface-hover, var(--bg-secondary));
      }
      .menu a.active {
        background: color-mix(in srgb, var(--accent) 10%, transparent);
      }
    `,
  ],
})
export class RkTabNavComponent implements AfterViewInit {
  readonly tabs = input.required<readonly RkTab[]>();
  /** The nav's accessible name (the area: "Research Intelligence"). */
  readonly label = input.required<string>();
  /** Prefix for the More button's test id (`ri-tab-` → `ri-tab-more`). */
  readonly testIdPrefix = input('tab-');

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly navEl = viewChild<ElementRef<HTMLElement>>('nav');
  private readonly moreBtn = viewChild<ElementRef<HTMLButtonElement>>('moreBtn');

  readonly open = signal(false);
  /** How many tabs fit in the row (null = not measured: all of them). */
  private readonly fit = signal<number | null>(null);
  /** Each tab's measured width (px), by path, from a paint with every tab in the row. */
  private widths = new Map<string, number>();
  private readonly activePath = signal<string | null>(null);

  /** The row: the first `fit` tabs, with the active one swapped in for the last if it would be in the menu. */
  readonly rowTabs = computed(() => {
    const all = this.tabs();
    const n = this.fit();
    if (n === null || n >= all.length) return all;
    const row = all.slice(0, Math.max(1, n));
    const active = all.find((t) => this.key(t) === this.activePath());
    if (active && !row.includes(active)) row[row.length - 1] = active;
    return row;
  });
  readonly menuTabs = computed(() => {
    const row = new Set(this.rowTabs());
    return this.tabs().filter((t) => !row.has(t));
  });

  constructor() {
    // A new tab set (a permission change) is measured again with every tab in the row.
    effect(() => {
      this.tabs();
      untracked(() => {
        this.widths = new Map();
        this.fit.set(null);
        this.scheduleMeasure();
      });
    });
    const sub = this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        this.open.set(false);
        this.readActive();
      });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (typeof document !== 'undefined') {
      const outside = (e: MouseEvent) => {
        if (!this.open()) return;
        const nav = this.navEl()?.nativeElement;
        if (nav && !nav.contains(e.target as Node)) this.zone.run(() => this.open.set(false));
      };
      document.addEventListener('click', outside, true);
      this.destroyRef.onDestroy(() => document.removeEventListener('click', outside, true));
    }
  }

  closeMenu(refocus: boolean): void {
    if (!this.open()) return;
    this.open.set(false);
    if (refocus) this.moreBtn()?.nativeElement.focus();
  }

  ngAfterViewInit(): void {
    this.readActive();
    const el = this.navEl()?.nativeElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => this.zone.run(() => this.layout()));
    ro.observe(el);
    this.destroyRef.onDestroy(() => ro.disconnect());
    this.scheduleMeasure();
  }

  private scheduleMeasure(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    requestAnimationFrame(() => this.zone.run(() => this.layout()));
  }

  /** Reads tab widths while every tab is in the row, then decides how many fit. */
  private layout(): void {
    const nav = this.navEl()?.nativeElement;
    if (!nav) return;
    const items = nav.querySelectorAll<HTMLElement>('.row > li');
    items.forEach((li) => {
      const path = li.dataset['path'];
      if (path && li.offsetWidth > 0) this.widths.set(path, li.offsetWidth);
    });
    const all = this.tabs();
    if (all.some((t) => !this.widths.has(this.key(t)))) {
      // Not every tab has been measured (first paint, or layout unavailable): show them all.
      if (this.fit() !== null) this.fit.set(null);
      return;
    }
    const avail = nav.clientWidth;
    const total = all.reduce((s, t) => s + (this.widths.get(this.key(t)) ?? 0) + 2, 0);
    if (total <= avail) {
      this.fit.set(null);
      return;
    }
    const w = (t: RkTab) => (this.widths.get(this.key(t)) ?? 0) + 2;
    let used = MORE_WIDTH;
    let n = 0;
    for (const t of all) {
      if (used + w(t) > avail) break;
      used += w(t);
      n++;
    }
    // The active tab replaces the last one in the row: make sure the row still fits with it.
    const active = all.find((t) => this.key(t) === this.activePath());
    const k = active ? all.indexOf(active) : -1;
    while (n > 1 && k >= n) {
      const row = all.slice(0, n - 1).reduce((s2, t) => s2 + w(t), 0) + w(active!);
      if (MORE_WIDTH + row <= avail) break;
      n--;
    }
    this.fit.set(Math.max(1, n));
  }

  /** A tab's identity: its path, plus its query (two tabs may share a path and differ by `?view=`). */
  key(t: RkTab): string {
    return t.queryParams ? `${t.path}?${JSON.stringify(t.queryParams)}` : t.path;
  }

  /** Whether tab `i` of `list` opens a new group (the first tab never does in the row; always does in the menu). */
  startsGroup(list: readonly RkTab[], i: number, first = false): boolean {
    if (i === 0) return first && !!list[0].group;
    return !!list[i].group && list[i].group !== list[i - 1].group;
  }

  activeOptions(t: RkTab) {
    return {
      paths: t.exact ? ('exact' as const) : ('subset' as const),
      queryParams: t.queryParams ? ('subset' as const) : ('ignored' as const),
      fragment: 'ignored' as const,
      matrixParams: 'ignored' as const,
    };
  }

  private readActive(): void {
    const active = this.tabs().find((t) =>
      this.router.isActive(
        this.router.createUrlTree([t.path], {
          relativeTo: this.route,
          queryParams: t.queryParams ?? undefined,
        }),
        this.activeOptions(t),
      ),
    );
    this.activePath.set(active ? this.key(active) : null);
    this.layout();
  }
}
