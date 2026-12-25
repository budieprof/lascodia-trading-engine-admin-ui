import type {
  ExitReplayOutcome,
  ExitReplayRequest,
  ExitRule,
  ExitRuleBlock,
} from './exit-replay.types';

/**
 * C19 · compare alternative exits: the decisions the panel makes before and after `POST alpha-lab/exit-replays`. Pure.
 * The chart computes no alternative: it builds the rule, sends it, and shows what the engine replayed.
 */

/** The stop blocks `lab-exit-rule/1` accepts (null stop = the trade's own stop). */
export const STOP_BLOCKS = [
  'invalidation.protective-stop@1',
  'invalidation.fixed-distance@1',
] as const;

/** The exit blocks it accepts. */
export const EXIT_BLOCKS = [
  'exit.fixed-target@1',
  'exit.trailing@1',
  'exit.time@1',
  'exit.invalidation@1',
  'exit.return-to-level@1',
  'exit.local-window-close@1',
  'timelimit.max-bars@1',
  'timelimit.utc-flat@1',
] as const;

/** Blocks the engine refuses in an exit replay, with why (they need the entry logic or change the risk). */
export const REFUSED_BLOCKS: Readonly<Record<string, string>> = {
  'exit.opposite-signal@1': 'needs the strategy’s entry signals, which an exit replay keeps locked',
  'invalidation.bounded-loss@1': 'changes the risk assumption, which an exit replay keeps locked',
};

/** One block as the form holds it: the key and its parameters as JSON text. */
export interface BlockDraft {
  catalogueKey: string;
  parametersText: string;
}

export interface RuleDraft {
  /** null = keep the trade's own stop. */
  stop: BlockDraft | null;
  exits: BlockDraft[];
  keepTarget: boolean;
}

/** The parameters of one block as an object, or the reason they are not one. */
export function parseParameters(text: string): Record<string, unknown> | string {
  const t = text.trim();
  if (t === '') return {};
  try {
    const v: unknown = JSON.parse(t);
    if (v === null || typeof v !== 'object' || Array.isArray(v))
      return 'Parameters must be a JSON object, for example {"bars": 12}.';
    return v as Record<string, unknown>;
  } catch {
    return 'Parameters are not valid JSON.';
  }
}

/**
 * The rule the form describes (`lab-exit-rule/1`), or every reason it cannot be sent. Mirrors what the engine refuses:
 * a block outside the allowed lists, a refused block, parameters that are not an object, a rule that changes nothing.
 */
export function buildRule(draft: RuleDraft): { rule: ExitRule } | { problems: string[] } {
  const problems: string[] = [];
  const block = (b: BlockDraft, allowed: readonly string[], role: string): ExitRuleBlock | null => {
    const key = b.catalogueKey.trim();
    if (REFUSED_BLOCKS[key]) {
      problems.push(`${key} is refused in an exit replay: it ${REFUSED_BLOCKS[key]}.`);
      return null;
    }
    if (!allowed.includes(key)) {
      problems.push(`${key || '(no block)'} is not an allowed ${role} block.`);
      return null;
    }
    const parameters = parseParameters(b.parametersText);
    if (typeof parameters === 'string') {
      problems.push(`${key}: ${parameters}`);
      return null;
    }
    return { catalogueKey: key, parameters };
  };
  const stop = draft.stop ? block(draft.stop, STOP_BLOCKS, 'stop') : null;
  const exits = draft.exits.map((e) => block(e, EXIT_BLOCKS, 'exit'));
  if (!draft.stop && draft.exits.length === 0 && draft.keepTarget)
    problems.push('The proposed rule changes nothing: add a stop or an exit, or drop the target.');
  if (problems.length) return { problems };
  return {
    rule: {
      stop,
      exits: exits.filter((e): e is ExitRuleBlock => e !== null),
      keepTarget: draft.keepTarget,
    },
  };
}

/** The request for a trade: exactly one of the position and the paper execution. */
export function replayRequest(
  trade: { positionId?: number | null; paperExecutionId?: number | null },
  rule: ExitRule,
  investigationId: number | null,
): ExitReplayRequest | string {
  const pos = trade.positionId ?? null;
  const paper = trade.paperExecutionId ?? null;
  if ((pos === null) === (paper === null))
    return 'An exit replay needs exactly one trade: a position or a paper execution.';
  return {
    ...(pos !== null ? { positionId: pos } : { paperExecutionId: paper! }),
    proposedRule: rule,
    ...(investigationId !== null ? { investigationId } : {}),
  };
}

