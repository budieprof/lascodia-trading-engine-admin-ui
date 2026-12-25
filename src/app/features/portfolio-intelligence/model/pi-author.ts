/**
 * Portfolio Intelligence PI-3 "Author" decisions, pure (specs drive them directly).
 *
 * - The policy source TEXT is the truth. A visual edit is applied by the ENGINE (`POST policies/visual`) as one
 *   text-preserving splice per edit; the console proves the round trip before adopting it: replaying the splices on the
 *   text it sent must give exactly the text the engine answered, and undoing them must give back the text it sent
 *   (`proveRoundTrip`). A splice that does not match is refused — the source is never re-serialised here.
 * - Source-only nodes (annotations, unknown keys, duplicates, wrong-typed values) are shown read-only, never edited.
 * - `stressProblems` MIRRORS the engine's `StressLaboratory.Validate`, `IDENTIFIER_KEY` / `MEMBER_KEY` mirror
 *   `PolicySchema.Identifier()` / `MemberKey()` — keep them in step.
 * - Payloads the engine writes as `JsonElement` (groups, capacity evidence, stress results) are read defensively: a value
 *   that is not the expected shape is unavailable, never guessed.
 */
import type { ResponseData } from '@core/api/api.types';

import type {
  AlternativeJudgementPayload,
  ComparisonDecisionPayload,
} from '../types/pi-compare.types';
import type {
  AccountCapacityDto,
  AccountGroupsDto,
  CapacityReserveReason,
  DependencyEvidencePayload,
  DiagnosisReportPayload,
  JointLossEpisodePayload,
  PolicyAppliedEdit,
  PolicyDiagnostic,
  PolicySaveResult,
  PolicySourceOnlyNode,
  PolicyVisualApplyResult,
  PolicyVisualField,
  PolicyVisualModel,
  PolicyVisualNode,
  PortfolioStressRunDto,
  PortfolioStressScenarioKind,
  StatisticDeclarationPayload,
  StrategyGroupKind,
  StressAlternativeResultPayload,
  StressProvenancePayload,
  StressAlternativeBinding,
  StressBindingEvent,
  StressReportPayload,
  StressScenario,
  StressScenarioBinding,
  StressScenarioResultPayload,
  StressScenarioSimulationPayload,
  UnclassifiedRefusal,
} from '../types/pi-author.types';
import { CAPACITY_REASONS, STRESS_SCENARIO_KINDS } from '../types/pi-author.types';

// ── Safe readers ──

export function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const numRecord = (v: unknown): Record<string, number> => {
  if (!isObj(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v)) if (num(x) !== null) out[k] = x as number;
  return out;
};

// ── Splices: the visual ⇄ source round trip ──

/** Applies the engine's splices in order (each offset is in the text after the previous ones); null when one does not match. */
export function applySplices(text: string, edits: readonly PolicyAppliedEdit[]): string | null {
  let t = text;
  for (const e of edits) {
    if (!Number.isInteger(e.offset) || e.offset < 0 || e.offset > t.length) return null;
    if (t.substr(e.offset, e.removed.length) !== e.removed) return null;
    t = t.slice(0, e.offset) + e.inserted + t.slice(e.offset + e.removed.length);
  }
  return t;
}

/** Undoes the splices (last first): the text before them, or null when one does not match. */
export function undoSplices(text: string, edits: readonly PolicyAppliedEdit[]): string | null {
  let t = text;
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (e.offset < 0 || e.offset > t.length) return null;
    if (t.substr(e.offset, e.inserted.length) !== e.inserted) return null;
    t = t.slice(0, e.offset) + e.removed + t.slice(e.offset + e.inserted.length);
  }
  return t;
}

export type RoundTrip = { ok: true; text: string } | { ok: false; problem: string };

/**
 * Proves a visual edit before it is adopted: the splices replayed on the text SENT give the engine's text, undoing them
 * gives the sent text back, and every source-only node the edit did not target is still there byte for byte.
 */
export function proveRoundTrip(sent: string, result: PolicyVisualApplyResult): RoundTrip {
  if (!result.applied) return { ok: false, problem: result.problems.join('; ') || 'not applied' };
  if (result.edits.length === 0) return { ok: false, problem: 'the engine applied no splice' };
  const replayed = applySplices(sent, result.edits);
  if (replayed === null)
    return { ok: false, problem: 'a splice does not match the text sent (the editor text moved)' };
  if (replayed !== result.source)
    return {
      ok: false,
      problem: 'the splices do not give the engine’s text: the round trip is not proven',
    };
  if (undoSplices(result.source, result.edits) !== sent)
    return { ok: false, problem: 'undoing the splices does not give the text back' };
  if (!result.sourceOnlyPreserved)
    return { ok: false, problem: 'a source-only node would not survive the edit' };
  return { ok: true, text: result.source };
}

// ── Positions (1-based line / column, UTF-16 like the engine's `PolicyJsonText.Position`) ──

export function offsetOf(text: string, line: number, column: number): number {
  let l = 1;
  let i = 0;
  while (l < line && i < text.length) {
    if (text[i] === '\n') l++;
    i++;
  }
  const lineEnd = text.indexOf('\n', i);
  const max = lineEnd === -1 ? text.length : lineEnd;
  return Math.min(i + Math.max(0, column - 1), max);
}

export function positionOf(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      column = 1;
    } else column++;
  }
  return { line, column };
}

// ── Diagnostics ──

const SEVERITY_ORDER: Record<string, number> = { Error: 0, Warning: 1, Info: 2 };

export function sortDiagnostics(d: readonly PolicyDiagnostic[]): PolicyDiagnostic[] {
  return [...d].sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
      (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER) ||
      (a.column ?? 0) - (b.column ?? 0),
  );
}

export function severityTone(s: string): 'bad' | 'warn' | 'info' {
  return s === 'Error' ? 'bad' : s === 'Warning' ? 'warn' : 'info';
}

export function errorCount(d: readonly PolicyDiagnostic[] | null | undefined): number {
  return (d ?? []).filter((x) => x.severity === 'Error').length;
}

/**
 * The engine's unsafe-rule refusals (vision §6): a capability no policy has, an observation not known at the decision, a
 * future window, unbounded computation. The console shows the engine's NAMED code and this headline beside it.
 */
