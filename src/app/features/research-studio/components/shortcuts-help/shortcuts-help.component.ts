import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

import { SHORTCUTS, displayKeys } from '../../model/shortcuts';

/** The keyboard shortcuts of the study editor, from the same table the handler uses. */
@Component({
  selector: 'app-rs-shortcuts-help',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalA11yDirective],
  template: `
    <div class="backdrop" (click)="closed.emit()" aria-hidden="true"></div>
    <div
      class="dlg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rs-keys-title"
      appModalA11y
      (dismiss)="closed.emit()"
    >
      <header class="head">
        <h3 id="rs-keys-title">Keyboard shortcuts</h3>
        <button type="button" class="btn" data-autofocus (click)="closed.emit()" aria-label="Close">
          ×
        </button>
      </header>
      <table class="tbl">
        <thead>
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          @for (s of shortcuts; track s.keys) {
            <tr>
              <th scope="row">
                <kbd>{{ keys(s.keys) }}</kbd>
              </th>
              <td>{{ s.description }}</td>
            </tr>
          }
        </tbody>
      </table>
      @if (tabs().length) {
        <h4 id="rs-keys-tabs">Tabs</h4>
        <table class="tbl" aria-labelledby="rs-keys-tabs" data-testid="rs-keys-tabs">
          <thead>
            <tr>
              <th scope="col">Keys</th>
              <th scope="col">Tab</th>
            </tr>
          </thead>
          <tbody>
            @for (t of tabs(); track t; let i = $index) {
              <tr>
                <th scope="row">
                  @if (i < 8) {
                    <kbd>{{ keys('Alt+' + (i + 1)) }}</kbd>
                  } @else {
                    <kbd>{{ keys('Alt+G') }}</kbd>, then {{ i + 1 }}
                  }
                </th>
                <td>{{ i + 1 }}. {{ t }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
      <p class="muted">
        Every control is reachable with Tab. In the tab row, ← → move through all
        {{ tabs().length || 'the' }} tabs and Home / End jump to the first / last; “All tabs” (or
        {{ keys('Alt+G') }}) lists every tab. Dialogs close with Escape and return focus to where it
        was.
      </p>
    </div>
  `,
  styles: [
    `
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.35);
        z-index: 1000;
      }
      .dlg {
        position: fixed;
        z-index: 1001;
        top: 10vh;
        left: 50%;
        transform: translateX(-50%);
        width: min(560px, 94vw);
        max-height: 80vh;
        overflow: auto;
        background: var(--bg-primary, var(--bg-secondary, #fff));
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 14px 16px;
        font-size: 0.86rem;
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      h3 {
        margin: 0;
        font-size: 1rem;
      }
      h4 {
        margin: 12px 0 0;
        font-size: 0.9rem;
      }
      .btn {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 2px 9px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .tbl {
        width: 100%;
        border-collapse: collapse;
        margin-top: 8px;
      }
      .tbl th,
      .tbl td {
        text-align: left;
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
      }
      kbd {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 0.8rem;
        border: 1px solid var(--border);
        border-radius: 4px;
        padding: 0 4px;
      }
      .muted {
        color: var(--text-tertiary);
        font-size: 0.8rem;
      }
    `,
  ],
})
export class ShortcutsHelpComponent {
  readonly isMac = input(false);
  /** The editor's tab labels, in order (Alt+1 … Alt+8 reach the first eight; Alt+G lists them all). */
  readonly tabs = input<readonly string[]>([]);
  readonly closed = output<void>();
  readonly shortcuts = SHORTCUTS;

  keys(k: string): string {
    return displayKeys(k, this.isMac());
  }
}
