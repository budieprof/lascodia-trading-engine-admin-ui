import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { NotificationService } from '@core/notifications/notification.service';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { AccountScopeService } from '@core/scope/account-scope.service';
import { FeatureFlagsService } from '@core/feature-flags/feature-flags.service';
import {
  requestMatchesTarget,
  resolveTradeTarget,
  type AccountChoice,
  type TradeTarget,
} from '../workspace/linking/trade-target';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import { ALGORITHMS, ALGORITHM_HELP } from '@features/execution/execution.logic';
import type { ExecutionAlgorithm } from '@features/execution/execution.types';

import type { LiveQuote } from '../overlays/trade-layer';
import { manualSubmissionWarning, ManualTradingService } from './manual-trading.service';
import type {
  ManualTradePreview,
  ManualTradeResult,
  PendingKind,
  TicketDirection,
  TicketMode,
} from './manual-trading.types';
import {
  DEFAULT_TICKET,
  defaultBrackets,
  firstRefusal,
  flipBrackets,
  pendingKind,
  stopGuardProblem,
  ticketEntryNow,
  ticketEntryProblem,
  ticketRequest,
  type TicketState,
} from './ticket-model';
import { QUOTE_MAX_AGE_MS, quoteAgeMs, quoteIsAhead } from './live-order-edit';
import { roundPrice } from './trade-lines';

/** How long after the last change the ticket asks the engine for a new preview. */
const PREVIEW_DEBOUNCE_MS = 350;
/** While open and idle, the preview is re-read this often (the market moves; so do lots, spread and gates). */
const PREVIEW_REFRESH_MS = 10_000;

/**
 * The chart's order ticket (SP-I4): Buy / Sell on the chart symbol for ONE account, at market or at a price, with a
 * stop and a target the operator can also drag on the chart. Every change asks the engine for a dry run
 * (`trade-signal/preview`): lots from the account's risk profile, risk and reward in money, spread, swap, the exposure
 * after the trade, and every check the live path runs, each with its reason. Paper is the default; Live needs a second,
 * explicit click naming the account and the size. Submitting sends a manual SIGNAL — the engine judges it again, and a
 * live one then goes through Tier 1 and Tier 2 like any signal.
 */
