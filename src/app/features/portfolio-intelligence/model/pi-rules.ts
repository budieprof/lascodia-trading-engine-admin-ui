/**
 * The account rule-set editor's pure logic (`PUT portfolio-intelligence/accounts/{id}/rules`, `portfolio.manage`). The
 * problems MIRROR the engine (`AccountObjectiveService.ValidateRules` + `UpdateAccountRulesCommandValidator`, feat/ri
 * 40d239e87) so a refusal is caught in place; the engine stays the authority (its `-11` message is shown as written).
 * A null rule means "not declared", never "no limit": clearing a field undeclares it.
 */
import type {
  AccountRuleSetView,
  AccountRulesDocument,
  DayOfWeekName,
  TradingWindowRule,
} from '../types/pi.types';

export const RULES_CONFIRM_WORD = 'RULES';
export const TRAILING_BASES = ['Equity', 'Balance'] as const;
export const TRAILING_MODES = ['Static', 'Trailing'] as const;
/** `PropDailyLossReference` names (the engine stores the string as given). */
export const DAILY_LOSS_REFERENCES = [
  'StartOfDayBalance',
  'StartOfDayEquity',
  'HigherOfBalanceAndEquity',
] as const;
export const DAYS: readonly DayOfWeekName[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** MIRRORS `PropRuleValidation.ParseTime`: `hh:mm` or `h:mm`, 00:00 ≤ t < 24:00. */
export function isClockTime(v: string | null | undefined): boolean {
  const m = /^(\d{1,2}):(\d{2})$/.exec((v ?? '').trim());
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

let zones: Set<string> | null | undefined;
function zoneSet(): Set<string> | null {
  if (zones !== undefined) return zones;
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    zones = intl.supportedValuesOf ? new Set(intl.supportedValuesOf('timeZone')) : null;
  } catch {
    zones = null;
  }
  return zones;
}

/**
 * The zone ids the browser knows, sorted, for the editor's zone PICKER (a `<datalist>` under the free-text box — any id
 * the engine accepts can still be typed). `UTC` first. Empty where the browser cannot list zones.
 */
export function knownZones(): string[] {
  const all = zoneSet();
  if (!all) return ['UTC'];
  return ['UTC', ...[...all].filter((z) => z !== 'UTC').sort()];
}

/**
 * MIRRORS `PropRuleValidation.FindZone`: `UTC` (any case) or a system zone id. The browser's IANA list stands in for the
 * server's; where the browser cannot list zones, any well-formed id passes and the engine decides.
 */
export function isKnownZone(v: string | null | undefined): boolean {
  const z = (v ?? '').trim();
  if (!z) return false;
  if (z.toUpperCase() === 'UTC') return true;
  const all = zoneSet();
  if (!all) return /^[A-Za-z_+\-/0-9]+$/.test(z);
  if (all.has(z)) return true;
  try {
    // Aliases (e.g. `Europe/Kiev`, `Etc/GMT+1`) are valid without being in the canonical list.
    new Intl.DateTimeFormat('en', { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

export interface RulesDraft {
  rules: AccountRulesDocument;
  clockZoneId: string;
}

export function draftOf(v: AccountRuleSetView): RulesDraft {
  const r = JSON.parse(JSON.stringify(v.rules)) as AccountRulesDocument;
  return {
    clockZoneId: v.clockZoneId,
    rules: {
      trailingLoss: r.trailingLoss ?? null,
      dailyReset: r.dailyReset ?? { localTime: '00:00', zoneId: v.clockZoneId },
      maxDailyLossPct: r.maxDailyLossPct ?? null,
      maxDailyLossAmount: r.maxDailyLossAmount ?? null,
      dailyLossReference: r.dailyLossReference ?? null,
      maxTotalLossPct: r.maxTotalLossPct ?? null,
      tradingWindows: r.tradingWindows ?? [],
      weekendHoldingAllowed: r.weekendHoldingAllowed ?? null,
      undeclaredRules: r.undeclaredRules ?? [],
      notes: r.notes ?? [],
    },
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** An `<input type=number>` gives null when empty, NaN-like strings when garbled: anything not a finite number is invalid. */
const badNumber = (v: unknown) => v !== null && v !== undefined && !isNum(v);

/** The engine's problems, in its words where it has them (the body the console would send is the draft as is). */
export function rulesProblems(d: RulesDraft | null): string[] {
  if (!d) return [];
  const p: string[] = [];
  const r = d.rules;
  const zone = d.clockZoneId.trim();
  if (!zone) p.push('Clock zone is required.');
  else if (zone.length > 64) p.push('Clock zone is at most 64 characters.');
  else if (!isKnownZone(zone)) p.push(`Clock zone '${zone}' is not a known time zone.`);
  if (!isClockTime(r.dailyReset.localTime)) p.push('Daily reset time must be HH:mm.');
  if (!isKnownZone(r.dailyReset.zoneId))
    p.push(`Daily reset zone '${r.dailyReset.zoneId}' is not a known time zone.`);
  for (const [v, label] of [
    [r.maxDailyLossPct, 'Max daily loss %'],
    [r.maxTotalLossPct, 'Max total loss %'],
  ] as const) {
    if (badNumber(v)) p.push(`${label} must be a number (or empty: not declared).`);
    else if (isNum(v) && (v < 0 || v > 100)) p.push(`${label} must be in [0, 100].`);
  }
  if (badNumber(r.maxDailyLossAmount))
    p.push('Max daily loss amount must be a number (or empty: not declared).');
  const t = r.trailingLoss;
  if (
    t &&
    (!isNum(t.pct) ||
      t.pct <= 0 ||
      t.pct > 100 ||
      !TRAILING_BASES.includes(t.basis as never) ||
      !TRAILING_MODES.includes(t.mode as never))
  )
    p.push(
      'Trailing loss needs a % in (0, 100], basis Equity or Balance and mode Static or Trailing.',
    );
  r.tradingWindows.forEach((w, i) => {
    if (!isClockTime(w.fromLocal) || !isClockTime(w.toLocal))
      p.push(`Trading window ${i + 1}: from and to must be HH:mm.`);
  });
  return p;
}

export interface RulesChange {
  path: string;
  before: string;
  after: string;
}

const show = (v: unknown): string =>
  v === null || v === undefined ? 'not declared' : typeof v === 'string' ? v : JSON.stringify(v);
const windowText = (w: TradingWindowRule[]) =>
  w.length
    ? w.map((x) => `${x.day ?? 'every day'} ${x.fromLocal}–${x.toLocal}`).join(', ')
    : 'none';

/** What the next version changes, field by field (an empty list = nothing to write). */
export function rulesDiff(base: AccountRuleSetView, d: RulesDraft): RulesChange[] {
  const out: RulesChange[] = [];
  const a = draftOf(base);
  const push = (path: string, x: unknown, y: unknown) => {
    if (show(x) !== show(y)) out.push({ path, before: show(x), after: show(y) });
  };
  push('clockZoneId', a.clockZoneId, d.clockZoneId.trim());
  push('dailyReset.localTime', a.rules.dailyReset.localTime, d.rules.dailyReset.localTime);
  push('dailyReset.zoneId', a.rules.dailyReset.zoneId, d.rules.dailyReset.zoneId);
  push('trailingLoss', a.rules.trailingLoss, d.rules.trailingLoss);
  push('maxDailyLossPct', a.rules.maxDailyLossPct, d.rules.maxDailyLossPct);
  push('maxDailyLossAmount', a.rules.maxDailyLossAmount, d.rules.maxDailyLossAmount);
  push('dailyLossReference', a.rules.dailyLossReference, d.rules.dailyLossReference);
  push('maxTotalLossPct', a.rules.maxTotalLossPct, d.rules.maxTotalLossPct);
  if (windowText(a.rules.tradingWindows) !== windowText(d.rules.tradingWindows))
    out.push({
      path: 'tradingWindows',
      before: windowText(a.rules.tradingWindows),
      after: windowText(d.rules.tradingWindows),
    });
  push('weekendHoldingAllowed', a.rules.weekendHoldingAllowed, d.rules.weekendHoldingAllowed);
  push(
    'undeclaredRules',
    a.rules.undeclaredRules.join(', ') || null,
    d.rules.undeclaredRules.join(', ') || null,
  );
  push('notes', a.rules.notes.join(' | ') || null, d.rules.notes.join(' | ') || null);
  return out;
}

/** Lines of a textarea → a trimmed list without blanks. */
export function linesOf(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The PUT body: trimmed zones and times, the version the editor read (0 when only the derived rule set exists). */
export function rulesBody(base: AccountRuleSetView, d: RulesDraft, reason: string) {
  return {
    rules: {
      ...d.rules,
      dailyReset: {
        localTime: d.rules.dailyReset.localTime.trim(),
        zoneId: d.rules.dailyReset.zoneId.trim(),
      },
      tradingWindows: d.rules.tradingWindows.map((w) => ({
        day: w.day || null,
        fromLocal: w.fromLocal.trim(),
        toLocal: w.toLocal.trim(),
      })),
    },
    clockZoneId: d.clockZoneId.trim(),
    reason: reason.trim() || null,
    expectedVersion: base.persisted ? base.version : 0,
  };
}
