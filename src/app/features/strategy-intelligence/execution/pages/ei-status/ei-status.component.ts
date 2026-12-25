import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  age,
  num,
  utcStamp,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import { ANALYSE_CONFIRM_WORD, barSourceText, barsOf, pctText } from '../../model/execution-logic';
import {
  ENGINE_FLOOR,
  backlogAgeText,
  eiStatus,
  keepOnQuietFailure,
  offSwitches,
} from '../../model/execution-view';
import { ExecutionActivityService } from '../../services/execution-activity.service';
import { ExecutionApiService } from '../../services/execution-api.service';
import type { ExecutionPassResult, ExecutionStatus } from '../../types/execution.types';

const onOff = (on: boolean): RkState =>
  on ? { tone: 'ok', label: 'Switched on' } : { tone: 'neutral', label: 'Switched off' };

/**
 * Status (`GET status`, smx.read): the platform / worker / organisation switches, the observe-only capture and its
 * breaker, the backlog and record counts, the bars in effect with their source and key, the data limitations.
 * `smx.admin` may run the organisation's pass now (`POST admin/analyse`): confirmed with the typed word ANALYSE. While
 * the module is switched off the button is disabled with the switch named — never refused only after typing; a `-11`
 * refusal still shows the engine's words. Without smx.admin the button is shown disabled with the key it needs.
 */
