import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  linkedSignal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { Rect } from '../mark-model';
import {
  inspectorScrollArea,
  type InspectorPage,
  type InspectorRecord,
  type InspectorRow,
} from './inspector-model';

/** The passive preview must not move focus on pointer hover. Clicking a mark
 * or pressing Enter opens the same content in the non-modal dialog. */
@Component({
  selector: 'app-mark-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective, NgTemplateOutlet],
  host: {
    '[style.left.px]': 'box().x',
    '[style.top.px]': 'box().y',
    '[style.width.px]': 'box().width',
    '[style.max-height.px]': 'box().height',
    '[class.preview]': '!pinned()',
    '(pointerdown)': '$event.stopPropagation()',
    '(pointermove)': '$event.stopPropagation()',
    '(pointerup)': '$event.stopPropagation()',
    '(pointercancel)': '$event.stopPropagation()',
    '(mousedown)': '$event.stopPropagation()',
    '(mouseup)': '$event.stopPropagation()',
    '(touchstart)': '$event.stopPropagation()',
    '(touchmove)': '$event.stopPropagation()',
    '(touchend)': '$event.stopPropagation()',
    '(touchcancel)': '$event.stopPropagation()',
    '(click)': '$event.stopPropagation()',
    '(dblclick)': '$event.stopPropagation()',
    '(wheel)': '$event.stopPropagation()',
    '(contextmenu)': '$event.stopPropagation()',
  },
  template: `
    @if (pinned()) {
      <section
        role="dialog"
        [attr.data-scroll]="scrollArea()"
        aria-label="Chart mark details"
        appModalA11y
        [appModalA11yTrap]="false"
        (dismiss)="dismiss.emit()"
      >
        <header>
          <strong>{{ page().total === 1 ? 'Mark details' : page().total + ' marks' }}</strong>
          <button
            type="button"
            class="btn btn-sm"
            #closeButton
            data-autofocus
            (click)="dismiss.emit()"
          >
            Close
          </button>
        </header>
        <div class="body">
          <div class="rows"><ng-container *ngTemplateOutlet="details" /></div>
          @if (page().lastPage) {
            <nav aria-label="Cluster pages">
              <span aria-live="polite"
                >{{ page().start + 1 }}–{{ page().start + page().rows.length }} of
                {{ page().total }}</span
              >
              @if (page().index > 0) {
                <button type="button" class="btn btn-sm" (click)="goToPage(page().index - 1)">
                  Previous
                </button>
              }
              @if (page().index < page().lastPage) {
                <button type="button" class="btn btn-sm" (click)="goToPage(page().index + 1)">
                  {{ page().index === 0 ? 'Show all ' + page().total : 'Next' }}
                </button>
              }
            </nav>
          }
          <span role="status">{{ notice() }}</span>
        </div>
      </section>
    } @else {
      <section role="tooltip">
        @if (page().total > 1) {
          <strong>{{ page().total }} marks · select to inspect</strong>
        }
        <ng-container *ngTemplateOutlet="details" />
      </section>
    }
    <ng-template #details>
      @for (row of pinned() ? page().rows : page().rows.slice(0, 1); track row.id) {
        <article>
          <header>
            <strong>{{ row.badge }}</strong>
            @if (pinned() && page().total > 1) {
              <button
                type="button"
                class="btn btn-sm"
                [attr.aria-keyshortcuts]="canInspect()?.(row.id) ? 'Shift+Enter' : null"
                (keydown.shift.enter)="inspectRow($event, row.id)"
                (click)="focusRow(row.id)"
              >
                Focus #{{ row.recordId }}
              </button>
            } @else {
              <span>#{{ row.recordId }}</span>
            }
          </header>
          <div>{{ row.summary }}</div>
          <dl>
            @for (field of row.fields; track field.name) {
              <dt>{{ field.name }}</dt>
              <dd>
                {{
                  field.name === 'Strategy' && !canReadStrategies()
                    ? 'Hidden · needs strategies.read'
                    : field.value
                }}
              </dd>
            }
          </dl>
          @if (pinned()) {
            <footer>
              @if (row.strategyId !== undefined && canReadStrategies()) {
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="active() && canReadStrategies() && isolate.emit(row.strategyId)"
                >
                  Only this strategy
                </button>
              }
              @if (filtered()) {
                <button type="button" class="btn btn-sm" (click)="active() && showAll.emit()"
                  >Show all</button
                >
              }
              @if (canInspect()?.(row.id)) {
                <button type="button" class="btn btn-sm" (click)="active() && inspect.emit(row.id)">
                  Open trade inspector
                </button>
              }
              @if (canReplay()?.(row.id)) {
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="active() && replayTrade.emit(row.id)"
                >
                  Replay this trade
                </button>
              }
              @if (row.tester; as tester) {
                <button
                  type="button"
                  class="btn btn-sm"
                  (click)="active() && tradeDetail.emit(tester)"
                >
                  Open in trade detail
                </button>
              }
              <button type="button" class="btn btn-sm" (click)="copy(row)">Copy ID</button>
            </footer>
          }
        </article>
      } @empty {
        <span role="status">This mark is no longer in view.</span>
      }
    </ng-template>
  `,
  styles: [
    `
      :host {
        position: absolute;
        display: flex;
        flex-direction: column;
        z-index: 12;
        box-sizing: border-box;
        overflow: hidden;
        overscroll-behavior: contain;
        overflow-wrap: anywhere;
        color: var(--text-primary);
        font: 12px/1.45 var(--font-family);
        font-variant-numeric: tabular-nums;
        background: var(--rk-surface);
        border: 1px solid var(--rk-hairline-strong);
        border-radius: 8px;
      }
      :host(.preview) {
        pointer-events: none;
      }
      section {
        display: flex;
        flex-direction: column;
        min-height: 0;
        max-height: inherit;
      }
      .body {
        display: contents;
      }
      [data-scroll='rows'] .rows,
      [data-scroll='body'] .body,
      [data-scroll='dialog'] {
        display: block;
        overflow: auto;
        overscroll-behavior: contain;
      }
      [data-scroll='dialog'] > header button {
        order: -1;
      }
      section > header,
      nav {
        flex: none;
        background: var(--rk-surface-sunken);
        padding: 5px 10px;
      }
      article,
      [role='status']:not(:empty) {
        display: block;
        padding: 8px 10px;
      }
      article + article {
        border-top: 1px solid var(--rk-hairline);
      }
      header,
      nav,
      footer {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px;
      }
      header,
      nav {
        justify-content: space-between;
      }
      dl {
        display: grid;
        grid-template-columns: minmax(0, 30%) minmax(0, 1fr);
        gap: 3px 6px;
        margin: 6px 0;
      }
      dt {
        color: var(--text-secondary);
      }
      dd {
        margin: 0;
      }
      button:focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: 1px;
      }
    `,
  ],
})
export class MarkInspectorComponent {
  private readonly auth = inject(AuthService);
  protected readonly canReadStrategies = computed(() =>
    this.auth.hasPermission(Permission.StrategiesRead),
  );
  readonly box = input.required<Rect>();
  protected readonly scrollArea = computed(() => inspectorScrollArea(this.box()));
  readonly page = input.required<InspectorPage>();
  readonly currentPage = input<((page: InspectorPage) => boolean) | null>(null);
  readonly pinned = input(false);
  readonly filtered = input(false);
  readonly dismiss = output<void>();
  readonly focusMark = output<string>();
  readonly changePage = output<number>();
  readonly isolate = output<number>();
  readonly showAll = output<void>();
  readonly tradeDetail = output<NonNullable<InspectorRecord['tester']>>();
  /** P1-INSP: whether a row offers "Open trade inspector"; null (the default, chart-readability off): never. */
  readonly canInspect = input<((id: string) => boolean) | null>(null);
  /** The mark id of the row to open in the full trade inspector. */
  readonly inspect = output<string>();
  readonly canReplay = input<((id: string) => boolean) | null>(null);
  readonly replayTrade = output<string>();
  protected active(): boolean {
    return this.pinned() && (this.currentPage()?.(this.page()) ?? true);
  }

