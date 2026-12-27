import { FIT_CHOICES } from '../../display/scale-fit';
import type { FitMode } from '../../display/display-state';
import { ClickBoundaryDirective } from '@shared/directives/click-boundary.directive';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { ChartIconComponent } from '../../icons/chart-icon.component';

/** The bottom bar's menus. Their open state is the page's, so one menu is open at a time. */
export type BottomBarMenu = 'range' | 'tz';
type ScaleMode = 'normal' | 'log' | 'percent' | 'indexed';

/**
 * The chart's bottom bar, as TradingView lays it out: date-range presets, go to date, the dock's
 * tabs (Pine Editor, Strategy Tester), the bars loaded, the clock on the chart's time zone, and the
 * price scale's modes. It holds no state of its own; the page owns every value and acts on every
 * event.
 *
 * <p>Narrow, it gives up what matters least (TradingView's narrow layout): the bar count goes and
 * the nine presets fold behind one "Range" button. The bar itself is the container, so
 * its own width decides — the sidebar takes 0, 72 or 260px of the window. What still does not fit goes
 * to another row, so every control stays in reach on a phone, zoomed in or with large text.</p>
 */
@Component({
  selector: 'app-chart-bottom-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ClickBoundaryDirective, ModalA11yDirective, ChartIconComponent],
  template: `
    <footer class="bottom-bar">
      <div class="bb-ranges" role="group" aria-label="Date range">
        @for (r of presets(); track r.id) {
          <button type="button" class="bb-btn" (click)="range.emit(r.id)" [title]="r.title">
            {{ r.id }}
          </button>
        }
      </div>
      <div class="bb-anchor bb-range-anchor">
        <button
          type="button"
          class="bb-btn bb-range-btn"
          [class.open]="menu() === 'range'"
          (click)="toggle('range', $event)"
          title="Date range"
          aria-haspopup="menu"
          [attr.aria-expanded]="menu() === 'range'"
        >
          Range <app-chart-icon name="caret" [size]="16" />
        </button>
        @if (menu() === 'range') {
          <div
            class="bb-menu"
            role="menu"
            appClickBoundary
            appModalA11y
            [appModalA11yTrap]="false"
            (dismiss)="menuDismiss.emit()"
          >
            @for (r of presets(); track r.id) {
              <button type="button" role="menuitem" class="bb-menu-item" (click)="range.emit(r.id)">
                <b>{{ r.id }}</b><span>{{ r.title }}</span>
              </button>
            }
          </div>
        }
      </div>
      <div class="bb-sep"></div>
      <label class="bb-btn bb-goto" title="Go to date">
        <app-chart-icon name="goto-date" [size]="22" />
        <input
          type="date"
          (change)="goToDate.emit($any($event.target).value)"
          aria-label="Go to date"
        />
      </label>
      <div class="bb-sep"></div>
      <button
        type="button"
        class="bb-btn bb-tab"
        [class.active]="dockTab() === 'editor'"
        (click)="editor.emit()"
      >
        Pine Editor
      </button>
      <button
        type="button"
        class="bb-btn bb-tab"
        [class.active]="dockTab() === 'tester'"
        (click)="tester.emit()"
        [title]="hasStrategy() ? 'Strategy Tester' : 'Add a strategy to the chart to test it'"
      >
        Strategy Tester
      </button>
      <!-- The page's extra bottom-bar controls (P1-MODES: the chart mode picker, chart-readability only). -->
      <ng-content />
      <span class="bb-spacer"></span>
      <span class="bb-status">{{ barCount() }} bars</span>
      <div class="bb-anchor">
        <button
          type="button"
          class="bb-btn bb-clock"
          (click)="toggle('tz', $event)"
          title="Timezone"
        >
          {{ clock() }} {{ zone() }}
        </button>
        @if (menu() === 'tz') {
          <div
            class="bb-menu bb-menu-tz"
            role="menu"
            appClickBoundary
            appModalA11y
            [appModalA11yTrap]="false"
            (dismiss)="menuDismiss.emit()"
          >
            @for (tz of timezones(); track tz.id) {
              <button
                type="button"
                class="bb-menu-item"
                [class.selected]="timezone() === tz.id"
                (click)="timezoneChange.emit(tz.id)"
              >
                {{ tz.label }}
              </button>
            }
          </div>
        }
      </div>
      <div class="bb-sep"></div>
      <button
        type="button"
        class="bb-btn"
        [class.on]="scaleMode() === 'percent'"
        [attr.aria-pressed]="scaleMode() === 'percent'"
        (click)="scaleModeChange.emit(scaleMode() === 'percent' ? 'normal' : 'percent')"
        title="Percentage scale"
        aria-label="Percentage scale"
      >
        %
      </button>
      <button
        type="button"
        class="bb-btn"
        [class.on]="scaleMode() === 'log'"
        [attr.aria-pressed]="scaleMode() === 'log'"
        (click)="scaleModeChange.emit(scaleMode() === 'log' ? 'normal' : 'log')"
        title="Logarithmic scale"
        [attr.aria-label]="fitMode() ? 'Log scale (logarithmic)' : 'Logarithmic scale'"
      >
        log
      </button>
      @if (fitMode(); as current) {
        <select
          class="bb-btn bb-fit"
          aria-label="Price scale fit"
          data-testid="chart-fit"
          [value]="current"
          (change)="chooseFit($event)"
        >
          @for (choice of fits; track choice.id) {
            <option [value]="choice.id" [selected]="choice.id === current">{{
              choice.label
            }}</option>
          }
        </select>
      }
      <button
        type="button"
        class="bb-btn"
        [class.on]="autoScaleOn()"
        [attr.aria-pressed]="autoScaleOn()"
        (click)="autoScale.emit()"
        title="Auto (fits data to screen)"
      >
        auto
      </button>
    </footer>
  `,
  styles: `
    select.bb-fit {
      max-width: min(154px, 26vw);
      min-width: 72px;
      text-overflow: ellipsis;
      font: inherit;
      background: var(--rk-surface);
      color: var(--text-primary);
    }
    select.bb-fit:focus-visible {
      outline: 2px solid var(--rk-focus);
    }
    :host {
      display: block;
      flex: none;
      /* The container queries in em below count in this size, so larger text wraps the bar too. */
      font-size: 12px;
      container: bottom-bar / inline-size;
    }

    /* With a mouse at 1280px and up the shell keeps the page under the floating Ask button
       (layout.component.ts lifts it only for touch or narrow screens), and Ask covered the lower
       half of "log" and "auto". Keep the bar's right end clear of it rather than give up chart
       height: Ask is ~76px wide and 20px off the window's edge, the page ends ~33px from it, plus
       an 8px gap. On the host, so the container queries below measure what is left. */
    @media (min-width: 1280px) and (not (pointer: coarse)) {
      :host {
        padding-right: 68px;
        background: var(--tv-bg);
      }
    }

    .bottom-bar {
      display: flex;
      align-items: center;
      min-height: 32px;
      padding: 0 4px;
      background: var(--tv-bg);
      font-size: 12px;
    }

    .bb-ranges {
      display: flex;
      flex: none;
    }

    .bb-sep {
      flex: none;
      width: 1px;
      height: 18px;
      margin: 0 4px;
      background: var(--tv-line);
    }

    /* Hide items on narrow bars rather than squeezing their labels together. */
    .bb-btn {
      display: inline-flex;
      align-items: center;
      flex: none;
      height: 26px;
      padding: 0 7px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--tv-ink);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }

    .bb-btn:hover:not(:disabled),
    .bb-btn.open {
      background: var(--tv-hover);
    }

    .bb-btn.on,
    .bb-btn.active {
      color: var(--tv-blue);
    }

    /* The blue alone has a contrast of 3.9 on the dark pane. */
    :host-context(.dark) .bb-btn.on,
    :host-context(.dark) .bb-btn.active,
    :host-context([data-theme='dark']) .bb-btn.on,
    :host-context([data-theme='dark']) .bb-btn.active {
      color: #5b8cff;
    }

    .bb-btn:disabled {
      opacity: 0.4;
      cursor: default;
    }

    :host-context(.chart-page.readable) .bb-tab.active {
      color: var(--accent);
    }
    .bb-tab.active {
      background: var(--tv-active-bg);
    }

    /* Chrome on Android gives date inputs a 10em width even with inset: 0. Size the invisible
       input to the calendar icon and clip it so it can't intercept taps on the Pine Editor tab. */
    .bb-goto {
      position: relative;
      /* Clipping removes the flex item's content minimum. Don't let the icon shrink away. */
      flex: none;
      padding: 0 4px;
      overflow: hidden;
    }

    .bb-goto input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
      opacity: 0;
      cursor: pointer;
    }

    .bb-clock {
      font-variant-numeric: tabular-nums;
    }

    .bb-spacer {
      flex: 1 1 auto;
    }

    .bb-status {
      margin-right: 8px;
      color: var(--tv-muted);
      white-space: nowrap;
    }

    .bb-anchor {
      position: relative;
      display: inline-flex;
      flex: none;
    }

    /* Menus open upwards, over the chart. */
    .bb-menu {
      position: absolute;
      bottom: calc(100% + 2px);
      left: 0;
      z-index: 60;
      min-width: 200px;
      /* The room above the bar: a menu taller than that would start outside the page. */
      max-height: min(560px, 75vh, var(--bar-room, 75vh));
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      padding: 6px 0;
      background: var(--tv-bg);
      border-radius: 6px;
      box-shadow:
        var(--tv-menu-shadow),
        0 0 0 1px var(--tv-line);
    }

    .bb-menu-tz {
      left: auto;
      right: 0;
      min-width: 180px;
    }

    .bb-menu-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      min-height: 32px;
      padding: 0 16px;
      border: 0;
      background: transparent;
      color: var(--tv-ink);
      font: inherit;
      text-align: left;
      white-space: nowrap;
      cursor: pointer;
    }

    .bb-menu-item:hover {
      background: var(--tv-hover);
    }

    .bb-menu-item.selected {
      background: var(--tv-ink);
      color: var(--tv-bg);
    }

    .bb-menu-item b {
      min-width: 28px;
      font-weight: 600;
    }

    .bb-menu-item span {
      color: var(--tv-muted);
    }

    .bb-range-anchor {
      display: none;
    }

    /* 948px: the bar at 1280 x 720 with the sidebar open is narrower, at 1366 x 768 it is wider.
       The bar count and the nine presets make room here, so the bar keeps to one row at 1280 and
       takes no height from the chart; narrower or with large text it wraps. The menus hang on the
       bar itself: a button may stand at either end of any row. */
    @container bottom-bar (max-width: 79em) {
      .bottom-bar {
        position: relative;
        flex-wrap: wrap;
      }

      .bb-anchor {
        position: static;
      }

      .bb-menu {
        max-width: 100%;
      }

      .bb-status,
      .bb-ranges {
        display: none;
      }

      .bb-range-anchor {
        display: inline-flex;
      }
    }

    /* A finger needs ~40px; keep the 26px buttons for a mouse. */
    @media (pointer: coarse) {
      .bottom-bar {
        min-height: 40px;
      }

      .bb-btn,
      .bb-menu-item {
        min-height: 40px;
      }
    }
  `,
})
export class ChartBottomBarComponent {
  readonly presets = input<ReadonlyArray<{ id: string; title: string }>>([]);
  readonly barCount = input(0);
  /** The clock, on the chart's time zone, and the zone's short name. */
  readonly clock = input('');
  readonly zone = input('');
  readonly timezone = input('UTC');
  readonly timezones = input<ReadonlyArray<{ id: string; label: string }>>([]);
  readonly scaleMode = input<ScaleMode>('normal');
  /**
   * Whether the price scale fits the data on its own, as the chart reports it: "auto" is lit by
   * that, not by the mode (CC-19 — it lit for every "normal" scale, and pressing it turned log off).
   */
  readonly autoScaleOn = input(true);
  readonly fitMode = input<FitMode | null>(null);
  readonly fitChange = output<FitMode>();
  protected readonly fits = FIT_CHOICES;

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Hands the page the click, once the menu knows how much room it has above the bar. */
  protected toggle(menu: BottomBarMenu, event: MouseEvent): void {
    const bar = this.element.nativeElement;
    const page = bar.closest('.chart-page')?.getBoundingClientRect();
    if (page) {
      const room = bar.getBoundingClientRect().top - Math.max(page.top, 0) - 8;
      bar.style.setProperty('--bar-room', Math.max(96, room) + 'px');
    }
    this.menuToggle.emit({ menu, event });
  }

  protected chooseFit(event: Event): void {
    const selected = (event.target as HTMLSelectElement).value;
    const choice = this.fits.find((c) => c.id === selected);
    if (choice && this.fitMode() && this.fitMode() !== choice.id) this.fitChange.emit(choice.id);
  }
  /** The dock's tab in front, if it is open. */
  readonly dockTab = input<'editor' | 'tester' | 'logs' | null>(null);
  /** A strategy is on the chart (the Strategy Tester's tooltip). */
  readonly hasStrategy = input(false);
  /** The page's open menu, whichever bar it belongs to. */
  readonly menu = input<string | null>(null);

  /** A date-range preset, by id. */
  readonly range = output<string>();
  /** A day to centre the chart on (`yyyy-mm-dd`). */
  readonly goToDate = output<string>();
  readonly editor = output<void>();
  readonly tester = output<void>();
  readonly menuDismiss = output<void>();
  /** Open or close one of the bar's menus (the click is the page's to stop). */
  readonly menuToggle = output<{ menu: BottomBarMenu; event: Event }>();
  readonly timezoneChange = output<string>();
  readonly scaleModeChange = output<ScaleMode>();
  readonly autoScale = output<void>();
}
