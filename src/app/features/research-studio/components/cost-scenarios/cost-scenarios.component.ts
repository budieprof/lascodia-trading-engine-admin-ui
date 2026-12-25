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

import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';

import { RkConfirmActionComponent, signed, utcStamp } from '@shared/components/research-kit';

import { PanelStateComponent } from '../panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../model/panel-state';
import { isStudyIdentifier, parseOptionalNumber, readCostScenarios } from '../../model/data-edits';
import {
  isDataCorrected,
  scenarioPayload,
  scenarioRows,
  scenarioText,
  replaySummaryText,
  zeroTradeReason,
} from '../../model/cost-scenarios';
import { StudioDataApiService } from '../../services/studio-data-api.service';
import type { ResearchStudyRun } from '../../research-studio.types';
import type { CostScenarioReplay, StudyCostScenario } from '../../types/data.types';
import { StudioRPipe, StudioUtcPipe } from '../studio-pipes';

/**
 * W3 `POST runs/{id}/cost-scenarios` + `GET runs/{id}/cost-scenarios`: replays a completed run's STORED scores with
 * other costs on the same bars (no refit) and lists every replay so far. The engine reloads the data and refuses
 * (`data.corrected`) unless it hashes exactly as the run's snapshot — shown verbatim, never retried around. Each replay
 * is persisted and audited (a cost chosen after looking at it is a recorded trial).
 */
