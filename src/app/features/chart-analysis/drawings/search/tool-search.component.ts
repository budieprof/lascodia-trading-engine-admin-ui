import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { DrawingFavorites } from '../drawing-favorites.service';
import type { DrawingKind } from '../model';
import { RecentDrawingTools } from './recent-tools.service';
import { searchTools, toolCatalogue, type ToolHit } from './tool-search';

/**
 * C13: the rail's "Search drawing tools" popover. Empty, it lists the tools used last (newest first); typed into, it
 * lists the tools the words find, best first, each with the flyout it lives in. Arrow keys move, Enter arms, Escape
 * closes (appModalA11y, no Tab trap — it is a popover). A star toggles a favourite as in the flyouts. Picking a tool
 * notes it as recent and emits it; the page arms it as if picked on the rail.
 */
@Component({
  selector: 'app-drawing-tool-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartIconComponent, ModalA11yDirective],
  template: `
    <div
      class="ts"
      role="dialog"
      aria-label="Search drawing tools"
      appModalA11y
      [appModalA11yTrap]="false"
      (dismiss)="dismissed.emit()"
      (pointerdown)="$event.stopPropagation()"
    >
      <input
        class="ts-input"
        type="search"
        data-autofocus
        data-testid="tool-search-input"
        placeholder="Search drawing tools"
        aria-label="Search drawing tools"
        role="combobox"
        aria-autocomplete="list"
        [attr.aria-controls]="rows().length ? 'tool-search-list' : null"
        [attr.aria-expanded]="rows().length > 0"
        [attr.aria-activedescendant]="rows().length ? 'tool-search-opt-' + active() : null"
        [value]="query()"
        (input)="setQuery($any($event.target).value)"
        (keydown)="onKey($event)"
      />
      <div class="ts-head">
        @if (query().trim()) {
          <span>{{ rows().length ? 'Tools' : '' }}</span>
        } @else {
          <span>Recent</span>
          @if (rows().length) {
            <button type="button" class="ts-clear" (click)="recents.clear()">Clear</button>
          }
        }
      </div>
      @if (rows().length) {
        <div class="ts-results">
          <ul id="tool-search-list" class="ts-list" role="listbox" aria-label="Drawing tools">
            @for (h of rows(); track h.kind; let i = $index) {
              <li
                role="option"
                tabindex="-1"
                (keydown.enter)="pickHit(h)"
                class="ts-row"
                [id]="'tool-search-opt-' + i"
                [attr.aria-selected]="i === active()"
                [class.active]="i === active()"
                [class.armed]="h.kind === tool()"
                [attr.data-testid]="'tool-search-' + h.kind"
                (pointerenter)="active.set(i)"
                (click)="pickHit(h)"
              >
                <app-chart-icon [name]="h.kind" [size]="22" />
                <span class="ts-label">{{ h.label }}</span>
                @if (h.kind === tool()) {
                  <span class="ts-note">armed</span>
                }
                <span class="ts-place">{{ h.section || h.family }}</span>
              </li>
            }
          </ul>
          <!-- Stars are siblings of the listbox. Tab reaches the current tool's favourite control. -->
          <div class="ts-stars">
            @for (h of rows(); track h.kind; let i = $index) {
              <button
                type="button"
                class="ts-star"
                [attr.tabindex]="i === active() ? 0 : -1"
                [attr.data-testid]="'tool-star-' + h.kind"
                [class.active]="i === active()"
                (pointerenter)="active.set(i)"
                [class.on]="favorites.has(h.kind)"
                [attr.aria-pressed]="favorites.has(h.kind)"
                [attr.aria-label]="
                  (favorites.has(h.kind) ? 'Remove from favourites: ' : 'Add to favourites: ') +
                  h.label
                "
                [title]="favorites.has(h.kind) ? 'Remove from favourites' : 'Add to favourites'"
                (click)="$event.stopPropagation(); favorites.toggle(h.kind)"
              >
                <app-chart-icon name="star" [size]="16" />
              </button>
            }
          </div>
        </div>
      } @else {
        <p class="ts-empty" data-testid="tool-search-empty">
          @if (query().trim()) {
            No drawing tool matches “{{ query().trim() }}”.
          } @else {
            No recent tools yet. Tools you draw with appear here.
          }
        </p>
      }
    </div>
  `,
  styles: `
    .ts {
      width: 300px;
      max-height: 420px;
      display: flex;
      flex-direction: column;
      padding: 8px 0 6px;
      border-radius: 6px;
      background: var(--tv-bg, #fff);
      color: var(--tv-ink, #131722);
      box-shadow:
        0 2px 8px rgba(0, 0, 0, 0.2),
        0 0 0 1px var(--tv-line, #e0e3eb);
      font-size: 13px;
    }
    .ts-input {
      margin: 0 8px 6px;
      padding: 6px 8px;
      border: 1px solid var(--tv-line, #e0e3eb);
      border-radius: 4px;
      background: var(--tv-bg, #fff);
      color: inherit;
      font: inherit;
    }
    .ts-input:focus {
      outline: 2px solid var(--tv-blue, #2962ff);
      outline-offset: -1px;
    }
    .ts-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: 20px;
      padding: 0 12px;
      font-size: 11px;
      color: var(--tv-muted, #787b86);
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .ts-clear {
      border: 0;
      background: none;
      color: var(--tv-blue, #2962ff);
      font: inherit;
      text-transform: none;
      letter-spacing: 0;
      cursor: pointer;
    }
    .ts-results {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 36px;
      overflow-y: auto;
    }
    .ts-stars {
      display: flex;
      flex-direction: column;
    }
    .ts-list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .ts-row,
    .ts-star {
      height: 32px;
      box-sizing: border-box;
    }
    .ts-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px 4px 12px;
      cursor: pointer;
    }
    .ts-star.active,
    .ts-row.active {
      background: var(--tv-hover, #f0f3fa);
    }
    .ts-row.armed {
      color: var(--tv-blue, #2962ff);
    }
    .ts-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ts-note,
    .ts-place {
      font-size: 11px;
      color: var(--tv-muted, #787b86);
      white-space: nowrap;
    }
    .ts-star {
      width: 100%;
      border: 0;
      border-radius: 4px;
      background: none;
      color: var(--tv-muted, #787b86);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .ts-star.on {
      color: #f7a600;
    }
    .ts-empty {
      margin: 6px 12px;
      color: var(--tv-muted, #787b86);
    }
  `,
})
export class ToolSearchComponent {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly favorites = inject(DrawingFavorites);
  readonly recents = inject(RecentDrawingTools);

