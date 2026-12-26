import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MAIN_CHART_KEYS, type PaneChrome } from './pane-chrome';
import type { LinkedDrawings } from './linked-drawings';

/** A fixed row outside the plot. Pointer feedback must never shift the price scale. */
@Component({
  selector: 'app-linked-pane-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'group',
    '[attr.aria-label]': 'chrome().description',
    '[class.active]': 'chrome().active',
  },
  template: `
    <span
      class="chip"
      [attr.data-testid]="chrome().id === 'main' ? 'main-link-chip' : 'panel-link-chip'"
      [attr.data-link-tone]="chrome().linkTone"
      [title]="chrome().description + ' F6 moves to the next chart. Shift + F6 moves back.'"
    >
      <span class="chart-number" [attr.data-index]="chrome().label.split(' ').at(-1)">{{
        chrome().label
      }}</span>
      · {{ chrome().linkLabel }}{{ chrome().active ? ' · active' : '' }}
    </span>
    <div
      class="words"
      tabindex="0"
      role="group"
      aria-label="Linked chart details"
      [title]="details()"
    >
      @if (gap()) {
        <span data-testid="panel-crosshair-gap">{{ gap() }}</span>
      }
      @if (range()) {
        <span data-testid="panel-range-gap">{{ range() }}</span>
      }
      @if (mainKeys()) {
        <span data-testid="panel-main-keys">{{ mainKeys() }}</span>
      }
      @if (drawings()?.summary) {
        <span data-testid="panel-drawings">{{ drawingWords() }}</span>
      }
      @if (!details()) {
        <span>F6 next chart · Shift + F6 previous</span>
      }
    </div>
  `,
  styles: [
    `
      :host {
        position: absolute;
        inset: auto 0 0;
        display: flex;
        align-items: center;
        gap: 8px;
        height: 26px;
        padding: 0 6px;
        box-sizing: border-box;
        border-top: 1px solid var(--rk-hairline-strong);
        background: var(--rk-surface);
        color: var(--tv-ink);
        font-size: 11px;
        white-space: nowrap;
        overflow: hidden;
      }
      @media (max-width: 767px) {
        :host {
          display: grid;
          grid-template: 1fr 1fr / minmax(0, 1fr);
          height: 44px;
          gap: 0;
          container-type: inline-size;
        }
        @container (max-width: 140px) {
          .chart-number {
            font-size: 0;
          }
          .chart-number::after {
            content: attr(data-index);
            font-size: 11px;
          }
        }
      }
      .chip {
        font-weight: 600;
      }
      :host(.active) .chip {
        border-inline-start: 3px solid var(--rk-focus);
        padding-inline-start: 5px;
      }
      .words {
        overflow-x: auto;
        min-width: 0;
        scrollbar-width: thin;
      }
      .words:focus-visible {
        outline: 2px solid var(--rk-focus);
        outline-offset: -2px;
      }
      .words span + span {
        margin-inline-start: 12px;
      }
    `,
  ],
})
export class LinkedPaneStatusComponent {
  readonly chrome = input.required<PaneChrome>();
  readonly gap = input<string>();
  readonly range = input<string>();
  readonly drawings = input<LinkedDrawings>();
  protected readonly mainKeys = computed(() =>
    this.chrome().active && this.chrome().id !== 'main' ? MAIN_CHART_KEYS : '',
  );
  readonly drawingWords = computed(() => {
    const drawings = this.drawings();
    if (!drawings?.summary) return '';
    const reasons = Array.from(new Set(drawings.skipped.map((s) => s.words)));
    return [drawings.summary, ...reasons].join(' ');
  });
  readonly details = computed(() =>
    [this.gap(), this.range(), this.mainKeys(), this.drawingWords()].filter(Boolean).join(' '),
  );
}
