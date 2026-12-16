/**
 * W6 model bindings, as the console reads them (engine `ModelBindings.cs`, `ResearchStudioBindings.cs`,
 * `BindingEvidence.cs`): the binding's contract and Pine usage, form checks that mirror the engine's validators
 * (alias name, outputs, threshold), the Paper/Live effective intervals of its revisions, the gates a qualification
 * record passed or failed, and whether a staged switch still waits for replicas. Pure: specs drive it.
 */
import type {
  BindingPhase,
  BindingQualification,
  BindingReplicaSummary,
  BindingRevision,
  BindingUsage,
  QualificationRecord,
  ReplicaState,
  ResearchBinding,
} from '../types/deploy.types';

/** `ModelBindings.AliasName`: lower-case letters, digits, '.', '_' or '-' (1–64, starting with a letter or digit). */
export const BINDING_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const MAX_OUTPUTS = 8;
export const OUTPUT_SOURCES = ['probability', 'raw'] as const;

export const USAGES: readonly BindingUsage[] = ['Optional', 'Required', 'DisplayOnly'];

/** What each usage means for a strategy (the engine's `UsageMeaning` words, shortened). */
export const USAGE_MEANING: Record<BindingUsage, string> = {
  Optional:
    'A strategy may read it; a missing score is na and the strategy decides what to do (required=true in the call still refuses entries).',
  Required:
    'The host refuses new entries on any bar without a score, whatever the script does with the value. Exits, stops and protection never depend on the model.',
  DisplayOnly: 'Charts and indicators only: a strategy reading it is refused before it runs.',
};

export function usageMeaning(usage: string): string {
  return USAGE_MEANING[usage as BindingUsage] ?? usage;
}

/** The Pine calls a strategy uses to read the binding. */
export function pineUsage(
  b: Pick<ResearchBinding, 'pineAlias' | 'alias' | 'outputs' | 'usage'>,
): string[] {
  const alias = b.pineAlias || `binding:${b.alias}`;
  const lines = [
    `p = lascodia.ml.predict("${alias}"${b.usage === 'Required' ? ', true' : ''})`,
    `conf = lascodia.ml.confidence("${alias}")  // max(p, 1 − p)`,
    `ready = lascodia.ml.available("${alias}")`,
  ];
  for (const name of Object.keys(b.outputs ?? {}).sort())
    lines.push(`${identifier(name)} = lascodia.ml.predict("${alias}", "${name}", false)`);
  return lines;
}

function identifier(name: string): string {
  const id = name.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[0-9]/.test(id) ? `o_${id}` : id;
}

/** `name = probability|raw` per line → outputs map, or the first problem (mirrors `ModelBindings.ValidateOutputs`). */
export function parseOutputs(text: string): {
  outputs: Record<string, string>;
  problem: string | null;
} {
  const outputs: Record<string, string> = {};
  const lines = text
    .split(/\r?\n|,/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    const m = /^([^=:\s]+)\s*[=:]\s*(\S+)$/.exec(line);
    if (!m) return { outputs, problem: `"${line}" is not "name = probability" or "name = raw".` };
    const [, name, source] = m;
    if (!BINDING_NAME.test(name))
      return {
        outputs,
        problem: `Output name '${name}' must be lower-case letters, digits, '.', '_' or '-'.`,
      };
    if (!(OUTPUT_SOURCES as readonly string[]).includes(source))
      return { outputs, problem: `Output '${name}' must map to probability or raw.` };
    if (name in outputs) return { outputs, problem: `Output '${name}' is named twice.` };
    outputs[name] = source;
  }
  if (Object.keys(outputs).length > MAX_OUTPUTS)
    return { outputs, problem: `At most ${MAX_OUTPUTS} output names.` };
  return { outputs, problem: null };
}

export function outputsText(outputs: Record<string, string> | null | undefined): string {
  return Object.entries(outputs ?? {})
    .map(([k, v]) => `${k} = ${v}`)
    .join('\n');
}

export interface BindingFormInput {
  alias: string;
  scope: 'org' | 'strategy';
  strategyId: string;
  trialId: string;
  symbol: string;
  usage: BindingUsage;
  outputs: string;
  decisionThreshold: string;
  description: string;
}

