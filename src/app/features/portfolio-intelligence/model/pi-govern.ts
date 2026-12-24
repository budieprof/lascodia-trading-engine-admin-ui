/**
 * PI-6 "Govern" — pure (specs drive them). PI-6 changes the ALLOCATION of a LIVE account: a lot multiplier in [0, 1] per
 * strategy, applied by the allocation service under Enforce; never an order. The console reads the engine's stored JSON
 * defensively, shows every recheck the application read at apply time, and flags anything that would contradict the
 * engine's invariants (a multiplier above 1.0 is shown as a violation, never clamped).
 */
import type {
  AuthorityBarValue,
  AuthorityCriterion,
  AuthorityLevel,
} from '../types/pi-observe.types';
import type { P3Verdict } from '../types/pi-govern.types';
import { criteriaRows, type Tone } from './pi-observe';

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

export const REVOKE_WORD = 'REVOKE';
export const REVERT_WORD = 'REVERT';
export const TIGHTEN_WORD = 'TIGHTEN';

export const APPLICATION_STATUS_TONE: Record<string, Tone> = {
  Proposed: 'info',
  Applied: 'ok',
  Refused: 'bad',
  Expired: 'muted',
  Superseded: 'muted',
  Revoked: 'warn',
  Reverted: 'warn',
};

export const ATTEMPT_OUTCOME_TONE: Record<string, Tone> = {
  Applied: 'ok',
  Reverted: 'ok',
  Recovered: 'info',
  Proposed: 'info',
  Deferred: 'warn',
  Duplicate: 'muted',
  Expired: 'muted',
  Superseded: 'muted',
  Revoked: 'warn',
  Refused: 'bad',
  Failed: 'bad',
};

export interface MemberRow {
  strategyId: number;
  memberKey: string;
  baselineWeight: number | null;
  multiplier: number | null;
  /** The engine guarantees [0, 1]; a value outside is shown as a violation. */
  outOfRange: boolean;
}

/** `AllocationMember[]` (`{strategyId, memberKey, baselineWeight, multiplier}`), defensively. */
export function membersOf(v: unknown): MemberRow[] {
  const rows = Array.isArray(v) ? v : isObj(v) && Array.isArray(v['members']) ? v['members'] : [];
  return (rows as unknown[]).filter(isObj).map((m) => {
    const multiplier = num(m['multiplier']) ?? num(m['lotMultiplier']);
    return {
      strategyId: num(m['strategyId']) ?? 0,
      memberKey: String(m['memberKey'] ?? m['strategyId'] ?? '—'),
      baselineWeight: num(m['baselineWeight']),
      multiplier,
      outOfRange: multiplier !== null && (multiplier < 0 || multiplier > 1),
    };
  });
}

export interface ChangeRow {
  strategyId: number;
  memberKey: string;
  from: number | null;
  to: number | null;
  direction: 'reduce' | 'raise' | 'same' | 'unknown';
  outOfRange: boolean;
}

/** From → target multipliers per member (an application's change), each flagged reduce / raise / same. */
export function memberChanges(from: unknown, target: unknown): ChangeRow[] {
  const f = new Map(membersOf(from).map((m) => [m.strategyId, m]));
  return membersOf(target).map((t) => {
    const was = f.get(t.strategyId)?.multiplier ?? null;
    const direction =
      was === null || t.multiplier === null
        ? 'unknown'
        : t.multiplier < was
          ? 'reduce'
          : t.multiplier > was
            ? 'raise'
            : 'same';
    return {
      strategyId: t.strategyId,
      memberKey: t.memberKey,
      from: was,
      to: t.multiplier,
      direction,
      outOfRange: t.outOfRange,
    };
  });
}

export function multiplierText(v: number | null): string {
  return v === null ? '—' : `× ${v.toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0')}`;
}

export interface RecheckRow {
  key: string;
  statement: string;
  passed: boolean;
  detail: string;
  failureKind: string;
}

export interface RecheckView {
  passed: boolean | null;
  items: RecheckRow[];
  failure: string | null;
  reason: string | null;
  /** The FR-P22 response the failure took (when the engine stored it). */
  response: string | null;
}

/** A `RecheckVerdict` (`{passed, items[], failure, reason, response?}`) — every recheck at apply time, in order. */
export function recheckView(v: unknown): RecheckView {
  if (!isObj(v)) return { passed: null, items: [], failure: null, reason: null, response: null };
  const resp = isObj(v['response']) ? String(v['response']['response'] ?? '') : null;
  return {
    passed: typeof v['passed'] === 'boolean' ? (v['passed'] as boolean) : null,
    items: arr(v['items']).map((i) => ({
      key: String(i['key'] ?? '—'),
      statement: String(i['statement'] ?? ''),
      passed: i['passed'] === true,
      detail: String(i['detail'] ?? ''),
      failureKind: String(i['failureKind'] ?? 'None'),
    })),
    failure: v['failure'] !== undefined && v['failure'] !== 'None' ? String(v['failure']) : null,
    reason: typeof v['reason'] === 'string' ? (v['reason'] as string) : null,
    response: resp || null,
  };
}

