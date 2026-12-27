import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { UndoListRow, UndoListView } from './undo-list';

/**
 * C13: the visible undo history — TradingView's History list as a popover under the Undo / Redo buttons. Every step of
 * this chart, newest first for multiple editable instruments, the one the chart stands on marked
 * "now", the undone ones after it marked "undone" (words and a mark, not colour alone). A click on a row emits its
 * position; the page calls `chartUndo.jumpTo(position)`, which takes Undo / Redo that many times. Escape closes it
 * (appModalA11y; no Tab trap — a popover).
 */
@Component({
  selector: 'app-undo-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    @let v = view();
    <div
      class="ul"
      role="dialog"
      aria-label="Undo history"
      appModalA11y
      [appModalA11yTrap]="false"
      (dismiss)="dismissed.emit()"
      (pointerdown)="$event.stopPropagation()"
    >
      <div class="ul-head">
        <span class="ul-title">History</span>
        <span class="ul-count" data-testid="undo-list-count">{{ stepsText() }}</span>
      </div>
      @if (v.rows.length > 1) {
        <ol
          class="ul-list"
          [attr.aria-label]="v.newestFirst ? 'Steps, newest first' : 'Steps, oldest first'"
        >
          @for (r of shown(); track r.position) {
            <li>
              <button
                type="button"
                class="ul-row"
                [class.current]="r.state === 'current'"
                [class.undone]="r.state === 'undone'"
                [attr.aria-current]="r.state === 'current' ? 'step' : null"
                [attr.data-testid]="'undo-row-' + r.position"
                [attr.data-autofocus]="r.state === 'current' ? '' : null"
                [title]="titleOf(r)"
                (click)="r.state === 'current' ? null : jump.emit(r.position)"
              >
                <span class="ul-mark" aria-hidden="true">{{ markOf(r) }}</span>
                <span class="ul-label">{{ r.label }}</span>
                @if (r.state === 'current') {
                  <span class="ul-tag">now</span>
                } @else if (r.state === 'undone') {
                  <span class="ul-tag">undone</span>
                }
              </button>
            </li>
          }
        </ol>
      } @else {
        <p class="ul-empty" data-testid="undo-list-empty">
          Nothing to undo yet. Studies, scripts, chart settings and drawings you change appear here.
        </p>
      }
      @if (v.waiting) {
        <p class="ul-note" data-testid="undo-list-waiting">
          {{ v.waiting }} {{ v.waiting === 1 ? 'step' : 'steps' }} on other symbols
          {{ v.waiting === 1 ? 'waits' : 'wait' }} for their chart.
        </p>
      }
    </div>
  `,
  styles: `
    .ul {
      width: 280px;
      max-height: 400px;
      display: flex;
      flex-direction: column;
      padding: 6px 0;
      border-radius: 6px;
      background: var(--tv-bg, #fff);
      color: var(--tv-ink, #131722);
      box-shadow:
        0 2px 8px rgba(0, 0, 0, 0.2),
        0 0 0 1px var(--tv-line, #e0e3eb);
      font-size: 13px;
    }
    .ul-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      padding: 2px 12px 6px;
    }
    .ul-title {
      font-weight: 600;
    }
    .ul-count,
    .ul-tag,
    .ul-note {
      font-size: 11px;
      color: var(--tv-muted, #787b86);
    }
    .ul-list {
      margin: 0;
      padding: 0;
      list-style: none;
      overflow-y: auto;
    }
    .ul-row {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 5px 12px;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .ul-row:hover,
    .ul-row:focus-visible {
      background: var(--tv-hover, #f0f3fa);
    }
    .ul-row.current {
      background: var(--tv-active-bg, #e3effd);
      font-weight: 600;
      cursor: default;
    }
    .ul-row.undone .ul-label {
      color: var(--tv-muted, #787b86);
      font-style: italic;
    }
    .ul-mark {
      width: 14px;
      text-align: center;
      color: var(--tv-muted, #787b86);
    }
    .ul-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ul-empty,
    .ul-note {
      margin: 6px 12px 2px;
    }
    .ul-empty {
      color: var(--tv-muted, #787b86);
    }
  `,
})
export class UndoListComponent {
  /** `chartUndo.undoList()`. */
  readonly view = input.required<UndoListView>();
  /** Bound the rendered rows while preserving their original jump positions. */
  readonly limit = input(200);
  /** A row was clicked: the page calls `chartUndo.jumpTo(position)`. */
  readonly jump = output<number>();
  readonly dismissed = output<void>();

  readonly shown = computed(() => {
    const rows = this.view().rows;
    const visible = rows.length > this.limit() ? [rows[0], ...rows.slice(-this.limit() + 1)] : rows;
    return this.view().newestFirst ? [...visible].reverse() : visible;
  });

  readonly stepsText = computed(() => {
    const v = this.view();
    const steps = v.rows.length - 1;
    const undone = steps - v.current;
    if (!steps) return 'no steps';
    return `${steps} ${steps === 1 ? 'step' : 'steps'}${undone ? ` · ${undone} undone` : ''}`;
  });

  markOf(r: UndoListRow): string {
    if (r.kind === 'start') return '○';
    if (r.state === 'current') return '●';
    return r.kind === 'drawing' ? '✎' : '•';
  }

  titleOf(r: UndoListRow): string {
    const v = this.view();
    if (r.state === 'current') return 'The chart is here';
    const n = Math.abs(v.current - r.position);
    const times = n === 1 ? 'once' : `${n} times`;
    return r.position < v.current
      ? `Go back here (undo ${times})`
      : `Bring this back (redo ${times})`;
  }
}
