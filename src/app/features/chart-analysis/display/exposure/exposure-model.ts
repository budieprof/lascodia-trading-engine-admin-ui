import type { ExternalBrokerPosition, TradingAccountDto } from '@core/api/api.types';

export type ExposureAccount = Pick<TradingAccountDto, 'id' | 'externalExposure'> & {
  /** A delayed response did not replace this account's last confirmed rows. */
  readonly ignoredSnapshot?: { readonly asOfMs: number; readonly isStale: boolean };
};
export interface ExternalEntry {
  readonly accountId: number;
  readonly position: ExternalBrokerPosition;
  readonly asOfMs: number;
  readonly stale: boolean;
}

export type ReadState<T> =
  | { kind: 'ready'; rows: readonly T[]; capped?: boolean }
  | { kind: 'loading' | 'hidden' }
  | { kind: 'unavailable'; reason: string; previous?: readonly T[] };

interface Scoped {
  tradingAccountId?: number;
  symbol: string | null;
  status: string;
  isPaper: boolean;
}
interface Position extends Scoped {
  direction: string;
  openLots: number;
  tradedLots: number | null;
  stopLoss: number | null;
  brokerPositionId: string | null;
}

export interface ExposureInputs {
  symbol: string;
  accountIds: readonly number[];
  nowMs: number;
  positions: ReadState<Position>;
  orders: ReadState<Scoped>;
  accounts: ReadState<ExposureAccount>;
  tradesVisible: boolean;
  showPositions: boolean;
  showOrders: boolean;
}

/** Undefined counts are unknown. A partial answer can still have rows worth showing. */
export interface ExposureSummary {
  readonly positions?: number;
  readonly pending?: number;
  readonly external?: number;
  readonly elsewhere?: number;
  readonly noStop?: number;
  readonly hiddenPositions: number;
  readonly hiddenOrders: number;
  readonly duplicateTickets: number;
  readonly externalEntries: readonly ExternalEntry[];
  readonly stale: boolean;
  readonly messages: readonly string[];
  readonly compact: readonly string[];
  readonly warnings: readonly string[];
}

function read<T>(
  feed: ReadState<T>,
  name: string,
  permission: string,
  warnings: string[],
): readonly T[] | undefined {
  switch (feed.kind) {
    case 'loading':
      warnings.push(name + ' loading');
      return;
    case 'hidden':
      warnings.push(name + ' hidden · needs ' + permission);
      return;
    case 'unavailable':
      warnings.push(
        name + ' unavailable · ' + feed.reason + (feed.previous?.length ? ' · last known' : ''),
      );
      return feed.previous?.length ? feed.previous : undefined;
    case 'ready':
      if (feed.capped) warnings.push(name + ' capped · partial results');
      return feed.rows;
  }
}

function ticketKey(account: number, ticket: number | string | null): string | null {
  if (typeof ticket === 'number' && !Number.isSafeInteger(ticket)) return null;
  return ticket && /^[1-9]\d*$/.test(String(ticket)) ? account + '/' + ticket : null;
}

function describeSide(rows: readonly { side: string; lots: number }[]): string {
  const sides = new Map<string, number>();
  for (const { side, lots } of rows) {
    const word = /^(buy|long)$/i.test(side)
      ? 'long'
      : /^(sell|short)$/i.test(side)
        ? 'short'
        : 'side unknown';
    sides.set(word, (sides.get(word) ?? 0) + (Number.isFinite(lots) && lots > 0 ? lots : NaN));
  }
  return [...sides]
    .map(([side, lots]) =>
      Number.isFinite(lots)
        ? ' · ' + Number(lots.toFixed(8)) + ' lots ' + side
        : ' · lots unknown · ' + side,
    )
    .join('');
}

