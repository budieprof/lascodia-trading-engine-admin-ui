import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DOCK_MIN, RAIL_MIN, type ImmersiveSizes } from './immersive-workspace';

/** Pointer capture keeps drags local and releases on cancel, removal and pointerup. */
@Component({
  selector: 'app-workspace-resizer',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'separator',
    tabindex: '0',
    '[attr.aria-label]': 'label()',
    '[attr.aria-valuenow]': 'value()',
    '[attr.aria-valuemin]': 'minimum()',
    '[attr.aria-valuemax]': 'maximum()',
    '[attr.aria-valuetext]': 'value()+" pixels"',
    '[attr.aria-orientation]': "part()==='dock' ? 'horizontal':'vertical'",
    '[class.dock]': "part()==='dock'",
    '(pointerdown)': 'begin($event)',
    '(pointermove)': 'drag($event)',
    '(keydown)': 'key($event)',
  },
  styles: [
    `
      :host {
        position: absolute;
        z-index: 22;
        top: 0;
        bottom: 0;
        width: 6px;
        cursor: col-resize;
        touch-action: none;
      }
      :host(.dock) {
        left: 0;
        right: 0;
        top: 0;
        height: 6px;
        width: auto;
        cursor: row-resize;
      }
      :host(:hover),
      :host(:focus-visible) {
        background: var(--tv-blue);
      }
    `,
  ],
})
export class WorkspaceResizerComponent {
  readonly part = input.required<keyof ImmersiveSizes>();
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly maximum = input.required<number>();
  readonly delta = output<number>();
  minimum(): number {
    const part = this.part();
    return Math.min(
      this.maximum(),
      part === 'dock' ? DOCK_MIN : part === 'leftRail' ? RAIL_MIN.left : RAIL_MIN.right,
    );
  }
  private origin = 0;
  private start = 0;

  private axis(e: PointerEvent): number {
    return this.part() === 'dock'
      ? -e.clientY
      : this.part() === 'leftRail'
        ? e.clientX
        : -e.clientX;
  }
  begin(e: PointerEvent): void {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.origin = this.axis(e);
    this.start = this.value();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  drag(e: PointerEvent): void {
    if (!e.isPrimary || !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    this.delta.emit(this.start + this.axis(e) - this.origin - this.value());
  }
  key(e: KeyboardEvent): void {
    const dir =
      this.part() === 'dock'
        ? ['ArrowDown', 'ArrowUp']
        : this.part() === 'leftRail'
          ? ['ArrowLeft', 'ArrowRight']
          : ['ArrowRight', 'ArrowLeft'];
    const step = e.shiftKey ? 32 : 8;
    const amount =
      e.key === 'Home'
        ? -this.maximum()
        : e.key === 'End'
          ? this.maximum()
          : e.key === dir[0]
            ? -step
            : e.key === dir[1]
              ? step
              : 0;
    if (!amount) return;
    e.preventDefault();
    e.stopPropagation();
    this.delta.emit(amount);
  }
}