export interface EligibilityView {
  eligible: boolean | null;
  rules: { key: string; statement: string; met: boolean; detail: string }[];
  claimBefore: number | null;
  claimAfter: number | null;
  capacity: number | null;
}

/** The stored eligibility (`{verdict: EligibilityVerdict, …}` or the verdict itself). */
export function eligibilityView(v: unknown): EligibilityView {
  const e = isObj(v) && isObj(v['verdict']) ? v['verdict'] : isObj(v) ? v : null;
  if (!e) return { eligible: null, rules: [], claimBefore: null, claimAfter: null, capacity: null };
  return {
    eligible: typeof e['eligible'] === 'boolean' ? (e['eligible'] as boolean) : null,
    rules: arr(e['rules']).map((r) => ({
      key: String(r['key'] ?? '—'),
      statement: String(r['statement'] ?? ''),
      met: r['met'] === true,
      detail: String(r['detail'] ?? ''),
    })),
    claimBefore: num(e['claimBefore']),
    claimAfter: num(e['claimAfter']),
    capacity: num(e['capacity']),
  };
}

export interface Progress {
  value: number;
  bar: number;
  met: boolean;
  /** 0..1 for a progress bar. */
  share: number;
}

/** The criterion's single numeric bar (top level, else its only part); null when the engine sent no numbers. */
export function numericBar(c: AuthorityCriterion | undefined): AuthorityBarValue | null {
  if (!c) return null;
  if (typeof c.required === 'number' && c.comparator)
    return {
      name: c.key,
      current: typeof c.current === 'number' ? c.current : null,
      required: c.required,
      comparator: c.comparator,
      unit: c.unit ?? '',
      met: c.met,
      currency: c.currency ?? null,
    };
  return c.parts?.length === 1 ? c.parts[0] : null;
}

/**
 * P3's two database-stamped bars — trading days of continuous Shadow and independent episodes — from the ENGINE's numbers
 * (`p3.shadowDays` / `p3.episodes` `current` vs `required`, feat/ri 16180fd31; the bar text is no longer parsed). Null for a
 * bar the engine did not send numbers for (shown as "not reported").
 */
export function p3Progress(v: Pick<P3Verdict, 'criteria'>): {
  days: Progress | null;
  episodes: Progress | null;
} {
  const criteria = v.criteria ?? [];
  const mk = (b: AuthorityBarValue | null): Progress | null =>
    b && b.required !== null
      ? {
          value: b.current ?? 0,
          bar: b.required,
          met: b.met,
          share: b.required > 0 ? Math.min(1, (b.current ?? 0) / b.required) : 1,
        }
      : null;
  return {
    days: mk(numericBar(criteria.find((c) => c.key === 'p3.shadowDays'))),
    episodes: mk(numericBar(criteria.find((c) => c.key === 'p3.episodes'))),
  };
}

const COMPARATOR_TEXT: Record<string, string> = { '>=': '≥', '>': '>', '<=': '≤', '==': '=' };

/**
 * A bar as words: "34 ≥ 20 episodes" (current comparator required unit); "— ≥ 20" when nothing is measured yet. Money
 * (`accountCurrency`) names the bar's own `currency` (contract §6), else the page's, else "account currency".
 */
export function barText(b: AuthorityBarValue, currency: string | null = null): string {
  const unit =
    b.unit === 'accountCurrency'
      ? ` ${b.currency ?? currency ?? 'account currency'}`
      : b.unit
        ? ` ${b.unit.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`
        : '';
  return `${b.current ?? '—'} ${COMPARATOR_TEXT[b.comparator] ?? b.comparator} ${b.required ?? '—'}${unit}`;
}

/** Every numeric bar of a criterion (a compound criterion lists several); empty when the engine sent none. */
export function barsOf(c: AuthorityCriterion): AuthorityBarValue[] {
  if (c.parts?.length) return c.parts;
  const one = numericBar(c);
  return one ? [one] : [];
}

const SCORECARD_KEYS = [
  'p3.scored',
  'p3.beatsIncumbent',
  'p3.drawdown',
  'p3.jointLosses',
  'p3.turnover',
  'p3.falseAdmissions',
];

/** The scorecard comparisons against the incumbent (proposal vs the previous policy). */
export function scorecardComparisons(
  criteria: readonly AuthorityCriterion[],
): AuthorityCriterion[] {
  return criteria.filter((c) => SCORECARD_KEYS.includes(c.key));
}

/** The other criteria: prerequisites and the three ceilings. */
export function otherCriteria(criteria: readonly AuthorityCriterion[]): AuthorityCriterion[] {
  return criteria.filter(
    (c) => !SCORECARD_KEYS.includes(c.key) && c.key !== 'p3.shadowDays' && c.key !== 'p3.episodes',
  );
}

/** Demotion triggers that FIRED — on a demotion row `met` means triggered (feat/ri 16180fd31). */
export function demotionReasons(
  demotion: readonly AuthorityCriterion[] | unknown,
): AuthorityCriterion[] {
  const rows =
    Array.isArray(demotion) && demotion.every((x) => isObj(x) && 'met' in x)
      ? (demotion as AuthorityCriterion[])
      : criteriaRows(demotion);
  return rows.filter((d) => d.met);
}

