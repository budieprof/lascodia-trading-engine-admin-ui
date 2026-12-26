import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { snapLabel, type SnapFeedback } from './snap-feedback';

/**
 * C13: what a snap did, shown at the snapped point while placing or dragging an anchor — a ring on the point and a
 * small label ("High 1.08520", "45°"). Display only: it takes no pointer events and changes no drawing. The live region
 * announces the same words for a screen reader, once per change.
 */
@Component({
  selector: 'app-snap-indicator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (at() && feedback()) {
      <span
        class="si-ring"
        [style.left.px]="at()!.x"
        [style.top.px]="at()!.y"
        aria-hidden="true"
      ></span>
      <span
        class="si-label"
        data-testid="snap-label"
        [style.left.px]="at()!.x + 10"
        [class.to-left]="at()!.labelOnLeft"
        [style.top.px]="at()!.y < 22 ? at()!.y + 10 : at()!.y - 22"
      >
        {{ text() }}
      </span>
    }
    <span class="si-live" role="status" aria-live="polite">{{
      text() ? 'Snapped to ' + text() : ''
    }}</span>
  `,
  styles: `
    :host {
      /* An idle live region needs no full-chart stacking context. */
      display: contents;
      pointer-events: none;
    }
    .si-ring,
    .si-label {
      z-index: 24;
    }
    .si-ring {
      position: absolute;
      width: 12px;
      height: 12px;
      margin: -6px 0 0 -6px;
      box-sizing: border-box;
      border: 2px solid var(--tv-blue, #2962ff);
      border-radius: 50%;
      background: transparent;
    }
    .si-label {
      position: absolute;
      padding: 1px 6px;
      border-radius: 3px;
      background: var(--tv-blue, #2962ff);
      color: #fff;
      font-size: 11px;
      line-height: 16px;
      white-space: nowrap;
    }
    .si-label.to-left {
      transform: translateX(calc(-100% - 20px));
    }
    .si-live {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  `,
})
export class SnapIndicatorComponent {
  /** The snapped point in the chart element's pixels, or null while nothing is snapped. */
  readonly at = input<{ x: number; y: number; labelOnLeft?: boolean } | null>(null);
  readonly feedback = input<SnapFeedback | null>(null);
  /** The instrument's price formatter (its digits). */
  readonly formatPrice = input<(p: number) => string>((p) => String(p));

  readonly text = computed(() => {
    const f = this.feedback();
    return f && this.at() ? snapLabel(f, this.formatPrice()) : '';
  });
}