export function unsafeRule(code: string): string | null {
  if (code === 'policy.forbidden.orderPlacement')
    return 'Asks for order placement — a policy never places an order';
  if (code === 'policy.forbidden.credentials')
    return 'Asks for credentials — a policy never holds secrets';
  if (code === 'policy.forbidden.network')
    return 'Asks for network access (a URL or endpoint) — refused';
  if (code === 'policy.forbidden.riskLimit')
    return 'Changes or loosens a risk limit — looser than the account objective allows';
  if (code.startsWith('policy.forbidden.')) return 'Asks for a capability no policy has';
  if (code === 'policy.input.unavailable' || code === 'policy.input.undeclared')
    return 'Uses an observation not known at the decision';
  if (code === 'policy.window.future') return 'Looks into the future (window or cut-off after now)';
  if (code.startsWith('policy.bounds.')) return 'Unbounded computation — over the engine’s bound';
  return null;
}

export function unsafeDiagnostics(
  d: readonly PolicyDiagnostic[] | null | undefined,
): PolicyDiagnostic[] {
  return (d ?? []).filter((x) => x.severity === 'Error' && unsafeRule(x.code) !== null);
}

// ── Visual model ──

export function childrenOf(model: PolicyVisualModel | null, parentId: string): PolicyVisualNode[] {
  return (model?.nodes ?? []).filter((n) => n.parentId === parentId);
}

export function rootNode(model: PolicyVisualModel | null): PolicyVisualNode | null {
  return (model?.nodes ?? []).find((n) => n.kind === 'document') ?? null;
}

/** The source-only nodes whose parent is `node` (by path): shown read-only inside that node's form. */
export function sourceOnlyIn(
  model: PolicyVisualModel | null,
  node: PolicyVisualNode,
): PolicySourceOnlyNode[] {
  const p = node.path.join('\u0000');
  return (model?.sourceOnly ?? []).filter((s) => s.path.slice(0, -1).join('\u0000') === p);
}

/** Source-only nodes whose parent node is not in the model (e.g. inside a section that is itself source-only). */
export function orphanSourceOnly(model: PolicyVisualModel | null): PolicySourceOnlyNode[] {
  if (!model) return [];
  const paths = new Set(model.nodes.map((n) => n.path.join('\u0000')));
  return model.sourceOnly.filter((s) => !paths.has(s.path.slice(0, -1).join('\u0000')));
}

export function nodeTitle(n: PolicyVisualNode): string {
  if (n.kind === 'document') return 'Policy';
  const last = n.path[n.path.length - 1] ?? n.id;
  if (n.key) return `${n.kind} “${n.key}”`;
  return last;
}

/** A member-keyed collection (`s{strategyId}` / `m{index}`): its entries are never renamed (a key IS the strategy). */
export function isMemberKeyed(n: PolicyVisualNode): boolean {
  return n.entryKind === 'member' || n.entryKind === 'candidate' || n.entryKind === 'fundingMember';
}

export const MEMBER_KEY = /^(s\d{1,18}(:m\d{1,4})?|m\d{1,4})$/;
export const IDENTIFIER_KEY = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;

/** Why a new entry key is refused (mirrors the schema's key rules), or null. */
export function keyProblem(
  collection: PolicyVisualNode,
  key: string,
  existing: readonly string[],
): string | null {
  const k = key.trim();
  if (!k) return 'Give the entry a key.';
  if (k.startsWith('$')) return 'A key starting with $ is an annotation, not an entry.';
  const pattern = isMemberKeyed(collection) ? MEMBER_KEY : IDENTIFIER_KEY;
  if (!pattern.test(k))
    return `“${k}” is not ${collection.keyDescription ?? (isMemberKeyed(collection) ? 's{strategyId}' : 'an identifier')}.`;
  if (existing.includes(k)) return `“${k}” is already an entry.`;
  if (collection.maxEntries != null && existing.length >= collection.maxEntries)
    return `At most ${collection.maxEntries} entries.`;
  return null;
}

export type FieldInputKind =
  'text' | 'number' | 'integer' | 'boolean' | 'enum' | 'datetime' | 'list' | 'enumList';

export function inputKind(type: string): FieldInputKind {
  switch (type) {
    case 'Integer':
    case 'Long':
      return 'integer';
    case 'Decimal':
      return 'number';
    case 'Boolean':
      return 'boolean';
    case 'Enum':
      return 'enum';
    case 'DateTime':
      return 'datetime';
    case 'DecimalList':
    case 'StringList':
      return 'list';
    case 'EnumList':
      return 'enumList';
    default:
      return 'text';
  }
}

/** The text a field's value shows in its form input. */
export function displayValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => String(x)).join(', ');
  return String(v);
}

export type ParsedValue = { ok: true; value: unknown } | { ok: false; problem: string };

const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;

/**
 * A form input as the JSON value the engine's `set` takes (type and bounds checked here first; the engine checks again
 * and refuses with its own words). Never coerces a number from garbage.
 */
export function parseFieldInput(
  f: Pick<PolicyVisualField, 'name' | 'type' | 'allowed' | 'min' | 'max'>,
  raw: string | boolean | string[],
): ParsedValue {
  const kind = inputKind(f.type);
  const bounds = (n: number): ParsedValue => {
    if (f.min !== null && f.min !== undefined && n < f.min)
      return { ok: false, problem: `${f.name} is at least ${f.min}.` };
    if (f.max !== null && f.max !== undefined && n > f.max)
      return { ok: false, problem: `${f.name} is at most ${f.max}.` };
    return { ok: true, value: n };
  };
  switch (kind) {
    case 'boolean':
      return { ok: true, value: raw === true || raw === 'true' };
    case 'enumList': {
      const list = Array.isArray(raw)
        ? raw
        : String(raw)
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
      const bad = list.filter((x) => f.allowed && !f.allowed.includes(x));
      return bad.length
        ? { ok: false, problem: `${bad.join(', ')} is not allowed.` }
        : { ok: true, value: list };
    }
    case 'enum': {
      const s = String(raw);
      if (f.allowed && !f.allowed.includes(s))
        return { ok: false, problem: `${f.name} is one of ${f.allowed.join(', ')}.` };
      return { ok: true, value: s };
    }
    case 'integer':
    case 'number': {
      const s = String(raw).trim();
      if (!s || !/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s))
        return { ok: false, problem: `${f.name} is a number.` };
      const n = Number(s);
      if (!Number.isFinite(n)) return { ok: false, problem: `${f.name} is a number.` };
      if (kind === 'integer' && !Number.isInteger(n))
        return { ok: false, problem: `${f.name} is a whole number.` };
      return bounds(n);
    }
    case 'datetime': {
      const s = String(raw).trim();
      if (!UTC_RE.test(s) || Number.isNaN(Date.parse(s)))
        return { ok: false, problem: `${f.name} is a UTC date-time like 2026-06-30T00:00:00Z.` };
      return { ok: true, value: s };
    }
    case 'list': {
      const parts = String(raw)
        .split(',')
        .map((x) => x.trim())
        .filter((x) => x.length > 0);
      if (f.type === 'DecimalList') {
        const ns = parts.map(Number);
        if (ns.some((n) => !Number.isFinite(n)))
          return { ok: false, problem: `${f.name} is a list of numbers.` };
        return { ok: true, value: ns };
      }
      return { ok: true, value: parts };
    }
    default:
      return { ok: true, value: String(raw) };
  }
}