  protected inspectRow(event: Event, id: string): void {
    if (!this.canInspect()?.(id)) return;
    event.preventDefault();
    event.stopPropagation();
    const key = event as KeyboardEvent;
    if (!key.repeat && !key.isComposing && this.active()) this.inspect.emit(id);
  }

  protected readonly notice = linkedSignal({ source: this.page, computation: (): string => '' });

  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  private returnToTop(): void {
    const close = this.closeButton()?.nativeElement;
    const dialog = close?.closest('section');
    if (!dialog) return;
    const area = this.scrollArea();
    const scroller = area === 'dialog' ? dialog : dialog.querySelector<HTMLElement>('.' + area);
    if (scroller) scroller.scrollTop = 0;
    close?.focus({ preventScroll: true });
  }

  protected goToPage(index: number): void {
    if (!this.active()) return;
    this.returnToTop();
    this.changePage.emit(index);
  }

  protected focusRow(id: string): void {
    if (!this.active()) return;
    this.returnToTop();
    this.focusMark.emit(id);
  }

  protected async copy(row: InspectorRow): Promise<void> {
    if (!this.active()) return;
    const page = this.page();
    try {
      await navigator.clipboard.writeText(row.recordId);
      if (this.page() === page && this.active()) this.notice.set('Copied ID ' + row.recordId);
    } catch {
      if (this.page() === page && this.active())
        this.notice.set('Copy unavailable. ID ' + row.recordId);
    }
  }
}
