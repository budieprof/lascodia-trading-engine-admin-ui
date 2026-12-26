import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { filterActions, type PaletteAction } from './chart-palette';
import { chartShortcuts, filterShortcuts } from './chart-shortcuts';
import { MAIN_CHART_KEYS } from '../workspace/linking/pane-chrome';

/**
 * The chart's command palette (CC-I11, ⌘⇧K / Ctrl+Shift+K): type to find a chart command — a timeframe, a style, an
 * indicator to add, a tool, an overlay — ↑ ↓ to choose, Enter to run, Esc to close. The page runs the chosen entry
 * through its chart command and says what happened.
 */
@Component({
  selector: 'app-chart-palette',
  imports: [ModalA11yDirective, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (readability()) {
      <dialog
        #dlg
        class="cp cp-readable"
        appModalA11y
        (dismiss)="closed.emit()"
        [attr.aria-label]="showShortcuts() ? 'Chart keyboard shortcuts' : 'Chart commands'"
        (keydown)="$event.stopPropagation()"
        (click)="onBackdrop($event)"
      >
        <ng-container [ngTemplateOutlet]="body" />
      </dialog>
    } @else {
      <dialog
        #dlg
        class="cp"
        aria-label="Chart commands"
        tabindex="-1"
        (keydown.escape)="$event.preventDefault(); closed.emit()"
        (click)="onBackdrop($event)"
      >
        <ng-container [ngTemplateOutlet]="body" />
      </dialog>
    }
    <ng-template #body>
      <div class="cp-box">
        <input
          #field
          class="cp-input"
          type="text"
          [placeholder]="
            showShortcuts()
              ? 'Find a shortcut by action or key…'
              : 'Search chart commands — timeframe, style, indicator, tool…'
          "
          autocomplete="off"
          spellcheck="false"
          [attr.aria-label]="showShortcuts() ? 'Search chart shortcuts' : 'Search chart commands'"
          [attr.role]="showShortcuts() ? 'searchbox' : 'combobox'"
          [attr.aria-expanded]="readability() && !showShortcuts() ? 'true' : null"
          [attr.aria-controls]="showShortcuts() ? 'cp-shortcuts' : 'cp-list'"
          [attr.aria-activedescendant]="
            !showShortcuts() && matches().length ? 'cp-' + active() : null
          "
          [value]="showShortcuts() ? shortcutQuery() : query()"
          (input)="onQuery($any($event.target).value)"
          (keydown)="onKey($event)"
        />
        @if (showShortcuts()) {
          <section
            id="cp-shortcuts"
            class="cp-list cp-shortcuts"
            tabindex="0"
            aria-label="Chart keyboard shortcuts"
          >
            <h2>Keyboard shortcuts</h2>
            <p
              >Focus a chart to use these keys. {{ mainChartKeys }} On Mac, use ⌘ for Ctrl and
              Option for Alt.</p
            >
            @for (group of filteredShortcuts(); track group.title) {
              <h3>{{ group.title }}</h3>
              <dl>
                @for (item of group.rows; track item.keys) {
                  <div>
                    <dt>{{ item.label }}</dt>
                    <dd
                      ><kbd>{{ item.keys }}</kbd></dd
                    >
                  </div>
                }
              </dl>
            } @empty {
              <p role="status">No matching chart shortcuts.</p>
            }
          </section>
        } @else {
          <ul
            id="cp-list"
            class="cp-list"
            role="listbox"
            [attr.tabindex]="readability() ? -1 : null"
            [attr.aria-label]="readability() ? 'Matching chart commands' : null"
          >
            @for (a of matches(); track a.id; let i = $index) {
              <li
                [id]="'cp-' + i"
                role="option"
                class="cp-item"
                [class.on]="i === active()"
                [attr.aria-selected]="i === active()"
                tabindex="-1"
                (mouseenter)="active.set(i)"
                (click)="choose(a)"
                (keydown.enter)="choose(a)"
              >
                <span class="cp-title">{{ a.title }}</span>
                @if (a.confirm) {
                  <span class="cp-warn">asks first</span>
                }
              </li>
            } @empty {
              <li
                class="cp-empty"
                [attr.role]="readability() ? 'option' : null"
                [attr.aria-disabled]="readability() ? 'true' : null"
                >No chart command matches “{{ query() }}”.</li
              >
            }
          </ul>
        }
        @if (readability()) {
          <div class="cp-hint">
            <span>{{
              showShortcuts() ? 'Esc to close' : '↑ ↓ to choose · Enter to run · Esc to close'
            }}</span>
            <button type="button" (click)="toggleShortcuts()">{{
              showShortcuts() ? 'Back to commands' : 'Keyboard shortcuts'
            }}</button>
          </div>
        } @else {
          <div class="cp-hint">↑ ↓ to choose · Enter to run · Esc to close</div>
        }
      </div>
    </ng-template>
  `,
  styles: `
    .cp {
      width: min(560px, calc(100vw - 32px));
      margin-top: 12vh;
      padding: 0;
      border: 1px solid var(--border, #e0e3eb);
      border-radius: 8px;
      background: var(--surface, #fff);
      color: var(--text, #131722);
    }
    .cp::backdrop {
      background: rgba(0, 0, 0, 0.3);
    }
    .cp-box {
      display: flex;
      flex-direction: column;
    }
    .cp-input {
      border: none;
      border-bottom: 1px solid var(--border, #e0e3eb);
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 15px;
      padding: 12px 16px;
      outline: none;
    }
    .cp-list {
      list-style: none;
      margin: 0;
      padding: 4px 0;
      max-height: 50vh;
      overflow-y: auto;
    }
    .cp-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 16px;
      cursor: pointer;
      font-size: 13px;
    }
    .cp-item.on {
      background: var(--surface-hover, rgba(41, 98, 255, 0.1));
    }
    .cp-title {
      flex: 1;
    }
    .cp-warn {
      color: var(--warning, #f57c00);
      font-size: 11px;
    }
    .cp-empty {
      padding: 10px 16px;
      color: var(--text-muted, #787b86);
    }
    .cp-hint {
      padding: 6px 16px;
      border-top: 1px solid var(--border, #e0e3eb);
      color: var(--text-muted, #787b86);
      font-size: 11px;
    }
    .cp-readable {
      --surface: var(--rk-surface);
      --surface-hover: var(--rk-surface-hover);
      --text: var(--text-primary);
      --text-muted: var(--text-secondary);
      --border: var(--rk-hairline-strong);
      max-height: 82dvh;
    }
    .cp-readable .cp-input::placeholder {
      color: var(--text-secondary);
    }
    .cp-readable :is(.cp-input, button, .cp-shortcuts):focus-visible {
      outline: 2px solid var(--rk-focus);
      outline-offset: -2px;
    }
    .cp-readable .cp-hint {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 12px;
      font-size: 12px;
    }
    .cp-hint button {
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--rk-hairline-strong);
      color: var(--accent);
      background: var(--rk-surface);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .cp-hint button:hover {
      background: var(--rk-surface-hover);
    }
    .cp-shortcuts {
      padding: 12px 16px;
      font-size: 13px;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .cp-shortcuts h2,
    .cp-shortcuts dl {
      margin: 0;
    }
    .cp-shortcuts h2 {
      font-size: 16px;
    }
    .cp-shortcuts p {
      margin: 6px 0;
      color: var(--text-secondary);
    }
    .cp-shortcuts h3 {
      font-size: 14px;
      margin: 14px 0 4px;
    }
    .cp-shortcuts dl div {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      padding: 6px 0;
      border-top: 1px solid var(--rk-hairline);
    }
    .cp-shortcuts dd {
      margin: 0;
      max-width: 48%;
      text-align: right;
    }
    .cp-shortcuts kbd {
      background: var(--rk-surface-sunken);
      border: 1px solid var(--rk-hairline-strong);
      border-radius: 4px;
      padding: 2px 5px;
      font: 12px var(--font-mono);
      box-decoration-break: clone;
    }
  `,
})
export class ChartPaletteComponent {
  readonly readability = input(false);
  readonly actions = input.required<readonly PaletteAction[]>();
  /** Entries run lately (ids), offered first on an empty search. */
  readonly recent = input<readonly string[]>([]);
  readonly run = output<PaletteAction>();
  readonly closed = output<void>();

  readonly query = signal('');
  readonly active = signal(0);
  readonly matches = computed(() => filterActions(this.actions(), this.query(), this.recent()));
  readonly mainChartKeys = MAIN_CHART_KEYS;
  readonly showShortcuts = signal(false);
  readonly shortcutQuery = signal('');
  private readonly shortcuts = computed(() => chartShortcuts(this.actions()));
  readonly filteredShortcuts = computed(() =>
    filterShortcuts(this.shortcuts(), this.shortcutQuery()),
  );
  private readonly dlg = viewChild<ElementRef<HTMLDialogElement>>('dlg');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly injector = inject(Injector);

  constructor() {
    afterNextRender(() => {
      const el = this.dlg()?.nativeElement;
      if (el && !el.open) el.showModal?.();
      this.field()?.nativeElement.focus();
    });
  }

  toggleShortcuts(): void {
    if (!this.readability()) return;
    this.showShortcuts.update((open) => !open);
    this.shortcutQuery.set('');
    afterNextRender(
      () => {
        this.field()?.nativeElement.focus();
        if (!this.showShortcuts()) this.revealSelection();
      },
      { injector: this.injector },
    );
  }

  onQuery(value: string): void {
    if (this.showShortcuts()) {
      this.shortcutQuery.set(value);
      return;
    }
    this.query.set(value);
    this.active.set(0);
  }

  onKey(ev: KeyboardEvent): void {
    if (
      this.showShortcuts() ||
      (this.readability() && (ev.isComposing || (ev.key === 'Enter' && ev.repeat)))
    )
      return;
    const n = this.matches().length;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (n) this.active.set((this.active() + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n);
      if (this.readability()) this.revealSelection();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const a = this.matches()[this.active()];
      if (a) this.choose(a);
    }
  }

  private revealSelection(): void {
    this.dlg()
      ?.nativeElement.querySelector('#cp-' + this.active())
      ?.scrollIntoView?.({ block: 'nearest' });
  }

  choose(a: PaletteAction): void {
    if (!this.showShortcuts()) this.run.emit(a);
  }

  /** A click on the backdrop (the dialog element itself, outside its box) closes it. */
  onBackdrop(ev: MouseEvent): void {
    if (ev.target === this.dlg()?.nativeElement) this.closed.emit();
  }
}
