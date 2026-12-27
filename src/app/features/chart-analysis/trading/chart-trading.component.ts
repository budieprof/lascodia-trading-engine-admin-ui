import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import type { OrderDto } from '@core/api/api.types';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { NotificationService } from '@core/notifications/notification.service';

import type { ChartHostComponent } from '../chart/chart-host.component';
import type { ChartPosition, LiveQuote } from '../overlays/trade-layer';
import { ManualTradingService, ocoNotSettled } from './manual-trading.service';
import type {
  ManualTradePreview,
  ManualTradeResult,
  OcoGroup,
  OrderEntryMovePreview,
  PositionChangePreview,
} from './manual-trading.types';
import { ocoLines, ocoOrderIndex } from './oco-lines';
import { OrderTicketComponent } from './order-ticket.component';
import { VenueOrderTicketComponent } from './venue-order-ticket.component';
import { VenueTicketBus, type VenueTicketRequest } from './venue-ticket-bus.service';
import { venueInstrumentFor } from '@features/venues/venues.logic';
import {
  actionableLines,
  dragSideProblem,
  livePending,
  movedOrderLevels,
  newCorrelationId,
  pendingLines,
  type PendingChange,
  type PendingKind,
} from './position-lines';
import {
  DEFAULT_TICKET,
  moveTicketLine,
  ticketEntryNow,
  ticketLines,
  type TicketPrefill,
  type TicketState,
} from './ticket-model';
import type { TradeLine } from './trade-lines';
import {
  formatFactsDistance,
  formatFactsQuantity,
  quantityWord,
  snapQuantityDown,
  type InstrumentFacts,
} from '../datafeed/instrument-facts';
import { ChartPendingService } from './chart-pending.service';
import { TradeLinesPrimitive, type TradeLineMove } from './trade-lines-primitive';
import {
  LIVE_ORDER_EDITING_FLAG,
  PENDING_POLL_MS,
  PREVIEW_MAX_AGE_MS,
  basisPrice,
  commandVerdict,
  editProblems,
  editSpec,
  editStateText,
  holdReleased,
  newlyTimedOut,
  resolveEditAccount,
  snapEntryLevels,
  entryMoveRisk,
  orderKey,
  orderLevelRisk,
  positionKey,
  positionRisk,
  closeOutcomeFromAck,
  unknownFailure,
  definiteRefusal,
  demoOnlyProblem,
  allowedEditAccounts,
  allowedRealAccounts,
  isRealAccount,
  oldQuoteProblem,
  accountText,
  type EditAccount,
  MULTIPLE_TARGETS_UNAVAILABLE,
  scopeKey,
  snapToTick,
  staleReason,
  visibleRecords,
  type EditBasis,
  type EditKind,
  type EditRecord,
  type EditState,
  type RiskRow,
} from './live-order-edit';

/** Review 2 L4: a close the engine priced without a live quote. */
const NO_CLOSE_PRICE_TEXT =
  "The engine's check has no live price for this close, so it cannot be sent. Check again once the price is live.";
/** P1-E: how long typing in the proposed level must pause before the check runs again. */
const LEVEL_RECHECK_DEBOUNCE_MS = 350;

/** What the confirm dialog is about. */
type ChartAction =
  | {
      type: 'move';
      kind: 'stop' | 'target';
      positionId: number;
      from: number;
      to: number;
      preview: PositionChangePreview | null;
      /** Why the chart could not check the side of the market itself (an old or undated quote). */
      unchecked?: string;
    }
  | {
      type: 'orderMove';
      kind: 'orderStop' | 'orderTarget';
      order: OrderDto;
      from: number;
      to: number;
    }
  | {
      type: 'orderEntry';
      order: OrderDto;
      from: number;
      to: number;
      /** Move the stop and target by the same distance (the default: the trade keeps its shape). */
      withBrackets: boolean;
    }
  | { type: 'close'; positionId: number; lots: number; preview: PositionChangePreview | null }
  | { type: 'cancel'; order: OrderDto }
  | { type: 'ocoCancel'; group: OcoGroup };

/**
 * Trading from the chart (SP-I3 / SP-I4) in one place, so the page only places it:
 * <ul>
 *   <li>the order ticket and its brackets as draggable lines (SP-I4);</li>
 *   <li>an open position's stop and target dragged, its entry line clicked to close or partly close it, a working
 *   order's stop and target dragged, its price dragged to move the order (with its stop and target by default; EA
 *   ModifyOrderPrice) and clicked to cancel it (SP-I3) — each through a confirm dialog that
 *   shows the account, the new risk in money and R and the distance in pips and ATR from the engine's own
 *   preview, refused when the engine would refuse it (the ATR stop guard, no EA to carry it);</li>
 *   <li>a sent change stays a faded "waiting for the EA" line until the EA acknowledges it; a refusal says why and
 *   the chart snaps back to what the broker holds (the engine restores it).</li>
 * </ul>
 * The page passes the chart host, the symbol, its digits and pip, the live quote, the trade layer's rows and the
 * account scope.
 */
