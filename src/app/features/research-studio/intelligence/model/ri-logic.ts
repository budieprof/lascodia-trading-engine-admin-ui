/**
 * Research Intelligence console decisions, pure (specs drive them directly): budgets, tones and labels, the agent
 * transcript's untrusted fences, the freshness heatmap grid, briefing links, performance metrics, mandate/policy edit
 * checks that MIRROR the engine's validators (`ResearchMandateLifecycle`, `UpdateResearchPolicyCommandValidator`), the
 * dependency grouping and which views a realtime activity concerns. Nothing here talks to the engine.
 */
import {
  AUTONOMY_LEVELS,
  PERFORMANCE_METRICS,
  type AutonomyLevel,
  type EffectiveResearchLimits,
  type FreshnessBucket,
  type FreshnessReport,
  type MandateSpec,
  type ResearchActivityEvent,
  type ResearchBudget,
  type ResearchMandate,
  type ResearchPerformanceRecord,
  type ResearchPolicy,
  type UpdatePolicyRequest,
} from '../types/ri.types';

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info';

// ─────────────────────────────── shared ───────────────────────────────

/** Parses engine JSON text; null on anything unparsable (never throws). */
export function parseJson<T = unknown>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text.trim() === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Pretty JSON of a value or JSON text (unparsable text is returned as is). */
export function prettyJson(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const parsed = parseJson(value);
    return parsed === null ? value : JSON.stringify(parsed, null, 2);
  }
  return JSON.stringify(value, null, 2);
}

/** The engine's version-conflict answer (`-409`, or a `-11` that says the row changed since it was read). */
export function isVersionConflict(
  code: string | null | undefined,
  message: string | null | undefined,
): boolean {
  if (code === '-409') return true;
  return /changed since it was read|version conflict|stale/i.test(message ?? '');
}

export function compactNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}k`;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2);
}

/** Compute seconds as h/m/s. */
export function formatSeconds(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return '—';
  const sec = Math.round(s);
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ${sec % 60} s`;
  const h = Math.floor(sec / 3600);
  return `${h} h ${Math.floor((sec % 3600) / 60)} min`;
}

// ─────────────────────────────── budgets ───────────────────────────────

export interface BudgetRow {
  key: keyof ResearchBudget;
  label: string;
  budget: number;
  spent: number;
  reserved: number;
  remaining: number;
  /** Spent + reserved as a share of the budget, 0..1+ (null without a budget). */
  used: number | null;
  tone: Tone;
  text: string;
}

const BUDGET_LABELS: Record<keyof ResearchBudget, string> = {
  computeSeconds: 'Compute',
  llmTokens: 'LLM tokens',
  trials: 'Trials',
  exposureBuckets: 'Exposure buckets',
};

function fmtBudget(key: keyof ResearchBudget, v: number): string {
  return key === 'computeSeconds' ? formatSeconds(v) : compactNumber(v);
}

/** Spent vs remaining per dimension (reserved counts against remaining, as the engine's reservation does). */
export function budgetRows(m: Pick<ResearchMandate, 'budget' | 'spent' | 'reserved'>): BudgetRow[] {
  return (Object.keys(BUDGET_LABELS) as (keyof ResearchBudget)[]).map((key) => {
    const budget = m.budget?.[key] ?? 0;
    const spent = m.spent?.[key] ?? 0;
    const reserved = m.reserved?.[key] ?? 0;
    const remaining = Math.max(0, budget - spent - reserved);
    const used = budget > 0 ? (spent + reserved) / budget : null;
    const tone: Tone = used === null ? 'muted' : used >= 1 ? 'bad' : used >= 0.8 ? 'warn' : 'ok';
    const text =
      budget > 0
        ? `${fmtBudget(key, spent)} spent${reserved > 0 ? ` + ${fmtBudget(key, reserved)} reserved` : ''} of ${fmtBudget(key, budget)} — ${fmtBudget(key, remaining)} left`
        : 'no budget';
    return { key, label: BUDGET_LABELS[key], budget, spent, reserved, remaining, used, tone, text };
  });
}

// ─────────────────────────────── tones and labels ───────────────────────────────

export function mandateTone(status: string): Tone {
  switch (status) {
    case 'Active':
      return 'ok';
    case 'Paused':
      return 'warn';
    case 'Exhausted':
    case 'Expired':
      return 'muted';
    case 'Revoked':
      return 'bad';
    default:
      return 'info';
  }
}

export function programmeTone(status: string): Tone {
  return status === 'Active' ? 'ok' : status === 'Dormant' ? 'warn' : 'muted';
}

export function runTone(status: string): Tone {
  switch (status) {
    case 'Running':
      return 'info';
    case 'AwaitingEvidence':
      return 'warn';
    case 'Completed':
      return 'ok';
    case 'Stopped':
      return 'muted';
    case 'Failed':
      return 'bad';
    default:
      return 'info';
  }
}

export function isRunLive(status: string): boolean {
  return status === 'Running' || status === 'AwaitingEvidence';
}

export function evidenceTone(state: string | null | undefined): Tone {
  switch (state) {
    case 'SupportedInScope':
      return 'ok';
    case 'RejectedInScope':
      return 'info';
    case 'Inconclusive':
    case 'Exploratory':
      return 'warn';
    case 'Invalidated':
      return 'bad';
    case 'Superseded':
      return 'muted';
    default:
      return 'info';
  }
}

const EVIDENCE_TEXT: Record<string, string> = {
  Exploratory: 'Exploratory (no rule declared before results)',
  SupportedInScope: 'Supported in scope',
  RejectedInScope: 'Rejected in scope',
  Inconclusive: 'Inconclusive',
  Invalidated: 'Invalidated',
  Superseded: 'Superseded',
};

