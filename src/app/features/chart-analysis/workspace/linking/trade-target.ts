/**
 * C14 (P1-LINK): which instrument and account a trading action from one pane of a multi-chart layout may use.
 *
 * Linked charts share a symbol, an interval, a crosshair and a time range; they never share a trading target. A
 * trading action (opening or submitting the order ticket, "Stage…" on a position tool, dragging a trading line,
 * closing a position) may use only the instrument and the account the operator selected explicitly, on the pane the
 * operator selected explicitly. Anything else is refused, with words.
 *
 * Pure, and a guard only: it makes no request, calls no trading code and never places an order. It can only refuse.
 * The existing checks of the order ticket and the engine still apply after it; it never replaces one of them.
 */

/** The trading actions a pane can start. */
export type TradeAction =
  | 'open-ticket'
  | 'submit-ticket'
  | 'stage-order'
  | 'modify-line'
  | 'close-position'
  | 'cancel-order';

/** Words for each action, as a refusal names it. */
export const TRADE_ACTION_LABELS: Readonly<Record<TradeAction, string>> = {
  'open-ticket': 'Opening the order ticket',
  'submit-ticket': 'Submitting the order',
  'stage-order': 'Staging an order',
  'modify-line': 'Moving a trading line',
  'close-position': 'Closing a position',
  'cancel-order': 'Cancelling an order',
};

/** The pane an action came from, as it is now. */
export interface TradeSourcePane {
  /** 'main' for the main chart, else the split panel's id. */
  id: string;
  /** What the pane shows now; null or blank when it shows nothing. */
  symbol: string | null;
  /** A spread or ratio series (US04): no instrument. */
  synthetic?: boolean;
  /** Bar Replay is on in this pane: a simulation, not the market. */
  replay?: boolean;
}

/**
 * How the account was chosen:
 * - `ticket`: the operator picked it in the ticket's account list;
 * - `scope`: the operator's single-account scope selection in the console header;
 * - `sole`: filled in because it was the only live account. Nobody chose it, so it is not explicit.
 */
export type AccountChoice = 'ticket' | 'scope' | 'sole';

/** What the operator selected for trading. */
export interface TradeSelection {
  /** The pane the operator made active by clicking or focusing it; null when none was. */
  activePaneId: string | null;
  /** The instrument the trading surface is for (the ticket's symbol when it was opened); null when none. */
  instrument: string | null;
  account: { id: number; chosenBy: AccountChoice } | null;
}

export interface TradeTargetInput {
  action: TradeAction;
  /**
   * `operator`: the operator's own click, key or drag on this pane. `link`: the action reached this pane through a
   * link group (symbol, interval, crosshair or time sync, or a synchronised drawing). A link never trades.
   */
  origin: 'operator' | 'link';
  source: TradeSourcePane;
  selection: TradeSelection;
  /** The account ids in the console's scope now. */
  accountsInScope: readonly number[];
  /** The panes that carry a trading surface. Today only the main chart has the order ticket and trading lines. */
  tradablePanes?: readonly string[];
}

export type TradeRefusalCode =
  | 'linked-origin'
  | 'no-active-pane'
  | 'not-active-pane'
  | 'pane-not-tradable'
  | 'no-instrument'
  | 'synthetic'
  | 'replay'
  | 'no-selected-instrument'
  | 'instrument-mismatch'
  | 'no-account'
  | 'account-not-chosen'
  | 'account-out-of-scope';

export type TradeTarget =
  | { ok: true; paneId: string; symbol: string; accountId: number }
  | { ok: false; code: TradeRefusalCode; reason: string };

/** Only the main chart has a trading surface today. */
export const DEFAULT_TRADABLE_PANES: readonly string[] = ['main'];

/** A pane as a refusal names it. */
export function paneName(id: string): string {
  return id === 'main' ? 'the main chart' : `chart ${id}`;
}

