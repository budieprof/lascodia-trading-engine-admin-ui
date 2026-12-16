import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import { FeedCoverageComponent } from '../feed-coverage/feed-coverage.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../model/panel-state';
import { correctionNotices, snapshotCoverage, snapshotIdentity } from '../../model/data-coverage';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import { fmt } from '../../research-studio.logic';
import type { ResearchStudyRun } from '../../research-studio.types';
import type { RunDataset, StreamInputsReport } from '../../types/data.types';

/**
 * What a run actually read (W3 `GET runs/{id}/dataset` + the run summary's `data`): per feed its identity, coverage per
 * feed and session, correction notices, side-input snapshots, context alignment, feature value checks and the cost
 * record each label was built with. Dataset snapshots are the as-traded evidence: a later correction shows here and
 * refuses an as-traded cost replay.
 */
@Component({
  selector: 'app-rs-run-dataset',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, PanelStateComponent, FeedCoverageComponent],
  template: `
    <section class="panel" aria-labelledby="rs-rd-title" data-testid="rs-run-dataset">
      <header class="panel__head">
        <h3 id="rs-rd-title">What a run read</h3>
        <label class="field">
          <span>Run</span>
          <select
            class="input"
            [ngModel]="runId()"
            (ngModelChange)="pick($event)"
            data-testid="rs-rd-run"
          >
            <option [ngValue]="null">— choose a run —</option>
            @for (r of runs(); track r.id) {
              <option [ngValue]="r.id">
                #{{ r.id }} · rev {{ r.revisionNumber }} · {{ r.kind }} · {{ r.status }}
              </option>
            }
          </select>
        </label>
      </header>
      @if (runId() === null) {
        <p class="muted small" role="status">
          {{
            runs().length
              ? 'Choose a run to see the data it read.'
              : 'No run yet: run the study to record its dataset snapshots.'
          }}
        </p>
      }
      <app-rs-panel-state
        [state]="state()"
        emptyText="This run recorded no dataset snapshot (it may not have started)."
        (retry)="load()"
      />
      @if (state().data; as d) {
        @for (s of d.snapshots; track s.id) {
          @let id = identity(s);
          @let cov = coverage(s);
          @let notes = corrections(s);
          <article class="item" [attr.aria-label]="'Snapshot ' + s.symbol + ' ' + s.timeframe">
            <h4>
              {{ s.symbol }} {{ s.timeframe }} <span class="tag">{{ s.priceBasis }}</span>
              <code class="small">{{ s.contentHash.slice(0, 12) }}</code>
            </h4>
            <p class="small">
              Feed <code>{{ s.feed ?? s.source }}</code> ·
              {{ s.assetClass ?? id?.assetClass ?? '—' }} · settles in
              {{ s.settlementCurrency ?? id?.settlementCurrency ?? '—' }} · calendar
              {{ s.calendar ?? '—' }} ({{ s.timeZone ?? '—' }}) · bars
              {{ s.firstBarUtc | date: 'd MMM y' : 'UTC' }} →
              {{ s.lastBarUtc | date: 'd MMM y' : 'UTC' }} · cutoff
              {{ s.developmentCutoffUtc | date: 'd MMM y' : 'UTC' }} · {{ s.decisionBars }} decision
              bars, warm-up {{ s.warmupBars }} · loaded
              {{ s.loadedAtUtc | date: 'd MMM y HH:mm' : 'UTC' }}
            </p>
            @if (id) {
              <p class="small muted">
                Identity: pip {{ id.pipSize }} · contract {{ id.contractSize }}
                @if (id.digits !== null) {
                  · {{ id.digits }} digits
                }
                @if (id.baseCurrency) {
                  · base {{ id.baseCurrency }}
                }
                @if (id.instrumentStatus) {
                  · status {{ id.instrumentStatus }}
                }
              </p>
            }
            @if (cov) {
              <app-rs-feed-coverage [coverage]="cov" />
            } @else {
              <p class="small muted">
                Gaps {{ s.gaps }} (weekend {{ s.weekendGaps }}) — this snapshot predates per-session
                coverage.
              </p>
            }
            @if (notes.length) {
              <div class="banner" role="note" data-testid="rs-rd-corrections">
                <strong>Correction notices</strong> — the data changed after an earlier snapshot of
                it; runs on the old content cannot be replayed as traded.
                <ul class="small">
                  @for (n of notes; track $index) {
                    <li>
                      @if (n.segment) {
                        <strong>{{ n.segment }}</strong
                        >:
                      }
                      {{ n.detail }}
                    </li>
                  }
                </ul>
              </div>
            }
          </article>
        }
        @if (d.sideInputs.length) {
          <div class="tbl-wrap">
            <table class="tbl">
              <caption>
                Side-input snapshots
              </caption>
              <thead>
                <tr>
                  <th scope="col">Input</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Feed</th>
                  <th scope="col">Revision</th>
                  <th scope="col">Facts</th>
                  <th scope="col">Available from → to (UTC)</th>
                  <th scope="col">Hash</th>
                </tr>
              </thead>
              <tbody>
                @for (x of d.sideInputs; track x.id) {
                  <tr>
                    <th scope="row">{{ x.inputId }}</th>
                    <td>{{ x.kind }}</td>
                    <td>
                      <code>{{ x.feed }}</code> {{ x.symbol }}
                    </td>
                    <td>{{ x.revision }}</td>
                    <td>{{ x.factCount }}</td>
                    <td>
                      {{ x.firstAvailableUtc | date: 'd MMM y HH:mm' : 'UTC' }} →
                      {{ x.lastAvailableUtc | date: 'd MMM y HH:mm' : 'UTC' }}
                    </td>
                    <td>
                      <code>{{ x.contentHash.slice(0, 12) }}</code>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
      @if (!streams().length && listStreams().length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="rs-rd-stream-keys">
            <caption>
              Streams of the run (data key
              <code>{{ listDataKey()?.slice(0, 12) ?? '—' }}</code
              >) — open the run in Runs &amp; results for each stream's full input report
            </caption>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col">Bars content hash</th>
                <th scope="col">Inputs digest</th>
              </tr>
            </thead>
            <tbody>
              @for (k of listStreams(); track k.symbol) {
                <tr>
                  <th scope="row">{{ k.symbol }}</th>
                  <td>
                    <code>{{ k.barsContentHash?.slice(0, 16) ?? '—' }}</code>
                  </td>
                  <td>
                    <code>{{ k.inputsDigest?.slice(0, 16) ?? '—' }}</code>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
      @if (streams().length) {
        <h4>Inputs per stream (run summary)</h4>
        @for (st of streams(); track st.symbol) {
          <details class="item" [open]="streams().length === 1">
            <summary>
              {{ st.symbol }} · inputs digest <code>{{ st.inputsDigest.slice(0, 12) }}</code>
              @if (st.contextExcludedRows) {
                · {{ st.contextExcludedRows }} row(s) excluded for stale context
              }
              @if (st.costUnavailableRows) {
                · <span class="warn">{{ st.costUnavailableRows }} row(s) without a cost rate</span>
              }
            </summary>
            <app-rs-feed-coverage [coverage]="st.coverage" />
            @for (cc of st.contextCoverage; track cc.symbol + cc.timeframe) {
              <app-rs-feed-coverage [coverage]="cc" />
            }
            @if (st.sideInputs.length) {
              <div class="tbl-wrap">
                <table class="tbl">
                  <caption>
                    Side inputs joined point in time
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Input</th>
                      <th scope="col">Decisions</th>
                      <th scope="col">Values</th>
                      <th scope="col">No fact yet</th>
                      <th scope="col">Stale (na)</th>
                      <th scope="col">Ambiguous</th>
                      <th scope="col">Bad quality</th>
                      <th scope="col">Median age (min)</th>
                      <th scope="col">Publication delay (min)</th>
                      <th scope="col">Facts after cutoff (unread)</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (j of st.sideInputs; track j.id) {
                      <tr>
                        <th scope="row">{{ j.id }}</th>
                        <td>{{ j.decisions }}</td>
                        <td>{{ j.values }}</td>
                        <td>{{ j.noFactYet }}</td>
                        <td [class.warn]="j.stale > 0">{{ j.stale }}</td>
                        <td [class.warn]="j.ambiguous > 0">{{ j.ambiguous }}</td>
                        <td>{{ j.badQuality }}</td>
                        <td>{{ fmt(j.medianAgeMinutes, 1) }}</td>
                        <td>
                          {{ fmt(j.medianPublicationDelayMinutes, 1) }} ({{ j.delayedPublications }}
                          delayed)
                        </td>
                        <td>{{ j.factsAfterCutoff }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (st.context.length) {
              <div class="tbl-wrap">
                <table class="tbl">
                  <caption>
                    Context series alignment
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Series</th>
                      <th scope="col">Decisions</th>
                      <th scope="col">Fresh</th>
                      <th scope="col">Fallback</th>
                      <th scope="col">Stale (excluded)</th>
                      <th scope="col">No bar yet</th>
                      <th scope="col">Max age (min)</th>
                      <th scope="col">Bars after cutoff</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of st.context; track x.id) {
                      <tr>
                        <th scope="row">
                          {{ x.id }}
                          <span class="small muted">{{ x.symbol }} {{ x.timeframe }}</span>
                        </th>
                        <td>{{ x.decisions }}</td>
                        <td>{{ x.fresh }}</td>
                        <td>
                          {{ x.fallback }}
                          @if (x.fallbackReason) {
                            <span class="small muted"> — {{ x.fallbackReason }}</span>
                          }
                        </td>
                        <td [class.warn]="x.stale > 0">{{ x.stale }}</td>
                        <td>{{ x.noBarYet }}</td>
                        <td>{{ fmt(x.maxAgeMinutes, 0) }}</td>
                        <td>{{ x.barsAfterCutoff }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            @if (st.featureValues.length) {
              <div class="tbl-wrap">
                <table class="tbl">
                  <caption>
                    Feature values against their metadata (NaN = missing; 0 is a value)
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Feature</th>
                      <th scope="col">Type / unit</th>
                      <th scope="col">Present</th>
                      <th scope="col">Missing</th>
                      <th scope="col">Zeros</th>
                      <th scope="col">Type violations</th>
                      <th scope="col">Range violations</th>
                      <th scope="col">Excluded</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (v of st.featureValues; track v.name) {
                      <tr>
                        <th scope="row">{{ v.name }}</th>
                        <td>{{ v.type }} / {{ v.unit }}</td>
                        <td>{{ v.present }}</td>
                        <td>{{ v.missing }}</td>
                        <td>{{ v.zeros }}</td>
                        <td [class.bad]="v.typeViolations > 0">{{ v.typeViolations }}</td>
                        <td [class.warn]="v.rangeViolations > 0">{{ v.rangeViolations }}</td>
                        <td>{{ v.excluded }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <p class="small">
              Costs: spread {{ st.costs.spreadPips }} pips ({{ st.costs.spreadSource }},
              {{ st.costs.spreadCharge }}) · slippage {{ st.costs.slippagePips }} pips ({{
                st.costs.slippageRule
              }}) · commission {{ st.costs.commissionPips }} pips
              @if (st.costs.commissionConversion) {
                ({{ st.costs.commissionConversion }})
              }
              · financing {{ st.costs.financing }} · quote {{ st.costs.quoteCurrency }}
              @if (st.costs.proxies.length) {
                · <span class="warn">proxies: {{ st.costs.proxies.join(', ') }}</span>
              }
            </p>
            @if (st.instrumentEvents.length) {
              <ul class="small">
                @for (ev of st.instrumentEvents; track $index) {
                  <li>
                    {{ ev.atUtc | date: 'd MMM y' : 'UTC' }} · {{ ev.kind }} · {{ ev.detail }}
                  </li>
                }
              </ul>
            }
          </details>
        }
        @if (dataKey()) {
          <p class="small muted">
            Data key (joins every fit key): <code>{{ dataKey() }}</code>
          </p>
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class RunDatasetComponent {
  private readonly api = inject(StudioDataApiService);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  /** The run selected elsewhere (Runs & results); preselected when it is set. */
  readonly run = input<ResearchStudyRun | null>(null);
  readonly runId = signal<number | null>(null);
  readonly state = signal<PanelState<RunDataset>>(IDLE);
  private sub: Subscription | null = null;
  readonly fmt = fmt;
  readonly identity = snapshotIdentity;
  readonly coverage = snapshotCoverage;
  readonly corrections = correctionNotices;

  /**
   * The full per-stream input reports come with the run the page has open (its summary); otherwise the runs list's
   * `listSummary` (W11c) gives each stream's content hash and inputs digest — no per-run read.
   */
  private readonly detail = computed<ResearchStudyRun | null>(() => {
    const r = this.run();
    return r && r.id === this.runId() && r.summary ? r : null;
  });
  readonly streams = computed<StreamInputsReport[]>(
    () => this.detail()?.summary?.data?.streams ?? [],
  );
  readonly dataKey = computed(() => this.detail()?.summary?.data?.dataKey ?? null);
  private readonly listed = computed(() => this.runs().find((r) => r.id === this.runId()) ?? null);
  readonly listStreams = computed(() => this.listed()?.listSummary?.streams ?? []);
  readonly listDataKey = computed(() => this.listed()?.listSummary?.dataKey ?? null);

  constructor() {
    effect(() => {
      const r = this.run();
      const list = this.runs();
      untracked(() => {
        if (this.runId() !== null) return;
        const pickId = r?.id ?? list.find((x) => x.status === 'Completed')?.id ?? null;
        if (pickId !== null) this.pick(pickId);
      });
    });
  }

  pick(id: number | null): void {
    this.runId.set(id);
    this.load();
  }

  load(): void {
    this.sub?.unsubscribe();
    const id = this.runId();
    if (id === null) {
      this.state.set(IDLE);
      return;
    }
    this.state.set(LOADING);
    this.sub = this.api.runDataset(id).subscribe({
      next: (r) =>
        this.state.set(
          envelopeState(
            r,
            'The run dataset could not be read.',
            (d) => !d.snapshots.length && !d.sideInputs.length,
          ),
        ),
      error: (e: unknown) => this.state.set(failureState(e, 'The run dataset could not be read.')),
    });
  }
}