@Component({
  selector: 'app-chart-trading',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OrderTicketComponent, VenueOrderTicketComponent, DecimalPipe],
  template: `
    @if (open()) {
      @if (resolving()) {
        <!-- UI05: while the catalogue loads (or the symbol is looked up) neither ticket is offered: an exchange-traded
             symbol must never get the MT5 ticket for a moment. -->
        <div class="ticket-dock">
          <section class="resolving" role="status" data-testid="ticket-resolving">
            <strong>{{ symbol() }}</strong> · Resolving instrument… The ticket opens once the engine
            says whether this is an MT5 broker symbol or a venue's.
            <button type="button" class="ticket-x" (click)="open.set(false)" aria-label="Close">
              ×
            </button>
          </section>
        </div>
      } @else if (venueInstrument(); as vi) {
        <!-- Multi-asset WS7 7.5: an EXCHANGE-TRADED instrument (futures / crypto / equities) gets the venue ticket.
             Every MT5 symbol (FX and CFDs) has no venue instrument and keeps the ticket below, unchanged. -->
        <app-venue-order-ticket
          class="ticket-dock"
          [instrument]="vi"
          [quote]="quote()"
          [prefill]="venuePrefill()"
          (closed)="open.set(false)"
        />
      } @else {
        <app-order-ticket
          class="ticket-dock"
          [symbol]="symbol()"
          [precision]="precision()"
          [unitLabel]="unitLabel()"
          [quote]="quote()"
          [(state)]="ticket"
          [activePaneId]="activePaneId()"
          [replay]="replay()"
          [synthetic]="synthetic()"
          (previewChange)="ticketPreview.set($event)"
          (submitted)="onSubmitted($event)"
          (closed)="open.set(false)"
        />
      }
    }

    <dialog
      #actionDialog
      class="trade-action"
      [class.danger]="actionDanger()"
      (close)="action.set(null)"
      data-testid="trade-action-dialog"
    >
      @if (action(); as a) {
        <form method="dialog" (submit)="$event.preventDefault()">
          <header class="ta-head">
            <span class="ta-icon" aria-hidden="true">
              @if (actionDanger()) {
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                >
                  <path d="M7 7l10 10M17 7L7 17" />
                </svg>
              } @else {
                <svg
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M12 4v16M7 9l5-5 5 5M7 15l5 5 5-5" />
                </svg>
              }
            </span>
            <div class="ta-titles">
              @switch (a.type) {
                @case ('move') {
                  <h3>Move the {{ a.kind === 'stop' ? 'stop loss' : 'take profit' }}</h3>
                }
                @case ('orderMove') {
                  <h3>
                    Move the working order's
                    {{ a.kind === 'orderStop' ? 'stop loss' : 'take profit' }}
                  </h3>
                }
                @case ('orderEntry') {
                  <h3>Move the working order's entry</h3>
                }
                @case ('close') {
                  <h3>Close the position</h3>
                }
                @case ('ocoCancel') {
                  <h3>Cancel the OCO pair #{{ a.group.id }}</h3>
                }
                @case ('cancel') {
                  <h3>Cancel the working order</h3>
                }
              }
              <span class="ta-sub">{{ symbol() }}</span>
            </div>
            <button type="button" class="ta-x" (click)="closeAction()" aria-label="Close">
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          @switch (a.type) {
            @case ('move') {
              <div class="ta-change">
                <span class="from">{{ a.from | number: digits() }}</span>
                <span class="arrow" aria-hidden="true">→</span>
                <strong class="to">{{ a.to | number: digits() }}</strong>
              </div>
              @if (a.unchecked; as why) {
                <p class="le-stale" role="alert" data-testid="move-unchecked">{{ why }}</p>
              }
            }
            @case ('orderMove') {
              <p class="ta-lead">
                {{ a.order.orderType }} {{ a.order.quantity }} {{ a.order.symbol }} at
                {{ a.order.price | number: digits() }}
              </p>
              <div class="ta-change">
                <span class="from">{{ a.from | number: digits() }}</span>
                <span class="arrow" aria-hidden="true">→</span>
                <strong class="to">{{ a.to | number: digits() }}</strong>
                <span class="note">{{ orderDistanceText(a) }} from its entry</span>
              </div>
              <p class="muted">
                The engine checks the stop against the noise guard before it is sent.
              </p>
            }
            @case ('orderEntry') {
              <p class="ta-lead">
                {{ a.order.executionType }} {{ a.order.orderType }} {{ a.order.quantity }}
                {{ a.order.symbol }}
              </p>
              <div class="ta-change">
                <span class="from">{{ a.from | number: digits() }}</span>
                <span class="arrow" aria-hidden="true">→</span>
                <strong class="to">{{ a.to | number: digits() }}</strong>
              </div>
              <label class="ta-check">
                <input
                  type="checkbox"
                  [checked]="a.withBrackets"
                  (change)="setWithBrackets($any($event.target).checked)"
                  data-testid="entry-with-brackets"
                />
                <span>Move the stop and target with it</span>
              </label>
              @if (entryLevels(); as lv) {
                <p class="muted">
                  Stop {{ lv.stopLoss === null ? 'none' : (lv.stopLoss | number: digits()) }} ·
                  target {{ lv.takeProfit === null ? 'none' : (lv.takeProfit | number: digits()) }}
                </p>
              }
            }
            @case ('close') {
              <label class="ta-field">
                <span class="ta-label">{{ qtyWordTitle() }} to close</span>
                <input
                  type="number"
                  [step]="facts()?.quantityStep ?? 'any'"
                  min="0"
                  [value]="a.lots"
                  (change)="setCloseLots($any($event.target).value)"
                  data-testid="close-lots"
                />
              </label>
              @if (liveEditing() && !liveClose()) {
                <p class="le-problems" role="alert" data-testid="live-close-missing">
                  This position is no longer in the chart’s list, so it cannot be closed from here.
                </p>
              }
              @if (liveClose(); as lc) {
                <p class="le-account" data-testid="live-close-account">
                  Account: {{ accountText(lc.account) }}
                  @if (isRealAccount(lc.account)) {
                    <strong class="le-real" data-testid="real-account-marker">REAL ACCOUNT</strong>
                  }
                </p>
                @if (lc.accountProblem; as ap) {
                  <p class="le-problems" role="alert" data-testid="live-close-account-problem">
                    {{ ap }}
                  </p>
                }
                <dl class="facts le-close" data-testid="live-close">
                  <div>
                    <dt>Remains open</dt>
                    <dd data-testid="live-close-remaining">
                      {{ lc.full ? 'nothing (full close)' : qtyText(lc.remaining) }}
                    </dd>
                  </div>
                  @if (!lc.full) {
                    <div>
                      <dt>Protection of the rest</dt>
                      <dd data-testid="live-close-protection">
                        Stop
                        {{ lc.stopLoss === null ? 'none' : (lc.stopLoss | number: digits()) }} ·
                        target
                        {{ lc.takeProfit === null ? 'none' : (lc.takeProfit | number: digits()) }}
                        @if (lc.stopLoss === null) {
                          <strong class="neg"> · no stop protects the remaining quantity</strong>
                        }
                      </dd>
                    </div>
                  }
                  <div>
                    <dt>Linked orders</dt>
                    <dd data-testid="live-close-linked">
                      {{ lc.workingOrders }} working on this account and symbol
                      @if (lc.ocoLinked > 0) {
                        ({{ lc.ocoLinked }} in an OCO pair)
                      }
                      · not changed by this close
                    </dd>
                  </div>
                </dl>
                @if (lc.busy) {
                  <p class="le-stale" role="alert" data-testid="live-close-blocked">
                    A close of this position is pending or its last outcome is unknown. Wait for the
                    positions to be read again, then check again.
                  </p>
                } @else if (changePreview() && changePreview()!.triggerPrice === null) {
                  <p class="le-stale" role="alert" data-testid="live-close-no-price">
                    {{ noClosePriceText }}
                    <button
                      type="button"
                      class="le-recheck"
                      (click)="recheckClose()"
                      data-testid="live-close-recheck"
                    >
                      Check again
                    </button>
                  </p>
                } @else if (lc.problems.length > 0) {
                  <ul class="le-problems" role="alert" data-testid="live-close-problems">
                    @for (pr of lc.problems; track pr) {
                      <li>{{ pr }}</li>
                    }
                  </ul>
                } @else if (lc.stale; as why) {
                  <p class="le-stale" role="alert" data-testid="live-close-stale">
                    {{ why }} Check it again before sending.
                    <button
                      type="button"
                      class="le-recheck"
                      (click)="recheckClose()"
                      data-testid="live-close-recheck"
                    >
                      Check again
                    </button>
                  </p>
                } @else if (!changePreview() && !previewLoading()) {
                  <p class="le-stale" role="alert" data-testid="live-close-stale">
                    This close has no current check.
                    <button
                      type="button"
                      class="le-recheck"
                      (click)="recheckClose()"
                      data-testid="live-close-recheck"
                    >
                      Check again
                    </button>
                  </p>
                }
                <p class="muted" data-testid="live-close-targets">
                  {{ multipleTargetsUnavailable }}
                </p>
              }
            }
            @case ('ocoCancel') {
              <ul class="ta-legs">
                @for (leg of a.group.legs; track leg.leg) {
                  <li>
                    Leg {{ leg.leg }}: {{ leg.direction }} at
                    {{ leg.entryPrice | number: digits() }}
                    <span class="pill">{{ leg.phase }}</span>
                  </li>
                }
              </ul>
              <p class="muted">
                Both legs that have not filled are cancelled; a filled leg is a position and stays.
              </p>
            }
            @case ('cancel') {
              <p class="ta-lead">
                {{ a.order.executionType }} {{ a.order.orderType }} {{ a.order.quantity }}
                {{ a.order.symbol }} at {{ a.order.price | number: digits() }}.
              </p>
            }
          }
          @if (cancelGate(); as cg) {
            <p class="le-account" data-testid="live-cancel-account">
              Account: {{ accountText(cg.account) }}
              @if (isRealAccount(cg.account)) {
                <strong class="le-real" data-testid="real-account-marker">REAL ACCOUNT</strong>
              }
            </p>
            @if (cg.problem; as cp) {
              <p class="le-problems" role="alert" data-testid="live-cancel-account-problem">
                {{ cp }}
              </p>
            }
          }

          @if (liveEdit(); as le) {
            <!-- P1-E (switch chart-live-order-editing): old and new values, original and proposed risk, the chart's
                 own checks and whether the check still holds. Nothing is sent until Apply. -->
            <section class="le" data-testid="live-edit" aria-label="Change to confirm">
              <p class="le-account" data-testid="live-edit-account">
                Account: {{ accountText(le.account) }}
                @if (isRealAccount(le.account)) {
                  <strong class="le-real" data-testid="real-account-marker">REAL ACCOUNT</strong>
                }
              </p>
              @if (le.accountProblem; as ap) {
                <p class="le-problems" role="alert" data-testid="live-edit-account-problem">
                  {{ ap }}
                </p>
              }
              <table class="le-table">
                <thead>
                  <tr>
                    <th scope="col"></th>
                    <th scope="col">Now</th>
                    <th scope="col">Proposed</th>
                  </tr>
                </thead>
                <tbody>
                  <tr data-testid="live-edit-values">
                    <th scope="row">{{ le.label }}</th>
                    <td data-testid="live-edit-old">{{ le.from | number: digits() }}</td>
                    <td data-testid="live-edit-new">
                      <strong>{{ le.to | number: digits() }}</strong>
                    </td>
                  </tr>
                  @for (r of le.risk; track r.label) {
                    <tr data-testid="live-edit-risk">
                      <th scope="row">{{ r.label }}{{ r.estimate ? ' (estimate)' : '' }}</th>
                      <td>
                        {{ r.before === null ? '—' : (r.before | number: '1.2-2') }}
                        {{ r.currency }}
                      </td>
                      <td>
                        {{ r.after === null ? '—' : (r.after | number: '1.2-2') }} {{ r.currency }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
              <label class="ta-field le-level">
                <span class="ta-label">Proposed level</span>
                <input
                  type="number"
                  [step]="editStep()"
                  min="0"
                  [value]="le.to"
                  (input)="setProposedLevel($any($event.target).value)"
                  data-testid="live-edit-level"
                />
              </label>
              @if (le.problems.length > 0) {
                <ul class="le-problems" data-testid="live-edit-problems" role="alert">
                  @for (pr of le.problems; track pr) {
                    <li>{{ pr }}</li>
                  }
                </ul>
              } @else if (le.stale; as why) {
                <p class="le-stale" data-testid="live-edit-stale" role="alert">
                  {{ why }} Check it again before sending.
                  <button
                    type="button"
                    class="le-recheck"
                    (click)="recheck()"
                    data-testid="live-edit-recheck"
                  >
                    Check again
                  </button>
                </p>
              } @else if (le.checked) {
                <p class="le-ok" data-testid="live-edit-checked">
                  Checked against the {{ symbol() }} specification and the live price. Nothing is
                  sent until you press “{{ applyLabel() }}”.
                </p>
              }
            </section>
          }

          @if (changePreview(); as p) {
            <div class="ta-account" [class.is-real]="p.accountType === 'Real'">
              <span class="acct-name">{{ p.accountName || p.accountId }}</span>
              <span class="acct-meta">#{{ p.accountId }} · {{ p.accountType }}</span>
              @if (p.accountType === 'Real') {
                <strong class="real">real money</strong>
              }
            </div>
            @if (p.closeLots !== null) {
              <div
                class="ta-hero"
                [class.gain]="(p.closePnl ?? 0) > 0"
                [class.loss]="(p.closePnl ?? 0) < 0"
              >
                <span class="ta-label">Result ≈</span>
                <span class="amount"
                  >{{ p.closePnl | number: '1.2-2' }} <small>{{ p.currency }}</small></span
                >
                <span class="caption">Estimated at the live price — the broker's fill decides</span>
              </div>
            }
            <dl class="facts">
              @if (p.newStop !== null) {
                <div>
                  <dt>Distance</dt>
                  <dd>
                    {{ p.stopDistancePips | number: '1.1-1' }} {{ unitLabel() }} ·
                    {{ p.stopDistanceAtr | number: '1.2-2' }} ATR from the
                    {{ p.isLong ? 'bid' : 'ask' }}
                  </dd>
                </div>
                <div>
                  <dt>If stopped</dt>
                  <dd
                    [class.neg]="(p.pnlAtNewStop ?? 0) < 0"
                    [class.pos]="(p.pnlAtNewStop ?? 0) > 0"
                  >
                    {{ p.pnlAtNewStop | number: '1.2-2' }} {{ p.currency }}
                    @if (p.rAtNewStop !== null) {
                      ({{ p.rAtNewStop | number: '1.2-2' }}R)
                    }
                  </dd>
                </div>
              }
              @if (p.newTarget !== null) {
                <div>
                  <dt>At the target</dt>
                  <dd
                    [class.neg]="(p.pnlAtNewTarget ?? 0) < 0"
                    [class.pos]="(p.pnlAtNewTarget ?? 0) > 0"
                  >
                    {{ p.pnlAtNewTarget | number: '1.2-2' }} {{ p.currency }}
                    @if (p.rAtNewTarget !== null) {
                      ({{ p.rAtNewTarget | number: '1.2-2' }}R)
                    }
                  </dd>
                </div>
              }
              @if (p.closeLots !== null) {
                <div>
                  <dt>Closes</dt>
                  <dd>{{ p.closeLots }} of {{ qtyText(p.openLots) }}</dd>
                </div>
              }
            </dl>
            <ul class="gates">
              @for (g of p.gates; track g.key) {
                <li
                  [class.ok]="g.passed"
                  [class.fail]="!g.passed && g.blocking"
                  [class.info]="!g.passed && !g.blocking"
                >
                  <span class="gate-icon" aria-hidden="true">{{
                    g.passed ? '✓' : g.blocking ? '✕' : '!'
                  }}</span>
                  <span>{{ g.detail }}</span>
                </li>
              }
            </ul>
          } @else if (entryPreview(); as e) {
            <div class="ta-account" [class.is-real]="e.accountType === 'Real'">
              <span class="acct-name">{{ e.accountName || e.accountId }}</span>
              <span class="acct-meta">#{{ e.accountId }} · {{ e.accountType }}</span>
              @if (e.accountType === 'Real') {
                <strong class="real">real money</strong>
              }
            </div>
            <dl class="facts" data-testid="entry-move-facts">
              @if (e.distanceFromMarketPips !== null) {
                <div>
                  <dt>From the market</dt>
                  <dd>
                    {{ e.distanceFromMarketPips | number: '1.1-1' }} {{ unitLabel() }} from the
                    {{ e.isBuy ? 'ask' : 'bid' }}
                  </dd>
                </div>
              }
              @if (e.stopDistancePips !== null) {
                <div>
                  <dt>Stop</dt>
                  <dd>
                    {{ e.stopDistancePips | number: '1.1-1' }} {{ unitLabel() }}
                    @if (e.stopDistanceAtr !== null) {
                      · {{ e.stopDistanceAtr | number: '1.2-2' }} ATR
                    }
                    from the new entry
                  </dd>
                </div>
              }
              @if (e.riskAtStop !== null) {
                <div>
                  <dt>If stopped</dt>
                  <dd class="neg">−{{ e.riskAtStop | number: '1.2-2' }} {{ e.currency }}</dd>
                </div>
              }
              @if (e.rewardAtTarget !== null) {
                <div>
                  <dt>At the target</dt>
                  <dd class="pos">
                    +{{ e.rewardAtTarget | number: '1.2-2' }} {{ e.currency }}
                    @if (e.targetR !== null) {
                      ({{ e.targetR | number: '1.2-2' }}R)
                    }
                  </dd>
                </div>
              }
            </dl>
            <ul class="gates">
              @for (g of e.gates; track g.key) {
                <li
                  [class.ok]="g.passed"
                  [class.fail]="!g.passed && g.blocking"
                  [class.info]="!g.passed && !g.blocking"
                >
                  <span class="gate-icon" aria-hidden="true">{{
                    g.passed ? '✓' : g.blocking ? '✕' : '!'
                  }}</span>
                  <span>{{ g.detail }}</span>
                </li>
              }
            </ul>
          } @else if (previewLoading()) {
            <p class="ta-loading">
              <span class="spinner" aria-hidden="true"></span>Checking with the engine…
            </p>
          }
          @if (actionError(); as e) {
            <p class="refused" data-testid="trade-action-error">{{ e }}</p>
          }

          <div class="actions">
            <button type="button" class="ghost" (click)="closeAction()">Cancel</button>
            <button
              type="button"
              class="apply"
              [disabled]="!canApply()"
              (click)="apply()"
              data-testid="trade-action-apply"
            >
              {{ applyLabel() }}
            </button>
          </div>
        </form>
      }
    </dialog>

    @if (shownRecords().length > 0) {
      <!-- P1-E: where each change sent from the chart stands, until it is dismissed (a confirmed one fades). -->
      <ul
        class="le-records"
        role="status"
        aria-live="polite"
        aria-label="Changes sent from the chart"
        data-testid="live-edit-records"
      >
        @for (r of shownRecords(); track r.correlationId) {
          <li [class]="'le-rec le-' + r.state" [attr.data-state]="r.state">
            <span class="le-rec-text">{{ r.text }}</span>
            <span class="le-rec-state">{{ editStateText(r.state) }}</span>
            @if (r.detail) {
              <span class="le-rec-detail">{{ r.detail }}</span>
            }
            @if (r.state !== 'sending' && r.state !== 'waiting') {
              <button
                type="button"
                class="le-rec-x"
                (click)="dismissRecord(r.correlationId)"
                aria-label="Dismiss"
              >
                ×
              </button>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .ticket-dock {
        position: absolute;
        top: 8px;
        right: 72px;
        bottom: 8px;
        z-index: 20;
        display: flex;
        align-items: flex-start;
        pointer-events: none;
      }
      .resolving {
        pointer-events: auto;
        max-width: 260px;
        padding: 8px 10px;
        border: 1px solid var(--border-1, #363a45);
        border-radius: 6px;
        background: var(--surface-1, #1e222d);
        color: var(--text-1, #d1d4dc);
        font-size: 12px;
      }
      .ticket-x {
        background: none;
        border: 0;
        color: inherit;
        cursor: pointer;
      }
      /* ── Confirm dialog ─────────────────────────────────────────── */
      .trade-action {
        width: min(440px, calc(100vw - 32px));
        max-width: none;
        padding: 0;
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-lg);
        font-size: var(--text-sm, 13px);
        line-height: 1.45;
        --ta-tone: var(--accent);
      }
      .trade-action.danger {
        --ta-tone: var(--tone-red);
      }
      /* Dark: an elevated surface (not the page's pure black), its cards one step lighter. */
      :host-context([data-theme='dark']) .trade-action {
        background: var(--bg-secondary);
      }
      :host-context([data-theme='dark']) .trade-action .ta-change,
      :host-context([data-theme='dark']) .trade-action .ta-hero,
      :host-context([data-theme='dark']) .trade-action .ta-account:not(.is-real),
      :host-context([data-theme='dark']) .trade-action .ghost,
      :host-context([data-theme='dark']) .trade-action .pill {
        background: var(--bg-tertiary);
      }
      :host-context([data-theme='dark']) .trade-action .ta-field input {
        background: var(--bg-primary);
      }
      .trade-action[open] {
        animation: ta-in var(--dur-base, 0.2s) var(--ease-press, ease-out);
      }
      .trade-action::backdrop {
        background: var(--backdrop-scrim, rgba(0, 0, 0, 0.4));
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
      }
      @keyframes ta-in {
        from {
          opacity: 0;
          transform: translateY(8px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: none;
        }
      }
      .trade-action form {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-5);
      }
      .ta-head {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }
      .ta-icon {
        flex: none;
        display: grid;
        place-items: center;
        width: 36px;
        height: 36px;
        border-radius: var(--radius-full);
        color: var(--ta-tone);
        background: color-mix(in srgb, var(--ta-tone) 14%, transparent);
      }
      .ta-titles {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .trade-action h3 {
        margin: 0;
        font-size: var(--text-lg, 17px);
        font-weight: 600;
        letter-spacing: -0.01em;
      }
      .ta-sub {
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .ta-x {
        flex: none;
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        border: 0;
        border-radius: var(--radius-full);
        background: transparent;
        color: var(--text-secondary);
        cursor: pointer;
        transition: background var(--dur-fast, 0.15s);
      }
      .ta-x:hover {
        background: var(--bg-secondary);
        color: var(--text-primary);
      }
      .ta-lead {
        margin: 0;
        color: var(--text-secondary);
      }
      .ta-change {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: var(--space-2);
        padding: var(--space-3) var(--space-4);
        border-radius: var(--radius-md);
        background: var(--bg-secondary);
        font-variant-numeric: tabular-nums;
      }
      .ta-change .from {
        color: var(--text-secondary);
        text-decoration: line-through;
        text-decoration-color: color-mix(in srgb, currentColor 50%, transparent);
      }
      .ta-change .arrow {
        color: var(--text-tertiary);
      }
      .ta-change .to {
        font-size: var(--text-lg, 17px);
        color: var(--ta-tone);
      }
      .ta-change .note {
        flex-basis: 100%;
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
      }
      .ta-label {
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .ta-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ta-field input {
        width: 100%;
        box-sizing: border-box;
        padding: 9px 12px;
        border: 1px solid color-mix(in srgb, var(--text-primary) 14%, transparent);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        font: inherit;
        font-size: var(--text-base, 15px);
        font-variant-numeric: tabular-nums;
        transition:
          border-color var(--dur-fast, 0.15s),
          box-shadow var(--dur-fast, 0.15s);
      }
      .ta-field input:focus {
        outline: none;
        border-color: var(--accent);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
      }
      .ta-check {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        cursor: pointer;
      }
      .ta-check input {
        accent-color: var(--accent);
        width: 16px;
        height: 16px;
      }
      .ta-legs {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .pill {
        margin-left: 6px;
        padding: 1px 8px;
        border-radius: var(--radius-full);
        background: var(--bg-secondary);
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
      }
      .ta-account {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px var(--space-2);
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-sm);
        background: var(--bg-secondary);
      }
      .ta-account.is-real {
        background: color-mix(in srgb, var(--tone-amber) 10%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone-amber) 28%, transparent);
      }
      .acct-name {
        font-weight: 600;
      }
      .acct-meta {
        color: var(--text-secondary);
        font-size: var(--text-xs, 11px);
      }
      .real {
        margin-left: auto;
        padding: 2px 8px;
        border-radius: var(--radius-full);
        background: var(--tone-amber);
        color: #fff;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .ta-hero {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        padding: var(--space-4) var(--space-3);
        border-radius: var(--radius-md);
        background: var(--bg-secondary);
        text-align: center;
      }
      .ta-hero .amount {
        font-size: 28px;
        font-weight: 600;
        letter-spacing: -0.02em;
        font-variant-numeric: tabular-nums;
      }
      .ta-hero .amount small {
        font-size: var(--text-sm, 13px);
        font-weight: 500;
        color: var(--text-secondary);
      }
      .ta-hero.gain .amount {
        color: var(--tone-green);
      }
      .ta-hero.loss .amount {
        color: var(--tone-red);
      }
      .ta-hero .caption {
        color: var(--text-tertiary);
        font-size: var(--text-xs, 11px);
      }
      .facts {
        margin: 0;
        display: flex;
        flex-direction: column;
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .facts:empty {
        display: none;
      }
      .facts > div {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: var(--space-4);
        padding: 8px var(--space-3);
      }
      .facts > div + div {
        border-top: 1px solid var(--border);
      }
      .facts dt {
        color: var(--text-secondary);
        white-space: nowrap;
      }
      .facts dd {
        margin: 0;
        text-align: right;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .facts dd.neg {
        color: var(--tone-red);
      }
      .facts dd.pos {
        color: var(--tone-green);
      }
      .gates {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .gates li {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      .gate-icon {
        flex: none;
        display: grid;
        place-items: center;
        width: 18px;
        height: 18px;
        margin-top: 1px;
        border-radius: var(--radius-full);
        font-size: 10px;
        font-weight: 700;
        color: #fff;
        background: var(--tone-grey);
      }
      .gates li.ok .gate-icon {
        background: var(--tone-green);
      }
      .gates li.fail {
        color: var(--tone-red);
      }
      .gates li.fail .gate-icon {
        background: var(--tone-red);
      }
      .gates li.info {
        color: var(--tone-amber);
      }
      .gates li.info .gate-icon {
        background: var(--tone-amber);
      }
      .refused {
        margin: 0;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-sm);
        background: color-mix(in srgb, var(--tone-red) 10%, transparent);
        color: var(--tone-red);
      }
      .muted {
        margin: 0;
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      .ta-loading {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin: 0;
        color: var(--text-secondary);
      }
      .spinner {
        width: 14px;
        height: 14px;
        border: 2px solid color-mix(in srgb, var(--text-secondary) 30%, transparent);
        border-top-color: var(--accent);
        border-radius: var(--radius-full);
        animation: ta-spin 0.8s linear infinite;
      }
      @keyframes ta-spin {
        to {
          transform: rotate(360deg);
        }
      }
      .row {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
        margin-top: var(--space-1);
      }
      .actions button {
        padding: 9px 16px;
        border-radius: var(--radius-sm);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        transition:
          background var(--dur-fast, 0.15s),
          transform var(--dur-fast, 0.15s),
          opacity var(--dur-fast, 0.15s);
      }
      .actions button:active:not(:disabled) {
        transform: scale(0.98);
      }
      .ghost {
        border: 0;
        background: var(--bg-secondary);
        color: var(--text-primary);
      }
      .ghost:hover {
        background: var(--bg-tertiary);
      }
      .apply {
        border: 0;
        background: var(--ta-tone);
        color: #fff;
        box-shadow: 0 1px 2px color-mix(in srgb, var(--ta-tone) 40%, transparent);
      }
      .apply:hover:not(:disabled) {
        filter: brightness(1.08);
      }
      .apply:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      /* ── P1-E live order editing ───────────────────────────────── */
      .le {
        display: grid;
        gap: var(--space-2);
      }
      .le-table {
        width: 100%;
        border-collapse: collapse;
        font-variant-numeric: tabular-nums;
      }
      .le-table th,
      .le-table td {
        padding: 4px 6px;
        text-align: right;
        border-bottom: 1px solid var(--border);
      }
      .le-table th[scope='row'] {
        text-align: left;
        font-weight: 500;
        color: var(--text-secondary);
      }
      .le-table thead th {
        font-size: 11.5px;
        color: var(--text-secondary);
        font-weight: 600;
      }
      .le-problems,
      .le-stale {
        margin: 0;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-sm);
        background: color-mix(in srgb, var(--tone-red) 10%, transparent);
        color: var(--tone-red);
      }
      .le-problems {
        padding-left: 22px;
      }
      .le-stale {
        background: color-mix(in srgb, var(--tone-amber) 12%, transparent);
        color: var(--tone-amber);
      }
      .le-recheck {
        margin-left: var(--space-2);
        padding: 2px 8px;
        border: 1px solid currentColor;
        border-radius: var(--radius-sm);
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .le-account {
        margin: 0;
        font-weight: 600;
      }
      .le-real {
        margin-left: 6px;
        padding: 1px 6px;
        border-radius: 4px;
        background: var(--tone-red, #ef5350);
        color: #fff;
        font-size: 11px;
        letter-spacing: 0.04em;
      }
      .le-ok {
        margin: 0;
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      .le-records {
        position: absolute;
        left: 8px;
        bottom: 40px;
        z-index: 20;
        display: grid;
        gap: 4px;
        max-width: 360px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: 12px;
      }
      .le-rec {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 2px 8px;
        padding: 6px 8px;
        border: 1px solid var(--border);
        border-left: 3px solid var(--tone-grey);
        border-radius: var(--radius-sm);
        background: var(--bg-primary);
        color: var(--text-primary);
        box-shadow: var(--shadow-sm, none);
      }
      .le-rec-text {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .le-rec-state,
      .le-rec-detail {
        grid-column: 1;
        color: var(--text-secondary);
      }
      .le-rec-x {
        grid-row: 1;
        grid-column: 2;
        border: 0;
        background: none;
        color: inherit;
        cursor: pointer;
      }
      .le-waiting,
      .le-sending {
        border-left-color: var(--tone-amber);
      }
      .le-confirmed {
        border-left-color: var(--tone-green);
      }
      .le-refused,
      .le-unknown,
      .le-timedOut {
        border-left-color: var(--tone-red);
      }
      @media (prefers-reduced-motion: reduce) {
        .trade-action[open],
        .spinner {
          animation: none;
        }
      }
    `,
  ],
})
export class ChartTradingComponent {
  private readonly trading = inject(ManualTradingService);
  private readonly notify = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  /** The chart the lines hang on (the page's `#host`). */
  readonly host = input<ChartHostComponent | undefined>(undefined);
  readonly symbol = input.required<string>();
  readonly precision = input(5);
  /**
   * The symbol's instrument facts (UI01/UI02/UI04): the distance unit and its label (pips on FX, ticks / points off it)
   * and the quantity step partial closes snap to. Null = not known: distances show "—" and a close is refused.
   */
  readonly facts = input<InstrumentFacts | null>(null);
  readonly quote = input<LiveQuote | null>(null);
  /** The trade layer's open positions and working orders, and the account scope they are filtered by. */
  readonly positions = input<readonly ChartPosition[]>([]);
  readonly orders = input<readonly OrderDto[]>([]);
  readonly accountIds = input<ReadonlyArray<number>>([]);
  /**
   * H3: the accounts in scope with their type, so an edit names its account and is limited to Demo accounts (the page's
   * account list). Unknown = the engine's preview decides; neither = refused.
   */
  /**
   * Review 2 / verification item 3: how many reads of the positions and the working orders have COMPLETED (the page's
   * trade-layer loader counts them). An unknown outcome is held until two more have landed; a list reference is not a
   * read (hiding a layer yields a fresh []). 0 and never moving = never released (fail closed).
   */
  readonly positionsRead = input(0);
  readonly ordersRead = input(0);
  readonly accounts = input<
    ReadonlyArray<{ id: number; accountName?: string | null; accountType?: string | null }>
  >([]);
  /** P1-LINK trade-target guard (flag `chart-link-trade-guard`): the selected pane, replay and synthetic state. */
  readonly activePaneId = input<string | null>(null);
  readonly replay = input(false);
  readonly synthetic = input(false);
  /** The ticket is open (the toolbar's "Trade" toggles it). */
  readonly open = model(false);
  /** Open the ticket with these values (a position tool's "Stage…", DR-I9); null = nothing to apply. */
  readonly prefill = input<TicketPrefill | null>(null);