/** How the panel words a failed call. */
export type ReplayRefusal =
  | { kind: 'off'; text: string }
  | { kind: 'forbidden'; text: string }
  | { kind: 'hidden'; text: string }
  | { kind: 'refused'; text: string }
  | { kind: 'unavailable'; text: string }
  | { kind: 'error'; text: string };

/** The engine does not serve the route yet (an older engine: a plain 404, or an answer that is not an envelope). */
export const NOT_AVAILABLE_TEXT = 'Exit replays aren’t available on this engine yet.';

/** The answer is the engine's `ResponseData` envelope (a boolean `status`). */
export function isEnvelope(answer: unknown): boolean {
  return (
    !!answer &&
    typeof answer === 'object' &&
    typeof (answer as { status?: unknown }).status === 'boolean'
  );
}

/** The engine's answer (an envelope, or an HTTP error carrying one) as words. */
export function replayRefusal(answer: unknown): ReplayRefusal {
  const env = envelopeOf(answer);
  const code = env?.responseCode ?? null;
  const status = (answer as { status?: unknown } | null)?.status;
  // An older engine: no route (a plain 404 without the engine's envelope), or a 2xx that is not an envelope at all.
  if (!env && (status === 404 || (typeof status !== 'number' && !isEnvelope(answer))))
    return { kind: 'unavailable', text: NOT_AVAILABLE_TEXT };
  if (code === '-503' || status === 503)
    return { kind: 'off', text: 'Exit replays are switched off.' };
  if (code === '-403' || status === 403)
    return {
      kind: 'forbidden',
      text: 'You need lab.investigate and the read permission of this trade (orders.read on its account, or strategies.read for a paper trade).',
    };
  if (code === '-14')
    return { kind: 'hidden', text: 'This trade or replay is hidden from you or does not exist.' };
  if (env?.message) return { kind: 'refused', text: env.message };
  return { kind: 'error', text: 'The engine did not answer the replay.' };
}

function envelopeOf(answer: unknown): { responseCode?: string; message?: string } | null {
  if (!answer || typeof answer !== 'object') return null;
  const a = answer as { responseCode?: unknown; message?: unknown; error?: unknown };
  if (typeof a.responseCode === 'string')
    return {
      responseCode: a.responseCode,
      message: typeof a.message === 'string' ? a.message : undefined,
    };
  if (a.error && typeof a.error === 'object') return envelopeOf(a.error);
  return null;
}

/** One column of the comparison table. */
export interface OutcomeColumn {
  id: 'original' | 'control' | 'proposed';
  title: string;
  note: string;
  outcome: ExitReplayOutcome | null;
  hypothetical: boolean;
}

export function outcomeColumns(r: {
  original: ExitReplayOutcome | null;
  control: ExitReplayOutcome | null;
  proposed: ExitReplayOutcome | null;
}): OutcomeColumn[] {
  return [
    {
      id: 'original',
      title: 'Recorded trade',
      note: 'What happened, as recorded. Context only: not what the proposal is compared with.',
      outcome: r.original,
      hypothetical: false,
    },
    {
      id: 'control',
      title: 'Control (original rule, replayed)',
      note: 'The simulator’s own replay of the original rule: the baseline the proposal is compared with.',
      outcome: r.control,
      hypothetical: true,
    },
    {
      id: 'proposed',
      title: 'Proposed rule (replayed)',
      note: 'Hypothetical: the same entry and risk, managed by the proposed rule.',
      outcome: r.proposed,
      hypothetical: true,
    },
  ];
}

/** "+12.40" / "−3.10" / "—" */
export function signed(v: number | null | undefined, decimals = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(decimals);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}

export function laterTradeChangeText(change: string): string {
  switch (change) {
    case 'NotEntered':
      return 'Would not have been entered (the position was still open)';
    case 'Reverses':
      return 'Would have reversed the position';
    default:
      return change;
  }
}

/** The panel is offered for a trade the engine can replay: a position or a paper execution. */
export function replayableTrade(s: {
  positionId?: number | null;
  paperExecutionId?: number | null;
}): boolean {
  return (s.positionId ?? null) !== null || (s.paperExecutionId ?? null) !== null;
}
