import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { ChartMode, ModeDifference } from './chart-mode';

/**
 * C09 · the mode switcher: the current mode with a worded "modified" state, the six built-ins and the operator's own
 * modes, what differs from the mode, and Update / Save as new / Duplicate / Reset / Delete. It only emits: the page
 * (through `ModeStore`) applies and stores. It issues no request and has no trading control.
 */
@Component({
  selector: 'app-mode-picker',
  standalone: true,
  imports: [ModalA11yDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="mp-trigger"
      data-testid="mode-picker-trigger"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="triggerLabel()"
      [attr.title]="active()?.name ?? null"
      (click)="toggle()"
    >
      <span class="mp-name">{{ active()?.name ?? 'No mode' }}</span>
      @if (modified()) {
        <span class="mp-modified" data-testid="mode-modified">· modified</span>
      }
      <span class="mp-caret" aria-hidden="true">▾</span>
    </button>
    @if (open()) {
      <div
        class="mp-menu"
        [class.mp-up]="dropUp()"
        role="menu"
        aria-label="Chart modes"
        appModalA11y
        [appModalA11yTrap]="false"
        (dismiss)="close()"
        data-testid="mode-picker-menu"
      >
        @if (workspaceActions()) {
          @if (!focused()) {
            <button
              type="button"
              role="menuitem"
              class="mp-action"
              data-testid="mode-focus"
              (click)="close(); focusChart.emit()"
              >Focus on this chart</button
            >
            <button
              type="button"
              role="menuitem"
              class="mp-action"
              data-testid="mode-immersive"
              (click)="close(); toggleShell.emit()"
              >{{ immersive() ? 'Exit immersive' : 'Immersive workspace' }}</button
            >
          } @else {
            <div class="mp-note">Focus is temporary. Return to resume saving the layout.</div>
          }
        }
        <div class="mp-heading">Modes</div>
        @for (m of modes(); track m.id) {
          <div class="mp-row">
            <button
              type="button"
              role="menuitemradio"
              class="mp-item"
              [class.on]="m.id === activeId()"
              [attr.aria-checked]="m.id === activeId()"
              [attr.data-testid]="'mode-' + m.id"
              [title]="m.summary"
              (click)="pick(m.id)"
            >
              <span class="mp-check" aria-hidden="true">{{ m.id === activeId() ? '●' : '' }}</span>
              <span class="mp-label">{{ m.name }}</span>
              @if (isCustomised(m.id)) {
                <span class="mp-tag">customised</span>
              }
              @if (!m.builtIn) {
                <span class="mp-tag">yours</span>
              }
            </button>
            @if (!focused()) {
              <button
                type="button"
                role="menuitem"
                class="mp-mini"
                [attr.aria-label]="'Duplicate ' + m.name"
                [attr.data-testid]="'mode-duplicate-' + m.id"
                (click)="modeDuplicate.emit(m.id)"
              >
                Duplicate
              </button>
              @if (isCustomised(m.id)) {
                <button
                  type="button"
                  role="menuitem"
                  class="mp-mini"
                  [attr.aria-label]="'Reset ' + m.name"
                  [attr.data-testid]="'mode-reset-' + m.id"
                  (click)="modeReset.emit(m.id)"
                >
                  Reset
                </button>
              }
              @if (!m.builtIn) {
                <button
                  type="button"
                  role="menuitem"
                  class="mp-mini"
                  [attr.aria-label]="'Delete ' + m.name"
                  [attr.data-testid]="'mode-remove-' + m.id"
                  (click)="modeRemove.emit(m.id)"
                >
                  Delete
                </button>
              }
            }
          </div>
        }
        @if (active(); as a) {
          <div class="mp-sep" role="separator"></div>
          @if (modified()) {
            <div class="mp-heading">Changed from {{ a.name }}</div>
            <ul class="mp-diff" data-testid="mode-differences">
              @for (d of differences(); track d.key) {
                <li>
                  <span class="mp-diff-label">{{ d.label }}</span>
                  <span class="mp-diff-value">{{ d.current }} (mode: {{ d.mode }})</span>
                </li>
              }
            </ul>
            <button
              type="button"
              role="menuitem"
              class="mp-action"
              data-testid="mode-revert"
              (click)="pick(a.id)"
            >
              Back to {{ a.name }} as saved
            </button>
            @if (!focused()) {
              <button
                type="button"
                role="menuitem"
                class="mp-action"
                data-testid="mode-save-into"
                (click)="modeSaveInto.emit(a.id)"
              >
                Update {{ a.name }} with these changes
              </button>
            }
          } @else {
            <div class="mp-note" data-testid="mode-unmodified">
              The chart shows {{ a.name }} as saved.
            </div>
          }
        }
        @if (!focused()) {
          <button
            type="button"
            role="menuitem"
            class="mp-action"
            data-testid="mode-save-new"
            (click)="modeSaveAsNew.emit()"
          >
            Save current view as a new mode…
          </button>
        }
        @if (active()) {
          <button
            type="button"
            role="menuitem"
            class="mp-action"
            data-testid="mode-clear"
            (click)="modeClear.emit()"
          >
            Leave the mode (keep what the chart shows)
          </button>
        }
        <div class="mp-note">
          @if (workspaceActions() && !focused()) {
            Mode changes stay on this device until the next layout edit syncs.
          }
          A mode changes how the chart is shown, never a trade, an order or a script's output.
          Account and external exposure stay visible in every mode.
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        position: relative;
        display: inline-block;
      }
      @container bottom-bar (max-width: 79em) {
        :host {
          position: static;
        }
        .mp-menu {
          max-width: 100%;
          box-sizing: border-box;
        }
        /* A name may have 40 letters; the label for screen readers and the tooltip hold all of it. */
        .mp-name {
          max-width: 12em;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }
      .mp-trigger {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 28px;
        padding: 0 8px;
        border: 1px solid var(--tv-line, var(--rk-hairline-strong, rgba(120, 123, 134, 0.3)));
        border-radius: 4px;
        background: transparent;
        color: inherit;
        font: inherit;
        font-size: 12px;
        white-space: nowrap;
        cursor: pointer;
      }
      .mp-trigger:focus-visible,
      .mp-item:focus-visible,
      .mp-mini:focus-visible,
      .mp-action:focus-visible {
        outline: 2px solid #2962ff;
        outline-offset: -2px;
      }
      .mp-modified {
        color: var(--tv-ink);
        font-weight: 600;
      }
      .mp-caret {
        color: var(--tv-muted, #787b86);
      }
      .mp-menu.mp-up {
        right: 0;
        left: auto;
        top: auto;
        bottom: calc(100% + 4px);
      }
      .mp-menu {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        z-index: 30;
        width: 320px;
        max-height: min(70vh, var(--mode-room, 70vh));
        overflow: auto;
        padding: 4px 0;
        border: 1px solid var(--tv-line, var(--rk-hairline-strong, rgba(120, 123, 134, 0.3)));
        border-radius: 6px;
        background: var(--tv-raised, var(--rk-surface, #ffffff));
        color: var(--tv-ink, var(--text-primary, #131722));
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3);
        font-size: 13px;
      }
      .mp-heading {
        padding: 6px 12px 2px;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.02em;
        color: var(--tv-muted, #787b86);
      }
      .mp-row {
        display: flex;
        align-items: center;
        padding-right: 6px;
      }
      .mp-item,
      .mp-action {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 30px;
        padding: 0 12px;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .mp-item {
        flex: 1;
        min-width: 0;
      }
      .mp-action {
        width: 100%;
      }
      .mp-item:hover,
      .mp-action:hover,
      .mp-mini:hover {
        background: var(--tv-hover, rgba(120, 123, 134, 0.12));
      }
      .mp-check {
        width: 12px;
        color: var(--tv-ink);
      }
      .mp-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mp-tag {
        font-size: 11px;
        color: var(--tv-muted, #787b86);
      }
      .mp-mini {
        padding: 2px 6px;
        border: 0;
        border-radius: 3px;
        background: transparent;
        color: var(--tv-muted, #787b86);
        font: inherit;
        font-size: 11px;
        cursor: pointer;
      }
      .mp-sep {
        height: 1px;
        margin: 4px 0;
        background: var(--tv-line, var(--rk-hairline-strong, rgba(120, 123, 134, 0.3)));
      }
      .mp-diff {
        margin: 0;
        padding: 0 12px 4px;
        list-style: none;
        font-size: 12px;
      }
      .mp-diff li {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 0;
      }
      .mp-diff-value {
        color: var(--tv-muted, #787b86);
        text-align: right;
      }
      .mp-note {
        padding: 6px 12px;
        font-size: 11px;
        color: var(--tv-muted, #787b86);
      }
    `,
  ],
})
export class ModePickerComponent {
  readonly modes = input<readonly ChartMode[]>([]);
  readonly activeId = input<string | null>(null);
  /** How the chart differs from the active mode (`diffMode`); empty = exactly the mode. */
  readonly differences = input<readonly ModeDifference[]>([]);
  readonly customisedIds = input<readonly string[]>([]);
  /** Open the menu upwards (the picker sits in the chart's bottom bar). */
  readonly dropUp = input(false);
  readonly workspaceActions = input(false);
  readonly focused = input(false);
  readonly immersive = input(false);
  readonly focusChart = output<void>();
  readonly toggleShell = output<void>();

  readonly modeSelect = output<string>();
  readonly modeSaveInto = output<string>();
  readonly modeSaveAsNew = output<void>();
  readonly modeDuplicate = output<string>();
  readonly modeReset = output<string>();
  readonly modeRemove = output<string>();
  readonly modeClear = output<void>();

  readonly open = signal(false);
  readonly active = computed(() => this.modes().find((m) => m.id === this.activeId()) ?? null);
  readonly modified = computed(() => !!this.active() && this.differences().length > 0);
  readonly triggerLabel = computed(() => {
    // Starts with the visible text (WCAG 2.5.3, label in name): "No mode" or "<name> · modified".
    const a = this.active();
    if (!a) return 'No mode — chart mode, choose a mode';
    return this.modified()
      ? `${a.name} · modified — chart mode, modified in ${this.differences().length} ways; choose a mode`
      : `${a.name} — chart mode, choose a mode`;
  });

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  toggle(): void {
    if (!this.open() && this.dropUp()) {
      const trigger = this.element.nativeElement;
      const page = trigger.closest('.chart-page')?.getBoundingClientRect();
      // In a wrapped bottom bar the menu hangs on the bar, not on this button.
      const anchor =
        getComputedStyle(trigger).position === 'static' ? trigger.offsetParent : trigger;
      if (page)
        trigger.style.setProperty(
          '--mode-room',
          // The page may be scrolled: the menu must not start above the window either.
          Math.max(
            60,
            (anchor ?? trigger).getBoundingClientRect().top - Math.max(page.top, 0) - 8,
          ) + 'px',
        );
    }
    this.open.update((o) => !o);
  }

  close(): void {
    this.open.set(false);
  }

  pick(id: string): void {
    this.modeSelect.emit(id);
    this.close();
  }

  isCustomised(id: string): boolean {
    return this.customisedIds().includes(id);
  }
}