@Component({
  selector: 'app-order-ticket',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ModalA11yDirective],
  template: `
    <!-- Non-modal (the chart stays usable: its brackets are dragged there), so Tab is not trapped; Escape
         closes it without sending anything, and focus starts on the close button — never on Submit. -->
    <section
      class="ticket"
      role="dialog"
      aria-modal="false"
      aria-label="Order ticket"
      data-testid="order-ticket"
      appModalA11y
      [appModalA11yTrap]="false"
      (dismiss)="close()"
    >
      <header class="ticket-head">
        <strong>{{ symbol() }}</strong>
        <span class="ticket-sub">manual order</span>
        <!-- UI05: which route this ticket is — always visible. -->
        <span
          class="route-badge"
          data-testid="ticket-route"
          title="Sent as a manual signal to the MT5 EA"
          >MT5 broker</span
        >
        <button
          type="button"
          class="ticket-x"
          (click)="close()"
          aria-label="Close the ticket"
          data-autofocus
        >
          ×
        </button>
      </header>

      <label class="ticket-row">
        <span>Account</span>
        <select (change)="setAccount($any($event.target).value)" data-testid="ticket-account">
          @if (state().accountId === null) {
            <!-- [selected] on the options: a [value] on the select is set before they exist, and shows the first. -->
            <option value="" [selected]="true">Choose an account</option>
          }
          @if (unlistedAccount(); as id) {
            <option [value]="id" [selected]="true">Account #{{ id }} (not in scope now)</option>
          }
          @for (a of accounts(); track a.id) {
            <option [value]="a.id" [selected]="a.id === state().accountId">
              {{ a.accountName || a.accountId }} · {{ a.accountId }} · {{ a.accountType }}
            </option>
          }
        </select>
      </label>

      <div class="ticket-sides" role="group" aria-label="Direction">
        <button
          type="button"
          class="side buy"
          [class.on]="state().direction === 'Buy'"
          (click)="setDirection('Buy')"
          data-testid="ticket-buy"
        >
          Buy {{ quote()?.ask ?? quote()?.bid | number: digitsFormat() }}
        </button>
        <button
          type="button"
          class="side sell"
          [class.on]="state().direction === 'Sell'"
          (click)="setDirection('Sell')"
          data-testid="ticket-sell"
        >
          Sell {{ quote()?.bid | number: digitsFormat() }}
        </button>
      </div>
      @if (quoteWarning(); as old) {
        <p class="ticket-warn" role="status" data-testid="ticket-quote-old">{{ old }}</p>
      }

      <div class="ticket-row">
        <span>Entry</span>
        <label class="inline"
          ><input
            type="radio"
            name="entry-kind"
            [checked]="state().atMarket"
            (change)="setAtMarket(true)"
          />
          Market</label
        >
        <label class="inline"
          ><input
            type="radio"
            name="entry-kind"
            [checked]="!state().atMarket"
            (change)="setAtMarket(false)"
          />
          At price</label
        >
        @if (!state().atMarket) {
          <input
            class="price"
            type="number"
            [step]="step()"
            [value]="state().entry ?? ''"
            (change)="setPrice('entry', $any($event.target).value)"
            aria-label="Entry price"
          />
        }
      </div>
      <label class="ticket-row">
        <span>Stop loss</span>
        <input
          class="price"
          type="number"
          [step]="step()"
          [value]="state().stop ?? ''"
          (change)="setPrice('stop', $any($event.target).value)"
          data-testid="ticket-stop"
        />
        @if ((preview()?.stopPips ?? null) !== null) {
          <small
            >{{ preview()!.stopPips | number: '1.1-1' }} {{ unitLabel() }} ·
            {{ preview()!.atr?.stopInAtr | number: '1.2-2' }} ATR</small
          >
        }
      </label>
      <label class="ticket-row">
        <span>Take profit</span>
        <input
          class="price"
          type="number"
          [step]="step()"
          [value]="state().target ?? ''"
          (change)="setPrice('target', $any($event.target).value)"
          data-testid="ticket-target"
        />
        @if ((preview()?.targetPips ?? null) !== null) {
          <small>{{ preview()!.targetPips | number: '1.1-1' }} {{ unitLabel() }}</small>
        }
      </label>
      @if (guardProblem(); as problem) {
        <p class="ticket-warn" data-testid="ticket-guard">{{ problem }}</p>
      }

      <div class="ticket-row" role="group" aria-label="Mode">
        <span>Mode</span>
        <label class="inline"
          ><input
            type="radio"
            name="mode"
            [checked]="state().mode === 'Paper'"
            (change)="setMode('Paper')"
          />
          Paper</label
        >
        <label class="inline"
          ><input
            type="radio"
            name="mode"
            [checked]="state().mode === 'Live'"
            (change)="setMode('Live')"
            data-testid="ticket-live"
          />
          Live</label
        >
      </div>

      @if (state().mode === 'Live') {
        <!-- Gaps program (execution): how the live ticket is executed. Direct = one order (as always); an
             algorithm sends child orders, each through the account risk check and the EA's gates. -->
        <div class="ticket-row" role="group" aria-label="Execution">
          <span>Execution</span>
          <select data-testid="ticket-algo" (change)="setAlgorithm($any($event.target).value)">
            @for (a of algorithms; track a) {
              <option [value]="a" [selected]="a === (state().algorithm ?? 'Direct')">{{
                a
              }}</option>
            }
          </select>
        </div>
        @if ((state().algorithm ?? 'Direct') !== 'Direct') {
          <div class="ticket-row" role="group" aria-label="Algorithm parameters">
            <span>Window (min)</span>
            <input
              type="number"
              min="1"
              data-testid="ticket-algo-minutes"
              [value]="state().algoMinutes ?? ''"
              (change)="setAlgoNumber('algoMinutes', $any($event.target).value)"
            />
            @if (state().algorithm === 'TWAP' || state().algorithm === 'VWAP') {
              <span>Slices</span>
              <input
                type="number"
                min="2"
                max="50"
                [value]="state().algoSlices ?? ''"
                (change)="setAlgoNumber('algoSlices', $any($event.target).value)"
              />
            }
            @if (state().algorithm === 'Iceberg') {
              <span>Show (lots)</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                [value]="state().algoDisplayLots ?? ''"
                (change)="setAlgoNumber('algoDisplayLots', $any($event.target).value)"
              />
            }
          </div>
          <p class="ticket-note" data-testid="ticket-algo-help">{{ algoHelp() }}</p>
        }
      }

      @if (preview(); as p) {
        <dl class="ticket-facts" data-testid="ticket-facts">
          @if (orderKind(); as kind) {
            <dt>Order type</dt>
            <dd data-testid="ticket-order-type">{{ state().direction }} {{ kind }}</dd>
          }
          <dt>Size</dt>
          <dd>
            @if (p.lotsAfterRiskCheck !== null) {
              {{ p.lotsAfterRiskCheck }} lots
            } @else if (p.lots !== null) {
              {{ p.lots }} lots (before the account risk check)
            } @else {
              —
            }
            @if (p.account.riskProfileName) {
              <small>{{ p.account.riskProfileName }}</small>
            }
          </dd>
          <dt>Risk</dt>
          <dd>
            @if (p.riskMoney !== null) {
              {{ p.riskMoney | number: '1.2-2' }} {{ p.account.currency }} ({{
                p.riskPctOfEquity | number: '1.2-2'
              }}% of equity)
            } @else {
              —
            }
          </dd>
          @if (p.rewardMoney !== null) {
            <dt>Reward</dt>
            <dd>
              {{ p.rewardMoney | number: '1.2-2' }} {{ p.account.currency }}
              @if (p.rewardRisk !== null) {
                · {{ p.rewardRisk | number: '1.2-2' }}R
              }
            </dd>
          }
          @if (p.quote) {
            <dt>Spread</dt>
            <dd>{{ p.quote.spreadPips | number: '1.1-1' }} {{ unitLabel() }}</dd>
          }
          @if ((p.swap?.perNight ?? null) !== null) {
            <dt>Swap / night</dt>
            <dd>{{ p.swap!.perNight | number: '1.2-2' }} {{ p.account.currency }}</dd>
          }
          @if (p.exposure) {
            <dt>{{ p.symbol }} after</dt>
            <dd>{{ p.exposure.symbolNetLots }} → {{ p.exposure.symbolNetLotsAfter }} lots net</dd>
          }
        </dl>
        <ul class="ticket-gates" data-testid="ticket-gates">
          @for (g of p.gates; track g.key) {
            <li
              [class.fail]="!g.passed && g.blocking"
              [class.info]="!g.passed && !g.blocking"
              [title]="g.detail"
            >
              <span class="mark">{{ g.passed ? '✓' : g.blocking ? '✕' : '!' }}</span>
              <span class="gate-name">{{ g.name }}</span>
              @if (!g.passed) {
                <span class="gate-detail">{{ g.detail }}</span>
              }
            </li>
          }
        </ul>
        @for (n of p.notes; track n) {
          <p class="ticket-note">{{ n }}</p>
        }
      } @else if (loading()) {
        <p class="ticket-note">Checking the ticket…</p>
      }
      @if (previewError(); as e) {
        <p class="ticket-warn">{{ e }}</p>
      }

      <footer class="ticket-foot">
        <small data-testid="ticket-context">{{ organisation() }} · {{ state().mode }} · MT5</small>
        @if (confirmLive(); as c) {
          <p class="ticket-live-warn" data-testid="ticket-live-confirm">
            Live {{ c.direction }}{{ c.kind ? ' ' + c.kind : '' }} {{ c.lots }} lots
            {{ symbol() }} on {{ c.accountType }} account {{ c.account }}.
            {{ c.accountType === 'Real' ? 'Real money.' : '' }} The engine checks it again, then
            Tier 1 and the account risk check.
            @if ((state().algorithm ?? 'Direct') !== 'Direct') {
              Executed through {{ state().algorithm }}: child orders, each checked again before the
              EA sends it.
            }
          </p>
          <button type="button" (click)="confirmLive.set(null)">Back</button>
          <button
            type="button"
            class="submit live"
            [disabled]="!canSubmit()"
            (click)="submit()"
            data-testid="ticket-confirm"
          >
            Send live order
          </button>
        } @else {
          <button
            type="button"
            class="submit"
            [class.buy]="state().direction === 'Buy'"
            [class.sell]="state().direction === 'Sell'"
            [disabled]="!canSubmit()"
            [title]="submitBlockedReason() ?? ''"
            (click)="askSubmit()"
            data-testid="ticket-submit"
          >
            {{ state().mode === 'Paper' ? 'Paper' : 'Live' }} {{ state().direction }}
            @if ((preview()?.lotsAfterRiskCheck ?? null) !== null) {
              {{ preview()!.lotsAfterRiskCheck }}
            }
          </button>
          @if (submitBlockedReason(); as why) {
            <p class="ticket-why" role="status" data-testid="ticket-why">{{ why }}</p>
          }
        }
      </footer>
    </section>
  `,
  styles: [
    `
      /* The dock around the ticket lets clicks fall through to the chart (pointer-events: none) and the ticket
         takes them back HERE: the dock's ".ticket-dock > *" rule is scoped to chart-trading's view and never
         matched this component's section, so every control on the ticket was unclickable. */
      .ticket {
        pointer-events: auto;
        width: 300px;
        max-height: calc(100% - 16px);
        overflow-y: auto;
        background: var(--surface-1, #1e222d);
        color: var(--text-1, #d1d4dc);
        border: 1px solid var(--border-1, #363a45);
        border-radius: 6px;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
        padding: 8px 10px;
        font-size: 12px;
      }
      .ticket-head {
        display: flex;
        align-items: baseline;
        gap: 6px;
        margin-bottom: 6px;
      }
      .ticket-sub {
        opacity: 0.7;
        flex: 1;
      }
      .route-badge {
        border: 1px solid currentColor;
        border-radius: 3px;
        padding: 0 4px;
        font-size: 10px;
        opacity: 0.85;
        white-space: nowrap;
      }
      .ticket-x {
        background: none;
        border: 0;
        color: inherit;
        font-size: 16px;
        cursor: pointer;
      }
      .ticket-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        margin: 4px 0;
      }
      .ticket-row > span:first-child {
        width: 72px;
        opacity: 0.8;
      }
      .ticket-row select {
        flex: 1;
        min-width: 0;
      }
      .inline {
        display: inline-flex;
        gap: 3px;
        align-items: center;
      }
      .price {
        width: 96px;
      }
      .ticket-sides {
        display: flex;
        gap: 6px;
        margin: 6px 0;
      }
      .side {
        flex: 1;
        padding: 6px;
        border-radius: 4px;
        border: 1px solid var(--border-1, #363a45);
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .side.buy.on {
        background: #26a69a;
        color: #fff;
      }
      .side.sell.on {
        background: #ef5350;
        color: #fff;
      }
      .ticket-facts {
        display: grid;
        grid-template-columns: auto 1fr;
        gap: 2px 8px;
        margin: 6px 0;
      }
      .ticket-facts dt {
        opacity: 0.7;
      }
      .ticket-facts dd {
        margin: 0;
      }
      .ticket-gates {
        list-style: none;
        padding: 0;
        margin: 4px 0;
      }
      .ticket-gates li {
        display: flex;
        gap: 4px;
        flex-wrap: wrap;
        padding: 1px 0;
      }
      .ticket-gates .mark {
        width: 12px;
        color: #26a69a;
      }
      .ticket-gates li.fail .mark,
      .ticket-gates li.fail .gate-detail {
        color: #ef5350;
      }
      .ticket-gates li.info .mark,
      .ticket-gates li.info .gate-detail {
        color: #f9a825;
      }
      .gate-detail {
        flex-basis: 100%;
        padding-left: 16px;
        opacity: 0.9;
      }
      .ticket-warn,
      .ticket-why {
        color: #ef5350;
        margin: 4px 0;
      }
      .ticket-note {
        opacity: 0.8;
        margin: 4px 0;
      }
      .ticket-live-warn {
        color: #f9a825;
        margin: 4px 0;
      }
      .ticket-foot {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 6px;
      }
      .submit {
        flex: 1;
        padding: 7px;
        border-radius: 4px;
        border: 0;
        color: #fff;
        background: #546e7a;
        cursor: pointer;
      }
      .submit.buy {
        background: #26a69a;
      }
      .submit.sell {
        background: #ef5350;
      }
      .submit.live {
        background: #e65100;
      }
      .submit:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
    `,
  ],
})
export class OrderTicketComponent {
  private readonly trading = inject(ManualTradingService);
  private readonly scope = inject(AccountScopeService);
  private readonly auth = inject(AuthService);
  readonly organisation = computed(() => this.auth.activeTenant()?.name ?? 'House');
  private readonly originalTenant = this.auth.activeTenant()?.id;
  readonly scopeProblem = computed(() => {
    if (this.auth.activeTenant()?.id !== this.originalTenant)
      return 'Organisation changed. Close this ticket and open a new one.';
    if (!this.auth.hasPermission(Permission.AccessTrader)) return 'Trading permission is required.';
    const id = this.state().accountId;
    if (id !== null && !this.scope.accountIds().includes(id))
      return 'This account is outside the current selection. Choose an account in scope.';
    return null;
  });
  private readonly notify = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  /**
   * P1-LINK (C14) trade-target guard, behind its own flag `chart-link-trade-guard` (default off). Off: nothing below
   * runs and the ticket behaves exactly as before. On: a ticket only submits for the instrument it was opened on, on
   * the selected main chart, with an account the operator chose (in the ticket or the scope), and the request is
   * checked against that target right before it is sent.
   */
  readonly linkGuard =
    inject(FeatureFlagsService, { optional: true })?.isOn('chart-link-trade-guard') ?? false;
  /** The pane the operator selected (`ChartLinkedCharts.activePane` when chosen); null when none was. */
  readonly activePaneId = input<string | null>(null);
  /** Bar Replay is on: a simulation, never a trade. */
  readonly replay = input(false);
  /** A spread or ratio series (US04): no instrument. */
  readonly synthetic = input(false);
  /** How the ticket's account was chosen (guard only). */
  private readonly accountChoice = signal<AccountChoice | null>(null);
  /** The instrument the ticket was opened on (guard only): a later symbol change is refused, not followed. */
  private readonly ticketSymbol = signal<string | null>(null);
  /** The guard's verdict; null with the flag off. */
  readonly linkTarget = computed<TradeTarget | null>(() => {
    if (!this.linkGuard) return null;
    const id = this.state().accountId;
    // An account the page filled in (a prefill) counts as chosen only when it is the scope's selection.
    const chosenBy =
      this.accountChoice() ??
      (id !== null && this.scope.effectiveSelectedId() === id ? 'scope' : null);
    return resolveTradeTarget({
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
        instrument: this.ticketSymbol(),
        account: id !== null && chosenBy !== null ? { id, chosenBy } : null,
      },
      accountsInScope: this.scope.accountIds(),
    });
  });

  readonly symbol = input.required<string>();
  readonly precision = input(5);
  /**
   * The label of the engine preview's distances (`stopPips`, `spreadPips`, …: the engine's pip, which is the point off
   * FX) — the chart's instrument facts (UI02). "—" until they are known.
   */
  readonly unitLabel = input<string>('—');
  readonly quote = input<LiveQuote | null>(null);
  /** The ticket's own state, two-way: the page moves its brackets when they are dragged on the chart. */
  readonly state = model.required<TicketState>();

  readonly closed = output<void>();
  readonly submitted = output<ManualTradeResult>();
  /** The latest dry run (the page labels the chart brackets with it). */
  readonly previewChange = output<ManualTradePreview | null>();

  readonly preview = signal<ManualTradePreview | null>(null);
  readonly previewError = signal<string | null>(null);
  readonly loading = signal(false);
  readonly submitting = signal(false);
  readonly confirmLive = signal<{
    direction: TicketDirection;
    /** Limit or Stop as shown in this confirmation; null at market. */
    kind: PendingKind | null;
    lots: number;
    account: string;
    accountType: string;
    /** The exact request this confirmation was built for — submit refuses any other. */
    key: string;
  } | null>(null);

  /** The ticket as the engine would receive it (null = not a request yet). */
  private readonly ticketKey = computed(() => {
    const r = ticketRequest(this.state(), this.symbol());
    return r ? JSON.stringify(r) : null;
  });
  /** The request the shown preview answered; a preview counts only for that exact request. */
  private readonly previewKey = signal<string | null>(null);
  /**
   * The dry run of THIS ticket — never one of an earlier edit still on screen during the 350 ms
   * debounce. Every gate (submit enabled, the live confirm, the send) reads this, not `preview`.
   */
  private readonly currentPreview = computed(() => {
    const key = this.ticketKey();
    return key !== null && this.previewKey() === key ? this.preview() : null;
  });
  /** What an "at price" ticket is on the engine's quote; null at market, or when that quote does not decide it. */
  readonly orderKind = computed<PendingKind | null>(() => {
    const p = this.currentPreview();
    return p && !this.state().atMarket ? pendingKind(p.direction, p.entry, p.quote) : null;
  });

  /** Accounts a ticket can be for: those with a live EA (paper tickets too — they are priced on that account). */
  readonly accounts = computed(() => {
    const ids = this.scope.accountIds();
    return this.scope.liveAccounts().filter((account) => ids.includes(account.id));
  });

  /** The ticket's account when it has left the list: the box must still name it, not show another account. */
  readonly unlistedAccount = computed(() => {
    const id = this.state().accountId;
    return id !== null && !this.accounts().some((a) => a.id === id) ? id : null;
  });

  readonly digitsFormat = computed(() => `1.${this.precision()}-${this.precision()}`);
  readonly step = computed(() => 10 ** -Math.max(0, this.precision()));
  /** Moves the age of the quote on when no new one arrives. */
  private readonly clock = signal(Date.now());
  /**
   * Why the prices on Buy and Sell are not the market now, or null. Said, never a block: the engine prices and checks the
   * ticket on its own quote. Such a quote sets no entry, stop or target.
   */
  readonly quoteWarning = computed(() => {
    const q = this.quote();
    if (!q) return null;
    this.clock();
    // Not the clock's value: it may lag a quote that just arrived.
    const now = Date.now();
    const age = quoteAgeMs(q, now);
    if (age === null && quoteIsAhead(q, now))
      return 'The time of the prices above is ahead of our clock: their age is not known. The engine uses its own price.';
    if (age === null) return 'The prices above carry no time: they may be old.';
    return age > QUOTE_MAX_AGE_MS
      ? `The prices above are ${Math.round(age / 1000)} s old. The engine uses its own price.`
      : null;
  });
  /** The entry on the chart's quote; at market on an old quote, the engine's (null until it has checked the ticket). */
  private readonly entry = computed(() => {
    this.clock();
    return ticketEntryNow(this.state(), this.quote(), Date.now(), this.currentPreview());
  });

  /** The guard, as the chart applies it before asking (the engine applies it again). */
  readonly guardProblem = computed(() => {
    const p = this.preview();
    const s = this.state();
    return stopGuardProblem(
      s.direction,
      this.entry(),
      s.stop,
      p?.atr?.value ?? null,
      p?.atr?.minStopMultiple ?? 1,
      this.precision(),
    );
  });

  readonly submitBlockedReason = computed(() => {
    if (this.scopeProblem()) return this.scopeProblem();
    const target = this.linkTarget();
    if (target && !target.ok && (target.code !== 'no-account' || this.state().accountId !== null))
      return target.reason;
    if (this.state().accountId === null) return 'Choose the account the ticket is for.';
    const entryProblem = ticketEntryProblem(this.state());
    if (entryProblem) return entryProblem;
    if (this.guardProblem()) return this.guardProblem();
    const p = this.currentPreview();
    if (!p)
      return this.loading() || this.preview() !== null
        ? 'Checking the edited ticket…'
        : 'Waiting for the engine to check the ticket.';
    const refused = firstRefusal(p.gates)?.detail ?? p.refusedReason;
    if (refused) return refused;
    if (this.state().mode === 'Live' && !this.state().atMarket && this.orderKind() === null)
      return 'The engine’s quote does not say whether this price is a limit or a stop. Change the entry price or wait for the next check.';
    return null;
  });

  readonly canSubmit = computed(
    () =>
      !this.submitting() &&
      !this.loading() &&
      !!this.currentPreview()?.canSubmit &&
      !this.submitBlockedReason(),
  );

  constructor() {
    // Default account: the scope's single account, else the only live one.
    effect(() => {
      const s = this.state();
      if (s.accountId !== null) return;
      const id =
        this.scope.effectiveSelectedId() ??
        (this.accounts().length === 1 ? this.accounts()[0].id : null);
      if (id !== null) untracked(() => this.state.set({ ...s, accountId: id }));
      // Owner decision 2026-12-26: a legitimate order needs no extra step, so the only live account filled in
      // here counts as the scope's choice (the guard's 'sole' refusal is not used by the ticket).
      if (id !== null && this.linkGuard) untracked(() => this.accountChoice.set('scope'));
    });
    if (this.linkGuard)
      // The instrument the ticket opened on, pinned once.
      effect(() => {
        const symbol = this.symbol();
        if (untracked(this.ticketSymbol) === null) untracked(() => this.ticketSymbol.set(symbol));
      });

    // Every change: a fresh dry run, debounced; a reply for an older ticket is dropped.
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect((onCleanup) => {
      const request = ticketRequest(this.state(), this.symbol());
      this.confirmLive.set(null);
      ++this.seq;
      this.loading.set(false);
      if (!request || this.scopeProblem()) {
        this.preview.set(null);
        this.previewKey.set(null);
        this.previewChange.emit(null);
        return;
      }
      timer = setTimeout(() => this.runPreview(), PREVIEW_DEBOUNCE_MS);
      onCleanup(() => clearTimeout(timer));
    });
    const refresh = setInterval(() => {
      if (!this.submitting() && !this.confirmLive()) this.runPreview();
    }, PREVIEW_REFRESH_MS);
    const age = setInterval(() => this.clock.set(Date.now()), 1_000);
    this.destroyRef.onDestroy(() => {
      clearInterval(refresh);
      clearInterval(age);
      clearTimeout(timer);
    });
  }

  private seq = 0;
  private runPreview(): void {
    const request = ticketRequest(this.state(), this.symbol());
    if (!request || this.scopeProblem()) return;
    const seq = ++this.seq;
    const key = JSON.stringify(request);
    this.loading.set(true);
    this.trading
      .preview(request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (seq !== this.seq) return;
          this.loading.set(false);
          if (key !== this.ticketKey() || this.scopeProblem()) return;
          if (
            !res?.status ||
            !res.data ||
            res.data.account.id !== request.tradingAccountId ||
            (res.data.canSubmit && res.data.mode !== request.mode)
          ) {
            this.preview.set(null);
            this.previewKey.set(null);
            this.previewError.set(
              res?.status
                ? 'The preview does not match this account or mode.'
                : res?.message || 'The engine could not check the ticket.',
            );
            this.previewChange.emit(null);
            return;
          }
          this.previewError.set(null);
          this.preview.set(res.data);
          this.previewKey.set(key);
          this.previewChange.emit(res.data);
          this.applyDefaultBrackets(res.data);
        },
        error: () => {
          if (seq !== this.seq) return;
          this.loading.set(false);
          this.previewKey.set(null);
          this.preview.set(null);
          this.previewChange.emit(null);
          this.previewError.set('The engine did not answer the ticket check.');
        },
      });
  }

  /** The first answer with an ATR places a stop the guard accepts (1.5 ATR) and a 2R target, if none is set. */
  private applyDefaultBrackets(p: ManualTradePreview): void {
    const s = this.state();
    if (s.stop !== null || s.target !== null || !p.atr || !(p.entry > 0)) return;
    const b = defaultBrackets(s.direction, p.entry, p.atr.value, this.precision());
    if (b) this.state.set({ ...s, stop: b.stop, target: b.target });
  }

  setAccount(raw: string): void {
    const id = Number(raw);
    this.state.update((s) => ({ ...s, accountId: Number.isFinite(id) && id > 0 ? id : null }));
    if (this.linkGuard) this.accountChoice.set(Number.isFinite(id) && id > 0 ? 'ticket' : null);
  }

  setDirection(direction: TicketDirection): void {
    const s = this.state();
    if (s.direction === direction) return;
    const entry = this.entry();
    const flipped =
      entry !== null
        ? flipBrackets(entry, s.stop, s.target, this.precision())
        : { stop: null, target: null };
    this.state.set({ ...s, direction, ...flipped });
  }

  setAtMarket(atMarket: boolean): void {
    this.state.update((s) => ({
      ...s,
      atMarket,
      entry: atMarket ? s.entry : (s.entry ?? this.entry()),
    }));
  }

  setMode(mode: TicketMode): void {
    this.state.update((s) => ({ ...s, mode }));
  }

  /** Gaps program (execution): the live ticket's execution algorithm. */
  protected readonly algorithms = ALGORITHMS;
  readonly algoHelp = computed(
    () =>
      ALGORITHM_HELP[this.state().algorithm ?? 'Direct'] +
      ' The whole size passes the account risk check first; every child does again. Needs execution algorithms switched on.',
  );

  setAlgorithm(algorithm: ExecutionAlgorithm): void {
    this.state.update((s) => ({ ...s, algorithm }));
  }

  setAlgoNumber(field: 'algoMinutes' | 'algoSlices' | 'algoDisplayLots', raw: string): void {
    const v = Number(raw);
    this.state.update((s) => ({
      ...s,
      [field]: raw === '' || !Number.isFinite(v) || v <= 0 ? null : v,
    }));
  }

  setPrice(field: 'entry' | 'stop' | 'target', raw: string): void {
    const v = Number(raw);
    const price =
      raw === '' || !Number.isFinite(v) || v <= 0 ? null : roundPrice(v, this.precision());
    this.state.update((s) => ({ ...s, [field]: price }));
  }

  /** × or Escape. Never mid-submit: the engine's answer (sent / refused, and why) must reach the operator. */
  close(): void {
    if (!this.submitting()) this.closed.emit();
  }

  /** Paper submits at once; Live asks once more, naming the account and the size. */
  askSubmit(): void {
    const p = this.currentPreview();
    const key = this.ticketKey();
    if (!this.canSubmit() || !p || key === null) return;
    if (this.state().mode === 'Live') {
      this.confirmLive.set({
        direction: p.direction,
        kind: this.orderKind(),
        lots: p.lotsAfterRiskCheck ?? p.lots ?? 0,
        account: p.account.accountId,
        accountType: p.account.accountType,
        key,
      });
      return;
    }
    this.submit();
  }

  submit(): void {
    const request = ticketRequest(this.state(), this.symbol());
    if (!request || this.submitting()) return;
    const key = JSON.stringify(request);
    // Only the exact ticket the engine just checked (and, live, the one the operator confirmed)
    // is sent: an edit after the confirm opened makes it stale, and it is asked again.
    if (this.previewKey() !== key || !this.canSubmit()) {
      this.confirmLive.set(null);
      return;
    }
    if (this.state().mode === 'Live' && this.confirmLive()?.key !== key) {
      this.confirmLive.set(null);
      return;
    }
    // The kind the person confirmed. A check that answered after the confirm opened may say the price has crossed.
    const kind = this.state().mode === 'Live' ? (this.confirmLive()?.kind ?? null) : null;
    if (this.state().mode === 'Live' && kind !== this.orderKind()) {
      this.confirmLive.set(null);
      this.notify.warning(
        `Nothing was sent: the price moved, so this is no longer a ${kind ?? 'market'} order. Check the ticket again.`,
      );
      return;
    }
    const target = this.linkTarget();
    if (target) {
      // The last check before the request leaves: exactly the selected instrument and account.
      const why = requestMatchesTarget(request, target);
      if (why) {
        this.confirmLive.set(null);
        this.notify.warning(why);
        return;
      }
    }
    this.submitting.set(true);
    this.trading
      .submit(kind ? { ...request, expectedEntryType: kind } : request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.submitting.set(false);
          this.confirmLive.set(null);
          if (res?.status && res.data) {
            this.notify.success(res.data.message || res.message || 'Ticket sent.');
            this.submitted.emit(res.data);
            return;
          }
          if (res?.responseCode === '-202-approval') {
            // Parked for a second authorised person — accepted, not refused, so never an error
            // and never an invitation to resend. The approval interceptor announces a well-formed
            // hold (it carries an approvalId); say it here only when it could not.
            const hold = res.data as unknown as { approvalId?: number | string } | null;
            if (hold?.approvalId === undefined || hold?.approvalId === null)
              this.notify.info(
                'Sent for approval: the ticket waits for a second authorised person, and the engine judges it again when it is approved.',
              );
            // Reset the ticket (account, mode and side stay; the levels belonged to this order).
            this.preview.set(null);
            this.previewKey.set(null);
            this.previewChange.emit(null);
            this.state.update((st) => ({
              ...DEFAULT_TICKET,
              accountId: st.accountId,
              mode: st.mode,
              direction: st.direction,
            }));
            return;
          }
          // Refused: show the engine's judgement (it re-ran every check) and keep the ticket.
          if (res?.data?.preview) {
            this.preview.set(res.data.preview);
            this.previewKey.set(key);
            this.previewChange.emit(res.data.preview);
          }
          this.notify.error(res?.message || 'The ticket was refused.');
        },
        error: (error: unknown) => {
          this.submitting.set(false);
          this.confirmLive.set(null);
          this.notify.warning(manualSubmissionWarning(error));
        },
      });
  }
}
