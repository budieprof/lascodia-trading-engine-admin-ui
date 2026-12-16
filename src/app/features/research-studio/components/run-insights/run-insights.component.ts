import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';

import { AuthService } from '@core/auth/auth.service';

import type {
  ResearchStudyDetail,
  ResearchStudyRun,
  ResearchStudyTrial,
  StudioCapabilities,
} from '../../research-studio.types';
import type { VisualEdit } from '../visual-editor/visual-editor.component';
import { SearchHistoryComponent } from './search-history.component';
import { ReproductionPanelComponent } from './reproduction-panel.component';
import { SignificancePanelComponent } from './significance-panel.component';
import { TrialReportComponent } from './trial-report.component';
import { ChampionPanelComponent } from './champion-panel.component';
import { RunResourcesComponent } from './run-resources.component';

type Section = 'report' | 'significance' | 'search' | 'reproduce' | 'champion' | 'resources';

/**
 * W5 insights of the selected run and trial (Runs & results): the trial report, multiple-testing significance now and
 * at run time, the search history, reproduction with the first divergence, and the champion comparison. Each section
 * is a disclosure that loads on first open (nothing is read for closed ones) with its own loading / empty / error /
 * forbidden / not-found state.
 */
@Component({
  selector: 'app-rs-run-insights',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SearchHistoryComponent,
    ReproductionPanelComponent,
    SignificancePanelComponent,
    TrialReportComponent,
    ChampionPanelComponent,
    RunResourcesComponent,
  ],
  styleUrl: '../models-tab/w5-panels.scss',
  template: `
    @if (run(); as r) {
      <section class="mt" aria-label="Run insights (W5)" data-testid="rs-run-insights">
        <details
          [open]="isOpen('resources')"
          (toggle)="onToggle('resources', $event)"
          data-testid="rs-insight-resources"
        >
          <summary>Execution — admission estimate, resources used, attempts</summary>
          @if (isOpen('resources')) {
            <app-rs-run-resources [run]="r" />
          }
        </details>
        @if (trial(); as t) {
          <details
            [open]="isOpen('report')"
            (toggle)="onToggle('report', $event)"
            data-testid="rs-insight-report"
          >
            <summary>Trial report — {{ t.key }}</summary>
            @if (isOpen('report')) {
              <app-rs-trial-report [trial]="t" />
            }
          </details>
          @if (t.featureSet && r.kind === 'Development') {
            <details
              [open]="isOpen('champion')"
              (toggle)="onToggle('champion', $event)"
              data-testid="rs-insight-champion"
            >
              <summary>Against the platform champion</summary>
              <app-rs-champion-panel
                [trial]="t"
                [active]="isOpen('champion')"
                [symbols]="symbols()"
              />
            </details>
          }
        }
        @if (r.status === 'Completed') {
          <details
            [open]="isOpen('significance')"
            (toggle)="onToggle('significance', $event)"
            data-testid="rs-insight-significance"
          >
            <summary>Significance (deflated Sharpe, Holm-adjusted comparisons)</summary>
            <app-rs-significance-panel [run]="r" [active]="isOpen('significance')" />
          </details>
        }
        <details
          [open]="isOpen('search')"
          (toggle)="onToggle('search', $event)"
          data-testid="rs-insight-search"
        >
          <summary>Search history</summary>
          <app-rs-search-history [runId]="r.id" [active]="isOpen('search')" />
        </details>
        <!-- A reproduction run's parity is its own section in the run panel (review fix 2026-12-16). -->
        @if (r.kind !== 'Reproduction') {
          <details
            [open]="isOpen('reproduce')"
            (toggle)="onToggle('reproduce', $event)"
            data-testid="rs-insight-reproduce"
          >
            <summary>Reproduction</summary>
            <app-rs-reproduction-panel
              [run]="r"
              [active]="isOpen('reproduce')"
              [allowed]="canReproduce()"
              [reproductionsInFlight]="reproductionsInFlight()"
              (openRun)="openRun.emit($event)"
            />
          </details>
        }
      </section>
    }
  `,
})
export class RunInsightsComponent {
  private readonly auth = inject(AuthService);

  readonly studyId = input(0);
  readonly study = input<ResearchStudyDetail | null>(null);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly draftVersion = input(0);
  readonly dirty = input(false);
  /** True when the caller may not run (no studio.run, a read-only share, a quarantined study…). */
  readonly readOnly = input(true);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly trials = input<readonly ResearchStudyTrial[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly trial = input<ResearchStudyTrial | null>(null);
  readonly caps = input<StudioCapabilities | null>(null);
  readonly featureOutputs = input<readonly string[]>([]);
  readonly edit = output<VisualEdit>();
  readonly draftReplaced = output<string>();
  readonly openRun = output<{ runId: number; trialId?: number | null }>();
  readonly studyChanged = output<void>();

  private readonly open = signal<ReadonlySet<Section>>(new Set());

  /** Some Reproduction run of this study has not finished (its verdict may concern the selected run). */
  readonly reproductionsInFlight = computed(() =>
    this.runs().some(
      (r) => r.kind === 'Reproduction' && (r.status === 'Queued' || r.status === 'Running'),
    ),
  );
  readonly canReproduce = computed(() => !this.readOnly() && this.auth.hasPermission('studio.run'));
  readonly symbols = computed(() => {
    const s = this.run()?.summary;
    if (!s) return [];
    return [s.dataset.symbol, ...(s.pooledDatasets ?? []).map((d) => d.symbol)].filter(Boolean);
  });

  constructor() {
    // Another run: sections close again (nothing of the previous run stays on screen).
    effect(() => {
      void this.run()?.id;
      untracked(() => this.open.set(new Set()));
    });
  }

  isOpen(s: Section): boolean {
    return this.open().has(s);
  }

  onToggle(s: Section, e: Event): void {
    const on = (e.target as HTMLDetailsElement).open;
    this.open.update((cur) => {
      const next = new Set(cur);
      if (on) next.add(s);
      else next.delete(s);
      return next;
    });
  }
}
