/**
 * "Prepared request": a file somebody else prepared, checked and sent UNCHANGED (page `pages/sd-prepared`). Pure rules:
 * reading the bytes, which of the four kinds a file is, the fields each kind may hold (at every depth: the engine
 * ignores an unknown field silently, so a typing error would pass unseen), the summary in plain words, what keeps the
 * button off, and what an answer means. The engine judges everything again.
 */
import { sha256HexOfBytes } from '@features/scripting/shared/sha256';

// ── reading the file ──

export type PreparedKind = 'design' | 'grant' | 'commission' | 'policy';
export type Json = null | boolean | number | string | Json[] | JsonObject;
export interface JsonObject {
  [name: string]: Json;
}

export interface PreparedFile {
  kind: PreparedKind;
  /** The file's text. Sent as it is: its UTF-8 bytes are the file's bytes. */
  text: string;
  body: JsonObject;
}

/** What loading a file gives: its check code (the SHA-256 of the BYTES) always, and either the request or the reason it is refused. */
export interface LoadedFile {
  name: string;
  size: number;
  hash: string;
  text: string | null;
  request: PreparedFile | null;
  refusal: string | null;
}

export const MAX_FILE_BYTES = 256 * 1024;
export const AUTHORSHIP = 'Drafted by AI agents, reviewed by a second agent, adopted by the owner';
/** The engine keeps no more of a title than this. */
export const MAX_TITLE = 300;
/** The engine keeps no longer reason than this. */
export const MAX_REASON = 1000;
export const FILL_PATH = 'h1-only';
/** The only level at which AI research may be switched on here: agents read, and start nothing on their own. */
export const LOWEST_LEVEL = 'L0';
const TELL = 'Tell the person who gave you this file.';

export const REFUSE = {
  size: 'This file is larger than 256 KB. It cannot be a prepared request.',
  unreadable: 'This file could not be opened. Choose it again.',
  unsafe: 'This file cannot be read safely.',
  kind: 'This page does not know this kind of request.',
  unknown: (path: string) => `This file has a field this page does not know: ${path}.`,
  missing: (path: string) => `This file lacks: ${path}.`,
  wrong: (path: string) => `This file has a value this page cannot read: ${path}.`,
  author: 'This design does not say who drafted it.',
  title: `The title of this design is longer than ${MAX_TITLE} characters.`,
  noGrant: 'This request names no one-time permission.',
  fillPath: 'This request does not say how trades are to be filled (h1-only).',
  space: (path: string) =>
    `The search limits in this file are not the ones that were tested: ${path}.`,
  otherCampaign: 'This page does not start such a campaign.',
  expired: 'This permission would already have expired.',
  reason: `The reason is empty or longer than ${MAX_REASON} characters.`,
  noRegister: 'Your sign-in may not record a design. Ask for that right first.',
  noMandate: 'Your sign-in may not change the research settings. Ask for that right first.',
} as const;

/** The bytes as text, or null: strict UTF-8, no byte-order mark (it would be lost or doubled on the way). */
export function decodeStrict(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Whether an object names a field twice. `text` is valid JSON, so a string followed by a colon is a name. Capitals do
 * not count: the engine matches names without them, and `JSON.parse` would keep the last one silently.
 */
export function hasRepeatedName(text: string): boolean {
  const open: Set<string>[] = [];
  const token = /"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?|[{}]/g;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    if (m[0] === '{') open.push(new Set());
    else if (m[0] === '}') open.pop();
    else if (m[1] !== undefined) {
      const name = String(JSON.parse(m[0].slice(0, m[0].length - m[1].length))).toLowerCase();
      const names = open[open.length - 1];
      if (names.has(name)) return true;
      names.add(name);
    }
  }
  return false;
}

export function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ── the fields each kind may hold ──

type Leaf = 'empty' | 'text' | 'id' | 'whole' | 'number' | 'flag' | 'time' | 'limit';
type Shape =
  | { leaf: Leaf; optional?: boolean }
  | { list: Shape; optional?: boolean }
  | { fields: Record<string, Shape>; anyCase?: boolean; optional?: boolean };

const leaf = (l: Leaf): Shape => ({ leaf: l });
const empty = leaf('empty');
const text = leaf('text');
const id = leaf('id');
const whole = leaf('whole');
const number = leaf('number');
const time = leaf('time');
const list = (of: Shape): Shape => ({ list: of });
const obj = (fields: Record<string, Shape>): Shape => ({ fields });
const maybe = (s: Shape): Shape => ({ ...s, optional: true });
const all = (names: readonly string[], s: Shape): Record<string, Shape> =>
  Object.fromEntries(names.map((n) => [n, s]));

const available = obj({ available: leaf('flag'), note: text });

const DESIGN = obj({
  questionId: id,
  design: obj({
    title: text,
    mechanism: text,
    decision: obj({ action: text, currentDefault: text }),
    precedent: obj({
      key: maybe(text),
      descriptorId: maybe(id),
      smallestMaterialDifference: maybe(text),
      noPrecedentReason: maybe(text),
    }),
    rivals: list(obj({ explanation: text, predictionIfMechanismAbsent: text })),
    discriminating: obj({
      observation: text,
      falsifier: text,
      mechanismPrediction: text,
      cheapestControl: text,
    }),
    feasibility: obj({
      ...all(['pointInTime', 'data', 'controls', 'executionModel', 'effectiveSample'], available),
      independentUnits: maybe(whole),
      requires: maybe(list(text)),
      eligibleData: maybe(text),
    }),
    cost: obj({
      computeSeconds: number,
      llmTokens: whole,
      exposureBuckets: whole,
      cheaperFirst: text,
    }),
    rule: obj({
      primaryComparison: text,
      usefulEffect: text,
      uncertaintyMethod: text,
      searchAllowance: text,
      stoppingRule: text,
      outcomes: list(obj({ if: text, action: text })),
    }),
    scope: obj({ symbol: text, timeframe: text, fromUtc: time, toUtc: time }),
  }),
});

export const VERSION_NAMES = [
  'selection',
  'trialCount',
  'development',
  'metrics',
  'confirm',
  'challenge',
  'regimeLabels',
  'fillPath',
  'budget',
  'stop',
  'shortlist',
  'sampler',
  'score',
  'firstTry',
  'baseline',
  'entries',
  'evidence',
  'evaluation',
  'catalogue',
  'template',
] as const;

const GRANT = obj({
  mandateId: id,
  expiresAtUtc: time,
  forCampaignId: maybe(id),
  evidenceCommit: text,
  engineCommit: text,
  versions: obj(all(VERSION_NAMES, text)),
  evidence: obj({
    nullSets: obj({
      reference: text,
      campaigns: whole,
      judged: whole,
      admitted: whole,
      maxAdmitted: whole,
    }),
    recall: obj({ reference: text, planted: whole, found: whole, floor: whole }),
    cases: obj({ reference: text, mustPass: whole, passed: whole, mustFail: whole, failed: whole }),
  }),
});

const BLOCK_KINDS = [
  'Context',
  'Setup',
  'Trigger',
  'Order',
  'Invalidation',
  'Exit',
  'TimeLimit',
  'FeatureOrModel',
  'Sizing',
] as const;