// ── Saving ──

export type SaveOutcome =
  | { kind: 'saved'; result: PolicySaveResult; message: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'invalid'; message: string; diagnostics: PolicyDiagnostic[] }
  | { kind: 'approval'; message: string }
  | { kind: 'notFound'; message: string }
  | { kind: 'refused'; message: string };

/** One save / status answer, classified. A `-409` is a CONFLICT (never overwritten), `-202-approval` is pending. */
export function saveOutcome(res: ResponseData<PolicySaveResult> | null | undefined): SaveOutcome {
  if (!res) return { kind: 'refused', message: 'The engine sent an empty answer.' };
  const message = (typeof res.message === 'string' && res.message.trim()) || '';
  if (res.status && res.data)
    return { kind: 'saved', result: res.data, message: message || 'Saved.' };
  if (res.responseCode === '-409')
    return { kind: 'conflict', message: message || 'The policy changed since you read it.' };
  if (res.responseCode === '-202-approval')
    return {
      kind: 'approval',
      message: message || 'Sent for approval: a second person must approve it.',
    };
  if (res.responseCode === '-14')
    return { kind: 'notFound', message: message || 'Not found, or not visible to you.' };
  const diagnostics = (res.data as PolicySaveResult | null)?.diagnostics ?? [];
  if (res.responseCode === '-11' && diagnostics.length)
    return { kind: 'invalid', message: message || 'The policy is not valid.', diagnostics };
  return { kind: 'refused', message: message || 'The engine refused the save.' };
}

/** An HTTP failure that is really a version conflict (an engine answering 409 at the transport). */
export function isHttpConflict(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { status?: number }).status === 409;
}

export const FREEZE_WORD = 'FREEZE';
export const RETIRE_WORD = 'RETIRE';

export function isEditable(status: string | null | undefined): boolean {
  return status === 'Draft';
}
export function canFreeze(status: string | null | undefined): boolean {
  return status === 'Draft';
}
export function canRetire(status: string | null | undefined): boolean {
  return status === 'Draft' || status === 'Frozen';
}
export function statusTone(status: string): 'ok' | 'warn' | 'bad' | 'info' | 'muted' {
  switch (status) {
    case 'Draft':
      return 'info';
    case 'Frozen':
      return 'ok';
    case 'Shadow':
    case 'Applied':
      return 'warn';
    case 'Retired':
      return 'muted';
    default:
      return 'muted';
  }
}

/** Plain words: what a save does and does not do (shown on the page and in every save dialog). */
export const SAVE_NEVER_LIVE =
  'Saving a policy never changes the live account: no binding, allocation, risk limit or order changes. A policy is a bounded definition the deterministic replay runs.';

/** A starter source in the Studio document format (comments, trailing commas, `$` annotations). */
export function newPolicySource(accountId: number | null): string {
  const scope =
    accountId !== null
      ? `"tradingAccountId": ${accountId}`
      : '"tradingAccountId": 0 // the account this policy is for';
  return [
    '// Portfolio policy, schema v1 — comments, trailing commas and "$" annotations are allowed.',
    '// Saving never changes the live account: nothing here places an order or changes a binding.',
    '{',
    '  "schemaVersion": 1,',
    '  "name": "New policy",',
    `  "scope": { ${scope} },`,
    '  "priority": { "mode": "existingFirst" },',
    '  "$notes": "annotations like this one are kept byte for byte and never run",',
    '}',
    '',
  ].join('\n');
}

// ── Local recovery (appStorage, per person + organisation) ──

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PolicyDraftRecovery {
  v: 1;
  /** The version the draft was edited from (0 = a new policy). */
  baseVersion: number;
  source: string;
  savedAtUtc: string;
}

export const policyDraftKey = (id: number | 'new') =>
  `lascodia.portfolioIntelligence.policyDraft.${id}`;

export function saveDraft(
  store: KeyValueStore,
  id: number | 'new',
  d: Omit<PolicyDraftRecovery, 'v'>,
): void {
  try {
    store.setItem(policyDraftKey(id), JSON.stringify({ v: 1, ...d }));
  } catch {
    /* quota / private mode: recovery is best effort */
  }
}

export function readDraft(store: KeyValueStore, id: number | 'new'): PolicyDraftRecovery | null {
  try {
    const raw = store.getItem(policyDraftKey(id));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<PolicyDraftRecovery>;
    if (d.v !== 1 || typeof d.source !== 'string' || typeof d.baseVersion !== 'number') return null;
    return {
      v: 1,
      baseVersion: d.baseVersion,
      source: d.source,
      savedAtUtc: String(d.savedAtUtc ?? ''),
    };
  } catch {
    return null;
  }
}

export function clearDraft(store: KeyValueStore, id: number | 'new'): void {
  try {
    store.removeItem(policyDraftKey(id));
  } catch {
    /* ignore */
  }
}

// ── Diff hunks (engine lines carry their op as the first character) ──

export interface HunkLine {
  op: 'equal' | 'insert' | 'delete';
  text: string;
  fromLine: number | null;
  toLine: number | null;
}

export function hunkLines(h: {
  fromLine: number;
  toLine: number;
  lines: readonly string[];
}): HunkLine[] {
  let a = h.fromLine;
  let b = h.toLine;
  return h.lines.map((l) => {
    const op = l[0] === '+' ? 'insert' : l[0] === '-' ? 'delete' : 'equal';
    const out: HunkLine = {
      op,
      text: l.slice(1),
      fromLine: op === 'insert' ? null : a,
      toLine: op === 'delete' ? null : b,
    };
    if (op !== 'insert') a++;
    if (op !== 'delete') b++;
    return out;
  });
}

/** The words of a stage name (`scope`, `membership`, …) for the invalidation list. */
export const STAGE_LABEL: Record<string, string> = {
  scope: 'scope',
  membership: 'membership',
  funding: 'funding',
  priority: 'priority',
  allocation: 'allocation',
  rebalance: 'rebalance',
  caps: 'caps',
  reserves: 'reserves (capacity report only)',
  inputs: 'inputs',
  alternatives: 'alternatives',
  window: 'window',
  costs: 'costs',
  presentation: 'presentation (invalidates nothing)',
};