/** Problems with a create-binding form (empty = it may be sent; the engine still decides). */
export function bindingFormProblems(f: BindingFormInput): string[] {
  const p: string[] = [];
  if (!BINDING_NAME.test(f.alias.trim()))
    p.push(
      "Alias: 1–64 lower-case letters, digits, '.', '_' or '-', starting with a letter or digit.",
    );
  if (f.scope === 'strategy' && !positiveInt(f.strategyId))
    p.push('Strategy scope needs a strategy id.');
  if (!positiveInt(f.trialId))
    p.push('A trial id is required: it fixes the contract (symbol, timeframe, target).');
  if (!USAGES.includes(f.usage)) p.push('Usage must be Optional, Required or DisplayOnly.');
  const out = parseOutputs(f.outputs);
  if (out.problem) p.push(out.problem);
  if (f.decisionThreshold.trim()) {
    const t = Number(f.decisionThreshold);
    if (!Number.isFinite(t) || t < 0 || t > 1)
      p.push('Decision threshold must be between 0 and 1.');
  }
  if (f.description.length > 2000) p.push('Description: at most 2000 characters.');
  return p;
}

export function positiveInt(s: string | number | null | undefined): boolean {
  const n = typeof s === 'number' ? s : Number(String(s ?? '').trim());
  return Number.isInteger(n) && n > 0;
}

// ── Revisions: effective intervals ───────────────────────────────────────────

export interface RevisionInterval {
  revision: BindingRevision;
  phase: string;
  fromMs: number | null;
  toMs: number | null;
  /** Effective now (Active with no end). */
  current: boolean;
  /** Never effective (Staged, Failed, refused). */
  neverEffective: boolean;
}

/** Revisions grouped per phase (Paper, then Live), newest first, with their effective intervals. */
export function revisionIntervals(
  revisions: readonly BindingRevision[],
): Record<'Paper' | 'Live', RevisionInterval[]> {
  const out: Record<'Paper' | 'Live', RevisionInterval[]> = { Paper: [], Live: [] };
  for (const r of revisions) {
    const phase = r.phase === 'Live' ? 'Live' : 'Paper';
    const from = r.effectiveFromUtc ? Date.parse(r.effectiveFromUtc) : null;
    const to = r.effectiveToUtc ? Date.parse(r.effectiveToUtc) : null;
    out[phase].push({
      revision: r,
      phase,
      fromMs: Number.isFinite(from) ? from : null,
      toMs: Number.isFinite(to) ? to : null,
      current: r.status === 'Active' && !r.effectiveToUtc,
      neverEffective: !r.effectiveFromUtc,
    });
  }
  for (const k of ['Paper', 'Live'] as const)
    out[k].sort((a, b) => b.revision.revisionNumber - a.revision.revisionNumber);
  return out;
}

/** Horizontal placement (0–100 %) of an interval on a timeline spanning every effective revision. */
export function timelineSpan(
  intervals: readonly RevisionInterval[],
  nowMs = Date.now(),
): { min: number; max: number } | null {
  const pts = intervals.flatMap((i) => (i.fromMs == null ? [] : [i.fromMs, i.toMs ?? nowMs]));
  if (!pts.length) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts, min + 1);
  return { min, max };
}

export function timelinePosition(
  i: RevisionInterval,
  span: { min: number; max: number },
  nowMs = Date.now(),
): { left: number; width: number } | null {
  if (i.fromMs == null) return null;
  const range = span.max - span.min;
  const left = ((i.fromMs - span.min) / range) * 100;
  const right = (((i.toMs ?? nowMs) - span.min) / range) * 100;
  return { left: clamp(left), width: Math.max(0.8, clamp(right) - clamp(left)) };
}

function clamp(v: number): number {
  return Math.min(100, Math.max(0, v));
}

/** A revision waiting for its replica-checked switch. */
export function stagedRevision(b: Pick<ResearchBinding, 'revisions'>): BindingRevision | null {
  return b.revisions.find((r) => r.status === 'Staged') ?? null;
}

export interface ReplicaWait {
  expected: number;
  loaded: number;
  failed: number;
  pending: number;
  /** One sentence: what the switch waits for. */
  text: string;
}

/** A staged revision activates only when EVERY expected replica reported Loaded; a Failed one fails the switch. */
export function replicaWait(
  replicas: readonly ReplicaState[],
  bundleHash?: string | null,
): ReplicaWait {
  const expected = replicas.length;
  const loaded = replicas.filter(
    (r) =>
      r.state === 'Loaded' &&
      (!bundleHash || !r.loadedBundleHash || r.loadedBundleHash === bundleHash),
  ).length;
  const failed = replicas.filter((r) => r.state === 'Failed').length;
  const pending = expected - loaded - failed;
  const text = !expected
    ? 'No replica has reported yet: the switch waits for the expected processes to load the bundle.'
    : failed
      ? `${failed} of ${expected} replica(s) failed to load the bundle: the switch fails and the previous revision stays effective.`
      : pending
        ? `Waiting for ${pending} of ${expected} replica(s) to load the bundle (${loaded} loaded).`
        : `All ${expected} replica(s) loaded the bundle: the switch completes on the next check.`;
  return { expected, loaded, failed, pending, text };
}