export function exposureSummary(input: ExposureInputs): ExposureSummary {
  const warnings: string[] = [];
  const messages: string[] = [];
  const compact: string[] = [];
  const ids = new Set(input.accountIds);
  const symbol = input.symbol.toUpperCase();
  const scoped = (row: Scoped) =>
    row.tradingAccountId != null &&
    ids.has(row.tradingAccountId) &&
    row.symbol?.toUpperCase() === symbol;
  if (!ids.size) warnings.push('Exposure unavailable · no live accounts in scope');
  const positions = read(input.positions, 'Account positions', 'orders.read', warnings)?.filter(
    (row) => scoped(row) && (row.status === 'Open' || row.status === 'Closing'),
  );
  const orders = read(input.orders, 'Pending orders', 'orders.read', warnings)?.filter(
    (row) => scoped(row) && ['Pending', 'Submitted', 'PartialFill'].includes(row.status),
  );
  const accounts = read(input.accounts, 'External exposure', 'accounts.read', warnings);
  const managed = new Set<string>();
  const entries: ExternalEntry[] = [];
  let duplicateTickets = 0;
  let validSnapshots = 0;
  let stale = false;
  let ageMs = 0;
  let unknownAge = false;
  let retained = false;
  let elsewhere = 0;
  const noStop = positions?.filter((row) => row.stopLoss == null || !(row.stopLoss > 0)).length;
  const positionCount =
    ids.size &&
    positions &&
    (positions.length || (input.positions.kind === 'ready' && !input.positions.capped))
      ? positions.length
      : undefined;
  const orderCount =
    ids.size && orders && (orders.length || (input.orders.kind === 'ready' && !input.orders.capped))
      ? orders.length
      : undefined;
  if (positionCount !== undefined && positions) {
    for (const row of positions) {
      const key = ticketKey(row.tradingAccountId!, row.brokerPositionId);
      if (key && !row.isPaper) managed.add(key);
    }
    for (const paper of [false, true]) {
      const subset = positions.filter((row) => row.isPaper === paper);
      if (subset.length || (!paper && !positions.length)) {
        compact.push((paper ? 'PAPER ' : 'ACCT ') + subset.length);
        messages.push(
          (paper ? 'PAPER ' : 'ACCT ') +
            subset.length +
            (subset.length === 1 ? ' position' : ' positions') +
            describeSide(
              subset.map((row) => ({
                side: row.direction,
                lots: row.openLots || row.tradedLots || NaN,
              })),
            ),
        );
      }
    }
    if (noStop) warnings.push(noStop + ' NO STOP');
  }
  if (orderCount !== undefined && orders) {
    const text =
      orders.length +
      ' pending' +
      (orders.some((o) => o.isPaper)
        ? ' · ' + orders.filter((o) => o.isPaper).length + ' paper'
        : '');
    messages.push(text);
    compact.push(text);
  }
  if (accounts) {
    const byAccount = new Map(accounts.map((a) => [a.id, a]));
    for (const accountId of ids) {
      const account = byAccount.get(accountId);
      const snapshot = account?.externalExposure;
      if (!snapshot || !Array.isArray(snapshot.positions)) {
        warnings.push(
          'External exposure unavailable · account #' + accountId + ' snapshot not reported',
        );
        continue;
      }
      validSnapshots++;
      const ignored = account?.ignoredSnapshot;
      if (ignored) {
        retained = true;
        const delay = input.nowMs - ignored.asOfMs;
        const age =
          Number.isFinite(delay) && ignored.asOfMs > 0 && delay >= 0
            ? Math.floor(delay / 1000) +
              ' s old' +
              (ignored.isStale || delay > 60_000 ? ' · stale' : '')
            : 'age unknown';
        warnings.push(
          'External snapshot ' + age + ' ignored · account #' + accountId + ' · showing last known',
        );
      }
      const age = input.nowMs - snapshot.asOfMs;
      const validAge = Number.isFinite(age) && snapshot.asOfMs > 0 && age >= 0;
      const old =
        snapshot.isStale ||
        !validAge ||
        age > 60_000 ||
        !!ignored ||
        input.accounts.kind === 'unavailable';
      stale ||= old;
      if (validAge) ageMs = Math.max(ageMs, age);
      else {
        unknownAge = true;
        warnings.push('External snapshot age unknown · account #' + accountId);
      }
      // A ticket belongs to one account. Never coerce long broker strings
      // to numbers, or collapse rows with an untrustworthy ticket.
      const unique = new Map<string | number, ExternalBrokerPosition>();
      let conflict = false;
      for (const [index, position] of snapshot.positions.entries()) {
        const key = ticketKey(accountId, position.ticket);
        if (key && managed.has(key)) {
          duplicateTickets++;
          continue;
        }
        const previous = key ? unique.get(key) : undefined;
        if (previous) {
          duplicateTickets++;
          const sameSymbol = previous.symbol?.toUpperCase() === position.symbol?.toUpperCase();
          conflict ||=
            !sameSymbol ||
            previous.side !== position.side ||
            previous.volume !== position.volume ||
            previous.entryPrice !== position.entryPrice;
          // Keep one actual reported row. Prefer a drawable entry for this chart.
          if (
            position.symbol?.toUpperCase() !== symbol ||
            (sameSymbol && Number.isFinite(previous.entryPrice))
          )
            continue;
        }
        unique.set(key ?? index, position);
      }
      if (conflict)
        warnings.push('External exposure · conflicting ticket details for account #' + accountId);
      for (const position of unique.values()) {
        if (position.symbol?.toUpperCase() === symbol) {
          entries.push({ accountId, position, asOfMs: snapshot.asOfMs, stale: old });
        } else elsewhere++;
      }
    }
  }
  if (validSnapshots) {
    const ageText = 'External snapshot ' + Math.floor(ageMs / 1000) + ' s old';
    if (!unknownAge) {
      if (!stale) compact.push('Snapshot ' + Math.floor(ageMs / 1000) + ' s old');
      (stale ? warnings : messages).push(ageText + (stale ? ' · stale' : ''));
    } else if (stale) warnings.push('External data stale');
    const partial =
      retained ||
      validSnapshots !== ids.size ||
      input.accounts.kind !== 'ready' ||
      input.accounts.capped;
    if (entries.length || !partial) {
      compact.push('EXT ' + entries.length);
      messages.push(
        'EXT ' +
          entries.length +
          ' on ' +
          symbol +
          describeSide(
            entries.map(({ position }) => ({ side: position.side, lots: position.volume })),
          ),
      );
    }
    if (elsewhere || !partial) {
      messages.push(elsewhere + ' external on other symbols');
      compact.push(elsewhere + ' external elsewhere');
    }
    if (entries.length || elsewhere) messages.push('External protection not reported');
  }
  const hiddenPositions =
    input.tradesVisible && input.showPositions ? 0 : (positions?.length ?? 0) + entries.length;
  const hiddenOrders = input.tradesVisible && input.showOrders ? 0 : (orders?.length ?? 0);
  if (hiddenPositions)
    warnings.push(
      hiddenPositions + (hiddenPositions === 1 ? ' position' : ' positions') + ' hidden on chart',
    );
  if (hiddenOrders)
    warnings.push(hiddenOrders + (hiddenOrders === 1 ? ' order' : ' orders') + ' hidden on chart');
  const complete =
    !retained &&
    validSnapshots > 0 &&
    validSnapshots === ids.size &&
    input.accounts.kind === 'ready' &&
    !input.accounts.capped;
  return {
    positions: positionCount,
    pending: orderCount,
    external: entries.length || complete ? entries.length : undefined,
    elsewhere: elsewhere || complete ? elsewhere : undefined,
    hiddenPositions,
    hiddenOrders,
    noStop: positionCount !== undefined ? noStop : undefined,
    duplicateTickets,
    stale,
    messages,
    compact,
    warnings,
    externalEntries: entries,
  };
}