const COMMISSION = obj({
  startingPoint: text,
  questionId: id,
  designRecordId: id,
  mandateId: id,
  // Optional here only because each has its own words when it is absent (`commissionRefusal`).
  confirmationGrantId: maybe(id),
  fillPath: maybe(text),
  designSpace: obj({
    schema: text,
    symbol: text,
    chartTimeframe: text,
    extraTimeframes: maybe(list(text)),
    side: text,
    // There, and null: the engine's check code of the space, which starts the search, counts these three.
    template: empty,
    parentStrategyId: empty,
    parentDesignId: empty,
    locks: maybe(
      list(
        obj({
          blockId: text,
          kind: maybe(text),
          parameterIds: maybe(list(text)),
          reason: maybe(text),
        }),
      ),
    ),
    // The engine reads these names without their capitals, and so does the page.
    allowed: { fields: all(BLOCK_KINDS, maybe(list(text))), anyCase: true },
    methods: list(text),
    caps: obj({
      ...all(
        ['maxAttempts', 'maxPerFamily', 'maxFamilies', 'maxChallenges', 'maxFinalists'],
        whole,
      ),
      ...all(['maxComputeSeconds', 'maxElapsedHours', 'controlShare', 'unrelatedShare'], number),
    }),
    folds: obj({ scheme: text, count: whole, embargoPct: number }),
    seedSchedule: obj({ algorithm: text, root: text }),
    evaluationProtocol: maybe(text),
    catalogue: maybe(text),
    barSource: maybe(text),
  }),
  selectionRule: obj({
    schema: text,
    constraints: list(obj({ key: text, op: text, value: leaf('limit') })),
    objectives: list(text),
    shortlist: obj({ method: text, maxEntries: whole }),
    finalist: obj({ order: list(text), tieBreak: text }),
  }),
});

/** The switch and nothing else: every other setting the engine would accept here is an unknown field. */
const POLICY = obj({ enabled: leaf('flag'), expectedVersion: whole, reason: text });

const SHAPES: Record<PreparedKind, Shape> = {
  design: DESIGN,
  grant: GRANT,
  commission: COMMISSION,
  policy: POLICY,
};

const leafOk: Record<Leaf, (v: Json) => boolean> = {
  empty: (v) => v === null,
  text: (v) => typeof v === 'string',
  id: (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0,
  whole: (v) => typeof v === 'number' && Number.isSafeInteger(v),
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  flag: (v) => typeof v === 'boolean',
  time: (v) => typeof v === 'string' && utcMs(v) !== null,
  limit: (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)),
};

interface Problems {
  unknown: string[];
  missing: string[];
  wrong: string[];
}

function inspect(v: Json, s: Shape, path: string, out: Problems): void {
  if ('leaf' in s) {
    if (!leafOk[s.leaf](v)) out.wrong.push(path);
    return;
  }
  if ('list' in s) {
    if (!Array.isArray(v)) out.wrong.push(path);
    else v.forEach((x, i) => inspect(x, s.list, `${path}[${i}]`, out));
    return;
  }
  if (!isObject(v)) {
    out.wrong.push(path || 'the file');
    return;
  }
  const at = (name: string) => (path ? `${path}.${name}` : name);
  const known = Object.keys(s.fields);
  for (const name of Object.keys(v)) {
    const match = s.anyCase
      ? known.find((k) => k.toLowerCase() === name.toLowerCase())
      : known.find((k) => k === name);
    if (match === undefined) out.unknown.push(at(name));
    else inspect(v[name], s.fields[match], at(name), out);
  }
  for (const name of known)
    if (!s.fields[name].optional && !Object.hasOwn(v, name)) out.missing.push(at(name));
}

const EMPTY_IN_SPACE = ['template', 'parentStrategyId', 'parentDesignId'].map(
  (n) => `designSpace.${n}`,
);

/** The first field problem of a request, unknown fields first (a misspelt field is both unknown and missing). */
export function fieldRefusal(kind: PreparedKind, body: JsonObject): string | null {
  const p: Problems = { unknown: [], missing: [], wrong: [] };
  inspect(body, SHAPES[kind], '', p);
  if (p.unknown.length) return REFUSE.unknown(p.unknown[0]);
  const space = [...p.missing, ...p.wrong].find((path) => EMPTY_IN_SPACE.includes(path));
  if (space) return REFUSE.space(space);
  if (p.missing.length) return REFUSE.missing(p.missing[0]);
  if (p.wrong.length) return REFUSE.wrong(p.wrong[0]);
  return null;
}

/** Names only one kind has. A file with names of two kinds, or of none, is refused. */
const MARKS: Record<PreparedKind, readonly string[]> = {
  design: ['design'],
  grant: ['evidence', 'versions', 'expiresAtUtc', 'evidenceCommit', 'engineCommit'],
  commission: ['designSpace', 'selectionRule', 'startingPoint', 'designRecordId'],
  policy: ['enabled', 'expectedVersion'],
};

export function kindOf(body: JsonObject): PreparedKind | null {
  const kinds = (Object.keys(MARKS) as PreparedKind[]).filter((k) =>
    MARKS[k].some((n) => Object.hasOwn(body, n)),
  );
  return kinds.length === 1 ? kinds[0] : null;
}

function requestRefusal(kind: PreparedKind, body: JsonObject, now: number): string | null {
  if (kind === 'commission') {
    const space = body['designSpace'];
    if (
      Object.hasOwn(body, 'parentStrategyId') ||
      (isObject(space) &&
        ((space['parentStrategyId'] ?? null) !== null ||
          (space['parentDesignId'] ?? null) !== null))
    )
      return REFUSE.otherCampaign;
  }
  const fields = fieldRefusal(kind, body);
  // A grant number or fill path that is there but null says the same as none: its own words, below.
  const own = kind === 'commission' ? commissionRefusal(body) : null;
  const empty = body['confirmationGrantId'] === null || body['fillPath'] === null;
  if (fields && !(own && empty)) return fields;
  if (own) return own;
  if (kind === 'design') {
    const title = String((body['design'] as JsonObject)['title']);
    if (title.length > MAX_TITLE) return REFUSE.title;
    return title.includes(AUTHORSHIP) ? null : REFUSE.author;
  }
  if (kind === 'grant') {
    if ((body['versions'] as JsonObject)['fillPath'] !== FILL_PATH) return REFUSE.fillPath;
    if ((utcMs(String(body['expiresAtUtc'])) ?? 0) <= now) return REFUSE.expired;
  }
  if (kind === 'policy') {
    const reason = String(body['reason']);
    if (!reason.trim() || reason.length > MAX_REASON) return REFUSE.reason;
  }
  return null;
}

function commissionRefusal(body: JsonObject): string | null {
  if (body['confirmationGrantId'] === undefined || body['confirmationGrantId'] === null)
    return REFUSE.noGrant;
  if (body['fillPath'] !== FILL_PATH) return REFUSE.fillPath;
  if (body['startingPoint'] !== 'Discover' && body['startingPoint'] !== 'Template')
    return REFUSE.otherCampaign;
  return null;
}