  /** A ticket went through (paper opened or live signal created): the page refreshes its trade layers. */
  readonly submitted = output<ManualTradeResult>();
  /** A position or order changed (or a change was refused): the page re-reads its trade layers. */
  readonly changed = output<void>();

  readonly ticket = signal<TicketState>({ ...DEFAULT_TICKET });
  readonly ticketPreview = signal<ManualTradePreview | null>(null);

  private readonly venueBus = inject(VenueTicketBus);
  /** The instrument is still being resolved: no ticket of either kind yet (UI05). */
  readonly resolving = computed(() => this.facts()?.resolving ?? false);
  /** The symbol's exchange-traded instrument (venue ticket), or null for every MT5 symbol (today's ticket). */
  readonly venueInstrument = computed(() => venueInstrumentFor(this.symbol()));
  /** The DOM ladder's latest request for THIS symbol (multi-asset WS7 7.6). */
  readonly venuePrefill = computed<VenueTicketRequest | null>(() => {
    const r = this.venueBus.request();
    return r && r.symbol.toUpperCase() === this.symbol().toUpperCase() ? r : null;
  });

  readonly action = signal<ChartAction | null>(null);
  readonly changePreview = signal<PositionChangePreview | null>(null);
  /** The engine's check of a working order's entry move (move-preview). */
  readonly entryPreview = signal<OrderEntryMovePreview | null>(null);
  readonly previewLoading = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly sending = signal(false);
  readonly pending = signal<PendingChange[]>([]);
  /** The open OCO pairs on the symbol in scope (C8), re-read whenever the trade layer's orders change. */
  readonly ocoGroups = signal<OcoGroup[]>([]);

