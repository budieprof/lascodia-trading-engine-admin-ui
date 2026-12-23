/**
 * Decisions of the SMX id picker (`app-smx-id-picker`): what each kind reads, which permission it needs, and how a
 * list row becomes an option. Pure, so the spec can drive it without a DOM.
 */

export type PickerKind = 'strategy' | 'backtest' | 'portfolioBacktest' | 'account';

export interface PickerKindSpec {
  /** `strategies` → `strategies.read`, `accounts` → `accounts.read` (the list read's own key). */
  readonly permission: 'strategies' | 'accounts';
  /** Why the list read needs it (shown beside the key). */
  readonly why: string;
  readonly noun: string;
  readonly plural: string;
  readonly placeholder: string;
}

export const PICKER_KINDS: Record<PickerKind, PickerKindSpec> = {
  strategy: {
    permission: 'strategies',
    why: 'it lists the strategies by name',
    noun: 'strategy',
    plural: 'strategies',
    placeholder: 'Name, symbol or id',
  },
  backtest: {
    permission: 'strategies',
    why: 'it lists the backtest runs',
    noun: 'backtest run',
    plural: 'backtest runs',
    placeholder: 'Run id, symbol or status',
  },
  portfolioBacktest: {
    permission: 'strategies',
    why: 'it lists the portfolio backtest runs',
    noun: 'portfolio backtest run',
    plural: 'portfolio backtest runs',
    placeholder: 'Run name or id',
  },
  account: {
    permission: 'accounts',
    why: 'it lists the trading accounts',
    noun: 'trading account',
    plural: 'trading accounts',
    placeholder: 'Account name, login or id',
  },
};

export interface PickerOption {
  readonly id: number;
  /** What the record is called (its name, or a description built from its own fields). */
  readonly name: string;
  /** Secondary facts (status, symbol, window, currency…), from the row only. */
  readonly detail: string | null;
  /** Lower-cased text the client-side filter matches. */
  readonly haystack: string;
}

/** A positive whole id (`12`, ` 12 `, `#12`), else null. */
export function positivePickerId(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^#/, '');
  return /^[1-9]\d*$/.test(t) && Number(t) <= Number.MAX_SAFE_INTEGER ? Number(t) : null;
}

const day = (iso: unknown): string | null =>
  typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function option(id: number, name: string, details: (string | null | undefined)[]): PickerOption {
  const detail = details.filter((x): x is string => !!x).join(' · ') || null;
  return { id, name, detail, haystack: `#${id} ${id} ${name} ${detail ?? ''}`.toLowerCase() };
}

/** One list row as an option. Unknown fields are left out — never invented. */
export function pickerOptionOf(kind: PickerKind, row: unknown): PickerOption {
  const r = (row ?? {}) as Record<string, unknown>;
  const id = Number(r['id']);
  switch (kind) {
    case 'strategy':
      return option(id, str(r['name']) ?? `Strategy #${id} (no name)`, [
        [str(r['symbol']), str(r['timeframe'])].filter(Boolean).join(' ') || null,
        str(r['lifecycleStage']),
        str(r['status']),
      ]);
    case 'backtest': {
      const from = day(r['fromDate']);
      const to = day(r['toDate']);
      return option(id, `Backtest run #${id}${r['strategyId'] ? ` of strategy #${r['strategyId']}` : ''}`, [
        [str(r['symbol']), str(r['timeframe'])].filter(Boolean).join(' ') || null,
        from && to ? `${from} – ${to} (UTC)` : null,
        str(r['status']),
        str(r['evidenceInvalidatedReason']) ? 'excluded from evidence' : null,
      ]);
    }
    case 'portfolioBacktest': {
      const from = day(r['fromDate']);
      const to = day(r['toDate']);
      const members = typeof r['memberCount'] === 'number' ? `${r['memberCount']} members` : null;
      return option(id, str(r['name']) ?? `Portfolio backtest #${id}`, [
        from && to ? `${from} – ${to} (UTC)` : null,
        members,
        str(r['status']),
      ]);
    }
    case 'account':
      return option(id, str(r['accountName']) ?? `Account #${id} (no name)`, [
        str(r['accountId']) ? `login ${str(r['accountId'])}` : null,
        str(r['brokerName']) ?? str(r['brokerServer']),
        str(r['accountType']),
        str(r['currency']),
      ]);
  }
}

/** The options whose id, name or details contain every word typed (case-insensitive). Empty text = all. */
export function pickerFilter(options: readonly PickerOption[], text: string): PickerOption[] {
  const words = text.trim().replace(/^#/, '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...options];
  return options.filter((o) => words.every((w) => o.haystack.includes(w)));
}
