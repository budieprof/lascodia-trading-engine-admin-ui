import { computed, DestroyRef, inject, signal } from '@angular/core';
import { LayoutNavigation } from '../../../../layout/layout-navigation';
import {
  DEFAULT_IMMERSIVE_SIZES,
  enterImmersive,
  exitImmersive,
  fitSizes,
  IMMERSIVE_OFF,
  loadImmersiveSizes,
  resize,
  saveImmersiveSizes,
  toggleAdminDrawer,
  type ImmersiveSizes,
  type ShellSnapshot,
} from './immersive-workspace';

/** Page lifetime only. The size of a split chart body can change without a window resize. */
export class ChartShell {
  private readonly navigation = inject(LayoutNavigation, { optional: true });
  private observer?: ResizeObserver;
  readonly state = signal(IMMERSIVE_OFF);
  readonly on = computed(() => this.state().on);
  private readonly preferred = signal(DEFAULT_IMMERSIVE_SIZES);
  readonly viewport = signal({ width: 0, height: 0 });
  readonly sizes = computed(() => fitSizes(this.preferred(), this.viewport()));

  readonly limits = computed(() => {
    const s = this.sizes(),
      v = this.viewport();
    return {
      leftRail: resize(s, 'leftRail', v.width, v).leftRail,
      rightRail: resize(s, 'rightRail', v.width, v).rightRail,
      dock: resize(s, 'dock', v.height, v).dock,
    };
  });

  constructor(private readonly beforeResize: () => void) {
    this.navigation?.noticesBeside.set(true);
    inject(DestroyRef).onDestroy(() => {
      this.navigation?.noticesBeside.set(false);
      if (this.on()) this.exit();
    });
  }
  enter(shell: Omit<ShellSnapshot, 'sidebarCollapsed'>, page: HTMLElement): void {
    const entered = enterImmersive(this.state(), {
      ...shell,
      sidebarCollapsed: this.navigation?.collapsed() ?? false,
    });
    this.state.set(entered.state);
    this.navigation?.collapsed.set(entered.shell.sidebarCollapsed);
    this.navigation?.folded.set(true);
    this.preferred.set(loadImmersiveSizes());
    const body = page.querySelector<HTMLElement>('.chart-body')!;
    const measure = () => {
      // Exclude the right button strip, gaps and chrome outside the chart + dock.
      const panel = page.querySelector<HTMLElement>('.bottom-panel[data-mode=docked]');
      this.viewport.set({
        width: Math.max(0, body.clientWidth - 58),
        height: body.clientHeight + (panel?.offsetHeight ?? 0),
      });
    };
    measure();
    this.observer = new ResizeObserver(measure);
    this.observer.observe(body);
    this.observer.observe(page);
  }
  exit(): ShellSnapshot | null {
    const prior = this.state().before;
    if (!prior) return null;
    const left = exitImmersive(this.state(), prior);
    this.state.set(left.state);
    this.observer?.disconnect();
    this.navigation?.collapsed.set(left.shell.sidebarCollapsed);
    this.navigation?.folded.set(false);
    return left.shell;
  }
  toggleDrawer(): void {
    this.state.update((s) => toggleAdminDrawer(s));
  }
  resize(part: keyof ImmersiveSizes, delta: number): void {
    if (!this.on()) return;
    this.beforeResize();
    const next = resize(this.sizes(), part, delta, this.viewport());
    // A narrow screen temporarily caps the other sizes. Don't shrink their saved values.
    this.preferred.update((s) => ({ ...s, [part]: next[part] }));
    saveImmersiveSizes(this.preferred());
  }
}
