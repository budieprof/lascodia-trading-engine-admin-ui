/**
 * P2-B decisions (plan `docs/chart-impl/P2-PLAN.md` §4 P2-B). Pure: specs drive it. Nothing here evaluates anything —
 * it builds the bodies the laboratory's gateways take, words the states, and passes the engine's numbers through.
 */
import type { ResponseData } from '@core/api/api.types';
import type {
  AttributeLabCommand,
  OpenLabInvestigationCommand,
} from '@features/research-studio/laboratory/services/lab-commands.service';
import type {
  FreshnessBucket,
  FreshnessReport,
} from '@features/research-studio/intelligence/types/ri.types';
import type { ResearchDesignSummary } from '@features/research-studio/intelligence/types/ri-design.types';

import {
  CHART_LAB_PERMISSIONS,
  type ChartSelection,
  type LabCapabilityState,
} from '../chart-lab.contracts';

export const AL2_TEXT = "Not available yet: waits for the laboratory's scanner (AL-2)";
export const UNKNOWN_OUTCOME_TEXT = 'Outcome unknown until re-read: trials may already be recorded';
export const DEVELOPMENT_DATA = 'development data';

// ── capabilities ──

export type ChartLabAction = 'freshness' | 'explain' | 'open' | 'list' | 'find-similar';

/** The probe of `GET alpha-lab/investigations?itemCountPerPage=1`. */
export type LabProbe =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'switched-off'; reason: string }
  | { kind: 'not-on-engine' }
  | { kind: 'error'; message: string };

/** A capability as the client reads it: the contract's states, plus loading and an unreadable probe. */
export type ClientCapability =
  LabCapabilityState | { kind: 'loading' } | { kind: 'error'; message: string };

const P = CHART_LAB_PERMISSIONS;

/** The keys each action needs, in the order they are named when missing. */
export const ACTION_PERMISSIONS: Record<ChartLabAction, readonly string[]> = {
  freshness: [P.intelRead],
  explain: [P.labRead, P.labInvestigate],
  open: [P.labRead, P.labInvestigate, P.intelRead],
  list: [P.labRead],
  'find-similar': [],
};

/** Permission first, then the laboratory probe (RI-only reads need no probe). */
export function capabilityOf(
  action: ChartLabAction,
  has: (key: string) => boolean,
  probe: LabProbe,
): ClientCapability {
  if (action === 'find-similar') return { kind: 'not-available-yet', waitsFor: 'AL-2' };
  const missing = ACTION_PERMISSIONS[action].find((k) => !has(k));
  if (missing) return { kind: 'needs-permission', permission: missing };
  if (action === 'freshness') return { kind: 'ready' };
  return probe;
}

export function capabilityText(c: ClientCapability): string {
  switch (c.kind) {
    case 'ready':
      return 'Ready';
    case 'loading':
      return 'Checking the laboratory…';
    case 'needs-permission':
      return `Needs ${c.permission}`;
    case 'switched-off':
      return `Switched off: ${c.reason}`;
    case 'not-on-engine':
      return 'Not on this engine: it does not serve the Alpha Research Laboratory';
    case 'not-available-yet':
      return c.waitsFor === 'AL-2' ? AL2_TEXT : `Not available yet: waits for ${c.waitsFor}`;
    case 'error':
      return `The laboratory could not be read: ${c.message}`;
  }
}

// ── failures ──

export type Failure =
  | { kind: 'not-on-engine' }
  | { kind: 'switched-off'; text: string }
  | { kind: 'hidden'; text: string }
  | { kind: 'pending'; text: string }
  | { kind: 'conflict'; text: string }
  | { kind: 'refused'; text: string }
  | { kind: 'unknown-outcome'; text: string };

interface ErrLike {
  status?: number;
  name?: string;
  message?: string;
  error?: unknown;
}

function envelopeIn(
  body: unknown,
): { message: string | null; responseCode: string | null; errors?: unknown } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b['responseCode'] === 'string' || typeof b['status'] === 'boolean' || b['errors'])
    return {
      message:
        typeof b['message'] === 'string'
          ? b['message']
          : typeof b['title'] === 'string'
            ? b['title']
            : null,
      responseCode: typeof b['responseCode'] === 'string' ? b['responseCode'] : null,
      errors: b['errors'],
    };
  return null;
}