  /** The armed tool, marked in the list. */
  readonly tool = input<DrawingKind | null>(null);
  /** A tool was chosen: arm it. */
  readonly pick = output<DrawingKind>();
  /** Escape, or the page's outside click: close the popover. */
  readonly dismissed = output<void>();

  private readonly catalogue = toolCatalogue();
  readonly query = signal('');
  readonly active = signal(0);

  readonly rows = computed<ToolHit[]>(() => {
    const q = this.query();
    if (q.trim()) return searchTools(q, this.catalogue);
    const byKind = new Map(this.catalogue.map((h) => [h.kind, h]));
    return this.recents
      .list()
      .map((k) => byKind.get(k))
      .filter((h): h is ToolHit => !!h);
  });

  setQuery(q: string): void {
    this.query.set(q);
    this.active.set(0);
  }

  onKey(ev: KeyboardEvent): void {
    const n = this.rows().length;
    if (ev.key === 'ArrowDown' && n) {
      ev.preventDefault();
      this.active.set((this.active() + 1) % n);
    } else if (ev.key === 'ArrowUp' && n) {
      ev.preventDefault();
      this.active.set((this.active() - 1 + n) % n);
    } else if (ev.key === 'Enter' && n) {
      ev.preventDefault();
      this.pickHit(this.rows()[Math.min(this.active(), n - 1)]);
      return;
    } else return;
    this.element.nativeElement
      .querySelector('#tool-search-opt-' + this.active())
      ?.scrollIntoView?.({ block: 'nearest' });
  }

  pickHit(h: ToolHit): void {
    this.recents.note(h.kind);
    this.pick.emit(h.kind);
  }
}