@Component({
  selector: 'app-rs-cost-scenarios',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StudioUtcPipe, FormsModule, PanelStateComponent, StudioRPipe, RkConfirmActionComponent],
  template: `
    <section class="panel" aria-labelledby="rs-cs-title" data-testid="rs-cost-scenarios">
      <header class="panel__head">
        <h3 id="rs-cs-title">Cost scenario replay</h3>
        <label class="field"
          ><span>Completed run</span>
          <select
            class="input"
            [ngModel]="runId()"
            (ngModelChange)="pick($event)"
            data-testid="rs-cs-run"
          >
            <option [ngValue]="null">— choose —</option>
            @for (r of completed(); track r.id) {
              <!-- The run picker names when each run finished (UTC) and its revision, not only an id. -->
              <option [ngValue]="r.id">{{ runOption(r) }}</option>
            }
          </select>
        </label>
      </header>
      <p class="hint">
        Re-walks a completed run's stored scores with other costs on the same bars (no refit). Each
        replay is persisted and audited.
      </p>
      @if (!completed().length) {
        <p class="small muted" role="status">
          No completed run yet: a replay re-walks a completed run's stored scores.
        </p>
      }
      @if (runId() !== null) {
        <fieldset class="item">
          <legend class="small">Scenarios to replay</legend>
          @for (s of docScenarios(); track s.id) {
            <label class="field"
              ><span
                ><input
                  type="checkbox"
                  [checked]="chosen().includes(s.id)"
                  (change)="toggle(s.id, $any($event.target).checked)"
                />
                <code>{{ s.id }}</code> — {{ text(s) }}</span
              ></label
            >
          } @empty {
            <p class="small muted">
              The study declares no cost scenario; add one below for this replay.
            </p>
          }
          <div class="row">
            <label class="field"
              ><span>Ad-hoc id</span
              ><input
                class="input"
                [(ngModel)]="adhocId"
                placeholder="e.g. wide"
                data-testid="rs-cs-adhoc-id"
            /></label>
            <label class="field"
              ><span>Spread (pips)</span
              ><input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                placeholder="unchanged"
                [(ngModel)]="adhocSpread"
                data-testid="rs-cs-adhoc-spread"
            /></label>
            <label class="field"
              ><span>Slippage (pips)</span
              ><input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                placeholder="unchanged"
                [(ngModel)]="adhocSlippage"
            /></label>
            <label class="field"
              ><span>Commission (pips)</span
              ><input
                class="input num"
                type="number"
                min="0"
                step="0.1"
                placeholder="unchanged"
                [(ngModel)]="adhocCommission"
            /></label>
            <label class="field"
              ><span>Financing (× multiplier)</span
              ><input
                class="input num"
                type="number"
                min="0"
                max="100"
                step="0.1"
                placeholder="unchanged"
                [(ngModel)]="adhocFinancing"
            /></label>
          </div>
          @if (adhocProblem()) {
            <p class="problems">{{ adhocProblem() }}</p>
          }
          @if (canReplay()) {
            <!-- Kit §10: a replay is persisted and audited (a cost chosen after looking is a recorded trial) — it is
                 confirmed first. rs-cs-replay stays on the button that opens the confirmation. -->
            <rk-confirm-action
              [label]="'Replay ' + payload().length + ' scenario(s)…'"
              title="Replay cost scenarios"
              [summary]="replayConfirmSummary()"
              [changes]="[
                'A replay of run #' +
                  runId() +
                  ' is stored for each scenario and added to the audit log.',
                'Each replay counts as a recorded trial: choosing a cost after looking at its result is visible to reviewers.',
              ]"
              [unchanged]="[
                'The run, its stored scores and its trials are not refitted or changed.',
                'The study draft and its cost model are not changed.',
              ]"
              undo="Cannot be undone: the replays stay in the run's record."
              confirmLabel="Replay and record"
              variant="primary"
              [busy]="busy()"
              busyLabel="Replaying…"
              [disabled]="!payload().length || !!adhocProblem()"
              testId="rs-cs-replay"
              (confirmed)="replay()"
            />
          } @else {
            <p class="small muted">Replaying needs studio.run on a study you can write.</p>
          }
        </fieldset>
        @if (refusal(); as r) {
          <p class="banner banner--error" role="alert" data-testid="rs-cs-refusal">
            @if (r.corrected) {
              <strong>Data corrected since the run.</strong>
            }
            {{ r.message }}
            @if (r.corrected) {
              <span class="small" data-testid="rs-cs-corrected-note">
                The engine detected the correction itself (see “What a run read” for the changed
                months); nobody records one by hand. Replay on a new run of the corrected data.
              </span>
            }
          </p>
        }
        <app-rs-panel-state
          [state]="history()"
          emptyText="No replay of this run yet."
          (retry)="loadHistory()"
        />
        @if (rows().length) {
          <p class="small">
            Replays of
            <button
              type="button"
              class="link"
              data-testid="rs-cs-open-run"
              (click)="openRun.emit({ runId: runId()! })"
            >
              run #{{ runId() }}
            </button>
            (stored scores, same bars, no refit).
          </p>
          <!-- Kit §6: the table scrolls inside its own labelled region; it never clips a column or widens the page. -->
          <div
            class="tbl-wrap rk-table-wrap"
            tabindex="0"
            role="region"
            [attr.aria-label]="'Cost scenario replays of run ' + runId() + ' table'"
          >
            <table class="tbl" data-testid="rs-cs-results">
              <caption class="sr-only">
                Replays of run #{{ runId() }}
                (stored scores, same bars, no refit)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Scenario</th>
                  <th scope="col">Trial</th>
                  <th scope="col" class="num">Rows</th>
                  <th scope="col" class="num">Repriced (rows)</th>
                  <th scope="col" class="num">Dropped (rows)</th>
                  <th scope="col" class="num">Base net R (R)</th>
                  <th scope="col" class="num">Scenario net R (R)</th>
                  <th scope="col" class="num">Δ net R (R)</th>
                  <th scope="col" class="num">Trades of opportunities</th>
                  <th scope="col" class="num">Threshold</th>
                  <th scope="col">When (UTC) / who</th>
                </tr>
              </thead>
              <tbody>
                @for (x of rows(); track x.replayId + x.key) {
                  <tr>
                    <th scope="row">
                      <code>{{ x.scenarioId }}</code>
                    </th>
                    <td>{{ x.key }}</td>
                    <td class="num">{{ x.rows }}</td>
                    <td class="num">{{ x.repriced }}</td>
                    <td class="num" [class.warn]="x.dropped > 0">{{ x.dropped }}</td>
                    <td class="num">{{ x.baseNetR | rsR }}</td>
                    <td class="num">{{ x.scenarioNetR | rsR }}</td>
                    <td
                      class="num"
                      [class.bad]="x.deltaNetR < 0"
                      [class.good]="x.deltaNetR > 0"
                      [attr.data-testid]="'rs-cs-delta-' + x.key"
                    >
                      {{ signedR(x.deltaNetR) }}
                    </td>
                    <td class="num">
                      {{ x.trades }}
                      @if (x.opportunities !== null) {
                        <span class="small muted">of {{ x.opportunities }}</span>
                      }
                    </td>
                    <td class="num">
                      {{ x.threshold === null ? 'not sent' : x.threshold }}
                      @if (x.thresholdKind) {
                        <span class="small muted">{{ x.thresholdKind }}</span>
                      }
                    </td>
                    <td class="small nowrap">
                      {{ x.createdAtUtc | rsUtc: 'd MMM y, HH:mm' }} · {{ x.createdBy }}
                    </td>
                  </tr>
                  @if (zeroTradeReason(x); as why) {
                    <tr class="why">
                      <td colspan="11" class="small" [attr.data-testid]="'rs-cs-why-' + x.key">
                        {{ why }}
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
          @for (h of history().data ?? []; track h.id) {
            @if (h.result?.note || replaySummary(h)) {
              <p class="note" [attr.data-testid]="'rs-cs-summary-' + h.id">
                <code>{{ h.scenarioId }}</code> ({{ text(h.scenario) }}):
                @if (replaySummary(h); as sum) {
                  {{ sum }}
                }
                {{ h.result?.note }} · data <code>{{ h.dataHash.slice(0, 12) }}</code>
              </p>
            }
          }
        }
      }
    </section>
  `,
  styleUrl: '../data-tab/w34-panel.scss',
})
export class CostScenariosComponent {
  private readonly api = inject(StudioDataApiService);
  readonly runs = input<readonly ResearchStudyRun[]>([]);
  readonly run = input<ResearchStudyRun | null>(null);
  readonly studyJson = input('');
  /** studio.run held and the study writable for this person. */
  readonly canReplay = input(false);
  /** A run named here opens in Runs & results (the page owns the tab switch). */
  readonly openRun = output<{ runId: number; trialId?: number | null }>();