// ── Stress laboratory ──

export interface ScenarioParam {
  key: keyof StressScenario;
  label: string;
  kind: 'int' | 'num' | 'bool' | 'text' | 'datetime';
  /** The engine's default (shown as the placeholder; unset = default). */
  placeholder: string;
}

export interface ScenarioMeta {
  kind: PortfolioStressScenarioKind;
  label: string;
  description: string;
  params: ScenarioParam[];
}

export const SCENARIOS: Record<PortfolioStressScenarioKind, ScenarioMeta> = {
  CorrelatedLosses: {
    kind: 'CorrelatedLosses',
    label: 'Correlated losses',
    description:
      'On the busiest days every open position loses together (at the latest at that day’s end).',
    params: [
      { key: 'episodes', label: 'Busiest days', kind: 'int', placeholder: '3' },
      { key: 'lossR', label: 'Loss per position (R)', kind: 'num', placeholder: '1' },
    ],
  },
  SpreadWidening: {
    kind: 'SpreadWidening',
    label: 'Spread widening',
    description: 'Every symbol’s spread multiplied (one spread per round trip).',
    params: [
      { key: 'spreadMultiplier', label: 'Spread multiplier', kind: 'num', placeholder: '3' },
    ],
  },
  DelayedFills: {
    kind: 'DelayedFills',
    label: 'Delayed fills',
    description: 'Each entry fills later and worse; an entry whose exit comes first is missed.',
    params: [
      { key: 'delayMinutes', label: 'Delay (minutes)', kind: 'int', placeholder: '30' },
      { key: 'delaySlippagePips', label: 'Adverse move (pips)', kind: 'num', placeholder: '1' },
    ],
  },
  MissingPrices: {
    kind: 'MissingPrices',
    label: 'Missing prices',
    description:
      'No quotes in the outage: entries refused, marks dropped, exits deferred until prices return.',
    params: [
      {
        key: 'fromUtc',
        label: 'Outage from (UTC)',
        kind: 'datetime',
        placeholder: 'the busiest day',
      },
      { key: 'toUtc', label: 'Outage to (UTC)', kind: 'datetime', placeholder: 'the busiest day' },
    ],
  },
  ReducedCapacity: {
    kind: 'ReducedCapacity',
    label: 'Reduced capacity',
    description: 'Slots, open risk and margin limits scaled down (a stress only reduces capacity).',
    params: [
      {
        key: 'capacityFactor',
        label: 'Share of capacity kept (0–1)',
        kind: 'num',
        placeholder: '0.5 (half)',
      },
    ],
  },
  AccountRuleChange: {
    kind: 'AccountRuleChange',
    label: 'Account rule change',
    description:
      'New loss rules applied; the frozen start keeps its rule version. Name at least one rule.',
    params: [
      {
        key: 'maxDailyLossPct',
        label: 'Daily loss limit %',
        kind: 'num',
        placeholder: 'unchanged',
      },
      {
        key: 'maxOverallLossPct',
        label: 'Overall loss limit %',
        kind: 'num',
        placeholder: 'unchanged',
      },
      { key: 'trailing', label: 'Trailing', kind: 'bool', placeholder: 'unchanged' },
      {
        key: 'dailyResetTime',
        label: 'Daily reset (HH:mm)',
        kind: 'text',
        placeholder: 'unchanged',
      },
      { key: 'clockZoneId', label: 'Clock zone', kind: 'text', placeholder: 'unchanged' },
    ],
  },
  SimultaneousSignals: {
    kind: 'SimultaneousSignals',
    label: 'Simultaneous signals',
    description:
      'Decisions moved to the start of their bucket; a score known later stays later (information guard).',
    params: [{ key: 'bucketHours', label: 'Bucket (hours)', kind: 'int', placeholder: '24' }],
  },
};

/** All seven scenarios with the engine's defaults (the account-rule change names the 2 % daily loss limit). */
export function defaultScenarios(): StressScenario[] {
  return STRESS_SCENARIO_KINDS.map((kind) =>
    kind === 'AccountRuleChange' ? { kind, maxDailyLossPct: 2 } : { kind },
  );
}

/** MIRRORS `StressLaboratory.Validate` (same order and words). */
export function stressProblems(scenarios: readonly StressScenario[]): string[] {
  const p: string[] = [];
  if (scenarios.length === 0) p.push('Name at least one scenario.');
  if (scenarios.length > 12) p.push('At most 12 scenarios per run.');
  scenarios.forEach((s, idx) => {
    const i = idx + 1;
    const n = (v: number | null | undefined) => v !== null && v !== undefined;
    if (n(s.episodes) && (s.episodes! < 1 || s.episodes! > 50))
      p.push(`Scenario ${i}: episodes is 1–50.`);
    if (n(s.lossR) && (s.lossR! <= 0 || s.lossR! > 10))
      p.push(`Scenario ${i}: lossR is in (0, 10].`);
    if (n(s.spreadMultiplier) && (s.spreadMultiplier! < 1 || s.spreadMultiplier! > 50))
      p.push(`Scenario ${i}: spreadMultiplier is 1–50.`);
    if (n(s.delayMinutes) && (s.delayMinutes! < 1 || s.delayMinutes! > 1440))
      p.push(`Scenario ${i}: delayMinutes is 1–1440.`);
    if (n(s.delaySlippagePips) && (s.delaySlippagePips! < 0 || s.delaySlippagePips! > 100))
      p.push(`Scenario ${i}: delaySlippagePips is 0–100.`);
    if (n(s.capacityFactor) && (s.capacityFactor! <= 0 || s.capacityFactor! > 1))
      p.push(`Scenario ${i}: capacityFactor is in (0, 1] (a stress only reduces capacity).`);
    if (s.fromUtc && s.toUtc && Date.parse(s.fromUtc) >= Date.parse(s.toUtc))
      p.push(`Scenario ${i}: fromUtc must be before toUtc.`);
    if (
      (n(s.maxDailyLossPct) && (s.maxDailyLossPct! <= 0 || s.maxDailyLossPct! > 100)) ||
      (n(s.maxOverallLossPct) && (s.maxOverallLossPct! <= 0 || s.maxOverallLossPct! > 100))
    )
      p.push(`Scenario ${i}: loss limits are in (0, 100].`);
    if (n(s.bucketHours) && (s.bucketHours! < 1 || s.bucketHours! > 168))
      p.push(`Scenario ${i}: bucketHours is 1–168.`);
    if (
      s.kind === 'AccountRuleChange' &&
      !n(s.maxDailyLossPct) &&
      !n(s.maxOverallLossPct) &&
      (s.trailing === null || s.trailing === undefined) &&
      !s.dailyResetTime &&
      !s.clockZoneId
    )
      p.push(`Scenario ${i}: an account-rule change names at least one rule.`);
  });
  return p;
}