  private readonly actionDialog = viewChild<ElementRef<HTMLDialogElement>>('actionDialog');

  readonly digits = computed(() => `1.${this.precision()}-${this.precision()}`);

  // ── P1-E live order editing (switch `chart-live-order-editing`, off by default) ──

  /** The switch. Off: every path below is skipped and the chart behaves as before. */
  private readonly flags = inject(FeatureFlagsService);
  readonly liveEditing = this.flags.watch(LIVE_ORDER_EDITING_FLAG);
  /** Review 2 M2: the accounts the switch allows (its `accounts` list); empty = none. */
  /** Owner decision 2026-12-26: the REAL accounts the switch allows (`realAccounts`); empty = none. */
  readonly liveEditRealAccounts = computed(() =>
    allowedRealAccounts(this.flags.all()[LIVE_ORDER_EDITING_FLAG]),
  );
  readonly liveEditAccounts = computed(() =>
    allowedEditAccounts(this.flags.all()[LIVE_ORDER_EDITING_FLAG]),
  );
  /** The symbol's specification edits are checked against, or why editing is off for it. */
  readonly editSpecOrProblem = computed(() => editSpec(this.facts()));
  /** What the current check (the engine's preview, or the chart's own for an order's stop / target) was made against. */
  readonly editBasis = signal<EditBasis | null>(null);
  /** Set when the outcome of a send is unknown: the dialog needs a new check before anything else is sent. */
  readonly editInvalidated = signal<string | null>(null);
  /** Sent changes and where they stand (kept until dismissed, a confirmed one fades). */
  readonly editRecords = signal<EditRecord[]>([]);
  /** A clock for the preview's age and the records' fading; ticks only while the switch is on. */
  readonly editClock = signal(Date.now());
  readonly shownRecords = computed(() =>
    this.liveEditing() ? visibleRecords(this.editRecords(), this.editClock()) : [],
  );
  readonly editStateText = editStateText;
  /** The proposed level's input step: the symbol's tick ("any" while the specification is not usable). */
  readonly editStep = computed(() => {
    const spec = this.editSpecOrProblem();
    return typeof spec === 'string' ? 'any' : spec.tickSize;
  });
  private recheckTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * H2: positions whose last close had an unknown outcome, with the positions list as it stood then. The block lifts
   * only when the page has read the positions again (a new list); a new preview is still required.
   */
  /** L2: when the close in the dialog was last checked by the engine. */
  readonly closeCheck = signal<{ at: number; target: string | null; scope: string } | null>(null);
  /** Position id → the positions read count when its close's outcome became unknown. */
  readonly closeBlocks = signal<Map<number, number>>(new Map());
  /** C21: what a sent close expects the engine to hold afterwards, by correlation id. */
  private readonly closeExpectations = new Map<
    string,
    { positionId: number; before: number; lots: number }
  >();
  readonly multipleTargetsUnavailable = MULTIPLE_TARGETS_UNAVAILABLE;

  /**
   * C21 (switch on): a (partial) close in the dialog — what remains, whether the stop and target still protect it, and
   * the orders linked to the position's account and symbol. Null with the switch off.
   */
  readonly liveClose = computed(() => {
    if (!this.liveEditing()) return null;
    const a = this.action();
    if (a?.type !== 'close') return null;
    const p = this.positions().find((x) => x.id === a.positionId);
    if (!p) return null;
    const decimals = this.facts()?.quantityDecimals ?? 2;
    const remaining = Math.max(0, Number((p.openLots - a.lots).toFixed(decimals)));
    const working = this.orders().filter(
      (o) =>
        o.tradingAccountId === p.tradingAccountId &&
        (o.symbol ?? '').toUpperCase() === (p.symbol ?? '').toUpperCase() &&
        ['Pending', 'Submitted', 'PartialFill'].includes(String(o.status)),
    );
    const ocoIds = new Set(
      this.ocoGroups().flatMap((g) => g.legs.map((l) => l.orderId).filter((id) => id != null)),
    );
    const account = this.editAccount(p.tradingAccountId, this.changePreview()?.accountType ?? null);
    return {
      account,
      accountProblem: demoOnlyProblem(
        account,
        this.liveEditAccounts(),
        this.liveEditRealAccounts(),
      ),
      positionId: p.id,
      open: p.openLots,
      lots: a.lots,
      remaining,
      full: remaining === 0,
      stopLoss: p.stopLoss || null,
      takeProfit: p.takeProfit || null,
      workingOrders: working.length,
      ocoLinked: working.filter((o) => ocoIds.has(o.id)).length,
      busy:
        this.pending().some((x) => x.refId === p.id && x.kind === 'close') ||
        this.closeBlocks().has(p.id),
      problems: this.closeProblems(p.openLots, a.lots, remaining),
      stale: this.closeStale(p),
    };
  });

  /** L2: the close quantity against the symbol's lot step and minimum (what the chart can check itself). */
  private closeProblems(open: number, lots: number, remaining: number): string[] {
    const f = this.facts();
    const out: string[] = [];
    const full = remaining <= 1e-12;
    const step = f?.quantityStep ?? null;
    if (!full && step === null)
      out.push(
        `The lot step of ${this.symbol()} is not known, so a partial close cannot be checked.`,
      );
    if (step !== null && !full) {
      const ratio = lots / step;
      if (Math.abs(ratio - Math.round(ratio)) > 1e-6)
        out.push(`${lots} is not a whole number of lot steps (${step}).`);
    }
    const min = f?.minQuantity ?? null;
    if (min !== null && lots < min - 1e-12)
      out.push(`${lots} is below the minimum of ${this.qtyText(min)}.`);
    if (min !== null && !full && remaining < min - 1e-12)
      out.push(
        `Closing ${lots} of ${open} would leave ${this.qtyText(remaining)}, below the minimum of ${this.qtyText(min)}: close all of it or less.`,
      );
    return out;
  }

  /** L2: why the close's check no longer holds (age, position, scope), or null. */
  private closeStale(p: ChartPosition): string | null {
    const c = this.closeCheck();
    if (!c || !this.changePreview()) return null;
    if (c.target !== positionKey(p)) return 'The position changed since the check.';
    // Review 2 M1: the engine's preview must describe the quantity the list shows.
    const pv = this.changePreview();
    if (pv && Math.abs(pv.openLots - p.openLots) > 1e-9)
      return `The engine's check was made for ${pv.openLots} open; the list shows ${p.openLots}.`;
    if (c.scope !== scopeKey(this.accountIds()))
      return 'The account scope changed since the check.';
    if (this.editClock() - c.at > PREVIEW_MAX_AGE_MS)
      return `The check is more than ${PREVIEW_MAX_AGE_MS / 1000} s old.`;
    return null;
  }