export const LEVELS: readonly AuthorityLevel[] = ['P0', 'P1', 'P2', 'P3'];

/**
 * The organisation's own ceiling may only TIGHTEN (`PUT admin/level`): a level strictly below the ceiling IN FORCE
 * (`GET admin/level` → `ceiling.inForce`, the exact min(platform, organisation) — feat/ri 16180fd31). Without the ceiling in
 * force nothing is offered: the check is never approximated.
 */
export function ceilingProblems(
  inForce: string | null | undefined,
  requested: string,
  reason: string,
  typed: string,
): string[] {
  const p: string[] = [];
  const cur = LEVELS.indexOf(String(inForce ?? '') as AuthorityLevel);
  const req = LEVELS.indexOf(requested as AuthorityLevel);
  if (cur < 0)
    p.push('The ceiling in force could not be read: nothing can be tightened until it is.');
  if (req < 0) p.push('Pick a level P0–P3.');
  else if (cur >= 0 && req >= cur)
    p.push(`The ceiling can only tighten: pick a level below ${inForce} (the ceiling in force).`);
  if (!reason.trim()) p.push('Give a reason.');
  else if (reason.trim().length > 500) p.push('The reason is at most 500 characters.');
  if (typed.trim() !== TIGHTEN_WORD) p.push(`Type ${TIGHTEN_WORD} to confirm.`);
  return p;
}

const CEILING_SOURCE_TEXT: Record<string, string> = {
  platformOption: 'host setting',
  compiledDefault: 'compiled default',
  platformConfig: 'platform configuration',
  organisationOverride: 'your organisation’s setting',
  accountOverride: 'account setting',
  legacyAccountKey: 'legacy account key',
  houseRule: 'House rule',
  optIn: 'P3 opt-in',
  notOptedIn: 'not opted in to P3',
  ownCeiling: 'your own ceiling',
};

/** A ceiling source in words (the vocabulary is additive: an unknown source is shown as written). */
export function ceilingSourceText(source: string | null | undefined): string {
  return (source && CEILING_SOURCE_TEXT[source]) || String(source ?? '—');
}

export function reasonProblems(reason: string, typed: string, word: string, max = 1000): string[] {
  const p: string[] = [];
  if (!reason.trim()) p.push('Give a reason.');
  else if (reason.trim().length > max) p.push(`The reason is at most ${max} characters.`);
  if (typed.trim() !== word) p.push(`Type ${word} to confirm.`);
  return p;
}

/** A revoke is offered only for an application of a decision's change that is still Proposed or Applied. */
export function canRevoke(a: { kind: string; status: string }): boolean {
  return a.kind === 'Apply' && (a.status === 'Proposed' || a.status === 'Applied');
}

/** The claim against capacity (Σ baseline weight × multiplier vs Σ baseline weights). */
export function claimText(claimed: number | null, capacity: number | null): string {
  if (claimed === null || capacity === null) return '—';
  return `${claimed.toFixed(4)} of ${capacity.toFixed(4)}${capacity > 0 ? ` (${((claimed / capacity) * 100).toFixed(1)} %)` : ''}`;
}

export interface RefusalView {
  /** The engine's words, verbatim. */
  text: string;
}

/**
 * A refusal reason in the engine's words. A refusal BY ITS SOURCE COMPARISON (not Completed / verdict not ShadowCandidate)
 * never reaches an application row: it is a recorded propose-time refusal (`GET applications/refusals`, feat/ri 16180fd31),
 * shown by `pi-proposal-refusals` — so nothing is inferred from the text here.
 */
export function refusalOf(reason: string | null | undefined): RefusalView | null {
  const t = (reason ?? '').trim();
  return t ? { text: t } : null;
}

/** An application's refusal: Refused, or any failure kind, with its status reason (null when it was not refused). */
export function applicationRefusal(a: {
  status: string;
  failureKind: string;
  statusReason: string | null;
}): RefusalView | null {
  if (a.status !== 'Refused' && (a.failureKind === 'None' || !a.failureKind)) return null;
  return (
    refusalOf(a.statusReason) ?? {
      text: `${a.status}${a.failureKind && a.failureKind !== 'None' ? ` (${a.failureKind})` : ''}`,
    }
  );
}

/** Why a propose-time refusal happened, in words: the source comparison's status and the proposal's verdict as recorded. */
export function proposalRefusalCause(r: {
  comparisonStatus: string | null;
  proposalVerdict: string | null;
}): string {
  const parts: string[] = [];
  if (r.comparisonStatus && r.comparisonStatus !== 'Completed')
    parts.push(`comparison ${r.comparisonStatus} (not Completed)`);
  if (r.proposalVerdict && r.proposalVerdict !== 'ShadowCandidate')
    parts.push(`verdict ${r.proposalVerdict} (not ShadowCandidate)`);
  return parts.join(' · ') || 'its source comparison';
}
