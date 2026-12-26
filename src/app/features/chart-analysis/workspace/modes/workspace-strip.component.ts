import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { SidebarComponent } from '../../../../layout/sidebar/sidebar.component';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type { IdentityChip } from './immersive-workspace';

@Component({
  selector: 'app-workspace-strip',
  imports: [SidebarComponent, ModalA11yDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (immersive()) {
      <button
        type="button"
        aria-haspopup="dialog"
        [attr.aria-expanded]="drawer()"
        (click)="toggleDrawer.emit()"
        >Administration</button
      >
    }
    @for (chip of chips(); track chip.key) {
      <span [class.warn]="chip.tone === 'warn'" [attr.data-testid]="'identity-' + chip.key">{{
        chip.text
      }}</span>
    }
    @if (returnLabel(); as label) {
      <button type="button" data-testid="focus-return" (click)="leaveFocus.emit()">{{
        label
      }}</button>
    }
    @if (immersive()) {
      <button type="button" data-testid="immersive-return" (click)="leaveShell.emit()"
        >Exit immersive</button
      >
    }
    @if (drawer()) {
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Administration"
        appModalA11y
        (dismiss)="toggleDrawer.emit()"
        class="scrim"
      >
        <button type="button" class="close" (click)="toggleDrawer.emit()">Close navigation</button>
        <app-sidebar class="drawer" (toggleCollapse)="toggleDrawer.emit()" />
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px 10px;
        padding: 4px 8px;
        background: var(--tv-bg);
        font-size: 12px;
        flex: none;
      }
      button,
      span {
        padding: 4px 8px;
        border-radius: 4px;
        overflow-wrap: anywhere;
      }
      button {
        background: var(--tv-active-bg);
        color: var(--tv-ink);
        border: 1px solid var(--tv-line);
        font: inherit;
        cursor: pointer;
      }
      button:hover {
        background: var(--tv-hover);
      }
      button:last-of-type {
        margin-left: auto;
      }
      span {
        background: var(--tv-hover);
      }
      .warn {
        border-left: 3px solid var(--accent);
        font-weight: 600;
      }
      .scrim {
        position: fixed;
        inset: 0;
        z-index: 1500;
        background: rgb(0 0 0 / 45%);
      }
      .close {
        position: absolute;
        right: 12px;
        top: 12px;
        z-index: 1501;
      }
    `,
  ],
})
export class WorkspaceStripComponent {
  readonly chips = input.required<IdentityChip[]>();
  readonly immersive = input(false);
  readonly drawer = input(false);
  readonly returnLabel = input<string | null>(null);
  readonly toggleDrawer = output<void>();
  readonly leaveShell = output<void>();
  readonly leaveFocus = output<void>();
}
