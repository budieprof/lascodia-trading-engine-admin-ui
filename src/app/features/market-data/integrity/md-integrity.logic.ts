import { AuthResponseCode } from '@core/auth/bff.types';
import type {
  FallbackCandidate,
  FallbackSymbolOverride,
  FallbackSymbolOverrideChange,
  FallbackSymbolState,
  IntegritySetting,
  IntegritySettingChange,
  ReconciliationRun,
} from './md-integrity.types';

/**
 * Decisions of the market-data integrity console. The validation here MIRRORS the engine's
 * (`MarketDataIntegritySettingsCatalog`, the console commands' FluentValidation rules) so a person sees a problem
 * before sending; the engine still validates everything and its refusal is shown as it words it.
 */

// ── Shared field rules (engine validators) ──────────────────────────────────────────────────

export const REASON_MIN = 5;
export const REASON_MAX = 500;
/** `MarketDataIntegritySettingsCatalog.IsSymbol`: 1-10 upper-case letters or digits. */
export const SYMBOL_PATTERN = /^[A-Z0-9]{1,10}$/;
/** `MarketDataIntegritySettingsCatalog.IsSourceId`. */
export const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9:._-]{0,63}$/;
/** Pause / pin minutes: the validator's 1-1440, then `MaxOverrideMinutes` (5-1440) in the handler. */
export const OVERRIDE_MINUTES_MAX = 1440;
/** `LivePriceFallbackSettings.MaxBoundPips`: no divergence bound (floor, cap, per-symbol) may exceed it. */
export const MAX_BOUND_PIPS = 25;
/** A manual reconciliation run covers at most 24 hours. */
export const RUN_WINDOW_MAX_MS = 24 * 3_600_000;

export const PREFIX_FALLBACK = 'MarketData:LivePriceFallback:';
export const PREFIX_RECONCILIATION = 'MarketData:Reconciliation:';

const K = {
  divergenceCap: `${PREFIX_FALLBACK}DivergenceCapPips`,
  divergenceFloor: `${PREFIX_FALLBACK}DivergenceFloorPips`,
  exitMaxGap: `${PREFIX_FALLBACK}ExitMaxGapSeconds`,
  exitAfter: `${PREFIX_FALLBACK}ExitAfterSeconds`,
  secondaryMaxAge: `${PREFIX_FALLBACK}SecondaryMaxAgeSeconds`,
  enterAfter: `${PREFIX_FALLBACK}EnterAfterSeconds`,
  alignMaxGap: `${PREFIX_FALLBACK}AlignMaxGapMs`,
  referenceMaxAge: `${PREFIX_FALLBACK}ReferenceMaxAgeSeconds`,
  preferred: `${PREFIX_FALLBACK}PreferredSourceIds`,
  excluded: `${PREFIX_FALLBACK}ExcludedSourceIds`,
  maxOverrideMinutes: `${PREFIX_FALLBACK}MaxOverrideMinutes`,
  reconMaxWindow: `${PREFIX_RECONCILIATION}MaxWindowMinutes`,
  reconInterval: `${PREFIX_RECONCILIATION}IntervalMinutes`,
} as const;
export const SETTING_KEYS = K;

export function normSymbol(s: string | null | undefined): string {
  return (s ?? '').trim().toUpperCase();
}

/** Why a reason is not acceptable (`min`-`max` characters after trimming), or null. */
export function reasonProblem(
  reason: string | null | undefined,
  min = REASON_MIN,
  max = REASON_MAX,
): string | null {
  const n = (reason ?? '').trim().length;
  if (n < min) return `Give a reason of at least ${min} characters (it goes into the audit log).`;
  if (n > max) return `The reason is ${n} characters; at most ${max}.`;
  return null;
}

// ── Times and numbers ───────────────────────────────────────────────────────────────────────