/** One JSON object that names no field twice, or null. */
function safeObject(source: string): JsonObject | null {
  try {
    const v = JSON.parse(source) as Json;
    return isObject(v) && !hasRepeatedName(source) ? v : null;
  } catch {
    return null;
  }
}

/** Reads a chosen file. Nothing is sent, kept or logged. */
export function loadPrepared(name: string, bytes: Uint8Array, now: number): LoadedFile {
  const base = { name, size: bytes.length, hash: sha256HexOfBytes(bytes) };
  const refuse = (refusal: string, readable: string | null = null): LoadedFile => ({
    ...base,
    text: readable,
    request: null,
    refusal,
  });
  if (bytes.length > MAX_FILE_BYTES) return refuse(REFUSE.size);
  const decoded = decodeStrict(bytes);
  if (decoded === null) return refuse(REFUSE.unsafe);
  const body = safeObject(decoded);
  if (!body) return refuse(REFUSE.unsafe, decoded);
  const kind = kindOf(body);
  if (!kind) return refuse(REFUSE.kind, decoded);
  const refusal = requestRefusal(kind, body, now);
  if (refusal) return refuse(refusal, decoded);
  return { ...base, text: decoded, request: { kind, text: decoded, body }, refusal: null };
}

/** The check code in groups of four that are easy to compare. */
export function hashGroups(hash: string): string[] {
  return hash.match(/.{1,4}/g) ?? [];
}

// ── plain words ──

/** An engine time in ms; a time without a zone is UTC, as the engine reads it. Null = not a time. */
export function utcMs(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(iso))
    return null;
  const zoned = !iso.includes('T') || /(Z|[+-]\d{2}:\d{2})$/.test(iso);
  const ms = Date.parse(zoned ? iso : `${iso}Z`);
  return Number.isNaN(ms) ? null : ms;
}

const stamp = (ms: number, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(timeZone ? { timeZone } : {}),
  }).format(ms);

export const utcText = (ms: number) => `${stamp(ms, 'UTC')} UTC`;
export const localText = (ms: number) => `${stamp(ms)} your time`;
const isoText = (iso: string | null | undefined) => {
  const ms = iso ? utcMs(iso) : null;
  return ms === null ? 'not given' : utcText(ms);
};

/** 93 784 s → "1 day 2 hours 3 minutes 4 seconds"; `parts` keeps only the largest ones. */
export function lengthText(seconds: number, parts = 4): string {
  const out: string[] = [];
  let left = Math.max(0, seconds);
  for (const [unit, size] of [
    ['day', 86_400],
    ['hour', 3600],
    ['minute', 60],
  ] as const) {
    const n = Math.floor(left / size);
    left -= n * size;
    if (n) out.push(`${n} ${unit}${n === 1 ? '' : 's'}`);
  }
  const rest = tidy(left);
  if (rest || !out.length) out.push(`${rest} second${rest === 1 ? '' : 's'}`);
  return out.slice(0, parts).join(' ');
}

const tidy = (n: number) => Number(n.toPrecision(12));
const percent = (share: number) => `${tidy(share * 100)} %`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const BARS: Record<string, string> = {
  M1: '1-minute',
  M5: '5-minute',
  M15: '15-minute',
  H1: '1-hour',
  H4: '4-hour',
  D1: '1-day',
};
const barsText = (tf: string) => (Object.hasOwn(BARS, tf) ? `${BARS[tf]} bars` : `${tf} bars`);

const say = (words: Record<string, string>, state: string) =>
  Object.hasOwn(words, state) ? words[state] : `"${state}" (this page has no words for this state)`;

const GRANT_STATES: Record<string, string> = {
  Issued: 'open, not used yet',
  Held: 'held by a campaign',
  Consumed: 'already used',
  Revoked: 'withdrawn',
  Expired: 'expired',
  Suspended: 'stopped by the engine',
};
const MANDATE_STATES: Record<string, string> = {
  Active: 'active',
  Paused: 'paused',
  Exhausted: 'its budget is used up',
  Expired: 'expired',
  Revoked: 'withdrawn',
};
const QUESTION_STATES: Record<string, string> = {
  Open: 'open',
  Investigating: 'open, being worked on',
  AwaitingEvidence: 'open, waiting for evidence',
  Closed: 'closed',
};
const DESIGN_STATES: Record<string, string> = {
  Frozen: 'complete and fixed',
  ClosedSameAction: 'closed, because every result would lead to the same action',
  ClosedInfeasible: 'closed, because the test cannot be done',
  Waiting: 'waiting for something that is missing',
  Superseded: 'replaced by a newer design',
  Executed: 'already carried out',
};
export const grantState = (s: string) => say(GRANT_STATES, s);
export const designState = (s: string) => say(DESIGN_STATES, s);

const LIMIT_WORDS: Record<string, string> = {
  '>=': 'at least',
  '<=': 'at most',
  '>': 'more than',
  '<': 'less than',
  '==': 'exactly',
  '!=': 'anything but',
};
const MEASURES: Record<string, string> = {
  minTrades: 'number of trades',
  trades: 'number of trades',
  maxDrawdownPct: 'largest fall from a peak, in percent',
  drawdownPct: 'largest fall from a peak, in percent',
  walkForwardWindows: 'number of test periods one after another',
};
const CHECKS: Record<string, string> = {
  costMarginPass: 'must still earn when trading costs more',
  screeningGatesPass: 'must pass the first checks',
};
const GOALS: Record<string, string> = {
  netReturnAfterCosts: 'return after costs',
  drawdown: 'fall from a peak',
  turnover: 'amount of trading',
  stability: 'steadiness of the results',
  simplicity: 'simplicity of the rules',
  portfolioContribution: 'use for the whole portfolio',
};
const goalName = (name: string) => (Object.hasOwn(GOALS, name) ? GOALS[name] : `"${name}"`);

function conditionText(c: JsonObject): string {
  const key = String(c['key']);
  const op = String(c['op']);
  const value = c['value'];
  if (Object.hasOwn(CHECKS, key) && op === '==' && (value === true || value === 1))
    return CHECKS[key];
  if (Object.hasOwn(MEASURES, key) && Object.hasOwn(LIMIT_WORDS, op) && typeof value === 'number')
    return `${MEASURES[key]}: ${LIMIT_WORDS[op]} ${value}`;
  return `a condition this page has no words for: ${key} ${op} ${String(value)}`;
}

function goalText(goal: string): string {
  const [name, way = 'max'] = goal.split(':', 2).map((s) => s.trim());
  return `${goalName(name)}: ${way === 'min' ? 'as low as possible' : 'as high as possible'}`;
}

// ── what the page reads from the engine ──

export type Read<T> =
  | { ok: true; data: T }
  /** `noRoute`: a 404 without the engine's envelope — this engine does not have the address. */
  | { ok: false; why: string | null; noRoute: boolean };

