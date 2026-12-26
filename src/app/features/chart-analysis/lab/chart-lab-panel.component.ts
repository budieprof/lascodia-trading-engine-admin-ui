import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';

import { ChartLabActionsComponent } from './client/chart-lab-client.component';
import type { ChartLabPort } from './chart-lab.contracts';
import { ChartLabState } from './chart-lab-state';
import { ChartLabOverlaysComponent } from './overlays/chart-lab-overlays.component';
import { ChartLabResultsComponent } from './results/chart-lab-results.component';
import { ChartLabSelectionComponent } from './selection/chart-lab-selection.component';

const TABS = [
  { id: 'selection', label: 'Selection' },
  { id: 'lab', label: 'Laboratory' },
  { id: 'results', label: 'Results' },
  { id: 'overlays', label: 'Overlays' },
] as const;

/**
 * P2 · the laboratory entry point on the chart (behind `chart-lab`). Owned by the P2 lead: a toggle and a side panel
 * with the four track tabs. Every tab stays mounted while the panel is closed, so opt-in overlays keep drawing.
 * Nothing here evaluates anything: the tabs call the laboratory's gateways and draw what it recorded.
 */
@Component({
  selector: 'app-chart-lab-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ChartLabState],
  imports: [
    ChartLabSelectionComponent,
    ChartLabActionsComponent,
    ChartLabResultsComponent,
    ChartLabOverlaysComponent,
  ],
  styles: `
    :host {
      position: absolute;
      left: 8px;
      bottom: 36px;
      z-index: 29;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      pointer-events: none;
      max-height: calc(100% - 52px);
    }
    .toggle,
    .panel {
      pointer-events: auto;
    }
    .toggle {
      font: inherit;
      font-size: 12px;
      padding: 3px 10px;
      border-radius: 999px;
      border: 1px solid var(--border, #c9ced6);
      background: var(--surface, #fff);
      color: var(--text, #1f2328);
      cursor: pointer;
    }
    .toggle[aria-expanded='true'] {
      border-color: var(--accent, #2962ff);
    }
    .panel {
      width: min(380px, calc(100vw - 96px));
      max-height: 100%;
      overflow: auto;
      border: 1px solid var(--border, #c9ced6);
      border-radius: 8px;
      background: var(--surface, #fff);
      color: var(--text, #1f2328);
      box-shadow: 0 6px 24px rgb(0 0 0 / 0.14);
      font-size: 12px;
    }
    .tabs {
      display: flex;
      gap: 2px;
      border-bottom: 1px solid var(--border, #c9ced6);
      padding: 4px 6px 0;
    }
    .tabs button {
      font: inherit;
      border: 0;
      background: none;
      color: inherit;
      padding: 4px 8px;
      border-bottom: 2px solid transparent;
      cursor: pointer;
    }
    .tabs button[aria-selected='true'] {
      border-bottom-color: var(--accent, #2962ff);
      font-weight: 600;
    }
    .body {
      padding: 8px 10px;
    }
  `,
  template: `
    <button
      type="button"
      class="toggle"
      data-testid="chart-lab-toggle"
      [attr.aria-expanded]="open()"
      aria-controls="chart-lab-panel"
      (click)="open.set(!open())"
    >
      Laboratory
    </button>
    <section
      id="chart-lab-panel"
      class="panel"
      data-testid="chart-lab-panel"
      aria-label="Laboratory"
      [hidden]="!open()"
    >
      <div class="tabs" role="tablist" aria-label="Laboratory sections">
        @for (t of tabs; track t.id) {
          <button
            type="button"
            role="tab"
            [attr.data-testid]="'chart-lab-tab-' + t.id"
            [attr.aria-selected]="state.tab() === t.id"
            (click)="state.tab.set(t.id)"
          >
            {{ t.label }}
          </button>
        }
      </div>
      <div class="body">
        <div role="tabpanel" [hidden]="state.tab() !== 'selection'">
          <app-chart-lab-selection [port]="port()" />
        </div>
        <div role="tabpanel" [hidden]="state.tab() !== 'lab'">
          <app-chart-lab-client [port]="port()" />
        </div>
        <div role="tabpanel" [hidden]="state.tab() !== 'results'">
          <app-chart-lab-results [port]="port()" />
        </div>
        <div role="tabpanel" [hidden]="state.tab() !== 'overlays'">
          <app-chart-lab-overlays [port]="port()" />
        </div>
      </div>
    </section>
  `,
})
export class ChartLabPanelComponent {
  readonly port = input.required<ChartLabPort>();
  readonly state = inject(ChartLabState);
  readonly open = signal(false);
  readonly tabs = TABS;
}