// ── Qualification records ────────────────────────────────────────────────────

export interface GateRow {
  gate: string;
  verdict: 'pass' | 'fail' | 'info' | 'absent';
  detail: string;
}

/** The gates of a qualification record in order: contract/refusals, shadow, paper, platform lifecycle. */
export function qualificationGates(rec: QualificationRecord | null | undefined): GateRow[] {
  if (!rec) return [];
  const rows: GateRow[] = [];
  const refusals = rec.refusals ?? [];
  const contract = refusals.filter(
    (r) => !/^(Shadow|Paper|Platform lifecycle|Strategy lifecycle)/i.test(r),
  );
  rows.push({
    gate: 'Contract',
    verdict: contract.length ? 'fail' : 'pass',
    detail: contract.length
      ? contract.join(' ')
      : 'Symbol, timeframe, target and runtime match the binding.',
  });
  const sh = rec.shadow;
  rows.push(
    sh
      ? {
          gate: 'Shadow gate',
          verdict: sh.verdict === 'Pass' ? 'pass' : 'fail',
          detail: sh.problems.length
            ? sh.problems.join(' ')
            : `${sh.decisions} decisions, verdict ${sh.verdict}.`,
        }
      : { gate: 'Shadow gate', verdict: 'absent', detail: 'No shadow evidence in the record.' },
  );
  if (rec.phase === 'Live' || rec.paper)
    rows.push(
      rec.paper
        ? {
            gate: 'Paper gate',
            verdict: rec.paper.verdict === 'Pass' ? 'pass' : 'fail',
            detail: rec.paper.problems.length
              ? rec.paper.problems.join(' ')
              : `${rec.paper.days.toFixed(1)} days on paper, verdict ${rec.paper.verdict}.`,
          }
        : {
            gate: 'Paper gate',
            verdict: 'absent',
            detail: 'A Live qualification needs paper evidence.',
          },
    );
  if (rec.platformLifecycle) {
    const lifecycle = refusals.filter((r) => /^Platform lifecycle/i.test(r));
    rows.push({
      gate: 'Platform lifecycle',
      verdict: lifecycle.length ? 'fail' : 'pass',
      detail: lifecycle.length
        ? lifecycle.join(' ')
        : `Decision ${rec.platformLifecycle.action}${rec.policy ? ` (policy ${rec.policy})` : ''}.`,
    });
  }
  const strat = refusals.filter((r) => /^Strategy lifecycle/i.test(r));
  if (strat.length)
    rows.push({ gate: 'Strategy lifecycle', verdict: 'fail', detail: strat.join(' ') });
  return rows;
}

export type QualificationOutcome = 'staged' | 'held' | 'refused' | 'unknown';

/** Staged (passed; switch pending replicas), Held (passed but the lifecycle keeps it for review), Refused. */
export function qualificationOutcome(
  q: Pick<BindingQualification, 'status'> | null | undefined,
): QualificationOutcome {
  switch (q?.status) {
    case 'Staged':
      return 'staged';
    case 'Held':
      return 'held';
    case 'Refused':
      return 'refused';
    default:
      return 'unknown';
  }
}

export const OUTCOME_TEXT: Record<QualificationOutcome, string> = {
  staged:
    'Qualified: the revision is STAGED. It becomes effective only when every expected replica has loaded the bundle; until then the previous revision keeps serving.',
  held: 'Held: the gates passed but the platform lifecycle keeps the candidate for review — nothing goes live.',
  refused:
    'Refused: the revision was not staged. The failed gates are listed below; nothing changed.',
  unknown: 'The engine answered without a qualification status.',
};

/** A record's kind (pre-W11 rows without `kind` are qualifications). */
export function recordKind(
  rec: QualificationRecord | null | undefined,
): 'qualification' | 'rollback' {
  return rec?.kind === 'rollback' ? 'rollback' : 'qualification';
}

/** One sentence for a revision's replica check (engine `BindingReplicaSummary`). */
export function replicaSummaryText(sum: BindingReplicaSummary | null | undefined): string {
  if (!sum) return 'No replica check recorded for this revision.';
  const loaded = sum.reports.filter((r) => r.state === 'Loaded').length;
  const failed = sum.reports.filter((r) => r.state === 'Failed').length;
  return `${sum.outcome || 'Pending'}: ${loaded} of ${sum.expected.length} expected replica(s) loaded${failed ? `, ${failed} failed` : ''}.`;
}