export interface NamedState {
  title: string;
  status: string;
}
export interface MandateFacts extends NamedState {
  expiresAtUtc: string;
}
/** `SdConfirmationGrantDto`, the members the page uses. */
export interface ConfirmationGrant {
  grantId: number;
  mandateId: number;
  status: string;
  expiresAtUtc: string;
  issuedAtUtc: string;
  forCampaignId: number | null;
  heldCampaignId: number | null;
  /** A campaign the person may not see holds it or waits for it. */
  campaignWithheld: boolean;
}
export interface DesignRow extends NamedState {
  id: number;
  questionId: number | null;
  createdAtUtc: string;
}
export interface DesignFacts {
  summary: DesignRow;
  symbol: string | null;
  timeframe: string | null;
  windowFromUtc: string | null;
  windowToUtc: string | null;
}
/** A list, and whether every row was read. */
export interface Rows<T> {
  rows: T[];
  complete: boolean;
}

/** The research settings (`ResearchPolicyDto`) as sent: every member is kept, for the comparison afterwards. */
export type PolicyFacts = Record<string, unknown>;

export interface Facts {
  question?: Read<NamedState>;
  mandate?: Read<MandateFacts>;
  design?: Read<DesignFacts>;
  grant?: Read<ConfirmationGrant>;
  /** Newest first. */
  grants?: Read<Rows<ConfirmationGrant>>;
  designs?: Read<Rows<DesignRow>>;
  paused?: Read<boolean>;
  policy?: Read<PolicyFacts>;
}

const FACT_NAMES: Record<keyof Facts, string> = {
  question: 'the question',
  mandate: 'the work order',
  design: 'the design record',
  grant: 'the permission',
  grants: 'the list of permissions',
  designs: 'the list of design records',
  paused: 'whether discovery is paused',
  policy: 'the research settings',
};

export const NO_GRANTS = 'This engine cannot give one-time permissions yet.';
export const PAUSED = 'Discovery is paused. The pause is lifted as the last step.';

export function grantsUnknown(facts: Facts | null): boolean {
  return [facts?.grant, facts?.grants].some((r) => !!r && !r.ok && r.noRoute);
}

export const hasEnded = (iso: string, now: number) => (utcMs(iso) ?? 0) <= now;
/** Open = the engine still counts it: issued or held, and its time is not over. */
export const isOpenGrant = (g: ConfirmationGrant, now: number) =>
  (g.status === 'Issued' || g.status === 'Held') && !hasEnded(g.expiresAtUtc, now);

/** Everything that keeps the button off for this request. Empty = the engine may be asked. */
export function blocks(req: PreparedFile, facts: Facts, now: number): string[] {
  const out: string[] = [];
  for (const key of Object.keys(facts) as (keyof Facts)[]) {
    const r = facts[key];
    if (r && !r.ok)
      out.push(`Could not read ${FACT_NAMES[key]}.${r.why ? ` The engine says: ${r.why}` : ''}`);
  }
  const b = req.body;
  if (req.kind === 'design') {
    if (facts.question?.ok && facts.question.data.status === 'Closed')
      out.push(`Question ${b['questionId']} is closed.`);
    if (facts.designs?.ok) {
      const title = (b['design'] as JsonObject)['title'];
      const same = facts.designs.data.rows.find((d) => d.title === title);
      const first = facts.designs.data.rows[0];
      if (same) out.push(`A design with this title is already recorded: design ${same.id}.`);
      else if (first) out.push(`Design ${first.id} for this question is already recorded.`);
      else if (!facts.designs.data.complete) out.push('The list could not be read in full.');
    }
  }
  if (req.kind === 'grant') {
    if (hasEnded(String(b['expiresAtUtc']), now)) out.push(REFUSE.expired);
    if (facts.grants?.ok) {
      const open = facts.grants.data.rows.find((g) => isOpenGrant(g, now));
      if (open) out.push(`Permission ${open.grantId} for this work order is already open.`);
      else if (!facts.grants.data.complete) out.push('The list could not be read in full.');
    }
  }
  if (req.kind === 'commission') {
    if (facts.grant?.ok) out.push(...grantBlocks(facts.grant.data, b, now));
    if (facts.paused?.ok && facts.paused.data) out.push(PAUSED);
  }
  if (req.kind === 'policy' && facts.policy?.ok) out.push(...policyBlocks(facts.policy.data, b));
  return out;
}

function grantBlocks(g: ConfirmationGrant, b: JsonObject, now: number): string[] {
  const out: string[] = [];
  if (g.heldCampaignId !== null)
    out.push(`Campaign ${g.heldCampaignId} already holds permission ${g.grantId}.`);
  else if (g.status !== 'Issued')
    out.push(`Permission ${g.grantId} cannot be used: ${grantState(g.status)}.`);
  if (g.status === 'Issued' && hasEnded(g.expiresAtUtc, now))
    out.push(`Permission ${g.grantId} has expired.`);
  if (g.mandateId !== b['mandateId'])
    out.push(
      `Permission ${g.grantId} is for work order ${g.mandateId}, not for work order ${b['mandateId']}.`,
    );
  if (g.forCampaignId !== null)
    out.push(`Permission ${g.grantId} is only for campaign ${g.forCampaignId}, which waits.`);
  else if (g.campaignWithheld && g.heldCampaignId === null)
    out.push(`Permission ${g.grantId} belongs to a campaign you may not see.`);
  return out;
}

const onOff = (v: unknown) => (v === true ? 'on' : 'off');
/**
 * The level in force: the lower of the organisation's own and the platform's (`effective`), or null. Only a second check:
 * `effective` holds the settings of the process that answers, which need not be the one the agents run in.
 */
const levelOf = (p: PolicyFacts): string | null => {
  const v = part(p['effective'], 'maxLevel');
  return typeof v === 'string' ? v : typeof v === 'number' ? `L${v}` : null;
};
const readable = (p: PolicyFacts) =>
  typeof p['enabled'] === 'boolean' && typeof p['version'] === 'number';

function policyBlocks(p: PolicyFacts, b: JsonObject): string[] {
  if (!readable(p)) return ['The research settings could not be read in full.'];
  const out: string[] = [];
  if (p['enabled'] === b['enabled']) out.push(`AI research is already ${onOff(p['enabled'])}.`);
  if (p['version'] !== b['expectedVersion'])
    out.push(
      `The research settings are at version ${p['version']}, but this file was made for version ${b['expectedVersion']}. Ask for a new file.`,
    );
  // Switching off is never held back by a pause or by the level.
  if (b['enabled'] === true) {
    if (p['paused'] === true)
      out.push('AI research is paused. The pause must be lifted before it is switched on here.');
    else if (p['paused'] !== false) out.push('Whether AI research is paused could not be read.');
    const level = levelOf(p);
    if (level === null) out.push('The level of the AI agents could not be read.');
    else if (level !== LOWEST_LEVEL)
      out.push(
        `The level set today is ${level}, not the lowest (${LOWEST_LEVEL}). AI agents could start work on their own.`,
      );
  }
  return out;
}

/** What the switch itself changes; every other setting must read the same afterwards. */
const SWITCHED = new Set([
  'enabled',
  'version',
  'policyVersion',
  'updatedBy',
  'updatedAtUtc',
  'liveEvalEffective',
  'effective.tenantEnabled',
  'effective.policyVersion',
]);