/** Drops unset parameters (the engine applies its defaults to those). */
export function compactScenario(s: StressScenario): StressScenario {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (v !== null && v !== undefined && v !== '') out[k] = v;
  return out as unknown as StressScenario;
}

export function parseStressReport(v: unknown): StressReportPayload | null {
  if (!isObj(v) || !Array.isArray(v['scenarios'])) return null;
  return v as StressReportPayload;
}

export function parseStressProvenance(v: unknown): StressProvenancePayload[] {
  return Array.isArray(v) ? v.filter(isObj).map((x) => x as StressProvenancePayload) : [];
}

export function queuedScenarios(run: PortfolioStressRunDto): StressScenario[] {
  const s = isObj(run.scenarios) ? run.scenarios['scenarios'] : null;
  return Array.isArray(s) ? (s.filter(isObj) as unknown as StressScenario[]) : [];
}

/** Words shown when an older run (before engine 5727b9b3d) carries no stored record. Never a guess in its place. */
export const NOT_RECORDED = 'not recorded for this run';

/**
 * The engine's binding constraint of scenario `index` (0-based, in `result.scenarios` order): `bindingConstraints[]`
 * (ordinal = index + 1, else the same scenario label), else the result's own `scenarios[].binding`; null when the run
 * recorded none. The console never computes one.
 */
export function scenarioBinding(
  run: Pick<PortfolioStressRunDto, 'bindingConstraints'> | null,
  index: number,
  s: StressScenarioResultPayload,
): StressScenarioBinding | null {
  const entries = run?.bindingConstraints ?? null;
  if (entries?.length) {
    const hit =
      entries.find((e) => e.ordinal === index + 1 && (!e.scenario || e.scenario === s.scenario)) ??
      entries.find((e) => e.scenario === s.scenario);
    if (hit?.binding) return hit.binding;
  }
  return s.binding ?? null;
}

/** One alternative's binding constraint inside a scenario's binding (by ordinal), or null. */
export function alternativeBinding(
  b: StressScenarioBinding | null,
  ordinal: number,
): StressAlternativeBinding | null {
  return b?.alternatives?.find((a) => a.ordinal === ordinal) ?? null;
}

/** "7 of 12" with the share, from the engine's own counts and denominator. */
export function ofText(n: number, offered: number, share: number | null | undefined): string {
  const pctText =
    typeof share === 'number' && Number.isFinite(share) ? ` (${(share * 100).toFixed(0)} %)` : '';
  return `${n} of ${offered}${pctText}`;
}

/** The first binding event in one line (what was refused, when, and the capacity it met). */
export function eventText(e: StressBindingEvent | null | undefined): string | null {
  if (!e) return null;
  const parts = [`#${e.seq ?? '—'} ${e.opportunityId}`];
  if (e.memberKey) parts.push(e.memberKey);
  if (e.symbol) parts.push(e.symbol);
  if (e.openPositions !== null && e.maxPositions !== null)
    parts.push(`slots ${e.openPositions} of ${e.maxPositions}`);
  if (e.openRisk !== null && e.openRiskLimit !== null)
    parts.push(`open risk ${e.openRisk} of ${e.openRiskLimit}`);
  if (e.marginUsed !== null && e.marginLimit !== null)
    parts.push(`margin ${e.marginUsed} of ${e.marginLimit}`);
  if (e.holders?.length) parts.push(`held by ${e.holders.join(', ')}`);
  if (e.triggeringRule) parts.push(`rule ${e.triggeringRule}`);
  return parts.join(' · ') + (e.detail ? ` — ${e.detail}` : '');
}

export function ledgerTone(state: string): 'ok' | 'warn' | 'bad' | 'muted' {
  return state === 'Recorded'
    ? 'ok'
    : state === 'Pending'
      ? 'warn'
      : state === 'NotStaged'
        ? 'bad'
        : 'muted';
}

export function verdictTone(v: string | null | undefined): 'ok' | 'warn' | 'bad' | 'muted' {
  return v === 'Untouched'
    ? 'ok'
    : v === 'DevelopmentUsed'
      ? 'warn'
      : v === 'Spent'
        ? 'bad'
        : 'muted';
}

/** The report's note that re-executed members are stressed on their stored stream (the engine's own words), if any. */
export function reExecutionNote(r: StressReportPayload | null): string | null {
  return (
    (r?.notes ?? []).find((n) => n.includes('re-executed') || n.includes('not re-simulated')) ??
    null
  );
}

export function provenanceFor(
  rows: readonly StressProvenancePayload[],
  scenario: StressScenarioResultPayload,
  alt: StressAlternativeResultPayload,
): StatisticDeclarationPayload | null {
  return (
    alt.provenance ??
    rows.find((r) => r.scenario === scenario.scenario && r.label === alt.label)?.provenance ??
    null
  );
}

export function stressStatusTone(s: string): 'ok' | 'warn' | 'bad' | 'info' | 'muted' {
  return s === 'Completed'
    ? 'ok'
    : s === 'Refused' || s === 'Failed'
      ? 'bad'
      : s === 'Running'
        ? 'info'
        : 'warn';
}

export function isStressTerminal(s: string): boolean {
  return s === 'Completed' || s === 'Failed' || s === 'Refused';
}

// ── Dependencies ──

export const GROUP_KIND_LABEL: Record<StrategyGroupKind, string> = {
  RenamedDuplicate: 'Renamed duplicate',
  SharedLineage: 'Shared lineage',
  SharedEconomicRisk: 'Shared economic risk',
  SharedOperational: 'Shared operational dependency',
};

export const GROUP_KIND_HELP: Record<StrategyGroupKind, string> = {
  RenamedDuplicate: 'One strategy under several names: shared lineage AND overlapping decisions.',
  SharedLineage: 'Common ancestry whose decisions differ: related, never merged.',
  SharedEconomicRisk:
    'They lose together for an economic reason (a common exposure before each loss).',
  SharedOperational:
    'Their joint losses coincide with feed outages or execution delays — never called economic risk.',
};