  readonly zeroTradeReason = zeroTradeReason;
  readonly replaySummary = replaySummaryText;
  readonly text = scenarioText;
  readonly runId = signal<number | null>(null);
  readonly chosen = signal<string[]>([]);
  readonly history = signal<PanelState<CostScenarioReplay[]>>(IDLE);
  readonly busy = signal(false);
  readonly refusal = signal<{ message: string; corrected: boolean } | null>(null);
  adhocId = '';
  adhocSpread: number | null = null;
  adhocSlippage: number | null = null;
  adhocCommission: number | null = null;
  adhocFinancing: number | null = null;
  private sub: Subscription | null = null;
  private readonly adhocTick = signal(0);

  readonly completed = computed(() => this.runs().filter((r) => r.status === 'Completed'));
  readonly docScenarios = computed(() =>
    readCostScenarios(this.studyJson()).filter((s) => isStudyIdentifier(s.id)),
  );
  readonly rows = computed(() => scenarioRows(this.history().data ?? []));

  /** "#41 · rev 3 · Development · completed 15 Dec 2026, 14:05 UTC". */
  runOption(r: ResearchStudyRun): string {
    const when = r.completedAtUtc ?? r.queuedAtUtc;
    return `#${r.id} · rev ${r.revisionNumber} · ${r.kind} · ${r.completedAtUtc ? 'completed' : 'queued'} ${utcStamp(when)}`;
  }

  /** A signed R delta with a true minus ("+0.40 R", "−1.20 R"). */
  signedR(v: number): string {
    return signed(v, 'R', 2);
  }

  replayConfirmSummary(): string {
    const ids = this.payload().map((s) => s.id);
    return `Replay run #${this.runId()} with ${ids.length} cost scenario(s) (${ids.join(', ')}) on its stored scores.`;
  }

  adhoc(): StudyCostScenario | null {
    const id = this.adhocId.trim();
    if (!id) return null;
    return {
      id,
      spreadPips: parseOptionalNumber(this.adhocSpread),
      slippagePips: parseOptionalNumber(this.adhocSlippage),
      commissionPips: parseOptionalNumber(this.adhocCommission),
      financingMultiplier: parseOptionalNumber(this.adhocFinancing),
    };
  }

  adhocProblem(): string | null {
    const a = this.adhoc();
    if (!a) return null;
    if (!isStudyIdentifier(a.id)) return 'The ad-hoc scenario id is a short identifier.';
    if (
      [a.spreadPips, a.slippagePips, a.commissionPips, a.financingMultiplier].every(
        (v) => v == null,
      )
    )
      return 'The ad-hoc scenario changes at least one cost.';
    if (this.chosen().includes(a.id)) return 'The ad-hoc id repeats a chosen scenario.';
    return null;
  }

  payload(): StudyCostScenario[] {
    const chosen = this.docScenarios().filter((s) => this.chosen().includes(s.id));
    const a = this.adhoc();
    return scenarioPayload([...chosen, ...(a ? [a] : [])]);
  }

  constructor() {
    effect(() => {
      const r = this.run();
      const done = this.completed();
      untracked(() => {
        if (this.runId() !== null) return;
        const id = r?.status === 'Completed' ? r.id : (done[0]?.id ?? null);
        if (id !== null) this.pick(id);
      });
    });
    effect(() => {
      const ids = this.docScenarios().map((s) => s.id);
      untracked(() => this.chosen.set(ids));
    });
  }

  toggle(id: string, on: boolean): void {
    this.chosen.update((c) =>
      on ? [...c.filter((x) => x !== id), id] : c.filter((x) => x !== id),
    );
  }

  pick(id: number | null): void {
    this.runId.set(id);
    this.refusal.set(null);
    this.loadHistory();
  }

  loadHistory(): void {
    this.sub?.unsubscribe();
    const id = this.runId();
    if (id === null) {
      this.history.set(IDLE);
      return;
    }
    this.history.set(LOADING);
    this.sub = this.api.costScenarios(id).subscribe({
      next: (r) => this.history.set(envelopeState(r, 'The replays could not be read.')),
      error: (e: unknown) => this.history.set(failureState(e, 'The replays could not be read.')),
    });
  }

  replay(): void {
    const id = this.runId();
    const scenarios = this.payload();
    if (id === null || !scenarios.length || this.busy() || !this.canReplay()) return;
    this.busy.set(true);
    this.refusal.set(null);
    this.api.replayCostScenarios(id, scenarios).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (!r.status) {
          const message = r.message ?? 'The replay was refused.';
          this.refusal.set({ message, corrected: isDataCorrected(r.responseCode, message) });
          return;
        }
        this.adhocId = '';
        this.adhocTick.update((n) => n + 1);
        this.loadHistory();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const f = writeFailure(e, 'The replay failed.');
        this.refusal.set({ message: f.message, corrected: isDataCorrected(null, f.message) });
      },
    });
  }
}