function settingsOf(p: PolicyFacts): Map<string, string> {
  const out = new Map<string, string>();
  const add = (name: string, v: unknown) => {
    // Lists are sets in the engine: their order says nothing.
    if (!SWITCHED.has(name)) out.set(name, JSON.stringify(Array.isArray(v) ? [...v].sort() : v));
  };
  for (const [name, v] of Object.entries(p)) {
    if (name === 'effective' && typeof v === 'object' && v !== null)
      for (const [inner, x] of Object.entries(v)) add(`effective.${inner}`, x);
    else add(name, v);
  }
  return out;
}

export interface ReadBack {
  good: boolean;
  lines: string[];
}

/** After a switch: the settings read again, compared with the ones read before it was sent. */
export function policyReadBack(
  before: PolicyFacts,
  after: Read<PolicyFacts> | undefined,
  body: JsonObject,
): ReadBack | null {
  if (!after) return null;
  if (!after.ok || !readable(after.data))
    return {
      good: false,
      lines: [`The settings could not be read again, so they are not compared. ${TELL}`],
    };
  const now = after.data;
  const lines: string[] = [];
  if (now['enabled'] !== body['enabled']) lines.push(`AI research reads ${onOff(now['enabled'])}.`);
  if (now['version'] !== Number(before['version']) + 1)
    lines.push(
      `The settings are at version ${now['version']}: they were changed once more in between.`,
    );
  const [old, fresh] = [settingsOf(before), settingsOf(now)];
  for (const name of new Set([...old.keys(), ...fresh.keys()]))
    if (old.get(name) !== fresh.get(name))
      lines.push(
        `${name} was ${old.get(name) ?? 'not there'} and is now ${fresh.get(name) ?? 'not there'}.`,
      );
  return lines.length
    ? { good: false, lines: ['Read again: not everything is as expected.', ...lines, TELL] }
    : {
        good: true,
        lines: [
          `Read again: AI research is ${onOff(now['enabled'])}. All ${fresh.size} other values are the same as before.`,
        ],
      };
}

// ── the summary ──

export interface SummaryRow {
  label: string;
  lines: string[];
  /** Read from the engine, not from the file. */
  engine?: boolean;
  warn?: boolean;
}
export interface Summary {
  heading: string;
  intro: string;
  rows: SummaryRow[];
  details: SummaryRow[];
}

const row = (label: string, ...lines: string[]): SummaryRow => ({ label, lines });

function engineRow<T>(
  label: string,
  r: Read<T> | undefined,
  lines: (d: T) => string[],
  warn: (d: T) => boolean = () => false,
): SummaryRow {
  if (!r) return { label, lines: ['Reading it from the engine…'] };
  return r.ok
    ? { label, lines: lines(r.data), engine: true, warn: warn(r.data) }
    : { label, lines: ['Could not be read from the engine.'], warn: true };
}

const questionRow = (idValue: Json, r: Read<NamedState> | undefined) =>
  engineRow(
    `Question ${idValue}`,
    r,
    (q) => [q.title, `State: ${say(QUESTION_STATES, q.status)}`],
    (q) => q.status === 'Closed',
  );

const mandateRow = (idValue: Json, r: Read<MandateFacts> | undefined, now: number) =>
  engineRow(
    `Work order for the AI agents (mandate ${idValue})`,
    r,
    (m) => [m.title, `State: ${say(MANDATE_STATES, m.status)}. Ends ${isoText(m.expiresAtUtc)}.`],
    (m) => m.status !== 'Active' || hasEnded(m.expiresAtUtc, now),
  );

function expiryLines(ms: number, now: number): string[] {
  return [
    utcText(ms),
    localText(ms),
    ms > now ? `${lengthText((ms - now) / 1000, 2)} left` : 'The time is over.',
  ];
}

const CODE_ROW = row('Check code', 'SHA-256 of the bytes of the file');

/** A design in full: every answer of the file, none shortened. */
function designSummary(b: JsonObject, facts: Facts): Summary {
  const d = b['design'] as JsonObject;
  const at = (name: string) => d[name] as JsonObject;
  const [scope, rule, tells, able, cost, before] = [
    at('scope'),
    at('rule'),
    at('discriminating'),
    at('feasibility'),
    at('cost'),
    at('precedent'),
  ];
  const t = (o: JsonObject, name: string) => String(o[name]);
  // A design does not say into how many parts a campaign splits the rest; that never moves the part kept.
  const kept = finalTestPeriod(t(scope, 'fromUtc'), t(scope, 'toUtc'), 1);
  const given = (o: JsonObject, name: string, words: (v: string) => string) =>
    o[name] === undefined ? [] : [words(String(o[name]))];
  const can = (label: string, name: string) => {
    const x = able[name] as JsonObject;
    return `${label}: ${x['available'] ? 'yes' : 'no'}. ${t(x, 'note')}`;
  };
  return {
    heading: 'Record a design',
    intro:
      'This records the plan of a test. Recording it starts nothing and spends nothing. A recorded design cannot be edited.',
    rows: [
      row('Who made it', AUTHORSHIP),
      row('Title', t(d, 'title')),
      questionRow(b['questionId'], facts.question),
      row('Market', t(scope, 'symbol')),
      row('Price bars', barsText(t(scope, 'timeframe'))),
      row(
        'Period of market history',
        `from ${isoText(t(scope, 'fromUtc'))}`,
        `to ${isoText(t(scope, 'toUtc'))}`,
      ),
      keptRow(kept, !kept),
      row('The idea', t(d, 'mechanism')),
      row(
        'What it decides',
        t(at('decision'), 'action'),
        `Without this test: ${t(at('decision'), 'currentDefault')}`,
      ),
      row(
        'Earlier work',
        ...given(before, 'key', (v) => `Builds on: ${v}`),
        ...given(before, 'descriptorId', (v) => `Number of the earlier work: ${v}`),
        ...given(before, 'smallestMaterialDifference', (v) => `What is different now: ${v}`),
        ...given(before, 'noPrecedentReason', (v) => `Why there is none: ${v}`),
        ...(Object.keys(before).length ? [] : ['The file names none.']),
      ),
      row(
        'Other possible explanations',
        ...(d['rivals'] as JsonObject[]).map(
          (x) =>
            `${t(x, 'explanation')} What we would then see: ${t(x, 'predictionIfMechanismAbsent')}`,
        ),
      ),
      row(
        'What is looked at',
        t(tells, 'observation'),
        `If the idea is right: ${t(tells, 'mechanismPrediction')}`,
        `Cheapest comparison: ${t(tells, 'cheapestControl')}`,
      ),
      row('What would disprove it', t(tells, 'falsifier')),
      row(
        'Can it be done?',
        can('Only data known at the time is used', 'pointInTime'),
        can('The data is there', 'data'),
        can('The comparisons are there', 'controls'),
        can('Trading can be imitated', 'executionModel'),
        can('There are enough cases', 'effectiveSample'),
        ...given(able, 'independentUnits', (v) => `Number of independent cases: ${v}`),
        ...given(able, 'eligibleData', (v) => `Data that may be used: ${v}`),
        ...((able['requires'] as string[] | undefined) ?? []).map((x) => `Still needed: ${x}`),
      ),
      row(
        'What it costs',
        `${lengthText(Number(cost['computeSeconds']))} of computing`,
        `${t(cost, 'llmTokens')} units of AI text (tokens)`,
        `${t(cost, 'exposureBuckets')} parts of market history used up`,
        `Is there a cheaper way first? ${t(cost, 'cheaperFirst')}`,
      ),
      row(
        'How it is judged',
        `Main comparison: ${t(rule, 'primaryComparison')}`,
        `Large enough to matter: ${t(rule, 'usefulEffect')}`,
        `How chance is ruled out: ${t(rule, 'uncertaintyMethod')}`,
        `When it stops: ${t(rule, 'stoppingRule')}`,
      ),
      row('Number of attempts allowed', t(rule, 'searchAllowance')),
      row(
        'What each result leads to',
        ...(rule['outcomes'] as JsonObject[]).map(
          (o) => `If: ${t(o, 'if')} Then: ${t(o, 'action')}`,
        ),
      ),
    ],
    details: [CODE_ROW],
  };
}