/** Fewer episodes / matched decisions than this keep an explanation provisional (`DependencyOptions.SufficientEpisodes`). */
export const SUFFICIENT_EPISODES = 20;

export interface GroupView {
  key: string;
  kind: string;
  label: string;
  members: string[];
  evidence: DependencyEvidencePayload[];
  splitCondition: string | null;
  thresholds: Record<string, unknown>;
  provisional: boolean;
  episodeCount: number;
  sampleNote: string | null;
  /** Joint-loss episodes (economic / operational groups): every one with its common exposure before the loss. */
  episodes: JointLossEpisodePayload[];
  /** Other sample rows (duplicate matched decisions, lineage edges) as the engine wrote them. */
  sampleRows: Record<string, unknown>[];
  computedAtUtc: string | null;
  windowFromUtc: string | null;
  windowToUtc: string | null;
}

function episodesOf(sample: unknown): {
  episodes: JointLossEpisodePayload[];
  rows: Record<string, unknown>[];
} {
  const rows = Array.isArray(sample) ? sample.filter(isObj) : [];
  const episodes = rows.filter(
    (r) => typeof r['fromDay'] === 'string',
  ) as unknown as JointLossEpisodePayload[];
  return { episodes, rows: rows.filter((r) => typeof r['fromDay'] !== 'string') };
}

/** Stored groups or a fresh report's groups, as one view (unreadable members are dropped, never invented). */
export function groupViews(dto: AccountGroupsDto | null): GroupView[] {
  if (!dto) return [];
  if (dto.report) {
    return dto.report.groups.map((g) => {
      const s = episodesOf(g.sample);
      return {
        key: g.groupKey,
        kind: g.kind,
        label: g.label,
        members: strArr(g.members),
        evidence: Array.isArray(g.evidence)
          ? (g.evidence.filter(isObj) as unknown as DependencyEvidencePayload[])
          : [],
        splitCondition: str(g.splitCondition),
        thresholds: isObj(g.splitThresholds) ? g.splitThresholds : {},
        provisional: !!g.provisional,
        episodeCount: g.episodeCount ?? 0,
        sampleNote: str(g.sampleNote),
        episodes: s.episodes,
        sampleRows: s.rows,
        computedAtUtc: null,
        windowFromUtc: dto.report!.windowFromUtc,
        windowToUtc: dto.report!.windowToUtc,
      };
    });
  }
  return dto.groups.map((g) => {
    const split = isObj(g.splitCondition) ? g.splitCondition : {};
    const sample = isObj(g.sample) ? g.sample : {};
    const s = episodesOf(sample['sample']);
    return {
      key: g.groupKey,
      kind: g.kind,
      label: g.label,
      members: strArr(g.members),
      evidence: Array.isArray(g.evidence)
        ? (g.evidence.filter(isObj) as unknown as DependencyEvidencePayload[])
        : [],
      splitCondition: str(split['condition']),
      thresholds: isObj(split['thresholds'])
        ? (split['thresholds'] as Record<string, unknown>)
        : {},
      provisional: !!g.provisional,
      episodeCount: g.episodeCount ?? 0,
      sampleNote: str(sample['note']),
      episodes: s.episodes,
      sampleRows: s.rows,
      computedAtUtc: g.computedAtUtc,
      windowFromUtc: g.windowFromUtc,
      windowToUtc: g.windowToUtc,
    };
  });
}

/** "long EUR, short USD" from a common-exposure map (+1 long / −1 short). */
export function exposureText(e: Record<string, number> | undefined): string {
  const entries = Object.entries(numRecord(e));
  if (!entries.length) return 'no common currency exposure recorded';
  return entries
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([c, d]) => `${d > 0 ? 'long' : d < 0 ? 'short' : 'flat'} ${c}`)
    .join(', ');
}

export function thresholdText(t: Record<string, unknown>): string {
  return Object.entries(t)
    .map(
      ([k, v]) =>
        `${k} ${typeof v === 'number' && v > 0 && v < 1 ? `${Math.round(v * 100)} %` : String(v)}`,
    )
    .join(' · ');
}

// ── Capacity ──

export const REASON_LABEL: Record<CapacityReserveReason, string> = {
  DeliberateReserve: 'Deliberate reserve',
  InsufficientEvidence: 'Insufficient evidence',
  Liquidity: 'Liquidity',
  ConflictingObjectives: 'Conflicting objectives',
  OperationalFailure: 'Operational failure',
};

export const REASON_HELP: Record<CapacityReserveReason, string> = {
  DeliberateReserve: 'Kept on purpose: a frozen policy’s declared reserve.',
  InsufficientEvidence: 'Members not funded or scaled down until they have enough evidence.',
  Liquidity: 'Sizes the venue cannot take: minimum lot, lot step, spread, partial fills.',
  ConflictingObjectives:
    'Entries refused because constraints conflict: exposure, slots, loss and drawdown budgets.',
  OperationalFailure: 'Entries lost to engine / EA / broker refusals or stale data.',
};

export interface ReserveView {
  id: string;
  reason: string;
  source: string;
  amount: number;
  units: string;
  strategyId: number | null;
  policyId: number | null;
  policyVersion: number | null;
  detail: string | null;
  opportunities: number | null;
  denominator: number | null;
  byReasonKey: Record<string, number>;
  sample: string[];
  revisitEvidence: string;
  expiresAtUtc: string;
  expired: boolean;
}

export interface CapacityView {
  byReason: { reason: CapacityReserveReason; reserves: ReserveView[] }[];
  /** Reasons the console does not know (an engine addition) — listed, never folded into one of the five. */
  otherReasons: ReserveView[];
  /** False = the read carries no stored record of them (a set stored before the analysis header): "not recorded". */
  unclassifiedRecorded: boolean;
  unclassified: UnclassifiedRefusal[];
  /** Refusal keys with their counts (complete even when the list is truncated). */
  unclassifiedByKey: { key: string; count: number }[];
  unclassifiedTotal: number | null;
  unclassifiedTruncated: boolean;
  unresolved: number | null;
  classificationVersion: string | null;
  notes: string[];
  notAScore: string;
}

