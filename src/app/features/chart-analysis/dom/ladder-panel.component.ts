import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, timeout } from 'rxjs';

import { AuthService } from '@core/auth/auth.service';
import type { ResponseData } from '@core/api/api.types';
import { Permission } from '@core/auth/permissions.generated';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import { appStorage } from '@core/storage/app-storage';
import { ServerClock } from '@core/time/server-clock';
import { NotificationService } from '@core/notifications/notification.service';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';

import { ChartPanelsService } from '../panels/side/chart-panels.service';
import type { AccountStrip, StripOrder } from '../panels/side/chart-panels.types';
import { formatUnits } from '../panels/side/depth';
import {
  FIRST_ATTEMPT_OPEN,
  manualSubmissionWarning,
  ManualTradingService,
  ocoNotSettled,
  SubmissionNotSent,
} from '../trading/manual-trading.service';
import type {
  ManualTradePreview,
  ManualTradeRequest,
  OcoGroup,
  OrderEntryMovePreview,
  TicketMode,
} from '../trading/manual-trading.types';
import { DEFAULT_STOP_ATR, DEFAULT_TARGET_R, firstRefusal } from '../trading/ticket-model';
import { movedOrderLevels, newCorrelationId } from '../trading/position-lines';
import type { LiveQuote } from '../overlays/trade-layer';
import {
  LIVE_ORDER_EDITING_FLAG,
  accountText,
  allowedEditAccounts,
  allowedRealAccounts,
  basisPrice,
  definiteRefusal,
  demoOnlyProblem,
  editProblems,
  editSpec,
  entryMoveRisk,
  isRealAccount,
  orderKey,
  resolveEditAccount,
  scopeKey,
  snapEntryLevels,
  snapToTick,
  staleReason,
  visibleRecords,
  type EditAccount,
  type EditBasis,
} from '../trading/live-order-edit';
import {
  LADDER_LIVE_EDIT_SAFETY_FLAG,
  LadderLiveEditService,
  NoAnswer,
  ladderSafetyOn,
  ocoTarget,
  orderTarget,
  ordersListKey,
  withinAnswerTime,
  type LadderSendOutcome,
} from './ladder-live-edit.service';
import type { NewOrderScope } from './new-order-holds';
import { ocoMayStillWork } from './oco-failure';
import {
  requestMatchesTarget,
  resolveTradeTarget,
  type AccountChoice,
} from '../workspace/linking/trade-target';
import {
  ARM_IDLE_CHOICES,
  LadderArmingService,
  ONE_CLICK_OFF_TEXT,
  armingStaleReason,
} from './ladder-arming.service';
import { LadderAim, type RowsPlace } from './ladder-aim';
import { VenueTicketBus } from '../trading/venue-ticket-bus.service';
import { unitWord, venueInstrumentFor } from '@features/venues/venues.logic';
import { MarketDataApiService } from '@core/realtime/marketdata-api.service';
import { MarketDataStreamService, type MdWatch } from '@core/realtime/marketdata-stream.service';
import { LiveDepthService, type LiveDepth } from '../orderflow/live-depth.service';
import { pickBookStream } from '../orderflow/stream-depth';
import { quoteClientMs } from '../datafeed/live-tick';
import { parseDepth } from '../panels/side/depth';
import { routeBadge, type InstrumentFacts } from '../datafeed/instrument-facts';
import { VenuesApiService } from '@features/venues/venues-api.service';
import type { VenueRoute } from '@features/venues/venues.types';
import { routeKey, routeLine, routeStateOf } from '../trading/venue-route';
import type { MdSource } from '@core/realtime/marketdata.types';
import { ladderQuantityText, ladderQuantityTitle, ladderSourceLabel } from './ladder-source';

const RESOLVING_HINT =
  "Resolving the instrument: nothing is placed until the engine says whether this is an MT5 broker symbol or a venue's.";
import {
  addTicks,
  buildLadder,
  centreIndexFor,
  dropProblem,
  ladderBrackets,
  ladderIntent,
  needsRecentre,
  ocoPairProblem,
  pointSize,
  rowIndex,
  type LadderColumn,
  type LadderIntent,
  type LadderOrder,
  type LadderRow,
} from './ladder-model';
import {
  fxSessionStart,
  ladderOrdersFrom,
  ladderPositionsFrom,
  movedLevels,
} from './ladder-orders';

/** Rows above and below the centre. */
const HALF_ROWS = 20;
/** My orders, signals, positions and OCO pairs are re-read this often while the panel is open. */
const ORDERS_POLL_MS = 3_000;
/** An orders read open for this long is overtaken by the next one: sooner when something was just sent. */
const READ_OVERTAKEN_MS = 6_000;
const REFRESH_OVERTAKES_MS = 3_000;
/**
 * A new order is not started or sent on ladder prices older than this. A price stream sends every change at once and a
 * full book at least every 30 s, so silence can be a quiet market or a stalled feed: the ladder cannot tell which. Liquid
 * symbols rarely go 10 s without a change; the 35 s for which a silent book stays on screen is far too long to trade on.
 */
export const LADDER_PRICE_MAX_AGE_MS = 10_000;
/** The ATR behind the default brackets is re-read this often. */
const ATR_TTL_MS = 5 * 60_000;

/** What the ladder shows: where its book comes from, the book (price → size maps), the quote. */
interface LadderView {
  mode: 'connecting' | 'stream' | 'poll' | 'none';
  sourceId: string | null;
  book: { bids: ReadonlyMap<number, number>; asks: ReadonlyMap<number, number> } | null;
  quote: { bid: number | null; ask: number | null };
  /** When those prices happened (the feed's own UTC time, never the arrival); null without prices. */
  quoteAt: string | number | null;
}

const NO_VIEW: LadderView = {
  mode: 'none',
  sourceId: null,
  book: null,
  quote: { bid: null, ask: null },
  quoteAt: null,
};

/** The account, symbol and digits an action was started on (`ladder-live-edit-safety`): it is sent for those or dropped. */
interface ActionContext {
  accountId: number | null;
  symbol: string;
  digits: number;
  mode: TicketMode;
  /** Counts every change of the above, so "changed and changed back" is a change too. */
  epoch: number;
}

/** What the confirm dialog is about. */
type LadderAction = { ctx?: ActionContext } & (
  | {
      type: 'place';
      request: ManualTradeRequest;
      intent: LadderIntent | null;
      preview: ManualTradePreview | null;
    }
  | {
      type: 'oco';
      legs: [ManualTradeRequest, ManualTradeRequest];
      intents: [LadderIntent, LadderIntent];
      previews: (ManualTradePreview | null)[];
    }
  | {
      type: 'move';
      order: LadderOrder;
      to: number;
      preview: OrderEntryMovePreview | null;
      /** The order's account when the dialog opened (`ladder-live-edit-safety`). */
      accountId?: number | null;
    }
  | { type: 'cancel'; order: LadderOrder }
  | { type: 'arm' }
);

/**
 * The price ladder (DOM) — chart side panel (market-data program, dom-trading). A fixed price grid around the market
 * (re-centre with C or the button; it re-centres itself when the market leaves the middle unless that is switched
 * off): the broker book's size per price (live from the market-data hub, else the 1.5 s polled snapshot — the panel
 * says which), my working orders and pending manual signals in their own columns, my position's average, and the
 * session's tick count per price (ticks, not traded volume: MT5 FX feeds carry none).
 *
 * Trading from it goes through the existing manual-signal path only: a click in the bid column buys at that price
 * (limit; Shift: a sell stop), in the ask column sells (limit; Shift: a buy stop) — a LIVE manual ticket with the
 * ticket's default brackets (1.5 ATR stop, 2R target), previewed by the engine (lots, risk, every gate) in a confirm
 * dialog. One-click trading is an explicit per-session opt-in (default off, visibly ARMED, for one account + symbol).
 * A working order is dragged to another price to move it (order/{id}/move-entry) or cancelled with ×. OCO mode takes
 * two clicks — one buy and one sell leg — and sends them as one pair (`POST order/oco`). Every action is gated on the
 * permission its endpoint enforces; the engine checks again.
 *
 * With `ladder-live-edit-safety` on, moving and cancelling follow the chart's live-edit rules (`live-order-edit.ts`): a
 * move is always confirmed (one-click does not skip it) and passes the chart's account lists, quote, tick and staleness
 * checks; a cancel names its account and is never refused for the account lists or the quote. Both are followed until
 * the EA answers ({@link LadderLiveEditService}).
 *
 * New orders (at a price, at market, OCO, one-click) then pass the order ticket's trade-target guard
 * (`chart-link-trade-guard`) and are for the account, symbol and digits of the click: if one of them changes before the
 * send, the action is dropped with a message. A confirmed order needs no account list, as on the ticket; ONE-CLICK does
 * (the chart's live-edit lists), any other account gets the dialog. A send without an answer is unknown, never "not
 * sent". A missing or malformed switch means on: only an explicit `false` gives the old ladder.
 */