function grantSummary(b: JsonObject, facts: Facts, now: number): Summary {
  const e = b['evidence'] as JsonObject;
  const nulls = e['nullSets'] as JsonObject;
  const recall = e['recall'] as JsonObject;
  const cases = e['cases'] as JsonObject;
  const versions = b['versions'] as JsonObject;
  const same = b['engineCommit'] === b['evidenceCommit'];
  return {
    heading: 'Give a one-time permission',
    intro:
      'This is your permission for one final test, and only for that one. It can be used once.',
    rows: [
      mandateRow(b['mandateId'], facts.mandate, now),
      ...(b['forCampaignId'] === undefined
        ? []
        : [row('Only for', `campaign ${b['forCampaignId']}, which waits`)]),
      row('Valid until', ...expiryLines(utcMs(String(b['expiresAtUtc'])) ?? 0, now)),
      row('Engine version it is for (commit)', String(b['engineCommit'])),
      {
        label: 'Engine version the evidence was measured on (commit)',
        lines: [
          String(b['evidenceCommit']),
          same
            ? 'The same as the version it is for.'
            : 'This is not the version it is for. The engine will refuse this permission.',
        ],
        warn: !same,
      },
      row(
        'Evidence: markets without a real pattern',
        `${nulls['admitted']} of ${nulls['judged']} candidates were wrongly let through. At most ${nulls['maxAdmitted']} may be.`,
        `Measured over ${plural(Number(nulls['campaigns']), 'campaign')}.`,
      ),
      row(
        'Evidence: patterns planted on purpose',
        `${recall['found']} of ${recall['planted']} were found. At least ${recall['floor']} must be.`,
      ),
      row(
        'Evidence: test cases with a known answer',
        `${cases['passed']} of the ${cases['mustPass']} cases that must pass did pass.`,
        `${cases['failed']} of the ${cases['mustFail']} cases that must fail did fail.`,
      ),
    ],
    details: [
      row('The engine’s word for this permission', 'confirmation grant'),
      CODE_ROW,
      row('Source: markets without a real pattern', String(nulls['reference'])),
      row('Source: planted patterns', String(recall['reference'])),
      row('Source: test cases', String(cases['reference'])),
      row('Versions', ...VERSION_NAMES.map((n) => `${n}: ${String(versions[n])}`)),
    ],
  };
}

/**
 * The part of a design's period the engine keeps for the final test: the last fifth of its whole months, at least three
 * (engine `DiscoveryWindows.Plan`). Null when the period is too short to say.
 */
