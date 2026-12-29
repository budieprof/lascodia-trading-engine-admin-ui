import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { FeedCoverageComponent } from '../feed-coverage/feed-coverage.component';
import {
  IDLE,
  LOADING,
  failureState,
  failureStatus,
  type PanelState,
} from '../../model/panel-state';
import {
  VERDICT_LABEL,
  correlationText,
  correlationVerdict,
  histogramBars,
  missingShare,
  parseHorizons,
  sortRedundancy,
  stability,
} from '../../model/feature-diagnostics';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { isLateAnswer, overBudgetText } from '../../model/target-trace';
import { fmt, pct } from '../../research-studio.logic';
import type { FeatureDiagnostic, FeatureDiagnostics } from '../../types/data.types';
import { StudioUtcPipe } from '../studio-pipes';

/**
 * W4 `POST studies/{id}/feature-diagnostics` (an audited command on development data only): per feature the
 * distribution (summary + histogram, drawn AND tabulated), missing runs, outliers, rank correlation with net R and with
 * the label (each with its interval), stability by time and by regime, decay by horizon; redundant pairs; the inputs
 * report and the feature contracts.
 */
@Component({
  selector: 'app-rs-feature-diagnostics',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, PanelStateComponent, FeedCoverageComponent],
  template: `
    <section class="panel" aria-labelledby="rs-fd-title" data-testid="rs-feature-diagnostics">
      <header class="panel__head">
        <h3 id="rs-fd-title">Feature diagnostics</h3>
        @if (!stored()) {
          <span class="row">
            <label class="field"
              ><span>Horizons (bars)</span>
              <input
                class="input"
                [ngModel]="horizonsText()"
                (ngModelChange)="horizonsText.set($event)"
                placeholder="e.g. 1, 6, 24"
                data-testid="rs-fd-horizons"
              />
            </label>
            <label class="field"
              ><span>Max bars</span>
              <input
                class="input num"
                type="number"
                min="100"
                step="100"
                [ngModel]="maxBars()"
                (ngModelChange)="maxBars.set($event)"
              />
            </label>
            @if (canRun()) {
              @if (state().status === 'loading') {
                <button type="button" class="btn btn-sm" (click)="cancel()">Cancel</button>
              }
              <button
                type="button"
                class="btn btn-primary btn-sm"
                [disabled]="state().status === 'loading' || horizons() === null"
                (click)="run()"
                data-testid="rs-fd-run"
              >
                {{ state().status === 'loading' ? 'Diagnosing…' : 'Diagnose features' }}
              </button>
            }
          </span>
        }
      </header>
      @if (horizons() === null) {
        <p class="problems">
          Horizons are positive whole numbers of bars (1–2000), separated by commas.
        </p>
      }
      @if (!canRun() && !stored()) {
        <p class="small muted">
          Diagnostics are an audited command: they need studio.edit on a study you can write.
        </p>
      }
      @if (view().status === 'idle') {
        <p class="small muted" role="status">
          Runs the feature program and the target on development data only and reports each
          feature's quality and predictive evidence. Nothing is fitted.
        </p>
      }
      <app-rs-panel-state
        [state]="view()"
        loadingText="Diagnosing features on development data…"
        emptyText="The engine returned no report."
        (retry)="run()"
      />
      @if (overBudget(); as ob) {
        <p class="small warn" role="status" data-testid="rs-fd-over-budget">{{ ob }}</p>
      }
      @if (view().data; as d) {
        @if (d.inspectionId) {
          <p class="small muted">
            Stored as
            <button
              type="button"
              class="link"
              data-testid="rs-fd-open-inspection"
              (click)="openInspection.emit(d.inspectionId)"
              >inspection #{{ d.inspectionId }}</button
            >
            (opens it under Past inspections).
          </p>
        }
        @if (d.diagnostics.length) {
          <ul class="small" [class.problems]="!d.valid">
            @for (x of d.diagnostics; track $index) {
              <li>{{ x.severity }} · {{ x.path }} — {{ x.message }}</li>
            }
          </ul>
        }
        @if (d.report; as rep) {
          <p class="small">
            {{ rep.decisionRows }} decision rows ({{ rep.firstDecisionUtc | rsUtc: 'd MMM y' }} →
            {{ rep.lastDecisionUtc | rsUtc: 'd MMM y' }}), {{ rep.resolvedOutcomes }} resolved
            outcomes · horizons {{ rep.horizons.join(', ') }} · cutoff
            {{ rep.developmentCutoffUtc | rsUtc: 'd MMM y' }}
          </p>
          @for (n of rep.notes; track n) {
            <p class="note">{{ n }}</p>
          }
          <div
            class="tbl-wrap rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Feature diagnostics"
          >
            <table class="tbl" data-testid="rs-fd-summary">
              <caption>
                Summary per feature — rank correlation with interval; "no evidence" when the
                interval contains 0
              </caption>
              <thead>
                <tr>
                  <th scope="col">Feature</th>
                  <th scope="col">Present</th>
                  <th scope="col">Missing (NaN)</th>
                  <th scope="col">Zeros</th>
                  <th scope="col">Outliers</th>
                  <th scope="col">vs net R</th>
                  <th scope="col">vs label</th>
                  <th scope="col"><span class="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody>
                @for (f of rep.features; track f.name) {
                  <tr [class.sel]="selected() === f.name">
                    <th scope="row">
                      <code>{{ f.name }}</code>
                    </th>
                    <td>{{ f.present }}</td>
                    <td [class.warn]="f.missing > 0">
                      {{ f.missing }} ({{ pct(missingShare(f)) }})
                    </td>
                    <td>{{ f.zeros }}</td>
                    <td [class.warn]="f.outliers > 0">{{ f.outliers }}</td>
                    <td>
                      {{ corr(f.vsNetR) }} <span class="tag">{{ verdict(f.vsNetR) }}</span>
                    </td>
                    <td>
                      {{ corr(f.vsLabel) }} <span class="tag">{{ verdict(f.vsLabel) }}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        class="link"
                        (click)="select(f.name)"
                        [attr.aria-expanded]="selected() === f.name"
                      >
                        {{ selected() === f.name ? 'Hide' : 'Details' }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (current(); as f) {
            <article
              class="item"
              [attr.aria-label]="'Diagnostics of ' + f.name"
              data-testid="rs-fd-detail"
            >
              <h4>
                <code>{{ f.name }}</code>
              </h4>
              @let dist = f.distribution;
              <div class="grid2">
                <div>
                  <h5>Distribution</h5>
                  <svg
                    class="hist"
                    viewBox="0 0 100 40"
                    preserveAspectRatio="none"
                    role="img"
                    [attr.aria-label]="
                      'Histogram of ' +
                      f.name +
                      ': ' +
                      bars(f).length +
                      ' bins; the table below lists them'
                    "
                  >
                    @for (b of bars(f); track $index; let i = $index) {
                      <rect
                        [attr.x]="(i * 100) / bars(f).length"
                        [attr.width]="100 / bars(f).length - 0.4"
                        [attr.y]="40 - b.height * 40"
                        [attr.height]="b.height * 40"
                      >
                        <title>{{ b.label }}</title>
                      </rect>
                    }
                  </svg>
                  <p class="small">
                    mean {{ fmt(dist.mean, 5) }} · sd {{ fmt(dist.std, 5) }} · skew
                    {{ fmt(dist.skew, 2) }} · excess kurtosis {{ fmt(dist.excessKurtosis, 2)
                    }}<br />
                    p01 {{ fmt(dist.p01, 5) }} · p05 {{ fmt(dist.p05, 5) }} · p25
                    {{ fmt(dist.p25, 5) }} · median {{ fmt(dist.median, 5) }} · p75
                    {{ fmt(dist.p75, 5) }} · p95 {{ fmt(dist.p95, 5) }} · p99 {{ fmt(dist.p99, 5) }}
                  </p>
                  <details>
                    <summary>Histogram as a table</summary>
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Histogram for ' + f.name"
                    >
                      <table class="tbl">
                        <thead>
                          <tr>
                            <th scope="col">From</th>
                            <th scope="col">To</th>
                            <th scope="col">Rows</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (b of dist.histogram; track $index) {
                            <tr>
                              <td>{{ fmt(b.lower, 6) }}</td>
                              <td>{{ fmt(b.upper, 6) }}</td>
                              <td>{{ b.count }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </details>
                </div>
                <div>
                  <h5>Missing and outliers</h5>
                  <p class="small">
                    {{ f.missingRuns }} missing run(s); first {{ f.firstUtc | rsUtc: 'd MMM y' }},
                    last {{ f.lastUtc | rsUtc: 'd MMM y' }}.
                  </p>
                  @if (f.longestMissing.length) {
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Longest missing runs for ' + f.name"
                    >
                      <table class="tbl">
                        <caption> Longest missing runs </caption>
                        <thead>
                          <tr>
                            <th scope="col">From</th>
                            <th scope="col">To</th>
                            <th scope="col">Bars</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (m of f.longestMissing; track m.fromUtc) {
                            <tr>
                              <td>{{ m.fromUtc | rsUtc: 'd MMM y HH:mm' }}</td>
                              <td>{{ m.toUtc | rsUtc: 'd MMM y HH:mm' }}</td>
                              <td>{{ m.bars }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                  @if (f.largestOutliers.length) {
                    <div
                      class="rk-table-wrap"
                      tabindex="0"
                      role="region"
                      [attr.aria-label]="'Largest outliers for ' + f.name"
                    >
                      <table class="tbl">
                        <caption> Largest outliers (robust z) </caption>
                        <thead>
                          <tr>
                            <th scope="col">Bar (UTC)</th>
                            <th scope="col">Value</th>
                            <th scope="col">Robust z</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (o of f.largestOutliers; track o.timeUtc) {
                            <tr>
                              <td>{{ o.timeUtc | rsUtc: 'd MMM y HH:mm' }}</td>
                              <td>{{ fmt(o.value, 6) }}</td>
                              <td>{{ fmt(o.robustZ, 1) }}</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                </div>
              </div>
              @for (g of groups(f); track g.title) {
                <h5>{{ g.title }}</h5>
                <p class="small">{{ g.summary }}</p>
                @if (g.rows.length) {
                  <div
                    class="tbl-wrap rk-table-wrap"
                    tabindex="0"
                    role="region"
                    [attr.aria-label]="g.title + ' for ' + f.name"
                  >
                    <table class="tbl">
                      <thead>
                        <tr>
                          <th scope="col">Group</th>
                          <th scope="col">From → to (UTC)</th>
                          <th scope="col">Rank correlation</th>
                          <th scope="col">Reading</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (r of g.rows; track r.group) {
                          <tr>
                            <th scope="row">{{ r.group }}</th>
                            <td>
                              {{ r.fromUtc ? (r.fromUtc | rsUtc: 'MMM y') : '—' }} →
                              {{ r.toUtc ? (r.toUtc | rsUtc: 'MMM y') : '—' }}
                            </td>
                            <td>{{ corr(r.estimate) }}</td>
                            <td>{{ verdict(r.estimate) }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              }
            </article>
          }
          @if (redundancy().length) {
            <div
              class="tbl-wrap rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Feature redundancy"
            >
              <table class="tbl" data-testid="rs-fd-redundancy">
                <caption> Redundancy between features (same rows) </caption>
                <thead>
                  <tr>
                    <th scope="col">Pair</th>
                    <th scope="col">Rows</th>
                    <th scope="col">Spearman</th>
                    <th scope="col">Pearson</th>
                    <th scope="col">Redundant?</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of redundancy(); track r.a + r.b) {
                    <tr>
                      <th scope="row">{{ r.a }} · {{ r.b }}</th>
                      <td>{{ r.n }}</td>
                      <td>{{ fmt(r.spearman, 3) }}</td>
                      <td>{{ fmt(r.pearson, 3) }}</td>
                      <td [class.warn]="r.redundant">
                        {{ r.redundant ? 'yes — one adds little beyond the other' : 'no' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
        @if (d.inputs; as inp) {
          <details class="item">
            <summary>Inputs of {{ inp.symbol }} (coverage, side inputs, context)</summary>
            <app-rs-feed-coverage [coverage]="inp.coverage" />
            @for (j of inp.sideInputs; track j.id) {
              <p class="small">
                <code>{{ j.id }}</code>: {{ j.values }} values of {{ j.decisions }} decisions ·
                {{ j.noFactYet }} no fact yet · {{ j.stale }} stale · {{ j.ambiguous }} ambiguous
              </p>
            }
            @for (c of inp.context; track c.id) {
              <p class="small">
                <code>{{ c.id }}</code> {{ c.symbol }} {{ c.timeframe }}: {{ c.fresh }} fresh ·
                {{ c.fallback }} fallback · {{ c.stale }} stale (excluded)
              </p>
            }
          </details>
        }
        @if (d.contracts.length) {
          <div
            class="tbl-wrap rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Feature contracts"
          >
            <table class="tbl" data-testid="rs-fd-contracts">
              <caption> Feature contracts </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Feature</th>
                  <th scope="col">Id</th>
                  <th scope="col">Type / unit</th>
                  <th scope="col">Range</th>
                  <th scope="col">Origin</th>
                  <th scope="col">Sets</th>
                  <th scope="col">Depends on</th>
                </tr>
              </thead>
              <tbody>
                @for (c of d.contracts; track c.name) {
                  <tr>
                    <td>{{ c.index }}</td>
                    <th scope="row">
                      <code>{{ c.name }}</code>
                    </th>
                    <td>{{ c.id }}</td>
                    <td>{{ c.type }} / {{ c.unit }}</td>
                    <td>{{ c.min ?? '−∞' }} … {{ c.max ?? '+∞' }}</td>
                    <td>
                      {{ c.origin }}
                      @if (c.provenanceDigest) {
                        <code class="small"> {{ c.provenanceDigest.slice(0, 10) }}</code>
                      }
                    </td>
                    <td>{{ c.sets.join(', ') }}</td>
                    <td>{{ c.dependsOn.join(', ') || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class FeatureDiagnosticsComponent {
  private readonly api = inject(StudioDataApiService);
  private readonly auth = inject(AuthService);
  readonly studyId = input(0);
  readonly studyJson = input('');
  readonly featureSource = input('');
  readonly readOnly = input(true);
  /** The editor's draft version (echoed by the engine). */
  readonly draftVersion = input<number | null>(null);
  /** A stored answer to show read-only (the inspections read-back); no run controls then. */
  readonly stored = input<FeatureDiagnostics | null>(null);
  /** "Stored as inspection #N" opens that inspection under Past inspections. */
  readonly openInspection = output<number>();
  /** What is shown: the stored answer, else this component's own run. */
  readonly view = computed<PanelState<FeatureDiagnostics>>(() => {
    const st = this.stored();
    return st ? { status: 'ready', data: st, message: null } : this.state();
  });
  readonly overBudget = computed(() => overBudgetText(this.view().data?.timing, 'The diagnostics'));

  readonly fmt = fmt;
  readonly pct = pct;
  readonly missingShare = missingShare;
  readonly corr = correlationText;
  readonly state = signal<PanelState<FeatureDiagnostics>>(IDLE);
  readonly horizonsText = signal('');
  readonly maxBars = signal<number | null>(null);
  readonly selected = signal<string | null>(null);
  readonly horizons = computed(() => parseHorizons(this.horizonsText()));
  readonly canRun = computed(
    () => !this.readOnly() && this.auth.hasPermission('studio.edit') && this.studyId() > 0,
  );
  readonly current = computed(
    () => this.view().data?.report?.features.find((f) => f.name === this.selected()) ?? null,
  );
  readonly redundancy = computed(() => sortRedundancy(this.view().data?.report?.redundancy ?? []));
  private sub: Subscription | null = null;

  verdict(c: Parameters<typeof correlationVerdict>[0]): string {
    return VERDICT_LABEL[correlationVerdict(c)];
  }

  bars(f: FeatureDiagnostic) {
    return histogramBars(f.distribution.histogram);
  }

  groups(f: FeatureDiagnostic) {
    return [
      { title: 'Stability by time', rows: f.byTime, summary: stability(f.byTime, f.vsNetR).text },
      {
        title: 'Stability by regime',
        rows: f.byRegime,
        summary: stability(f.byRegime, f.vsNetR).text,
      },
      {
        title: 'Decay by horizon',
        rows: f.decayByHorizon,
        summary: stability(f.decayByHorizon, f.vsNetR).text,
      },
    ];
  }

  select(name: string): void {
    this.selected.update((s) => (s === name ? null : name));
  }

  cancel(): void {
    this.sub?.unsubscribe();
    this.sub = null;
    this.state.set(IDLE);
  }

  run(): void {
    const h = this.horizons();
    if (!this.canRun() || h === null) return;
    this.sub?.unsubscribe();
    this.state.set(LOADING);
    this.sub = this.api
      .featureDiagnostics(this.studyId(), {
        studyJson: this.studyJson(),
        featureSource: this.featureSource(),
        horizons: h,
        maxBars: this.maxBars() || null,
        draftVersion: this.draftVersion(),
      })
      .subscribe({
        next: (r) => {
          // A late answer for an older draft (the engine echoes `draftVersion`) never replaces a newer one.
          if (
            r.status &&
            this.draftVersion() !== null &&
            isLateAnswer(r.data?.draftVersion, this.draftVersion()!)
          )
            return;
          if (!r.status) {
            this.state.set({
              status: failureStatus(r.responseCode),
              data: null,
              message: r.message ?? 'The diagnostics were refused.',
            });
            return;
          }
          const d = r.data;
          if (!d) {
            this.state.set({ status: 'empty', data: null, message: null });
            return;
          }
          // A refused document comes back valid:false with diagnostics and no report — shown, not hidden as "empty".
          this.state.set({ status: 'ready', data: d, message: null });
          if (d.report?.features.length && !this.current())
            this.selected.set(d.report.features[0].name);
        },
        error: (e: unknown) => this.state.set(failureState(e, 'The diagnostics failed.')),
      });
  }
}