  /** The edit the dialog is about, checked: old and new values, problems, risk, staleness. Null with the switch off. */
  readonly liveEdit = computed(() => {
    if (!this.liveEditing()) return null;
    const a = this.action();
    if (!a || (a.type !== 'move' && a.type !== 'orderMove' && a.type !== 'orderEntry')) return null;
    const spec = this.editSpecOrProblem();
    const quote = this.quote();
    const now = this.editClock();
    let kind: EditKind;
    let long: boolean;
    let target: string | null;
    let problems: string[];
    let risk: RiskRow[] = [];
    let label: string;
    const what: 'position' | 'order' = a.type === 'move' ? 'position' : 'order';
    if (a.type === 'move') {
      const p = this.positions().find((x) => x.id === a.positionId);
      kind = a.kind === 'stop' ? 'positionStop' : 'positionTarget';
      long = p ? isLong(p.direction) : true;
      target = positionKey(p);
      label = a.kind === 'stop' ? 'Stop loss' : 'Take profit';
      problems = editProblems({ kind, long, from: a.from, to: a.to, quote, now }, spec);
      const pv = this.changePreview();
      if (pv) risk = [positionRisk(pv, a.kind, a.from, a.to)];
    } else if (a.type === 'orderMove') {
      const o = this.orders().find((x) => x.id === a.order.id);
      kind = a.kind;
      long = String(a.order.orderType) === 'Buy';
      target = orderKey(o);
      label = a.kind === 'orderStop' ? "Order's stop loss" : "Order's take profit";
      problems = editProblems(
        { kind, long, from: a.from, to: a.to, quote, now, orderEntry: (o ?? a.order).price },
        spec,
      );
      const r = orderLevelRisk(o ?? a.order, a.kind, a.from, a.to, this.facts());
      if (r) risk = [r];
    } else {
      const o = this.orders().find((x) => x.id === a.order.id);
      kind = 'orderPrice';
      long = String(a.order.orderType) === 'Buy';
      target = orderKey(o);
      label = "Order's entry";
      const levels = this.entryLevels();
      problems = editProblems(
        {
          kind,
          long,
          from: a.from,
          to: a.to,
          quote,
          now,
          executionType: String(a.order.executionType),
          levels: levels ?? undefined,
        },
        spec,
      );
      const e = this.entryPreview();
      if (e) risk = entryMoveRisk(e);
    }
    const accountId =
      a.type === 'move'
        ? (this.positions().find((x) => x.id === a.positionId)?.tradingAccountId ?? null)
        : (a.order.tradingAccountId ?? null);
    const previewType =
      a.type === 'move'
        ? (this.changePreview()?.accountType ?? null)
        : a.type === 'orderEntry'
          ? (this.entryPreview()?.accountType ?? null)
          : null;
    const account = this.editAccount(accountId, previewType);
    const accountProblem = demoOnlyProblem(
      account,
      this.liveEditAccounts(),
      this.liveEditRealAccounts(),
    );
    const basis = this.editBasis();
    const current: EditBasis = {
      target,
      scope: scopeKey(this.accountIds()),
      price: basisPrice(kind, long, quote),
      at: now,
    };
    const stale =
      this.editInvalidated() ?? (basis ? staleReason(basis, current, spec, what) : null);
    return {
      kind,
      long,
      label,
      from: a.from,
      to: a.to,
      problems,
      risk,
      stale,
      checked: !!basis,
      account,
      accountProblem,
    };
  });

  /** H3: the account by id, its type from the engine's preview when there is one, else from the account list. */
  private editAccount(
    id: number | null | undefined,
    previewType: string | null,
  ): EditAccount | null {
    // Review 2 M2: the account list decides; the preview can only take the type away.
    return resolveEditAccount(this.accounts(), id, previewType);
  }

  readonly accountText = accountText;
  readonly isRealAccount = isRealAccount;
  /** The account the open dialog acts on (switch on): a live edit, a close or a cancel. */
  readonly dialogAccount = computed(
    () =>
      this.liveEdit()?.account ?? this.liveClose()?.account ?? this.cancelGate()?.account ?? null,
  );
  readonly noClosePriceText = NO_CLOSE_PRICE_TEXT;

  /** Review 2 M3 (switch on): a cancel or an OCO cancel names its account and passes the same Demo + allow-list gate. */
  readonly cancelGate = computed(() => {
    if (!this.liveEditing()) return null;
    const a = this.action();
    if (a?.type !== 'cancel' && a?.type !== 'ocoCancel') return null;
    const id = a.type === 'cancel' ? a.order.tradingAccountId : a.group.tradingAccountId;
    const account = this.editAccount(id ?? null, null);
    return {
      account,
      problem: demoOnlyProblem(account, this.liveEditAccounts(), this.liveEditRealAccounts()),
    };
  });

  private readonly lines = new TradeLinesPrimitive(
    () => this.precision(),
    (move) => this.onLineMoved(move),
    (line) => this.onLineClicked(line),
  );

  /** One display unit in price (NaN when not known) and its label. */
  readonly pipSize = computed(() => this.facts()?.distanceUnit ?? Number.NaN);
  readonly unitLabel = computed(() => this.facts()?.distanceLabel ?? '—');
  /** "Lots" / "Contracts" / "BTC" — what a close counts in. */
  readonly qtyWordTitle = computed(() => {
    const f = this.facts();
    const w = f ? quantityWord(f) : 'lots';
    return w.charAt(0).toUpperCase() + w.slice(1);
  });

  qtyText(qty: number | null | undefined): string {
    const f = this.facts();
    return f ? formatFactsQuantity(f, qty) : `${qty ?? '—'}`;
  }

  private readonly manualTicketVisible = computed(
    () => this.open() && !this.resolving() && !this.venueInstrument(),
  );

  private readonly quoteTick = signal(0);
  /** The entry the brackets are measured from: the same as the ticket's, also once the quote grows old. */
  private readonly bracketEntry = computed(() => {
    this.quoteTick();
    return ticketEntryNow(this.ticket(), this.quote(), Date.now(), this.ticketPreview());
  });
  /** The ticket's brackets as chart lines while it is open. */
  private readonly ticketBrackets = computed(() =>
    this.manualTicketVisible()
      ? ticketLines(
          this.ticket(),
          this.bracketEntry(),
          { distanceUnit: this.pipSize(), distanceLabel: this.unitLabel() },
          this.ticketPreview(),
        )
      : [],
  );

  private readonly inScope = computed(() => {
    const ids = this.accountIds();
    return (id: number | null | undefined) => id != null && ids.includes(id);
  });

  /** Every line this layer handles: the ticket's, the actionable positions' and orders', and the pending ghosts. */
  private readonly allLines = computed<TradeLine[]>(() => [
    // OCO legs first: at the same price an order's own line (after them) wins the press, so it still drags.
    ...ocoLines(this.ocoGroups(), this.symbol(), this.inScope()),
    ...this.ticketBrackets(),
    ...actionableLines(
      this.positions(),
      this.orders(),
      this.symbol(),
      this.inScope(),
      this.pending(),
    ),
    ...pendingLines(
      this.pending().filter((p) => !p.held),
      this.precision(),
    ),
    ...this.proposalLines(),
  ]);

  /** P1-E: while the dialog is open, the proposed level as a faint line marked "not sent" (switch on only). */
  private readonly proposalLines = computed<TradeLine[]>(() => {
    if (!this.liveEditing()) return [];
    const a = this.action();
    if (!a || (a.type !== 'move' && a.type !== 'orderMove' && a.type !== 'orderEntry')) return [];
    if (!Number.isFinite(a.to)) return [];
    const ref = a.type === 'move' ? a.positionId : a.order.id;
    const what =
      a.type === 'move'
        ? a.kind === 'stop'
          ? 'stop loss'
          : 'take profit'
        : a.type === 'orderMove'
          ? a.kind === 'orderStop'
            ? 'order stop loss'
            : 'order take profit'
          : 'order entry';
    return [
      {
        key: `proposal:${a.type}:${ref}`,
        kind: 'pending',
        price: a.to,
        label: `proposed ${what} ${a.to.toFixed(this.precision())} · not sent`,
        color: '#7E57C2',
        draggable: false,
        drawn: true,
        faded: true,
        refId: ref ?? undefined,
      },
    ];
  });

  readonly canApply = computed(() => {
    const a = this.action();
    if (!a || this.sending()) return false;
    // P1-E: with the switch on an edit also needs the chart's checks to pass and a check that still holds.
    const le = this.liveEdit();
    if (le && (le.problems.length > 0 || le.stale !== null || !le.checked)) return false;
    // H3: Demo accounts only.
    if (le?.accountProblem) return false;
    if (this.liveClose()?.accountProblem) return false;
    const lcCheck = this.liveClose();
    if (lcCheck && (lcCheck.problems.length > 0 || lcCheck.stale !== null)) return false;
    // Review 2 L4: a close preview without a live price cannot be sent.
    if (lcCheck && this.changePreview() && this.changePreview()!.triggerPrice === null)
      return false;
    if (this.cancelGate()?.problem) return false;
    // C21: never a second close of a position while one is still on its way.
    if (this.liveClose()?.busy) return false;
    // Review 2 H1: with the switch on a close fails closed — a position no longer in the list (scope change, refused
    // read, list cap) has none of its checks, so nothing can be sent for it.
    if (this.liveEditing() && a.type === 'close' && !lcCheck) return false;
    // H2: after an unknown outcome nothing is sent from this dialog until a new check.
    if (this.liveEditing() && this.editInvalidated() && a.type === 'close') return false;
    if (a.type === 'move') return !!this.changePreview()?.canApply;
    if (a.type === 'close') {
      // Only a preview of THIS quantity counts: an edit (valid or not) voids the previous answer.
      const p = this.changePreview();
      return !!p?.canApply && (p.closeLots === null || Math.abs(p.closeLots - a.lots) < 1e-9);
    }
    if (a.type === 'orderEntry') return !!this.entryPreview()?.canApply;
    return true;
  });

  /** The levels an entry move sends (stop and target shifted with it, or kept). */
  readonly entryLevels = computed(() => {
    const a = this.action();
    if (a?.type !== 'orderEntry') return null;
    const levels = movedOrderLevels(a.order, a.to, a.withBrackets, this.precision());
    // L1 (switch on): on the symbol's tick, so the price sent is exactly the price checked.
    const spec = this.liveEditing() ? this.editSpecOrProblem() : null;
    if (!spec || typeof spec === 'string') return levels;
    return snapEntryLevels(levels, spec);
  });

  /** Closing a position or cancelling an order is the destructive kind: red accent and confirm button. */
  readonly actionDanger = computed(() => {
    const t = this.action()?.type;
    return t === 'close' || t === 'cancel' || t === 'ocoCancel';
  });

  readonly applyLabel = computed(() => {
    const a = this.action();
    if (!a) return '';
    // Owner decision 2026-12-26 (switch on): every change to a Real account says so on its confirm button.
    if (this.liveEditing() && isRealAccount(this.dialogAccount())) return 'Apply to real account';
    switch (a.type) {
      case 'move':
      case 'orderMove':
        return 'Send the change';
      case 'orderEntry':
        return 'Move the order';
      case 'close':
        return a.lots < (this.changePreview()?.openLots ?? Infinity)
          ? `Close these ${this.facts() ? quantityWord(this.facts()!) : 'lots'}`
          : 'Close the position';
      case 'cancel':
        return 'Cancel the order';
      case 'ocoCancel':
        return 'Cancel the pair';
    }
  });