/** The capacity read split by its five reasons (every reason shown, empty or not); unclassified refusals listed. */
export function capacityView(
  dto: AccountCapacityDto | null,
  now: Date = new Date(),
): CapacityView | null {
  if (!dto) return null;
  const rows: ReserveView[] = dto.report
    ? dto.report.reserves.map((r, i) => ({
        id: `fresh-${i}`,
        reason: r.reason,
        source: r.source,
        amount: r.amount,
        units: dto.report!.units,
        strategyId: r.strategyId,
        policyId: r.policyId,
        policyVersion: r.policyVersion,
        detail: r.detail,
        opportunities: r.opportunities,
        denominator: r.denominator,
        byReasonKey: numRecord(r.byReasonKey),
        sample: strArr(r.sample),
        revisitEvidence: r.revisitEvidence,
        expiresAtUtc: r.expiresAtUtc,
        expired: Date.parse(r.expiresAtUtc) <= now.getTime(),
      }))
    : dto.reserves.map((r) => {
        const e = isObj(r.evidence) ? r.evidence : {};
        return {
          id: String(r.id),
          reason: r.reason,
          source: r.source,
          amount: r.amount,
          units: r.units,
          strategyId: r.strategyId,
          policyId: r.policyId,
          policyVersion: r.policyVersion,
          detail: str(e['detail']),
          opportunities: num(e['opportunities']),
          denominator: num(e['denominator']),
          byReasonKey: numRecord(e['byReasonKey']),
          sample: strArr(e['sample']),
          revisitEvidence: r.revisitEvidence,
          expiresAtUtc: r.expiresAtUtc,
          expired: r.expired,
        };
      });
  const known = new Set<string>(CAPACITY_REASONS);
  // Recorded = the fresh report's list, or a stored read WITH its analysis header (engine 5727b9b3d).
  const recorded = dto.report
    ? Array.isArray(dto.report.unclassified) || Array.isArray(dto.unclassified)
    : !!dto.analysis && Array.isArray(dto.unclassified);
  const byKey = dto.report?.unclassifiedByReasonKey ?? dto.analysis?.unclassifiedByReasonKey ?? {};
  return {
    byReason: CAPACITY_REASONS.map((reason) => ({
      reason,
      reserves: rows.filter((r) => r.reason === reason),
    })),
    otherReasons: rows.filter((r) => !known.has(r.reason)),
    unclassifiedRecorded: recorded,
    unclassified: recorded ? (dto.unclassified ?? dto.report?.unclassified ?? []) : [],
    unclassifiedByKey: Object.entries(numRecord(byKey))
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    unclassifiedTotal: recorded
      ? (dto.unclassifiedOpportunities ??
        dto.analysis?.unclassifiedOpportunities ??
        dto.report?.unclassifiedOpportunities ??
        null)
      : null,
    unclassifiedTruncated: !!(dto.unclassifiedTruncated ?? dto.analysis?.unclassifiedTruncated),
    unresolved:
      dto.report?.unresolvedOpportunities ?? dto.analysis?.unresolvedOpportunities ?? null,
    classificationVersion:
      dto.report?.classificationVersion ?? dto.analysis?.classificationVersion ?? null,
    notes: dto.report?.notes ?? dto.analysis?.notes ?? [],
    notAScore: dto.notAScore || dto.report?.notAScore || '',
  };
}

// ── Diagnose before reallocating ──

export function parseDiagnosis(json: string | null | undefined): DiagnosisReportPayload | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return isObj(v) && Array.isArray(v['findings']) ? (v as DiagnosisReportPayload) : null;
  } catch {
    return null;
  }
}

/** The alternatives the decision rule turned into DiagnoseFirst, with the engine's reason(s). */
export function diagnoseFirst(d: ComparisonDecisionPayload | null): AlternativeJudgementPayload[] {
  return (d?.alternatives ?? []).filter((a) => a.verdict === 'DiagnoseFirst');
}

// ── Reproduction ──

export function digestShort(d: string | null | undefined): string {
  return d ? d.slice(0, 12) : '—';
}

// ── PI-3 stress re-simulation and roadmap P2 fill origin on stress runs (engine feat/pi-p2) ──

export const SIMULATION_MODE_TEXT: Record<string, string> = {
  ReSimulated: 're-simulated under the stress on the comparison\u2019s replay engine',
  StoredStream: 'replayed on the stored opportunity stream (fallback)',
  Mixed: 'some scenarios re-simulated, the others on the stored stream',
};

export const SIMULATION_MODE_TONE: Record<string, 'ok' | 'warn' | 'info' | 'muted'> = {
  ReSimulated: 'ok',
  StoredStream: 'warn',
  Mixed: 'info',
};

export function simulationModeText(mode: string | null | undefined): string {
  if (!mode) return 'not recorded (the run predates re-simulation or has not completed)';
  return SIMULATION_MODE_TEXT[mode] ?? mode;
}

/**
 * A scenario's simulation record: the scenario row's own `simulation`, else the run's detail `simulation[]` by index (the
 * engine's ordinal is the scenario's position), else the report's `simulation.scenarios`. Null when none is recorded.
 */
export function scenarioSimulation(
  run: Pick<PortfolioStressRunDto, 'simulation'> | null | undefined,
  report: StressReportPayload | null | undefined,
  scenario: StressScenarioResultPayload,
  index: number,
): StressScenarioSimulationPayload | null {
  if (scenario.simulation) return scenario.simulation;
  const lists = [run?.simulation ?? [], report?.simulation?.scenarios ?? []];
  for (const list of lists) {
    const hit =
      list.find((x) => x.scenario === scenario.scenario && x.kind === scenario.kind) ??
      list.find((x) => x.ordinal === index) ??
      null;
    if (hit) return hit;
  }
  return null;
}

/** "0 recorded · 12 hypothetical" for a stressed row (every stressed fill is hypothetical); null when not labelled. */
export function stressFillsText(a: StressAlternativeResultPayload): string | null {
  if (a.recordedFills === undefined && a.hypotheticalFills === undefined) return null;
  return `${a.recordedFills ?? 0} recorded · ${a.hypotheticalFills ?? 0} hypothetical`;
}

/**
 * A scenario's mode as one of the three the engine produces (feat/ri 16180fd31): `ReSimulated` → re-simulated, `StoredStream` →
 * stored-stream fallback, `NoBarSource` → no bar source (its own enum value now; the reason text is not matched). The engine's
 * reason is shown beside it, verbatim.
 */
export type ScenarioModeLabel = 're-simulated' | 'stored-stream fallback' | 'no bar source';

export function scenarioModeLabel(
  sim: Pick<StressScenarioSimulationPayload, 'mode'>,
): ScenarioModeLabel {
  if (sim.mode === 'ReSimulated') return 're-simulated';
  if (sim.mode === 'NoBarSource') return 'no bar source';
  return 'stored-stream fallback';
}

export const SCENARIO_MODE_TONE: Record<ScenarioModeLabel, 'ok' | 'warn' | 'bad'> = {
  're-simulated': 'ok',
  'stored-stream fallback': 'warn',
  'no bar source': 'bad',
};