/** Instruments compare by their trimmed, upper-case symbol. Nothing else is normalised. */
function sameInstrument(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

function refuse(code: TradeRefusalCode, reason: string): TradeTarget {
  return { ok: false, code, reason };
}

/**
 * The instrument and account `input.action` may use, or why it may not run. The checks run in a fixed order and the
 * first that fails is the answer.
 */
export function resolveTradeTarget(input: TradeTargetInput): TradeTarget {
  const what = TRADE_ACTION_LABELS[input.action] ?? 'This trading action';
  const { source, selection } = input;
  const tradable = input.tradablePanes ?? DEFAULT_TRADABLE_PANES;

  if (input.origin !== 'operator')
    return refuse(
      'linked-origin',
      `${what} cannot come through a linked chart. Linked charts share the view, never the trade.`,
    );
  if (selection.activePaneId === null)
    return refuse(
      'no-active-pane',
      `${what} needs a selected chart. Click the chart to trade from.`,
    );
  if (selection.activePaneId !== source.id)
    return refuse(
      'not-active-pane',
      `${what} came from ${paneName(source.id)}, but ${paneName(selection.activePaneId)} is selected. Select ${paneName(source.id)} first.`,
    );
  if (!tradable.includes(source.id))
    return refuse(
      'pane-not-tradable',
      `${what} is not available on ${paneName(source.id)}. Trade from the main chart.`,
    );
  const shown = (source.symbol ?? '').trim();
  if (!shown)
    return refuse(
      'no-instrument',
      `${what} needs an instrument, and ${paneName(source.id)} shows none.`,
    );
  if (source.synthetic)
    return refuse(
      'synthetic',
      `${what} is not possible on ${shown}: a spread or ratio is not an instrument.`,
    );
  if (source.replay)
    return refuse(
      'replay',
      `${what} is not possible during Bar Replay. Replay is a simulation; leave it to trade.`,
    );
  const chosen = (selection.instrument ?? '').trim();
  if (!chosen)
    return refuse(
      'no-selected-instrument',
      `${what} needs the instrument selected for trading. Open the order ticket on ${shown}.`,
    );
  if (!sameInstrument(chosen, shown))
    return refuse(
      'instrument-mismatch',
      `${what} is for ${chosen}, but ${paneName(source.id)} now shows ${shown}. Close the ticket and open it again on ${shown}.`,
    );
  const account = selection.account;
  if (account === null)
    return refuse('no-account', `${what} needs an account. Choose the account in the ticket.`);
  if (!Number.isInteger(account.id) || account.id <= 0)
    return refuse('no-account', `${what} needs an account. The selected account is not valid.`);
  if (account.chosenBy !== 'ticket' && account.chosenBy !== 'scope')
    return refuse(
      'account-not-chosen',
      `${what} needs an account you choose. Account ${account.id} was filled in because it is the only live one; choose it in the ticket to confirm.`,
    );
  if (!input.accountsInScope.includes(account.id))
    return refuse(
      'account-out-of-scope',
      `${what} cannot use account ${account.id}: it is outside the current selection. Choose an account in scope.`,
    );
  return { ok: true, paneId: source.id, symbol: chosen, accountId: account.id };
}

/**
 * The last check before a request leaves: the request's account and symbol must be the target's, exactly. Returns
 * the refusal in words, or null when they agree. The request is read, never changed.
 */
export function requestMatchesTarget(
  request: { tradingAccountId: number; symbol: string } | null,
  target: TradeTarget,
): string | null {
  if (!target.ok) return target.reason;
  if (request === null)
    return 'There is no order to check against the selected instrument and account.';
  if (request.tradingAccountId !== target.accountId)
    return `The order is for account ${request.tradingAccountId}, but account ${target.accountId} is selected. Nothing was sent.`;
  if (!sameInstrument(request.symbol, target.symbol))
    return `The order is for ${request.symbol}, but ${target.symbol} is selected. Nothing was sent.`;
  return null;
}