  constructor() {
    effect((onCleanup) => {
      const host = this.host();
      if (!host) return;
      onCleanup(host.attachPricePrimitive(this.lines));
    });
    effect(() => this.lines.setLines(this.allLines()));
    // The ladder refuses to move an order while a change sent from here is unsettled (the chart itself reads nothing).
    const shared = inject(ChartPendingService);
    effect(() => shared.pending.set(this.pending()));
    this.destroyRef.onDestroy(() => shared.pending.set([]));

    // P1-E: with the switch on, drags of position and order lines snap to the tick and say old → new.
    effect(() => {
      if (!this.liveEditing()) {
        this.lines.setEditing(null);
        return;
      }
      const spec = this.editSpecOrProblem();
      this.lines.setEditing({
        snap: typeof spec === 'string' ? null : (price) => snapToTick(price, spec),
        dragText: (line, price) => this.dragText(line, price),
      });
    });
    // The switch flipped while a dialog was open: what the dialog checked (or did not) no longer applies — close it, so
    // nothing opened under one set of rules is sent under the other.
    let editingWas = this.liveEditing();
    effect(() => {
      const on = this.liveEditing();
      untracked(() => {
        if (on !== editingWas && this.action()) {
          this.closeAction();
          this.notify.info(
            'Chart order editing was switched ' +
              (on ? 'on' : 'off') +
              ': the open change was dropped.',
          );
        }
        editingWas = on;
      });
    });
    // Review 2 H2: a held change is released after TWO completed reads of its list (the first may have been in flight
    // at the failure). Counted from the page's read sequence, not list references: hiding a layer yields a fresh [].
    effect(() => {
      const positionsRead = this.positionsRead();
      const ordersRead = this.ordersRead();
      untracked(() => {
        const list = this.pending();
        if (!list.some((p) => p.held)) return;
        const next = list.filter(
          (p) => !p.held || !holdReleased(p, p.held.list === 'orders' ? ordersRead : positionsRead),
        );
        if (next.length !== list.length) this.pending.set(next);
      });
    });
    // H2: after two completed positions reads (review 2 M1: the first may be a read already in flight at the failure), a
    // blocked close is released — and its old check is dropped, so a new preview is made after the re-read.
    effect(() => {
      const read = this.positionsRead();
      const blocks = this.closeBlocks();
      if (blocks.size === 0) return;
      untracked(() => {
        const released = [...blocks].filter(([, at]) => read >= at + 2).map(([id]) => id);
        if (released.length === 0) return;
        const next = new Map(blocks);
        released.forEach((id) => next.delete(id));
        this.closeBlocks.set(next);
        const a = this.action();
        if (a?.type === 'close' && released.includes(a.positionId)) {
          ++this.previewSeq;
          this.previewLoading.set(false);
          this.changePreview.set(null);
        }
      });
    });
    const editTick = setInterval(() => {
      if (this.liveEditing()) this.editClock.set(Date.now());
      if (this.manualTicketVisible()) this.quoteTick.update((n) => n + 1);
    }, 1_000);
    this.destroyRef.onDestroy(() => {
      clearInterval(editTick);
      this.clearRecheckTimer();
    });

    // The parent owns the preview. A removed ticket can no longer emit through its output.
    effect(() => {
      if (!this.manualTicketVisible()) this.ticketPreview.set(null);
    });

    // A ladder click on an exchange-traded symbol opens the venue ticket (never on an MT5 symbol: no venue instrument).
    let consumed = this.venueBus.request()?.seq ?? 0;
    effect(() => {
      const r = this.venuePrefill();
      if (!r || r.seq <= consumed || !this.venueInstrument()) return;
      consumed = r.seq;
      untracked(() => this.open.set(true));
    });

    // A new symbol is a new ticket: brackets priced for EURUSD mean nothing on USDJPY.
    effect(() => {
      this.symbol();
      untracked(() => {
        const s = this.ticket();
        this.ticket.set({ ...DEFAULT_TICKET, accountId: s.accountId, mode: s.mode });
        this.ticketPreview.set(null);
        this.closeAction();
      });
    });

    // "Stage…" (DR-I9): the position tool's side and levels in a PAPER ticket at market — nothing is sent until
    // Submit. Its drawn entry is kept for "At price" (a live pending order).
    effect(() => {
      const pf = this.prefill();
      if (!pf) return;
      untracked(() => {
        const s = this.ticket();
        this.ticket.set({
          ...s,
          direction: pf.direction,
          atMarket: true,
          entry: pf.entry,
          stop: pf.stop,
          target: pf.target,
          mode: 'Paper',
        });
        this.open.set(true);
      });
    });

    // The open OCO pairs, re-read when the symbol, the scope or the trade layer's orders change.
    effect(() => {
      const symbol = this.symbol();
      this.accountIds();
      this.orders();
      untracked(() => this.loadOcoGroups(symbol));
    });

    const poll = setInterval(() => this.pollPending(), PENDING_POLL_MS);
    this.destroyRef.onDestroy(() => clearInterval(poll));
  }

  // ── Lines ─────────────────────────────────────────────────────────────────

  private onLineMoved(move: TradeLineMove): void {
    const { line, price } = move;
    if (line.kind.startsWith('ticket')) {
      this.ticket.update((s) => moveTicketLine(s, line.kind, price));
      return;
    }
    if (this.liveEditing()) {
      this.onLiveLineMoved(line, price);
      return;
    }
    if ((line.kind === 'positionStop' || line.kind === 'positionTarget') && line.refId != null) {
      const p = this.positions().find((x) => x.id === line.refId);
      if (!p) return;
      const long = isLong(p.direction);
      const q = this.quote();
      const kind = line.kind === 'positionStop' ? 'stop' : 'target';
      // An old quote decides nothing. The engine checks a stop itself (without a price it only lets it move away), so a
      // stop is still asked for; a target passes there unchecked when it has no price either, so that one waits.
      const old = q && oldQuoteProblem(q, Date.now());
      const trigger = q && !old ? (long ? q.bid : (q.ask ?? q.bid)) : null;
      const problem =
        old && kind === 'target'
          ? `${old} The engine may not be able to check a target either, so it was not moved. Wait for a new price, then try again.`
          : dragSideProblem(line.kind, long, price, trigger);
      if (problem) {
        this.notify.warning(problem);
        return;
      }
      this.openAction({
        type: 'move',
        kind,
        positionId: p.id,
        from: line.price,
        to: price,
        preview: null,
        unchecked: old
          ? `${old} The engine checks this stop against its own price; without one it only lets the stop move further away.`
          : undefined,
      });
      this.loadChangePreview(p.id, kind === 'stop' ? { stopLoss: price } : { takeProfit: price });
      return;
    }
    if (line.kind === 'orderPrice' && line.refId != null) {
      const o = this.orders().find((x) => x.id === line.refId);
      if (!o) return;
      this.openAction({
        type: 'orderEntry',
        order: o,
        from: line.price,
        to: price,
        withBrackets: true,
      });
      this.loadEntryPreview();
      return;
    }
    if ((line.kind === 'orderStop' || line.kind === 'orderTarget') && line.refId != null) {
      const o = this.orders().find((x) => x.id === line.refId);
      if (!o) return;
      const problem = dragSideProblem(line.kind, String(o.orderType) === 'Buy', price, o.price);
      if (problem) {
        this.notify.warning(problem);
        return;
      }
      this.openAction({
        type: 'orderMove',
        kind: line.kind,
        order: o,
        from: line.price,
        to: price,
      });
    }
  }

  /** The dragged line's chip with the switch on: "SL 1.09700 → 1.09750 · 5.0 pips". */
  private dragText(line: TradeLine, price: number): string {
    const d = this.precision();
    const f = this.facts();
    const dist = f ? ` · ${formatFactsDistance(f, Math.abs(price - line.price))}` : '';
    return `${line.label} ${line.price.toFixed(d)} → ${price.toFixed(d)}${dist}`;
  }

  /**
   * P1-E: a drop with the switch on. The dialog always opens and shows the old and new values; the chart's own checks
   * (tick, side of the market, side of the entry) are listed there and, while one fails, nothing is asked of the engine
   * and Apply stays off.
   */
  private onLiveLineMoved(line: TradeLine, price: number): void {
    if (line.refId == null) return;
    this.editInvalidated.set(null);
    this.editBasis.set(null);
    if (line.kind === 'positionStop' || line.kind === 'positionTarget') {
      const p = this.positions().find((x) => x.id === line.refId);
      if (!p) return;
      const kind = line.kind === 'positionStop' ? 'stop' : 'target';
      this.openAction({
        type: 'move',
        kind,
        positionId: p.id,
        from: line.price,
        to: price,
        preview: null,
      });
      this.recheck();
      return;
    }
    if (line.kind === 'orderPrice') {
      const o = this.orders().find((x) => x.id === line.refId);
      if (!o) return;
      this.openAction({
        type: 'orderEntry',
        order: o,
        from: line.price,
        to: price,
        withBrackets: true,
      });
      this.recheck();
      return;
    }
    if (line.kind === 'orderStop' || line.kind === 'orderTarget') {
      const o = this.orders().find((x) => x.id === line.refId);
      if (!o) return;
      this.openAction({
        type: 'orderMove',
        kind: line.kind,
        order: o,
        from: line.price,
        to: price,
      });
      this.recheck();
    }
  }

  /**
   * P1-E: (re)runs the check of the edit in the dialog — the engine's preview for a position's stop / target and an
   * order's entry, the chart's own for an order's stop / target — and records what it was made against. Asks the engine
   * nothing while one of the chart's checks fails.
   */
  recheck(): void {
    this.clearRecheckTimer();
    const a = this.action();
    const le = this.liveEdit();
    if (!a || !le) return;
    ++this.previewSeq;
    this.previewLoading.set(false);
    this.editBasis.set(null);
    this.editInvalidated.set(null);
    this.actionError.set(null);
    this.changePreview.set(null);
    this.entryPreview.set(null);
    if (le.problems.length > 0) return;
    const basis = (): EditBasis => {
      const cur = this.liveEdit();
      return {
        target:
          a.type === 'move'
            ? positionKey(this.positions().find((x) => x.id === a.positionId))
            : 'order' in a
              ? orderKey(this.orders().find((x) => x.id === a.order.id))
              : null,
        scope: scopeKey(this.accountIds()),
        price: cur ? basisPrice(cur.kind, cur.long, this.quote()) : null,
        at: Date.now(),
      };
    };
    if (a.type === 'move') {
      const b = basis();
      this.loadChangePreview(
        a.positionId,
        a.kind === 'stop' ? { stopLoss: a.to } : { takeProfit: a.to },
        () => this.editBasis.set(b),
      );
    } else if (a.type === 'orderEntry') {
      const b = basis();
      this.loadEntryPreview(() => this.editBasis.set(b));
    } else if (a.type === 'orderMove') {
      // No engine preview exists for a working order's stop / target: the chart's checks are the check.
      this.editBasis.set(basis());
    }
  }

  /**
   * P1-E: the proposed level typed in the dialog. It snaps to the tick, voids the current check at once (Apply goes off)
   * and the check runs again once typing pauses.
   */
  setProposedLevel(raw: string): void {
    const a = this.action();
    if (
      !this.liveEditing() ||
      !a ||
      (a.type !== 'move' && a.type !== 'orderMove' && a.type !== 'orderEntry')
    )
      return;
    const v = raw.trim() === '' ? Number.NaN : Number(raw);
    const spec = this.editSpecOrProblem();
    const to = typeof spec !== 'string' && Number.isFinite(v) && v > 0 ? snapToTick(v, spec) : v;
    if (to === a.to) return;
    this.action.set({ ...a, to });
    ++this.previewSeq;
    this.previewLoading.set(false);
    this.editBasis.set(null);
    this.editInvalidated.set(null);
    this.actionError.set(null);
    this.changePreview.set(null);
    this.entryPreview.set(null);
    this.clearRecheckTimer();
    this.recheckTimer = setTimeout(() => {
      this.recheckTimer = null;
      this.recheck();
    }, LEVEL_RECHECK_DEBOUNCE_MS);
  }

