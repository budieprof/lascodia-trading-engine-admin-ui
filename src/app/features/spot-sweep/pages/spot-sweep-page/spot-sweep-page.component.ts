import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { SpotSweepService } from '@core/services/spot-sweep.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ApiError } from '@core/api/api.types';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import {
  FeatureRequirement,
  FeatureStateComponent,
} from '@shared/components/feedback/feature-state.component';
import { createPolledResource } from '@core/polling/polled-resource';
import {
  ALL_WEEK_DAYS,
  DEFAULT_SWEEP_CONFIG,
  SpotSweepConfig,
  SweepBarPosition,
  SweepLastResult,
  SweepSession,
  WeekDay,
} from '@features/spot-sweep/spot-sweep.types';
import { SignalExposureControlsComponent } from '@features/spot-sweep/components/signal-exposure-controls/signal-exposure-controls.component';
import { SymbolCapControlsComponent } from '@features/spot-sweep/components/symbol-cap-controls/symbol-cap-controls.component';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

/**
 * Spot Sweep cockpit — configure + monitor the autonomous spot-analysis loop.
 * Phase 1: full control surface + live status, driven by SpotSweepService
 * (mocked until the engine endpoints land). See docs/SPOT_SWEEP_PLAN.md.
 */
@Component({
  selector: 'app-spot-sweep-page',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    SignalExposureControlsComponent,
    SymbolCapControlsComponent,
    ConfirmDialogComponent,
    FeatureStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <header class="page-head">
        <div>
          <h1>Spot Sweep</h1>
          <p class="muted">
            Autonomous spot-analysis loop — walks your pairs one at a time, skips symbols you
            already have exposure on, and (optionally) auto-trades the signal.
          </p>
        </div>

        @if (config(); as cfg) {
          <div class="head-actions">
            <button
              type="button"
              class="power-btn"
              [class.on]="cfg.enabled"
              [disabled]="saving() || !canManage()"
              [title]="canManage() ? '' : readOnlyReason"
              (click)="toggleEnabled()"
            >
              {{ cfg.enabled ? '■ Stop sweep' : '▶ Start sweep' }}
            </button>
          </div>
        }
      </header>

      @if (config(); as cfg) {
        @if (!cfg.enabled) {
          <app-feature-state
            title="Spot Sweep is off"
            summary="When on, the sweep asks the LLM for a spot analysis of each selected pair in turn, skips pairs that already carry exposure, and turns viable recommendations into signals (auto-approved or held for you, per the settings below). It is off by the operator's choice — it changes how the live accounts trade, so it is not switched on from here without a decision."
            kind="off"
            stateLabel="Off — operator choice"
            switchKey="SpotSweep:Enabled"
            [detail]="sweepOffDetail()"
            [requirements]="sweepRequirements()"
            [links]="[
              { label: 'Spot analysis report', route: '/spot-analysis' },
              { label: 'Patient Trader (generation-only)', route: '/patient-trader' },
              { label: 'Pending recs', route: '/pending-signal-recs' },
            ]"
          />
        }
      }

      @if (error(); as e) {
        <div class="banner error">{{ e }}</div>
      }
      @if (notice(); as n) {
        <div class="banner info">{{ n }}</div>
      }
      @if (status()?.killSwitchActive) {
        <div class="banner warn">
          Kill switch is active — the sweep is halted regardless of its enabled state.
        </div>
      }
      <!--
        The worker runs on the llm role while this API is served by money-path, so the panel below
        is a PUBLISHED snapshot rather than live in-process state. If nothing has published, the
        numbers are meaningless and must not be shown as fact — an unreported panel and a genuinely
        idle sweep look identical otherwise.
      -->
      @if (status(); as st) {
        @if (st.statusStale) {
          <div class="banner warn">
            Sweep status is stale — no fresh report from the worker
            @if (st.statusAgeSeconds !== null && st.statusAgeSeconds !== undefined) {
              (last seen {{ st.statusAgeSeconds | number: '1.0-0' }}s ago)
            }
            . The counters below may not reflect what the worker is doing. The sweep worker runs on
            the <code>llm</code> role; check that container is up and on the current build.
          </div>
        } @else if (st.reportedByRole) {
          <div class="banner info subtle">
            Status reported by the <code>{{ st.reportedByRole }}</code> process
            @if (st.statusAgeSeconds !== null && st.statusAgeSeconds !== undefined) {
              · {{ st.statusAgeSeconds | number: '1.0-0' }}s ago
            }
          </div>
        }
      }

      <!-- ───────── Live status ───────── -->
      @if (status(); as st) {
        <section class="card status-card">
          <div class="status-head">
            <span
              class="phase-pill"
              [class.analyzing]="st.phase === 'Analyzing'"
              [class.cooldown]="st.phase === 'Cooldown'"
            >
              {{ st.running ? st.phase : 'Idle' }}
            </span>
            @if (cooldownRemainingSec() !== null) {
              <span
                class="countdown-pill"
                [class.imminent]="cooldownRemainingSec()! <= 5"
                [title]="
                  st.phase === 'Cooldown'
                    ? 'Time until the next sweep tick fires'
                    : 'Time until the loop re-checks eligibility'
                "
              >
                <span class="countdown-dot"></span>
                <!-- Outside Cooldown the timer is only the eligibility re-check: "next in" beside
                     "Sweep disabled" read as a sweep about to run. -->
                {{ st.phase === 'Cooldown' ? 'next in' : 're-check in' }}
                <strong class="mono">{{ formatCountdown(cooldownRemainingSec()!) }}</strong>
              </span>
            }
            @if (sessionOpenInSec() !== null) {
              <span
                class="countdown-pill session-pill"
                [class.imminent]="sessionOpenInSec()! <= 60"
                title="Time until the next selected trading session opens"
              >
                <span class="countdown-dot"></span>
                session opens in
                <strong class="mono">{{ formatLongCountdown(sessionOpenInSec()!) }}</strong>
              </span>
            }
            @if (st.running) {
              <span class="status-line">
                Analysing <strong class="mono">{{ st.currentSymbol }}</strong>
                @if (st.nextEligibleSymbol) {
                  · next <span class="mono">{{ st.nextEligibleSymbol }}</span>
                }
              </span>
            } @else {
              <span class="status-line muted">{{ st.idleReason ?? 'Idle' }}</span>
            }
            <span class="spacer"></span>
            <span class="muted small">
              {{ st.eligibleCount }} eligible · {{ st.excludedCount }} excluded
            </span>
          </div>

          <dl class="counters">
            <div>
              <dt>Analyses</dt>
              <dd class="mono">{{ st.today.analyses }}</dd>
            </div>
            <div>
              <dt>Signals</dt>
              <dd class="mono">{{ st.today.signalsCreated }}</dd>
            </div>
            <div>
              <dt>Orders</dt>
              <dd class="mono">{{ st.today.ordersPlaced }}</dd>
            </div>
            <div>
              <dt>Auto-approved</dt>
              <dd class="mono">{{ st.today.autoApproved }}</dd>
            </div>
            <div>
              <dt>Manual pending</dt>
              <dd class="mono">{{ st.today.manualPending }}</dd>
            </div>
            <div>
              <dt>Gate rejected</dt>
              <dd class="mono">{{ st.today.gateRejected }}</dd>
            </div>
            @if (showHunterCounters()) {
              <div>
                <dt>Armed</dt>
                <dd class="mono">{{ st.today.monitorsArmed }}</dd>
              </div>
              <div>
                <dt>Fired</dt>
                <dd class="mono">{{ st.today.monitorsFired }}</dd>
              </div>
              <div>
                <dt>Invalidated</dt>
                <dd class="mono">{{ st.today.monitorsInvalidated }}</dd>
              </div>
            }
            <div>
              <dt>LLM cost today</dt>
              <dd class="mono">{{ '$' + (st.today.costUsd | number: '1.2-2') }}</dd>
            </div>
          </dl>
        </section>
      }

      @if (!canManage()) {
        <div class="banner info">{{ readOnlyReason }}</div>
      }

      @if (config(); as cfg) {
        <!-- A disabled fieldset disables every input/button inside, child cards included: the
             engine refuses these writes without platform.engine.manage. -->
        <fieldset class="ro-fieldset" [disabled]="!canManage()">
          <div class="cols">
            <!-- Left column — the configuration form (tall) -->
            <div class="col">
              <!-- ───────── Config ───────── -->
              <section class="card">
                <header class="card-head">
                  <h2>Configuration</h2>
                  @if (dirty()) {
                    <span class="muted small">unsaved changes</span>
                  }
                </header>

                <!-- Pairs -->
                <div class="field">
                  <label>Pairs ({{ cfg.pairs.length }} selected)</label>
                  <div class="tf-row">
                    <span class="muted small">Timeframe</span>
                    <select
                      [value]="sweepTimeframe()"
                      (change)="setSweepTimeframe($any($event.target).value)"
                    >
                      @for (tf of timeframes; track tf) {
                        <option [value]="tf" [selected]="tf === sweepTimeframe()">{{ tf }}</option>
                      }
                    </select>
                    <span class="spacer"></span>
                    @if (availableSymbols().length > 0) {
                      <button type="button" class="linkish" (click)="toggleAllPairs()">
                        {{ allPairsSelected() ? 'Clear all' : 'Select all' }}
                      </button>
                    }
                  </div>
                  @if (availableSymbols().length > 0) {
                    <ul class="pair-check-list">
                      @for (sym of availableSymbols(); track sym) {
                        <li class="pair-row">
                          <label class="inline-check">
                            <input
                              type="checkbox"
                              [checked]="isPairSelected(sym)"
                              (change)="togglePair(sym)"
                            />
                            <span class="mono">{{ sym }}</span>
                          </label>
                          @if (isPairSelected(sym)) {
                            <button
                              type="button"
                              class="hunter-toggle"
                              [class.on]="isPairHunter(sym)"
                              (click)="togglePairHunter(sym)"
                              title="Patient-hunter mode: only A-grade setups trade immediately; forming setups arm a documented watch"
                            >
                              H
                            </button>
                          }
                        </li>
                      }
                    </ul>
                  } @else if (pairsLoading()) {
                    <p class="muted small">Loading currency pairs…</p>
                  } @else {
                    <p class="muted small">No active currency pairs found in the catalogue.</p>
                  }
                </div>

                <!-- Pacing + framing -->
                <div class="row-2">
                  <div class="field">
                    <label>Bar position</label>
                    <select
                      [value]="cfg.barPosition"
                      (change)="patch({ barPosition: $any($event.target).value })"
                    >
                      @for (bp of barPositions; track bp) {
                        <option [value]="bp" [selected]="bp === cfg.barPosition">{{ bp }}</option>
                      }
                    </select>
                  </div>
                  <div class="field">
                    <label>Interval (seconds between sweep ticks)</label>
                    <input
                      type="number"
                      min="5"
                      [value]="cfg.intervalSeconds"
                      (input)="
                        patch({ intervalSeconds: clampInt($any($event.target).value, 5, 3600) })
                      "
                    />
                    <p class="muted small">
                      Each tick now analyses every eligible pair in parallel; this is the cooldown
                      between sweeps of the full list.
                    </p>
                  </div>
                  <div class="field">
                    <label>Max parallel analyses</label>
                    <input
                      type="number"
                      min="1"
                      max="16"
                      [value]="cfg.maxParallelAnalyses"
                      (input)="
                        patch({ maxParallelAnalyses: clampInt($any($event.target).value, 1, 16) })
                      "
                    />
                    <p class="muted small">
                      Caps concurrent LLM calls per tick. 1 = legacy one-pair-per-tick; 6 is a good
                      default; > 10 will usually hit provider rate limits.
                    </p>
                  </div>
                </div>

                <!-- Active trading sessions — when none selected, sweep is
                 always-on (legacy). When one or more are selected, the
                 worker parks ticks whose UTC hour falls outside every
                 selected window. Windows match the chart UI's session bar:
                 Sydney 22-07 UTC, Tokyo 00-09, London 08-17, NewYork 13-22.
                 The labels under each box show the UTC window so the
                 operator doesn't have to remember them. -->
                <div class="field">
                  <label>Active trading sessions</label>
                  <ul class="session-check-list">
                    @for (s of allSessions; track s.name) {
                      <li>
                        <label class="inline-check">
                          <input
                            type="checkbox"
                            [checked]="isSessionSelected(s.name)"
                            (change)="toggleSession(s.name)"
                          />
                          <span>
                            <strong>{{ s.label }}</strong>
                            <span class="muted small mono"> · {{ s.window }} UTC</span>
                          </span>
                        </label>
                      </li>
                    }
                  </ul>
                  <p class="muted small">
                    @if (cfg.activeSessions.length === 0) {
                      Always on — sweep runs 24/5 regardless of session.
                    } @else {
                      Sweep parks outside the selected window(s).
                    }
                  </p>
                </div>

                <!-- Daily signal blackout — an operator-defined quiet window
                 (local time in the chosen timezone, wraps midnight) during
                 which the sweep parks entirely: no LLM analyses, no signal
                 generation. Overrides the session windows above. -->
                <div class="field">
                  <label class="inline-check">
                    <input
                      type="checkbox"
                      [checked]="cfg.blackoutEnabled"
                      (change)="patch({ blackoutEnabled: $any($event.target).checked })"
                    />
                    <span><strong>Daily signal blackout</strong></span>
                  </label>
                  @if (cfg.blackoutEnabled) {
                    <div class="blackout-row">
                      <span class="muted small">from</span>
                      <input
                        type="time"
                        [value]="cfg.blackoutStart"
                        (change)="setBlackoutStart($any($event.target).value)"
                      />
                      <span class="muted small">for</span>
                      <input
                        type="number"
                        class="dur-input"
                        min="0"
                        max="23"
                        [value]="blackoutDurationHours()"
                        (change)="setBlackoutDuration($any($event.target).value, null)"
                      />
                      <span class="muted small">h</span>
                      <input
                        type="number"
                        class="dur-input"
                        min="0"
                        max="59"
                        step="5"
                        [value]="blackoutDurationMinutesPart()"
                        (change)="setBlackoutDuration(null, $any($event.target).value)"
                      />
                      <span class="muted small">m</span>
                      <select
                        [value]="cfg.blackoutTimezone"
                        (change)="patch({ blackoutTimezone: $any($event.target).value })"
                      >
                        @for (tz of blackoutTimezones; track tz.id) {
                          <option [value]="tz.id" [selected]="cfg.blackoutTimezone === tz.id">
                            {{ tz.label }}
                          </option>
                        }
                      </select>
                      <span class="muted small mono">ends {{ cfg.blackoutEnd }}</span>
                    </div>
                  }
                  <span class="muted small">
                    During this window each day the sweep parks entirely — no LLM analyses, no
                    signal generation. Overrides the session windows and wraps past midnight when
                    needed (22:00 for 2h = 10 PM to midnight). Manual Spot Analysis is unaffected.
                  </span>
                </div>

                <!-- Weekly signal blackout — the once-a-week multi-day quiet
                 window, primarily the FX weekend close. Evaluated on a
                 minute-of-week line in the chosen timezone, so a window whose
                 end lands before its start simply wraps the week boundary
                 (Fri 22:00 → Sun 22:00). Overrides both the session windows
                 and the daily blackout. -->
                <div class="field">
                  <label class="inline-check">
                    <input
                      type="checkbox"
                      [checked]="cfg.weeklyBlackoutEnabled"
                      (change)="patch({ weeklyBlackoutEnabled: $any($event.target).checked })"
                    />
                    <span><strong>Weekly signal blackout</strong></span>
                  </label>
                  @if (cfg.weeklyBlackoutEnabled) {
                    <div class="blackout-row">
                      <span class="muted small">from</span>
                      <select
                        [value]="cfg.weeklyBlackoutStartDay"
                        (change)="setWeeklyDay('start', $any($event.target).value)"
                      >
                        @for (d of allWeekDays; track d) {
                          <option [value]="d" [selected]="cfg.weeklyBlackoutStartDay === d">
                            {{ d }}
                          </option>
                        }
                      </select>
                      <input
                        type="time"
                        [value]="cfg.weeklyBlackoutStartTime"
                        (change)="setWeeklyTime('start', $any($event.target).value)"
                      />
                      <span class="muted small">to</span>
                      <select
                        [value]="cfg.weeklyBlackoutEndDay"
                        (change)="setWeeklyDay('end', $any($event.target).value)"
                      >
                        @for (d of allWeekDays; track d) {
                          <option [value]="d" [selected]="cfg.weeklyBlackoutEndDay === d">
                            {{ d }}
                          </option>
                        }
                      </select>
                      <input
                        type="time"
                        [value]="cfg.weeklyBlackoutEndTime"
                        (change)="setWeeklyTime('end', $any($event.target).value)"
                      />
                      <select
                        [value]="cfg.weeklyBlackoutTimezone"
                        (change)="patch({ weeklyBlackoutTimezone: $any($event.target).value })"
                      >
                        @for (tz of blackoutTimezones; track tz.id) {
                          <option [value]="tz.id" [selected]="cfg.weeklyBlackoutTimezone === tz.id">
                            {{ tz.label }}
                          </option>
                        }
                      </select>
                    </div>
                    <p class="muted small">
                      @if (weeklyBlackoutInvalid()) {
                        <span class="warn-text"
                          >Start and end are the same instant — that would halt the sweep all week,
                          so the engine ignores the window. Pick a different end.</span
                        >
                      } @else {
                        Sweep halts for {{ weeklyBlackoutDurationLabel() }} each week.
                      }
                    </p>
                  }
                  <span class="muted small">
                    A once-a-week halt for the market close — default Friday 22:00 → Sunday 22:00
                    WAT covers the FX weekend. Wraps the week boundary, overrides the session
                    windows and the daily blackout. Manual Spot Analysis is unaffected.
                  </span>
                </div>

                <!-- Patient hunter — quality-over-quantity mode for opted-in
                 pairs (the "H" toggle in the pair list). The sweep LLM only
                 recommends A-grade setups immediately; forming-but-incomplete
                 setups instead arm a documented watch (intent + trigger +
                 invalidation + expiry) that re-runs the analysis when the
                 market gets there. -->
                <div class="field">
                  <label class="inline-check">
                    <input
                      type="checkbox"
                      [checked]="cfg.hunterEnabled"
                      (change)="patch({ hunterEnabled: $any($event.target).checked })"
                    />
                    <span><strong>Patient hunter</strong></span>
                  </label>
                  @if (cfg.hunterEnabled) {
                    <div class="hunter-box">
                      <div class="row-2">
                        <div class="field">
                          <label>Max active watches (fleet)</label>
                          <input
                            type="number"
                            min="1"
                            max="100"
                            [value]="cfg.hunterMaxActiveMonitors"
                            (change)="
                              patch({
                                hunterMaxActiveMonitors: clampInt(
                                  $any($event.target).value,
                                  1,
                                  100
                                ),
                              })
                            "
                          />
                        </div>
                        <div class="field">
                          <label>Max active watches per symbol</label>
                          <input
                            type="number"
                            min="1"
                            max="10"
                            [value]="cfg.hunterMaxActiveMonitorsPerSymbol"
                            (change)="
                              patch({
                                hunterMaxActiveMonitorsPerSymbol: clampInt(
                                  $any($event.target).value,
                                  1,
                                  10
                                ),
                              })
                            "
                          />
                        </div>
                        <div class="field">
                          <label>Max re-arm depth</label>
                          <input
                            type="number"
                            min="0"
                            max="5"
                            [value]="cfg.hunterMaxRearmDepth"
                            (change)="
                              patch({
                                hunterMaxRearmDepth: clampInt($any($event.target).value, 0, 5),
                              })
                            "
                          />
                          <p class="muted small">
                            How many times a fired watch's re-analysis may arm a successor ("keep
                            waiting"). 0 = never re-arm.
                          </p>
                        </div>
                        <div class="field">
                          <label>Max watch expiry (hours)</label>
                          <input
                            type="number"
                            min="1"
                            max="168"
                            [value]="cfg.hunterMaxExpiryHours"
                            (change)="
                              patch({
                                hunterMaxExpiryHours: clampInt($any($event.target).value, 1, 168),
                              })
                            "
                          />
                          <p class="muted small">
                            Ceiling on the expiry the LLM may request for a watch.
                          </p>
                        </div>
                      </div>
                      <label class="inline-check">
                        <input
                          type="checkbox"
                          [checked]="cfg.hunterSkipWhileArmed"
                          (change)="patch({ hunterSkipWhileArmed: $any($event.target).checked })"
                        />
                        <span>Skip scheduled sweeps while a watch is armed for the pair</span>
                      </label>
                      @if (cfg.hunterSkipWhileArmed) {
                        <div class="field">
                          <label>Refresh a watch after (minutes)</label>
                          <input
                            type="number"
                            min="0"
                            max="10080"
                            step="30"
                            [value]="cfg.hunterRefreshAfterMinutes"
                            (change)="
                              patch({
                                hunterRefreshAfterMinutes: refreshMinutes(
                                  $any($event.target).value
                                ),
                              })
                            "
                          />
                          <p class="muted small">
                            How old a scheduled watch may get before the sweep takes a fresh look
                            and supersedes it. 0 = never. A re-check's successor and a watch
                            mid-confirmation are never refreshed away.
                          </p>
                        </div>
                      }
                    </div>
                  }
                  <span class="muted small">
                    For pairs flagged <strong>H</strong> in the list above, only A-grade setups
                    trade immediately — forming setups arm a documented watch that re-analyses the
                    pair when the market reaches its trigger (or drops it on invalidation / expiry).
                  </span>
                </div>

                <!-- Signal expiration — how long a sweep-created signal lives
                 before the engine auto-cancels it. Stored in seconds to
                 match the rest of this config; the helper line below
                 surfaces the human-readable equivalent so the operator
                 doesn't have to do the arithmetic in their head. -->
                <div class="field">
                  <label>Signal expiration (seconds)</label>
                  <input
                    type="number"
                    min="60"
                    max="86400"
                    step="60"
                    [value]="cfg.signalExpirationSeconds"
                    (input)="
                      patch({
                        signalExpirationSeconds: parseRawInt($any($event.target).value),
                      })
                    "
                    (change)="
                      patch({
                        signalExpirationSeconds: clampInt($any($event.target).value, 60, 86400),
                      })
                    "
                  />
                  <span class="muted small">
                    {{ formatDuration(cfg.signalExpirationSeconds) }} · pending sweep signals expire
                    after this; cancels any unfilled order and closes the position at market.
                  </span>
                </div>

                <!-- Entry-style bias -->
                <div class="field">
                  <label>Entry bias</label>
                  <select
                    [value]="cfg.entryPreference"
                    (change)="patch({ entryPreference: $any($event.target).value })"
                  >
                    <option value="Any" [selected]="cfg.entryPreference === 'Any'">
                      No preference
                    </option>
                    <option value="Stop" [selected]="cfg.entryPreference === 'Stop'">
                      Prefer breakout (stop orders)
                    </option>
                    <option value="Limit" [selected]="cfg.entryPreference === 'Limit'">
                      Prefer pullback (limit orders)
                    </option>
                  </select>
                  <span class="muted small">
                    Biases the LLM to rank stop-side (breakout) or limit-side (pullback) entries
                    first.
                  </span>
                </div>

                <button
                  type="button"
                  class="save-btn"
                  [disabled]="!dirty() || saving()"
                  (click)="save()"
                >
                  {{ saving() ? 'Saving…' : 'Save configuration' }}
                </button>
              </section>
            </div>

            <!-- Right column — exposure governance + guardrails/activity,
               stacked so no card is stranded beside a much taller neighbour. -->
            <div class="col">
              <!-- ───────── Portfolio awareness (signal-book concentration) ───────── -->
              <app-signal-exposure-controls />

              <!-- ───────── Per-symbol open-signal generation cap ───────── -->
              <app-symbol-cap-controls />

              <!-- ───────── Guardrails + activity ───────── -->
              <section class="card">
                <header class="card-head"><h2>Guardrails</h2></header>

                <div class="field check">
                  <label>
                    <input
                      type="checkbox"
                      [checked]="cfg.respectKillSwitch"
                      (change)="patch({ respectKillSwitch: $any($event.target).checked })"
                    />
                    Halt on kill switch
                  </label>
                </div>

                <header class="card-head">
                  <h2>Excluded</h2>
                  <span class="muted small">
                    {{ excludedPairs().length }} pair{{ excludedPairs().length === 1 ? '' : 's' }}
                  </span>
                </header>
                @if (excludedPairs().length > 0) {
                  <ul class="excluded-list">
                    @for (e of excludedPairs(); track e.symbol + ':' + e.timeframe) {
                      <li class="excluded-row">
                        <span class="cool-symbol mono">
                          {{ e.symbol }}
                          <span class="cool-tf">· {{ e.timeframe }}</span>
                        </span>
                        <span
                          class="excluded-reason"
                          [class.no-coverage]="e.reason === 'No EA coverage'"
                          [class.open-position]="e.reason === 'Open position'"
                          [class.pending]="
                            e.reason === 'Pending order' || e.reason === 'Pending signal'
                          "
                        >
                          {{ e.reason }}
                        </span>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="muted small">All configured pairs are eligible.</p>
                }

                <header class="card-head">
                  <h2>On cooldown</h2>
                  <span class="muted small">
                    {{ holdCooldowns().length }} pair{{ holdCooldowns().length === 1 ? '' : 's' }}
                  </span>
                </header>
                @if (holdCooldowns().length > 0) {
                  <ul class="cooldown-list">
                    @for (c of holdCooldowns(); track c.symbol + ':' + c.timeframe) {
                      <li class="cooldown-row">
                        <span class="cool-symbol mono">
                          {{ c.symbol }}
                          <span class="cool-tf">· {{ c.timeframe }}</span>
                        </span>
                        <span class="cool-placed muted small">
                          placed
                          <span class="mono">{{ c.placedAtUtc | date: 'HH:mm:ss' }}</span>
                        </span>
                        <span
                          class="cool-countdown mono"
                          [class.imminent]="cooldownExpirySec(c)! <= 30"
                        >
                          {{ formatCountdown(cooldownExpirySec(c)!) }}
                        </span>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="muted small">No pairs currently on cooldown.</p>
                }

                @if (cfg.hunterEnabled || armedMonitors().length > 0) {
                  <header class="card-head">
                    <h2>Armed watches</h2>
                    <span class="muted small">
                      {{ armedMonitors().length }} watch{{
                        armedMonitors().length === 1 ? '' : 'es'
                      }}
                    </span>
                  </header>
                  @if (armedMonitors().length > 0) {
                    <ul class="watch-list">
                      @for (m of armedMonitors(); track m.monitorId) {
                        <li class="watch-row">
                          <span class="cool-symbol mono">
                            {{ m.symbol }}
                            <span class="cool-tf">· {{ m.timeframe }}</span>
                          </span>
                          @if (m.direction) {
                            <span
                              class="dir-chip"
                              [class.buy]="m.direction === 'Buy'"
                              [class.sell]="m.direction === 'Sell'"
                            >
                              {{ m.direction }}
                            </span>
                          }
                          <span class="watch-intent" [title]="m.intent">{{ m.intent }}</span>
                          @if (m.rearmDepth > 0) {
                            <span
                              class="depth-badge"
                              title="Re-armed after a previous watch fired; 0 = original watch"
                            >
                              depth {{ m.rearmDepth }}
                            </span>
                          }
                          <span
                            class="cool-countdown mono"
                            [class.imminent]="cooldownExpirySec(m)! <= 300"
                            [title]="
                              'Expires ' + (m.expiresAtUtc | date: 'MMM d HH:mm' : 'UTC') + ' UTC'
                            "
                          >
                            {{ formatLongCountdown(cooldownExpirySec(m)!) }}
                          </span>
                        </li>
                      }
                    </ul>
                  } @else {
                    <p class="muted small">No hunter watches armed.</p>
                  }
                }

                <!-- What waiting cost or saved. Every declined plan is walked forward against the
                   candles once its window closes, so "did we miss the trend?" is read here rather
                   than reconstructed from plan prose by hand. -->
                @if (cfg.hunterEnabled || (scoreboard()?.planTotals?.plans ?? 0) > 0) {
                  <header class="card-head">
                    <h2>Waiting scoreboard</h2>
                    <span class="muted small">
                      last {{ scoreboard()?.days ?? 7 }} days
                      @if (scoreboard()?.symbol) {
                        · {{ scoreboard()?.symbol }}
                      }
                      · graded once each window closes
                    </span>
                  </header>
                  @if (scoreboard(); as sb) {
                    @if (sb.planTotals.plans > 0) {
                      <div
                        class="score-wrap"
                        tabindex="0"
                        role="region"
                        aria-label="Watch results table"
                      >
                        <table class="score-table">
                          <thead>
                            <tr>
                              <th>Watch ended</th>
                              <th class="num">Plans</th>
                              <th class="num">Filled</th>
                              <th class="num">TP</th>
                              <th class="num">SL</th>
                              <th class="num">Open</th>
                              <th class="num">Net R</th>
                              <th class="num">R / fill</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (r of sb.plans; track r.fate) {
                              <tr>
                                <td>{{ fateLabel(r.fate) }}</td>
                                <td class="num mono">{{ r.plans }}</td>
                                <td class="num mono">{{ r.filled }}</td>
                                <td class="num mono">{{ r.hitTp }}</td>
                                <td class="num mono">{{ r.hitSl }}</td>
                                <td class="num mono">{{ r.open }}</td>
                                <td
                                  class="num mono"
                                  [class.pos]="r.netR > 0"
                                  [class.neg]="r.netR < 0"
                                >
                                  {{ r.netR > 0 ? '+' : '' }}{{ r.netR | number: '1.2-2' }}
                                </td>
                                <td class="num mono">
                                  {{ r.avgR === null ? '—' : (r.avgR | number: '1.2-2') }}
                                </td>
                              </tr>
                            }
                            <tr class="total">
                              <td>All plans</td>
                              <td class="num mono">{{ sb.planTotals.plans }}</td>
                              <td class="num mono">{{ sb.planTotals.filled }}</td>
                              <td class="num mono">{{ sb.planTotals.hitTp }}</td>
                              <td class="num mono">{{ sb.planTotals.hitSl }}</td>
                              <td class="num mono">{{ sb.planTotals.open }}</td>
                              <td
                                class="num mono"
                                [class.pos]="sb.planTotals.netR > 0"
                                [class.neg]="sb.planTotals.netR < 0"
                              >
                                {{ sb.planTotals.netR > 0 ? '+' : ''
                                }}{{ sb.planTotals.netR | number: '1.2-2' }}
                              </td>
                              <td class="num mono">
                                {{
                                  sb.planTotals.avgR === null
                                    ? '—'
                                    : (sb.planTotals.avgR | number: '1.2-2')
                                }}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <p class="muted small">
                        A plan that fired is walked from the fire at market; one that never fired is
                        walked as a resting order at its entry, answering "had we left it alone".
                        Open = filled, neither side hit by the window's end (marked to that close).
                      </p>
                    } @else {
                      <p class="muted small">
                        No watch plans graded yet. A plan is graded once its window closes — a day
                        on H1 — and only plans armed with structured prices can be graded.
                      </p>
                    }
                    @if (sb.scriptTiming; as st) {
                      <p class="small stand-aside-line">
                        Structure Watches: <strong>{{ st.scriptWatches }}</strong> finished. From
                        the script's ready moment, {{ st.scriptReady.filled }} filled for
                        <span class="mono">{{ st.scriptReady.netR | number: '1.2-2' }}R</span>
                        @if (st.scriptReady.avgR !== null && st.scriptReady.avgR !== undefined) {
                          (avg {{ st.scriptReady.avgR | number: '1.2-2' }}R)
                        }
                        vs the price trigger on the same watches
                        <span class="mono"
                          >{{ st.priceTriggerSameWatches.netR | number: '1.2-2' }}R</span
                        >
                        @if (
                          st.priceTriggerSameWatches.avgR !== null &&
                          st.priceTriggerSameWatches.avgR !== undefined
                        ) {
                          (avg {{ st.priceTriggerSameWatches.avgR | number: '1.2-2' }}R)
                        }
                        . Never ready: <strong>{{ st.neverReady }}</strong>, of which
                        <strong>{{ st.priceWinsScriptNeverReady }}</strong> hit target on the price
                        trigger.
                      </p>
                    }
                    @if (sb.standAsides.count > 0) {
                      <p class="small stand-aside-line">
                        Stood aside <strong>{{ sb.standAsides.count }}×</strong>. Over the next 6
                        bars price moved a median
                        <span class="mono"
                          >{{ sb.standAsides.medianUpPips | number: '1.1-1' }}p</span
                        >
                        up and
                        <span class="mono"
                          >{{ sb.standAsides.medianDownPips | number: '1.1-1' }}p</span
                        >
                        down
                        @if (sb.standAsides.medianUpAtr !== null) {
                          ({{ sb.standAsides.medianUpAtr | number: '1.1-1' }} /
                          {{ sb.standAsides.medianDownAtr | number: '1.1-1' }} ATR)
                        }
                        —
                        <strong>{{ sb.standAsides.movesOver2Atr }}</strong>
                        of them were followed by a move of 2×ATR or more.
                      </p>
                    }
                  } @else {
                    <p class="muted small">Loading scoreboard…</p>
                  }
                }

                <header class="card-head"><h2>Recent activity</h2></header>
                @if (feed().length > 0) {
                  <ul class="feed">
                    @for (r of feed(); track r.signalId) {
                      <li>
                        <span class="feed-time mono">{{ r.at | date: 'HH:mm:ss' }}</span>
                        <span class="mono">{{ r.symbol }}</span>
                        <span class="feed-outcome">{{ r.outcome }}</span>
                        @if (r.orderId) {
                          <span class="chip ok">order #{{ r.orderId }}</span>
                        } @else if (r.signalId) {
                          <span class="chip">signal #{{ r.signalId }}</span>
                        }
                        <span class="muted small">{{ '$' + (r.costUsd | number: '1.2-2') }}</span>
                      </li>
                    }
                  </ul>
                } @else {
                  <p class="muted small">No sweep activity yet.</p>
                }
              </section>
            </div>
          </div>
        </fieldset>
      } @else if (loading()) {
        <div class="card muted">Loading configuration…</div>
      }

      <!-- ───────── History ───────── -->
      <section class="card">
        <header class="card-head">
          <h2>Recent sweep runs</h2>
          <span class="muted small">sweep-originated analyses, newest first</span>
        </header>
        @if (history(); as h) {
          @if (h.length > 0) {
            <div class="hist-scroll">
              <table class="hist-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Symbol</th>
                    <th>TF</th>
                    <th>Outcome</th>
                    <th class="num">Conf</th>
                    <th>Signal</th>
                    <th>Order</th>
                    <th>Mode</th>
                    <th class="num">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of h; track r.id) {
                    <tr>
                      <td class="mono nowrap">{{ r.at | date: 'MMM d HH:mm:ss' }}</td>
                      <td class="mono">{{ r.symbol }}</td>
                      <!-- The engine does not persist the run's timeframe or cost on the signal
                           (GetSpotSweepHistoryQuery sends "" and 0 for every row); "—" says
                           "not reported" where a blank cell and "$0.00" read as facts. -->
                      <td class="muted">{{ r.timeframe || '—' }}</td>
                      <td>
                        <span class="oc" [class]="'oc oc-' + r.outcome">{{ r.outcome }}</span>
                      </td>
                      <td class="num mono">
                        {{ r.confidence !== null ? (r.confidence | number: '1.2-2') : '—' }}
                      </td>
                      <td class="mono">{{ r.signalId ? '#' + r.signalId : '—' }}</td>
                      <td class="mono">
                        @if (r.orderId) {
                          <span class="chip ok">#{{ r.orderId }}</span>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td>
                        <!-- Mode is the ORDER's: a rejected signal with no order is neither
                             paper nor live (the engine labels it "Paper"). -->
                        @if (r.orderId) {
                          <span class="mode-badge small-badge" [class.live]="r.mode === 'Live'">
                            {{ r.mode }}
                          </span>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td
                        class="num mono"
                        [title]="r.costUsd ? '' : 'Cost is not attributed per sweep run'"
                      >
                        {{ r.costUsd ? '$' + (r.costUsd | number: '1.2-2') : '—' }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="muted small">No sweep runs recorded yet.</p>
          }
        }
      </section>

      <!-- Start/Stop is persisted at once and starts (or halts) an autonomous loop that files
           signals; one stray click used to do it. -->
      <app-confirm-dialog
        [open]="confirmToggle()"
        [title]="config()?.enabled ? 'Stop the sweep?' : 'Start the sweep?'"
        [message]="
          config()?.enabled
            ? 'No further sweep analyses run until it is started again.'
            : 'The loop starts analysing every eligible pair on its interval with the SAVED configuration (unsaved edits below are not included) and acts on what it finds as that configuration says.'
        "
        [confirmLabel]="config()?.enabled ? 'Stop sweep' : 'Start sweep'"
        [confirmVariant]="config()?.enabled ? 'destructive' : 'primary'"
        [loading]="saving()"
        (confirm)="applyToggle()"
        (cancelled)="confirmToggle.set(false)"
      />
    </div>
  `,
  styles: [
    `
      .ro-fieldset {
        display: contents;
        border: 0;
        margin: 0;
        padding: 0;
        min-width: 0;
      }

      /* The shell already pads the content area; a second inset put this page 32px in from
         every sibling's left edge. */
      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .page-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: var(--space-4);
      }
      h1 {
        margin: 0;
        font-size: var(--text-xl);
        font-weight: var(--font-semibold);
      }
      h2 {
        margin: 0;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: var(--text-xs);
      }
      .mono {
        font-family: 'SF Mono', 'Fira Code', monospace;
      }
      .head-actions {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        flex-shrink: 0;
      }
      .mode-badge {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        padding: 4px 10px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      /* LIVE is the armed state, not an error — accent, not red; PAPER stays neutral. */
      .mode-badge.live {
        background: rgba(0, 113, 227, 0.16);
        color: var(--accent);
      }
      /* Start is the primary action; Stop is a destructive-outline button so
         "■ Stop sweep" no longer wears the green of a healthy status. */
      .power-btn {
        border: 1px solid var(--accent);
        background: var(--accent);
        color: #fff;
        border-radius: var(--radius-full);
        padding: 8px 18px;
        font-weight: var(--font-semibold);
        cursor: pointer;
      }
      .power-btn.on {
        background: transparent;
        border-color: var(--loss);
        color: var(--loss);
      }
      .power-btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .banner {
        padding: var(--space-3) var(--space-4);
        border-radius: var(--radius-md);
        font-size: var(--text-sm);
      }
      .banner.error {
        background: rgba(255, 59, 48, 0.12);
        color: var(--loss);
      }
      .banner.warn {
        background: rgba(255, 149, 0, 0.14);
        color: #b25e00;
      }
      .banner.info {
        background: rgba(0, 122, 255, 0.1);
        color: var(--accent, #0a66c2);
      }
      .governance-box {
        margin-top: var(--space-2);
        padding: var(--space-3);
        border: 1px solid rgba(255, 149, 0, 0.4);
        border-radius: var(--radius-md);
        background: rgba(255, 149, 0, 0.06);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .hunter-box {
        margin-top: var(--space-2);
        padding: var(--space-3);
        border: 1px solid rgba(175, 82, 222, 0.35);
        border-radius: var(--radius-md);
        background: rgba(175, 82, 222, 0.05);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: var(--space-4);
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .card-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-top: var(--space-2);
      }
      .status-card {
        gap: var(--space-4);
      }
      .status-head {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }
      .spacer {
        flex: 1;
      }
      .phase-pill {
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        padding: 3px 10px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .phase-pill.analyzing {
        background: rgba(0, 113, 227, 0.15);
        color: var(--accent);
      }
      .phase-pill.cooldown {
        background: rgba(175, 82, 222, 0.15);
        color: #8944b8;
      }
      .countdown-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        padding: 3px 10px;
        border-radius: var(--radius-full);
        background: rgba(142, 142, 147, 0.12);
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
      .countdown-pill.imminent {
        background: rgba(255, 149, 0, 0.18);
        color: #b45309;
      }
      .countdown-pill.session-pill {
        background: rgba(0, 113, 227, 0.12);
        color: #0071e3;
      }
      .countdown-pill.session-pill.imminent {
        background: rgba(52, 199, 89, 0.18);
        color: #15803d;
      }
      .countdown-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
        opacity: 0.7;
        animation: countdown-pulse 1s ease-in-out infinite;
      }
      .countdown-pill.imminent .countdown-dot {
        animation-duration: 0.5s;
      }
      @keyframes countdown-pulse {
        0%,
        100% {
          opacity: 0.35;
        }
        50% {
          opacity: 1;
        }
      }
      /* Auto-fill so every counter cell is the same width and each row fills
         edge-to-edge — no ragged half-empty row when the hunter counters push
         the total to 10. On a wide status card all fit in a single row. */
      .counters {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(104px, 100%), 1fr));
        gap: var(--space-4) var(--space-3);
        margin: 0;
      }
      .counters div {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .counters dt {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-tertiary);
      }
      .counters dd {
        margin: 0;
        font-size: var(--text-lg);
        font-weight: var(--font-semibold);
      }
      /* Two independent column stacks rather than a single auto-placed grid:
         the tall Configuration form lives alone on the left while the shorter
         governance + guardrail cards stack on the right, so no card is left
         stranded beside a much taller neighbour (the old empty-void problem).
         align-items:start keeps each column its natural height. */
      .cols {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-4);
        align-items: start;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: 0;
      }
      @media (max-width: 1000px) {
        .cols {
          grid-template-columns: 1fr;
        }
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .field > label {
        font-size: var(--text-xs);
        font-weight: var(--font-medium);
        color: var(--text-secondary);
      }
      .field.check label {
        flex-direction: row;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: var(--text-sm);
        color: var(--text-primary);
        margin-bottom: 4px;
      }
      .sub-label {
        margin: var(--space-2) 0 0;
        font-size: var(--text-xs);
        font-weight: var(--font-semibold);
        color: var(--text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .bypassed-tag {
        font-size: 10px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: var(--state-warning-bg, rgba(234, 179, 8, 0.15));
        color: var(--state-warning-fg, #b45309);
        border: 1px solid var(--state-warning-border, rgba(234, 179, 8, 0.35));
        cursor: help;
      }
      .field.check.bypassed > label:not(.not-bypassed) {
        opacity: 0.45;
        text-decoration: line-through;
        cursor: not-allowed;
      }
      .field.check.bypassed > label:not(.not-bypassed) input {
        cursor: not-allowed;
      }
      label.bypassed-line {
        opacity: 0.55;
        cursor: not-allowed;
      }
      label.bypassed-line input {
        cursor: not-allowed;
      }
      .row-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-3);
      }
      input,
      select {
        font: inherit;
        padding: 7px 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
      }
      input[type='checkbox'] {
        width: auto;
        padding: 0;
      }
      input[type='range'] {
        padding: 0;
      }
      .seg {
        display: inline-flex;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        overflow: hidden;
        width: fit-content;
      }
      .seg button {
        border: none;
        background: var(--bg-primary);
        color: var(--text-secondary);
        padding: 6px 18px;
        cursor: pointer;
        font-weight: var(--font-medium);
      }
      .seg button.active {
        background: var(--accent);
        color: #fff;
      }
      .seg button.live-opt.active {
        background: var(--loss);
      }
      .confirm-live {
        border: 1px solid var(--loss);
        border-radius: var(--radius-md);
        padding: var(--space-3);
        background: rgba(255, 59, 48, 0.06);
      }
      .confirm-live p {
        margin: 0 0 var(--space-2);
        font-size: var(--text-sm);
      }
      .confirm-actions {
        display: flex;
        gap: var(--space-2);
      }
      .tf-row {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin-bottom: 6px;
      }
      .linkish {
        border: none;
        background: transparent;
        color: var(--accent);
        cursor: pointer;
        font-size: var(--text-xs);
        padding: 0;
      }
      .pair-check-list {
        list-style: none;
        margin: 0;
        padding: 6px;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(110px, 100%), 1fr));
        gap: 4px 12px;
        max-height: 220px;
        overflow-y: auto;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
      }
      .pair-check-list li {
        display: flex;
      }
      .pair-row {
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      /* Per-pair patient-hunter opt-in — a tiny "H" chip on selected pairs. */
      .hunter-toggle {
        flex: none;
        width: 18px;
        height: 18px;
        padding: 0;
        border: 1px solid var(--border);
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
        color: var(--text-tertiary);
        font-size: 10px;
        font-weight: var(--font-semibold);
        line-height: 1;
        cursor: pointer;
      }
      .hunter-toggle.on {
        background: rgba(175, 82, 222, 0.16);
        border-color: rgba(175, 82, 222, 0.4);
        color: #8944b8;
      }
      .session-check-list {
        list-style: none;
        margin: 0;
        padding: 8px 10px;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr));
        gap: 6px 16px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
      }
      .session-check-list li {
        display: flex;
      }
      /* Wraps: the weekly row (two days, two times and the timezone) is wider than the
         configuration card, and its timezone select ran out past the card's edge ("WA"). */
      .blackout-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin: 6px 0;
      }
      .blackout-row input[type='time'] {
        width: auto;
      }
      .blackout-row .dur-input {
        width: 64px;
      }
      .blackout-row select {
        width: auto;
        min-width: 120px;
      }
      .warn-text {
        color: var(--warning, #b45309);
      }
      .inline-check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .acct-list {
        list-style: none;
        margin: 4px 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-height: 160px;
        overflow-y: auto;
      }
      .acct-list .chip {
        margin-left: 0;
      }
      button.ghost {
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-primary);
        border-radius: var(--radius-sm);
        padding: 7px 14px;
        cursor: pointer;
      }
      button.danger {
        border: none;
        background: var(--loss);
        color: #fff;
        border-radius: var(--radius-sm);
        padding: 7px 14px;
        cursor: pointer;
        font-weight: var(--font-semibold);
      }
      .save-btn {
        align-self: flex-start;
        border: none;
        background: var(--accent);
        color: #fff;
        border-radius: var(--radius-full);
        padding: 9px 22px;
        font-weight: var(--font-semibold);
        cursor: pointer;
        margin-top: var(--space-2);
      }
      .save-btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .feed {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .feed li {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-xs);
        padding: 4px 0;
        border-bottom: 1px solid var(--border);
      }
      .feed-time {
        color: var(--text-tertiary);
      }
      .feed-outcome {
        color: var(--text-secondary);
      }
      .cooldown-list {
        list-style: none;
        margin: 0 0 var(--space-3);
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .cooldown-row {
        display: grid;
        grid-template-columns: minmax(100px, 1fr) auto auto;
        gap: var(--space-3);
        align-items: center;
        font-size: var(--text-xs);
        padding: 5px 0;
        border-bottom: 1px solid var(--border);
      }
      .cooldown-row:last-child {
        border-bottom: none;
      }
      .cool-symbol {
        font-weight: var(--font-semibold);
        color: var(--text-primary);
      }
      .cool-tf {
        color: var(--text-tertiary);
        font-weight: var(--font-medium);
      }
      .cool-placed {
        white-space: nowrap;
      }
      .cool-countdown {
        font-variant-numeric: tabular-nums;
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: rgba(175, 82, 222, 0.12);
        color: #8944b8;
        font-weight: var(--font-semibold);
      }
      .cool-countdown.imminent {
        background: rgba(52, 199, 89, 0.18);
        color: #15803d;
      }
      .watch-list {
        list-style: none;
        margin: 0 0 var(--space-3);
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      /* ── Waiting scoreboard ─────────────────────────────────────────── */
      .score-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-xs);
        margin: 0 0 var(--space-2);
      }
      .score-table th {
        text-align: left;
        font-weight: var(--font-medium, 500);
        color: var(--text-tertiary);
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .score-table td {
        padding: 4px 6px;
        border-bottom: 1px solid var(--border);
      }
      .score-table .num {
        text-align: right;
      }
      .score-table .pos {
        color: var(--profit);
      }
      .score-table .neg {
        color: var(--loss);
      }
      .score-table tr.total td {
        font-weight: var(--font-medium, 500);
        border-bottom: none;
      }
      .stand-aside-line {
        margin: var(--space-2) 0 var(--space-3);
        line-height: 1.5;
      }
      /* Wide tables scroll inside the card rather than widening the page on a phone. */
      .score-wrap {
        max-width: 100%;
        overflow-x: auto;
      }
      .watch-row {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-xs);
        padding: 5px 0;
        border-bottom: 1px solid var(--border);
      }
      .watch-row:last-child {
        border-bottom: none;
      }
      .watch-intent {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--text-secondary);
      }
      .dir-chip {
        flex: none;
        font-size: 10px;
        font-weight: var(--font-semibold);
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .dir-chip.buy {
        background: rgba(52, 199, 89, 0.16);
        color: #15803d;
      }
      .dir-chip.sell {
        background: rgba(255, 59, 48, 0.14);
        color: var(--loss);
      }
      .depth-badge {
        flex: none;
        font-size: 10px;
        font-weight: var(--font-semibold);
        padding: 2px 7px;
        border-radius: var(--radius-full);
        background: rgba(175, 82, 222, 0.14);
        color: #8944b8;
        cursor: help;
      }
      .watch-row .cool-countdown {
        flex: none;
      }
      .excluded-list {
        list-style: none;
        margin: 0 0 var(--space-3);
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .excluded-row {
        display: grid;
        grid-template-columns: minmax(100px, 1fr) auto;
        gap: var(--space-3);
        align-items: center;
        font-size: var(--text-xs);
        padding: 5px 0;
        border-bottom: 1px solid var(--border);
      }
      .excluded-row:last-child {
        border-bottom: none;
      }
      .excluded-reason {
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: rgba(142, 142, 147, 0.18);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
      }
      .excluded-reason.no-coverage {
        background: rgba(255, 149, 0, 0.18);
        color: #b45309;
      }
      .excluded-reason.open-position {
        background: rgba(52, 199, 89, 0.18);
        color: #15803d;
      }
      .excluded-reason.pending {
        background: rgba(0, 113, 227, 0.14);
        color: #0071e3;
      }
      .chip {
        font-size: 10.5px;
        padding: 2px 7px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        margin-left: auto;
      }
      .chip.ok {
        background: rgba(52, 199, 89, 0.16);
        color: var(--profit);
        margin-left: auto;
      }
      /* Always-visible scroll region: the last run was being cut in half by a
         max-height with no visible affordance. */
      .hist-scroll {
        max-height: 360px;
        overflow: auto;
        scrollbar-gutter: stable;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
      }
      .hist-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-xs);
      }
      .hist-table th,
      .hist-table td {
        padding: 7px var(--space-3);
        text-align: left;
        border-bottom: 1px solid var(--border);
        white-space: nowrap;
      }
      .hist-table th {
        position: sticky;
        top: 0;
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        z-index: 1;
      }
      .hist-table th.num,
      .hist-table td.num {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }
      .hist-table tbody tr:hover {
        background: var(--bg-tertiary);
      }
      .oc {
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .oc-SignalCreated {
        background: rgba(52, 199, 89, 0.16);
        color: var(--profit);
      }
      .oc-GateRejected {
        background: rgba(255, 59, 48, 0.14);
        color: var(--loss);
      }
      .oc-Skipped {
        background: rgba(255, 149, 0, 0.14);
        color: #b25e00;
      }
      /* Patient hunter armed a watch instead of trading — violet "watching". */
      .oc-MonitorArmed {
        background: rgba(175, 82, 222, 0.16);
        color: #8944b8;
      }
      /* Pair skipped because a hunter watch is already armed — muted/neutral. */
      .oc-Waiting {
        background: rgba(142, 142, 147, 0.14);
        color: var(--text-tertiary);
      }
      .small-badge {
        font-size: 10px;
        padding: 2px 7px;
      }
    `,
  ],
})
export class SpotSweepPageComponent implements OnDestroy {
  private readonly svc = inject(SpotSweepService);
  private readonly auth = inject(AuthService);
  /** Every write here (config PUT, exposure + cap knobs) needs platform.engine.manage on the engine. */
  readonly canManage = computed(() => this.auth.hasPermission(Permission.PlatformEngineManage));
  readonly readOnlyReason =
    'Read-only — changing the sweep needs the platform.engine.manage permission.';
  private readonly currencyPairs = inject(CurrencyPairsService);

  readonly timeframes = ['M5', 'M15', 'M30', 'H1', 'H4', 'D1'];
  readonly barPositions: SweepBarPosition[] = ['closed', 'mid_25', 'mid_50', 'mid_75'];

  readonly config = signal<SpotSweepConfig | null>(null);

  /** When the sweep last produced anything, from its own history (newest first). */
  readonly sweepOffDetail = computed(() => {
    const h = this.history();
    const last = h && h.length ? h[0] : null;
    if (!last) return 'The sweep has no recorded runs yet.';
    const days = Math.floor((Date.now() - new Date(last.at).getTime()) / 86_400_000);
    const signals = (h ?? []).filter((r) => r.signalId != null).length;
    const orders = (h ?? []).filter((r) => r.orderId != null).length;
    return `Its last run analysed ${last.symbol} on ${new Date(last.at).toUTCString().slice(5, 22)} UTC (${days} day(s) ago); of the ${h!.length} most recent runs below, ${signals} created a signal and ${orders} reached an order. The configuration is kept, so turning it back on resumes with these settings.`;
  });

  readonly sweepRequirements = computed<FeatureRequirement[]>(() => {
    const cfg = this.config();
    const st = this.status();
    return [
      {
        label: 'SpotSweep:Enabled',
        ok: cfg ? cfg.enabled : null,
        detail: cfg?.enabled ? 'on' : 'off — the operator keeps the sweep off',
      },
      {
        label: 'Pairs selected',
        ok: cfg ? cfg.pairs.length > 0 : null,
        detail: cfg
          ? `${cfg.pairs.length} pair(s): ${cfg.pairs
              .slice(0, 6)
              .map((p) => `${p.symbol} ${p.timeframe}`)
              .join(', ')}`
          : null,
      },
      {
        label: 'Kill switch clear',
        ok: st ? !st.killSwitchActive : null,
        detail: st?.killSwitchActive ? 'kill switch active — the sweep would stay halted' : 'clear',
        route: '/kill-switches',
      },
      {
        label: 'Worker reporting',
        ok: st ? !st.statusStale : null,
        detail: st?.reportedByRole
          ? `the ${st.reportedByRole} process reports status`
          : 'no status report yet',
      },
    ];
  });
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** Non-error outcome banner — e.g. "queued for cooling-off" governance verdicts. */
  readonly notice = signal<string | null>(null);
  readonly dirty = signal(false);

  /** Active currency-pair symbols from the catalogue (the checkbox list). */
  readonly availableSymbols = signal<string[]>([]);
  readonly pairsLoading = signal(true);
  /** The single timeframe applied to every swept pair. */
  readonly sweepTimeframe = signal('H1');

  // Rolling activity feed, fed from the polled status' lastResult.
  readonly feed = signal<SweepLastResult[]>([]);
  private lastSeenSignalId: number | null = null;

  // Sweep progress is pushed (`spotSweepProgress`), so the interval here is a
  // safety net for a missed push or a reconnect gap — not the mechanism.
  private readonly statusResource = createPolledResource(() => this.svc.getStatus(), {
    intervalMs: 60_000,
    refreshOn: ['spotSweepProgress'],
  });
  readonly status = this.statusResource.value;

  private readonly historyResource = createPolledResource(() => this.svc.getHistory(20), {
    intervalMs: 120_000,
    refreshOn: ['spotSweepProgress', 'tradeSignalCreated'],
  });
  readonly history = this.historyResource.value;

  /**
   * What waiting cost or saved. Graded server-side once each plan's window has closed (every 15
   * minutes), so a slow poll is enough — a sweep push only means a new plan exists, not a grade.
   * Scoped to the sweep's symbol when it runs exactly one, so an operator's stand-asides on other
   * pairs do not dilute the sweep's own record.
   */
  private readonly scoreboardResource = createPolledResource(
    () => this.svc.getScoreboard(this.scoreboardSymbol(), 7),
    { intervalMs: 300_000 },
  );
  readonly scoreboard = this.scoreboardResource.value;

  private scoreboardSymbol(): string | null {
    const symbols = new Set((this.config()?.pairs ?? []).map((p) => p.symbol.toUpperCase()));
    return symbols.size === 1 ? [...symbols][0] : null;
  }

  /** Plain words for a fate, in the order the table reads. */
  fateLabel(fate: string): string {
    switch (fate) {
      case 'FiredTaken':
        return 'Fired · traded';
      case 'FiredDeclined':
        return 'Fired · declined';
      case 'Superseded':
        return 'Superseded';
      case 'Expired':
        return 'Expired unfired';
      case 'Invalidated':
        return 'Invalidated';
      case 'Cancelled':
        return 'Cancelled';
      default:
        return fate;
    }
  }

  /**
   * Wall-clock signal that ticks every second. Drives the cooldown countdown
   * — the status poll only fires every 5s, which would make the countdown
   * jump in 5-second chunks. A separate 1Hz tick keeps the display smooth.
   */
  private readonly now = signal(Date.now());
  private readonly nowTimer = setInterval(() => this.now.set(Date.now()), 1000);

  /**
   * Seconds remaining until the next sweep tick. Null when the worker is
   * actively analysing (no countdown applies) or the engine hasn't reported
   * a `nextRunAt` yet (older engine build). Clamped at 0 — a tick is
   * imminent past zero, and a negative value would just be visual noise.
   */
  readonly cooldownRemainingSec = computed<number | null>(() => {
    const target = this.status()?.nextRunAt;
    if (!target) return null;
    const remainingMs = new Date(target).getTime() - this.now();
    if (!Number.isFinite(remainingMs)) return null;
    return Math.max(0, Math.round(remainingMs / 1000));
  });

  /**
   * Seconds until the next selected trading session opens, computed against
   * the configured `activeSessions` list. Null when:
   *   - No sessions are selected (sweep is always-on; no opening to wait for).
   *   - Or the current time IS already inside one of the selected sessions
   *     (the loop is allowed to run; no waiting state to surface).
   * Otherwise returns the seconds until the soonest selected-session start
   * time after `now`. Wrap-around sessions (Sydney 22:00) are handled by
   * shifting the candidate start to tomorrow if today's start has passed.
   */
  readonly sessionOpenInSec = computed<number | null>(() => {
    const cfg = this.config();
    const selected = cfg?.activeSessions ?? [];
    if (selected.length === 0) return null;

    const nowMs = this.now();
    const nowDate = new Date(nowMs);
    const nowHour = nowDate.getUTCHours();

    // Are we already inside any selected session? If so, no countdown needed.
    const insideAny = selected.some((name) => {
      const def = this.allSessions.find((s) => s.name === name);
      if (!def) return false;
      // Same UTC-hour inclusion rule the engine uses: [start, end). Wrap
      // means the window crosses midnight (start > end).
      return def.startHour <= def.endHour
        ? nowHour >= def.startHour && nowHour < def.endHour
        : nowHour >= def.startHour || nowHour < def.endHour;
    });
    if (insideAny) return null;

    // Pick the earliest next-open time across selected sessions. For each
    // session whose start hour hasn't passed today, use today's start; else
    // use tomorrow's. Minimum delta wins.
    let bestDeltaMs = Number.POSITIVE_INFINITY;
    for (const name of selected) {
      const def = this.allSessions.find((s) => s.name === name);
      if (!def) continue;
      const candidate = new Date(nowDate);
      candidate.setUTCHours(def.startHour, 0, 0, 0);
      if (candidate.getTime() <= nowMs) {
        candidate.setUTCDate(candidate.getUTCDate() + 1);
      }
      const delta = candidate.getTime() - nowMs;
      if (delta < bestDeltaMs) bestDeltaMs = delta;
    }
    if (!Number.isFinite(bestDeltaMs)) return null;
    return Math.max(0, Math.round(bestDeltaMs / 1000));
  });

  /**
   * Pairs the worker skipped this tick because they failed the eligibility
   * check. Grouped by reason in the rendered panel so the operator can see
   * which exposure type is blocking each pair. Sorted by reason then symbol
   * for stable read order.
   */
  readonly excludedPairs = computed(() => {
    const list = this.status()?.excludedPairs ?? [];
    return [...list].sort((a, b) => {
      const r = a.reason.localeCompare(b.reason);
      return r !== 0 ? r : a.symbol.localeCompare(b.symbol);
    });
  });

  /**
   * Live list of pairs in Hold cooldown, sorted with the soonest-expiring
   * first so the operator can see which pair is about to come back online.
   * Re-evaluates on the 1Hz `now` tick so expired entries drop out client-
   * side immediately — no waiting for the next 5s status poll.
   */
  readonly holdCooldowns = computed(() => {
    const list = this.status()?.holdCooldowns ?? [];
    const nowMs = this.now();
    return list
      .filter((c) => new Date(c.expiresAtUtc).getTime() > nowMs)
      .sort((a, b) => new Date(a.expiresAtUtc).getTime() - new Date(b.expiresAtUtc).getTime());
  });

  /**
   * Active patient-hunter watches (armed monitors), soonest-expiring first.
   * Re-evaluates on the 1Hz `now` tick so expired watches drop out client-
   * side immediately, matching the Hold-cooldown list behaviour.
   */
  readonly armedMonitors = computed(() => {
    const list = this.status()?.hunterMonitors ?? [];
    const nowMs = this.now();
    return list
      .filter((m) => new Date(m.expiresAtUtc).getTime() > nowMs)
      .sort((a, b) => new Date(a.expiresAtUtc).getTime() - new Date(b.expiresAtUtc).getTime());
  });

  /**
   * Whether the hunter counters (Armed / Fired / Invalidated) render in the
   * today strip: always when the mode is on, and also when any counter is
   * non-zero (the mode was on earlier today) so activity is never hidden.
   */
  readonly showHunterCounters = computed(() => {
    const t = this.status()?.today;
    if (!t) return false;
    return (
      (this.config()?.hunterEnabled ?? false) ||
      (t.monitorsArmed ?? 0) > 0 ||
      (t.monitorsFired ?? 0) > 0 ||
      (t.monitorsInvalidated ?? 0) > 0
    );
  });

  /** Seconds remaining on a single Hold cooldown row. */
  cooldownExpirySec(c: { expiresAtUtc: string }): number | null {
    const remainingMs = new Date(c.expiresAtUtc).getTime() - this.now();
    if (!Number.isFinite(remainingMs)) return null;
    return Math.max(0, Math.round(remainingMs / 1000));
  }

  /** "Hh:mm:ss" / "m:ss" / "Ns" — used when the wait is potentially long. */
  formatLongCountdown(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m.toString().padStart(2, '0')}m`;
    if (m > 0) return `${m}:${s.toString().padStart(2, '0')}`;
    return `${s}s`;
  }

  constructor() {
    this.load();
    this.loadCurrencyPairs();
    // Append fresh sweep results to the activity feed as status polls arrive.
    effect(() => {
      const r = this.status()?.lastResult;
      if (r && r.signalId !== null && r.signalId !== this.lastSeenSignalId) {
        this.lastSeenSignalId = r.signalId;
        this.feed.update((f) => [r, ...f].slice(0, 15));
      }
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.nowTimer);
  }

  /** "mm:ss" for the countdown display — drops the leading "00:" when < 1m. */
  formatCountdown(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m === 0) return `${s}s`;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  /** The config as the engine last returned it — what Start/Stop flips. */
  private persistedConfig: SpotSweepConfig | null = null;

  private load(): void {
    this.loading.set(true);
    this.svc.getConfig().subscribe({
      next: (cfg) => {
        // Normalise blackout fields for configs saved before the feature
        // existed so the inputs always have concrete values.
        const normalised = normaliseSweepConfig(cfg);
        this.persistedConfig = normalised;
        this.config.set(normalised);
        // Seed the timeframe selector from existing pairs (uniform timeframe).
        if (cfg.pairs.length > 0) this.sweepTimeframe.set(cfg.pairs[0].timeframe);
        this.dirty.set(false);
        this.loading.set(false);
        // The scoreboard is scoped by the sweep's pairs, which are only known now.
        this.scoreboardResource.refresh();
      },
      error: () => {
        this.error.set('Could not load sweep configuration.');
        this.loading.set(false);
      },
    });
  }

  /** Loads the active currency-pair symbols that populate the checkbox list. */
  private loadCurrencyPairs(): void {
    this.pairsLoading.set(true);
    this.currencyPairs.list({ currentPage: 1, itemCountPerPage: 500, filter: null }).subscribe({
      next: (res) => {
        const symbols = (res?.data?.data ?? [])
          .filter((p) => p.isActive && p.symbol)
          .map((p) => p.symbol!.toUpperCase())
          .filter((s, i, arr) => arr.indexOf(s) === i)
          .sort();
        this.availableSymbols.set(symbols);
        this.pairsLoading.set(false);
      },
      error: () => this.pairsLoading.set(false),
    });
  }

  patch(partial: Partial<SpotSweepConfig>): void {
    const cur = this.config();
    if (!cur) return;
    this.config.set({ ...cur, ...partial });
    this.dirty.set(true);
  }

  /**
   * Catalogue rendered by the session checkbox list. Window strings are
   * descriptive only — the actual gate is enforced server-side in
   * <c>SpotSweepWorker</c>. Order matches the chart UI's session bar so the
   * operator's mental model is consistent across pages.
   * `startHour` / `endHour` (UTC, integer hours) are used client-side to
   * compute the "session opens in …" countdown when the loop is parked
   * outside selected sessions.
   */
  readonly allSessions: {
    name: SweepSession;
    label: string;
    window: string;
    startHour: number;
    endHour: number;
  }[] = [
    { name: 'Sydney', label: 'Sydney', window: '22:00 → 07:00', startHour: 22, endHour: 7 },
    { name: 'Tokyo', label: 'Tokyo', window: '00:00 → 09:00', startHour: 0, endHour: 9 },
    { name: 'London', label: 'London', window: '08:00 → 17:00', startHour: 8, endHour: 17 },
    { name: 'NewYork', label: 'New York', window: '13:00 → 22:00', startHour: 13, endHour: 22 },
  ];

  /** Timezone choices for the daily blackout window (IANA ids the engine resolves). */
  readonly blackoutTimezones: { id: string; label: string }[] = [
    { id: 'Africa/Lagos', label: 'WAT — Africa/Lagos (UTC+1)' },
    { id: 'UTC', label: 'UTC' },
    { id: 'Europe/London', label: 'Europe/London' },
    { id: 'America/New_York', label: 'America/New_York' },
    { id: 'Asia/Tokyo', label: 'Asia/Tokyo' },
    { id: 'Australia/Sydney', label: 'Australia/Sydney' },
  ];

  // ── Daily blackout: the operator sets start + EXACT duration; the end
  // time the engine persists is derived (start + duration, mod 24h). The
  // duration is clamped to [5 min, 23h55m] so a zero/24h window — which the
  // engine would read as an always-on blackout — cannot be produced from
  // the UI.
  private static hhmmToMinutes(v: string | undefined): number {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v ?? '');
    return m ? ((+m[1] % 24) * 60 + (+m[2] % 60)) % 1440 : 0;
  }

  private static minutesToHHmm(total: number): string {
    const t = ((total % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }

  /** Exact blackout duration in minutes, derived from start/end (wraps midnight). */
  blackoutDurationTotalMin(): number {
    const c = this.config();
    if (!c) return 120;
    const d =
      (SpotSweepPageComponent.hhmmToMinutes(c.blackoutEnd) -
        SpotSweepPageComponent.hhmmToMinutes(c.blackoutStart) +
        1440) %
      1440;
    return d === 0 ? 120 : d;
  }

  blackoutDurationHours(): number {
    return Math.floor(this.blackoutDurationTotalMin() / 60);
  }

  blackoutDurationMinutesPart(): number {
    return this.blackoutDurationTotalMin() % 60;
  }

  /** Move the start; the configured DURATION is preserved and the end re-derived. */
  setBlackoutStart(raw: string): void {
    const start = /^(\d{1,2}):(\d{2})$/.test(raw) ? raw : '22:00';
    const dur = this.blackoutDurationTotalMin();
    this.patch({
      blackoutStart: start,
      blackoutEnd: SpotSweepPageComponent.minutesToHHmm(
        SpotSweepPageComponent.hhmmToMinutes(start) + dur,
      ),
    });
  }

  /** Set the exact duration (either field may change); the end is re-derived from start. */
  setBlackoutDuration(hoursRaw: string | null, minutesRaw: string | null): void {
    const c = this.config();
    if (!c) return;
    const hours = hoursRaw === null ? this.blackoutDurationHours() : Math.trunc(+hoursRaw) || 0;
    const mins =
      minutesRaw === null ? this.blackoutDurationMinutesPart() : Math.trunc(+minutesRaw) || 0;
    const total = Math.min(Math.max(hours * 60 + mins, 5), 1435);
    this.patch({
      blackoutEnd: SpotSweepPageComponent.minutesToHHmm(
        SpotSweepPageComponent.hhmmToMinutes(c.blackoutStart) + total,
      ),
    });
  }

  // ── Weekly blackout: (day, time) → (day, time) in the chosen timezone,
  // evaluated server-side on a minute-of-week line. The UI keeps all four
  // fields free-form — a window whose end precedes its start simply wraps the
  // week — and only flags the one degenerate case the engine fails open on
  // (start == end, which would read as a permanent 7-day halt).
  readonly allWeekDays: WeekDay[] = ALL_WEEK_DAYS;

  private static minuteOfWeek(day: WeekDay | undefined, hhmm: string | undefined): number {
    const dayIdx = Math.max(0, ALL_WEEK_DAYS.indexOf((day ?? 'Sunday') as WeekDay));
    return dayIdx * 1440 + SpotSweepPageComponent.hhmmToMinutes(hhmm);
  }

  setWeeklyDay(edge: 'start' | 'end', raw: string): void {
    const day = (ALL_WEEK_DAYS as string[]).includes(raw) ? (raw as WeekDay) : 'Friday';
    this.patch(edge === 'start' ? { weeklyBlackoutStartDay: day } : { weeklyBlackoutEndDay: day });
  }

  setWeeklyTime(edge: 'start' | 'end', raw: string): void {
    const t = /^(\d{1,2}):(\d{2})$/.test(raw)
      ? SpotSweepPageComponent.minutesToHHmm(SpotSweepPageComponent.hhmmToMinutes(raw))
      : '22:00';
    this.patch(edge === 'start' ? { weeklyBlackoutStartTime: t } : { weeklyBlackoutEndTime: t });
  }

  /** True for the degenerate zero-span window the engine refuses to apply. */
  weeklyBlackoutInvalid(): boolean {
    const c = this.config();
    if (!c) return false;
    return (
      SpotSweepPageComponent.minuteOfWeek(c.weeklyBlackoutStartDay, c.weeklyBlackoutStartTime) ===
      SpotSweepPageComponent.minuteOfWeek(c.weeklyBlackoutEndDay, c.weeklyBlackoutEndTime)
    );
  }

  /** "2d 0h" — the halt length, wrapping the week boundary the way the engine does. */
  weeklyBlackoutDurationLabel(): string {
    const c = this.config();
    if (!c) return '';
    const start = SpotSweepPageComponent.minuteOfWeek(
      c.weeklyBlackoutStartDay,
      c.weeklyBlackoutStartTime,
    );
    const end = SpotSweepPageComponent.minuteOfWeek(
      c.weeklyBlackoutEndDay,
      c.weeklyBlackoutEndTime,
    );
    const total = (end - start + 10080) % 10080 || 10080;
    const d = Math.floor(total / 1440);
    const h = Math.floor((total % 1440) / 60);
    const m = total % 60;
    const parts: string[] = [];
    if (d) parts.push(`${d}d`);
    if (h) parts.push(`${h}h`);
    if (m || parts.length === 0) parts.push(`${m}m`);
    return parts.join(' ');
  }

  isSessionSelected(name: SweepSession): boolean {
    return this.config()?.activeSessions?.includes(name) ?? false;
  }

  toggleSession(name: SweepSession): void {
    const cur = this.config();
    if (!cur) return;
    const list = cur.activeSessions ?? [];
    this.patch({
      activeSessions: list.includes(name)
        ? (list.filter((s) => s !== name) as SweepSession[])
        : ([...list, name] as SweepSession[]),
    });
  }

  isPairSelected(symbol: string): boolean {
    return this.config()?.pairs.some((p) => p.symbol === symbol) ?? false;
  }

  /** Check → add the symbol at the current timeframe; uncheck → remove it. */
  togglePair(symbol: string): void {
    const cur = this.config();
    if (!cur) return;
    if (cur.pairs.some((p) => p.symbol === symbol)) {
      this.patch({ pairs: cur.pairs.filter((p) => p.symbol !== symbol) });
    } else {
      this.patch({ pairs: [...cur.pairs, { symbol, timeframe: this.sweepTimeframe() }] });
    }
  }

  isPairHunter(symbol: string): boolean {
    return this.config()?.pairs.some((p) => p.symbol === symbol && p.hunter === true) ?? false;
  }

  /** Flip a selected pair's patient-hunter opt-in (needs hunterEnabled too). */
  togglePairHunter(symbol: string): void {
    const cur = this.config();
    if (!cur) return;
    this.patch({
      pairs: cur.pairs.map((p) => (p.symbol === symbol ? { ...p, hunter: !p.hunter } : p)),
    });
  }

  allPairsSelected(): boolean {
    const syms = this.availableSymbols();
    return syms.length > 0 && syms.every((s) => this.isPairSelected(s));
  }

  toggleAllPairs(): void {
    const cur = this.config();
    if (!cur) return;
    const tf = this.sweepTimeframe();
    this.patch({
      pairs: this.allPairsSelected()
        ? []
        : this.availableSymbols().map((symbol) => ({ symbol, timeframe: tf })),
    });
  }

  /** Single sweep timeframe — applied to every selected pair. */
  setSweepTimeframe(tf: string): void {
    this.sweepTimeframe.set(tf);
    const cur = this.config();
    if (!cur || cur.pairs.length === 0) return;
    this.patch({ pairs: cur.pairs.map((p) => ({ ...p, timeframe: tf })) });
  }

  save(): void {
    const cfg = this.config();
    if (!cfg) return;
    this.saveInternal(cfg, 'Failed to save configuration.');
  }

  /** The Start/Stop confirm is open. */
  readonly confirmToggle = signal(false);

  /** Start/stop applies immediately (persisted), unlike the rest of the form — after a confirm. */
  toggleEnabled(): void {
    if (this.config()) this.confirmToggle.set(true);
  }

  /**
   * Flips `enabled` on the PERSISTED config. It used to send the whole form, so pressing Start
   * also saved every unsaved (possibly half-typed) edit in the draft below — and then threw the
   * draft away. Pending edits now stay pending, with the new enabled state folded in.
   *
   * The PUT is a full replace, so the config it carries is read FRESH from the engine right
   * before the toggle: flipping the copy read at page load reverted every change another
   * operator (or the risk-governance queue) had made since. The target state is what the
   * operator saw on the button; if the engine is already there nothing is written.
   */
  applyToggle(): void {
    const shown = this.persistedConfig ?? this.config();
    if (!shown) return;
    const target = !shown.enabled;
    this.saving.set(true);
    this.error.set(null);
    this.svc.getConfig().subscribe({
      next: (cfg) => {
        const fresh = normaliseSweepConfig(cfg);
        if (fresh.enabled === target) {
          this.adoptPersisted(fresh);
          this.confirmToggle.set(false);
          this.saving.set(false);
          this.notice.set(
            `The sweep is already ${target ? 'running' : 'stopped'} — nothing was changed.`,
          );
          this.statusResource.refresh();
          return;
        }
        this.saveInternal({ ...fresh, enabled: target }, 'Failed to toggle sweep.', true);
      },
      error: (err: unknown) => {
        const message = err instanceof Error && err.message ? err.message : null;
        this.error.set(
          `Could not read the current sweep configuration, so nothing was changed${message ? `: ${message}` : '.'}`,
        );
        this.confirmToggle.set(false);
        this.saving.set(false);
      },
    });
  }

  /**
   * Take `cfg` as the engine's persisted state. A dirty draft keeps its edits (with the persisted
   * enabled flag folded in); a clean form shows the persisted config.
   */
  private adoptPersisted(cfg: SpotSweepConfig): void {
    this.persistedConfig = cfg;
    const draft = this.config();
    if (this.dirty() && draft) {
      this.config.set({ ...draft, enabled: cfg.enabled });
    } else {
      this.config.set(cfg);
      this.dirty.set(false);
    }
  }

  private saveInternal(cfg: SpotSweepConfig, errorFallback: string, keepDraft = false): void {
    this.saving.set(true);
    this.error.set(null);
    this.notice.set(null);
    this.svc.saveConfig(cfg).subscribe({
      next: (result) => {
        // result.config is PERSISTED state — the engine echoes back what
        // the worker will actually run with, with any verdict in result.message.
        this.persistedConfig = result.config;
        const draft = this.config();
        if (keepDraft && this.dirty() && draft) {
          this.config.set({ ...draft, enabled: result.config.enabled });
        } else {
          this.config.set(result.config);
          this.dirty.set(false);
        }
        this.confirmToggle.set(false);
        this.saving.set(false);
        if (result.message && result.message.toLowerCase().includes('cooling-off')) {
          this.notice.set(result.message);
        }
        this.statusResource.refresh();
        this.historyResource.refresh();
      },
      error: (err: unknown) => {
        // Surface the engine's governance message verbatim — the common
        // case is "risk-loosening change requires a Reason", which the
        // operator can act on. A generic wrapper here is what made cap
        // changes appear to silently revert.
        const message = err instanceof Error && err.message ? err.message : null;
        this.error.set(message ?? errorFallback);
        this.confirmToggle.set(false);
        this.saving.set(false);
        // The draft is kept (form stays dirty) so the operator can add the
        // missing reason and retry without re-entering their changes.
        // A refusal can still have WRITTEN some fields ("Configuration partially saved —
        // N field(s) refused"); the engine echoes what is persisted in the refusal's data.
        // Adopt that (or re-read it) so Start/Stop and the "saved" baseline never act on a
        // config that is no longer the engine's.
        this.resyncPersistedAfterError(err);
      },
    });
  }

  /**
   * After a failed save, take the engine's persisted state as the baseline. A dirty draft keeps
   * the operator's edits (enabled is only changed by Start/Stop, so it follows the engine).
   */
  private resyncPersistedAfterError(err: unknown): void {
    const echoed = err instanceof ApiError ? (err.response?.data as SpotSweepConfig | null) : null;
    const apply = (cfg: SpotSweepConfig) => {
      this.adoptPersisted(normaliseSweepConfig({ ...DEFAULT_SWEEP_CONFIG, ...cfg }));
      this.statusResource.refresh();
    };
    if (echoed && Array.isArray(echoed.pairs)) {
      apply(echoed);
      return;
    }
    this.svc.getConfig().subscribe({ next: apply, error: () => undefined });
  }

  clampInt(v: string, min: number, max: number): number {
    const n = Math.round(Number(v));
    if (Number.isNaN(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  /**
   * The watch refresh age. 0 means never and is kept as 0; anything else is floored at 30 minutes,
   * mirroring the engine — a shorter refresh re-analyses faster than the sweep ticks and reproduces
   * the hourly churn the setting exists to stop.
   */
  refreshMinutes(v: string): number {
    const n = Math.round(Number(v));
    if (Number.isNaN(n) || n <= 0) return 0;
    return Math.min(10080, Math.max(30, n));
  }

  /**
   * Parse a raw integer from a number input without clamping. Used in
   * `(input)` handlers for fields whose `clampInt(..., min, max)` would
   * otherwise snap a mid-type value to `min` on every keystroke (typing
   * "120" with min=60 would otherwise progress 60 → 602 → 6020 instead
   * of 1 → 12 → 120). The committed value still goes through
   * {@link clampInt} on the `(change)` event so the saved config never
   * carries an out-of-range number.
   *
   * Returns 0 for empty/non-numeric input so the live helper line
   * renders a sensible "0 s" instead of NaN.
   */
  parseRawInt(v: string): number {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  /**
   * Render a seconds count as a compact human-readable duration like
   * "1 h 30 min" or "45 min". Used under the Signal-expiration input so
   * the operator sees what 3600 s actually means without doing the
   * arithmetic. Anything below a minute reads as raw seconds; anything
   * 60 s or above rounds to whole minutes (no need for second-level
   * precision on signal lifetime).
   */
  formatDuration(totalSeconds: number): string {
    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '0 s';
    if (totalSeconds < 60) return `${Math.round(totalSeconds)} s`;
    const totalMin = Math.round(totalSeconds / 60);
    const hours = Math.floor(totalMin / 60);
    const min = totalMin % 60;
    if (hours === 0) return `${min} min`;
    if (min === 0) return `${hours} h`;
    return `${hours} h ${min} min`;
  }
}

/**
 * Fill fields a config saved before a feature existed lacks, so every input has a concrete value.
 * Applied to every config read (page load, the fresh read before Start/Stop, a refused save's echo).
 */
export function normaliseSweepConfig(cfg: SpotSweepConfig): SpotSweepConfig {
  return {
    ...cfg,
    blackoutEnabled: cfg.blackoutEnabled ?? false,
    blackoutStart: cfg.blackoutStart || '22:00',
    blackoutEnd: cfg.blackoutEnd || '00:00',
    blackoutTimezone: cfg.blackoutTimezone || 'Africa/Lagos',
    // Weekly blackout fields for configs saved before the feature existed.
    weeklyBlackoutEnabled: cfg.weeklyBlackoutEnabled ?? false,
    weeklyBlackoutStartDay: cfg.weeklyBlackoutStartDay || 'Friday',
    weeklyBlackoutStartTime: cfg.weeklyBlackoutStartTime || '22:00',
    weeklyBlackoutEndDay: cfg.weeklyBlackoutEndDay || 'Sunday',
    weeklyBlackoutEndTime: cfg.weeklyBlackoutEndTime || '22:00',
    weeklyBlackoutTimezone: cfg.weeklyBlackoutTimezone || 'Africa/Lagos',
    // Patient-hunter fields for configs saved before the feature existed.
    hunterEnabled: cfg.hunterEnabled ?? false,
    hunterMaxActiveMonitors: cfg.hunterMaxActiveMonitors ?? 20,
    hunterMaxActiveMonitorsPerSymbol: cfg.hunterMaxActiveMonitorsPerSymbol ?? 2,
    hunterMaxRearmDepth: cfg.hunterMaxRearmDepth ?? 1,
    hunterSkipWhileArmed: cfg.hunterSkipWhileArmed ?? true,
    hunterMaxExpiryHours: cfg.hunterMaxExpiryHours ?? 72,
    hunterRefreshAfterMinutes: cfg.hunterRefreshAfterMinutes ?? 240,
  };
}