/** Milliseconds of a UTC ISO time; a value without a zone designator is read as UTC (EF Unspecified). */
export function parseUtc(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

/** "2026-12-14 18:10:39 UTC" (`seconds` false: "2026-12-14 18:10 UTC"), or "—". */
export function utcText(iso: string | null | undefined, seconds = true): string {
  const ms = parseUtc(iso);
  if (ms === null) return '—';
  const t = new Date(ms).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, seconds ? 19 : 16)} UTC`;
}

/** "12 s", "4.5 min", "2.1 h" for a number of seconds; "—" when unknown. */
export function secondsText(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return '—';
  const a = Math.abs(s);
  if (a < 10) return `${s.toFixed(1)} s`;
  if (a < 120) return `${Math.round(s)} s`;
  if (a < 7200) return `${(s / 60).toFixed(1)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

/** "3 min 12 s", "1 h 05 min", "2 d 3 h". */
export function durationText(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s) || s < 0) return '—';
  const sec = Math.round(s);
  if (sec < 60) return `${sec} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')} s`;
  if (sec < 86_400)
    return `${Math.floor(sec / 3600)} h ${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')} min`;
  return `${Math.floor(sec / 86_400)} d ${Math.floor((sec % 86_400) / 3600)} h`;
}

/** "0.38 pip", "2.00 pips", "—". */
export function pipsText(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  const digits = Math.abs(p) < 10 ? 2 : 1;
  return `${p.toFixed(digits)} ${Math.abs(p) === 1 ? 'pip' : 'pips'}`;
}

export function numText(v: number | null | undefined, digits = 5): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return String(Number(v.toFixed(digits)));
}

/**
 * The `YYYY-MM-DDTHH:mm` a `datetime-local` input holds, READ AS UTC (the inputs are labelled UTC), as an ISO
 * string with `Z`; null when blank or malformed.
 */
