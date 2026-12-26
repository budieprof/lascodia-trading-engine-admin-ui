import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';

import { SelectValueDirective } from '@shared/directives/select-value.directive';
import { ExitReplayApiService } from './exit-replay-api.service';
import {
  EXIT_BLOCKS,
  REFUSED_BLOCKS,
  STOP_BLOCKS,
  buildRule,
  isEnvelope,
  laterTradeChangeText,
  outcomeColumns,
  replayRefusal,
  replayRequest,
  signed,
  type BlockDraft,
  type ReplayRefusal,
} from './exit-replay.logic';
import type { ExitReplayDto } from './exit-replay.types';

/**
 * C19 · compare alternative exits (behind `chart-readability`, inside the trade inspector). From a selected trade,
 * build a proposed management rule and ask the engine to replay the trade under it
 * (`POST alpha-lab/exit-replays`): the entry logic and risk are locked, each replay is a recorded lab trial, and the
 * chart computes nothing itself. The proposal is compared with the CONTROL — the simulator's own replay of the original
 * rule — never with the recorded trade, and the panel says so. Research only: no order path.
 */
@Component({
  selector: 'app-exit-replay-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SelectValueDirective, DatePipe, DecimalPipe],
  template: `
    <section class="xr" data-testid="exit-replay" aria-label="Compare an alternative exit">
      <p class="xr-lead">
        Research only. The engine replays this trade with the same entry and risk under the rule
        below and records the replay as a trial on the lab ledger. Nothing is changed on any
        account.
      </p>

      @if (!canRead() && !canRun()) {
        <p class="xr-note" data-testid="exit-replay-no-access">
          Exit replays need lab.read to view and lab.investigate to run.
        </p>
      } @else {
        <fieldset class="xr-rule" [disabled]="busy()">
          <legend>Proposed rule</legend>
          <label class="xr-field">
            <span>Stop</span>
            <select
              data-testid="exit-replay-stop"
              (change)="setStop($any($event.target).value)"
              [appSelectValue]="stop()?.catalogueKey ?? ''"
            >
              <option value="">Keep the trade’s own stop</option>
              @for (k of stopBlocks; track k) {
                <option [value]="k">{{ k }}</option>
              }
            </select>
          </label>
          @if (stop(); as s) {
            <label class="xr-field">
              <span>Stop parameters (JSON)</span>
              <textarea
                rows="2"
                data-testid="exit-replay-stop-params"
                [value]="s.parametersText"
                (input)="setStopParams($any($event.target).value)"
              ></textarea>
            </label>
          }

          @for (e of exits(); track $index; let i = $index) {
            <div class="xr-exit" [attr.data-testid]="'exit-replay-exit-' + i">
              <label class="xr-field">
                <span>Exit {{ i + 1 }}</span>
                <select
                  [appSelectValue]="e.catalogueKey"
                  (change)="setExit(i, { catalogueKey: $any($event.target).value })"
                >
                  @for (k of exitBlocks; track k) {
                    <option [value]="k">{{ k }}</option>
                  }
                </select>
              </label>
              <label class="xr-field">
                <span>Parameters (JSON)</span>
                <textarea
                  rows="2"
                  [value]="e.parametersText"
                  (input)="setExit(i, { parametersText: $any($event.target).value })"
                ></textarea>
              </label>
              <button type="button" class="btn btn-sm" (click)="removeExit(i)">Remove</button>
            </div>
          }
          <button
            type="button"
            class="btn btn-sm"
            (click)="addExit()"
            data-testid="exit-replay-add-exit"
          >
            Add an exit
          </button>
          <label class="xr-check">
            <input
              type="checkbox"
              [checked]="keepTarget()"
              (change)="keepTarget.set($any($event.target).checked)"
              data-testid="exit-replay-keep-target"
            />
            <span>Keep the trade’s take-profit</span>
          </label>
          <label class="xr-field">
            <span>Investigation (optional)</span>
            <input
              type="number"
              min="1"
              [value]="investigationId() ?? ''"
              (change)="setInvestigation($any($event.target).value)"
              data-testid="exit-replay-investigation"
            />
          </label>
          <p class="xr-note"> Not offered: {{ refusedText }}. </p>
        </fieldset>

        @if (problems().length > 0) {
          <ul class="xr-problems" role="alert" data-testid="exit-replay-problems">
            @for (p of problems(); track p) {
              <li>{{ p }}</li>
            }
          </ul>
        }

        @if (confirming()) {
          <div
            class="xr-confirm"
            role="group"
            aria-label="Confirm the replay"
            data-testid="exit-replay-confirm"
          >
            <p>
              Run one replay of this trade in the engine? It is recorded as a trial on the lab
              ledger (the same trade and rule again returns the stored replay).
            </p>
            <button type="button" class="btn btn-sm" data-autofocus (click)="confirming.set(false)">
              Cancel
            </button>
            <button
              type="button"
              class="btn btn-sm btn-primary"
              (click)="run()"
              data-testid="exit-replay-run-confirmed"
            >
              Run the replay
            </button>
          </div>
        } @else {
          <button
            type="button"
            class="btn btn-sm btn-primary"
            [disabled]="!canRun() || busy() || problems().length > 0"
            [title]="canRun() ? '' : 'Needs lab.investigate'"
            (click)="confirming.set(true)"
            data-testid="exit-replay-run"
          >
            Replay with this rule…
          </button>
          @if (!canRun()) {
            <span class="xr-note">Running a replay needs lab.investigate.</span>
          }
        }

        @if (canRead()) {
          <div class="xr-lookup">
            <label class="xr-field">
              <span>Open a stored replay by id</span>
              <input
                type="number"
                min="1"
                [value]="lookupId() ?? ''"
                (change)="lookupId.set(toId($any($event.target).value))"
                data-testid="exit-replay-lookup"
              />
            </label>
            <button
              type="button"
              class="btn btn-sm"
              [disabled]="lookupId() === null || busy()"
              (click)="open()"
              data-testid="exit-replay-open"
            >
              Open
            </button>
          </div>
        }
      }

      @if (busy()) {
        <p class="xr-note" role="status">Replaying in the engine…</p>
      }
      @if (refusal(); as r) {
        <p
          class="xr-problems"
          role="alert"
          data-testid="exit-replay-refusal"
          [attr.data-kind]="r.kind"
        >
          {{ r.text }}
        </p>
      }

      @if (replay(); as x) {
        <section class="xr-result" data-testid="exit-replay-result" aria-label="Replay result">
          <h4>
            Replay #{{ x.id }} · {{ x.status }}
            @if (x.existing) {
              <small data-testid="exit-replay-existing">
                (stored earlier: the same trade and rule were replayed before)
              </small>
            }
          </h4>
          <p class="xr-meta">
            {{ x.subjectKind }} #{{ x.subjectId }} · {{ x.symbol }} {{ x.timeframe }}
            @if (x.trialId !== null) {
              · trial #{{ x.trialId }}
            }
            · rule {{ x.ruleHash.slice(0, 12) }}
            @if (x.windowFromUtc && x.windowToUtc) {
              · window {{ x.windowFromUtc | date: 'yyyy-MM-dd HH:mm' : 'UTC' }} →
              {{ x.windowToUtc | date: 'yyyy-MM-dd HH:mm' : 'UTC' }} UTC
            }
          </p>
          @if (x.status !== 'Completed') {
            <p class="xr-problems" role="alert" data-testid="exit-replay-failed">
              The replay failed{{ x.failure ? ': ' + x.failure : '' }}.
            </p>
          }
          @if (x.result; as r) {
            <p class="xr-basis" data-testid="exit-replay-basis">
              The proposal is compared with the control — the simulator’s own replay of the original
              rule — not with the recorded trade.
            </p>
            @if (r.delta; as d) {
              <dl class="xr-delta" data-testid="exit-replay-delta">
                <div>
                  <dt>Net P&amp;L vs control</dt>
                  <dd>{{ signed(d.netPnlVersusControl) }}</dd>
                </div>
                <div>
                  <dt>R vs control</dt>
                  <dd>{{ signed(d.rVersusControl) }}</dd>
                </div>
                <div>
                  <dt>Exit moved</dt>
                  <dd>
                    {{ d.exitShiftMinutes === null ? '—' : signed(d.exitShiftMinutes, 0) + ' min' }}
                  </dd>
                </div>
              </dl>
            }
            <table class="xr-table" data-testid="exit-replay-table">
              <thead>
                <tr>
                  <th scope="col"></th>
                  @for (c of columns(); track c.id) {
                    <th scope="col" [class.hypo]="c.hypothetical" [title]="c.note">
                      {{ c.title }}
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Exit</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">
                      @if (c.outcome; as o) {
                        {{ o.exitUtc ? (o.exitUtc | date: 'MM-dd HH:mm' : 'UTC') : 'open' }}
                        @if (o.exitPrice !== null) {
                          at {{ o.exitPrice }}
                        }
                        @if (o.censored) {
                          <em> · still open at the 500-bar horizon</em>
                        }
                      } @else {
                        —
                      }
                    </td>
                  }
                </tr>
                <tr>
                  <th scope="row">Reason</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">{{ c.outcome?.exitReason ?? '—' }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Net P&amp;L</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">{{ signed(c.outcome?.netPnl) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">R</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">{{ signed(c.outcome?.r) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Bars held</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">{{ c.outcome?.bars ?? '—' }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Source</th>
                  @for (c of columns(); track c.id) {
                    <td [class.hypo]="c.hypothetical">{{ c.outcome?.source ?? '—' }}</td>
                  }
                </tr>
              </tbody>
            </table>

            <h5>Later trades that change</h5>
            @if (r.laterTrades.length === 0) {
              <p class="xr-note" data-testid="exit-replay-later-none"
                >None of the later trades change.</p
              >
            } @else {
              <ul data-testid="exit-replay-later">
                @for (t of r.laterTrades; track t.subjectKind + t.id) {
                  <li>
                    {{ t.subjectKind }} #{{ t.id }} {{ t.direction }} ·
                    {{ t.entryUtc | date: 'MM-dd HH:mm' : 'UTC' }} UTC ·
                    {{ laterTradeChangeText(t.change) }}
                    @if (t.netPnl !== null) {
                      (recorded {{ signed(t.netPnl) }})
                    }
                    @if (t.reason) {
                      — {{ t.reason }}
                    }
                  </li>
                }
              </ul>
            }
            @if (r.freedInterval; as f) {
              <p class="xr-note" data-testid="exit-replay-freed">
                The proposal frees the account from {{ f.fromUtc | date: 'MM-dd HH:mm' : 'UTC' }} to
                {{ f.toUtc | date: 'MM-dd HH:mm' : 'UTC' }} UTC.
              </p>
            }
            @if (r.legFailures.length > 0) {
              <ul class="xr-problems" data-testid="exit-replay-leg-failures">
                @for (l of r.legFailures; track l.leg) {
                  <li>{{ l.leg }}: {{ l.failure }}</li>
                }
              </ul>
            }
            <h5>Limitations</h5>
            @if (r.limitations.length === 0) {
              <p class="xr-note">The engine listed none.</p>
            } @else {
              <ul data-testid="exit-replay-limitations">
                @for (l of r.limitations; track $index) {
                  <li>{{ l }}</li>
                }
              </ul>
            }
            @if (r.engineNotes.length > 0) {
              <h5>Engine notes</h5>
              <ul data-testid="exit-replay-notes">
                @for (n of r.engineNotes; track $index) {
                  <li>{{ n }}</li>
                }
              </ul>
            }
            @if (x.computeSeconds !== null) {
              <p class="xr-meta">
                Computed in {{ x.computeSeconds | number: '1.1-1' }} s · cost model
                {{ r.costModelKey ?? 'not stated' }}
              </p>
            }
          }
        </section>
      }
    </section>
  `,
  styles: [
    `
      .xr {
        display: grid;
        gap: 8px;
        font-size: 12.5px;
      }
      .xr-lead,
      .xr-basis {
        margin: 0;
        padding: 6px 8px;
        border-left: 3px solid var(--accent, #2962ff);
        background: color-mix(in srgb, var(--accent, #2962ff) 8%, transparent);
      }
      .xr-note,
      .xr-meta {
        margin: 0;
        color: var(--text-secondary, #787b86);
      }
      .xr-rule {
        display: grid;
        gap: 6px;
        border: 1px solid var(--border, #d1d4dc);
        border-radius: 6px;
        padding: 8px;
      }
      .xr-field {
        display: grid;
        gap: 2px;
      }
      .xr-field textarea,
      .xr-field input,
      .xr-field select {
        font: inherit;
      }
      .xr-exit {
        display: grid;
        gap: 4px;
        padding: 6px;
        border: 1px dashed var(--border, #d1d4dc);
        border-radius: 4px;
      }
      .xr-check {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .xr-problems {
        margin: 0;
        padding: 6px 8px 6px 22px;
        color: var(--tone-red, #ef5350);
        background: color-mix(in srgb, var(--tone-red, #ef5350) 10%, transparent);
        border-radius: 4px;
      }
      p.xr-problems {
        padding-left: 8px;
      }
      .xr-confirm {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .xr-confirm p {
        flex-basis: 100%;
        margin: 0;
      }
      .xr-lookup {
        display: flex;
        gap: 6px;
        align-items: end;
      }
      .xr-table {
        width: 100%;
        border-collapse: collapse;
        font-variant-numeric: tabular-nums;
      }
      .xr-table th,
      .xr-table td {
        padding: 3px 5px;
        border-bottom: 1px solid var(--border, #d1d4dc);
        text-align: right;
      }
      .xr-table th[scope='row'] {
        text-align: left;
      }
      .xr-table .hypo {
        font-style: italic;
        background: repeating-linear-gradient(
          135deg,
          transparent 0 6px,
          color-mix(in srgb, var(--accent, #2962ff) 6%, transparent) 6px 12px
        );
      }
      .xr-delta {
        display: flex;
        gap: 16px;
        margin: 0;
      }
      .xr-delta dt {
        color: var(--text-secondary, #787b86);
      }
      .xr-delta dd {
        margin: 0;
        font-weight: 600;
      }
      h4,
      h5 {
        margin: 4px 0 0;
      }
    `,
  ],
})
export class ExitReplayPanelComponent {
  private readonly api = inject(ExitReplayApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly positionId = input<number | null>(null);
  readonly paperExecutionId = input<number | null>(null);

  protected readonly stopBlocks = STOP_BLOCKS;
  protected readonly exitBlocks = EXIT_BLOCKS;
  protected readonly refusedText = Object.keys(REFUSED_BLOCKS).join(', ');
  protected readonly signed = signed;
  protected readonly laterTradeChangeText = laterTradeChangeText;

  readonly stop = signal<BlockDraft | null>(null);
  readonly exits = signal<BlockDraft[]>([]);
  readonly keepTarget = signal(true);
  readonly investigationId = signal<number | null>(null);
  readonly lookupId = signal<number | null>(null);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly replay = signal<ExitReplayDto | null>(null);
  readonly refusal = signal<ReplayRefusal | null>(null);

  readonly canRun = computed(() => this.auth.hasPermission(Permission.LabInvestigate));
  readonly canRead = computed(() => this.auth.hasPermission(Permission.LabRead) || this.canRun());

  private readonly built = computed(() =>
    buildRule({ stop: this.stop(), exits: this.exits(), keepTarget: this.keepTarget() }),
  );
  readonly problems = computed(() => {
    const b = this.built();
    return 'problems' in b ? b.problems : [];
  });
  readonly columns = computed(() => {
    const r = this.replay()?.result;
    return r ? outcomeColumns(r) : [];
  });

  setStop(key: string): void {
    this.confirming.set(false);
    this.stop.set(key ? { catalogueKey: key, parametersText: '{}' } : null);
  }

  setStopParams(text: string): void {
    this.confirming.set(false);
    this.stop.update((s) => (s ? { ...s, parametersText: text } : s));
  }

  addExit(): void {
    this.confirming.set(false);
    this.exits.update((list) => [...list, { catalogueKey: EXIT_BLOCKS[0], parametersText: '{}' }]);
  }

  setExit(i: number, patch: Partial<BlockDraft>): void {
    this.confirming.set(false);
    this.exits.update((list) => list.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  }

  removeExit(i: number): void {
    this.confirming.set(false);
    this.exits.update((list) => list.filter((_, j) => j !== i));
  }

  setInvestigation(raw: string): void {
    this.investigationId.set(this.toId(raw));
  }

  toId(raw: string): number | null {
    const n = Number(raw);
    return raw.trim() !== '' && Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  /** Sends the confirmed replay. */
  run(): void {
    this.confirming.set(false);
    const b = this.built();
    if (!this.canRun() || this.busy() || 'problems' in b) return;
    const req = replayRequest(
      { positionId: this.positionId(), paperExecutionId: this.paperExecutionId() },
      b.rule,
      this.investigationId(),
    );
    if (typeof req === 'string') {
      this.refusal.set({ kind: 'refused', text: req });
      return;
    }
    this.call(this.api.replay(req));
  }

  /** Opens a stored replay by id (lab.read). */
  open(): void {
    const id = this.lookupId();
    if (id === null || this.busy()) return;
    this.call(this.api.get(id));
  }

  private call(obs: ReturnType<ExitReplayApiService['get']>): void {
    this.busy.set(true);
    this.refusal.set(null);
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.busy.set(false);
        if (isEnvelope(res) && res.status && res.data) this.replay.set(res.data);
        else this.refusal.set(replayRefusal(res));
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.refusal.set(replayRefusal(err));
      },
    });
  }
}