  private clearRecheckTimer(): void {
    if (this.recheckTimer !== null) clearTimeout(this.recheckTimer);
    this.recheckTimer = null;
  }

  /** H2 / L2: asks the engine again about the close in the dialog (its quantity as it stands). */
  recheckClose(): void {
    const a = this.action();
    if (a?.type !== 'close' || !this.liveEditing()) return;
    if (this.liveClose()?.busy) return;
    this.editInvalidated.set(null);
    this.actionError.set(null);
    this.changePreview.set(null);
    this.loadChangePreview(a.positionId, { closeLots: a.lots });
  }

  dismissRecord(correlationId: string): void {
    // M4: dismissing a timed-out change stops waiting for it (and unblocks its line). A held change (unknown outcome)
    // keeps its hold until its reads have happened: only the display record goes.
    if (this.pending().some((p) => p.correlationId === correlationId && !p.held)) {
      this.pending.update((list) => list.filter((p) => p.correlationId !== correlationId));
      this.closeExpectations.delete(correlationId);
      this.changed.emit();
    }
    this.editRecords.update((list) => list.filter((r) => r.correlationId !== correlationId));
  }

  private recordEdit(correlationId: string, state: EditState, detail: string | null = null): void {
    if (!this.liveEditing()) return;
    this.editRecords.update((list) =>
      list.map((r) =>
        r.correlationId === correlationId ? { ...r, state, detail, at: Date.now() } : r,
      ),
    );
  }

  private onLineClicked(line: TradeLine): void {
    if (line.kind === 'positionEntry' && line.refId != null) {
      const p = this.positions().find((x) => x.id === line.refId);
      if (!p) return;
      this.openAction({ type: 'close', positionId: p.id, lots: p.openLots, preview: null });
      this.loadChangePreview(p.id, { closeLots: p.openLots });
      return;
    }
    if (line.kind === 'orderPrice' && line.refId != null) {
      const o = this.orders().find((x) => x.id === line.refId);
      // A leg of an OCO pair is cancelled as the pair (cancelling one leg alone would end the pair anyway).
      const pair = o ? ocoOrderIndex(this.ocoGroups()).get(o.id) : undefined;
      if (pair) this.openAction({ type: 'ocoCancel', group: pair });
      else if (o) this.openAction({ type: 'cancel', order: o });
      return;
    }
    if (line.kind === 'ocoLeg' && line.refId != null) {
      const g = this.ocoGroups().find((x) => x.id === line.refId);
      if (g) this.openAction({ type: 'ocoCancel', group: g });
    }
  }

