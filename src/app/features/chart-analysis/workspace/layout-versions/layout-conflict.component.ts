import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { conflictHeadline, type ConflictChoice, type LayoutConflict } from './layout-conflict';

/**
 * C15 · the visible conflict: what differs between this tab's edit and the change saved elsewhere, and three choices
 * that each keep both sides. Focus starts on "Keep both", the choice that replaces nothing. Escape closes it without
 * choosing (the edit stays unsaved, and the save status says so).
 */
@Component({
  selector: 'app-layout-conflict',
  standalone: true,
  imports: [ModalA11yDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (conflict(); as c) {
      <div class="lc-backdrop">
        <div
          class="lc-dialog"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lc-title"
          aria-describedby="lc-desc"
          appModalA11y
          (dismiss)="dismissed.emit()"
          data-testid="layout-conflict"
        >
          <h2 id="lc-title" class="lc-title">{{ headline() }}</h2>
          <p id="lc-desc" class="lc-desc">
            Your edit on this tab has not been saved. Choose which version to keep; the other is
            kept as well.
          </p>
          @if (c.differences.length) {
            <table class="lc-table" data-testid="layout-conflict-differences">
              <thead>
                <tr>
                  <th scope="col">Setting</th>
                  <th scope="col">Your edit</th>
                  <th scope="col">The other change</th>
                </tr>
              </thead>
              <tbody>
                @for (d of c.differences; track d.section) {
                  <tr>
                    <th scope="row">{{ d.label }}</th>
                    <td>{{ d.mine }}</td>
                    <td>{{ d.theirs }}</td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="lc-desc" data-testid="layout-conflict-same">
              Both versions hold the same settings this console shows; only this device's sizes or
              unseen fields differ.
            </p>
          }
          <p class="lc-note"
            >Pane heights and panel widths stay as they are on this device whichever you choose.</p
          >
          @if (problem(); as message) {
            <p role="alert" class="lc-desc">{{ message }}</p>
          }
          <div class="lc-actions">
            <button
              type="button"
              class="btn btn-sm"
              data-testid="layout-conflict-theirs"
              [attr.aria-disabled]="copying() || null"
              (click)="choose('theirs')"
            >
              Take the other change
            </button>
            <button
              type="button"
              class="btn btn-sm"
              data-testid="layout-conflict-mine"
              [attr.aria-disabled]="copying() || null"
              (click)="choose('mine')"
            >
              Keep my edit
            </button>
            <button
              type="button"
              class="btn btn-sm btn-primary"
              data-autofocus
              data-testid="layout-conflict-both"
              [attr.aria-disabled]="copying() || null"
              (click)="choose('both')"
            >
              Keep both
            </button>
          </div>
          <span role="status">{{
            copying() ? 'Saving a copy… Escape closes this dialog without cancelling the save.' : ''
          }}</span>
          <ul class="lc-explain">
            <li
              ><b>Keep both:</b> your edit becomes a new layout; this one keeps the other
              change.</li
            >
            <li
              ><b>Keep my edit:</b> the other change is kept as this layout's previous version.</li
            >
            <li
              ><b>Take the other change:</b> your edit is kept as this layout's previous
              version.</li
            >
          </ul>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .lc-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: grid;
        place-items: center;
        background: rgba(0, 0, 0, 0.45);
      }
      .lc-dialog {
        width: min(560px, calc(100vw - 32px));
        max-height: calc(100vh - 32px);
        overflow: auto;
        padding: 16px;
        border-radius: 8px;
        background: var(--tv-raised, var(--rk-surface, #ffffff));
        color: var(--tv-ink, var(--text-primary, #131722));
        font-size: 13px;
        box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
      }
      .lc-title {
        margin: 0 0 6px;
        font-size: 15px;
        font-weight: 600;
      }
      .lc-desc,
      .lc-note {
        margin: 0 0 10px;
      }
      .lc-note,
      .lc-explain {
        font-size: 12px;
        color: var(--tv-muted, #787b86);
      }
      .lc-table {
        width: 100%;
        margin-bottom: 10px;
        border-collapse: collapse;
        font-size: 12px;
      }
      .lc-table th,
      .lc-table td {
        padding: 4px 6px;
        border-bottom: 1px solid var(--tv-line, var(--rk-hairline-strong, rgba(120, 123, 134, 0.3)));
        text-align: left;
        vertical-align: top;
      }
      .lc-table thead th {
        font-weight: 600;
        color: var(--tv-muted, #787b86);
      }
      .lc-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 8px;
      }
      .lc-explain {
        margin: 10px 0 0;
        padding-left: 16px;
      }
    `,
  ],
})
export class LayoutConflictComponent {
  readonly conflict = input<LayoutConflict | null>(null);
  readonly copying = input(false);
  readonly problem = input<string | null>(null);
  readonly resolved = output<ConflictChoice>();
  /** Closed without a choice. */
  readonly dismissed = output<void>();
  readonly headline = computed(() => {
    const c = this.conflict();
    return c ? conflictHeadline(c) : '';
  });

  choose(choice: ConflictChoice): void {
    if (!this.copying()) this.resolved.emit(choice);
  }
}