/** What a rollback of `phase` will do (from the binding's revisions; the engine decides). */
export function rollbackConsequence(
  b: Pick<ResearchBinding, 'revisions' | 'usage'>,
  phase: BindingPhase,
): string {
  const active = b.revisions.find((r) => r.phase === phase && r.status === 'Active');
  if (!active) return `Nothing is effective on ${phase}: there is nothing to roll back.`;
  const predecessor = active.predecessorRevisionId
    ? b.revisions.find((r) => r.id === active.predecessorRevisionId)
    : null;
  const restore = predecessor
    ? `A NEW revision restores release #${predecessor.releaseId} (revision ${predecessor.revisionNumber}); history is never rewritten.`
    : `No predecessor can be restored: nothing will be effective on ${phase}${
        b.usage === 'Required'
          ? ' — Required reads abstain and strategies open no new entries'
          : ' — reads return na'
      }.`;
  return `Revision ${active.revisionNumber} (release #${active.releaseId}) is rolled back immediately. ${restore} Exits, stops and existing positions' protection never depend on the model.`;
}

/** Fraction → "12.3 %", or "—". */
export function pctText(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)} %`;
}

export function numText(v: number | null | undefined, digits = 4): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

export function shortHash(h: string | null | undefined, n = 12): string {
  return h ? h.slice(0, n) : '—';
}

// ── Write outcomes (approval and step-up are never failures) ─────────────────

export type WriteResult<T> =
  | { kind: 'ok'; data: T | null; message: string | null }
  | { kind: 'pending'; message: string }
  | { kind: 'stepup'; message: string }
  | { kind: 'refused'; code: string | null; message: string; data: T | null };

const APPROVAL_PENDING = '-202-approval';
const STEP_UP = '-401-stepup';

/** An answered write: ok, parked for a second approver (`-202-approval`), or refused (data kept: qualify sends its record). */
export function writeResult<T>(
  res:
    | { status: boolean; data: T | null; message: string | null; responseCode: string | null }
    | null
    | undefined,
  fallback = 'The change was refused.',
): WriteResult<T> {
  if (res?.responseCode === APPROVAL_PENDING)
    return {
      kind: 'pending',
      message: res.message?.trim() || 'Sent for approval: a second approver must agree.',
    };
  if (res && res.status)
    return { kind: 'ok', data: res.data ?? null, message: res.message ?? null };
  return {
    kind: 'refused',
    code: res?.responseCode ?? null,
    message: res?.message?.trim() || fallback,
    data: res?.data ?? null,
  };
}

/** A thrown write failure: a step-up demand is announced as such, never as a refusal. */
export function writeErrorResult(
  err: unknown,
  fallback = 'The change was refused.',
): Extract<WriteResult<never>, { kind: 'stepup' | 'refused' | 'pending' }> {
  const e = err as {
    status?: number;
    error?: { responseCode?: unknown; message?: unknown; data?: unknown };
  } | null;
  const code = typeof e?.error?.responseCode === 'string' ? e.error.responseCode : null;
  if (code === STEP_UP)
    return {
      kind: 'stepup',
      message:
        'This action needs a fresh second-factor sign-in. Finish it, then repeat the action.',
    };
  if (code === APPROVAL_PENDING)
    return { kind: 'pending', message: 'Sent for approval: a second approver must agree.' };
  const message =
    (typeof e?.error?.message === 'string' && e.error.message.trim()) ||
    (err instanceof Error && !/^Http failure/.test(err.message) ? err.message : '') ||
    (e?.status === 503 ? 'Bindings are disabled by a platform operator.' : fallback);
  return { kind: 'refused', code, message, data: null };
}

// ── W11c realtime tickles (`researchStudioBindingRevision`, `researchStudioReplicaReport`) ──────────────────────

/** The fields of a binding push the console reads (both events carry them; everything else is in the catch-up read). */
export interface BindingTickle {
  kind: 'revision' | 'replica';
  bindingId: number;
  revisionId: number | null;
  state: string;
  summary: string;
}

/**
 * A push as a tickle, or null when it is not one (unknown shape, no binding id). A tickle never updates the view by
 * itself: the receiver re-reads `GET bindings/{id}` (the durable record is the history row).
 */
export function bindingTickleOf(
  event: 'researchStudioBindingRevision' | 'researchStudioReplicaReport',
  payload: unknown,
): BindingTickle | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const id = p['bindingId'];
  if (typeof id !== 'number' || !Number.isFinite(id) || id <= 0) return null;
  return {
    kind: event === 'researchStudioBindingRevision' ? 'revision' : 'replica',
    bindingId: id,
    revisionId: typeof p['revisionId'] === 'number' ? (p['revisionId'] as number) : null,
    state: typeof p['state'] === 'string' ? (p['state'] as string) : '',
    summary: typeof p['summary'] === 'string' ? (p['summary'] as string) : '',
  };
}