/** `{ field: [msg] }` (ValidationProblemDetails) or `[…]` as one line; the engine's words. */
function fieldErrors(errors: unknown): string {
  if (!errors) return '';
  if (Array.isArray(errors)) return errors.map(String).join('; ');
  if (typeof errors === 'object')
    return Object.entries(errors as Record<string, unknown>)
      .map(([k, v]) => `${k.replace(/^\$\./, '')}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
      .join('; ');
  return String(errors);
}

/** An answered envelope with `status:false`, in words (the engine's message verbatim). */
export function envelopeFailure(
  r: ResponseData<unknown> | null | undefined,
  fallback: string,
): Failure {
  const code = r?.responseCode ?? null;
  const msg = (r?.message ?? '').trim();
  const extra = fieldErrors((r as { errors?: unknown } | null)?.errors);
  const text = [msg || fallback, extra].filter(Boolean).join(' — ');
  if (code === '-503') return { kind: 'switched-off', text: msg || 'Switched off.' };
  if (code === '-14')
    return { kind: 'hidden', text: `Hidden from you or does not exist${msg ? ` (${msg})` : ''}` };
  if (code === '-202-approval')
    return { kind: 'pending', text: 'Sent for approval: pending a second person.' };
  if (code === '-409')
    return {
      kind: 'conflict',
      text: 'It changed since you read it; it was read again. Look again before retrying.',
    };
  return { kind: 'refused', text };
}

/**
 * A thrown failure in words. `mayHaveRun`: the write was a synchronous evaluation (attribute) — a timeout, a dropped
 * connection or a gateway / server failure may come AFTER trials were recorded, so it is "outcome unknown", never a
 * refusal and never retried.
 */
export function thrownFailure(err: unknown, fallback: string, mayHaveRun = false): Failure {
  const e = (err ?? {}) as ErrLike;
  const status = typeof e.status === 'number' ? e.status : null;
  const env = envelopeIn(e.error);
  if (status === 404 && !env) return { kind: 'not-on-engine' };
  if (status === 503 || env?.responseCode === '-503')
    return { kind: 'switched-off', text: env?.message?.trim() || 'Switched off.' };
  const transport =
    status === null ||
    status === 0 ||
    status === 408 ||
    status === 502 ||
    status === 504 ||
    e.name === 'TimeoutError';
  if (mayHaveRun && (transport || (status !== null && status >= 500)))
    return { kind: 'unknown-outcome', text: UNKNOWN_OUTCOME_TEXT };
  if (env)
    return envelopeFailure(
      {
        data: null,
        status: false,
        message: env.message,
        responseCode: env.responseCode,
        errors: env.errors,
      } as ResponseData<unknown>,
      fallback,
    );
  if (transport) return { kind: 'refused', text: `${fallback} The engine could not be reached.` };
  return { kind: 'refused', text: `${fallback} (HTTP ${status})` };
}

// ── bodies ──

export function utcIso(ms: number): string {
  return new Date(ms).toISOString();
}

/** "2026-12-20 10:00 UTC". */
export function utcText(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return 'not sent';
  const d = new Date(typeof v === 'number' ? v : v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function windowText(sel: Pick<ChartSelection, 'fromMs' | 'toMs'>): string {
  return `${utcText(sel.fromMs)} → ${utcText(sel.toMs)}`;
}

/** `chart:{digest}:{subjectKind}:{subjectId}` — matches the engine's `[A-Za-z0-9._:-]`, ≤ 120. */
export function chartRequestKey(digest: string, subjectKind: string, subjectId: number): string {
  return `chart:${digest}:${subjectKind}:${subjectId}`;
}

/** The `POST alpha-lab/attributions` body: an isolated strategy over the selection (development data). */
export function attributeBody(
  sel: ChartSelection,
  strategyId: number,
  investigationId: number | null,
): AttributeLabCommand {
  const body: AttributeLabCommand = {
    subjectKind: 'Strategy',
    subjectId: strategyId,
    fromUtc: utcIso(sel.fromMs),
    toUtc: utcIso(sel.toMs),
  };
  if (investigationId !== null) body.investigationId = investigationId;
  body.requestKey = attributeRequestKey(sel, strategyId, investigationId);
  return body;
}

/**
 * E11 idempotency key of an attribution, built FROM THE BODY: selection digest, subject kind and id, the window (epoch ms)
 * and the investigation (`i0` = none). The same body always gets the same key (a resume after a timeout re-finds the
 * earlier request); any change to the body is a new key, so the engine never answers `request-key-conflict` for a
 * new request. Official on feat/chart-lab-routes; an older engine ignores the member (System.Text.Json skips unmapped
 * members; no `UnmappedMemberHandling.Disallow` is configured). ≤ 120, `[A-Za-z0-9._:-]`.
 */
export function attributeRequestKey(
  sel: Pick<ChartSelection, 'digest' | 'fromMs' | 'toMs'>,
  strategyId: number,
  investigationId: number | null,
): string {
  return `${chartRequestKey(sel.digest, 'Strategy', strategyId)}:${sel.fromMs}-${sel.toMs}:i${investigationId ?? 0}`;
}

/** Attribution statuses after which nothing changes (`LabAttributionStatus`: Running | Completed | Refused | Failed). */
export function attributionTerminal(status: string | null | undefined): boolean {
  return status === 'Completed' || status === 'Refused' || status === 'Failed';
}

/** E11: the row does not exist yet because another request holds the key — nothing ran; a MANUAL retry may reuse it. */
export function isAttributionBusy(r: ResponseData<unknown> | null | undefined): boolean {
  return r?.status === false && (r.message ?? '').trim().startsWith('attribution-busy');
}

export const WITHHELD_PRIOR = 'Withheld (hidden from you)';

/** The `POST alpha-lab/investigations` body (kind FailureAttribution, window = the selection). */
export function openBody(
  sel: ChartSelection,
  p: { questionId: number; mandateId: number; designRecordId: number; strategyId: number },
): OpenLabInvestigationCommand {
  return {
    questionId: p.questionId,
    mandateId: p.mandateId,
    designRecordId: p.designRecordId,
    kind: 'FailureAttribution',
    subjectKind: 'Strategy',
    subjectId: p.strategyId,
    windowFromUtc: utcIso(sel.fromMs),
    windowToUtc: utcIso(sel.toMs),
    requestKey: chartRequestKey(sel.digest, 'Strategy', p.strategyId),
  };
}

/** Strategies the person may explain: those isolated at capture first, then those isolated now (no duplicates). */
export function subjectChoices(
  sel: ChartSelection | null,
  isolatedNow: readonly number[],
): number[] {
  const out: number[] = [];
  for (const id of [...(sel?.strategyIds ?? []), ...isolatedNow])
    if (id > 0 && !out.includes(id)) out.push(id);
  return out;
}

// ── reads shown as sent ──

/** Design records of THIS question from the rows read (engine gap E10: an older engine ignores `questionId`). */
export function designsOfQuestion(
  rows: readonly ResearchDesignSummary[],
  questionId: number,
): { rows: ResearchDesignSummary[]; read: number; filteredInBrowser: boolean } {
  const mine = rows.filter((d) => d.questionId === questionId);
  return { rows: mine, read: rows.length, filteredInBrowser: mine.length !== rows.length };
}

export interface FreshnessRow {
  key: string;
  period: string;
  timeframe: string;
  family: string;
  state: string;
  effectiveTrialCount: number;
  trialCount: number;
  inheritedTrialCount: number;
  lowerBound: boolean;
  confirmationSpent: boolean;
}

const STATE_WORDS: Record<string, string> = {
  Untouched: 'Untouched',
  DevelopmentUsed: 'Development used',
  Spent: 'Spent',
};

export function freshnessStateText(s: string | null | undefined): string {
  return s ? (STATE_WORDS[s] ?? s) : 'not sent';
}

/** Each bucket as the engine sent it (no sum, no recount). */
export function freshnessRows(r: FreshnessReport): FreshnessRow[] {
  return (r.buckets ?? []).map((b: FreshnessBucket, i) => ({
    key: `${b.periodStart}|${b.timeframe}|${b.family}|${i}`,
    period: String(b.periodStart ?? '').slice(0, 7),
    timeframe: b.timeframe,
    family: b.family,
    state: freshnessStateText(b.state),
    effectiveTrialCount: b.effectiveTrialCount,
    trialCount: b.trialCount,
    inheritedTrialCount: b.inheritedTrialCount,
    lowerBound: b.lowerBound === true,
    confirmationSpent: b.confirmationSpent === true,
  }));
}

/** The report's headline: the engine's `maxEffectiveTrialCount`, "lower bound" when any bucket is one. */
export function freshnessHeadline(r: FreshnessReport): string {
  const lower = (r.buckets ?? []).some((b) => b.lowerBound === true);
  return `${r.maxEffectiveTrialCount.toLocaleString('en-GB')} effective trials on the most-used bucket${lower ? ' (lower bound)' : ''} · ${freshnessStateText(r.state)}`;
}

/** Cancel's reason rule: ≥ 5 characters (plan rule 3), ≤ 500 (`CancelAlphaLabInvestigationCommandValidator`). */
export function cancelReasonProblem(reason: string): string | null {
  const t = reason.trim();
  if (t.length < 5) return 'Give a reason of at least 5 characters.';
  if (t.length > 500) return 'The reason is at most 500 characters.';
  return null;
}
