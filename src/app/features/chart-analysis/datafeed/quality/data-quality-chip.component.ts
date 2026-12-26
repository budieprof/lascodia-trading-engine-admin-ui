import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { TONE_GLYPH, TONE_WORD, type DataQuality, type QualityTone } from './data-quality';

/**
 * The chart's data-quality chip (roadmap C26): one glyph + word for the worst state ("Data OK", "Feed stale +1",
 * "Data: 2 unknown"), and on click a details popover with every row of the {@link DataQuality} model — feed, session,
 * quote age, missing intervals, stale or backfilled, time zone, precision, units, volume, time axis, scripts.
 *
 * Display only: no request, no trading control (NFR-CH01). The popover is non-modal (`appModalA11y`, no trap):
 * focus moves in, Escape closes it and focus returns to the chip.
 *
 * The popover is `position: fixed`, placed from the chip's rectangle by {@link placeDataQualityPopover} when it opens
 * and on every window resize or scroll while open, so the chart pane (or the watchlist beside it) never clips it.
 */
@Component({
  selector: 'app-data-quality-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    @if (quality(); as q) {
      <span class="wrap">
        <button
          type="button"
          class="chip"
          [attr.data-tone]="q.tone"
          [attr.aria-expanded]="open()"
          aria-haspopup="dialog"
          [attr.aria-label]="q.ariaLabel"
          data-testid="data-quality-chip"
          #chipButton
          (click)="toggle()"
        >
          <span class="glyph" aria-hidden="true">{{ glyph(q.tone) }}</span>
          {{ q.chipText }}
        </button>
        @if (open()) {
          <div
            class="pop"
            #popover
            role="dialog"
            [style.top.px]="placement().top"
            [style.left.px]="placement().left"
            [style.width.px]="placement().width"
            [style.max-height.px]="placement().maxHeight"
            [attr.aria-label]="'Data quality of ' + q.symbol"
            appModalA11y
            [appModalA11yTrap]="false"
            (dismiss)="close()"
            data-testid="data-quality-details"
          >
            <div class="head">
              <span class="title">Data quality · {{ q.symbol }}</span>
              <button
                type="button"
                class="x"
                aria-label="Close data quality"
                data-autofocus
                (click)="close()"
              >
                ×
              </button>
            </div>
            <dl>
              @for (row of q.rows; track row.id) {
                <div class="row" [attr.data-row]="row.id" [attr.data-tone]="row.tone">
                  <dt>{{ row.label }}</dt>
                  <dd>
                    <span class="value"
                      ><span class="glyph" aria-hidden="true">{{ glyph(row.tone) }}</span
                      >{{ row.value
                      }}<span class="sr">{{ ' (' + toneWord(row.tone) + ')' }}</span></span
                    >
                    @if (row.detail) {
                      <span class="detail">{{ row.detail }}</span>
                    }
                    @if (row.items?.length) {
                      <ul>
                        @for (item of row.items; track $index) {
                          <li>{{ item }}</li>
                        }
                      </ul>
                    }
                  </dd>
                </div>
              }
            </dl>
          </div>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      position: relative;
      pointer-events: auto;
    }
    .wrap {
      position: relative;
      display: inline-flex;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: inherit;
      font-size: 10px;
      line-height: 1.4;
      padding: 0 5px;
      border-radius: 3px;
      border: 1px solid var(--border, rgba(120, 123, 134, 0.35));
      background: transparent;
      color: var(--text-muted, #787b86);
      cursor: pointer;
      white-space: nowrap;
    }
    .chip:focus-visible,
    .x:focus-visible {
      outline: 2px solid var(--accent, #2962ff);
      outline-offset: 2px;
    }
    [data-tone='ok'] .glyph,
    .chip[data-tone='ok'] .glyph {
      color: #26a69a;
    }
    [data-tone='warn'] .glyph,
    .chip[data-tone='warn'] {
      color: var(--tone-amber, #ffa726);
    }
    .chip[data-tone='warn'] {
      border-color: currentColor;
    }
    [data-tone='bad'] .glyph,
    .chip[data-tone='bad'] {
      color: var(--tone-red, #ef4444);
    }
    .chip[data-tone='bad'] {
      border-color: currentColor;
    }
    [data-tone='info'] .glyph {
      color: var(--accent, #2962ff);
    }
    .pop {
      position: fixed;
      z-index: 1000;
      box-sizing: border-box;
      width: 340px;
      max-height: calc(100vh - 16px);
      overflow: auto;
      overscroll-behavior: contain;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid var(--border, rgba(120, 123, 134, 0.35));
      background: var(--bg-elevated, var(--bg-primary, #fff));
      color: var(--text-primary, #131722);
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
      font-size: 11px;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .title {
      font-weight: 600;
    }
    .x {
      border: 0;
      background: transparent;
      color: inherit;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
      padding: 0 4px;
    }
    dl {
      margin: 0;
    }
    .row {
      display: grid;
      grid-template-columns: 104px 1fr;
      gap: 6px;
      padding: 4px 0;
      border-top: 1px solid var(--border, rgba(120, 123, 134, 0.2));
    }
    dt {
      color: var(--text-muted, #787b86);
    }
    dd {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .value .glyph {
      margin-right: 4px;
    }
    .detail {
      color: var(--text-muted, #787b86);
    }
    ul {
      margin: 2px 0 0;
      padding-left: 14px;
      font-variant-numeric: tabular-nums;
    }
    .sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class DataQualityChipComponent {
  /** The chart's {@link DataQuality}; null shows nothing. */
  readonly quality = input<DataQuality | null>(null);

  readonly open = signal(false);
  /** Rows the popover lists (for tests and the host's own use). */
  readonly rowCount = computed(() => this.quality()?.rows.length ?? 0);
  /** Where the open popover sits in the viewport (fixed coordinates). */
  readonly placement = signal<PopoverPlacement>({
    top: 0,
    left: 0,
    width: POPOVER_WIDTH,
    maxHeight: POPOVER_MAX_HEIGHT,
    above: false,
  });

  private readonly chipButton = viewChild<ElementRef<HTMLElement>>('chipButton');
  private readonly popover = viewChild<ElementRef<HTMLElement>>('popover');
  private readonly injector = inject(Injector);
  private readonly onViewportChange = (): void => this.reposition();
  private listening = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopListening());
  }

  toggle(): void {
    if (this.open()) this.close();
    else this.openPopover();
  }

  close(): void {
    this.open.set(false);
    this.stopListening();
  }

  /** Places the open popover from the chip's current rectangle, inside the viewport. */
  reposition(): void {
    if (!this.open() || typeof window === 'undefined') return;
    const chip = this.chipButton()?.nativeElement;
    if (!chip) return;
    // scrollHeight is the content's full height whatever max-height currently caps it at.
    const content = this.popover()?.nativeElement.scrollHeight ?? 0;
    this.placement.set(
      placeDataQualityPopover(chip.getBoundingClientRect(), content, {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  }

  private openPopover(): void {
    this.open.set(true);
    // A first placement before it renders (content height unknown: assume the cap), so it never
    // appears at 0,0; then again once it is in the DOM and its content height is known (twice: the
    // second re-measures after the first fixed its width).
    this.reposition();
    this.startListening();
    afterNextRender(
      () => {
        // Out of the chart's stacking contexts: the watchlist and side panes sit above the legend, so a fixed
        // popover left inside it was drawn under them (live check 2026-12-26). Angular still removes it on close.
        const el = this.popover()?.nativeElement;
        if (el && typeof document !== 'undefined' && el.parentElement !== document.body)
          document.body.appendChild(el);
        this.reposition();
        this.reposition();
      },
      { injector: this.injector },
    );
  }

  private startListening(): void {
    if (this.listening || typeof window === 'undefined') return;
    window.addEventListener('resize', this.onViewportChange);
    // Capture: a scroll in ANY container (the chart's panes, the page) moves the chip.
    window.addEventListener('scroll', this.onViewportChange, true);
    this.listening = true;
  }

  private stopListening(): void {
    if (!this.listening) return;
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('scroll', this.onViewportChange, true);
    this.listening = false;
  }

  glyph(tone: QualityTone): string {
    return TONE_GLYPH[tone];
  }

  toneWord(tone: QualityTone): string {
    return TONE_WORD[tone];
  }
}

/** The popover's preferred width and height cap (px). */
export const POPOVER_WIDTH = 340;
export const POPOVER_MAX_HEIGHT = 480;

/** A fixed-position placement in viewport coordinates. */
export interface PopoverPlacement {
  top: number;
  left: number;
  width: number;
  /** The popover scrolls inside beyond this. */
  maxHeight: number;
  /** True when it opens above the chip. */
  above: boolean;
}

/**
 * Where the data-quality popover goes so it is wholly inside the viewport: below the chip, left-aligned with it;
 * flipped to end at the chip's right edge when it would run past the right side; flipped above the chip when the
 * content does not fit below and there is more room above; always clamped `margin` px inside every edge, its height
 * capped by the room it has (the content then scrolls inside). Pure, for tests.
 *
 * @param anchor the chip's rectangle (`getBoundingClientRect()`)
 * @param contentHeight the popover content's natural height (0 = not measured yet: assume the cap)
 * @param viewport `window.innerWidth` / `innerHeight`
 */
export function placeDataQualityPopover(
  anchor: Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'>,
  contentHeight: number,
  viewport: { width: number; height: number },
  options: { width?: number; maxHeight?: number; margin?: number; gap?: number } = {},
): PopoverPlacement {
  const margin = options.margin ?? 8;
  const gap = options.gap ?? 4;
  const cap = options.maxHeight ?? POPOVER_MAX_HEIGHT;
  const width = Math.max(0, Math.min(options.width ?? POPOVER_WIDTH, viewport.width - 2 * margin));

  let left = anchor.left;
  if (left + width > viewport.width - margin) left = anchor.right - width;
  left = clamp(left, margin, viewport.width - margin - width);

  const wanted = Math.min(contentHeight > 0 ? contentHeight : cap, cap);
  const room = Math.max(0, viewport.height - 2 * margin);
  const below = Math.max(0, viewport.height - margin - (anchor.bottom + gap));
  const aboveRoom = Math.max(0, anchor.top - gap - margin);

  if (wanted <= below || below >= aboveRoom) {
    // No room at all below (and none above either): use the viewport and let the clamp lift it.
    const maxHeight = below > 0 ? Math.min(wanted, below) : Math.min(wanted, room);
    const top = clamp(anchor.bottom + gap, margin, viewport.height - margin - maxHeight);
    return { top, left, width, maxHeight, above: false };
  }
  const maxHeight = Math.min(wanted, aboveRoom, room);
  const top = clamp(anchor.top - gap - maxHeight, margin, viewport.height - margin - maxHeight);
  return { top, left, width, maxHeight, above: true };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