export function evidenceLabel(state: string | null | undefined): string {
  return state ? (EVIDENCE_TEXT[state] ?? state) : '—';
}

/** Words for the gateway's decision on one tool call. */
const DECISION_TEXT: Record<string, string> = {
  Executed: 'Executed',
  RefusedPermission: 'Refused — permission',
  RefusedMandate: 'Refused — outside the mandate',
  RefusedBudget: 'Refused — budget',
  RefusedFreshness: 'Refused — spent history',
  Failed: 'Failed',
  RefusedSchema: 'Refused — invalid arguments',
  RefusedDisabled: 'Refused — tool disabled',
  RefusedPaused: 'Refused — research paused',
  RefusedMaterial: 'Refused — protected material',
  RefusedLoop: 'Refused — loop detected',
  RefusedIrreversible: 'Refused — irreversible tool',
  RefusedStepCap: 'Refused — step cap',
};

export function decisionLabel(decision: string): string {
  return DECISION_TEXT[decision] ?? decision;
}

export function isRefusal(decision: string): boolean {
  return decision.startsWith('Refused');
}

export function decisionTone(decision: string): Tone {
  if (decision === 'Executed') return 'ok';
  if (decision === 'Failed') return 'bad';
  // A permission / irreversibility refusal is a security signal (plan §12 alert "refusals by permission > 0").
  if (decision === 'RefusedPermission' || decision === 'RefusedIrreversible') return 'bad';
  return 'warn';
}

export function freshnessTone(state: string): Tone {
  return state === 'Spent' ? 'bad' : state === 'DevelopmentUsed' ? 'warn' : 'ok';
}

export function freshnessLabel(state: string): string {
  return state === 'DevelopmentUsed' ? 'Development used' : state;
}

export function levelIndex(level: string | null | undefined): number {
  const i = AUTONOMY_LEVELS.indexOf((level ?? '') as AutonomyLevel);
  return i;
}

const LEVEL_TEXT: Record<AutonomyLevel, string> = {
  L0: 'L0 — read only',
  L1: 'L1 — drafts and proposals',
  L2: 'L2 — development runs',
  L3: 'L3 — programmes and schedules',
  L4: 'L4 — protocol confirmation and handoff',
};

export function levelLabel(level: string | null | undefined): string {
  return (level && LEVEL_TEXT[level as AutonomyLevel]) || (level ?? '—');
}

// ─────────────────────────────── transcripts (untrusted text) ───────────────────────────────

export interface TranscriptSegment {
  untrusted: boolean;
  text: string;
  /** The fence's nonce (shown as an id, so the reader can see the boundary was the engine's). */
  nonce: string | null;
}

const FENCE = /<<<UNTRUSTED:([0-9a-f]+)>>>\r?\n?([\s\S]*?)\r?\n?<<<\/UNTRUSTED:\1>>>/g;

/**
 * Splits engine text at `UntrustedContent.Fence` markers (`<<<UNTRUSTED:nonce>>> … <<</UNTRUSTED:nonce>>>`). A segment
 * outside a fence is the engine's own text; inside one it is third-party data the console marks visibly. An opening
 * marker without its close marks the REST as untrusted (fail safe).
 */
export function transcriptSegments(text: string | null | undefined): TranscriptSegment[] {
  if (!text) return [];
  const out: TranscriptSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(FENCE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ untrusted: false, text: text.slice(last, at), nonce: null });
    out.push({ untrusted: true, text: m[2], nonce: m[1] });
    last = at + m[0].length;
  }
  const rest = text.slice(last);
  if (rest) {
    const open = /<<<UNTRUSTED:([0-9a-f]+)>>>/.exec(rest);
    if (open) {
      if (open.index > 0)
        out.push({ untrusted: false, text: rest.slice(0, open.index), nonce: null });
      out.push({ untrusted: true, text: rest.slice(open.index + open[0].length), nonce: open[1] });
    } else out.push({ untrusted: false, text: rest, nonce: null });
  }
  return out;
}

export interface StepTranscript {
  system: string;
  user: string;
  flags: string[];
  offeredTools: string[];
}

/** `ResearchAgentStepDto.transcriptJson` = `{ system, user, flags, offeredTools }`. */
export function parseTranscript(json: string | null | undefined): StepTranscript | null {
  const t = parseJson<Record<string, unknown>>(json);
  if (!t || typeof t !== 'object') return null;
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [];
  return {
    system: typeof t['system'] === 'string' ? t['system'] : '',
    user: typeof t['user'] === 'string' ? t['user'] : '',
    flags: strings(t['flags']),
    offeredTools: strings(t['offeredTools']),
  };
}

export interface StepDecision {
  plan: string;
  toolCalls: { tool: string; arguments: string }[];
  outcome: string;
  narrative: string | null;
}

/** `ResearchAgentStepDto.responseJson` = the model's `ResearchAgentDecision` — AGENT OUTPUT, untrusted. */
export function parseDecision(json: string | null | undefined): StepDecision | null {
  const d = parseJson<Record<string, unknown>>(json);
  if (!d || typeof d !== 'object') return null;
  const calls = Array.isArray(d['toolCalls']) ? (d['toolCalls'] as Record<string, unknown>[]) : [];
  return {
    plan: typeof d['plan'] === 'string' ? d['plan'] : '',
    toolCalls: calls.map((c) => ({
      tool: typeof c?.['tool'] === 'string' ? (c['tool'] as string) : '?',
      arguments: JSON.stringify(c?.['arguments'] ?? {}, null, 2),
    })),
    outcome: typeof d['outcome'] === 'string' ? d['outcome'] : '',
    narrative: typeof d['narrative'] === 'string' ? d['narrative'] : null,
  };
}

export interface ActionCost {
  estimate: Record<string, number>;
  actual: Record<string, number>;
  text: string;
}