export function utcInputToIso(v: string | null | undefined): string | null {
  const s = (v ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  const ms = Date.parse(`${s.length === 16 ? `${s}:00` : s}Z`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** A time as a UTC `datetime-local` value (`YYYY-MM-DDTHH:mm`). */
export function isoToUtcInput(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

// ── Tones ───────────────────────────────────────────────────────────────────────────────────

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | '';

/** What a symbol's live price is doing right now, in words. */
export function symbolStatus(s: FallbackSymbolState): { label: string; tone: Tone } {
  if (s.isFallback) return { label: 'On fallback', tone: 'warn' };
  if (s.mode === 'fallback') return { label: 'Fallback: none eligible', tone: 'bad' };
  if (s.paused) return { label: 'Paused (primary only)', tone: '' };
  if (!s.enabled) return { label: 'Fallback off', tone: '' };
  return { label: 'Primary', tone: 'ok' };
}

/** Symbols that need attention first: served a fallback, then in an episode with nothing eligible, then A-Z. */
export function sortStates(rows: readonly FallbackSymbolState[]): FallbackSymbolState[] {
  const rank = (s: FallbackSymbolState) => (s.mode === 'fallback' ? (s.isFallback ? 1 : 0) : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol));
}

/** Divergence against its bound: over = bad, above 70 % = warn. */
export function divergenceTone(
  div: number | null | undefined,
  bound: number | null | undefined,
): Tone {
  if (div === null || div === undefined || bound === null || bound === undefined || bound <= 0)
    return '';
  const r = Math.abs(div) / bound;
  return r > 1 ? 'bad' : r > 0.7 ? 'warn' : 'ok';
}

const REASON_CODE_LABEL: Record<string, string> = {
  excluded: 'Excluded by setting',
  pinned: 'Not the pinned source',
  disabled: 'Source disabled',
  writer: 'Unknown writer or account',
  mapping: 'Instrument does not map 1:1',
  stale: 'Stale quote',
  'no-reference': 'No designated reference',
  divergence: 'Diverges beyond the bound',
};

export function reasonCodeLabel(code: string | null | undefined): string {
  if (!code) return '';
  return REASON_CODE_LABEL[code] ?? code;
}

export function candidateSummary(c: readonly FallbackCandidate[]): string {
  if (!c.length) return 'none';
  return `${c.filter((x) => x.eligible).length} of ${c.length} eligible`;
}

/** Most severe first. */
export const SEVERITIES = ['Critical', 'High', 'Warning', 'Info'] as const;

export function severityTone(sev: string | null | undefined): Tone {
  switch (sev) {
    case 'Critical':
    case 'High':
      return 'bad';
    case 'Warning':
      return 'warn';
    case 'Info':
      return 'info';
    default:
      return '';
  }
}

export function runStatusTone(status: string | null | undefined): Tone {
  switch (status) {
    case 'Completed':
      return 'ok';
    case 'Failed':
      return 'bad';
    case 'Queued':
    case 'Running':
      return 'info';
    default:
      return '';
  }
}

export function violationStatusTone(status: string | null | undefined): Tone {
  switch (status) {
    case 'Open':
      return 'bad';
    case 'Acknowledged':
      return 'warn';
    case 'Resolved':
      return 'ok';
    default:
      return '';
  }
}

export function isTerminalRun(status: string | null | undefined): boolean {
  return status === 'Completed' || status === 'Failed';
}

/** "Completed in 42 s", "Running for 1 min 03 s", "Queued". */
export function runTiming(r: ReconciliationRun, nowMs = Date.now()): string {
  const started = parseUtc(r.startedAtUtc);
  const done = parseUtc(r.completedAtUtc);
  if (started !== null && done !== null)
    return `${r.status} in ${durationText((done - started) / 1000)}`;
  if (started !== null) return `${r.status} for ${durationText((nowMs - started) / 1000)}`;
  return r.status;
}

/** The run's window in words: "2026-12-14 17:00 → 18:00 UTC" (the date once when both are on one day). */
export function windowText(
  fromIso: string | null | undefined,
  toIso: string | null | undefined,
): string {
  const f = utcText(fromIso, false);
  const t = utcText(toIso, false);
  if (f === '—' || t === '—') return `${f} → ${t}`;
  return f.slice(0, 10) === t.slice(0, 10)
    ? `${f.slice(0, 16)} → ${t.slice(11)}`
    : `${f.slice(0, 16)} → ${t}`;
}

/** A JSON blob pretty-printed for a `<pre>`; the raw text when it does not parse. */
export function prettyJson(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

// ── Operator actions (pause / pin / run now) ────────────────────────────────────────────────

export interface PauseDraft {
  /** Blank = every symbol. */
  symbol: string;
  minutes: number;
}

export function pauseProblems(d: PauseDraft, maxMinutes: number): string[] {
  const p: string[] = [];
  const sym = normSymbol(d.symbol);
  if (sym && !SYMBOL_PATTERN.test(sym))
    p.push('Symbol: 1-10 letters or digits (blank = every symbol).');
  p.push(...minutesProblems(d.minutes, maxMinutes));
  return p;
}

export interface PinDraft {
  symbol: string;
  sourceId: string;
  minutes: number;
}

export function pinProblems(d: PinDraft, maxMinutes: number): string[] {
  const p: string[] = [];
  if (!SYMBOL_PATTERN.test(normSymbol(d.symbol))) p.push('Symbol: 1-10 letters or digits.');
  const src = (d.sourceId ?? '').trim();
  if (!SOURCE_ID_PATTERN.test(src) || !src.startsWith('mt5-'))
    p.push(
      'Source: an MT5 broker source id (mt5-…); futures, venue and exchange feeds are never a fallback.',
    );
  p.push(...minutesProblems(d.minutes, maxMinutes));
  return p;
}

function minutesProblems(minutes: number, maxMinutes: number): string[] {
  const max = Math.min(
    OVERRIDE_MINUTES_MAX,
    Math.max(5, Math.floor(maxMinutes || OVERRIDE_MINUTES_MAX)),
  );
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > max)
    return [`Duration: a whole number of minutes from 1 to ${max} (MaxOverrideMinutes).`];
  return [];
}

export interface RunNowDraft {
  /** Blank = every symbol. */
  symbol: string;
  /** UTC `datetime-local` values; both blank = the last MaxWindowMinutes. */
  from: string;
  to: string;
}

/** The engine's run-now rules, plus "both or neither" (one bound alone would skip the 24-hour limit). */
export function runNowProblems(d: RunNowDraft, nowMs = Date.now()): string[] {
  const p: string[] = [];
  const sym = normSymbol(d.symbol);
  if (sym && !SYMBOL_PATTERN.test(sym))
    p.push('Symbol: 1-10 letters or digits (blank = every symbol).');
  const hasFrom = !!(d.from ?? '').trim();
  const hasTo = !!(d.to ?? '').trim();
  if (hasFrom !== hasTo) {
    p.push('Give both ends of the window, or neither (the last MaxWindowMinutes).');
    return p;
  }
  if (!hasFrom) return p;
  const f = utcInputToIso(d.from);
  const t = utcInputToIso(d.to);
  if (!f || !t) {
    p.push('The window needs valid UTC times.');
    return p;
  }
  const fm = Date.parse(f);
  const tm = Date.parse(t);
  if (fm >= tm) p.push('The window must start before it ends.');
  else if (tm - fm > RUN_WINDOW_MAX_MS) p.push('A manual run covers at most 24 hours of history.');
  if (fm >= nowMs) p.push('The window must start in the past.');
  return p;
}

// ── Settings: per-key validation, effective values, cross-field rules ────────────────────────

const TRUE_WORDS = ['true', '1', 'yes'];
const FALSE_WORDS = ['false', '0', 'no'];

/** `EngineConfigCache.TryParseBool`. */
export function parseBool(raw: string | null | undefined): boolean | null {
  const s = (raw ?? '').trim().toLowerCase();
  if (TRUE_WORDS.includes(s)) return true;
  if (FALSE_WORDS.includes(s)) return false;
  return null;
}

const INT_RE = /^[+-]?\d+$/;
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function parseNumber(raw: string, int: boolean): number | null {
  const s = raw.trim();
  if (!(int ? INT_RE : NUM_RE).test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** `LivePriceFallbackSettings.ParseList`: split on , ; space newline; trimmed; distinct (case-insensitive). */
export function parseSourceList(raw: string | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of (raw ?? '').split(/[,; \n]/)) {
    const v = t.trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out;
}

const WINDOW_MIN_MS = 60_000;
const WINDOW_MAX_MS = 7 * 86_400_000;

/** `MarketDataReconciliationSettings.ParseWindows`: labels of the well-formed windows (m/h/d, 1 min-7 d, no repeats). */
export function parseWindows(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const token of (raw ?? '').split(',')) {
    const t = token.trim();
    if (t.length < 2) continue;
    const n = parseNumber(t.slice(0, -1), true);
    if (n === null || n <= 0) continue;
    const unit = t.slice(-1).toLowerCase();
    const ms =
      unit === 'm'
        ? n * 60_000
        : unit === 'h'
          ? n * 3_600_000
          : unit === 'd'
            ? n * 86_400_000
            : null;
    const label = t.toLowerCase();
    if (ms !== null && ms >= WINDOW_MIN_MS && ms <= WINDOW_MAX_MS && !out.includes(label))
      out.push(label);
  }
  return out;
}

function rangeText(s: IntegritySetting): string {
  return `${s.min ?? '…'} and ${s.max ?? '…'}`;
}

/** `MarketDataIntegritySettingsCatalog.ValidateValue`: why `value` is not acceptable for the setting, or null. */
export function settingValueProblem(
  s: IntegritySetting,
  value: string | null | undefined,
): string | null {
  const v = (value ?? '').trim();
  const name = shortKey(s.key);
  switch (s.type) {
    case 'bool':
      return parseBool(v) === null ? `${name} must be true or false.` : null;
    case 'int':
    case 'decimal': {
      const n = parseNumber(v, s.type === 'int');
      if (n === null)
        return s.type === 'int' ? `${name} must be a whole number.` : `${name} must be a number.`;
      if ((s.min !== null && n < s.min) || (s.max !== null && n > s.max))
        return `${name} must be between ${rangeText(s)}.`;
      return null;
    }
    case 'windows': {
      const tokens = v
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      return tokens.length === 0 || parseWindows(v).length !== tokens.length
        ? `${name} must be comma-separated windows such as 5m,1h,1d (units m/h/d, 1 minute to 7 days, no duplicates).`
        : null;
    }
    default: {
      const bad = parseSourceList(v).filter((x) => !SOURCE_ID_PATTERN.test(x));
      return bad.length
        ? `${name}: not a source id: ${bad.join(', ')} (lower-case, e.g. mt5-exness-mt5real9).`
        : null;
    }
  }
}

/** `MarketDataIntegritySettingsCatalog.Effective`: what the engine runs with for a raw value. */
export function effectiveValue(s: IntegritySetting, raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return s.default;
  const v = raw.trim();
  switch (s.type) {
    case 'bool': {
      const b = parseBool(v);
      return b === null ? s.default : String(b);
    }
    case 'int':
    case 'decimal': {
      const n = parseNumber(v, s.type === 'int');
      if (n === null) return s.default;
      const clamped = Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, n));
      return String(clamped);
    }
    case 'windows':
      return settingValueProblem(s, v) === null ? v : s.default;
    default:
      return parseSourceList(v).join(',');
  }
}

/** Whether a draft says something other than the value in force (numbers and booleans compared by value). */
export function differsFromEffective(s: IntegritySetting, draft: string): boolean {
  const d = draft.trim();
  switch (s.type) {
    case 'bool':
      return parseBool(d) !== parseBool(s.effective);
    case 'int':
    case 'decimal': {
      const n = parseNumber(d, s.type === 'int');
      return n === null || n !== Number(s.effective);
    }
    case 'sourceList':
      return parseSourceList(d).join(',') !== parseSourceList(s.effective).join(',');
    default:
      return d !== s.effective.trim();
  }
}

/** `MarketDataIntegritySettingsCatalog.CrossFieldProblems` over effective values (keyed by full key). */
export function crossFieldProblems(effective: Readonly<Record<string, string>>): string[] {
  const p: string[] = [];
  const n = (k: string) => Number(effective[k]);
  const has = (...ks: string[]) => ks.every((k) => effective[k] !== undefined);
  if (has(K.divergenceCap, K.divergenceFloor) && n(K.divergenceCap) < n(K.divergenceFloor))
    p.push('DivergenceCapPips must be at least DivergenceFloorPips.');
  if (has(K.exitMaxGap, K.exitAfter) && n(K.exitMaxGap) >= n(K.exitAfter))
    p.push(
      'ExitMaxGapSeconds must be shorter than ExitAfterSeconds (recovery needs several live batches).',
    );
  if (has(K.secondaryMaxAge, K.enterAfter) && n(K.secondaryMaxAge) >= n(K.enterAfter))
    p.push(
      'SecondaryMaxAgeSeconds must be shorter than EnterAfterSeconds (a fallback must be fresher than the silence that triggers it).',
    );
  if (has(K.alignMaxGap, K.referenceMaxAge) && n(K.alignMaxGap) > n(K.referenceMaxAge) * 1000)
    p.push('AlignMaxGapMs cannot exceed ReferenceMaxAgeSeconds.');
  if (has(K.reconMaxWindow, K.reconInterval) && n(K.reconMaxWindow) < n(K.reconInterval))
    p.push(
      'Reconciliation MaxWindowMinutes must be at least IntervalMinutes (a scheduled run would skip history).',
    );
  if (has(K.preferred, K.excluded)) {
    const excluded = new Set(parseSourceList(effective[K.excluded]).map((x) => x.toLowerCase()));
    const both = parseSourceList(effective[K.preferred]).filter((x) =>
      excluded.has(x.toLowerCase()),
    );
    if (both.length) p.push(`A source cannot be both preferred and excluded: ${both.join(', ')}.`);
  }
  return p;
}

/** The setting's name without its group prefix. */
export function shortKey(key: string): string {
  if (key.startsWith(PREFIX_FALLBACK)) return key.slice(PREFIX_FALLBACK.length);
  if (key.startsWith(PREFIX_RECONCILIATION)) return key.slice(PREFIX_RECONCILIATION.length);
  return key;
}

/** "5 – 300", "≥ 0.1", "" for an unranged setting. */
export function rangeLabel(s: IntegritySetting): string {
  if (s.min !== null && s.max !== null) return `${s.min} – ${s.max}`;
  if (s.min !== null) return `≥ ${s.min}`;
  if (s.max !== null) return `≤ ${s.max}`;
  return '';
}

export interface SettingsPlan {
  /** Changes to send: everything that does not loosen a guard first, loosening ones last (see `planSettings`). */
  changes: IntegritySettingChange[];
  /** Per key: why the draft is not acceptable. */
  fieldProblems: Record<string, string>;
  /** Cross-field rules broken by the settings as they would be after the save. */
  crossProblems: string[];
  /** Keys of `changes` that loosen a risk-sensitive guard (risk.loosen, cooling-off unless break-glass). */
  loosening: string[];
  /** Every setting's effective value after the save (keyed by full key). */
  after: Record<string, string>;
}

/**
 * Whether setting `next` loosens a risk-sensitive guard (engine `ConfigOverrideWriter.IsLoosening`: compared with the
 * stored row, else the default; a value that cannot be compared counts as loosening). False for keys the engine does
 * not mark `riskSensitive`.
 */
export function loosensGuard(s: IntegritySetting, next: string): boolean {
  if (!s.riskSensitive) return false;
  const before = (s.value ?? s.default).trim();
  const after = next.trim();
  if (before.toLowerCase() === after.toLowerCase()) return false;
  return tighterOrder(s.tightness, before, after) !== 'tighter';
}

/** `tighter` / `looser` / `unknown` for a move from `before` to `after` in the key's tightness direction. */
function tighterOrder(
  tightness: string | undefined,
  before: string,
  after: string,
): 'tighter' | 'looser' | 'unknown' {
  switch (tightness) {
    case 'LowerIsTighter':
    case 'HigherIsTighter': {
      const b = parseNumber(before, false);
      const a = parseNumber(after, false);
      if (a === null || b === null) return 'unknown';
      const looser = tightness === 'LowerIsTighter' ? a > b : a < b;
      return looser ? 'looser' : 'tighter';
    }
    case 'TrueIsTighter':
    case 'FalseIsTighter': {
      const b = parseBool(before);
      const a = parseBool(after);
      if (a === null || b === null) return 'unknown';
      const tight = tightness === 'TrueIsTighter';
      return a === tight ? 'tighter' : 'looser';
    }
    default:
      return 'unknown';
  }
}

/**
 * The changes a save would send, with the problems the engine would refuse them for. Loosening changes go LAST: the
 * engine writes key by key and an access decision on one (403 without risk.loosen, a step-up, a second person) stops
 * the batch there, so whatever does not need that decision is written first.
 */
export function planSettings(
  settings: readonly IntegritySetting[],
  drafts: Readonly<Record<string, string>>,
): SettingsPlan {
  const plain: IntegritySettingChange[] = [];
  const loose: IntegritySettingChange[] = [];
  const fieldProblems: Record<string, string> = {};
  const after: Record<string, string> = {};
  for (const s of settings) {
    after[s.key] = s.effective;
    const d = drafts[s.key];
    if (d === undefined || !differsFromEffective(s, d)) continue;
    const problem = settingValueProblem(s, d);
    if (problem) {
      fieldProblems[s.key] = problem;
      continue;
    }
    (loosensGuard(s, d) ? loose : plain).push({ key: s.key, value: d.trim() });
    after[s.key] = effectiveValue(s, d);
  }
  return {
    changes: [...plain, ...loose],
    fieldProblems,
    crossProblems: crossFieldProblems(after),
    loosening: loose.map((c) => c.key),
    after,
  };
}

/** The divergence cap in force after a save (`DivergenceCapPips`, at most {@link MAX_BOUND_PIPS}). */
export function capAfter(after: Readonly<Record<string, string>>): number {
  const n = Number(after[K.divergenceCap]);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_BOUND_PIPS) : MAX_BOUND_PIPS;
}

/** The effective MaxOverrideMinutes (the default 240 until the settings are read). */
export function maxOverrideMinutes(
  settings: readonly IntegritySetting[] | null | undefined,
): number {
  const s = settings?.find((x) => x.key === K.maxOverrideMinutes);
  const n = s ? Number(s.effective) : NaN;
  return Number.isFinite(n) ? n : 240;
}

// ── Settings: per-symbol overrides ──────────────────────────────────────────────────────────

/** `inherit` = the global setting (null on the wire). */
export type TriState = 'inherit' | 'on' | 'off';

export interface SymbolOverrideDraft {
  symbol: string;
  enabled: TriState;
  /** Blank = inherit (the computed bound). */
  maxDivergence: string;
  /** Remove both overrides (back to the global values). */
  clear: boolean;
  /** Added in this session (not on the engine yet). */
  isNew: boolean;
}

export function toTriState(v: boolean | null | undefined): TriState {
  return v === null || v === undefined ? 'inherit' : v ? 'on' : 'off';
}

export function overrideDrafts(rows: readonly FallbackSymbolOverride[]): SymbolOverrideDraft[] {
  return rows.map((o) => ({
    symbol: o.symbol,
    enabled: toTriState(o.enabled),
    maxDivergence: o.maxDivergencePips === null ? '' : String(o.maxDivergencePips),
    clear: false,
    isNew: false,
  }));
}

export interface OverridePlan {
  changes: FallbackSymbolOverrideChange[];
  problems: string[];
  /** Symbols whose change loosens their bound (a wider bound, or clearing one) — risk.loosen + cooling-off. */
  loosening: string[];
}

/**
 * The per-symbol changes a save would send. The engine sets a field or leaves it (null = leave), and `clear`
 * removes BOTH: so one field cannot go back to "inherit" while the other stays set in the same save — say so.
 * A bound must lie in 0.1-`capPips` (the effective DivergenceCapPips after the save; the engine refuses above it).
 * The per-symbol bound is a risk-sensitive guard (lower is tighter, no row = the 25-pip hard cap): raising one or
 * clearing one loosens it. Loosening changes go last, as in `planSettings`.
 */
export function planOverrides(
  original: readonly FallbackSymbolOverride[],
  drafts: readonly SymbolOverrideDraft[],
  capPips = MAX_BOUND_PIPS,
): OverridePlan {
  const plain: FallbackSymbolOverrideChange[] = [];
  const loose: FallbackSymbolOverrideChange[] = [];
  const problems: string[] = [];
  const bySymbol = new Map(original.map((o) => [o.symbol, o]));
  const seen = new Set<string>();
  for (const d of drafts) {
    const symbol = normSymbol(d.symbol);
    if (d.isNew && !symbol && d.enabled === 'inherit' && !d.maxDivergence.trim()) continue; // an empty new row
    if (!SYMBOL_PATTERN.test(symbol)) {
      problems.push(`${symbol || 'A new row'}: the symbol must be 1-10 letters or digits.`);
      continue;
    }
    if (seen.has(symbol)) {
      problems.push(`${symbol} appears more than once.`);
      continue;
    }
    seen.add(symbol);
    const before = d.isNew ? undefined : bySymbol.get(symbol);
    const prevEnabled = before?.enabled ?? null;
    const prevMax = before?.maxDivergencePips ?? null;
    if (d.clear) {
      if (before) (prevMax !== null ? loose : plain).push({ symbol, clear: true });
      continue;
    }
    const maxText = d.maxDivergence.trim();
    let max: number | null = null;
    if (maxText) {
      max = parseNumber(maxText, false);
      // Only a bound being SENT is checked against the cap (as the engine does): an untouched row above a lowered cap
      // is the engine's to cap, and must not block the rest of the save.
      if (max === null || (max !== prevMax && (max < 0.1 || max > capPips))) {
        problems.push(
          `${symbol}: the divergence bound must be a number from 0.1 to ${capPips} pips — DivergenceCapPips (blank = computed).`,
        );
        continue;
      }
    }
    const enabled = d.enabled === 'inherit' ? null : d.enabled === 'on';
    if (enabled === prevEnabled && max === prevMax) continue;
    if (enabled === null && max === null) {
      // Both back to inherit: that is a clear (nothing to clear for a row the engine does not have).
      if (before) (prevMax !== null ? loose : plain).push({ symbol, clear: true });
      continue;
    }
    if ((enabled === null && prevEnabled !== null) || (max === null && prevMax !== null)) {
      problems.push(
        `${symbol}: one override cannot go back to "inherit" while the other stays set — clear the symbol (both), save, then set the other again.`,
      );
      continue;
    }
    const change: FallbackSymbolOverrideChange = { symbol };
    if (enabled !== null && enabled !== prevEnabled) change.enabled = enabled;
    if (max !== null && max !== prevMax) change.maxDivergencePips = max;
    const widens =
      change.maxDivergencePips !== undefined &&
      change.maxDivergencePips > (prevMax ?? MAX_BOUND_PIPS);
    (widens ? loose : plain).push(change);
  }
  return { changes: [...plain, ...loose], problems, loosening: loose.map((c) => c.symbol) };
}

// ── Errors ──────────────────────────────────────────────────────────────────────────────────

/** The engine envelope of a failed call: an ApiError's `response`, or an HttpErrorResponse's body. */
export function envelopeOf<T = unknown>(
  err: unknown,
): { data: T | null; message: string | null; responseCode: string | null } | null {
  const e = err as { response?: unknown; error?: unknown } | null;
  const candidate = (e?.response ?? e?.error) as
    | { data?: T | null; message?: string | null; responseCode?: string | null; status?: unknown }
    | null
    | undefined;
  if (!candidate || typeof candidate !== 'object' || !('status' in candidate)) return null;
  return {
    data: candidate.data ?? null,
    message: candidate.message ?? null,
    responseCode: candidate.responseCode ?? null,
  };
}

/**
 * How an access decision interrupted a settings save (engine `AccessDecisionResponses`): `refused` (403 `-403`, e.g.
 * loosening a guard without risk.loosen), `step-up` (401 `-401-stepup`: a fresh MFA sign-in, which the console's
 * interceptor already started) or `approval` (202 `-202-approval`: parked for a second person — accepted, NOT a
 * failure). Null for anything else. The engine writes the keys one by one and the decision stops the batch where it
 * happened: keys before it are written, keys after it are not.
 */
export function saveInterruption(
  err: unknown,
): { kind: 'refused' | 'step-up' | 'approval'; message: string | null } | null {
  const e = err as { status?: unknown; code?: unknown } | null;
  const env = envelopeOf(err);
  const code = env?.responseCode ?? (typeof e?.code === 'string' ? e.code : null);
  const message = env?.message ?? null;
  if (code === AuthResponseCode.ApprovalPending) return { kind: 'approval', message };
  if (code === AuthResponseCode.StepUp) return { kind: 'step-up', message };
  if (e?.status === 403 || code === '-403') return { kind: 'refused', message };
  return null;
}

/** "Applied", "Unchanged", "Queued for cooling-off", "Refused". */
export function outcomeLabel(o: { applied: boolean; outcome: string | null }): {
  label: string;
  tone: Tone;
} {
  if (o.outcome === 'QueuedForCoolingOff') return { label: 'Queued for cooling-off', tone: 'warn' };
  if (o.outcome === 'Unchanged') return { label: 'Unchanged', tone: '' };
  if (o.applied) return { label: 'Applied', tone: 'ok' };
  return { label: 'Refused', tone: 'bad' };
}