  private ocoSeq = 0;
  private loadOcoGroups(symbol: string): void {
    const ids = this.accountIds();
    const seq = ++this.ocoSeq;
    this.trading
      .ocoGroups(symbol, ids.length === 1 ? ids[0] : null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq === this.ocoSeq) this.ocoGroups.set(res?.status && res.data ? res.data : []);
        },
        error: () => {
          /* no pairs drawn; the next refresh tries again */
        },
      });
  }

  // ── The confirm dialog ────────────────────────────────────────────────────

  private openAction(a: ChartAction): void {
    this.action.set(a);
    this.changePreview.set(null);
    this.entryPreview.set(null);
    this.actionError.set(null);
    const el = this.actionDialog()?.nativeElement;
    if (el && !el.open) el.showModal();
  }

  closeAction(): void {
    this.clearRecheckTimer();
    this.editBasis.set(null);
    this.editInvalidated.set(null);
    this.action.set(null);
    this.changePreview.set(null);
    this.entryPreview.set(null);
    const el = this.actionDialog()?.nativeElement;
    if (el?.open) el.close();
  }

  private previewSeq = 0;
  private loadChangePreview(
    positionId: number,
    change: { stopLoss?: number; takeProfit?: number; closeLots?: number },
    onPreview?: () => void,
  ): void {
    const seq = ++this.previewSeq;
    this.previewLoading.set(true);
    this.trading
      .positionChangePreview(positionId, change)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq !== this.previewSeq) return;
          this.previewLoading.set(false);
          if (res?.status && res.data) {
            this.changePreview.set(res.data);
            // L2: what a close's check was made against (its age, the position, the scope).
            if (change.closeLots != null)
              this.closeCheck.set({
                at: Date.now(),
                target: positionKey(this.positions().find((x) => x.id === positionId)),
                scope: scopeKey(this.accountIds()),
              });
            onPreview?.();
          } else this.actionError.set(res?.message || 'The engine could not check the change.');
        },
        error: () => {
          if (seq !== this.previewSeq) return;
          this.previewLoading.set(false);
          this.actionError.set('The engine did not answer the check.');
        },
      });
  }

  /** Asks the engine about the entry move in the dialog (its levels as they stand now). */
  private loadEntryPreview(onPreview?: () => void): void {
    const a = this.action();
    const levels = this.entryLevels();
    if (a?.type !== 'orderEntry' || !levels) return;
    const seq = ++this.previewSeq;
    this.entryPreview.set(null);
    this.actionError.set(null);
    this.previewLoading.set(true);
    this.trading
      .orderEntryMovePreview(a.order.id, levels)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq !== this.previewSeq) return;
          this.previewLoading.set(false);
          if (res?.status && res.data) {
            this.entryPreview.set(res.data);
            onPreview?.();
          } else this.actionError.set(res?.message || 'The engine could not check the move.');
        },
        error: () => {
          if (seq !== this.previewSeq) return;
          this.previewLoading.set(false);
          this.actionError.set('The engine did not answer the check.');
        },
      });
  }

  setWithBrackets(withBrackets: boolean): void {
    const a = this.action();
    if (a?.type !== 'orderEntry' || a.withBrackets === withBrackets) return;
    this.action.set({ ...a, withBrackets });
    if (this.liveEditing()) this.recheck();
    else this.loadEntryPreview();
  }

  setCloseLots(raw: string): void {
    const a = this.action();
    if (a?.type !== 'close') return;
    // Whatever was typed, the previous answer no longer describes the dialog: drop it (and any
    // check still in flight) so Apply stays off until a valid quantity has been re-checked.
    ++this.previewSeq;
    this.previewLoading.set(false);
    this.changePreview.set(null);
    const lots = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(lots) || lots <= 0) {
      this.actionError.set(`Enter a positive ${this.qtyWordTitle().toLowerCase()} to close.`);
      return;
    }
    const qty = this.closeQuantity(a.positionId, lots);
    if (qty === null) {
      this.actionError.set(this.closeStepProblem(lots));
      return;
    }
    this.actionError.set(null);
    this.action.set({ ...a, lots: qty });
    this.loadChangePreview(a.positionId, { closeLots: qty });
  }

  /**
   * What a close of `requested` sends (UI04): the whole position as the engine holds it when `requested` reaches it,
   * else `requested` floored to the instrument's quantity step at the step's decimals — 0.012 BTC on a 0.001 step,
   * 0.015 lots on a 0.001 MT5 step (the old 2-decimal rounding sent 0.01 / 0.02). Null when it is below one step or
   * the step is not known.
   */
  closeQuantity(positionId: number, requested: number): number | null {
    const open = this.positions().find((x) => x.id === positionId)?.openLots ?? null;
    if (open !== null && open > 0 && requested >= open - 1e-12) return open;
    const f = this.facts();
    return f ? snapQuantityDown(f, requested) : null;
  }

  private closeStepProblem(requested: number): string {
    const f = this.facts();
    if (!f?.quantityStep)
      return `The quantity step of ${this.symbol()} is not known yet: close the whole position, or wait.`;
    return `${requested} is below one step (${f.quantityStep} ${quantityWord(f, f.quantityStep)}).`;
  }

  /** A working order's new stop / target distance from its entry, in the instrument's unit ("—" when not known). */
  orderDistanceText(a: Extract<ChartAction, { type: 'orderMove' }>): string {
    const f = this.facts();
    return f ? formatFactsDistance(f, Math.abs(a.to - a.order.price)) : '—';
  }

  apply(): void {
    const a = this.action();
    if (!a || !this.canApply()) return;
    // P1-E: the checks run once more at the moment of sending, on the state as it is now.
    if (this.liveEditing()) {
      this.editClock.set(Date.now());
      const le = this.liveEdit();
      if (le && (le.problems.length > 0 || le.stale !== null || le.accountProblem)) {
        this.actionError.set(
          le.problems[0] ?? le.accountProblem ?? `${le.stale} Check it again before sending.`,
        );
        return;
      }
      const cg = this.cancelGate();
      if (cg?.problem) {
        this.actionError.set(cg.problem);
        return;
      }
      const lc = this.liveClose();
      if (a.type === 'close' && !lc) {
        this.actionError.set(
          'This position is no longer in the chart’s list (the scope or the list changed), so nothing was sent.',
        );
        return;
      }
      if (lc && (lc.accountProblem || lc.busy || lc.problems.length > 0 || lc.stale !== null)) {
        this.actionError.set(
          lc.accountProblem ??
            lc.problems[0] ??
            (lc.busy
              ? 'A close of this position is pending.'
              : `${lc.stale} Check it again before sending.`),
        );
        return;
      }
    }
    const cid = newCorrelationId();
    this.sending.set(true);
    switch (a.type) {
      case 'move':
        this.send(
          this.trading.modifyPosition(
            a.positionId,
            a.kind === 'stop' ? a.to : null,
            a.kind === 'target' ? a.to : null,
            cid,
          ),
          {
            correlationId: cid,
            kind: a.kind,
            refId: a.positionId,
            price: a.to,
            label: a.kind === 'stop' ? 'SL' : 'TP',
          },
        );
        return;
      case 'orderMove':
        this.send(
          this.trading.modifyOrder(
            a.order.id,
            a.kind === 'orderStop' ? a.to : null,
            a.kind === 'orderTarget' ? a.to : null,
            cid,
          ),
          {
            correlationId: cid,
            kind: a.kind,
            refId: a.order.id,
            price: a.to,
            label: a.kind === 'orderStop' ? 'O·SL' : 'O·TP',
          },
        );
        return;
      case 'orderEntry': {
        const levels =
          this.entryLevels() ?? movedOrderLevels(a.order, a.to, a.withBrackets, this.precision());
        this.send(this.trading.moveOrderEntry(a.order.id, levels, cid), {
          correlationId: cid,
          kind: 'orderEntry',
          refId: a.order.id,
          price: levels.price,
          label: 'Entry',
        });
        return;
      }
      case 'close': {
        const p = this.changePreview();
        const qty = this.closeQuantity(a.positionId, a.lots);
        if (!p || p.triggerPrice === null || qty === null) {
          this.sending.set(false);
          if (qty === null) this.actionError.set(this.closeStepProblem(a.lots));
          // Review 2 L4 (switch on): never silent.
          else if (this.liveEditing()) this.actionError.set(NO_CLOSE_PRICE_TEXT);
          return;
        }
        this.send(this.trading.closePosition(a.positionId, p.triggerPrice, qty, cid), {
          correlationId: cid,
          kind: 'close',
          refId: a.positionId,
          price: p.entry,
          label: `Closing ${a.lots}`,
        });
        return;
      }
      case 'ocoCancel':
        this.trading
          .cancelOco(a.group.id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (res) => {
              this.sending.set(false);
              const open = res ? ocoNotSettled(res) : null;
              if (!res?.status && !open) {
                this.actionError.set(res?.message || 'The engine refused to cancel the pair.');
                return;
              }
              this.closeAction();
              // Recorded, but a leg still works: the engine keeps trying, and it is not done.
              if (open) this.notify.warning(open);
              else this.notify.success(res.message || `OCO pair #${a.group.id}: cancelling.`);
              this.changed.emit();
              this.loadOcoGroups(this.symbol());
            },
            error: (e: unknown) => {
              this.sending.set(false);
              this.actionError.set(
                definiteRefusal(e) ??
                  'The engine did not answer: the pair may or may not have been cancelled. Check both legs before trying again.',
              );
              this.changed.emit();
              this.loadOcoGroups(this.symbol());
            },
          });
        return;
      case 'cancel':
        this.send(this.trading.cancelOrder(a.order.id, cid), {
          correlationId: cid,
          kind: 'cancel',
          refId: a.order.id,
          price: a.order.price,
          label: 'Cancelling',
        });
    }
  }

  /** Sends one change; a sent one stays pending (faded line) until the EA answers. A refusal sends nothing. */
  private send(
    request: ReturnType<ManualTradingService['modifyPosition']>,
    change: {
      correlationId: string;
      kind: PendingKind;
      refId: number;
      price: number;
      label: string;
    },
  ): void {
    const edit = this.liveEditing() ? this.liveEdit() : null;
    const close = this.liveEditing() ? this.liveClose() : null;
    const live = edit || (close && change.kind === 'close') ? true : false;
    if (close && change.kind === 'close')
      this.closeExpectations.set(change.correlationId, {
        positionId: close.positionId,
        before: close.open,
        lots: close.lots,
      });
    if (live)
      this.editRecords.update((list) => [
        {
          correlationId: change.correlationId,
          text: edit
            ? `${edit.label} ${edit.from.toFixed(this.precision())} → ${change.price.toFixed(this.precision())}`
            : `Close ${this.qtyText(close!.lots)} of ${this.qtyText(close!.open)}`,
          state: 'sending',
          detail: null,
          at: Date.now(),
        },
        ...list.slice(0, 4),
      ]);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.sending.set(false);
        if (!res?.status) {
          // Refused before anything was sent (the stop guard, no EA, a closed market): the line stays where it was.
          this.actionError.set(res?.message || 'The engine refused the change.');
          if (live) {
            this.recordEdit(change.correlationId, 'refused', res?.message || null);
            // Nothing optimistic is kept: the check is dropped and must be made again.
            this.editBasis.set(null);
            this.closeExpectations.delete(change.correlationId);
          }
          this.changed.emit();
          return;
        }
        if (live && change.kind === 'close' && res.data === 'AlreadyClosing') {
          // H2: the engine skipped it — an earlier close of this position is still waiting for the EA. Not a success.
          this.closeAction();
          this.closeExpectations.delete(change.correlationId);
          this.recordEdit(change.correlationId, 'skipped', res.message || null);
          this.notify.warning('Skipped: a close of this position is already pending.');
          this.changed.emit();
          return;
        }
        this.closeAction();
        if (res.responseCode === '01') {
          // Engine-side only (no broker ticket yet): nothing to wait for.
          this.notify.warning(res.message || 'Changed in the engine only.');
          if (live) this.recordEdit(change.correlationId, 'savedEngine', res.message || null);
          this.changed.emit();
          return;
        }
        this.pending.update((list) => [...list, { ...change, startedAt: Date.now() }]);
        if (live) this.recordEdit(change.correlationId, 'waiting');
        this.changed.emit();
      },
      error: () => {
        this.sending.set(false);
        if (live) {
          // The request may or may not have reached the engine: never claim either, re-read the engine's record,
          // and require a new check before anything else is sent from this dialog.
          this.actionError.set(
            "The engine did not answer: the change may or may not have been applied. The chart re-reads the engine's record; check the position, then check again before sending.",
          );
          this.editInvalidated.set('The outcome of the last send is unknown.');
          this.recordEdit(change.correlationId, 'unknown');
          this.closeExpectations.delete(change.correlationId);
          if (change.kind === 'close') {
            // H2: no close of this position until the positions are read again AND a new preview is made.
            this.changePreview.set(null);
            this.closeBlocks.update((m) => new Map(m).set(change.refId, this.positionsRead()));
            // Review 2 M1: the dialog closes — a partial close must not become a full one after the re-read.
            this.closeAction();
          }
          this.changed.emit();
          return;
        }
        this.actionError.set('The change was not sent — the engine did not answer.');
      },
    });
  }

  // ── Pending until the EA answers ──────────────────────────────────────────

  private polling = false;
  private pollPending(): void {
    const now = Date.now();
    const all = this.pending();
    if (all.length === 0 || this.polling) return;
    if (this.liveEditing()) {
      // M4: a change past the wait stays pending — its line stays blocked — until command-status reports an outcome or
      // the operator dismisses it.
      const expired = newlyTimedOut(all, now);
      if (expired.length > 0) {
        const ids = new Set(expired.map((p) => p.correlationId));
        this.pending.set(all.map((p) => (ids.has(p.correlationId) ? { ...p, timedOut: true } : p)));
        expired.forEach((p) => this.recordEdit(p.correlationId, 'timedOut'));
        this.notify.warning(
          'No answer from the EA within two minutes: the change is still queued for it, and its line stays blocked until it answers or you dismiss it.',
        );
      }
      this.pollEach(this.pending());
      return;
    }
    const live = livePending(all, now);
    if (live.length !== all.length) {
      for (const p of all) if (!live.includes(p)) this.recordEdit(p.correlationId, 'timedOut');
      this.pending.set(live);
      this.notify.warning(
        'No answer from the EA within two minutes: the change is still queued for it. Check the position before changing it again.',
      );
      this.changed.emit();
    }
    this.pollEach(live);
  }

  private pollEach(all: readonly PendingChange[]): void {
    // A held change (unknown outcome) is not polled: it waits for the lists to be read again.
    const live = all.filter((p) => !p.held);
    this.polling = live.length > 0;
    let remaining = live.length;
    for (const p of live) {
      this.trading
        .commandStatus(p.correlationId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (res) => {
            const v = commandVerdict(res, p.startedAt, Date.now());
            if (v.kind === 'engineOnly') this.settle(p, true, null, true);
            else if (v.kind !== 'waiting') this.settle(p, v.kind === 'applied', v.result);
            if (--remaining === 0) this.polling = false;
          },
          error: () => {
            if (--remaining === 0) this.polling = false;
          },
        });
    }
  }

  private settle(
    p: PendingChange,
    applied: boolean,
    result: string | null,
    engineOnly = false,
  ): void {
    this.pending.update((list) => list.filter((x) => x.correlationId !== p.correlationId));
    const expectation = this.closeExpectations.get(p.correlationId);
    this.closeExpectations.delete(p.correlationId);
    if (engineOnly && this.liveEditing()) {
      // M5: no EA command and no broker order: saved in the engine only, never "confirmed by the EA".
      this.recordEdit(p.correlationId, 'savedEngine');
      this.notify.warning(`${p.label}: saved in the engine (no broker order).`);
      this.changed.emit();
      return;
    }
    if (applied && expectation && this.liveEditing()) {
      // C21: the EA's "done" is not declared until the engine's position agrees with it.
      this.reconcileClose(p, expectation, result);
      return;
    }
    if (!applied && this.liveEditing() && unknownFailure(result)) {
      // Review 2 H2: a timeout, a restart or a bare "Execution failed" is not a refusal — the outcome is unknown.
      const fullClose =
        p.kind === 'close' && !!expectation && expectation.lots >= expectation.before - 1e-9;
      this.recordEdit(
        p.correlationId,
        'unknown',
        `${result}. ${
          fullClose
            ? "The engine's record shows the position closed; while the broker still holds it, the engine retries the close automatically."
            : 'Check the position before trying again.'
        }`,
      );
      const orderKind =
        p.kind === 'orderStop' ||
        p.kind === 'orderTarget' ||
        p.kind === 'orderEntry' ||
        p.kind === 'cancel';
      this.pending.update((list) => [
        ...list,
        {
          ...p,
          held: {
            list: orderKind ? 'orders' : 'positions',
            atRead: orderKind ? this.ordersRead() : this.positionsRead(),
          },
        },
      ]);
      this.notify.warning(
        `The outcome is unknown: ${result}. The line stays blocked until the positions are read again.`,
      );
      this.changed.emit();
      return;
    }
    this.recordEdit(p.correlationId, applied ? 'confirmed' : 'refused', applied ? null : result);
    if (applied)
      this.notify.success(
        `${p.label} ${p.kind === 'close' || p.kind === 'cancel' ? 'done' : `at ${p.price}`}: confirmed by the EA.`,
      );
    else
      this.notify.error(
        this.liveEditing()
          ? `The broker refused it${result ? `: ${result}` : ''}. The chart shows the engine's record, which may differ from the broker; check the position.`
          : `The broker refused it${result ? `: ${result}` : ''}. The chart shows what the broker still holds.`,
      );
    this.changed.emit();
  }

  /**
   * C21 / H1: a close the EA confirmed, judged from the broker data in its acknowledgement — never from the engine's
   * position row, which `position/{id}/close` lowered when the close was sent.
   */
  private reconcileClose(
    p: PendingChange,
    e: { positionId: number; before: number; lots: number },
    result: string | null,
  ): void {
    const step = this.facts()?.quantityStep ?? 0.01;
    const r = closeOutcomeFromAck(result, e.before, e.lots, step);
    switch (r.kind) {
      case 'asAsked':
        this.recordEdit(
          p.correlationId,
          'confirmed',
          r.brokerRemaining === 0
            ? 'The broker reports the position closed.'
            : `The broker reports ${this.qtyText(r.brokerRemaining)} still open.`,
        );
        this.notify.success(`${p.label}: confirmed by the broker.`);
        break;
      case 'partial':
        this.recordEdit(
          p.correlationId,
          'partial',
          r.brokerRemaining === null
            ? 'The broker filled the close only in part and did not say how much. Check the position.'
            : `The broker reports ${this.qtyText(r.brokerRemaining)} still open; ${this.qtyText(Math.max(0, e.before - e.lots))} were expected.`,
        );
        this.notify.warning(
          'Only part of the close went through at the broker. Check the position.',
        );
        break;
      case 'unexpected':
        this.recordEdit(
          p.correlationId,
          'unknown',
          `${r.detail} Check the position before closing again.`,
        );
        this.notify.warning(`${r.detail} Check the position.`);
        break;
      case 'unreported':
        this.recordEdit(
          p.correlationId,
          'unverified',
          `The engine's record shows ${this.qtyText(Math.max(0, e.before - e.lots))} open; the broker did not confirm the remaining volume.`,
        );
        break;
    }
    this.changed.emit();
  }

  onSubmitted(result: ManualTradeResult): void {
    this.submitted.emit(result);
    // The ticket keeps its account and mode; its levels belonged to the trade just sent.
    this.ticket.update((s) => ({
      ...DEFAULT_TICKET,
      accountId: s.accountId,
      mode: s.mode,
      direction: s.direction,
    }));
    this.ticketPreview.set(null);
  }
}

function isLong(direction: unknown): boolean {
  const d = String(direction).toLowerCase();
  return d.includes('buy') || d === 'long';
}
