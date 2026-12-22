import type {
  AccountSwapOverride,
  AccountSwapPolicy,
  SetAccountSwapPolicyBody,
  SwapDetectionOutcome,
  SwapEvidenceRow,
  SwapPolicyKind,
} from './swap-policy.types';

/** Mirrors `AccountSwapPolicies.MaxOverrides` / `MaxAbsSwap` in the engine. */
export const MAX_OVERRIDES = 200;
export const MAX_ABS_SWAP = 1_000_000;
export const MAX_NOTE = 1000;

export const POLICY_KINDS: readonly SwapPolicyKind[] = ['Standard', 'SwapFree', 'Custom'];

export const POLICY_LABEL: Record<SwapPolicyKind, string> = {
  Standard: 'Standard',
  SwapFree: 'Swap-free',
  Custom: 'Custom',
};

export const POLICY_HELP: Record<SwapPolicyKind, string> = {
  Standard: 'Pays what each symbol spec reports.',
  SwapFree: 'Charged no swap on any symbol (Islamic / swap-free account).',
  Custom:
    'Per-symbol long/short swap overrides, in the unit of each symbol spec; other symbols pay their spec.',
};

export function policyLabel(policy: string | null | undefined): string {
  return POLICY_LABEL[policy as SwapPolicyKind] ?? policy ?? '—';
}

/** The picker's options: the engine's `policyOptions` when it sent them, else the three it knows. */
export function policyOptions(row: AccountSwapPolicy | null | undefined): SwapPolicyKind[] {
  const fromEngine = (row?.policyOptions ?? []).filter((p): p is SwapPolicyKind =>
    (POLICY_KINDS as readonly string[]).includes(p),
  );
  return fromEngine.length > 0 ? fromEngine : [...POLICY_KINDS];
}

/** One editable override row (numbers kept as typed text until validated). */
export interface OverrideDraft {
  symbol: string;
  swapLong: string;
  swapShort: string;
}

export interface PolicyDraft {
  policy: SwapPolicyKind;
  overrides: OverrideDraft[];
  note: string;
}

export function draftFrom(row: AccountSwapPolicy): PolicyDraft {
  const policy = (POLICY_KINDS as readonly string[]).includes(row.policy)
    ? (row.policy as SwapPolicyKind)
    : 'Standard';
  return {
    policy,
    overrides: (row.overrides ?? []).map((o) => ({
      symbol: o.symbol,
      swapLong: String(o.swapLong),
      swapShort: String(o.swapShort),
    })),
    note: '',
  };
}

const normaliseSymbol = (s: string) => s.trim().toUpperCase();

function parseSwap(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * The engine's `AccountSwapPolicies.Validate` (plus the note length) on a draft: null when the engine would accept it,
 * else its words.
 */
export function draftError(draft: PolicyDraft): string | null {
  if (draft.note.length > MAX_NOTE) return `The note may be at most ${MAX_NOTE} characters.`;
  const rows = draft.policy === 'Custom' ? draft.overrides : [];
  if (draft.policy !== 'Custom') return null;
  if (rows.length === 0) return 'A Custom policy needs at least one per-symbol override.';
  if (rows.length > MAX_OVERRIDES) return `At most ${MAX_OVERRIDES} overrides.`;
  for (const o of rows) {
    const symbol = o.symbol.trim();
    if (!symbol || symbol.length > 32)
      return 'Every override needs a symbol of at most 32 characters.';
    const long = parseSwap(o.swapLong);
    const short = parseSwap(o.swapShort);
    if (long === null || short === null)
      return `${normaliseSymbol(symbol)}: enter a long and a short swap (0 = free on that side).`;
    if (Math.abs(long) > MAX_ABS_SWAP || Math.abs(short) > MAX_ABS_SWAP)
      return `${normaliseSymbol(symbol)}: swap values must be finite and within ±${MAX_ABS_SWAP}.`;
  }
  if (new Set(rows.map((o) => normaliseSymbol(o.symbol))).size !== rows.length)
    return 'Each symbol may be listed once.';
  return null;
}

/** The PUT body of a valid draft: overrides only for Custom (the engine refuses them otherwise). */
export function bodyFrom(draft: PolicyDraft): SetAccountSwapPolicyBody {
  const overrides: AccountSwapOverride[] | null =
    draft.policy === 'Custom'
      ? draft.overrides.map((o) => ({
          symbol: normaliseSymbol(o.symbol),
          swapLong: Number(o.swapLong),
          swapShort: Number(o.swapShort),
        }))
      : null;
  const note = draft.note.trim();
  return { policy: draft.policy, overrides, note: note ? note : null };
}

/** Whether the draft changes anything about the account's policy (a note alone still saves, so it counts). */
export function draftChanges(row: AccountSwapPolicy, draft: PolicyDraft): boolean {
  if (draft.note.trim()) return true;
  if (draft.policy !== row.policy) return true;
  if (draft.policy !== 'Custom') return false;
  const now = JSON.stringify(bodyFrom(draft).overrides);
  const was = JSON.stringify(
    (row.overrides ?? []).map((o) => ({
      symbol: normaliseSymbol(o.symbol),
      swapLong: o.swapLong,
      swapShort: o.swapShort,
    })),
  );
  return now !== was;
}

/** "−2.50 long · +0.80 short" for an override row. */
export function overrideText(o: AccountSwapOverride): string {
  const f = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : '0');
  return `${f(o.swapLong)} long · ${f(o.swapShort)} short`;
}