/** `ResearchAgentActionDto.costJson` = `{ estimate, actual }` (each a budget shape). */
export function actionCost(costJson: string | null | undefined): ActionCost {
  const c = parseJson<Record<string, unknown>>(costJson) ?? {};
  const pick = (v: unknown): Record<string, number> => {
    const o: Record<string, number> = {};
    if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v as Record<string, unknown>))
        if (typeof x === 'number' && x !== 0) o[k] = x;
    return o;
  };
  const estimate = pick(c['estimate']);
  const actual = pick(c['actual']);
  const shown = Object.keys(actual).length ? actual : estimate;
  const parts = Object.entries(shown).map(([k, v]) =>
    k.toLowerCase().includes('compute')
      ? `${formatSeconds(v)} compute`
      : `${compactNumber(v)} ${k
          .replace(/([A-Z])/g, ' $1')
          .toLowerCase()
          .trim()}`,
  );
  const text = parts.length
    ? `${Object.keys(actual).length ? '' : 'estimated '}${parts.join(', ')}`
    : 'no cost';
  return { estimate, actual, text };
}

// ─────────────────────────────── freshness heatmap ───────────────────────────────

/** First-of-month UTC keys (`YYYY-MM`) for every month [from, to) touches. */
export function monthKeys(fromUtc: string, toUtc: string): string[] {
  const from = new Date(fromUtc);
  const to = new Date(toUtc);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return [];
  const out: string[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth();
  for (let guard = 0; guard < 600; guard++) {
    const start = Date.UTC(y, m, 1);
    if (start >= to.getTime()) break;
    out.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m++;
    if (m === 12) {
      m = 0;
      y++;
    }
  }
  return out;
}

export function monthKeyOf(iso: string): string {
  return iso.slice(0, 7);
}

/** Month key → [first day, first day of the next month) as ISO strings (the exposure drill window). */
export function monthWindow(key: string): { from: string; to: string } {
  const [y, m] = key.split('-').map(Number);
  return {
    from: new Date(Date.UTC(y, m - 1, 1)).toISOString(),
    to: new Date(Date.UTC(y, m, 1)).toISOString(),
  };
}

export interface HeatCell {
  month: string;
  bucket: FreshnessBucket | null;
  state: string;
  trials: number;
  tone: Tone;
  /** Screen-reader / tooltip sentence. */
  label: string;
}

export interface HeatRow {
  key: string;
  symbol: string;
  timeframe: string;
  family: string;
  cells: HeatCell[];
  spent: number;
}

/**
 * The heatmap grid: one row per instrument × timeframe × family the reports hold, one column per month of the window.
 * A month without a stored bucket is Untouched (the report lists every month the gate derived; a missing one never
 * becomes "Spent" by guess).
 */
export function heatmapRows(
  reports: readonly FreshnessReport[],
  months: readonly string[],
): HeatRow[] {
  const rows = new Map<string, HeatRow>();
  for (const r of reports) {
    for (const b of r.buckets ?? []) {
      const key = `${r.symbol}|${b.timeframe}|${b.family}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          key,
          symbol: r.symbol,
          timeframe: b.timeframe,
          family: b.family,
          cells: [],
          spent: 0,
        };
        rows.set(key, row);
      }
      (row as HeatRow & { byMonth?: Map<string, FreshnessBucket> }).byMonth ??= new Map();
      (row as HeatRow & { byMonth: Map<string, FreshnessBucket> }).byMonth.set(
        monthKeyOf(b.periodStart),
        b,
      );
    }
  }
  const out: HeatRow[] = [];
  for (const row of rows.values()) {
    const byMonth = (row as HeatRow & { byMonth: Map<string, FreshnessBucket> }).byMonth;
    row.cells = months.map((month) => {
      const b = byMonth.get(month) ?? null;
      const state = b ? String(b.state) : 'Untouched';
      const trials = b?.effectiveTrialCount ?? 0;
      const label = `${row.symbol} ${row.timeframe} ${row.family} ${month}: ${freshnessLabel(state)}${trials ? `, ${trials} trials${b?.lowerBound ? ' or more' : ''}` : ''}${b?.spentBy ? `, spent by ${b.spentBy}` : ''}`;
      return { month, bucket: b, state, trials, tone: freshnessTone(state), label };
    });
    row.spent = row.cells.filter((c) => c.state === 'Spent').length;
    delete (row as HeatRow & { byMonth?: unknown }).byMonth;
    out.push(row);
  }
  return out.sort((a, b) =>
    a.symbol === b.symbol
      ? a.family === b.family
        ? a.timeframe.localeCompare(b.timeframe)
        : a.family.localeCompare(b.family)
      : a.symbol.localeCompare(b.symbol),
  );
}

/** "Who spent what": spent buckets grouped by who spent them. */
export function spentBy(
  reports: readonly FreshnessReport[],
): { who: string; buckets: number; families: string[] }[] {
  const map = new Map<string, { buckets: number; families: Set<string> }>();
  for (const r of reports)
    for (const b of r.buckets ?? [])
      if (b.state === 'Spent') {
        const who = b.spentBy ?? 'trial count passed the limit';
        const e = map.get(who) ?? { buckets: 0, families: new Set<string>() };
        e.buckets++;
        e.families.add(`${r.symbol} ${b.family}`);
        map.set(who, e);
      }
  return [...map.entries()]
    .map(([who, e]) => ({ who, buckets: e.buckets, families: [...e.families].sort() }))
    .sort((a, b) => b.buckets - a.buckets);
}

/** Normalises the instrument field ("eurusd, GBPUSD") into unique upper-case symbols. */
export function parseSymbols(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z0-9._-]{2,20}$/.test(s)),
    ),
  ];
}

// ─────────────────────────────── briefing and memory links ───────────────────────────────

export interface LinkTarget {
  text: string;
  route: (string | number)[] | null;
}

const INTEL = '/research-studio/intelligence';

/**
 * A reference `kind:id` (briefing item links, link rows, search hits) → where the console shows it. Unknown kinds stay
 * text (never a guessed route).
 */
export function linkTarget(kind: string, id: number | string): LinkTarget {
  const k = kind.toLowerCase();
  const text = `${kind} #${id}`;
  switch (k) {
    case 'finding':
      return { text, route: [INTEL, 'findings', id] };
    case 'question':
      return { text, route: [INTEL, 'questions', id] };
    case 'mandate':
      return { text, route: [INTEL, 'mandates', id] };
    case 'programme':
      return { text, route: [INTEL, 'programmes', id] };
    case 'run':
    case 'agentrun':
      return { text, route: [INTEL, 'agents', id] };
    case 'investigation':
      return { text, route: [INTEL, 'investigations', id] };
    case 'study':
      return { text, route: ['/research-studio', id] };
    case 'backtest':
      return { text, route: ['/backtests', id] };
    case 'strategy':
      return { text, route: ['/strategies', id] };
    case 'binding':
      return { text, route: ['/research-studio/bindings'] };
    case 'proposal':
      return { text, route: [INTEL, 'proposals'] };
    case 'handoff':
    case 'confirmation':
      return { text, route: [INTEL, 'deployment'] };
    case 'registration':
      return { text, route: [INTEL, 'freshness'] };
    case 'descriptor':
      return { text, route: [INTEL, 'descriptors', id] };
    case 'benchmarkrun':
      return { text, route: [INTEL, 'benchmark', 'runs', id] };
    case 'design':
      return { text, route: [INTEL, 'designs', id] };
    case 'stop':
      return { text, route: [INTEL, 'stops', id] };
    case 'decision':
      // `decision:{subjectKey}` (e.g. decision:investigation:21) — the subject's versioned summaries.
      return { text: `decision on ${id}`, route: [INTEL, 'decisions', String(id)] };
    default:
      return { text, route: null };
  }
}

export function parseReference(ref: string): LinkTarget {
  // RI-10 briefing Decisions: `decision:{subjectKey}` — the subject key itself holds a colon (investigation:21).
  const d = /^decision:(.+)$/.exec(ref.trim());
  if (d) return linkTarget('decision', d[1]);
  const m = /^([A-Za-z-]+)[:#/](\d+)$/.exec(ref.trim());
  if (!m) return { text: ref, route: null };
  return linkTarget(m[1].replace(/-/g, ''), Number(m[2]));
}

// ─────────────────────────────── performance ───────────────────────────────

export interface MetricView {
  key: string;
  label: string;
  value: number;
  text: string;
}

export function formatMetric(key: string, value: number): string {
  const unit = PERFORMANCE_METRICS[key]?.unit;
  switch (unit) {
    case 'rate':
      return `${(value * 100).toFixed(1)} %`;
    case 'seconds':
      return formatSeconds(value);
    case 'usd':
      return `$${value.toFixed(2)}`;
    case 'error':
      return value.toFixed(3);
    case 'tokens':
    case 'buckets':
      return compactNumber(value);
    default:
      return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
}

/** A record's metrics in catalogue order, unknown names after (label = the raw name). */
export function recordMetrics(r: Pick<ResearchPerformanceRecord, 'metricsJson'>): MetricView[] {
  const m = parseJson<Record<string, unknown>>(r.metricsJson) ?? {};
  const known = Object.keys(PERFORMANCE_METRICS);
  const keys = Object.keys(m).filter((k) => typeof m[k] === 'number');
  keys.sort((a, b) => {
    const ia = known.indexOf(a);
    const ib = known.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });
  return keys.map((key) => ({
    key,
    label: PERFORMANCE_METRICS[key]?.label ?? key,
    value: m[key] as number,
    text: formatMetric(key, m[key] as number),
  }));
}

/** The latest record per subject+key (the engine answers every window in range). */
export function latestPerSubject(
  records: readonly ResearchPerformanceRecord[],
): ResearchPerformanceRecord[] {
  const best = new Map<string, ResearchPerformanceRecord>();
  for (const r of records) {
    const k = `${r.subject}|${r.subjectKey}`;
    const cur = best.get(k);
    if (
      !cur ||
      r.windowEndUtc > cur.windowEndUtc ||
      (r.windowEndUtc === cur.windowEndUtc && r.id > cur.id)
    )
      best.set(k, r);
  }
  return [...best.values()].sort(
    (a, b) => a.subject.localeCompare(b.subject) || a.subjectKey.localeCompare(b.subjectKey),
  );
}

// ─────────────────────────────── mandates (mirror of ResearchMandateLifecycle) ───────────────────────────────

export function specFromMandate(m: ResearchMandate): MandateSpec {
  return {
    title: m.title,
    programmeId: m.programmeId,
    questionId: m.questionId,
    agentRole: (m.agentRole as MandateSpec['agentRole']) ?? null,
    level: (AUTONOMY_LEVELS.includes(m.level as AutonomyLevel) ? m.level : 'L1') as AutonomyLevel,
    budgetComputeSeconds: m.budget.computeSeconds,
    budgetLlmTokens: m.budget.llmTokens,
    budgetTrials: m.budget.trials,
    budgetExposureBuckets: m.budget.exposureBuckets,
    eligibleMaterial: {
      studies: [...(m.eligibleMaterial?.studies ?? [])],
      agentCreatedStudies: m.eligibleMaterial?.agentCreatedStudies ?? true,
      instruments: [...(m.eligibleMaterial?.instruments ?? [])],
      families: [...(m.eligibleMaterial?.families ?? [])],
    },
    protectedMaterial: {
      studies: [...(m.protectedMaterial?.studies ?? [])],
      strategies: [...(m.protectedMaterial?.strategies ?? [])],
      instruments: [...(m.protectedMaterial?.instruments ?? [])],
    },
    allowedTools: [...(m.allowedTools ?? [])],
    maxToolCallsPerStep: m.maxToolCallsPerStep,
    maxStepsPerRun: m.maxStepsPerRun,
    expiresAtUtc: m.expiresAtUtc,
    rationale: m.rationale,
  };
}

/** A blank spec for a new mandate, sized to a quarter of the effective ceilings and expiring in 14 days (or less). */
export function defaultSpec(limits: EffectiveResearchLimits | null, now = new Date()): MandateSpec {
  const days = Math.min(14, limits?.mandateMaxLifetimeDays ?? 14);
  const q = (n: number | undefined) => Math.max(0, Math.floor((n ?? 0) / 4));
  const max = levelIndex(limits?.maxLevel ?? 'L1');
  return {
    title: '',
    level: AUTONOMY_LEVELS[Math.min(1, Math.max(0, max))],
    budgetComputeSeconds: q(limits?.mandateMaxComputeSeconds),
    budgetLlmTokens: q(limits?.mandateMaxLlmTokens),
    budgetTrials: q(limits?.mandateMaxTrials),
    budgetExposureBuckets: q(limits?.mandateMaxExposureBuckets),
    eligibleMaterial: { studies: [], agentCreatedStudies: true, instruments: [], families: [] },
    protectedMaterial: { studies: [], strategies: [], instruments: [] },
    allowedTools: [],
    maxToolCallsPerStep: null,
    maxStepsPerRun: null,
    expiresAtUtc: new Date(now.getTime() + days * 86_400_000).toISOString(),
    rationale: '',
  };
}

/** Problems a spec has against the standing policy's EFFECTIVE limits (the engine refuses the same; checked first). */
export function policyProblems(
  spec: MandateSpec,
  limits: EffectiveResearchLimits | null,
  now = new Date(),
): string[] {
  const p: string[] = [];
  if (!spec.title.trim()) p.push('Give the mandate a title.');
  if (spec.title.length > 300) p.push('The title is longer than 300 characters.');
  if ((spec.rationale ?? '').length > 4000) p.push('The rationale is longer than 4000 characters.');
  if ((spec.allowedTools?.length ?? 0) > 64) p.push('At most 64 allowed tools.');
  for (const [k, v] of [
    ['compute seconds', spec.budgetComputeSeconds],
    ['LLM tokens', spec.budgetLlmTokens],
    ['trials', spec.budgetTrials],
    ['exposure buckets', spec.budgetExposureBuckets],
  ] as const)
    if (!Number.isFinite(v) || v < 0) p.push(`The ${k} budget must be zero or more.`);
  const exp = Date.parse(spec.expiresAtUtc);
  if (Number.isNaN(exp)) p.push('Give an expiry date.');
  else if (exp <= now.getTime()) p.push('The expiry must be in the future.');
  if (!limits) return p;
  if (levelIndex(spec.level) > levelIndex(limits.maxLevel))
    p.push(`Level ${spec.level} is above the policy's maximum ${limits.maxLevel}.`);
  if (spec.budgetComputeSeconds > limits.mandateMaxComputeSeconds)
    p.push(
      `Compute ${formatSeconds(spec.budgetComputeSeconds)} is above the policy ceiling ${formatSeconds(limits.mandateMaxComputeSeconds)}.`,
    );
  if (spec.budgetLlmTokens > limits.mandateMaxLlmTokens)
    p.push(
      `LLM tokens ${compactNumber(spec.budgetLlmTokens)} are above the policy ceiling ${compactNumber(limits.mandateMaxLlmTokens)}.`,
    );
  if (spec.budgetTrials > limits.mandateMaxTrials)
    p.push(`Trials ${spec.budgetTrials} are above the policy ceiling ${limits.mandateMaxTrials}.`);
  if (spec.budgetExposureBuckets > limits.mandateMaxExposureBuckets)
    p.push(
      `Exposure buckets ${spec.budgetExposureBuckets} are above the policy ceiling ${limits.mandateMaxExposureBuckets}.`,
    );
  if (!Number.isNaN(exp) && exp > now.getTime() + limits.mandateMaxLifetimeDays * 86_400_000)
    p.push(
      `The expiry is more than ${limits.mandateMaxLifetimeDays} days away (the policy's longest mandate).`,
    );
  if (
    spec.maxToolCallsPerStep != null &&
    (spec.maxToolCallsPerStep < 1 || spec.maxToolCallsPerStep > limits.maxToolCallsPerStep)
  )
    p.push(`Tool calls per step must be 1–${limits.maxToolCallsPerStep} (policy).`);
  if (
    spec.maxStepsPerRun != null &&
    (spec.maxStepsPerRun < 1 || spec.maxStepsPerRun > limits.maxStepsPerRun)
  )
    p.push(`Steps per run must be 1–${limits.maxStepsPerRun} (policy).`);
  const inst = limits.allowedInstruments ?? [];
  if (inst.length)
    for (const i of spec.eligibleMaterial?.instruments ?? [])
      if (!inst.includes(i)) p.push(`${i} is not an instrument the policy allows.`);
  const fam = limits.allowedFamilies ?? [];
  if (fam.length)
    for (const f of spec.eligibleMaterial?.families ?? [])
      if (!fam.includes(f)) p.push(`${f} is not a family the policy allows.`);
  return p;
}

const subset = <T>(a: readonly T[] = [], b: readonly T[] = []) => a.every((x) => b.includes(x));

/**
 * Narrowing only shrinks (engine `ResearchMandateLifecycle.NarrowAsync` "cannot widen"): no budget, level, expiry or
 * allowed-tool set may grow. The engine KEEPS the eligibility on a narrow and only ADDS protected material (a removal
 * would be ignored silently — the console refuses it instead, so what is shown is what is stored).
 */
export function narrowProblems(before: MandateSpec, after: MandateSpec): string[] {
  const p: string[] = [];
  if (after.budgetComputeSeconds > before.budgetComputeSeconds)
    p.push('Narrowing cannot raise the compute budget.');
  if (after.budgetLlmTokens > before.budgetLlmTokens)
    p.push('Narrowing cannot raise the LLM token budget.');
  if (after.budgetTrials > before.budgetTrials) p.push('Narrowing cannot raise the trial budget.');
  if (after.budgetExposureBuckets > before.budgetExposureBuckets)
    p.push('Narrowing cannot raise the exposure budget.');
  if (levelIndex(after.level) > levelIndex(before.level))
    p.push('Narrowing cannot raise the level.');
  if (Date.parse(after.expiresAtUtc) > Date.parse(before.expiresAtUtc))
    p.push('Narrowing cannot move the expiry later.');
  const cap = (a: number | null | undefined, b: number | null | undefined) =>
    b != null && (a == null || a > b);
  if (cap(after.maxToolCallsPerStep, before.maxToolCallsPerStep))
    p.push('Narrowing cannot raise tool calls per step.');
  if (cap(after.maxStepsPerRun, before.maxStepsPerRun))
    p.push('Narrowing cannot raise steps per run.');
  const bt = before.allowedTools ?? [];
  const at = after.allowedTools ?? [];
  if (bt.length && (!at.length || !subset(at, bt)))
    p.push('Narrowing can only remove allowed tools.');
  const bp = before.protectedMaterial;
  const ap = after.protectedMaterial;
  if (bp && ap) {
    if (
      !subset(bp.studies, ap.studies) ||
      !subset(bp.strategies, ap.strategies) ||
      !subset(bp.instruments, ap.instruments)
    )
      p.push('Narrowing can only add protected material, never remove it.');
  }
  return p;
}

/** Extending (engine `ExtendAsync`): within policy (`policyProblems`) and never below what is already spent. */
export function extendProblems(m: Pick<ResearchMandate, 'spent'>, spec: MandateSpec): string[] {
  const s = m.spent;
  return spec.budgetComputeSeconds < s.computeSeconds ||
    spec.budgetLlmTokens < s.llmTokens ||
    spec.budgetTrials < s.trials ||
    spec.budgetExposureBuckets < s.exposureBuckets
    ? ['A budget cannot be set below what is already spent (narrow or revoke instead).']
    : [];
}

/** Splits a comma/space/newline list. Numbers for id lists. */
export function splitList(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

export function splitIds(text: string): number[] {
  return [
    ...new Set(
      splitList(text)
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
  ];
}

/** The typed-confirmation rule, shared with `app-typed-confirm` (one implementation for RI and PI). */
export { typedMatches } from '@shared/components/typed-confirm/typed-matches';

// ─────────────────────────────── policy (mirror of UpdateResearchPolicyCommandValidator) ───────────────────────────────

type PolicyNumberKey = Exclude<
  {
    [K in keyof UpdatePolicyRequest]-?: UpdatePolicyRequest[K] extends number | undefined
      ? K
      : never;
  }[keyof UpdatePolicyRequest],
  'expectedVersion'
>;

export interface PolicyField {
  key: PolicyNumberKey;
  label: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}

/** The editable numeric fields with the engine validator's ranges (unbounded ones take the type's sane maximum). */
export const POLICY_FIELDS: readonly PolicyField[] = [
  {
    key: 'mandateMaxComputeSeconds',
    label: 'Mandate max compute',
    min: 0,
    max: 10_000_000,
    unit: 's',
  },
  { key: 'mandateMaxLlmTokens', label: 'Mandate max LLM tokens', min: 0, max: 10_000_000_000 },
  { key: 'mandateMaxTrials', label: 'Mandate max trials', min: 0, max: 1_000_000 },
  { key: 'mandateMaxExposureBuckets', label: 'Mandate max exposure buckets', min: 0, max: 100_000 },
  { key: 'mandateMaxLifetimeDays', label: 'Mandate max lifetime', min: 1, max: 3650, unit: 'days' },
  {
    key: 'tenantDailyComputeSeconds',
    label: 'Organisation daily compute',
    min: 0,
    max: 100_000_000,
    unit: 's',
  },
  {
    key: 'tenantRiDailyLlmShare',
    label: 'Share of the daily LLM budget',
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    key: 'confirmationSlicesPerFamilyPerQuarter',
    label: 'Confirmation slices per family per quarter',
    min: 0,
    max: 100,
  },
  { key: 'maxToolCallsPerStep', label: 'Tool calls per step', min: 1, max: 64 },
  { key: 'maxInputTokensPerStep', label: 'Input tokens per step', min: 1, max: 10_000_000 },
  { key: 'maxOutputTokensPerStep', label: 'Output tokens per step', min: 1, max: 10_000_000 },
  { key: 'stepWallSeconds', label: 'Step wall time', min: 1, max: 86_400, unit: 's' },
  { key: 'maxStepsPerRun', label: 'Steps per run', min: 1, max: 1000 },
  { key: 'maxActiveRunsPerTenant', label: 'Active runs per organisation', min: 0, max: 1000 },
  { key: 'maxActiveRunsPerMandate', label: 'Active runs per mandate', min: 0, max: 1000 },
  { key: 'loopRepeatThreshold', label: 'Loop repeat threshold', min: 2, max: 50 },
  {
    key: 'transcriptRetentionDays',
    label: 'Transcript retention',
    min: 1,
    max: 3650,
    unit: 'days',
  },
  // B1: the daily briefing's local hour (rendered as a 0–23 select).
  { key: 'briefingLocalHour', label: 'Briefing hour (local)', min: 0, max: 23, unit: 'h' },
  // RI-7 (wave C): holdout.confirm's threshold and the research-origin risk caps.
  {
    key: 'confirmationMinDeflatedSignificance',
    label: 'Confirmation: minimum deflated significance',
    min: 0.5,
    max: 0.9999,
    step: 0.0001,
  },
  {
    key: 'researchRiskSharePct',
    label: 'Research strategies: share of account risk',
    min: 0,
    max: 100,
    step: 0.5,
    unit: '%',
  },
  {
    key: 'researchInitialLotCap',
    label: 'Research strategies: initial lot cap',
    min: 0,
    max: 100,
    step: 0.01,
    unit: 'lot',
  },
  {
    key: 'researchInitialLotCapDays',
    label: 'Initial lot cap for the first live days',
    min: 0,
    max: 3650,
    unit: 'days',
  },
];

export interface PolicyDraft {
  enabled: boolean;
  maxLevel: AutonomyLevel;
  numbers: Partial<Record<PolicyNumberKey, number>>;
  allowedInstruments: string;
  allowedFamilies: string;
  promotionCriteriaJson: string;
  /** IANA zone of the daily briefing (the engine refuses an unknown one; the console checks it is not empty). */
  briefingTimeZoneId: string;
  researchDrawdownAutoPause: boolean;
}

export function draftFromPolicy(p: ResearchPolicy): PolicyDraft {
  const numbers: Partial<Record<PolicyNumberKey, number>> = {};
  for (const f of POLICY_FIELDS) numbers[f.key] = (p as unknown as Record<string, number>)[f.key];
  return {
    enabled: p.enabled,
    maxLevel: (AUTONOMY_LEVELS.includes(p.maxLevel as AutonomyLevel)
      ? p.maxLevel
      : 'L0') as AutonomyLevel,
    numbers,
    allowedInstruments: (p.allowedInstruments ?? []).join(', '),
    allowedFamilies: (p.allowedFamilies ?? []).join(', '),
    promotionCriteriaJson: p.promotionCriteriaJson ?? '',
    briefingTimeZoneId: p.briefingTimeZoneId ?? 'UTC',
    researchDrawdownAutoPause: !!p.researchDrawdownAutoPause,
  };
}

export interface PolicyChange {
  label: string;
  before: string;
  after: string;
}

/** The changed fields only (the engine applies what is sent), with a readable diff and the validator's problems. */
export function policyDiff(
  p: ResearchPolicy,
  d: PolicyDraft,
): {
  body: Omit<UpdatePolicyRequest, 'expectedVersion' | 'reason'>;
  changes: PolicyChange[];
  problems: string[];
} {
  const body: Omit<UpdatePolicyRequest, 'expectedVersion' | 'reason'> = {};
  const changes: PolicyChange[] = [];
  const problems: string[] = [];
  if (d.enabled !== p.enabled) {
    body.enabled = d.enabled;
    changes.push({
      label: 'Research enabled',
      before: String(p.enabled),
      after: String(d.enabled),
    });
  }
  if (d.maxLevel !== p.maxLevel) {
    body.maxLevel = d.maxLevel;
    changes.push({
      label: 'Maximum autonomy level',
      before: String(p.maxLevel),
      after: d.maxLevel,
    });
  }
  for (const f of POLICY_FIELDS) {
    const v = d.numbers[f.key];
    const old = (p as unknown as Record<string, number>)[f.key];
    if (v === undefined || v === null || (typeof v === 'number' && Number.isNaN(v))) {
      problems.push(`${f.label}: give a value.`);
      continue;
    }
    if (v < f.min || v > f.max) problems.push(`${f.label} must be between ${f.min} and ${f.max}.`);
    if (v !== old) {
      (body as Record<string, number>)[f.key] = v;
      changes.push({ label: f.label, before: String(old), after: String(v) });
    }
  }
  const inst = splitList(d.allowedInstruments).map((s) => s.toUpperCase());
  if (inst.join(',') !== [...(p.allowedInstruments ?? [])].join(',')) {
    body.allowedInstruments = inst;
    changes.push({
      label: 'Allowed instruments',
      before: (p.allowedInstruments ?? []).join(', ') || 'any',
      after: inst.join(', ') || 'any',
    });
  }
  const fam = splitList(d.allowedFamilies);
  if (fam.join(',') !== [...(p.allowedFamilies ?? [])].join(',')) {
    body.allowedFamilies = fam;
    changes.push({
      label: 'Allowed families',
      before: (p.allowedFamilies ?? []).join(', ') || 'any',
      after: fam.join(', ') || 'any',
    });
  }
  const crit = d.promotionCriteriaJson.trim();
  if (crit !== (p.promotionCriteriaJson ?? '').trim()) {
    if (crit.length > 10_000)
      problems.push('Promotion criteria are longer than 10 000 characters.');
    else if (crit && parseJson(crit) === null)
      problems.push('Promotion criteria must be valid JSON.');
    body.promotionCriteriaJson = crit;
    changes.push({
      label: 'Promotion criteria',
      before: p.promotionCriteriaJson ? 'custom' : 'defaults',
      after: crit ? 'custom' : 'defaults',
    });
  }
  const tz = (d.briefingTimeZoneId ?? '').trim();
  if (!tz) problems.push('Briefing time zone: give an IANA zone (e.g. Europe/London) or UTC.');
  else if (tz.length > 64) problems.push('Briefing time zone is longer than 64 characters.');
  if (tz && tz !== (p.briefingTimeZoneId ?? 'UTC')) {
    body.briefingTimeZoneId = tz;
    changes.push({ label: 'Briefing time zone', before: p.briefingTimeZoneId ?? 'UTC', after: tz });
  }
  if (d.researchDrawdownAutoPause !== !!p.researchDrawdownAutoPause) {
    body.researchDrawdownAutoPause = d.researchDrawdownAutoPause;
    changes.push({
      label: 'Research strategies: drawdown auto-pause',
      before: p.researchDrawdownAutoPause ? 'on' : 'off',
      after: d.researchDrawdownAutoPause ? 'on' : 'off',
    });
  }
  return { body, changes, problems };
}

// ─────────────────────────────── realtime ───────────────────────────────

export type RiView =
  | 'briefing'
  | 'programmes'
  | 'mandates'
  | 'agents'
  | 'findings'
  | 'freshness'
  | 'performance'
  | 'deployment'
  | 'imports'
  | 'admin'
  | 'judgment'
  | 'design'
  | 'stopping'
  | 'method'
  | 'boundary'
  /** Agent-drafted Studio proposals (engine gaps/ri: `proposal.*`, subject `proposal`). */
  | 'proposals';

/** Which views an activity event concerns (by its kind / subject type). Unknown kinds concern every view (safe). */
export function viewsOf(e: Pick<ResearchActivityEvent, 'kind' | 'subjectType'>): RiView[] {
  const k = `${e.kind ?? ''}`.toLowerCase();
  const head = k.split('.')[0];
  switch (head) {
    case 'mandate':
    case 'budget':
      return ['mandates', 'programmes', 'agents', 'admin'];
    case 'programme':
      return ['programmes'];
    case 'policy':
      return ['programmes', 'mandates', 'admin'];
    case 'run':
    case 'step':
    case 'identity':
    case 'tool':
      return ['agents', 'admin', 'mandates'];
    case 'switch':
    case 'paused':
    case 'resumed':
    case 'loop':
      return ['admin', 'agents', 'programmes'];
    case 'autonomy':
      return ['programmes', 'performance', 'deployment', 'admin'];
    case 'performance':
      return ['performance'];
    case 'finding':
    case 'question':
    case 'memory':
      return ['findings', 'briefing'];
    case 'investigation':
    case 'critique':
      return ['briefing', 'performance', 'findings', 'design'];
    case 'director':
    case 'trigger':
    case 'forecast':
      return ['briefing', 'performance', 'findings'];
    case 'methodlearning':
      // RI-11: methodLearning.registered|phase|concluded|reverted|prospectiveRanked|policyReverted.
      return ['method', 'performance'];
    case 'boundary':
      // RI-12: boundary.crossed|stopped|replayed (the investigation inspector lists them too).
      return ['boundary', 'deployment', 'design'];
    case 'stop':
    case 'decision':
      // RI-10: stop.recorded|redirected|reopened|invalidated, decision.summaryRecomputed — stops, decision summaries, the
      // timeline (investigation page), the briefing's Decisions.
      return ['stopping', 'briefing', 'design'];
    case 'design':
    case 'critic':
      // RI-9 design records, blind / challenge Critic passes and critique resolutions (audience: as the question, F-1).
      return ['design', 'briefing'];
    case 'import':
      return ['imports', 'judgment'];
    case 'proposal':
      // Engine gaps/ri: proposal.drafted|accepted|rejected|expired|completed|failed|budgetExceeded (an agent proposal's own kind,
      // pushed to its study's audience).
      return ['proposals', 'agents'];
    case 'benchmark':
      return ['judgment', 'design'];
    case 'evaluation':
      // RI-8 sealing changed (a NEUTRAL event: no id, no text). Visibility may have changed anywhere: every view re-reads.
      return [
        'briefing',
        'programmes',
        'mandates',
        'agents',
        'findings',
        'freshness',
        'performance',
        'deployment',
        'imports',
        'admin',
        'judgment',
        'design',
        'stopping',
        'method',
        'boundary',
        'proposals',
      ];
    case 'briefing':
      return ['briefing'];
    case 'freshness':
      return ['freshness'];
    case 'confirmation':
    case 'protocol':
    case 'deployment':
    case 'handoff':
    case 'candidate':
    case 'accountability':
      return ['deployment'];
    default:
      return [
        'briefing',
        'programmes',
        'mandates',
        'agents',
        'findings',
        'freshness',
        'performance',
        'deployment',
        'imports',
        'admin',
        'judgment',
        'design',
        'stopping',
        'method',
        'boundary',
        'proposals',
      ];
  }
}

export function isActivityEvent(p: unknown): p is ResearchActivityEvent {
  return !!p && typeof p === 'object' && typeof (p as ResearchActivityEvent).kind === 'string';
}

/** Studio W8 proposals an agent created (`initiatedBy` is `agent:ri-agent-{role}` through `ResearchAgentActorScope`). */
export function isAgentProposal(p: {
  initiatedBy?: string | null;
  origin?: string | null;
}): boolean {
  return /^agent:ri-agent-/i.test(p.initiatedBy ?? '');
}

// ─────────────────────────────── visibility (I3 F-4) ───────────────────────────────

/** What the console says for a research record the engine answers `-14`: hidden and missing are the same answer. */
export function hiddenText(what: string): string {
  return `This ${what} is hidden from you or does not exist.`;
}

/**
 * I3 F-4 (feat/ri 16180fd31): a confirmation, handoff, accountability record or boundary check downstream of a sealed or
 * private question reads `-14` exactly like a missing id. The panel says "hidden from you or does not exist" — never that it
 * is missing for certain, and never anything about it.
 */
export function hiddenOrMissing<T extends { status: string; message: string | null }>(
  state: T,
  what: string,
): T {
  return state.status === 'notFound' ? { ...state, message: hiddenText(what) } : state;
}
