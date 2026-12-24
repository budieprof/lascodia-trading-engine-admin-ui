import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

let nextId = 0;

/**
 * Master-detail (docs/design/research-ui-kit.md §6.6). The list (default content) and, while `open`, the detail pane
 * (`[rkDetail]` content). At ≥ 1180 px the detail sits BESIDE the list as a sticky side panel (the list stays usable);
 * narrower — and at 200 % zoom — it is a drawer over the page with a scrim. Either way it is a labelled dialog region
 * with `appModalA11y` (focus moves in, Escape closes, focus returns to the row that opened it); the drawer traps Tab,
 * the side panel does not (the list beside it stays reachable).
 *
 *   <rk-split-view [open]="!!selected()" [title]="'Day ' + selected()?.day" (closed)="selected.set(null)">
 *     <table>…rows (click / Enter selects)…</table>
 *     <div rkDetail>…the selected record…</div>
 *   </rk-split-view>
 */
@Component({
  selector: 'rk-split-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    <div
      class="split"
      [class.open]="open()"
      [class.page-mode]="pageMode()"
      [style.--rk-detail-w]="detailWidth()"
    >
      <div class="master">
        <ng-content />
      </div>
      @if (open()) {
        @if (!pageMode()) {
          <div class="scrim" aria-hidden="true" (click)="closed.emit()"></div>
        }
        <aside
          class="detail"
          role="dialog"
          [attr.aria-modal]="wide() || pageMode() ? null : 'true'"
          [attr.aria-labelledby]="titleId"
          tabindex="-1"
          appModalA11y
          [appModalA11yTrap]="!wide() && !pageMode()"
          (dismiss)="closed.emit()"
          [attr.data-testid]="testId()"
        >
          <header class="dhead">
            <div class="dtitles">
              @if (eyebrow()) {
                <span class="eyebrow">{{ eyebrow() }}</span>
              }
              <h3 class="dtitle" [id]="titleId">{{ title() }}</h3>
            </div>
            <button
              type="button"
              class="btn btn-sm btn-ghost close"
              (click)="closed.emit()"
              data-autofocus
            >
              @if (pageMode()) {
                ‹ Back to the list<span class="sr-only"> from {{ title() }}</span>
              } @else {
                Close <span class="sr-only">{{ title() }}</span>
              }
            </button>
          </header>
          <div class="dbody">
            <ng-content select="[rkDetail]" />
          </div>
        </aside>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .split {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        align-items: start;
      }
      .master {
        min-width: 0;
      }
      .detail {
        background: var(--rk-surface, var(--bg-primary));
        border: 1px solid var(--rk-hairline-strong, var(--border));
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--shadow-lg);
        min-width: 0;
        outline: none;
      }
      .dhead {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 8px;
        padding: 12px 14px 10px;
        border-bottom: 1px solid var(--rk-hairline, var(--border));
      }
      .dtitles {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .eyebrow {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .dtitle {
        margin: 0;
        font-size: 15px;
        font-weight: 650;
        overflow-wrap: anywhere;
      }
      .dbody {
        position: relative;
        padding: 12px 14px 16px;
        overflow: auto;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
      }
      /* Narrow (and 200 % zoom): a drawer from the right over a scrim. */
      .scrim {
        position: fixed;
        inset: 0;
        background: var(--backdrop-scrim, rgba(0, 0, 0, 0.4));
        z-index: 80;
        animation: rk-fade var(--dur-base, 0.2s) var(--ease-out-soft, ease);
      }
      .detail {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        width: min(100vw, 520px);
        border-radius: 0;
        z-index: 81;
        display: flex;
        flex-direction: column;
        animation: rk-slide var(--dur-slow, 0.3s) var(--ease-press, ease);
      }
      @media (min-width: 1180px) {
        .split.open {
          grid-template-columns: minmax(0, 1fr) minmax(320px, var(--rk-detail-w, 400px));
        }
        .scrim {
          display: none;
        }
        .detail {
          position: sticky;
          top: 12px;
          width: auto;
          max-height: calc(100vh - 24px);
          border-radius: var(--rk-radius, 10px);
          box-shadow: var(--rk-shadow, none);
          animation: rk-fade var(--dur-base, 0.2s) var(--ease-out-soft, ease);
        }
      }
      /* Kit v3 full-page mode (below 1180 px): the detail replaces the list in the page flow — no drawer, no scrim. */
      .page-mode.open .master {
        display: none;
      }
      .page-mode .detail {
        position: static;
        width: auto;
        max-height: none;
        border-radius: var(--rk-radius, 10px);
        box-shadow: var(--rk-shadow, none);
        animation: rk-fade var(--dur-base, 0.2s) var(--ease-out-soft, ease);
      }
      @keyframes rk-fade {
        from {
          opacity: 0;
        }
      }
      @keyframes rk-slide {
        from {
          transform: translateX(24px);
          opacity: 0;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .scrim,
        .detail {
          animation: none;
        }
      }
    `,
  ],
})
export class RkSplitViewComponent {
  readonly open = input(false);
  readonly title = input('Details');
  readonly eyebrow = input<string | null>(null);
  readonly testId = input<string | null>(null);
  /** Kit v3: detail pane width beside the list (≥ 1180 px): default 400 px, wide 560 px, xwide 720 px. */
  readonly width = input<'default' | 'wide' | 'xwide'>('default');
  /** Kit v3: below 1180 px, `drawer` (default) slides over the page; `page` replaces the list with the detail. */
  readonly narrowMode = input<'drawer' | 'page'>('drawer');
  readonly closed = output<void>();
  readonly detailWidth = computed(
    () => ({ default: '400px', wide: '560px', xwide: '720px' })[this.width()],
  );
  readonly pageMode = computed(() => this.narrowMode() === 'page' && !this.wide());
  readonly titleId = `rk-detail-${++nextId}`;
  /** Side panel (≥ 1180 px) or drawer: the drawer is modal and traps Tab, the side panel is not and does not. */
  readonly wide = signal(false);

  constructor() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1180px)');
    this.wide.set(mq.matches);
    const on = (e: MediaQueryListEvent) => this.wide.set(e.matches);
    mq.addEventListener?.('change', on);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener?.('change', on));
  }
}