export function overridesSummary(
  overrides: readonly AccountSwapOverride[] | null | undefined,
): string {
  const list = overrides ?? [];
  if (list.length === 0) return '';
  const names = list.slice(0, 4).map((o) => o.symbol);
  return `${list.length} symbol${list.length === 1 ? '' : 's'}: ${names.join(', ')}${list.length > 4 ? ', …' : ''}`;
}

/** The tone of an evidence verdict. */
export function verdictTone(verdict: string): 'ok' | 'warn' | '' {
  switch (verdict) {
    case 'SwapFree':
    case 'Standard':
      return 'ok';
    case 'Mixed':
      return 'warn';
    default:
      return '';
  }
}

export const VERDICT_HELP: Record<string, string> = {
  SwapFree: 'The spec implies a swap and every position posted 0.',
  Standard: 'Most positions posted a swap.',
  Mixed: 'Positions disagree.',
  Uninformative: 'The spec implies no swap for this side, so 0 proves nothing.',
};

/** What a detection run did, in words (the engine's message when it sent one). */
export function detectionOutcomeText(
  outcome: SwapDetectionOutcome,
  message: string | null,
): string {
  if (message) return message;
  switch (outcome) {
    case 'Stored':
      return 'A suggestion was stored for an operator to confirm (nothing was applied).';
    case 'Refreshed':
      return 'The pending suggestion was refreshed with this evidence (nothing was applied).';
    case 'NoChange':
      return "The evidence agrees with the account's swap policy.";
    default:
      return 'Inconclusive: nothing was stored.';
  }
}

export function outcomeTone(outcome: SwapDetectionOutcome): 'ok' | 'warn' | '' {
  return outcome === 'Stored' || outcome === 'Refreshed'
    ? 'warn'
    : outcome === 'NoChange'
      ? 'ok'
      : '';
}

/** The detect form's bounds (engine validator): null when acceptable. */
export function detectParamsError(
  lookbackDays: number | null,
  minPositions: number | null,
): string | null {
  if (
    lookbackDays !== null &&
    (!Number.isInteger(lookbackDays) || lookbackDays < 1 || lookbackDays > 3650)
  )
    return 'Lookback must be a whole number of days between 1 and 3650.';
  if (
    minPositions !== null &&
    (!Number.isInteger(minPositions) || minPositions < 1 || minPositions > 1000)
  )
    return 'Minimum positions must be a whole number between 1 and 1000.';
  return null;
}

/** Positions in the evidence, for the "n positions over m nights" caption. */
export function evidenceTotals(rows: readonly SwapEvidenceRow[]): {
  positions: number;
  nights: number;
} {
  return rows.reduce(
    (acc, r) => ({
      positions: acc.positions + (r.positions ?? 0),
      nights: acc.nights + (r.rolloverNights ?? 0),
    }),
    { positions: 0, nights: 0 },
  );
}

/** "2026-12-16 07:44 UTC" of an engine time (a value without a zone is UTC); "—" for none. */
export function utcText(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(ms)
    ? iso
    : `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