@Component({
  selector: 'app-ei-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkConfirmActionComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
    '../../styles/ei.scss',
  ],
  styles: [
    `
      .bars {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 10px 16px;
        margin: 0;
      }
      .bars dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        margin: 0 0 2px;
      }
      .bars dd {
        margin: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 4px 6px;
        align-items: center;
        font-size: 13px;
      }
      .bars .v {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .lim {
        margin: 0;
        padding-left: 18px;
        font-size: 12.5px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .run {
        display: flex;
        flex-direction: column;
        gap: 8px;
        align-items: flex-start;
      }
      .why {
        margin: 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .notice-line {
        margin: 0;
        font-size: 12.5px;
      }
      .tone-warn {
        color: var(--rk-tone-warn);
      }
      .tone-bad {
        color: var(--rk-tone-bad);
      }
      .tone-ok {
        color: var(--rk-tone-ok);
      }
    `,
  ],
  template: `
    @if (state().status === 'loading' && !state().data) {
      <rk-skeleton shape="facts" [count]="8" label="Loading the execution-intelligence status…" />
    }
    <rk-state
      [status]="st(state())"
      [message]="state().message"
      permission="smx.read"
      why="every Execution intelligence page reads under it"
      (retry)="load()"
    />
    @if (state().data; as s) {
      <rk-page-shell
        [title]="headline()"
        eyebrow="Status · organisation pass"
        [lede]="lede()"
        [asOf]="s.latestChainKnownAtUtc"
        source="newest chain known · engine GET status"
      >
        <ng-container rkStatus>
          @if (s.captureBreakerOpen) {
            <rk-chip tone="bad" label="Capture breaker open — capture paused" />
          }
          @if (s.outboxParked) {
            <rk-chip tone="warn" [label]="s.outboxParked + ' parked'" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        @if (stale()) {
          <p class="stale" rkNotice role="status">
            Could not refresh — showing the last answer. {{ stale() }}
          </p>
        }

        <rk-section
          title="Switches"
          hint="Capture is observe-only: it never alters an order."
          testId="ei-st-switches"
        >
          <rk-fact-grid [facts]="switchFacts()" [columns]="4" />
        </rk-section>

        <rk-section
          title="Records"
          hint="Open routes count only routes visible to you."
          testId="ei-st-counts"
        >
          <rk-fact-grid [facts]="recordFacts()" [columns]="3" />
        </rk-section>

        <rk-section
          title="Materiality bars in effect"
          [hint]="
            'An organisation can never go below ' +
            floor.fills +
            ' fills or ' +
            floor.sessions +
            ' sessions (the engine floor). Each divergence keeps the bars it was judged against.'
          "
          testId="ei-st-thresholds"
        >
          @if (bars(); as b) {
            <dl class="bars">
              <div>
                <dt>Excess over the assumption</dt>
                <dd data-testid="ei-st-bar-excess">
                  <span class="v">&gt; {{ pct(b.excess.value) }}</span> ·
                  <rk-chip kind="fact" [label]="source(b.excess.source)" />
                  <a
                    class="link mono"
                    [routerLink]="'/engine-config'"
                    [queryParams]="{ search: b.excess.key }"
                    >{{ b.excess.key }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Comparable fills</dt>
                <dd data-testid="ei-st-bar-fills">
                  <span class="v">≥ {{ b.fills.value }}</span> ·
                  <rk-chip kind="fact" [label]="source(b.fills.source)" />
                  <a
                    class="link mono"
                    [routerLink]="'/engine-config'"
                    [queryParams]="{ search: b.fills.key }"
                    >{{ b.fills.key }}</a
                  >
                  <span class="muted">floor {{ floor.fills }}</span>
                </dd>
              </div>
              <div>
                <dt>Distinct sessions (FX trading days, New York 17:00)</dt>
                <dd data-testid="ei-st-bar-sessions">
                  <span class="v">≥ {{ b.sessions.value }}</span> ·
                  <rk-chip kind="fact" [label]="source(b.sessions.source)" />
                  <a
                    class="link mono"
                    [routerLink]="'/engine-config'"
                    [queryParams]="{ search: b.sessions.key }"
                    >{{ b.sessions.key }}</a
                  >
                  <span class="muted">floor {{ floor.sessions }}</span>
                </dd>
              </div>
            </dl>
          } @else {
            <p class="hint"
              >This engine did not report the bars (not recorded) — none is assumed.</p
            >
          }
        </rk-section>

        @if (s.dataLimitations.length) {
          <rk-section
            title="What the data cannot say"
            [count]="s.dataLimitations.length"
            countNoun="limitations"
            testId="ei-st-limitations"
          >
            <ul class="lim">
              @for (l of s.dataLimitations; track $index) {
                <li>{{ l }}</li>
              }
            </ul>
          </rk-section>
        }

        <rk-section
          title="Run the pass now"
          hint="Optional: the worker runs on its own. It records captures, rebuilds chains, analyses divergences and routes them to research."
          testId="ei-st-analyse"
        >
          <div class="run">
            <rk-confirm-action
              label="Run the pass now…"
              title="Run the execution-intelligence pass now?"
              summary="The organisation's pass runs immediately — the same pass the worker runs."
              [changes]="passChanges"
              [unchanged]="passUnchanged"
              undo="Cannot be undone — the records are append-only; a later pass writes a new revision only when the result changed."
              [word]="confirmWord"
              confirmLabel="Run the pass"
              busyLabel="Running the pass…"
              [busy]="busy()"
              [disabled]="!!blocked()"
              [describedBy]="
                offReason() ? 'ei-st-analyse-off' : blocked() ? 'ei-st-analyse-why' : null
              "
              testId="ei-st-analyse-start"
              (confirmed)="analyse()"
            />
            @if (blocked(); as why) {
              <p class="why" id="ei-st-analyse-why" data-testid="ei-st-analyse-why">
                {{ why }}
                @if (offReason(); as o) {
                  <span id="ei-st-analyse-off" data-testid="ei-st-analyse-off">{{ o }}</span>
                }
              </p>
            }
            @if (notice(); as n) {
              <p
                class="notice-line"
                [class]="'notice-line tone-' + n.tone"
                [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
                data-testid="ei-st-notice"
              >
                {{ n.text }}
              </p>
            }
            @if (result(); as r) {
              <div data-testid="ei-st-result">
                <rk-fact-grid [facts]="resultFacts()" [columns]="4" />
              </div>
            }
          </div>
        </rk-section>
      </rk-page-shell>
    }
  `,
})
export class EiStatusPageComponent implements OnInit {
  private readonly api = inject(ExecutionApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(ExecutionActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canAdmin = this.auth.hasPermission(Permission.SmxAdmin);
  readonly confirmWord = ANALYSE_CONFIRM_WORD;
  readonly floor = ENGINE_FLOOR;
  readonly passChanges = [
    'Writes execution chains, divergence analyses and routes to research (append-only records).',
  ];
  readonly passUnchanged = ['No order, position, strategy or account is touched or sized.'];
  readonly st = eiStatus;
  readonly state = signal<PanelState<ExecutionStatus>>(LOADING);
  readonly stale = signal<string | null>(null);
  readonly bars = computed(() => barsOf(this.state().data?.thresholds));
  readonly pct = (v: number) => pctText(v, 0);
  readonly source = barSourceText;
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);
  readonly result = signal<ExecutionPassResult | null>(null);
  /**
   * The organisation's effective switch (`enabled`) in detail — where it was set and which other switches are off — shown
   * beside `blocked()` while the engine would refuse the pass (`-11`). Null = it is on (or the status is not known yet —
   * the engine still decides).
   */
  readonly offReason = computed(() => {
    const s = this.state().data;
    if (!s || s.enabled) return null;
    const parts = [!s.platformEnabled && 'platform off', !s.workerEnabled && 'worker off'].filter(
      Boolean,
    );
    return `Execution intelligence is off for the organisation (${s.source}${parts.length ? '; ' + parts.join(', ') : ''}).`;
  });

  readonly off = computed(() => offSwitches(this.state().data));

  readonly headline = computed(() => {
    const s = this.state().data;
    if (!s) return 'Status';
    const off = this.off();
    if (off) return `Switched off by an operator (${off.join(' and ')})`;
    return s.workerEnabled ? 'Analysing execution' : 'Analysing on request only';
  });

  readonly lede = computed(() => {
    const s = this.state().data;
    if (!s) return null;
    if (this.off())
      return 'Records are frozen: nothing new is captured, analysed or routed until the switch is turned back on. Everything already recorded stays readable.';
    return s.workerEnabled
      ? 'The worker rebuilds chains, analyses divergences and routes them to research on its own; nothing waits for you.'
      : 'The background worker is off: chains and divergences change only when someone runs the pass.';
  });

  /** Why the pass cannot be run now (null = it can). Switched off first: the engine would refuse it (-11). */
  readonly blocked = computed<string | null>(() => {
    if (!this.canAdmin)
      return 'Needs the permission smx.admin to run the pass — ask an organisation administrator.';
    const off = this.off();
    if (off)
      return `Switched off by an operator (${off.join(' and ')} switch): the engine refuses a pass while it is off.`;
    return null;
  });

  readonly switchFacts = computed<RkFact[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      {
        label: 'Organisation',
        value: 'on',
        state: onOff(s.enabled),
        aside: `set by ${barSourceText(s.source)}`,
        testId: 'ei-st-enabled',
      },
      { label: 'Platform', value: 'on', state: onOff(s.platformEnabled) },
      {
        label: 'Worker',
        value: 'on',
        state: onOff(s.workerEnabled),
        aside: s.workerEnabled ? undefined : 'the pass runs only when asked',
      },
      {
        label: 'Capture (observe-only)',
        value: 'on',
        state: s.captureBreakerOpen
          ? { tone: 'bad', label: 'Breaker open — capture paused' }
          : onOff(s.captureEnabled),
        testId: 'ei-st-capture',
      },
    ];
  });

  readonly recordFacts = computed<RkFact[]>(() => {
    const s = this.state().data;
    if (!s) return [];
    return [
      { label: 'Execution chains (orders)', value: num(s.chains), route: 'chains', unit: 'chains' },
      {
        label: 'Divergence analyses',
        value: num(s.divergences),
        route: 'divergences',
        unit: 'analyses',
      },
      {
        label: 'Open routes to research',
        value: num(s.openRoutes),
        route: 'routes',
        unit: 'routes',
        aside: 'visible to you',
      },
      { label: 'Captures', value: num(s.captures), unit: 'captures' },
      {
        label: 'Capture backlog',
        value: `${num(s.outboxPending)} pending`,
        aside: [
          s.outboxParked ? `· ${num(s.outboxParked)} parked (gave up after the retry limit)` : null,
          backlogAgeText(s),
        ]
          .filter(Boolean)
          .join(' '),
        testId: 'ei-st-backlog',
      },
      {
        label: 'Newest chain known',
        value: s.latestChainKnownAtUtc ? utcStamp(s.latestChainKnownAtUtc) : null,
        // Measured to the engine's read time when it sends one (never the console clock as the engine's "now").
        aside: s.latestChainKnownAtUtc
          ? age(s.latestChainKnownAtUtc, s.atUtc ? Date.parse(s.atUtc) : undefined)
          : undefined,
        empty: 'none yet',
      },
    ];
  });

  readonly resultFacts = computed<RkFact[]>(() => {
    const r = this.result();
    if (!r) return [];
    const d = r.divergences;
    return [
      { label: 'Captures recorded', value: num(r.capturesRecorded), unit: 'captures' },
      {
        label: 'Chains',
        value: `${num(r.chains.written)} written of ${num(r.chains.examined)} examined`,
        aside: `${num(r.chains.unchanged)} unchanged`,
      },
      d
        ? {
            label: 'Divergences',
            value: `${num(d.written)} written of ${num(d.analysed)} analysed`,
            aside: `${num(d.routed)} routed · ${num(d.stopped)} stopped · ${num(d.reopened)} reopened`,
          }
        : { label: 'Divergences', value: null, empty: 'not analysed in this pass' },
      { label: 'Records written in total', value: r.total ?? null, unit: 'records' },
    ];
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('status')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    this.loading.set(true);
    const prev = this.state();
    if (!quiet || prev.status !== 'ready') this.state.set(LOADING);
    const settle = (next: PanelState<ExecutionStatus>) => {
      this.loading.set(false);
      const k = keepOnQuietFailure(prev, next, quiet);
      this.state.set(k.state);
      this.stale.set(k.stale);
    };
    this.api.status().subscribe({
      next: (r) => settle(envelopeState(r, 'The engine refused the status.', () => false)),
      error: (e) => settle(failureState(e, 'Could not load the status.')),
    });
  }

  analyse(): void {
    if (this.blocked()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.api.analyse().subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status && r.data) {
          this.result.set(r.data);
          this.notice.set({ tone: 'ok', text: r.message || 'The pass ran.' });
          this.load(true);
        } else if (r?.responseCode === '-202-approval') {
          this.notice.set({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else {
          // -11 (switched off since the page was read) and any other refusal: the engine's own words, not red.
          this.notice.set({
            tone: 'warn',
            text: r?.message || 'The engine refused to run the pass.',
          });
          // `-11`: switched off since the status was read — re-read it so the action shows why it is unavailable
          if (r?.responseCode === '-11') this.load(true);
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.notice.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused to run the pass.').message,
        });
      },
    });
  }
}