@Component({
  selector: 'app-ladder-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // UF05: any interaction with the ladder is activity (restarts one-click's idle timeout; an expired arming disarms).
  host: { '(pointerdown)': 'onActivity()', '(keydown)': 'onKeydown($event)' },
  imports: [DecimalPipe, ModalA11yDirective],
  template: `
    <div class="lp-head">
      <!-- UI05: which route a click takes, always visible; nothing is placed while the instrument is resolving. -->
      <p class="lp-note" data-testid="ladder-route">
        <span class="lp-route" [class.lp-noroute]="noRoute()">{{ routeLabel() }}</span>
      </p>
      <p class="lp-note" data-testid="ladder-source">
        {{ sourceLabel() }}
      </p>
      @if (notEntitled(); as why) {
        <p class="lp-warn" data-testid="ladder-denied">{{ why }}</p>
      }
      @if (delayedCaption(); as delayed) {
        <p class="lp-note" data-testid="ladder-delayed">{{ delayed }}</p>
      }
      @if (venue(); as v) {
        <!-- Multi-asset WS7 7.6: an exchange-traded instrument — rows on its tick, sizes in its unit, and a click opens
             the venue ticket at that price (the MT5 manual-signal path below does not apply to it). -->
        <p class="lp-note" data-testid="ladder-venue">
          Exchange-traded · tick {{ v.tickSize }} · sizes in {{ venueUnit() }}. A click opens the
          order ticket at that price (bid column: buy, ask column: sell; Shift: stop). One-click and
          OCO are off here.
        </p>
      }
      <div class="lp-controls">
        <label>
          <span class="sr">Account</span>
          <select (change)="setAccount($any($event.target).value)" data-testid="ladder-account">
            <!-- [selected] on the options: a [value] on the select is set before they exist, and shows the first. -->
            <option value="" [selected]="accountId() === null">Account…</option>
            @if (unlistedAccount(); as id) {
              <option [value]="id" [selected]="true">Account #{{ id }} (not available now)</option>
            }
            @for (a of accounts(); track a.id) {
              <option [value]="a.id" [selected]="a.id === accountId()">
                {{ a.accountName || a.accountId }} ({{ a.accountType }})
              </option>
            }
          </select>
        </label>
        <span class="lp-mode" role="group" aria-label="Mode">
          <label
            ><input
              type="radio"
              name="lp-mode"
              [checked]="mode() === 'Paper'"
              (change)="setMode('Paper')"
            />
            Paper</label
          >
          <label
            ><input
              type="radio"
              name="lp-mode"
              [checked]="mode() === 'Live'"
              (change)="setMode('Live')"
              data-testid="ladder-live"
            />
            Live</label
          >
        </span>
      </div>
      <div class="lp-controls">
        <button
          type="button"
          class="lp-mkt buy"
          [disabled]="!canPlace() || inFlight()"
          data-aim="market:Buy"
          (click)="market('Buy', $event)"
          data-testid="ladder-buy-mkt"
        >
          Buy MKT
        </button>
        <button
          type="button"
          class="lp-mkt sell"
          [disabled]="!canPlace() || inFlight()"
          data-aim="market:Sell"
          (click)="market('Sell', $event)"
          data-testid="ladder-sell-mkt"
        >
          Sell MKT
        </button>
        <button
          type="button"
          [class.on]="ocoMode()"
          [disabled]="!canOco()"
          (click)="toggleOco()"
          title="OCO: click two prices — one buy and one sell leg — and send them as one pair"
          data-testid="ladder-oco"
        >
          OCO
          @if (ocoFirst()) {
            <span class="sr">· leg 2…</span>
          }
        </button>
        @if (armedHere()) {
          <button
            type="button"
            class="lp-armed"
            (click)="disarm()"
            data-testid="ladder-armed"
            [title]="
              'Click to disarm. Disarms by itself after ' +
              arming.idleMinutes() +
              ' min without a ladder click, when the tab is hidden, or when the account or the book goes stale.'
            "
          >
            ARMED<span class="sr"> · one-click</span>
          </button>
        } @else {
          <button
            type="button"
            [class.lp-off]="!arming.available"
            [disabled]="!canArm()"
            (click)="askArm()"
            [title]="
              !arming.available
                ? oneClickOffText
                : mode() === 'Live'
                  ? 'Send ladder clicks without a confirmation'
                  : 'One-click trading is for live orders only'
            "
            [attr.aria-describedby]="arming.available ? null : 'ladder-one-click-off'"
            data-testid="ladder-arm"
          >
            One-click
          </button>
        }
        <label title="One-click disarms itself after this long without a ladder click">
          <span class="sr">One-click idle timeout</span>
          <select
            (change)="arming.setIdleMinutes(+$any($event.target).value)"
            data-testid="ladder-arm-idle"
          >
            @for (m of armIdleChoices; track m) {
              <option [value]="m" [selected]="m === arming.idleMinutes()">idle {{ m }} min</option>
            }
          </select>
        </label>
      </div>
      <div class="lp-controls lp-small">
        <label title="Stop distance of a ladder order, in ATRs (the ticket's default)"
          >SL
          <input
            type="number"
            min="0.25"
            step="0.25"
            [value]="stopAtr()"
            (change)="setStopAtr($any($event.target).value)"
          />
          ATR</label
        >
        <label title="Target of a ladder order, in R (0 = none)"
          >TP
          <input
            type="number"
            min="0"
            step="0.5"
            [value]="targetR()"
            (change)="setTargetR($any($event.target).value)"
          />
          R</label
        >
        <label title="Points per row">
          ×<select (change)="setRowTicks($any($event.target).value)" data-testid="ladder-zoom">
            @for (z of zooms; track z) {
              <option [value]="z" [selected]="z === rowTicks()">{{ z }}</option>
            }
          </select>
        </label>
        <label
          ><input
            type="checkbox"
            [checked]="autoCentre()"
            (change)="autoCentre.set($any($event.target).checked)"
          />
          auto</label
        >
        <button
          type="button"
          (click)="recentre()"
          title="Re-centre on the market (C)"
          data-testid="ladder-recentre"
        >
          ⌖
        </button>
      </div>
      @if (!permitted()) {
        <p class="lp-warn">
          You can watch the ladder; trading from it needs the access.trader permission.
        </p>
      }
      <!-- A place of its own at a fixed height: a message must not move the rows. -->
      <div class="lp-say" aria-live="polite" data-testid="ladder-say">
        @if (hint(); as h) {
          <p class="lp-hint" data-testid="ladder-hint">{{ h }}</p>
        } @else if (marketAway()) {
          <p class="lp-hint" data-testid="ladder-away">
            The market has left these rows. Press ⌖ to re-centre.
          </p>
        }
        @if (!armedHere() && arming.lastDisarm(); as d) {
          <p class="lp-note" data-testid="ladder-disarmed">One-click disarmed: {{ d.reason }}.</p>
        }
      </div>
    </div>

    <div
      #grid
      class="lp-grid"
      tabindex="0"
      role="grid"
      aria-label="Price ladder"
      (wheel)="onWheel($event)"
      (keydown)="onKey($event)"
      (pointerup)="onDrop($event)"
      (pointerleave)="cancelDrag()"
      data-testid="ladder-grid"
    >
      <div class="lp-row lp-colhead" role="row">
        <span>Buy</span><span>Bid</span><span>Price</span><span>Ask</span><span>Sell</span
        ><span>Ticks</span>
      </div>
      @for (r of rows(); track r.index) {
        <div
          class="lp-row"
          role="row"
          [attr.data-index]="r.index"
          [class.best-bid]="r.bestBid"
          [class.best-ask]="r.bestAsk"
          [class.spread]="r.inSpread"
          [class.leg]="ocoFirst()?.price === r.price"
        >
          <span class="lp-mine">
            @for (o of r.buys; track o.id + (o.isSignal ? 's' : 'o')) {
              <i
                class="chip buy"
                [class.signal]="o.isSignal"
                [class.oco]="o.ocoGroupId !== null"
                [title]="chipTitle(o)"
                (pointerdown)="startDrag($event, o)"
                >{{ qty(o.lots) }}{{ o.ocoGroupId !== null ? ' ⇄' : ''
                }}<button
                  type="button"
                  class="x"
                  (pointerdown)="$event.stopPropagation()"
                  [attr.data-aim]="cancelAim(o)"
                  (click)="askCancel(o, $event)"
                  [attr.aria-label]="'Cancel ' + chipTitle(o)"
                >
                  ×
                </button></i
              >
            }
          </span>
          <span
            class="lp-cell bid"
            role="gridcell"
            tabindex="-1"
            [attr.data-aim]="'bid:' + r.price"
            (click)="onCell($event, 'bid', r)"
            (keydown.enter)="onCellKey($event, 'bid', r)"
            [attr.data-testid]="'bid-' + r.index"
          >
            <i class="bar" [style.width.%]="r.bidShare * 100"></i
            >{{ r.bidSize ? units(r.bidSize) : '' }}
          </span>
          <span class="lp-price" [class.avg]="r.positions.length > 0">
            {{ r.price | number: fmt() }}
            @for (p of r.positions; track $index) {
              <small class="avg-tag" [class.long]="p.direction === 'Buy'" [title]="qtyTitle(p.lots)"
                >{{ p.direction === 'Buy' ? 'L' : 'S' }} {{ qty(p.lots) }}</small
              >
            }
          </span>
          <span
            class="lp-cell ask"
            role="gridcell"
            tabindex="-1"
            [attr.data-aim]="'ask:' + r.price"
            (click)="onCell($event, 'ask', r)"
            (keydown.enter)="onCellKey($event, 'ask', r)"
            [attr.data-testid]="'ask-' + r.index"
          >
            <i class="bar" [style.width.%]="r.askShare * 100"></i
            >{{ r.askSize ? units(r.askSize) : '' }}
          </span>
          <span class="lp-mine">
            @for (o of r.sells; track o.id + (o.isSignal ? 's' : 'o')) {
              <i
                class="chip sell"
                [class.signal]="o.isSignal"
                [class.oco]="o.ocoGroupId !== null"
                [title]="chipTitle(o)"
                (pointerdown)="startDrag($event, o)"
                >{{ qty(o.lots) }}{{ o.ocoGroupId !== null ? ' ⇄' : ''
                }}<button
                  type="button"
                  class="x"
                  (pointerdown)="$event.stopPropagation()"
                  [attr.data-aim]="cancelAim(o)"
                  (click)="askCancel(o, $event)"
                  [attr.aria-label]="'Cancel ' + chipTitle(o)"
                >
                  ×
                </button></i
              >
            }
          </span>
          <span class="lp-vol"
            ><i class="bar" [style.width.%]="r.tickShare * 100"></i>{{ r.ticks || '' }}</span
          >
        </div>
      }
    </div>
    <p class="lp-foot">
      <!-- Below the rows, so it never moves them. -->
      @if (!arming.available) {
        <strong id="ladder-one-click-off" data-testid="ladder-one-click-off">{{
          oneClickOffText
        }}</strong>
      }
      Ticks = {{ tickNote() }}. Bid column: buy limit (Shift: sell stop) · Ask column: sell limit
      (Shift: buy stop) · drag a chip to move it · × cancels.
    </p>
    @if (shownRecords().length > 0 || shownHolds().length > 0) {
      <ul
        class="lp-records"
        aria-live="polite"
        aria-label="Changes sent from the ladder"
        data-testid="ladder-records"
      >
        @for (rec of shownRecords(); track rec.correlationId) {
          <li [attr.data-state]="rec.state">
            <strong>{{ rec.text }}</strong> · {{ rec.account }}
            @if (rec.real) {
              <strong class="lp-real">REAL ACCOUNT</strong>
            }
            <br />{{ live.stateText(rec) }}
            @if (rec.detail) {
              <br />{{ rec.detail }}
            }
            @if (rec.listKey) {
              <br /><span data-testid="ladder-record-orders">{{
                workingText(rec.listKey, rec.at)
              }}</span>
            }
            @if (rec.state !== 'sending' && rec.state !== 'waiting') {
              <button type="button" (click)="live.dismiss(rec.correlationId)" aria-label="Dismiss">
                ×
              </button>
            }
          </li>
        }
        @for (h of shownHolds(); track h.cid) {
          <li data-state="unknown" data-testid="ladder-hold">
            <strong>{{ h.text }}</strong> still holds new orders.
            @if (clearing() === h.cid) {
              Clear it only if MT5 shows neither this order nor a position from it: otherwise the
              next one may be a second order.
              <button type="button" (click)="clearing.set(null)">Keep it</button>
              <button type="button" (click)="clearHold(h.cid)" data-testid="ladder-hold-confirm">
                Clear it
              </button>
            } @else {
              <button type="button" (click)="clearing.set(h.cid)" data-testid="ladder-hold-clear">
                I have checked MT5, clear this
              </button>
            }
          </li>
        }
      </ul>
    }

    @if (action(); as a) {
      <div
        class="lp-modal"
        role="dialog"
        aria-modal="true"
        appModalA11y
        (dismiss)="closeAction()"
        data-testid="ladder-dialog"
      >
        <div class="lp-dialog">
          @switch (a.type) {
            @case ('place') {
              <h3>
                {{ a.request.mode }} {{ a.request.direction }} {{ a.intent?.kind ?? 'market' }}
                {{ a.request.symbol }}
              </h3>
              @if (newOrderAccount(); as acc) {
                <p data-testid="ladder-order-account">
                  Account: {{ accountText(acc) }} · {{ a.request.symbol }}
                  @if (isRealAccount(acc)) {
                    <strong class="lp-real" data-testid="ladder-real-marker">REAL ACCOUNT</strong>
                  }
                </p>
              }
              <p>
                @if (a.request.entryPrice !== null) {
                  At {{ a.request.entryPrice | number: actionFmt() }} ·
                }
                SL
                {{
                  a.request.stopLoss === null ? 'none' : (a.request.stopLoss | number: actionFmt())
                }}
                · TP
                {{
                  a.request.takeProfit === null
                    ? 'none'
                    : (a.request.takeProfit | number: actionFmt())
                }}
              </p>
              @if (a.preview; as p) {
                <p class="lp-facts">
                  {{ p.lotsAfterRiskCheck ?? p.lots ?? '—' }} lots · risk
                  {{ p.riskMoney === null ? '—' : (p.riskMoney | number: '1.2-2') }}
                  {{ p.account.currency }}
                  @if (p.rewardRisk !== null) {
                    · {{ p.rewardRisk | number: '1.2-2' }}R
                  }
                  · {{ p.account.accountType }} account {{ p.account.accountId }}
                </p>
                <ul class="lp-gates">
                  @for (g of p.gates; track g.key) {
                    @if (!g.passed) {
                      <li [class.fail]="g.blocking">
                        {{ g.blocking ? '✕' : '!' }} {{ g.name }}: {{ g.detail }}
                      </li>
                    }
                  }
                </ul>
              }
            }
            @case ('oco') {
              <h3>Live OCO pair · {{ a.legs[0].symbol }}</h3>
              @if (newOrderAccount(); as acc) {
                <p data-testid="ladder-order-account">
                  Account: {{ accountText(acc) }} · {{ a.legs[0].symbol }}
                  @if (isRealAccount(acc)) {
                    <strong class="lp-real" data-testid="ladder-real-marker">REAL ACCOUNT</strong>
                  }
                </p>
              }
              @for (leg of a.legs; track $index) {
                <p>
                  Leg {{ $index + 1 }}: {{ leg.direction }} at
                  {{ leg.entryPrice | number: actionFmt() }} · SL
                  {{ leg.stopLoss | number: actionFmt() }}
                  @if (a.previews[$index]; as p) {
                    · {{ p.lotsAfterRiskCheck ?? p.lots ?? '—' }} lots
                    @if (!p.canSubmit) {
                      <span class="fail">— {{ p.refusedReason }}</span>
                    }
                  }
                </p>
              }
              <p class="lp-note">When one leg fills, the engine cancels the other.</p>
            }
            @case ('move') {
              <h3>Move the working order</h3>
              @if (safeMove(); as m) {
                <section data-testid="ladder-edit" aria-label="Change to confirm">
                  <p>{{ a.order.direction }} {{ a.order.kind }} {{ qty(a.order.lots) }}</p>
                  <p data-testid="ladder-edit-account">
                    Account: {{ accountText(m.account) }}
                    @if (isRealAccount(m.account)) {
                      <strong class="lp-real" data-testid="ladder-real-marker">REAL ACCOUNT</strong>
                    }
                  </p>
                  <table class="lp-edit">
                    <thead>
                      <tr>
                        <th scope="col"><span class="sr">Value</span></th>
                        <th scope="col">Now</th>
                        <th scope="col">Proposed</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (v of m.values; track v.label) {
                        <tr [attr.data-testid]="'ladder-edit-' + v.key">
                          <th scope="row">{{ v.label }}</th>
                          <td>{{ v.from === null ? 'none' : (v.from | number: actionFmt()) }}</td>
                          <td>
                            <strong>{{
                              v.to === null ? 'none' : (v.to | number: actionFmt())
                            }}</strong>
                          </td>
                        </tr>
                      }
                      @for (k of m.risk; track k.label) {
                        <tr>
                          <th scope="row">{{ k.label }}</th>
                          <td>
                            {{ k.before === null ? '—' : (k.before | number: '1.2-2') }}
                            {{ k.currency }}
                          </td>
                          <td>
                            {{ k.after === null ? '—' : (k.after | number: '1.2-2') }}
                            {{ k.currency }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                  @if (m.problems.length > 0) {
                    <ul
                      class="lp-gates fail"
                      aria-live="assertive"
                      data-testid="ladder-edit-problems"
                    >
                      @for (pr of m.problems; track pr) {
                        <li>{{ pr }}</li>
                      }
                    </ul>
                  } @else if (a.preview && !a.preview.canApply) {
                    <p class="fail" role="alert">{{ a.preview.refusedReason }}</p>
                  } @else if (m.stale) {
                    <p class="fail" role="alert" data-testid="ladder-edit-stale">
                      {{ m.stale }} Check it again before sending.
                    </p>
                  } @else if (m.checked) {
                    <p class="lp-note" data-testid="ladder-edit-checked">
                      Checked against the {{ a.ctx?.symbol ?? symbol() }} specification and the live
                      price. Nothing is sent until you press “{{ confirmLabel() }}”.
                    </p>
                  } @else if (checking()) {
                    <p class="lp-note">Checking with the engine…</p>
                  }
                  @if (!checking() && (m.problems.length > 0 || m.stale || !m.checked)) {
                    <button type="button" (click)="recheckMove()" data-testid="ladder-edit-recheck">
                      Check again
                    </button>
                  }
                </section>
              } @else {
                <p>
                  {{ a.order.direction }} {{ a.order.kind }} {{ a.order.lots }}:
                  {{ a.order.price | number: actionFmt() }} →
                  <strong>{{ a.to | number: actionFmt() }}</strong> (stop and target move with it)
                </p>
                @if (a.preview; as p) {
                  <p class="lp-facts">
                    Stop {{ p.stopDistancePips | number: '1.1-1' }} pips ({{
                      p.stopDistanceAtr | number: '1.2-2'
                    }}
                    ATR)
                  </p>
                  @if (!p.canApply) {
                    <p class="fail">{{ p.refusedReason }}</p>
                  }
                }
              }
            }
            @case ('cancel') {
              <h3>
                {{
                  a.order.ocoGroupId !== null ? 'Cancel the OCO pair' : 'Cancel the working order'
                }}
              </h3>
              <p>
                {{ a.order.direction }} {{ a.order.kind }} at
                {{ a.order.price | number: actionFmt() }}
                @if (a.order.ocoGroupId !== null) {
                  — and the other leg of pair #{{ a.order.ocoGroupId }} (a filled leg stays).
                }
              </p>
              @if (safeCancel(); as c) {
                <p data-testid="ladder-cancel-account">
                  Account: {{ accountText(c.account) }}
                  @if (isRealAccount(c.account)) {
                    <strong class="lp-real" data-testid="ladder-real-marker">REAL ACCOUNT</strong>
                  }
                </p>
                @if (c.block; as why) {
                  <p class="fail" data-testid="ladder-cancel-block">{{ why }}</p>
                }
              }
            }
            @case ('arm') {
              <h3>Arm one-click trading?</h3>
              @if (newOrderAccount(); as acc) {
                <p data-testid="ladder-order-account">
                  Account: {{ accountText(acc) }} · {{ a.ctx?.symbol ?? symbol() }}
                  @if (isRealAccount(acc)) {
                    <strong class="lp-real" data-testid="ladder-real-marker">REAL ACCOUNT</strong>
                  }
                </p>
              }
              <p class="fail">
                Until you disarm it, every click on this ladder sends a LIVE order on account
                {{ accountLabel() }} for {{ symbol() }} without asking. The engine still checks
                every order. It disarms by itself after {{ arming.idleMinutes() }} min without a
                ladder click, when you leave or hide this tab, on a reload, and when the account or
                the book goes stale.
              </p>
            }
          }
          @if (surprise(); as s) {
            <p class="fail" role="alert" data-testid="ladder-dialog-surprise">{{ s }}</p>
          }
          @if (actionError(); as e) {
            <p class="fail" data-testid="ladder-dialog-error">{{ e }}</p>
          }
          @if (busy()) {
            <p class="lp-note">Checking with the engine…</p>
          }
          <div class="lp-actions">
            <button type="button" data-autofocus (click)="closeAction()">Back</button>
            <button
              type="button"
              class="apply"
              [disabled]="!canConfirm()"
              (click)="confirm()"
              data-testid="ladder-confirm"
            >
              {{ confirmLabel() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        font-size: 11px;
        min-height: 0;
      }
      .lp-head {
        padding: 0 8px 4px;
      }
      .lp-note,
      .lp-foot {
        margin: 0 0 4px;
        color: var(--tv-muted, #787b86);
        font-size: 10px;
      }
      .lp-foot {
        padding: 4px 8px;
      }
      .lp-noroute {
        color: #ef5350;
      }
      .lp-warn {
        margin: 2px 0;
        color: #f9a825;
      }
      .lp-say {
        height: 28px;
        overflow-y: auto;
        line-height: 14px;
      }
      .lp-say .lp-note {
        margin: 0;
      }
      .lp-hint {
        margin: 0;
        color: #f23645;
      }
      .lp-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        align-items: center;
        margin-bottom: 4px;
      }
      .lp-controls select,
      .lp-controls input[type='number'] {
        font: inherit;
        max-width: 140px;
      }
      .lp-small input[type='number'] {
        width: 44px;
      }
      .lp-controls button {
        font: inherit;
        padding: 2px 6px;
        border: 1px solid var(--tv-line, #e0e3eb);
        border-radius: 3px;
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .lp-controls button.on {
        background: rgba(156, 39, 176, 0.18);
        border-color: #9c27b0;
      }
      .lp-controls button:disabled {
        opacity: 0.45;
        cursor: default;
      }
      .lp-mkt.buy {
        color: #089981;
      }
      .lp-mkt.sell {
        color: #f23645;
      }
      /* Struck out, not reworded: a wider button would wrap the line and move the rows. */
      .lp-off {
        text-decoration: line-through;
      }
      .lp-armed {
        background: #f23645 !important;
        color: #fff !important;
        font-weight: 700;
        border-color: #f23645 !important;
      }
      .sr {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
      .lp-grid {
        flex: 1;
        min-height: 0;
        overflow: hidden;
        outline: none;
        font-variant-numeric: tabular-nums;
        user-select: none;
      }
      .lp-grid:focus-visible {
        box-shadow: inset 0 0 0 1px #2962ff;
      }
      .lp-row {
        display: grid;
        grid-template-columns: 1fr 1.1fr 1.3fr 1.1fr 1fr 0.8fr;
        height: 17px;
        line-height: 17px;
        border-bottom: 1px solid rgba(120, 123, 134, 0.08);
      }
      .lp-colhead {
        color: var(--tv-muted, #787b86);
        font-size: 10px;
        text-align: center;
      }
      .lp-cell,
      .lp-vol {
        position: relative;
        text-align: right;
        padding: 0 3px;
        cursor: pointer;
      }
      .lp-vol {
        cursor: default;
        color: var(--tv-muted, #787b86);
      }
      .lp-cell:hover {
        outline: 1px solid #2962ff;
      }
      .bar {
        position: absolute;
        top: 1px;
        bottom: 1px;
        right: 0;
        opacity: 0.2;
        pointer-events: none;
      }
      .bid .bar {
        background: #089981;
      }
      .ask .bar {
        background: #f23645;
      }
      .lp-vol .bar {
        background: #787b86;
      }
      .lp-price {
        text-align: center;
      }
      .best-bid .bid,
      .best-bid .lp-price {
        background: rgba(8, 153, 129, 0.16);
      }
      .best-ask .ask,
      .best-ask .lp-price {
        background: rgba(242, 54, 69, 0.16);
      }
      .spread .lp-price {
        color: var(--tv-muted, #787b86);
      }
      .leg .lp-price {
        outline: 1px dashed #9c27b0;
      }
      .avg .lp-price,
      .lp-price.avg {
        font-weight: 700;
      }
      .avg-tag {
        margin-left: 2px;
        color: #f23645;
      }
      .avg-tag.long {
        color: #089981;
      }
      .lp-mine {
        display: flex;
        gap: 2px;
        justify-content: center;
        overflow: hidden;
      }
      .chip {
        font-style: normal;
        padding: 0 3px;
        border-radius: 2px;
        cursor: grab;
        color: #fff;
        white-space: nowrap;
      }
      .chip.buy {
        background: #089981;
      }
      .chip.sell {
        background: #f23645;
      }
      .chip.signal {
        opacity: 0.6;
        cursor: default;
      }
      .chip.oco {
        box-shadow: 0 0 0 1px #9c27b0;
      }
      .chip .x {
        margin-left: 2px;
        padding: 0;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .lp-modal {
        position: fixed;
        inset: 0;
        z-index: 50;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.35);
      }
      .lp-dialog {
        max-width: 380px;
        padding: 12px 14px;
        border: 1px solid var(--border-1, #363a45);
        border-radius: 6px;
        background: var(--surface-1, #1e222d);
        color: var(--text-1, #d1d4dc);
        font-size: 12px;
      }
      .lp-dialog h3 {
        margin: 0 0 6px;
        font-size: 13px;
      }
      .lp-gates {
        list-style: none;
        padding: 0;
        margin: 4px 0;
      }
      .fail {
        color: #ef5350;
      }
      .lp-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 8px;
      }
      .apply {
        background: #2962ff;
        color: #fff;
        border: 0;
        border-radius: 4px;
        padding: 4px 12px;
      }
      .apply:disabled {
        opacity: 0.45;
      }
      .lp-real {
        padding: 1px 6px;
        border-radius: 3px;
        background: #b71c1c;
        color: #fff;
      }
      .lp-edit {
        width: 100%;
        border-collapse: collapse;
        font-variant-numeric: tabular-nums;
      }
      .lp-edit th,
      .lp-edit td {
        padding: 2px 4px;
        text-align: right;
      }
      .lp-edit th[scope='row'] {
        text-align: left;
        font-weight: 500;
      }
      /* Always in sight, over the bottom rows: the rows themselves never move under the pointer. */
      .lp-records {
        position: sticky;
        bottom: 0;
        z-index: 1;
        border-top: 1px solid var(--border-1, #363a45);
        background: var(--surface-1, #1e222d);
        color: var(--text-1, #d1d4dc);
        list-style: none;
        margin: 0;
        padding: 0 8px 8px;
      }
      .lp-records li {
        margin-top: 4px;
        padding: 4px 6px;
        border-left: 3px solid #787b86;
      }
      .lp-records li[data-state='confirmed'] {
        border-left-color: #089981;
      }
      .lp-records li[data-state='refused'],
      .lp-records li[data-state='unknown'],
      .lp-records li[data-state='timedOut'] {
        border-left-color: #ef5350;
      }
    `,
  ],
})
export class LadderPanelComponent {
  private readonly stream = inject(MarketDataStreamService);
  private readonly liveDepth = inject(LiveDepthService);
  private readonly mdApi = inject(MarketDataApiService);
  private readonly panels = inject(ChartPanelsService);
  private readonly trading = inject(ManualTradingService);
  private readonly scope = inject(AccountScopeService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  readonly arming = inject(LadderArmingService);
  private readonly serverClock = inject(ServerClock);
  readonly armIdleChoices = ARM_IDLE_CHOICES;
  /** UF05: when the account strip was last read successfully, and since when the ladder has had no book. */
  private stripOkAt: number | null = null;
  private bookLostSince: number | null = null;
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly symbol = input.required<string>();
  readonly digits = input<number>(5);
  /**
   * The chart's instrument facts (UI05): while they are still resolving no click places or opens anything — an
   * exchange-traded symbol must never get the MT5 one-click path for a moment. Null (no facts given): as before.
   */
  readonly facts = input<InstrumentFacts | null>(null);
  readonly resolving = computed(() => this.facts()?.resolving ?? false);
  /** The chart's live quote with its own time: what a move is checked against (`ladder-live-edit-safety`). */
  readonly quote = input<LiveQuote | null>(null);
  /** The trade-target guard's facts, as the order ticket gets them: the selected pane, Bar Replay, a synthetic series. */
  readonly activePaneId = input<string | null>(null);
  readonly replay = input(false);
  readonly synthetic = input(false);
  /**
   * FR01: an exchange-traded symbol's badge is the ENGINE's route for the ladder's account ("Routes to Coinbase ·
   * BTC-USD", or "No route for this account (why)") — never the catalogue's exchange. MT5 symbols: "MT5 broker" as before.
   */
  private readonly venuesApi = inject(VenuesApiService);
  private readonly routeAnswer = signal<{ key: string; route: VenueRoute } | null>(null);
  private readonly routeError = signal<{ key: string; message: string } | null>(null);
  private readonly routeQuestion = computed(() => routeKey(this.symbol(), this.accountId(), null));
  readonly routeState = computed(() => {
    const key = this.routeQuestion();
    const answer = this.routeAnswer();
    const error = this.routeError();
    return routeStateOf({
      exchangeTraded: this.venue() !== null,
      hasAccount: this.accountId() !== null,
      permitted: this.auth.hasPermission(Permission.AccountsRead),
      answer: answer?.key === key ? answer.route : null,
      error: error?.key === key ? error.message : null,
    });
  });
  readonly noRoute = computed(() => {
    const k = this.routeState().kind;
    return k === 'none' || k === 'unknown';
  });
  readonly routeLabel = computed(() => {
    const f = this.facts();
    if (f?.resolving) return routeBadge(f.route);
    if (this.venue()) return routeLine(this.routeState());
    return f ? routeBadge(f.route) : 'MT5 broker';
  });

  readonly zooms = [1, 2, 5, 10, 25, 50];

  // ── Settings ──────────────────────────────────────────────────────────────
  readonly accountId = signal<number | null>(null);
  readonly mode = signal<TicketMode>('Paper');
  readonly stopAtr = signal(DEFAULT_STOP_ATR);
  readonly targetR = signal(DEFAULT_TARGET_R);
  readonly rowTicks = signal(1);
  readonly autoCentre = signal(true);
  readonly centre = signal<number | null>(null);

  // ── State ─────────────────────────────────────────────────────────────────
  /** The shared market-data hub watch (ticks + book) and the shared live depth (stream-first, 1.5 s poll fallback). */
  private readonly md = signal<MdWatch | null>(null);
  private readonly depth = signal<LiveDepth | null>(null);
  /** The source whose book is shown (its ticks feed the session tick count). */
  private shownSource: string | null = null;
  readonly strip = signal<AccountStrip | null>(null);
  readonly ocoGroups = signal<OcoGroup[]>([]);
  readonly ocoMode = signal(false);
  readonly ocoFirst = signal<LadderIntent | null>(null);
  readonly hint = signal<string | null>(null);
  readonly action = signal<LadderAction | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly busy = signal(false);
  /**
   * A click is being turned into an order (ATR lookup, then — armed — the send itself). Set
   * BEFORE the first await so a double click, or a second click while the engine answers, can
   * never send a second live order; cleared when that click has fully settled.
   */
  readonly inFlight = signal(false);
  private readonly tickCounts = new Map<number, number>();
  readonly tickNote = signal('tick count per price since the panel opened');
  private atr: { key: string; value: number; at: number } | null = null;
  private drag: { order: LadderOrder; ctx: ActionContext } | null = null;

  private readonly gridEl = viewChild<ElementRef<HTMLElement>>('grid');

  readonly accounts = computed(() => {
    const live = this.scope.liveAccounts();
    return live.length > 0 ? live : this.scope.accounts();
  });
  /** The ladder's account when it has left the list: the box must still name it, not show another choice. */
  readonly unlistedAccount = computed(() => {
    const id = this.accountId();
    return id !== null && !this.accounts().some((a) => a.id === id) ? id : null;
  });
  readonly accountLabel = computed(() => {
    const a = this.accounts().find((x) => x.id === this.accountId());
    return a ? `${a.accountName || a.accountId} (${a.accountType})` : '—';
  });
  readonly fmt = computed(() => `1.${this.digits()}-${this.digits()}`);
  private readonly venueBus = inject(VenueTicketBus);
  /** The symbol's exchange-traded instrument, or null for every MT5 symbol (today's ladder, unchanged). */
  readonly venue = computed(() => venueInstrumentFor(this.symbol()));
  readonly venueUnit = computed(() => unitWord(this.venue()?.quantityUnit));
  readonly rowSize = computed(() => {
    const v = this.venue();
    return v && v.tickSize > 0
      ? v.tickSize * this.rowTicks()
      : pointSize(this.digits()) * this.rowTicks();
  });
  /**
   * The ladder's market: the shared hub's freshest book (every change) while the hub delivers one, else the shared
   * live-depth poll (its own fallback while the hub is not delivering), else nothing. Re-read at the hub's ≤ 4 Hz.
   */
  readonly view = computed<LadderView>(() => {
    const md = this.md();
    const depth = this.depth();
    md?.version();
    depth?.snapshot();
    if (!md || !depth) return NO_VIEW;
    const s = this.stream.usable() ? pickBookStream(md.streams(), null, Date.now()) : null;
    if (s) {
      const last = s.ticks.last();
      const fromTick = !!last && last.t >= s.book.t;
      const quote = fromTick
        ? { bid: last.bid, ask: last.ask }
        : { bid: s.book.bestBid(), ask: s.book.bestAsk() };
      const quoteAt = fromTick ? last.t : s.book.t;
      return { mode: 'stream', sourceId: s.sourceId, book: s.book, quote, quoteAt };
    }
    const snap = depth.snapshot();
    if (snap) {
      const d = parseDepth(snap, 50);
      return {
        mode: depth.via() === 'stream' ? 'stream' : 'poll',
        sourceId: snap.sourceId ?? null,
        book: {
          bids: new Map(d.bids.map((l) => [l.price, l.volume] as [number, number])),
          asks: new Map(d.asks.map((l) => [l.price, l.volume] as [number, number])),
        },
        quote: { bid: d.bids[0]?.price ?? null, ask: d.asks[0]?.price ?? null },
        quoteAt: snap.capturedAt,
      };
    }
    const state = md.status().state;
    return {
      ...NO_VIEW,
      mode: state === 'connecting' || state === 'reconnecting' ? 'connecting' : 'none',
    };
  });

  /**
   * "Not entitled" in the engine's words: the hub's refusal or revocation (through the shared entitlement-refusal
   * helper), the polled read's `-403-entitlement`, or — before anything is asked — `md/entitlements/me` saying the
   * broker DOM feed is not licensed.
   */
  /** "Delayed 15 min" when the organisation's licence for this feed is delayed-only (engine WS8 8.3). */
  readonly delayedCaption = computed<string | null>(
    () => this.md()?.status().delayedCaption ?? null,
  );

  readonly notEntitled = computed<string | null>(() => {
    const st = this.md()?.status();
    if (st?.notEntitled) return st.notEntitled;
    const err = this.depth()?.error() ?? null;
    if (err && /entitled/i.test(err)) return err;
    // The broker DOM licence only matters for an MT5 symbol; a venue's book has its own feed (the hub says so).
    if (!this.venue() && this.stream.entitlements.isEntitled('broker-dom') === false)
      return "Your organisation is not entitled to the broker DOM feed ('broker-dom').";
    return null;
  });
  readonly permitted = computed(() => this.auth.hasPermission(Permission.AccessTrader));
  readonly armedHere = computed(() => {
    this.arming.arming();
    return this.arming.isArmedFor(this.accountId(), this.symbol());
  });
  readonly canPlace = computed(() => this.permitted() && this.accountId() !== null);
  readonly canOco = computed(() => this.canPlace() && this.mode() === 'Live');
  readonly canArm = computed(
    () => this.arming.available && this.canPlace() && this.mode() === 'Live',
  );
  readonly oneClickOffText = ONE_CLICK_OFF_TEXT;

  /** UF03: the registry (`md/sources`, cached), to name a venue's book as the venue's — never "one broker's MT5 depth". */
  private readonly mdSources = signal<MdSource[] | null>(null);
  readonly sourceLabel = computed(() => {
    const v = this.view();
    if (!this.md()) return '';
    const src = this.mdSources()?.find((s) => s.sourceId === v.sourceId) ?? null;
    const unit = this.venue() ? this.venueUnit() : (this.facts()?.instrument.baseCurrency ?? null);
    return ladderSourceLabel(v.mode, v.sourceId, src, unit);
  });
  /** UF03: an order / position size in the instrument's unit (MT5: the lot number as before). */
  qty(v: number | null | undefined): string {
    return ladderQuantityText(v, this.facts());
  }
  qtyTitle(v: number | null | undefined): string {
    return ladderQuantityTitle(v, this.facts());
  }

  // ── What the person aims at ({@link LadderAim}) ──

  /** Its times are `performance.now()`: a changed system clock must neither end the wait after a shift nor extend it. */
  private readonly aim = new LadderAim();
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly overGrid = signal(false);
  /** The rows stand still by themselves while the pointer is over them or one-click is armed. */
  private readonly hold = computed(() => this.overGrid() || this.armedHere());
  /** The middle row from when the hold began (or from the first price in it). */
  private readonly heldCentre = linkedSignal<
    { hold: boolean; symbol: string; rowSize: number; priced: boolean },
    number | null
  >({
    source: () => {
      const q = this.view().quote;
      return {
        hold: this.hold(),
        symbol: this.symbol(),
        rowSize: this.rowSize(),
        priced: centreIndexFor(q.bid, q.ask, this.rowSize()) !== null,
      };
    },
    computation: (s, was) => {
      if (!s.hold) return null;
      const kept =
        was?.source.hold && was.source.symbol === s.symbol && was.source.rowSize === s.rowSize;
      if (kept && was.value !== null) return was.value;
      const q = untracked(this.view).quote;
      return centreIndexFor(q.bid, q.ask, s.rowSize);
    },
  });
  /** Held rows that the market has left: said, never corrected under the pointer. */
  readonly marketAway = computed(() => {
    const c = this.centre() ?? this.heldCentre();
    if (c === null || !this.hold() || !this.autoCentre()) return false;
    const q = this.view().quote;
    return needsRecentre(
      { rowSize: this.rowSize(), centerIndex: c, halfRows: HALF_ROWS },
      q.bid,
      q.ask,
    );
  });
  /** In the dialog: it stands for something else than the person aimed at. */
  readonly surprise = signal<string | null>(null);
  private touchPress = false;

  cancelAim(o: LadderOrder): string {
    return `cancel:${o.isSignal ? 'signal' : 'order'}:${o.id}`;
  }

  private aimOf(el: EventTarget | null): string | null {
    const at = el as HTMLElement | null;
    if (!at?.closest || !this.hostEl.nativeElement.contains(at)) return null;
    // While an order is dragged its aim is the row, whatever column or chip lies there.
    if (this.drag) {
      const row = at.closest('[data-index]');
      return row && `drop:${row.getAttribute('data-index')}`;
    }
    return at.closest('[data-aim]')?.getAttribute('data-aim') ?? null;
  }

  /** Reads where the rows stand and what lies under the resting pointer. */
  private lookAtRows(): void {
    const el = this.gridEl()?.nativeElement;
    if (!el) return;
    const row = el.querySelector<HTMLElement>('[data-index]');
    const box = el.getBoundingClientRect();
    const place: RowsPlace = {
      top: box.top,
      left: box.left,
      firstRow: row ? Number(row.dataset['index']) : null,
      rowSize: this.rowSize(),
      rowHeight: row?.offsetHeight ?? 0,
    };
    const at = this.aim.at();
    // Under an open dialog nothing of the ladder can be hit.
    const known = at && !this.action() && typeof document.elementFromPoint === 'function';
    const under = known ? this.aimOf(document.elementFromPoint(at.x, at.y)) : undefined;
    this.aim.look(place, under, performance.now());
  }

  /** The pointer, followed over the whole page: only so is a jump of the page not taken for a movement. */
  private followPointer(): void {
    const moved = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const over = !!this.gridEl()?.nativeElement.contains(e.target as Node | null);
      const near = this.hostEl.nativeElement.contains(e.target as Node | null);
      if (near || this.hold()) this.lookAtRows();
      this.aim.move(e.clientX, e.clientY, this.aimOf(e.target));
      if (over !== this.overGrid()) this.overGrid.set(over);
    };
    const pressed = (e: PointerEvent) => {
      this.touchPress = e.pointerType === 'touch';
      moved(e);
      if (this.touchPress) this.lookAtRows();
      this.aim.press(this.aimOf(e.target), this.touchPress, performance.now());
    };
    const left = () => this.overGrid.set(false);
    const opts = { capture: true, passive: true } as const;
    this.zone.runOutsideAngular(() => {
      document.addEventListener('pointermove', moved, opts);
      document.addEventListener('pointerdown', pressed, opts);
      document.documentElement.addEventListener('pointerleave', left);
    });
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('pointermove', moved, opts);
      document.removeEventListener('pointerdown', pressed, opts);
      document.documentElement.removeEventListener('pointerleave', left);
    });
    // While it matters, every frame: the wait after a shift counts from the shift, not from the click.
    effect((onCleanup) => {
      if (!this.hold()) return;
      let frame = 0;
      const each = () => {
        this.lookAtRows();
        frame = requestAnimationFrame(each);
      };
      this.zone.runOutsideAngular(() => (frame = requestAnimationFrame(each)));
      onCleanup(() => cancelAnimationFrame(frame));
    });
  }

  private refuseAim(target: string, now: number): false {
    this.aim.name(target, now);
    this.hint.set(
      `Nothing sent: the rows moved. Now here: ${this.aimText(target)}. Wait a second, then click again.`,
    );
    return false;
  }

  private aimText(target: string): string {
    const [kind, a, id] = target.split(':');
    if (kind === 'market') return `${a} at market`;
    if (kind === 'cancel') return `cancel ${a} ${id}`;
    if (kind === 'drop') return `row ${(Number(a) * this.rowSize()).toFixed(this.digits())}`;
    return `${kind} ${Number(a).toFixed(this.digits())}`;
  }

  /**
   * True when a click by pointer may act. Armed: only on what was aimed at, otherwise nothing is sent and the ladder
   * says why. With a dialog: it opens, and says that it is for something else. A key press has its own focus: it passes.
   */
  private aimedAt(target: string, e: MouseEvent | null, armed: boolean): boolean {
    this.surprise.set(null);
    if (!e || e.detail === 0) return true;
    this.lookAtRows();
    const now = performance.now();
    if (!armed) {
      if (this.aim.surprises(target, this.touchPress, now)) {
        const was = this.aim.target();
        this.surprise.set(
          `The rows moved. This is for ${this.aimText(target)}` +
            (was && was !== target ? `, not for ${this.aimText(was)}.` : '. Check it.'),
        );
      }
      return true;
    }
    if (!this.aim.clickProblem(target, this.touchPress, now)) return true;
    return this.refuseAim(target, now);
  }

  readonly rows = computed<LadderRow[]>(() => {
    const v = this.view();
    const book = v.book;
    const q = v.quote;
    const rowSize = this.rowSize();
    const centre = this.centre() ?? this.heldCentre() ?? centreIndexFor(q.bid, q.ask, rowSize);
    if (centre === null) return [];
    return buildLadder(
      { rowSize, centerIndex: centre, halfRows: HALF_ROWS },
      this.digits(),
      book,
      ladderOrdersFrom(this.strip(), this.ocoGroups()),
      ladderPositionsFrom(this.strip()),
      this.tickCounts,
      pointSize(this.digits()),
    );
  });

  // ── Moves and cancels under the chart's rules (switch `ladder-live-edit-safety`) ──

  private readonly flags = inject(FeatureFlagsService);
  /** On unless the config says an explicit `false` ({@link ladderSafetyOn}). */
  readonly safety = computed(() => ladderSafetyOn(this.flags.all()[LADDER_LIVE_EDIT_SAFETY_FLAG]));
  private readonly linkGuard = this.flags.watch('chart-link-trade-guard');
  private readonly chartEditing = this.flags.watch(LIVE_ORDER_EDITING_FLAG);
  readonly live = inject(LadderLiveEditService);
  /** The age of the quote and of the check; ticks only while the switch is on. */
  private readonly clock = signal(Date.now());
  private readonly moveBasis = signal<EditBasis | null>(null);
  readonly checking = signal(false);
  private checkSeq = 0;
  readonly accountText = accountText;
  readonly isRealAccount = isRealAccount;
  readonly shownRecords = computed(() =>
    this.safety() ? visibleRecords(this.live.records(), this.clock()) : [],
  );

  readonly shownHolds = computed(() => (this.safety() ? this.live.clearable() : []));
  /** The hold whose "clear" was pressed once. */
  readonly clearing = signal<string | null>(null);
  clearHold(cid: string): void {
    this.clearing.set(null);
    this.live.clearByHand(cid);
  }

  /** The working orders of a record's account and symbol, from a read that started after the record was made. */
  workingText(listKey: string, since: number): string {
    this.clock();
    const [account, symbol] = listKey.split('|');
    if (ordersListKey(this.accountId() ?? 0, this.symbol()) !== listKey)
      return `Working orders: choose account #${account} and ${symbol} on the ladder to see them.`;
    const orders = ladderOrdersFrom(this.strip(), this.ocoGroups());
    if (this.stripOkAt === null || this.stripOkAt < since) return 'Working orders: reading them…';
    if (orders.length === 0)
      return 'Working orders: none in the last read. The engine may still be behind MT5.';
    return `Working orders: ${orders
      .map(
        (o) =>
          `${o.direction} at ${o.price.toFixed(this.digits())} (${o.isSignal ? 'signal' : 'order'} ${o.id}, ${o.status})`,
      )
      .join(' · ')}`;
  }

  /** The move in the dialog, judged now by the chart's gate. Null with the switch off. */
  readonly safeMove = computed(() => {
    const a = this.action();
    if (!this.safety() || a?.type !== 'move') return null;
    const now = this.clock();
    const quote = this.quote();
    const spec = editSpec(this.facts());
    const row = this.stripOrder(a.order.id);
    const long = a.order.direction === 'Buy';
    const moved = movedOrderLevels(a.order, a.to, true, this.digits());
    const levels = typeof spec === 'string' ? moved : snapEntryLevels(moved, spec);
    const account = this.editAccount(
      row?.tradingAccountId ?? a.accountId ?? null,
      a.preview?.accountType ?? null,
    );
    const problems: string[] = [];
    const add = (p: string | null) => p && problems.push(p);
    add(
      this.chartEditing()
        ? this.accountListProblem(account)
        : 'Live order editing is switched off, so an order cannot be moved from the ladder.',
    );
    add(this.live.moveBlock(a.order.id, a.order.ocoGroupId));
    if (row && (row.status !== 'Submitted' || row.executionType === 'Market'))
      add(
        `Only an order working at the broker, with no fill yet, can be moved; this one is ${row.status}.`,
      );
    problems.push(
      ...editProblems(
        {
          kind: 'orderPrice',
          long,
          from: a.order.price,
          to: levels.price,
          quote,
          now,
          executionType: a.order.kind,
          levels,
        },
        spec,
      ),
    );
    const current: EditBasis = {
      target: orderKey(row && { ...row, quantity: row.lots }),
      scope: scopeKey(this.accountId() === null ? [] : [this.accountId()!]),
      price: basisPrice('orderPrice', long, quote),
      at: now,
    };
    const basis = this.moveBasis();
    return {
      account,
      levels,
      values: [
        { key: 'entry', label: 'Entry', from: a.order.price, to: levels.price },
        { key: 'stop', label: 'Stop loss', from: a.order.stopLoss || null, to: levels.stopLoss },
        {
          key: 'target',
          label: 'Take profit',
          from: a.order.takeProfit || null,
          to: levels.takeProfit,
        },
      ],
      risk: a.preview ? entryMoveRisk(a.preview) : [],
      problems,
      current,
      checked: basis !== null,
      stale: basis ? staleReason(basis, current, spec, 'order') : null,
    };
  });

  /** The cancel in the dialog: its account, and whether one is already on its way. Null with the switch off. */
  readonly safeCancel = computed(() => {
    const a = this.action();
    if (!this.safety() || a?.type !== 'cancel') return null;
    return {
      account: this.cancelAccount(a.order),
      block: this.live.cancelBlock(cancelTarget(a.order)),
    };
  });

  private stripOrder(id: number): StripOrder | undefined {
    return this.strip()?.ordersOnSymbol.find((o) => o.id === id);
  }

  private editAccount(id: number | null, previewType: string | null): EditAccount | null {
    return resolveEditAccount(this.scope.accounts(), id, previewType);
  }

  private cancelAccount(o: LadderOrder): EditAccount | null {
    const group =
      o.ocoGroupId === null ? null : this.ocoGroups().find((g) => g.id === o.ocoGroupId);
    const row = o.isSignal ? undefined : this.stripOrder(o.id);
    return this.editAccount(
      group?.tradingAccountId ?? row?.tradingAccountId ?? this.accountId(),
      null,
    );
  }

  // ── New orders: what the click was for, and whether it may still be sent ──

  private epoch = 0;
  private contextKey: string | null = null;
  /** How the ladder's account was chosen (the trade-target guard). The default account counts as the scope's choice. */
  private accountChoice: AccountChoice = 'scope';
  /** The first OCO leg's context: both legs belong to one account and symbol. */
  private ocoCtx: ActionContext | null = null;
  /** The dialog whose request is on its way: it is not dropped or closed until the outcome is known (≤ 20 s). */
  private sendingAction: LadderAction | null = null;

  /** Formats the dialog's prices with the digits the action was started with. */
  readonly actionFmt = computed(() => {
    const d = this.action()?.ctx?.digits;
    return d === undefined ? this.fmt() : `1.${d}-${d}`;
  });

  /** The account the new order (or the arming) in the dialog is FOR, from the request. Null with the switch off. */
  readonly newOrderAccount = computed(() => {
    const a = this.action();
    if (!a || !this.safety()) return null;
    const id =
      a.type === 'place'
        ? a.request.tradingAccountId
        : a.type === 'oco'
          ? a.legs[0].tradingAccountId
          : a.type === 'arm'
            ? (a.ctx?.accountId ?? null)
            : null;
    return id === null ? null : this.editAccount(id, null);
  });

  private context(): ActionContext {
    return {
      accountId: this.accountId(),
      symbol: this.symbol(),
      digits: this.digits(),
      mode: this.mode(),
      epoch: this.epoch,
    };
  }

  /** What changed since the action was started, or null. */
  private contextProblem(ctx: ActionContext | undefined): string | null {
    if (!ctx) return null;
    const now = this.context();
    const what =
      now.symbol !== ctx.symbol
        ? `the symbol changed from ${ctx.symbol} to ${now.symbol}`
        : now.accountId !== ctx.accountId
          ? 'the account changed'
          : now.epoch !== ctx.epoch || now.digits !== ctx.digits || now.mode !== ctx.mode
            ? 'the account, the symbol or the mode changed'
            : null;
    return what && `Nothing was sent: ${what} after you started. Start again.`;
  }

  /** Why a new order may not be started or sent now, or null: the same trade-target guard as the order ticket. */
  private newOrderProblem(
    ctx: ActionContext,
    requests: readonly ManualTradeRequest[] = [],
  ): string | null {
    const changed = this.contextProblem(ctx);
    if (changed) return changed;
    if (!this.permitted()) return 'Trading needs the access.trader permission.';
    if (this.resolving()) return RESOLVING_HINT;
    if (!this.linkGuard()) return null;
    const target = resolveTradeTarget({
      action: 'submit-ticket',
      origin: 'operator',
      source: {
        id: 'main',
        symbol: this.symbol(),
        synthetic: this.synthetic(),
        replay: this.replay(),
      },
      selection: {
        activePaneId: this.activePaneId(),
        instrument: ctx.symbol,
        account:
          ctx.accountId === null ? null : { id: ctx.accountId, chosenBy: this.accountChoice },
      },
      accountsInScope: this.scope.accountIds(),
    });
    if (!target.ok) return target.reason;
    for (const r of requests) {
      const why = requestMatchesTarget(r, target);
      if (why) return why;
    }
    return null;
  }

  /** The chart's live-edit account lists. */
  private accountListProblem(account: EditAccount | null): string | null {
    const rule = this.flags.all()[LIVE_ORDER_EDITING_FLAG];
    return demoOnlyProblem(account, allowedEditAccounts(rule), allowedRealAccounts(rule));
  }

  /** Why this account may not trade without a confirmation (one-click), or null. */
  private oneClickProblem(accountId: number | null): string | null {
    if (!this.chartEditing()) return 'live order editing is switched off';
    return this.accountListProblem(this.editAccount(accountId, null))
      ? 'this account is not on the list for changes without the order ticket, so every order is confirmed'
      : null;
  }

  /** The account, the symbol, its digits or the mode changed: whatever was started for the old ones is dropped. */
  private dropForChange(): void {
    this.epoch++;
    if (!this.safety()) return;
    if (this.drag) {
      this.drag = null;
      this.hint.set('The drag was dropped: the account or the symbol changed. Nothing was sent.');
    }
    if (this.ocoCtx) {
      this.ocoCtx = null;
      this.ocoFirst.set(null);
      this.hint.set('OCO leg 1 was dropped: the account or the symbol changed. Click it again.');
    }
    const a = this.action();
    if (a && a !== this.sendingAction)
      this.dropAction(this.contextProblem(a.ctx) ?? 'Nothing was sent: start again.');
  }

  private dropAction(why: string): void {
    this.closeActionNow();
    this.notify.warning(why);
  }

  /** Why the move in the dialog cannot be sent now, or null. */
  private moveRefusal(): string | null {
    const a = this.action();
    const m = this.safeMove();
    if (a?.type !== 'move' || !m) return 'There is no move to send.';
    if (!this.auth.hasPermission(Permission.OrdersModify))
      return `Moving an order needs the ${Permission.OrdersModify} permission.`;
    if (m.problems.length > 0) return m.problems[0];
    if (!m.checked) return 'The move has not been checked yet.';
    if (m.stale) return `${m.stale} Check it again before sending.`;
    if (!a.preview?.canApply) return a.preview?.refusedReason || 'The engine would refuse it.';
    return null;
  }

  readonly canConfirm = computed(() => {
    const a = this.action();
    // A cancel or a move never waits for a new order that is still being sent; its own double send is the block.
    if (this.safety() && a?.type === 'move') return !this.moveRefusal();
    if (this.safety() && a?.type === 'cancel') return !this.safeCancel()?.block;
    if (!a || this.busy()) return false;
    switch (a.type) {
      case 'place':
        return !!a.preview?.canSubmit;
      case 'oco':
        return a.previews.length === 2 && a.previews.every((p) => !!p?.canSubmit);
      case 'move':
        return !!a.preview?.canApply;
      default:
        return true;
    }
  });

  readonly confirmLabel = computed(() => {
    const a = this.action();
    switch (a?.type) {
      case 'place':
        return `Send ${a.request.mode.toLowerCase()} order`;
      case 'oco':
        return 'Send OCO pair';
      case 'move':
        return isRealAccount(this.safeMove()?.account) ? 'Apply to real account' : 'Move the order';
      case 'cancel':
        return (
          (a.order.ocoGroupId !== null ? 'Cancel the pair' : 'Cancel the order') +
          (isRealAccount(this.safeCancel()?.account) ? ' on the real account' : '')
        );
      case 'arm':
        return 'Arm one-click';
      default:
        return '';
    }
  });

  constructor() {
    effect(() => {
      const key = [this.symbol(), this.accountId(), this.digits(), this.mode()].join('|');
      untracked(() => {
        const was = this.contextKey;
        this.contextKey = key;
        if (was !== null && was !== key) this.dropForChange();
      });
    });
    this.mdApi.sources().then(
      (list) => this.mdSources.set(list),
      () => this.mdSources.set([]),
    );
    // The feed of the symbol, while the panel is open.
    effect((onCleanup) => {
      const symbol = this.symbol();
      const md = this.stream.watch({ symbol, sources: null, kinds: ['book', 'ticks'] });
      const depth = this.liveDepth.watch(symbol);
      untracked(() => {
        this.md.set(md);
        this.depth.set(depth);
        this.shownSource = null;
        this.centre.set(null);
        this.tickCounts.clear();
        this.ocoFirst.set(null);
        void this.stream.entitlements.load();
      });
      // Ticks of the shown source (outside the zone, synchronous with the hub): the session's count per price.
      const off = md.onFrame((frame, s) => {
        if (!frame.ticks?.b?.length) return;
        if (this.shownSource !== null && s.sourceId !== this.shownSource) return;
        addTicks(this.tickCounts, frame.ticks.b, pointSize(this.digits()));
      });
      void this.loadSessionTicks(symbol, md);
      onCleanup(() => {
        off();
        md.release();
        depth.release();
      });
    });

    // Remember which source is shown (a plain field: the frame listener reads it outside Angular).
    effect(() => {
      this.shownSource = this.view().sourceId;
    });

    // FR01: ask the engine where an order on this symbol would route for the ladder's account (exchange-traded only).
    effect(() => {
      const key = this.routeQuestion();
      const venue = this.venue();
      const symbol = this.symbol();
      const account = this.accountId();
      untracked(() => {
        if (!venue || account === null || !this.auth.hasPermission(Permission.AccountsRead)) return;
        if (this.routeAnswer()?.key === key) return;
        this.routeError.set(null);
        this.venuesApi
          .route(symbol, account)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (route) => {
              if (this.routeQuestion() === key) this.routeAnswer.set({ key, route });
            },
            error: (e: unknown) => {
              if (this.routeQuestion() === key)
                this.routeError.set({ key, message: e instanceof Error ? e.message : 'no answer' });
            },
          });
      });
    });

    // Default account: the scope's single account, else the only live one. Changing it (or the symbol) disarms.
    effect(() => {
      const single = this.scope.effectiveSelectedId();
      const live = this.scope.liveAccounts();
      untracked(() => {
        if (this.accountId() !== null) return;
        if (single !== null) this.accountId.set(single);
        else if (live.length === 1) this.accountId.set(live[0].id);
      });
    });
    effect(() => {
      this.symbol();
      this.accountId();
      untracked(() => {
        const a = this.arming.arming();
        if (a && !this.arming.isArmedFor(this.accountId(), this.symbol())) this.arming.disarm();
      });
    });

    // Auto re-centre when the market leaves the middle of the view.
    effect(() => {
      const q = this.view().quote;
      const hold = this.hold();
      if (!this.autoCentre()) return;
      untracked(() => {
        const c = this.centre();
        if (c === null || hold) return;
        if (
          needsRecentre(
            { rowSize: this.rowSize(), centerIndex: c, halfRows: HALF_ROWS },
            q.bid,
            q.ask,
          )
        )
          this.centre.set(centreIndexFor(q.bid, q.ask, this.rowSize()));
      });
    });

    // My orders / signals / positions / OCO pairs on the symbol.
    effect((onCleanup) => {
      const symbol = this.symbol();
      const account = this.accountId();
      untracked(() => {
        this.strip.set(null);
        this.ocoGroups.set([]);
      });
      if (account === null) return;
      const read = () => void this.readOrders(symbol, account);
      read();
      const timer = this.zone.runOutsideAngular(() =>
        setInterval(() => {
          if (typeof document === 'undefined' || !document.hidden) read();
        }, ORDERS_POLL_MS),
      );
      onCleanup(() => clearInterval(timer));
    });

    // UF05: while armed here, disarm the moment the account or the book goes stale (checked every 2 s, and before
    // every armed send).
    effect(() => {
      const mode = this.view().mode;
      untracked(() => {
        if (mode === 'stream' || mode === 'poll') this.bookLostSince = null;
        else this.bookLostSince ??= Date.now();
      });
    });
    effect((onCleanup) => {
      if (!this.armedHere()) return;
      const timer = this.zone.runOutsideAngular(() =>
        setInterval(() => this.checkArmedHealth(), 2_000),
      );
      onCleanup(() => clearInterval(timer));
    });

    // Switch `ladder-live-edit-safety`: follow what was sent, and re-read the orders when one settles.
    effect((onCleanup) => {
      if (!this.safety()) return;
      onCleanup(
        untracked(() =>
          this.live.attach((id) => {
            const account = this.editAccount(id, null);
            return { account: accountText(account), real: isRealAccount(account) };
          }),
        ),
      );
      const tick = setInterval(() => this.clock.set(Date.now()), 1_000);
      onCleanup(() => clearInterval(tick));
    });
    let settled = this.live.settledCount();
    effect(() => {
      const n = this.live.settledCount();
      if (n === settled) return;
      settled = n;
      untracked(() => this.refreshOrders());
    });
    // The switch flipped with a dialog open: nothing opened under one rule is sent under the other.
    let safetyWas = this.safety();
    effect(() => {
      const on = this.safety();
      untracked(() => {
        if (on !== safetyWas) this.closeActionNow();
        safetyWas = on;
      });
    });

    this.followPointer();
    this.destroyRef.onDestroy(() => {
      this.drag = null;
      this.gone = true;
    });
  }

  /** UF05: a ladder interaction — an expired arming disarms first, a live one restarts its idle timeout. */
  onActivity(): void {
    if (!this.arming.armed()) return;
    this.arming.checkIdle();
    this.arming.touch();
  }

  /** A held Enter repeats a button's click: one press is one action (`ladder-live-edit-safety`). */
  onKeydown(e: KeyboardEvent): void {
    if (this.safety() && e.repeat && e.key === 'Enter') e.preventDefault();
    this.onActivity();
  }

  /** UF05: disarm when the armed account or the book went stale; true while still armed here. */
  private checkArmedHealth(now = Date.now()): boolean {
    const a = this.arming.arming();
    if (!a || !this.armedHere()) return false;
    const account = this.scope.accounts().find((x) => x.id === a.accountId) ?? null;
    const reason = armingStaleReason(
      a,
      {
        accountLive: this.scope.liveAccounts().some((x) => x.id === a.accountId),
        accountActive: account ? account.isActive : null,
        lastStripOkAt: this.stripOkAt,
        bookLostSince: this.bookLostSince,
      },
      now,
    );
    if (reason) {
      this.arming.expire(reason, now);
      return false;
    }
    return true;
  }

  /** Armed for this account + symbol AND still fresh (idle and health checked now): the gate of every armed send. */
  private armedNow(): boolean {
    if (!this.arming.available) return false;
    if (!this.armedHere()) return false;
    this.arming.checkIdle();
    const why = this.safety() ? this.oneClickProblem(this.accountId()) : null;
    if (why) {
      this.arming.expire(why);
      return false;
    }
    return this.checkArmedHealth();
  }

  // ── Data ──────────────────────────────────────────────────────────────────

  private gone = false;
  private orderSeq = 0;
  /** The newest read whose answer was taken, and the one still open (switch on). */
  private orderSeqTaken = 0;
  private openRead: { n: number; key: string; at: number } | null = null;
  private readAgain = false;

  /**
   * Switch on: one read at a time, so a slow engine is not asked over and over with every answer thrown away (the holds
   * and one-click both wait for a COMPLETED read). A read that hangs is overtaken, and still taken if it answers before
   * the newer one. `again` = something was sent: read once more after the open one, which may be overtaken sooner.
   */
  private async readOrders(symbol: string, account: number, again = false): Promise<void> {
    const safety = this.safety();
    const key = ordersListKey(account, symbol);
    const at = Date.now();
    const patience = again || this.readAgain ? REFRESH_OVERTAKES_MS : READ_OVERTAKEN_MS;
    if (safety && this.openRead?.key === key && at - this.openRead.at < patience) {
      this.readAgain ||= again;
      return;
    }
    const n = ++this.orderSeq;
    this.openRead = { n, key, at };
    this.readAgain = false;
    try {
      const [strip, oco] = await Promise.all([
        firstValueFrom(this.panels.accountStrip(symbol, [account])),
        // Switch on: a pair list that hangs counts as not read; it must not keep the orders off the ladder.
        firstValueFrom(
          safety
            ? this.trading.ocoGroups(symbol, account).pipe(timeout(READ_OVERTAKEN_MS))
            : this.trading.ocoGroups(symbol, account),
        ).catch(() => null),
      ]);
      if (safety ? n < this.orderSeqTaken || this.openRead?.key !== key : n !== this.orderSeq)
        return;
      this.orderSeqTaken = n;
      this.stripOkAt = safety ? at : Date.now();
      this.strip.set(strip);
      this.ocoGroups.set(oco?.status && oco.data ? oco.data : []);
      if (strip && safety)
        this.live.noteRead(
          key,
          oco?.status && oco.data ? new Set(oco.data.map((g) => g.id)) : null,
          at,
          [
            ...strip.ordersOnSymbol.map((o) => o.createdAt),
            ...strip.signalsOnSymbol.filter((s) => s.isManual).map((s) => s.generatedAt),
            ...strip.positionsOnSymbol.filter((p) => !p.isPaper).map((p) => p.openedAt),
          ],
        );
    } catch {
      /* the next read tries again; the ladder keeps what it showed */
    } finally {
      // Kept as the current list's key, so an overtaken read of the same list is still taken.
      if (this.openRead?.n === n) this.openRead = { n, key, at: Number.NEGATIVE_INFINITY };
      if (safety && this.readAgain && this.openRead?.n === n) {
        this.readAgain = false;
        this.refreshOrders();
      }
    }
  }

  /** The session's ticks (since 17:00 New York) from the store, so the tick column is the session's, not the panel's. */
  private async loadSessionTicks(symbol: string, md: MdWatch): Promise<void> {
    const now = Date.now();
    const from = fxSessionStart(now);
    let ticks: { b: readonly number[] } | null = null;
    try {
      const h = await this.mdApi.history({ symbol, from, to: now, kinds: ['ticks'] });
      const sources = h.sources ?? [];
      // The source with the most ticks (the one the ladder will most likely show).
      ticks = sources.reduce<{ b: readonly number[] } | null>(
        (best, src) =>
          (src.ticks?.b?.length ?? 0) > (best?.b.length ?? 0) ? (src.ticks ?? null) : best,
        null,
      );
    } catch {
      ticks = null;
    }
    if (this.md() !== md) return;
    if (ticks?.b?.length) {
      addTicks(this.tickCounts, ticks.b, pointSize(this.digits()));
      this.tickNote.set(
        'tick count per price this session (since 17:00 New York; ticks, not traded volume)',
      );
    } else {
      this.tickNote.set(
        'tick count per price since the panel opened (the session history was not available)',
      );
    }
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  setAccount(raw: string): void {
    const id = Number(raw);
    this.accountId.set(Number.isFinite(id) && id > 0 ? id : null);
    this.accountChoice = 'ticket';
  }

  setMode(mode: TicketMode): void {
    this.mode.set(mode);
    if (mode === 'Paper') {
      this.arming.disarm();
      this.ocoMode.set(false);
      this.ocoFirst.set(null);
    }
  }

  setStopAtr(raw: string): void {
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0.25) this.stopAtr.set(v);
  }

  setTargetR(raw: string): void {
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0) this.targetR.set(v);
  }

  setRowTicks(raw: string): void {
    const v = Number(raw);
    if (this.zooms.includes(v)) {
      this.aim.byHand(performance.now());
      this.rowTicks.set(v);
      this.centre.set(null);
    }
  }

  recentre(): void {
    this.aim.byHand(performance.now());
    const q = this.view().quote;
    this.centre.set(q ? centreIndexFor(q.bid, q.ask, this.rowSize()) : null);
  }

  onWheel(e: WheelEvent): void {
    e.preventDefault();
    const rows = Math.sign(e.deltaY) * (e.shiftKey ? 10 : 2);
    this.scrollRows(-rows);
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'c' || e.key === 'C') {
      this.recentre();
      e.preventDefault();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      this.scrollRows(e.key === 'ArrowUp' ? 1 : -1);
      e.preventDefault();
    }
  }

  private scrollRows(by: number): void {
    const current = this.centre() ?? this.rows()[HALF_ROWS]?.index ?? null;
    if (current === null) return;
    this.aim.byHand(performance.now());
    this.autoCentre.set(false);
    this.centre.set(current + by);
  }

  toggleOco(): void {
    if (this.resolving()) {
      this.hint.set(RESOLVING_HINT);
      return;
    }
    if (this.venue()) {
      this.hint.set(
        'OCO pairs are for MT5 symbols; use the order ticket on an exchange-traded instrument.',
      );
      return;
    }
    if (this.safety() && !this.ocoMode()) {
      const ctx = this.context();
      const why = this.newOrderProblem(ctx) ?? this.newOrderHold(ctx, 'Live', 'oco');
      if (why) {
        this.hint.set(why);
        return;
      }
    }
    this.ocoMode.update((v) => !v);
    this.ocoFirst.set(null);
    this.ocoCtx = null;
    this.hint.set(this.ocoMode() ? 'OCO: click the first leg’s price.' : null);
  }

  askArm(): void {
    if (this.resolving()) {
      this.hint.set(RESOLVING_HINT);
      return;
    }
    if (!this.canArm() || this.venue()) return;
    const ctx = this.context();
    if (this.safety()) {
      const listed = this.oneClickProblem(ctx.accountId);
      const why = this.newOrderProblem(ctx) ?? (listed && `One-click is not available: ${listed}.`);
      if (why) {
        this.hint.set(why);
        return;
      }
    }
    this.openAction({ type: 'arm', ctx });
  }

  disarm(): void {
    this.arming.disarm();
  }

  chipTitle(o: LadderOrder): string {
    const what = o.isSignal
      ? `manual signal ${o.id} (${o.status}, not placed yet)`
      : `order ${o.id} ${o.kind} ${o.status}`;
    const oco = o.ocoGroupId !== null ? ` · OCO pair #${o.ocoGroupId}` : '';
    const size =
      this.facts() && !this.facts()!.resolving && this.facts()!.origin !== 'pair'
        ? ` · ${this.qtyTitle(o.lots)}`
        : '';
    return `${o.direction} ${what} at ${o.price}${size}${oco}. ${o.isSignal ? '' : 'Drag to move · '}× to cancel.`;
  }

  // ── Clicks ────────────────────────────────────────────────────────────────

  /** Runs one order-producing click at a time; a click while one is in flight is ignored. */
  private async exclusive(fn: () => Promise<void>): Promise<void> {
    if (this.inFlight()) {
      this.hint.set('Still sending the previous click — wait for the engine to answer.');
      return;
    }
    this.inFlight.set(true);
    try {
      await fn();
    } finally {
      this.inFlight.set(false);
    }
  }

  async onCell(e: MouseEvent, column: LadderColumn, row: LadderRow): Promise<void> {
    if (this.inFlight()) {
      this.hint.set('Still sending the previous click — wait for the engine to answer.');
      return;
    }
    this.hint.set(null);
    if (this.resolving()) {
      this.hint.set(RESOLVING_HINT);
      return;
    }
    if (this.venue()) {
      this.openVenueTicket(column, row, e.shiftKey);
      return;
    }
    if (!this.canPlace()) {
      this.hint.set(
        this.accountId() === null
          ? 'Choose the account first.'
          : 'Trading needs the access.trader permission.',
      );
      return;
    }
    if (this.mode() !== 'Live') {
      this.hint.set(
        'Orders at a price are live only (paper tickets fill at market). Switch the ladder to Live, or use Buy/Sell MKT.',
      );
      return;
    }
    const ctx = this.context();
    const blocked = this.safety() ? this.newOrderProblem(ctx) : null;
    if (blocked) {
      this.hint.set(blocked);
      return;
    }
    const q = this.view().quote;
    const intent = ladderIntent(column, row.price, q.bid, q.ask, e.shiftKey);
    if ('problem' in intent) {
      this.hint.set(intent.problem);
      return;
    }
    const old = this.priceAgeProblem();
    if (old) {
      this.hint.set(old);
      return;
    }
    if (!this.aimedAt(`${column}:${row.price}`, e, this.armedNow())) return;

    if (this.ocoMode()) {
      const first = this.ocoFirst();
      if (!first) {
        this.ocoFirst.set(intent);
        this.ocoCtx = this.safety() ? ctx : null;
        this.hint.set(
          `OCO leg 1: ${intent.direction} ${intent.kind} at ${intent.price}. Now click the other leg.` +
            (this.surprise() ? ` ${this.surprise()}` : ''),
        );
        return;
      }
      const problem = ocoPairProblem(first, intent);
      if (problem) {
        this.hint.set(problem);
        return;
      }
      const started = this.ocoCtx ?? ctx;
      this.ocoCtx = null;
      this.ocoFirst.set(null);
      this.ocoMode.set(false);
      await this.exclusive(() => this.prepareOco(first, intent, started));
      return;
    }

    const held = this.safety() ? this.newOrderHold(ctx, 'Live', intent.direction) : null;
    if (held) {
      this.hint.set(held);
      return;
    }
    await this.exclusive(async () => {
      const request = await this.requestFor(intent.direction, intent.price, ctx);
      if (!request || this.droppedSince(ctx)) return;
      if (this.armedNow()) {
        await this.sendPlace(request, ctx, intent);
        return;
      }
      this.openAction({ type: 'place', request, intent, preview: null, ctx });
      await this.loadPlacePreview();
    });
  }

  /** Enter on a focused cell = a click there (Shift+Enter = the stop modifier). */
  onCellKey(e: Event, column: LadderColumn, row: LadderRow): void {
    const k = e as KeyboardEvent;
    if (k.repeat && this.safety()) return;
    void this.onCell(new MouseEvent('click', { shiftKey: k.shiftKey }), column, row);
  }

  /** Exchange-traded instrument: the click becomes a prefilled venue ticket (the ladder itself sends nothing). */
  private openVenueTicket(column: LadderColumn, row: LadderRow, stop: boolean): void {
    const q = this.view().quote;
    const intent = ladderIntent(column, row.price, q.bid, q.ask, stop);
    if ('problem' in intent) {
      this.hint.set(intent.problem);
      return;
    }
    this.venueBus.open({
      symbol: this.symbol(),
      side: intent.direction,
      orderType: intent.kind === 'Stop' ? 'Stop' : 'Limit',
      price: intent.price,
      tradingAccountId: this.accountId(), // FR07: the ticket opens on the ladder's account
    });
    this.hint.set(
      `Opened the order ticket: ${intent.direction} ${intent.kind} at ${intent.price}.`,
    );
  }

  async market(direction: 'Buy' | 'Sell', e: MouseEvent | null = null): Promise<void> {
    if (this.resolving()) {
      this.hint.set(RESOLVING_HINT);
      return;
    }
    if (this.venue()) {
      this.venueBus.open({
        symbol: this.symbol(),
        side: direction,
        orderType: 'Market',
        price: null,
        tradingAccountId: this.accountId(), // FR07
      });
      this.hint.set(`Opened the order ticket: ${direction} at market.`);
      return;
    }
    if (!this.canPlace()) return;
    const ctx = this.context();
    const blocked = this.safety()
      ? (this.newOrderProblem(ctx) ?? this.newOrderHold(ctx, ctx.mode, direction))
      : null;
    const why = blocked ?? this.priceAgeProblem();
    if (why) {
      this.hint.set(why);
      return;
    }
    if (!this.aimedAt(`market:${direction}`, e, ctx.mode === 'Live' && this.armedNow())) return;
    await this.exclusive(async () => {
      const request = await this.requestFor(direction, null, ctx);
      if (!request || this.droppedSince(ctx)) return;
      if (request.mode === 'Live' && this.armedNow()) {
        await this.sendPlace(request, ctx, null);
        return;
      }
      this.openAction({ type: 'place', request, intent: null, preview: null, ctx });
      await this.loadPlacePreview();
    });
  }

  /** The ticket for a click: the account, the side, the price (null = market) and the default brackets from the ATR. */
  private async requestFor(
    direction: 'Buy' | 'Sell',
    price: number | null,
    started: ActionContext,
  ): Promise<ManualTradeRequest | null> {
    // Everything of the click is read before the first await; with the switch on, from the click itself.
    const ctx = this.safety() ? started : this.context();
    const settings = { stopAtr: this.stopAtr(), targetR: this.targetR() };
    const account = ctx.accountId;
    if (account === null) return null;
    const mode: TicketMode = price === null ? ctx.mode : 'Live';
    const base: ManualTradeRequest = {
      tradingAccountId: account,
      symbol: ctx.symbol,
      direction,
      entryPrice: price,
      stopLoss: null,
      takeProfit: null,
      mode,
    };
    const q = this.view().quote;
    const entry = price ?? (direction === 'Buy' ? q?.ask : q?.bid) ?? null;
    const atr = await this.atrFor(base);
    const b = entry === null ? null : ladderBrackets(direction, entry, atr, settings, ctx.digits);
    if (!b) {
      this.hint.set(
        'No ATR for the default stop yet (the engine could not price the ticket) — try again in a moment.',
      );
      return null;
    }
    return { ...base, stopLoss: b.stopLoss, takeProfit: b.takeProfit };
  }

  /** The ATR the engine's preview reports for the account and symbol (cached a few minutes). */
  private async atrFor(base: ManualTradeRequest): Promise<number | null> {
    const key = `${base.tradingAccountId}:${base.symbol}`;
    if (this.atr && this.atr.key === key && Date.now() - this.atr.at < ATR_TTL_MS)
      return this.atr.value;
    try {
      const res = await this.bounded(
        firstValueFrom(this.trading.preview({ ...base, mode: 'Paper', entryPrice: null })),
      );
      const v = res?.data?.atr?.value ?? null;
      if (v !== null && v > 0) this.atr = { key, value: v, at: Date.now() };
      return v;
    } catch {
      return null;
    }
  }

  /** With the switch on, a check that hangs gives up after 20 s instead of holding the ladder. */
  private bounded<T>(p: Promise<T>): Promise<T> {
    return this.safety() ? withinAnswerTime(p) : p;
  }

  /**
   * The click's account or symbol changed while it was being prepared: nothing is opened or sent. Nor does its dialog
   * replace one opened meanwhile: the button under the pointer must not turn from "Cancel" into "Send".
   */
  private droppedSince(ctx: ActionContext): boolean {
    const why = !this.safety()
      ? null
      : (this.contextProblem(ctx) ??
        (this.action() !== null && !this.armedHere()
          ? 'The new order was dropped: another dialog was opened first. Nothing was sent.'
          : null));
    if (why) this.notify.warning(why);
    return why !== null;
  }

  private busyToken = 0;
  /** A check that ends late (its dialog was closed) must not clear the "busy" of a newer one. */
  private beginBusy(): () => void {
    const token = ++this.busyToken;
    this.busy.set(true);
    return () => {
      if (token === this.busyToken) this.busy.set(false);
    };
  }

  private async loadPlacePreview(): Promise<void> {
    const a = this.action();
    if (a?.type !== 'place') return;
    const done = this.beginBusy();
    try {
      const res = await this.bounded(firstValueFrom(this.trading.preview(a.request)));
      if (this.action() !== a) return;
      if (res?.status && res.data) {
        this.action.set({ ...a, preview: res.data });
        if (!res.data.canSubmit)
          this.actionError.set(
            firstRefusal(res.data.gates)?.detail ??
              res.data.refusedReason ??
              'The engine would refuse it.',
          );
      } else this.actionError.set(res?.message || 'The engine could not check the order.');
    } catch {
      if (this.action() === a) this.actionError.set('The engine did not answer the check.');
    } finally {
      done();
    }
  }

  private async prepareOco(
    first: LadderIntent,
    second: LadderIntent,
    ctx: ActionContext,
  ): Promise<void> {
    if (this.droppedSince(ctx)) return;
    const r1 = await this.requestFor(first.direction, first.price, ctx);
    const r2 = await this.requestFor(second.direction, second.price, ctx);
    if (!r1 || !r2 || this.droppedSince(ctx)) return;
    const legs: [ManualTradeRequest, ManualTradeRequest] = [r1, r2];
    if (this.armedNow()) {
      await this.sendOco(legs, ctx, [first, second]);
      return;
    }
    const action: LadderAction = {
      type: 'oco',
      legs,
      intents: [first, second],
      previews: [null, null],
      ctx,
    };
    this.openAction(action);
    const done = this.beginBusy();
    try {
      const previews = await Promise.all(
        legs.map((l) => this.bounded(firstValueFrom(this.trading.preview(l))).catch(() => null)),
      );
      if (this.action() !== action) return;
      this.action.set({ ...action, previews: previews.map((p) => (p?.status ? p.data : null)) });
      const refused = previews.findIndex((p) => !p?.status || !p.data?.canSubmit);
      if (refused >= 0)
        this.actionError.set(
          `Leg ${refused + 1} would be refused: ${previews[refused]?.data?.refusedReason ?? previews[refused]?.message ?? 'no answer'}`,
        );
    } finally {
      done();
    }
  }

  // ── Working orders: drag to move, × to cancel ─────────────────────────────

  startDrag(e: PointerEvent, o: LadderOrder): void {
    if (o.isSignal || !this.auth.hasPermission(Permission.OrdersModify)) return;
    e.preventDefault();
    this.drag = { order: o, ctx: this.context() };
    this.aim.rename(this.aimOf(e.target));
  }

  cancelDrag(): void {
    this.endDrag(null);
  }

  private endDrag(under: EventTarget | null): void {
    if (!this.drag) return;
    this.drag = null;
    this.aim.rename(this.aimOf(under));
  }

  async onDrop(e: PointerEvent): Promise<void> {
    const d = this.drag;
    if (!d) return;
    this.lookAtRows();
    const landed = this.aimOf(e.target);
    const shifted =
      landed && this.aim.problem(landed, e.pointerType === 'touch', performance.now())
        ? landed
        : null;
    this.endDrag(e.target);
    const changed = this.safety() ? this.contextProblem(d.ctx) : null;
    if (changed) {
      this.hint.set(changed);
      return;
    }
    const rowEl = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
      '[data-index]',
    );
    const index = rowEl ? Number(rowEl.getAttribute('data-index')) : NaN;
    if (!Number.isFinite(index)) return;
    const row = this.rows().find((r) => r.index === index);
    if (!row || rowIndex(d.order.price, this.rowSize()) === index) return;
    if (this.safety()) {
      this.openSafeMove(d.order, row.price);
      return;
    }
    const q = this.view().quote;
    const problem = dropProblem(d.order, row.price, q.bid, q.ask);
    if (problem) {
      this.hint.set(problem);
      return;
    }
    if (this.armedNow()) {
      if (shifted) {
        this.refuseAim(shifted, performance.now());
        return;
      }
      await this.exclusive(() => this.sendMove(d.order, row.price));
      return;
    }
    const action: LadderAction = { type: 'move', order: d.order, to: row.price, preview: null };
    this.openAction(action);
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.trading.orderEntryMovePreview(
          d.order.id,
          movedLevels(d.order, row.price, this.digits()),
        ),
      );
      if (this.action() !== action) return;
      if (res?.status && res.data) this.action.set({ ...action, preview: res.data });
      else this.actionError.set(res?.message || 'The engine could not check the move.');
    } catch {
      this.actionError.set('The engine did not answer the check.');
    } finally {
      this.busy.set(false);
    }
  }

  askCancel(o: LadderOrder, e: MouseEvent | null = null): void {
    const key = o.ocoGroupId !== null ? Permission.AccessTrader : Permission.OrdersCancel;
    if (!this.auth.hasPermission(key)) {
      this.hint.set(`Cancelling needs the ${key} permission.`);
      return;
    }
    if (o.isSignal && o.ocoGroupId === null) {
      this.hint.set(
        'A manual signal not placed yet is cancelled from the trade signals page (or it expires on its own).',
      );
      return;
    }
    if (!this.aimedAt(this.cancelAim(o), e, this.armedNow())) return;
    if (this.safety()) {
      const block = this.live.cancelBlock(cancelTarget(o));
      if (block) this.hint.set(block);
      // One-click keeps its fast cancel: taking an order out only lowers risk.
      else if (this.armedNow()) void this.sendSafeCancel(o);
      else this.openAction({ type: 'cancel', order: o, ctx: this.context() });
      return;
    }
    if (this.armedNow()) {
      void this.exclusive(() => this.sendCancel(o));
      return;
    }
    this.openAction({ type: 'cancel', order: o });
  }

  /** A drop with the switch on: always a dialog, armed or not; what is wrong with the move is listed there. */
  private openSafeMove(order: LadderOrder, price: number): void {
    const block = this.live.moveBlock(order.id, order.ocoGroupId);
    if (block) {
      this.hint.set(block);
      return;
    }
    this.hint.set(null);
    const spec = editSpec(this.facts());
    this.moveBasis.set(null);
    this.openAction({
      type: 'move',
      order,
      to: typeof spec === 'string' ? price : snapToTick(price, spec),
      preview: null,
      accountId: this.stripOrder(order.id)?.tradingAccountId ?? null,
      ctx: this.context(),
    });
    void this.recheckMove();
  }

  /** (Re)checks the move in the dialog against the order as it is now; asks the engine only once the gate passes. */
  async recheckMove(): Promise<void> {
    const a = this.action();
    if (!this.safety() || a?.type !== 'move') return;
    const seq = ++this.checkSeq;
    const order =
      ladderOrdersFrom(this.strip(), this.ocoGroups()).find(
        (o) => !o.isSignal && o.id === a.order.id,
      ) ?? a.order;
    this.checking.set(false);
    this.moveBasis.set(null);
    this.actionError.set(null);
    this.clock.set(Date.now());
    const next = { ...a, order, preview: null };
    this.action.set(next);
    const m = this.safeMove();
    if (!m || m.problems.length > 0) return;
    if (m.current.target === null) {
      this.actionError.set('The order is no longer open or working.');
      return;
    }
    const basis = m.current;
    this.checking.set(true);
    try {
      const res = await firstValueFrom(this.trading.orderEntryMovePreview(order.id, m.levels));
      if (seq !== this.checkSeq || this.action() !== next) return;
      if (res?.status && res.data) {
        this.action.set({ ...next, preview: res.data });
        this.moveBasis.set(basis);
      } else this.actionError.set(res?.message || 'The engine could not check the move.');
    } catch {
      if (seq === this.checkSeq && this.action() === next)
        this.actionError.set('The engine did not answer the check.');
    } finally {
      if (seq === this.checkSeq) this.checking.set(false);
    }
  }

  private async confirmSafeMove(): Promise<void> {
    // Everything is judged once more at the moment of sending.
    this.clock.set(Date.now());
    const a = this.action();
    const changed = this.contextProblem(a?.ctx);
    if (changed) {
      this.dropAction(changed);
      return;
    }
    const m = this.safeMove();
    const refusal = this.moveRefusal();
    if (refusal || a?.type !== 'move' || !m) {
      this.actionError.set(refusal);
      return;
    }
    const account = m.account!;
    const cid = newCorrelationId();
    this.sendingAction = a;
    const f = (v: number) => v.toFixed(this.digits());
    const out = await this.live.send(
      {
        correlationId: cid,
        kind: 'orderEntry',
        refId: a.order.id,
        price: m.levels.price,
        label: `Move of order ${a.order.id} to ${f(m.levels.price)}`,
        target: orderTarget(a.order.id),
        listKey: ordersListKey(account.id, this.symbol()),
        ocoGroupId: a.order.ocoGroupId,
      },
      {
        text: `Entry ${f(a.order.price)} → ${f(m.levels.price)}`,
        account: accountText(account),
        real: isRealAccount(account),
      },
      () => this.trading.moveOrderEntry(a.order.id, m.levels, cid),
    );
    if (out.kind === 'refused') this.moveBasis.set(null);
    this.afterSend(a, out);
  }

  private async sendSafeCancel(
    order: LadderOrder,
    dialog: LadderAction | null = null,
  ): Promise<void> {
    const changed = this.contextProblem(dialog?.ctx);
    if (changed) {
      this.dropAction(changed);
      return;
    }
    if (dialog) this.sendingAction = dialog;
    const account = this.cancelAccount(order);
    const cid = newCorrelationId();
    const oco = order.ocoGroupId;
    const out = await this.live.send(
      {
        correlationId: cid,
        kind: 'cancel',
        refId: oco ?? order.id,
        price: order.price,
        label: oco !== null ? `Cancel of OCO pair ${oco}` : `Cancel of order ${order.id}`,
        target: cancelTarget(order),
        listKey: ordersListKey(account?.id ?? this.accountId() ?? 0, this.symbol()),
      },
      {
        text:
          oco !== null
            ? `Cancel OCO pair #${oco}`
            : `Cancel ${order.direction} ${order.kind} at ${order.price.toFixed(this.digits())}`,
        account: accountText(account),
        real: isRealAccount(account),
      },
      () => (oco !== null ? this.trading.cancelOco(oco) : this.trading.cancelOrder(order.id, cid)),
    );
    this.afterSend(dialog, out);
  }

  /** Closes or keeps the dialog the change came from (never another one opened since), and re-reads the orders. */
  private afterSend(from: LadderAction | null, out: LadderSendOutcome): void {
    const open = from !== null && this.action() === from;
    if (this.sendingAction === from) this.sendingAction = null;
    if (out.kind === 'accepted') {
      if (out.check) this.notify.warning(out.message);
      else this.notify.success(out.message);
      if (open) this.closeActionNow();
    } else if (out.kind === 'unknown') {
      if (open) this.closeActionNow();
    } else if (open) this.actionError.set(out.message);
    else this.notify.error(out.message);
    this.refreshOrders();
  }

  // ── The dialog ────────────────────────────────────────────────────────────

  private openAction(a: LadderAction): void {
    // The warning belongs to the click that opens this dialog; arming and a drop have none.
    if (a.type === 'arm' || a.type === 'move') this.surprise.set(null);
    this.actionError.set(null);
    this.action.set(a);
  }

  closeAction(): void {
    const type = this.action()?.type;
    // With the switch on only a new order that is being sent (at most 20 s) keeps its dialog; a check never does.
    const held = this.safety()
      ? (type === 'place' || type === 'oco') && this.action() === this.sendingAction
      : this.busy() && type !== 'arm';
    if (held) return;
    this.action.set(null);
    this.actionError.set(null);
  }

  async confirm(): Promise<void> {
    const a = this.action();
    if (this.safety() && a?.type === 'move') return this.confirmSafeMove();
    if (this.safety() && a?.type === 'cancel') return this.sendSafeCancel(a.order, a);
    if (!a || !this.canConfirm()) return;
    switch (a.type) {
      case 'arm': {
        if (this.safety()) {
          const why = this.newOrderProblem(a.ctx!) ?? this.oneClickProblem(a.ctx!.accountId);
          if (why) {
            this.dropAction(why);
            return;
          }
        }
        const account = this.accountId();
        // A pair started while every order asked must not be finished, and sent, without asking.
        const started = this.ocoFirst() !== null;
        this.ocoFirst.set(null);
        this.ocoCtx = null;
        if (started) this.hint.set('The started OCO pair was dropped. Click its first leg again.');
        if (account !== null && this.arming.available) this.arming.arm(account, this.symbol());
        this.closeAction();
        return;
      }
      case 'place':
        await this.sendPlace(a.request, a.ctx!, a.intent);
        return;
      case 'oco':
        await this.sendOco(a.legs, a.ctx!, a.intents);
        return;
      case 'move':
        await this.sendMove(a.order, a.to);
        return;
      case 'cancel':
        await this.sendCancel(a.order);
        return;
    }
  }

  // ── Sending a new order with the switch on ────────────────────────────────

  private orderListKey(ctx: ActionContext): string {
    return ordersListKey(ctx.accountId ?? 0, ctx.symbol);
  }

  /** The last such order got no clear answer yet: a repeat could create it twice. */
  private newOrderHold(
    ctx: ActionContext,
    mode: TicketMode,
    what: NewOrderScope['what'],
  ): string | null {
    return this.live.newOrderBlock({ listKey: this.orderListKey(ctx), mode, what });
  }

  /**
   * Why no NEW order may be started or sent on the ladder's prices, or null. They choose limit or stop, and the default
   * stop and target. Moving and cancelling orders never ask this.
   */
  private priceAgeProblem(): string | null {
    const { quote, quoteAt } = this.view();
    if (quote.bid === null && quote.ask === null)
      return 'Nothing was sent: the ladder has no live prices.';
    const now = this.serverClock.now();
    const at = quoteClientMs({ timeUtc: quoteAt }, 0, now);
    if (at === undefined)
      return 'Nothing was sent: the ladder’s prices carry no usable time, so their age is not known.';
    if (now - at <= LADDER_PRICE_MAX_AGE_MS) return null;
    return `Nothing was sent: the ladder’s prices are ${Math.round((now - at) / 1000)} s old (over ${LADDER_PRICE_MAX_AGE_MS / 1000} s). Wait for a new price, then try again.`;
  }

  /** A pending order the price has passed would become the other kind (a buy limit above the ask is a buy stop). */
  private crossedProblem(intents: readonly LadderIntent[]): string | null {
    const q = this.view().quote;
    for (const i of intents) {
      const why = dropProblem(i, i.price, q.bid, q.ask);
      if (why) return `Nothing was sent: the price moved. ${why}`;
    }
    return null;
  }

  /**
   * Sends one order or pair: judged once more now, one at a time, answered within 20 s or of unknown outcome. The
   * dialog (none when armed) closes on everything but a refusal, which it shows.
   */
  private async sendNew<T>(
    ctx: ActionContext,
    requests: readonly ManualTradeRequest[],
    o: {
      what: NewOrderScope['what'];
      /** The pending orders as clicked: limit or stop, and where. */
      intents: readonly LadderIntent[];
      request: () => Promise<ResponseData<T>>;
      done: (res: ResponseData<T>) => string;
      held: string;
      refused: string;
      refusal: (e: unknown) => string | null;
      unknown: (e: unknown) => string;
      /** The answer is a failure, but part of what was sent may still be working: what to say. */
      mayStillWork?: (res: ResponseData<T>) => string | null;
    },
  ): Promise<void> {
    // The dialog this order was confirmed in; another dialog (a cancel) opened meanwhile is not ours to touch.
    const open = this.action();
    const from = open?.ctx === ctx ? open : null;
    if (from !== null && this.sendingAction === from) return;
    const changed = this.contextProblem(ctx);
    if (changed) {
      if (from) this.closeActionNow();
      this.notify.warning(changed);
      return;
    }
    const refuse = (message: string) => {
      if (from !== null && this.action() === from) this.actionError.set(message);
      else this.notify.error(message);
    };
    const mode = requests[0].mode;
    const why =
      this.newOrderProblem(ctx, requests) ??
      this.newOrderHold(ctx, mode, o.what) ??
      this.crossedProblem(o.intents) ??
      this.priceAgeProblem();
    if (why) {
      refuse(why);
      return;
    }
    this.sendingAction = from;
    const done = this.beginBusy();
    const close = () => {
      if (from !== null && this.action() === from) this.closeActionNow();
      this.refreshOrders();
    };
    const cid = newCorrelationId();
    // Another person or organisation by the time it answers: nothing of this order is shown to them.
    const who = this.live.identityKey();
    const elsewhere = () => who !== this.live.identityKey();
    /**
     * Refused, or never sent, but the person or organisation changed: the hold goes from where it was saved. A session
     * that ended (a 401) leaves nobody signed in, so it may be said; to another person nothing is.
     */
    const refusedElsewhere = (refused: boolean) => {
      if (!refused) return;
      this.live.newOrderNotSent(cid);
      if (appStorage.namespace === null)
        this.notify.sticky(
          'warning',
          'The last order from the ladder was refused. It was not placed.',
        );
    };
    const refusedAnswer = (res: ResponseData<T>) =>
      res?.status === false && res.responseCode !== '-202-approval' && !o.mayStillWork?.(res);
    const refusedError = (e: unknown) => e instanceof SubmissionNotSent || !!o.refusal(e);
    const sent = () => {
      const account = this.editAccount(ctx.accountId, null);
      const said = requests
        .map(
          (r) => `${r.direction} ${r.symbol} at ${r.entryPrice?.toFixed(ctx.digits) ?? 'market'}`,
        )
        .join(' / ');
      return { said, account: accountText(account), real: isRealAccount(account) };
    };
    /** True when the failed answer leaves something that may be working: said, recorded and listed. */
    const partlySent = (res: ResponseData<T>): boolean => {
      if (res.status || res.responseCode === '-202-approval') return false;
      const why = o.mayStillWork?.(res);
      if (!why) return false;
      const { said, account, real } = sent();
      this.arming.expire('part of the last order may still be working');
      this.live.pairFailed(
        cid,
        { text: `OCO pair ${said}`, account, real, listKey: this.orderListKey(ctx) },
        why,
        res.responseCode === FIRST_ATTEMPT_OPEN,
      );
      this.notify.sticky('warning', `${said} · ${account}. ${why}`);
      close();
      return true;
    };
    try {
      const scope = { listKey: this.orderListKey(ctx), mode, what: o.what };
      const cannot = await this.live.holdNewOrder(scope, cid);
      // Waiting for the browser's lock took time: everything is judged once more, now.
      const late =
        cannot ??
        (this.gone
          ? 'Nothing was sent: the ladder was closed.'
          : !this.safety()
            ? 'Nothing was sent: the rules of the ladder changed. Start again.'
            : (this.newOrderProblem(ctx, requests) ??
              this.crossedProblem(o.intents) ??
              this.priceAgeProblem())) ??
        (from === null && !this.armedNow()
          ? 'One-click was switched off. Nothing was sent.'
          : null);
      if (late) {
        if (!cannot) this.live.newOrderNotSent(cid);
        refuse(late);
        return;
      }
      const answer = o.request();
      const ended = () => this.live.newOrderSendEnded(cid);
      void answer.then(ended, ended);
      try {
        const res = await withinAnswerTime(answer);
        if (elsewhere()) {
          refusedElsewhere(refusedAnswer(res));
          close();
          return;
        }
        if (typeof res?.status !== 'boolean') throw new Error('no clear answer');
        if (partlySent(res)) return;
        this.live.newOrderAnswered(cid, res);
        if (res.status) {
          this.notify.success(o.done(res));
          close();
        } else if (res.responseCode === '-202-approval') {
          // Accepted for a second person: the approval interceptor announces a well-formed hold.
          const hold = res.data as { approvalId?: number | string } | null;
          if (hold?.approvalId === undefined || hold?.approvalId === null) this.notify.info(o.held);
          close();
        } else refuse(res.message || o.refused);
      } catch (e) {
        if (e instanceof NoAnswer)
          void answer.then(
            (res) => {
              if (elsewhere()) {
                refusedElsewhere(refusedAnswer(res));
                return;
              }
              if (typeof res?.status !== 'boolean') return;
              if (partlySent(res)) return;
              const message = res.status ? o.done(res) : res.message || o.refused;
              this.live.newOrderAnswered(cid, { ...res, message });
              this.notify.sticky(
                res.status ? 'success' : 'warning',
                `The engine answered late: ${message}`,
              );
              this.refreshOrders();
            },
            (late: unknown) => {
              if (elsewhere()) {
                refusedElsewhere(refusedError(late));
                return;
              }
              if (late instanceof SubmissionNotSent) {
                this.live.newOrderNotSent(cid);
                this.notify.sticky('warning', late.message);
                return;
              }
              // Still no clear answer (the connection dropped, a 5xx): the hold keeps its limit.
              const why = o.refusal(late);
              if (!why) return;
              this.arming.expire('the engine refused the last order');
              this.live.newOrderAnswered(cid, { status: false, message: why });
              this.notify.sticky('warning', `The engine answered late: ${why}`);
            },
          );
        throw e;
      }
    } catch (e) {
      if (elsewhere()) {
        refusedElsewhere(refusedError(e));
        close();
        return;
      }
      const refused = o.refusal(e);
      if (e instanceof SubmissionNotSent) {
        this.live.newOrderNotSent(cid);
        this.arming.expire('the last order could not be sent');
        refuse(e.message);
      } else if (refused) {
        this.live.newOrderAnswered(cid, { status: false, message: refused });
        this.arming.expire('the engine refused the last order');
        refuse(refused);
      } else {
        // Unknown: one-click stops, the dialog closes, and the message stays until it is read.
        this.arming.expire('the outcome of the last order is unknown');
        const { said, account, real } = sent();
        this.live.newOrderUnknown(cid, {
          text: `${o.what === 'oco' ? 'OCO pair ' : ''}${said}`,
          account,
          real,
        });
        this.notify.sticky('warning', `${said} · ${account}. ${o.unknown(e)}`);
        close();
      }
    } finally {
      if (this.sendingAction === from) this.sendingAction = null;
      done();
    }
  }

  private async sendPlace(
    checked: ManualTradeRequest,
    ctx: ActionContext,
    intent: LadderIntent | null,
  ): Promise<void> {
    // The kind that was clicked goes with the order: the engine refuses it when its own quote says another.
    const request = intent ? { ...checked, expectedEntryType: intent.kind } : checked;
    if (this.safety())
      return this.sendNew(ctx, [request], {
        what: request.direction,
        intents: intent ? [intent] : [],
        request: () => firstValueFrom(this.trading.submit(request)),
        done: (res) => res.data?.message || res.message || 'Sent.',
        held: 'Sent for approval: the order waits for a second authorised person, and the engine judges it again when it is approved.',
        refused: 'The engine refused the order.',
        // A 409 may be this very ticket, sent before: not a clear "no".
        refusal: (e) =>
          (e as { status?: unknown } | null)?.status === 409 ? null : definiteRefusal(e),
        unknown: (e) => manualSubmissionWarning(e),
      });
    const old = this.priceAgeProblem();
    if (old) {
      this.fail(old);
      return;
    }
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.trading.submit(request));
      if (res?.status) {
        this.notify.success(res.data?.message || res.message || 'Sent.');
        this.closeActionNow();
        this.refreshOrders();
      } else if (res?.responseCode === '-202-approval') {
        // A four-eyes hold: accepted, waiting for a second authorised person — not a refusal,
        // and not something to send again. The approval interceptor announces a well-formed
        // hold; say it here only when it could not (no approvalId).
        const hold = res.data as unknown as { approvalId?: number | string } | null;
        if (hold?.approvalId === undefined || hold?.approvalId === null)
          this.notify.info(
            'Sent for approval: the order waits for a second authorised person, and the engine judges it again when it is approved.',
          );
        this.closeActionNow();
        this.refreshOrders();
      } else this.fail(res?.message || 'The engine refused the order.');
    } catch (error) {
      this.arming.disarm();
      this.closeActionNow();
      this.notify.warning(manualSubmissionWarning(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async sendOco(
    checked: [ManualTradeRequest, ManualTradeRequest],
    ctx: ActionContext,
    intents: readonly [LadderIntent, LadderIntent],
  ): Promise<void> {
    const legs: [ManualTradeRequest, ManualTradeRequest] = [
      { ...checked[0], expectedEntryType: intents[0].kind },
      { ...checked[1], expectedEntryType: intents[1].kind },
    ];
    if (this.safety()) {
      return this.sendNew(ctx, legs, {
        what: 'oco',
        intents,
        request: () =>
          firstValueFrom(this.trading.createOco({ accountId: legs[0].tradingAccountId, legs })),
        done: (res) => res.data?.message || res.message || 'OCO pair sent.',
        held: 'Sent for approval: the pair waits for a second authorised person.',
        refused: 'The engine refused the pair.',
        refusal: ocoRefusal,
        mayStillWork: ocoMayStillWork,
        unknown: () => OCO_NO_ANSWER,
      });
    }
    const account = this.accountId();
    if (account === null) return;
    const old = this.priceAgeProblem();
    if (old) {
      this.fail(old);
      return;
    }
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.trading.createOco({ accountId: account, legs }));
      if (res?.status) {
        this.notify.success(res.data?.message || res.message || 'OCO pair sent.');
        this.closeActionNow();
        this.refreshOrders();
      } else if (res?.responseCode === '-202-approval') {
        // Accepted for a second person, as in sendPlace: confirming again would ask for a second approval.
        const hold = res.data as unknown as { approvalId?: number | string } | null;
        if (hold?.approvalId === undefined || hold?.approvalId === null)
          this.notify.info('Sent for approval: the pair waits for a second authorised person.');
        this.closeActionNow();
        this.refreshOrders();
      } else {
        const why = res ? ocoMayStillWork(res) : null;
        if (why) this.refreshOrders();
        this.fail(why ?? (res?.data?.message || res?.message || 'The engine refused the pair.'));
      }
    } catch (e) {
      this.fail(e instanceof SubmissionNotSent ? e.message : (ocoRefusal(e) ?? OCO_NO_ANSWER));
    } finally {
      this.busy.set(false);
    }
  }

  private async sendMove(order: LadderOrder, to: number): Promise<void> {
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.trading.moveOrderEntry(
          order.id,
          movedLevels(order, to, this.digits()),
          newCorrelationId(),
        ),
      );
      if (res?.status) {
        this.notify.success(
          `Move of order ${order.id} to ${to} sent; the order changes when the EA confirms.`,
        );
        this.closeActionNow();
        this.refreshOrders();
      } else this.fail(res?.message || 'The engine refused the move.');
    } catch {
      this.fail('The move was not sent — the engine did not answer.');
    } finally {
      this.busy.set(false);
    }
  }

  private async sendCancel(order: LadderOrder): Promise<void> {
    this.busy.set(true);
    try {
      const res =
        order.ocoGroupId !== null
          ? await firstValueFrom(this.trading.cancelOco(order.ocoGroupId))
          : await firstValueFrom(this.trading.cancelOrder(order.id, newCorrelationId()));
      if (res?.status) {
        this.notify.success(res.message || 'Cancel sent.');
        this.closeActionNow();
        this.refreshOrders();
      } else {
        const open = res && order.ocoGroupId !== null ? ocoNotSettled(res) : null;
        if (open) this.refreshOrders();
        this.fail(open ?? (res?.message || 'The engine refused the cancel.'));
      }
    } catch {
      this.fail('The cancel was not sent — the engine did not answer.');
    } finally {
      this.busy.set(false);
    }
  }

  private fail(message: string): void {
    if (this.action()) this.actionError.set(message);
    else this.notify.error(message);
  }

  private closeActionNow(): void {
    this.action.set(null);
    this.actionError.set(null);
  }

  private refreshOrders(): void {
    const account = this.accountId();
    if (account !== null) void this.readOrders(this.symbol(), account, true);
  }

  readonly units = formatUnits;
}

const OCO_NO_ANSWER =
  'The engine did not answer: the OCO pair may or may not have been created. Check MT5 and the working orders before sending it again.';

/** Why the pair was refused, or null when that is not certain: a 409 may be this very pair, sent before. */
function ocoRefusal(e: unknown): string | null {
  return (e as { status?: unknown } | null)?.status === 409 ? null : definiteRefusal(e);
}

/** What cancelling this chip acts on: the pair it belongs to, else the order. */
function cancelTarget(o: LadderOrder): string {
  return o.ocoGroupId !== null ? ocoTarget(o.ocoGroupId) : orderTarget(o.id);
}
