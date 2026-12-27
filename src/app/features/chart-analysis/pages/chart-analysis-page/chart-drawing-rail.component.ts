import { ClickBoundaryDirective } from '@shared/directives/click-boundary.directive';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ChartIconComponent } from '../../icons/chart-icon.component';
import { DrawingStore } from '../../drawings/drawing-store.service';
import { DrawingFavorites } from '../../drawings/drawing-favorites.service';
import type { DrawingKind } from '../../drawings/model';
import { ToolSearchComponent } from '../../drawings/search/tool-search.component';
import { ChartDrawingTools } from './chart-drawing-tools';

/**
 * The left drawing rail: the cursor, one button per tool family with its flyout, magnet, stay-in-drawing, lock, hide and remove.
 *
 * A section of the chart page's template, split out so each stylesheet stays within the component
 * style budget. US02b: it reads the page's {@link ChartDrawingTools} (the armed tool, magnet, flyouts), which the
 * page provides, and the drawings and favourite tools from their root services — no page slice.
 *
 * C13: with `toolSearch` on, a search button at the top of the rail opens the drawing-tool search (recents when
 * empty); a pick arms the tool as a rail pick does. Off, the rail renders exactly as before.
 */
@Component({
  selector: 'app-chart-drawing-rail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ClickBoundaryDirective, ModalA11yDirective, ChartIconComponent, ToolSearchComponent],
  templateUrl: './chart-drawing-rail.component.html',
  styleUrl: './chart-drawing-rail.component.scss',
  host: { '(document:pointerdown)': 'onDocumentPointer($event)' },
})
export class ChartDrawingRailComponent {
  protected readonly tools = inject(ChartDrawingTools);
  protected readonly drawings = inject(DrawingStore);
  protected readonly favorites = inject(DrawingFavorites);

  /** C13: show the drawing-tool search on the rail (behind the page's flag). */
  readonly toolSearch = input(false);
  /** C13: the search popover is open. */
  readonly searchOpen = signal(false);
  private readonly searchButton = viewChild<ElementRef<HTMLElement>>('searchButton');

  constructor() {
    // The bars above can end on a fraction of a pixel. The rail starts on the whole pixel its edge is painted on, so no
    // icon is a pixel higher or lower than its neighbours. The chart body's height follows those bars.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const body = host.parentElement;
      if (!body || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        const { top } = body.getBoundingClientRect();
        host.style.setProperty('--rail-top', Math.round(top) - top + 'px');
      });
      observer.observe(body);
      destroy.onDestroy(() => observer.disconnect());
    });
  }

  /** C13: open the drawing-tool search (e.g. from a page command). Does nothing with the search off. */
  openToolSearch(): void {
    if (!this.toolSearch()) return;
    this.tools.railFlyout.set(null);
    this.tools.magnetMenuOpen.set(false);
    this.searchOpen.set(true);
  }

  closeToolSearch(): void {
    this.searchOpen.set(false);
  }

  protected toggleToolSearch(): void {
    if (this.searchOpen()) this.closeToolSearch();
    else this.openToolSearch();
  }

  /** A search pick arms the tool the way a rail pick does, then closes the search. */
  protected pickFromSearch(kind: DrawingKind): void {
    this.tools.armTool(kind);
    this.closeToolSearch();
  }

  /** A press outside the search (the popover stops its own presses) closes it; its button toggles instead. */
  protected onDocumentPointer(ev: Event): void {
    if (!this.searchOpen()) return;
    const target = ev.target as Node | null;
    if (target && this.searchButton()?.nativeElement.contains(target)) return;
    this.closeToolSearch();
  }
}