export function finalTestPeriod(
  fromIso: string | null,
  toIso: string | null,
  parts: number,
): { from: number; to: number } | null {
  const from = fromIso ? utcMs(fromIso) : null;
  const to = toIso ? utcMs(toIso) : null;
  if (from === null || to === null || to <= from) return null;
  const month = (ms: number) => {
    const d = new Date(ms);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  const start = (m: number) => Date.UTC(Math.floor(m / 12), m % 12, 1);
  const first = start(month(from)) === from ? month(from) : month(from) + 1;
  const last = month(to);
  const kept = Math.max(3, Math.round((last - first) * 0.2));
  if (last - first - kept < parts) return null;
  return { from: start(last - kept), to: start(last) };
}

const keptRow = (period: ReturnType<typeof finalTestPeriod>, warn: boolean) => ({
  label: 'Part kept for the final test',
  lines: [
    ...(period
      ? [
          `from ${utcText(period.from)}`,
          `to ${utcText(period.to)}`,
          'Worked out by this page: the last fifth of the period in whole months, at least three. The engine decides.',
        ]
      : ['This page cannot work it out. The engine decides.']),
    'This part can be used only once.',
  ],
  warn,
});

function commissionSummary(b: JsonObject, facts: Facts, now: number): Summary {
  const s = b['designSpace'] as JsonObject;
  const caps = s['caps'] as Record<string, number>;
  const folds = s['folds'] as JsonObject;
  const rule = b['selectionRule'] as JsonObject;
  const shortlist = rule['shortlist'] as JsonObject;
  const order = ((rule['finalist'] as JsonObject)['order'] as string[]).map(goalName);
  const extra = (s['extraTimeframes'] as string[] | undefined) ?? [];
  const design = facts.design?.ok ? facts.design.data : null;
  const period = design
    ? finalTestPeriod(design.windowFromUtc, design.windowToUtc, Number(folds['count']))
    : null;
  const sides: Record<string, string> = {
    Both: 'buys and sells',
    Long: 'buys only',
    Short: 'sells only',
  };
  const json = (v: Json | undefined) => (v === undefined ? 'not given' : JSON.stringify(v));
  return {
    heading: 'Start a campaign',
    intro:
      'A campaign searches for trading rules by itself, within the limits below. The best one gets one final test. The campaign itself makes no trade.',
    rows: [
      row('Market', String(s['symbol'])),
      row(
        'Price bars',
        barsText(String(s['chartTimeframe'])),
        ...(extra.length ? [`also reads ${extra.map(barsText).join(', ')}`] : []),
        ...(s['barSource'] === undefined
          ? []
          : [`from a special source: ${String(s['barSource'])}`]),
      ),
      row('Direction', say(sides, String(s['side']))),
      row(
        'Starts from',
        b['startingPoint'] === 'Template'
          ? 'a template, but this file names none'
          : 'nothing: it looks for new rules',
      ),
      engineRow('Period of market history', facts.design, (d) => [
        `from ${isoText(d.windowFromUtc)}`,
        `to ${isoText(d.windowToUtc)}`,
      ]),
      keptRow(period, !!design && !period),
      row(
        'Limits',
        `at most ${plural(caps['maxAttempts'], 'attempt')}`,
        `at most ${plural(caps['maxFamilies'], 'group')} of similar rules, with at most ${plural(caps['maxPerFamily'], 'attempt')} in each`,
        `at most ${plural(caps['maxChallenges'], 'harder check')} (challenges)`,
        `at most ${plural(caps['maxFinalists'], 'rule')} may reach the final test`,
        `at most ${lengthText(caps['maxComputeSeconds'])} of computing`,
        `ends after ${plural(caps['maxElapsedHours'], 'hour')} at the latest`,
        `${percent(caps['controlShare'])} of the attempts are simple rules to compare with`,
        `${percent(caps['unrelatedShare'])} of the attempts try something unrelated`,
      ),
      row('A rule is kept only if', ...(rule['constraints'] as JsonObject[]).map(conditionText)),
      row('Better means', ...(rule['objectives'] as string[]).map(goalText)),
      row(
        'How the best one is chosen',
        `The best ${shortlist['maxEntries']} go on a short list.`,
        order.length
          ? `Then these decide, in this order: ${order.join(', ')}.`
          : 'No further order is given.',
        'If two are still equal, the one tried first wins.',
      ),
      engineRow(
        `One-time permission ${b['confirmationGrantId']}`,
        facts.grant,
        (g) => [
          `State: ${grantState(g.status)}`,
          `Valid until ${isoText(g.expiresAtUtc)}`,
          hasEnded(g.expiresAtUtc, now)
            ? 'The time is over.'
            : `${lengthText(((utcMs(g.expiresAtUtc) ?? 0) - now) / 1000, 2)} left`,
        ],
        (g) => grantBlocks(g, b, now).length > 0,
      ),
      row('How trades are filled', `${FILL_PATH}: from 1-hour bars only`),
      questionRow(b['questionId'], facts.question),
      engineRow(
        `Design record ${b['designRecordId']}`,
        facts.design,
        (d) => [d.summary.title, `State: ${designState(d.summary.status)}`],
        (d) => d.summary.status !== 'Frozen',
      ),
      mandateRow(b['mandateId'], facts.mandate, now),
    ],
    details: [
      row('The engine’s word for the permission', 'confirmation grant'),
      CODE_ROW,
      row('Search methods', (s['methods'] as string[]).join(', ')),
      row('Building blocks allowed', json(s['allowed'])),
      row('Parts that must stay as they are', json(s['locks'])),
      row(
        'How the search period is split',
        `${folds['count']} parts, ${String(folds['scheme'])}, with a gap of ${folds['embargoPct']} % at the end of each`,
      ),
      row('Random numbers', json(s['seedSchedule'])),
      row('Judging version', json(s['evaluationProtocol'])),
      row('Block list version', json(s['catalogue'])),
      row('Form versions', `${String(s['schema'])}, ${String(rule['schema'])}`),
    ],
  };
}

function policySummary(b: JsonObject, facts: Facts): Summary {
  const on = b['enabled'] === true;
  const read = facts.policy?.ok ? facts.policy.data : null;
  const lowest = !!read && levelOf(read) === LOWEST_LEVEL;
  return {
    heading: `Switch AI research ${onOff(on)}`,
    intro: on
      ? `While this is on, AI research agents may work for your organisation.${lowest ? ' They cannot start work on their own at the level set today.' : ''}`
      : 'While this is off, AI research agents may not work for your organisation.',
    rows: [
      row('What changes', `AI research for your organisation is switched ${onOff(on)}.`),
      engineRow(
        'State now',
        facts.policy,
        (p) => [
          readable(p) ? `AI research is ${onOff(p['enabled'])}.` : 'It could not be read in full.',
          `Version of the settings: ${String(p['version'])}`,
          ...(p['paused'] === true
            ? ['It is also paused. Agents do not work until the pause is lifted.']
            : []),
        ],
        (p) => policyBlocks(p, b).length > 0,
      ),
      engineRow(
        'Level of the AI agents, as this part of the engine reads it',
        facts.policy,
        (p) => {
          const level = levelOf(p);
          if (level === null) return ['It could not be read.'];
          return level === LOWEST_LEVEL
            ? [`${level}, the lowest. Agents may read, and start nothing on their own.`]
            : [`${level}, which is not the lowest. Agents could start work on their own.`];
        },
        (p) => levelOf(p) !== LOWEST_LEVEL,
      ),
      ...(on
        ? [
            row(
              'The platform’s own switch',
              'This page cannot see whether the platform’s own switch for AI agents is on.',
            ),
            row(
              'What the engine then does by itself',
              'It may sort the waiting research questions and write records about research.',
              'If the platform’s switch is also on in the process that writes daily reports, it writes a daily research report, and that can use AI text (tokens).',
              'Other settings of the engine decide whether it does more. This page cannot see them.',
            ),
          ]
        : []),
      row('Made for version of the settings', String(b['expectedVersion'])),
      row('Reason', String(b['reason'])),
      row(
        'What stays the same',
        'Every other research setting. After sending, this page reads them all again and compares them.',
      ),
    ],
    details: [row('The engine’s word for these settings', 'standing research policy'), CODE_ROW],
  };
}

export function summaryOf(req: PreparedFile, facts: Facts, now: number): Summary {
  if (req.kind === 'design') return designSummary(req.body, facts);
  if (req.kind === 'grant') return grantSummary(req.body, facts, now);
  if (req.kind === 'policy') return policySummary(req.body, facts);
  return commissionSummary(req.body, facts, now);
}

// ── the answer ──

export function buttonOf(req: PreparedFile): string {
  if (req.kind === 'policy') return `Switch AI research ${onOff(req.body['enabled'])}`;
  return {
    design: 'Record this design',
    grant: 'Give this permission',
    commission: 'Start this campaign',
  }[req.kind];
}

/** What came back: an HTTP status (0 = no answer) and the body. */
export interface RawAnswer {
  status: number;
  body: unknown;
}

export interface Envelope {
  status: boolean;
  message: string | null;
  responseCode: string | null;
  data: unknown;
}

export function envelopeOf(body: unknown): Envelope | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b['status'] !== 'boolean' || typeof b['responseCode'] !== 'string') return null;
  return {
    status: b['status'],
    message: typeof b['message'] === 'string' && b['message'].trim() ? b['message'] : null,
    responseCode: b['responseCode'],
    data: b['data'] ?? null,
  };
}

export interface Outcome {
  kind: 'done' | 'exists' | 'stopped' | 'refused' | 'waiting' | 'unknown';
  headline: string;
  /** The page's own advice. */
  advice: string[];
  /** The engine's own words, always shown as text. */
  engine: string[];
  /** The engine's own checks of a design, as it returned them. */
  checks?: string[];
  /** Done, and the engine's answer names a problem. */
  problem?: boolean;
}

export const UNKNOWN_OUTCOME = 'It is not known whether this was carried out. Do not press again.';

const positive = (v: unknown): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;
const part = (v: unknown, name: string): unknown =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[name] : undefined;
const words = (...v: unknown[]): string[] => [
  ...new Set(v.filter((x): x is string => typeof x === 'string' && !!x.trim())),
];

const unknown = (): Outcome => ({
  kind: 'unknown',
  headline: UNKNOWN_OUTCOME,
  advice: [],
  engine: [],
});

/**
 * An answer that is not a success, the same for all requests; null = the engine said yes (or something only the kind can
 * read). A refusal needs the engine's own envelope: everything else that is not clearly "nothing ran" is unknown.
 */