/** Which capacity bound, for a `Capacity:*` binding key (PI-3: slots, open risk, margin); null for any other key. */
export function capacityBound(key: string | null | undefined): string | null {
  switch (key) {
    case 'Capacity:MaxConcurrentPositions':
      return 'position slots';
    case 'Capacity:MaxOpenRisk':
      return 'open risk';
    case 'Capacity:Margin':
      return 'margin use';
    default:
      return key && key.startsWith('Capacity:') ? key.slice('Capacity:'.length) : null;
  }
}

// ── Research kit v2 (PI author pages): state chips and the stress-run answer ──

/** A local tone ('muted' included) as a kit tone. */
export function kitTone(t: string): 'ok' | 'warn' | 'bad' | 'info' | 'neutral' {
  return t === 'ok' || t === 'warn' || t === 'bad' || t === 'info' ? t : 'neutral';
}

/** A policy status as a kit state chip (tone from `statusTone`, the label the engine's enum name, spaced). */
export function policyStatusState(status: string): {
  tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
  label: string;
} {
  return { tone: kitTone(statusTone(status)), label: status || 'Unknown' };
}

/** A stress run status as a kit state chip. */
export function stressStatusState(status: string): {
  tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral';
  label: string;
} {
  return { tone: kitTone(stressStatusTone(status)), label: status || 'Unknown' };
}

/** One cell of the stress-run answer: a scenario × an alternative (Keep is the reference row, never a cell). */
export interface StressMatrixCell {
  ordinal: number;
  label: string;
  /** Stressed net minus Keep's stressed net (the engine's `versusKeep`); null = not recorded. */
  versusKeep: number | null;
  /** The engine's verdict for this alternative under the stress; null = not recorded. */
  beatsKeepStressed: boolean | null;
  beatsKeepUnstressed: boolean | null;
  stressedNet: number | null;
  stressedDrawdownPct: number | null;
}

export interface StressMatrixRow {
  kind: string;
  cells: StressMatrixCell[];
  /** Any alternative still beats Keep under this stress (the engine's flags; null when no row says). */
  anyBeatsKeep: boolean | null;
}

/** Keep is the reference row: the engine marks it by role / label, and it carries no comparison against itself. */
const isKeep = (a: StressAlternativeResultPayload) => {
  const role = (a.role ?? '').toLowerCase();
  if (role === 'keep' || role === 'incumbent' || a.label === 'Keep') return true;
  return a.versusKeep == null && a.beatsKeepStressed == null && a.beatsKeepUnstressed == null;
};

/**
 * The answer of a stress run (PI brief A7): per scenario, every non-Keep alternative's stressed result against Keep, read
 * from the engine's own `versusKeep` / `beatsKeepStressed` — nothing derived. A scenario without results is left out.
 */
export function stressMatrix(report: StressReportPayload | null): StressMatrixRow[] {
  return (report?.scenarios ?? [])
    .filter((s) => (s.alternatives ?? []).length > 0)
    .map((s) => {
      const cells = (s.alternatives ?? [])
        .filter((a) => !isKeep(a))
        .map((a) => ({
          ordinal: a.ordinal,
          label: a.label,
          versusKeep: num(a.versusKeep),
          beatsKeepStressed: typeof a.beatsKeepStressed === 'boolean' ? a.beatsKeepStressed : null,
          beatsKeepUnstressed:
            typeof a.beatsKeepUnstressed === 'boolean' ? a.beatsKeepUnstressed : null,
          stressedNet: num(a.stressedNet),
          stressedDrawdownPct: num(a.stressedDrawdownPct),
        }));
      const flags = cells.map((c) => c.beatsKeepStressed).filter((b): b is boolean => b !== null);
      return {
        kind: String(s.kind),
        cells,
        anyBeatsKeep: flags.length ? flags.some(Boolean) : null,
      };
    });
}

/** The figures of the stress-run KPI strip, from the matrix the engine sent (null = nothing recorded). */
export function stressSummary(rows: readonly StressMatrixRow[]): {
  scenarios: number;
  beating: number;
  assessed: number;
  worstVersusKeep: number | null;
  worstDrawdownPct: number | null;
  rankFlips: number;
} {
  let worst: number | null = null;
  let dd: number | null = null;
  let flips = 0;
  for (const r of rows)
    for (const c of r.cells) {
      if (c.versusKeep !== null && (worst === null || c.versusKeep < worst)) worst = c.versusKeep;
      if (c.stressedDrawdownPct !== null && (dd === null || c.stressedDrawdownPct > dd))
        dd = c.stressedDrawdownPct;
      if (
        c.beatsKeepStressed !== null &&
        c.beatsKeepUnstressed !== null &&
        c.beatsKeepStressed !== c.beatsKeepUnstressed
      )
        flips++;
    }
  const assessed = rows.filter((r) => r.anyBeatsKeep !== null);
  return {
    scenarios: rows.length,
    beating: assessed.filter((r) => r.anyBeatsKeep).length,
    assessed: assessed.length,
    worstVersusKeep: worst,
    worstDrawdownPct: dd,
    rankFlips: flips,
  };
}

/**
 * A principal the engine writes as `kind:id` ("Person:1", "user:12", "service:pi-worker") in words for a reader: "person #12",
 * "service pi-worker". Anything else is shown as sent. The raw value stays in the tooltip.
 */
/**
 * A revision's author (contract §11): the engine's `authorDisplayName` (a member of this organisation — never an e-mail),
 * with the kind beside it for a service / account / system actor; without a display name (an older engine, or not a
 * person of this organisation) the raw `author` read through `principalText`.
 */
export function revisionAuthorText(r: {
  author: string | null | undefined;
  authorDisplayName?: string | null;
  authorKind?: string | null;
}): string {
  const name = r.authorDisplayName?.trim();
  if (name) {
    const k = r.authorKind && r.authorKind !== 'person' ? ` (${r.authorKind})` : '';
    return `${name}${k}`;
  }
  return principalText(r.author);
}

export function principalText(p: string | null | undefined): string {
  if (!p) return 'unknown';
  const m = /^([a-z]+):(.+)$/i.exec(p.trim());
  if (!m) return p;
  const kind = m[1].toLowerCase();
  if (kind === 'user' || kind === 'person')
    return /^\d+$/.test(m[2]) ? `person #${m[2]}` : `person ${m[2]}`;
  if (kind === 'service' || kind === 'worker' || kind === 'system') return `${kind} ${m[2]}`;
  return p;
}
