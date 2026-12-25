/**
 * The research kit's semantic states (docs/design/research-ui-kit.md §5 "State colours"). One tone per MEANING, never
 * per area: a verdict, a requirement (met / open / external), a freshness (healthy / stale / failed) and a visibility
 * link state (withheld / none / routed) each resolve to one of eight tones, and every tone ships with its glyph and a
 * word — colour is never the only signal. Pure: specs drive it.
 */

export type RkTone =
  | 'ok'
  | 'warn'
  | 'bad'
  | 'info'
  | 'neutral'
  | 'external'
  | 'hidden'
  | 'accent'
  /** Kit v3: switched off by an operator (a capability, a worker, a kill switch engaged) — not a failure. */
  | 'off';

export interface RkToneSpec {
  /** Glyph shown before the word (aria-hidden; the word carries the meaning). */
  readonly glyph: string;
  /** The tone's name as read by a screen reader before the label ("warning: Stale"). */
  readonly aria: string;
}

export const RK_TONES: Readonly<Record<RkTone, RkToneSpec>> = {
  ok: { glyph: '●', aria: 'good' },
  warn: { glyph: '▲', aria: 'attention' },
  bad: { glyph: '■', aria: 'problem' },
  info: { glyph: '◆', aria: 'in progress' },
  neutral: { glyph: '○', aria: 'neutral' },
  external: { glyph: '◇', aria: 'external' },
  hidden: { glyph: '⊘', aria: 'hidden' },
  accent: { glyph: '◆', aria: 'note' },
  off: { glyph: '⏻', aria: 'switched off' },
};

export interface RkState {
  readonly tone: RkTone;
  readonly label: string;
  /** One sentence: what this state means for the reader (tooltip and drawer copy). */
  readonly hint?: string;
}

/** Verdicts (comparisons, findings, evaluations): Supported / Rejected / Inconclusive / Invalidated / Deferred … */
export function verdictState(v: string | null | undefined): RkState {
  switch (v) {
    case 'SupportedInScope':
    case 'Supported':
    case 'ShadowCandidate':
    case 'Passed':
    case 'Pass':
      return { tone: 'ok', label: spaced(v) };
    case 'RejectedInScope':
    case 'Rejected':
    case 'Keep':
      // A rejection is a RESULT, not a failure: it is information, so it reads info (blue), never red.
      return { tone: 'info', label: spaced(v), hint: 'A result: the evidence rejected the claim.' };
    case 'Inconclusive':
    case 'InsufficientEvidence':
    case 'Deferred':
    case 'Exploratory':
      return { tone: 'warn', label: spaced(v) };
    case 'Invalidated':
    case 'Failed':
    case 'Fail':
      return { tone: 'bad', label: spaced(v) };
    case 'Superseded':
    case 'Withdrawn':
      return { tone: 'neutral', label: spaced(v) };
    default:
      return { tone: 'neutral', label: v ? spaced(v) : 'No verdict' };
  }
}

/** A requirement or check: met / open (not yet met) / external (outside the console's reach, e.g. needs a real user). */
export function requirementState(
  v: 'met' | 'open' | 'external' | string | null | undefined,
): RkState {
  switch ((v ?? '').toLowerCase()) {
    case 'met':
    case 'true':
      return { tone: 'ok', label: 'Met' };
    case 'open':
    case 'false':
      return { tone: 'warn', label: 'Open' };
    case 'external':
      return {
        tone: 'external',
        label: 'External',
        hint: 'Depends on something outside the engine.',
      };
    case 'triggered':
      return { tone: 'bad', label: 'Triggered' };
    default:
      return { tone: 'neutral', label: 'Not assessed' };
  }
}

/** Freshness / health of a feed, worker, snapshot: healthy / stale / failed / unknown. */
export function healthState(v: string | null | undefined): RkState {
  switch ((v ?? '').toLowerCase()) {
    case 'healthy':
    case 'observed':
    case 'fresh':
    case 'ok':
    case 'completed':
      return { tone: 'ok', label: v === 'Observed' ? 'Observed' : spaced(v!) };
    case 'stale':
    case 'late':
    case 'degraded':
    case 'partial':
      return { tone: 'warn', label: spaced(v!) };
    case 'failed':
    case 'error':
    case 'feedunavailable':
    case 'unavailable':
      return { tone: 'bad', label: spaced(v!) };
    case 'running':
    case 'queued':
    case 'requested':
      return { tone: 'info', label: spaced(v!) };
    default:
      return { tone: 'neutral', label: v ? spaced(v) : 'Unknown' };
  }
}

/**
 * The engine's link states for a related record (I3 visibility): `routed` (a link you may follow), `none` (there is no
 * related record) and `withheld` (hidden from you or does not exist — the engine says the same for both, on purpose).
 */
export function linkState(v: 'withheld' | 'none' | 'routed' | string | null | undefined): RkState {
  switch (v) {
    case 'routed':
      return { tone: 'info', label: 'Linked' };
    case 'none':
      return { tone: 'neutral', label: 'None', hint: 'There is no related record.' };
    case 'withheld':
      return {
        tone: 'hidden',
        label: 'Hidden from you or does not exist',
        hint: 'The engine withholds records you may not see and answers the same for missing ones.',
      };
    default:
      return { tone: 'neutral', label: v ? spaced(v) : 'Unknown' };
  }
}

/** Run / job / loop progress (Queued, Running, Completed, Failed, Cancelled, Stopped, Closed…). */
export function progressState(v: string | null | undefined): RkState {
  switch (v) {
    case 'Completed':
    case 'Closed':
    case 'Active':
      return { tone: 'ok', label: spaced(v) };
    case 'Running':
    case 'Analysing':
    case 'Retrieving':
    case 'Designing':
    case 'Critiquing':
    case 'Recording':
    case 'Linking':
    case 'Deciding':
      return { tone: 'info', label: spaced(v) };
    case 'Queued':
    case 'Framed':
    case 'Waiting':
    case 'AwaitingAutonomy':
    case 'ConfirmationRequested':
    case 'Requested':
      return { tone: 'warn', label: spaced(v) };
    case 'Failed':
    case 'Refused':
      return { tone: 'bad', label: spaced(v) };
    case 'Cancelled':
    case 'Stopped':
    case 'Archived':
      return { tone: 'neutral', label: spaced(v) };
    default:
      return { tone: 'neutral', label: v ? spaced(v) : 'Unknown' };
  }
}

/** A capability switch (kit v3): on → ok "On", off → off "Switched off" (an operator's choice, never an error). */
export function switchState(
  on: boolean | null | undefined,
  onLabel = 'On',
  offLabel = 'Switched off',
): RkState {
  if (on === null || on === undefined) return { tone: 'neutral', label: 'Unknown' };
  return on
    ? { tone: 'ok', label: onLabel }
    : {
        tone: 'off',
        label: offLabel,
        hint: 'Switched off by an operator — nothing runs until it is switched on.',
      };
}

/** "RejectedInScope" → "Rejected in scope"; "FeedUnavailable" → "Feed unavailable". */
export function spaced(name: string): string {
  const s = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]/g, ' ');
  const lower = s.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