function noSuccess(a: RawAnswer, act: 'created' | 'changed' | 'withdrawn'): Outcome | null {
  const nothing = `Nothing was ${act}.`;
  const again = act === 'withdrawn' ? '' : ' Then load the file again.';
  const e = envelopeOf(a.body);
  // Refused at the door, before any request is looked at.
  if (a.status === 401)
    return {
      kind: 'refused',
      headline: `You are no longer signed in. ${nothing}`,
      advice: [`Sign in again.${again}`],
      engine: words(e?.message),
    };
  if (!e) {
    // The address does not exist in this engine.
    if (a.status === 404 || a.status === 405)
      return {
        kind: 'refused',
        headline: `This engine does not know this kind of request yet. ${nothing}`,
        advice: [],
        engine: [],
      };
    return unknown();
  }
  if (e.responseCode === '-202-approval')
    return {
      kind: 'waiting',
      headline: 'This now waits for a second person to approve it. It is not carried out yet.',
      advice: ['Do not press again.'],
      engine: words(e.message),
    };
  const off = e.responseCode === '-503';
  if (a.status >= 500 && !(a.status === 503 && off)) return unknown();
  if (e.status) return a.status >= 200 && a.status < 300 ? null : unknown();
  const advice =
    e.responseCode === '-403'
      ? ['Sign in as yourself and try again.']
      : e.responseCode === '-403-csrf'
        ? [`Sign in again.${again}`]
        : off
          ? [`The request may have reached the wrong process. Stop here. ${TELL}`]
          : act === 'withdrawn'
            ? []
            : ['To try again, load the file again.'];
  return {
    kind: 'refused',
    headline: `The engine refused. ${nothing}`,
    advice,
    engine: words(e.message ?? 'The engine gave no reason.'),
  };
}

function checkLines(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((c: unknown) => {
    const passed = part(c, 'passed');
    const said = words(part(c, 'detail'), part(c, 'key'))[0] ?? 'no text';
    return `${passed === true ? 'Passed' : passed === false ? 'Not passed' : 'Not clear'}: ${said}`;
  });
}

/** `body` is what was sent: a switch counts as done only when the engine's answer shows the state that was asked for. */
export function outcomeOf(kind: PreparedKind, a: RawAnswer, body: JsonObject = {}): Outcome {
  const e = envelopeOf(a.body);
  // A commission can be refused with a campaign's number: then something is recorded, new or old.
  const campaign = kind === 'commission' ? positive(part(e?.data, 'campaignId')) : null;
  if (e && campaign !== null && a.status > 0 && a.status < 500 && a.status !== 401) {
    const refusal = part(e.data, 'refusal');
    if (part(e.data, 'created') !== true)
      // With an outcome of its own the campaign has ended; without one the same campaign still runs.
      return refusal || (part(e.data, 'immediateOutcome') ?? null) !== null
        ? {
            kind: 'stopped',
            headline: `The engine stopped this request. It is recorded as campaign ${campaign}, which does not run.`,
            advice: [],
            engine: words(refusal, e.message),
          }
        : {
            kind: 'exists',
            headline: `Campaign ${campaign} already exists. Nothing new was created.`,
            advice: [],
            engine: words(e.message),
          };
  }
  const no = noSuccess(a, kind === 'policy' ? 'changed' : 'created');
  if (no) return no;
  const data = e?.data;
  if (kind === 'policy') {
    const version = positive(part(data, 'version'));
    const on = part(data, 'enabled');
    if (version === null || typeof on !== 'boolean' || on !== body['enabled']) return unknown();
    return {
      kind: 'done',
      headline: `AI research is now ${onOff(on)}. The settings are at version ${version}.`,
      advice: [],
      engine: [],
    };
  }
  if (kind === 'grant') {
    const grant = positive(data);
    return grant === null
      ? unknown()
      : { kind: 'done', headline: `Permission ${grant} was given.`, advice: [], engine: [] };
  }
  if (kind === 'design') {
    const summary = part(data, 'summary');
    const design = positive(part(summary, 'id'));
    const state = part(summary, 'status');
    if (design === null || typeof state !== 'string') return unknown();
    const good = state === 'Frozen';
    // The engine answers the same design twice with the same record, and says so in its message.
    const old = /already records/i.test(e?.message ?? '');
    return {
      kind: old ? 'exists' : 'done',
      headline: old
        ? `This design is already recorded as design ${design}. State: ${designState(state)}. Nothing new was created.`
        : `Design ${design} was recorded. State: ${designState(state)}.`,
      advice: good ? [] : ['This is a problem: no test can run on this design. ' + TELL],
      engine: words(e?.message, part(summary, 'statusReason'), part(summary, 'waitingFor')),
      checks: checkLines(part(data, 'checks')),
      problem: !good,
    };
  }
  if (campaign === null) return unknown();
  const window = part(data, 'confirmationWindow');
  const exploratory = part(window, 'exploratory') === true;
  const warning = words(part(data, 'warning'), exploratory ? part(window, 'reason') : null);
  return {
    kind: 'done',
    headline: `Campaign ${campaign} was created and starts by itself.`,
    advice: exploratory
      ? ['This is a problem: nothing this campaign finds can have its final test. ' + TELL]
      : [],
    engine: warning,
    problem: warning.length > 0 || exploratory,
  };
}

/** After an unknown outcome: what the list shows now. Never proof that nothing happened. */
export function aftermath(req: PreparedFile, facts: Facts, now: number): string {
  const none = `It may still appear. ${TELL}`;
  if (req.kind === 'policy') {
    if (!facts.policy?.ok || !readable(facts.policy.data))
      return 'The research settings could not be read, so this is still not known.';
    const p = facts.policy.data;
    const state = `(version ${p['version']} of the settings)`;
    return p['enabled'] === req.body['enabled']
      ? `AI research is now ${onOff(p['enabled'])} ${state}. ${TELL}`
      : `AI research is still ${onOff(p['enabled'])} ${state}. That may still change. ${TELL}`;
  }
  if (req.kind === 'commission') {
    if (!facts.grant?.ok) return 'The permission could not be read, so this is still not known.';
    const g = facts.grant.data;
    if (g.heldCampaignId !== null)
      return `Permission ${g.grantId} is now held by campaign ${g.heldCampaignId}.`;
    return g.status === 'Issued'
      ? `No campaign holds permission ${g.grantId}. ${none}`
      : `Permission ${g.grantId}: ${grantState(g.status)}. ${TELL}`;
  }
  if (req.kind === 'grant') {
    if (!facts.grants?.ok) return 'The list could not be read, so this is still not known.';
    const g = facts.grants.data.rows[0];
    return g
      ? `The newest permission for this work order is permission ${g.grantId}: ${grantState(
          g.status === 'Issued' && hasEnded(g.expiresAtUtc, now) ? 'Expired' : g.status,
        )}, given ${isoText(g.issuedAtUtc)}.`
      : `No permission for this work order is in the list. ${none}`;
  }
  if (!facts.designs?.ok) return 'The list could not be read, so this is still not known.';
  const d = facts.designs.data.rows[0];
  return d
    ? `The newest design for this question is design ${d.id}: ${designState(d.status)}, recorded ${isoText(d.createdAtUtc)}.`
    : `No design for this question is in the list. ${none}`;
}

export function revokeOutcome(grantId: number, a: RawAnswer): Outcome {
  const no = noSuccess(a, 'withdrawn');
  if (no) return no;
  return envelopeOf(a.body)?.data === true
    ? { kind: 'done', headline: `Permission ${grantId} was withdrawn.`, advice: [], engine: [] }
    : unknown();
}
