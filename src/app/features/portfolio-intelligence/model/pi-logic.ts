/**
 * Portfolio Intelligence PI-1 decisions, pure (specs drive them directly): UTC wording, the timeline's derived series on
 * its ONE declared clock, opportunity filters and paging, the objective validator (MIRRORS the engine's
 * `AccountObjectiveService.Validate` — keep them in step), the objective diff, the cost-model mismatch label (MIRRORS
 * `AccountCostModelService.Label`), statistic availability and the comparison refusal (MIRRORS
 * `StatisticProvenance.CanCompare`), and which views a realtime tickle concerns.
 *
 * Nothing here invents a number: a missing balance stays missing (a gap in a series, never zero), and every period the
 * engine marked unavailable is shown as unavailable with its reason.
 */
import { utcStamp } from '@shared/components/research-kit';
import { typedMatches } from '@shared/components/typed-confirm/typed-matches';

import type {
  AccountCostModelView,
  AccountObjectiveDocument,
  AccountReconciliationReport,
  AvailabilityCountsView,
  MemberCostModelView,
  MemberVersionView,
  OpportunityRecordView,
  OpportunityStage,
  PeriodAvailability,
  PortfolioActivityEvent,
  PortfolioDocumentSource,
  PortfolioIntelligencePauseStatusDto,
  PortfolioIntelligenceStatusDto,
  PortfolioStatisticDto,
  StatisticClock,
  TimelineDayView,
} from '../types/pi.types';

// ── Time: every time on screen is UTC and says so ──

/** `2026-12-17 14:05 UTC` (the engine's times are UTC; the label is never dropped). */
export function utc(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** `2026-12-17` (a trading day / calendar date — the clock it belongs to is labelled beside it). */
export function utcDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

/** An ISO instant `days` before `to` (default now), for window pickers. */
export function daysBefore(days: number, to: Date = new Date()): string {
  return new Date(to.getTime() - days * 86_400_000).toISOString();
}

/** `YYYY-MM-DD` (a date input's value, read as UTC midnight) → ISO, or null. */
export function dateInputToIso(value: string | null | undefined, endOfDay = false): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return `${value}T${endOfDay ? '23:59:59' : '00:00:00'}Z`;
}

export function money(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const s = value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}

export function signedMoney(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return (value > 0 ? '+' : '') + money(value, currency);
}

export function pct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function lots(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(2);
}

// ── Clocks (FR-P03) ──

export const CLOCK_LABEL: Record<StatisticClock, string> = {
  UtcDay: 'UTC calendar day (00:00 UTC roll)',
  NewYork1700: 'New York trading day (17:00 America/New_York roll, DST-aware)',
  Session: 'trading session',
  Instant: 'instant (no aggregation)',
};

/** The clock's words: the engine's description when it sent one, else the console's copy of `Describe`. */
export function clockLabel(clock: StatisticClock | string, description?: string | null): string {
  if (description && description.trim()) return description;
  return CLOCK_LABEL[clock as StatisticClock] ?? String(clock);
}

// ── Labels ──

export const SOURCE_LABEL: Record<PortfolioDocumentSource, string> = {
  DerivedDefault: 'Derived default (from the risk profile)',
  Person: 'Set by a person',
  PropProgram: 'From the prop programme',
};

export function sourceLabel(source: string): string {
  return SOURCE_LABEL[source as PortfolioDocumentSource] ?? source;
}

export const STAGE_TONE: Record<OpportunityStage, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  Eligible: 'info',
  Rejected: 'bad',
  Blocked: 'warn',
  Submitted: 'info',
  Filled: 'ok',
};

export const AVAILABILITY_LABEL: Record<PeriodAvailability, string> = {
  Observed: 'observed',
  FeedUnavailable: 'feed unavailable',
  StrategyDisabled: 'strategy disabled',
  NotYetExisting: 'did not exist yet',
  BeforeCapture: 'before capture started',
};

export function availabilityLabel(a: string): string {
  return AVAILABILITY_LABEL[a as PeriodAvailability] ?? a;
}

// ── The timeline (FR-P02) on its one clock ──

export interface TimelinePoint {
  day: string;
  equity: number | null;
  balance: number | null;
  /** Underwater: equity below its running peak, in percent (≤ 0). Null where equity is missing. */
  underwaterPct: number | null;
  marginUsed: number | null;
  commission: number;
  swap: number;
  costs: number;
  netResult: number;
  /** Lots of the day's allocation. Null (a GAP) when the day's opportunities are unknown or no signal reached the
   * allocator — never drawn as zero lots. */
  intended: number | null;
  permitted: number | null;
  realised: number | null;
  /** Why the day has no allocation (`allocationGapText`), only when it has none. */
  allocationGap?: string;
  /** Null when the day's opportunity stream is unknown (`FeedUnavailable` / `NotYetExisting`). */
  rejected: number | null;
  blocked: number | null;
  /** Data sources that were NOT observed this day (balances, risk snapshots, opportunities). */
  gaps: string[];
}

/**
 * The derived per-day series. The underwater line is measured from the running peak of the equity the engine
 * observed; a day without an equity is a GAP (null), never a zero, and does not move the peak.
 */
export function timelinePoints(days: readonly TimelineDayView[]): TimelinePoint[] {
  let peak: number | null = null;
  return days.map((d) => {
    const eq = d.equity ?? null;
    let under: number | null = null;
    if (eq !== null) {
      peak = peak === null ? eq : Math.max(peak, eq);
      under = peak > 0 ? ((eq - peak) / peak) * 100 : 0;
    }
    const gaps: string[] = [];
    const a = d.availability;
    if (a) {
      if (a.balances !== 'Observed') gaps.push(`balances: ${availabilityLabel(a.balances)}`);
      if (a.riskSnapshots !== 'Observed')
        gaps.push(`risk snapshots: ${availabilityLabel(a.riskSnapshots)}`);
      if (a.opportunities !== 'Observed')
        gaps.push(`opportunities: ${availabilityLabel(a.opportunities)}`);
    }
    return {
      day: utcDate(d.day),
      equity: eq,
      balance: d.balance ?? null,
      underwaterPct: under,
      marginUsed: d.marginUsed ?? null,
      commission: d.commission,
      swap: d.swap,
      costs: d.commission + d.swap,
      netResult: d.netResult,
      ...dayAllocation(d),
      ...(allocationGapText(d) ? { allocationGap: allocationGapText(d)! } : {}),
      rejected: opportunitiesKnown(d) ? (d.opportunities?.rejected ?? null) : null,
      blocked: opportunitiesKnown(d) ? (d.opportunities?.blocked ?? null) : null,
      gaps,
    };
  });
}

/**
 * Whether the day's opportunity counts are evidence. `Observed` = the captured stream; `BeforeCapture` = the engine
 * counted the Tier-2 attempt rows (still evidence). `FeedUnavailable` / `NotYetExisting` (or no availability) = unknown.
 */
export function opportunitiesKnown(d: TimelineDayView): boolean {
  const a = d.availability?.opportunities;
  return (a === 'Observed' || a === 'BeforeCapture') && !!d.opportunities;
}

/**
 * The day's allocation lots, or nulls (a gap). The engine's `allocation.state` decides (contract §14): `noAttempts`
 * (nothing was offered) and `attemptsWithoutAllocation` (attempts carried no allocation decision) are a gap — no
 * allocation recorded, never "0 lots" —, `allocated` gives the lots. `unknown` / absent (a day built before the counts
 * existed, or an older engine) falls back to the derivation from the day's opportunities: unknown opportunities, or no
 * signal that reached the allocator and nothing filled, is a gap.
 */
export function dayAllocation(d: TimelineDayView): {
  intended: number | null;
  permitted: number | null;
  realised: number | null;
} {
  const a = d.allocation;
  const o = d.opportunities;
  const none = { intended: null, permitted: null, realised: null };
  if (!a) return none;
  switch (a.state) {
    case 'noAttempts':
    case 'attemptsWithoutAllocation':
      return none;
    case 'allocated':
      return { intended: a.intendedLots, permitted: a.permittedLots, realised: a.realisedLots };
  }
  if (!opportunitiesKnown(d)) return none;
  const signals = (o?.submitted ?? 0) + (o?.rejected ?? 0) + (o?.blocked ?? 0) + (o?.filled ?? 0);
  if (signals === 0 && !a.intendedLots && !a.permittedLots && !a.realisedLots) return none;
  return { intended: a.intendedLots, permitted: a.permittedLots, realised: a.realisedLots };
}

/** The deepest underwater point (null when no equity was observed). */
export function maxUnderwater(points: readonly TimelinePoint[]): number | null {
  let worst: number | null = null;
  for (const p of points)
    if (p.underwaterPct !== null)
      worst = worst === null ? p.underwaterPct : Math.min(worst, p.underwaterPct);
  return worst;
}

/** Rejected / blocked counts by reason over the window, largest first. */
export function refusalTotals(
  days: readonly TimelineDayView[],
): { reason: string; count: number }[] {
  const m = new Map<string, number>();
  for (const d of days)
    for (const [k, v] of Object.entries(d.refusals ?? {})) m.set(k, (m.get(k) ?? 0) + (v ?? 0));
  return [...m.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

/** Every currency with exposure on any day, sorted. */
export function exposureCurrencies(days: readonly TimelineDayView[]): string[] {
  const s = new Set<string>();
  for (const d of days) for (const e of d.exposure ?? []) s.add(e.currency);
  return [...s].sort();
}

/** Net exposure of `currency` on each day (null when the day had no exposure row for it — not zero). */
export function exposureSeries(
  days: readonly TimelineDayView[],
  currency: string,
): (number | null)[] {
  return days.map((d) => d.exposure?.find((e) => e.currency === currency)?.net ?? null);
}

/** Why a day has no allocation, in words (for the timeline table / tooltip); null when the lots are the record. */
export function allocationGapText(d: TimelineDayView): string | null {
  const st = d.allocation?.state;
  if (st === 'noAttempts') return 'no allocation recorded — nothing was offered that day';
  if (st === 'attemptsWithoutAllocation')
    return `no allocation recorded — ${d.allocation?.attempts ?? 'the'} attempt(s) carried no allocation decision`;
  if (st === 'allocated') return null;
  return dayAllocation(d).intended === null ? 'no allocation recorded' : null;
}

/** Window totals for the headline tiles. */
export function timelineTotals(days: readonly TimelineDayView[]): {
  net: number;
  commission: number;
  swap: number;
  cashFlow: number;
  rejected: number;
  blocked: number;
  submitted: number;
  filled: number;
  eligible: number;
  daysWithGaps: number;
} {
  const t = {
    net: 0,
    commission: 0,
    swap: 0,
    cashFlow: 0,
    rejected: 0,
    blocked: 0,
    submitted: 0,
    filled: 0,
    eligible: 0,
    daysWithGaps: 0,
  };
  for (const d of days) {
    t.net += d.netResult;
    t.commission += d.commission;
    t.swap += d.swap;
    t.cashFlow += d.cashFlow;
    t.rejected += d.opportunities?.rejected ?? 0;
    t.blocked += d.opportunities?.blocked ?? 0;
    t.submitted += d.opportunities?.submitted ?? 0;
    t.filled += d.opportunities?.filled ?? 0;
    t.eligible += d.opportunities?.eligible ?? 0;
    const a = d.availability;
    if (
      a &&
      (a.balances !== 'Observed' ||
        a.riskSnapshots !== 'Observed' ||
        a.opportunities !== 'Observed')
    )
      t.daysWithGaps++;
  }
  return t;
}

/** `EURUSD H1 · s{strategy} r{revision}` for a member version. */
export function memberLabel(m: MemberVersionView): string {
  return `Strategy #${m.strategyId} · ${m.symbol} ${m.timeframe} · rev ${m.revision}`;
}

/** Member versions in force on a day (`memberVersionIds` of the day). */
export function membersOn(
  day: TimelineDayView,
  members: readonly MemberVersionView[],
): MemberVersionView[] {
  const ids = new Set(day.memberVersionIds ?? []);
  return members.filter((m) => ids.has(m.id));
}

// ── Opportunity stream explorer ──

export interface OpportunityFilter {
  symbol: string;
  strategyId: string;
  reason: string;
  origin: string;
  site: string;
}

export const EMPTY_FILTER: OpportunityFilter = {
  symbol: '',
  strategyId: '',
  reason: '',
  origin: '',
  site: '',
};

/** Client-side filters over the window the engine returned (stage + window are server-side). */
export function filterOpportunities(
  records: readonly OpportunityRecordView[],
  f: OpportunityFilter,
): OpportunityRecordView[] {
  const sym = f.symbol.trim().toUpperCase();
  const strat = f.strategyId.trim();
  const reason = f.reason.trim().toLowerCase();
  return records.filter(
    (r) =>
      (!sym || (r.symbol ?? '').toUpperCase().includes(sym)) &&
      (!strat || String(r.strategyId ?? '') === strat) &&
      (!reason ||
        (r.reasonKey ?? '').toLowerCase().includes(reason) ||
        (r.reason ?? '').toLowerCase().includes(reason)) &&
      (!f.origin || r.origin === f.origin) &&
      (!f.site || r.site === f.site),
  );
}

export function stageCounts(
  records: readonly OpportunityRecordView[],
): Record<OpportunityStage, number> {
  const c: Record<OpportunityStage, number> = {
    Eligible: 0,
    Rejected: 0,
    Blocked: 0,
    Submitted: 0,
    Filled: 0,
  };
  for (const r of records) if (r.stage in c) c[r.stage]++;
  return c;
}

export interface Page<T> {
  rows: T[];
  page: number;
  pages: number;
  total: number;
  from: number;
  to: number;
}

/** One page (1-based) of `list`; an out-of-range page is clamped. */
export function pageOf<T>(list: readonly T[], page: number, size: number): Page<T> {
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  const rows = list.slice(start, start + size);
  return { rows, page: p, pages, total, from: total ? start + 1 : 0, to: start + rows.length };
}

/** The reason in words: the engine's sentence, else its key. */
export function reasonText(r: Pick<OpportunityRecordView, 'reason' | 'reasonKey'>): string {
  return r.reason?.trim() || r.reasonKey || '';
}

// ── Objective (FR-P01) ──

const LEVELS = ['P0', 'P1', 'P2', 'P3'];
const ACTIONS = ['simulate', 'shadow', 'apply'];

/** MIRRORS `AccountObjectiveService.Validate` (engine): the same checks, the same words. */
export function objectiveProblems(d: AccountObjectiveDocument | null | undefined): string[] {
  const problems: string[] = [];
  if (!d) return ['document is required'];
  if (!d.purpose || !d.purpose.trim()) problems.push('purpose is required');
  if ((d.purpose?.length ?? 0) > 500) problems.push('purpose is at most 500 characters');
  const e = d.evaluation;
  if (!e) problems.push('evaluation is required');
  else {
    if (
      !Number.isFinite(e.horizonTradingDays) ||
      e.horizonTradingDays < 1 ||
      e.horizonTradingDays > 2520
    )
      problems.push('evaluation.horizonTradingDays must be in [1, 2520]');
    if (
      !Number.isFinite(e.minimumWorthwhileChangePctOfEquity) ||
      e.minimumWorthwhileChangePctOfEquity < 0 ||
      e.minimumWorthwhileChangePctOfEquity > 100
    )
      problems.push('evaluation.minimumWorthwhileChangePctOfEquity must be in [0, 100]');
    if (
      !Number.isFinite(e.acceptableUncertainty) ||
      e.acceptableUncertainty < 0 ||
      e.acceptableUncertainty > 1
    )
      problems.push('evaluation.acceptableUncertainty must be in [0, 1]');
    if (!e.primaryMeasure || !e.primaryMeasure.trim())
      problems.push('evaluation.primaryMeasure is required');
  }
  const c = d.changeAllowance;
  if (!c) problems.push('changeAllowance is required');
  else {
    if (
      !Number.isFinite(c.maxChangesPerHorizon) ||
      c.maxChangesPerHorizon < 0 ||
      c.maxChangesPerHorizon > 1000
    )
      problems.push('changeAllowance.maxChangesPerHorizon must be in [0, 1000]');
    if (
      !Number.isFinite(c.maxTurnoverPctPerChange) ||
      c.maxTurnoverPctPerChange < 0 ||
      c.maxTurnoverPctPerChange > 100
    )
      problems.push('changeAllowance.maxTurnoverPctPerChange must be in [0, 100]');
    if (!LEVELS.includes(c.maxLevel))
      problems.push('changeAllowance.maxLevel must be P0, P1, P2 or P3');
    for (const a of c.eligibleActions ?? [])
      if (!ACTIONS.includes(a))
        problems.push(`changeAllowance.eligibleActions: '${a}' is not simulate, shadow or apply`);
  }
  if (!d.scope) problems.push('scope is required');
  if (!d.hardConstraints) problems.push('hardConstraints is required');
  if (!d.failureBehaviour) problems.push('failureBehaviour is required');
  return problems;
}

export interface FieldChange {
  path: string;
  before: string;
  after: string;
}

function flat(value: unknown, prefix: string, out: Map<string, string>): void {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      flat(v, prefix ? `${prefix}.${k}` : k, out);
    return;
  }
  out.set(
    prefix,
    Array.isArray(value)
      ? value.join(', ')
      : value === null || value === undefined
        ? '—'
        : String(value),
  );
}

/** Every leaf that differs between two objective documents (what the confirmation shows). */
export function objectiveDiff(
  a: AccountObjectiveDocument,
  b: AccountObjectiveDocument,
): FieldChange[] {
  const x = new Map<string, string>();
  const y = new Map<string, string>();
  flat(a, '', x);
  flat(b, '', y);
  const keys = [...new Set([...x.keys(), ...y.keys()])].sort();
  return keys
    .filter((k) => (x.get(k) ?? '—') !== (y.get(k) ?? '—'))
    .map((k) => ({ path: k, before: x.get(k) ?? '—', after: y.get(k) ?? '—' }));
}

/** The typed-confirmation rule, shared with `app-typed-confirm` (one implementation for RI and PI). */
export { typedMatches };

/**
 * The typed-word line of a confirmation, shown only once something WRONG has been typed — never as an error on
 * opening (the RI rule). The dialog stays disabled meanwhile through `typedBlocked` (`app-rs-reason-dialog [blocked]`).
 */
export function typedWordProblems(typed: string | null | undefined, word: string): string[] {
  return (typed ?? '').trim() !== '' && !typedMatches(typed, word)
    ? [`Type ${word} to confirm.`]
    : [];
}

/** True while the typed word does not match: the confirm button stays disabled without printing a problem. */
export function typedBlocked(typed: string | null | undefined, word: string): boolean {
  return !typedMatches(typed, word);
}

export const OBJECTIVE_CONFIRM_WORD = 'CHANGE';

/** A stale write (`-409`): someone else wrote a version since this one was read. */
export function isVersionConflict(code: string | null | undefined): boolean {
  return code === '-409';
}

/** Deep copy of a document for an editor (no shared references with the view). */
export function cloneDocument(d: AccountObjectiveDocument): AccountObjectiveDocument {
  return JSON.parse(JSON.stringify(d)) as AccountObjectiveDocument;
}

// ── Cost model (§5.4, NFR-P05) ──

/** MIRRORS `AccountCostModelService.Label`: the label of a replay on another key (null when they agree). */
export function costMismatchLabel(
  accountKey: string,
  replayKey: string | null | undefined,
): string | null {
  if (replayKey === null || replayKey === undefined)
    return 'replay cost model unknown (no key): cannot back a P3 decision';
  if (accountKey === replayKey) return null;
  return `replayed on cost model '${replayKey}', not the account's '${accountKey}': labelled, cannot back a P3 decision`;
}

/** The label a member's evidence carries against the account's key (null when its evidence matches). */
export function memberMismatch(m: MemberCostModelView): string | null {
  if (m.matchesEvidenceKey) return null;
  if (!m.evidenceKey)
    return 'no backtest evidence carries a cost-model key for this member: replay cost model unknown (no key): cannot back a P3 decision';
  return costMismatchLabel(m.costModelKey, m.evidenceKey);
}

export function costMismatchCount(view: AccountCostModelView | null | undefined): number {
  return (view?.members ?? []).filter((m) => !m.matchesEvidenceKey).length;
}

// ── Reconciliation (FR-P04) ──

export function reconciliationTone(status: string): 'ok' | 'warn' | 'bad' {
  return status === 'Reconciled' ? 'ok' : status === 'Incomplete' ? 'warn' : 'bad';
}

/** Labelled (unmatched) trades grouped by their label, largest group first. */
export function tradeLabels(
  report: AccountReconciliationReport,
): { label: string; count: number; net: number }[] {
  const m = new Map<string, { count: number; net: number }>();
  for (const t of report.trades) {
    if (t.matched) continue;
    const k = t.label ?? 'unlabelled';
    const g = m.get(k) ?? { count: 0, net: 0 };
    g.count++;
    g.net += t.netResult;
    m.set(k, g);
  }
  return [...m.entries()].map(([label, g]) => ({ label, ...g })).sort((a, b) => b.count - a.count);
}

// ── Statistics (FR-P03) ──

export interface StatisticAvailability {
  counts: AvailabilityCountsView | null;
  refusal: string | null;
}

/** The stored availability JSON (`{ availability: {...}, refusal }`), read defensively. */
export function statisticAvailability(
  dto: Pick<PortfolioStatisticDto, 'availability'>,
): StatisticAvailability {
  const raw = dto.availability as Record<string, unknown> | null | undefined;
  if (!raw || typeof raw !== 'object') return { counts: null, refusal: null };
  const inner = (raw['availability'] ?? raw['Availability'] ?? null) as Record<
    string,
    unknown
  > | null;
  const num = (o: Record<string, unknown> | null, k: string): number => {
    if (!o) return 0;
    const v = o[k] ?? o[k.charAt(0).toUpperCase() + k.slice(1)];
    return typeof v === 'number' ? v : 0;
  };
  const counts: AvailabilityCountsView | null = inner
    ? {
        observed: num(inner, 'observed'),
        genuineZero: num(inner, 'genuineZero'),
        feedUnavailable: num(inner, 'feedUnavailable'),
        strategyDisabled: num(inner, 'strategyDisabled'),
        notYetExisting: num(inner, 'notYetExisting'),
        beforeCapture: num(inner, 'beforeCapture'),
      }
    : null;
  if (counts) {
    counts.missing =
      counts.feedUnavailable +
      counts.strategyDisabled +
      counts.notYetExisting +
      counts.beforeCapture;
    counts.total = counts.observed + counts.missing;
  }
  const refusal = raw['refusal'] ?? raw['Refusal'];
  return { counts, refusal: typeof refusal === 'string' && refusal.trim() ? refusal : null };
}

export interface ComparisonVerdict {
  allowed: boolean;
  refusalReason: string | null;
  mismatches: string[];
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/**
 * MIRRORS `StatisticProvenance.CanCompare` on what the statistic DTO carries. The DTO has the population's description
 * but not its kind, so the console compares the descriptions — stricter than the engine, never looser.
 */
export function canCompareStatistics(
  a: PortfolioStatisticDto,
  b: PortfolioStatisticDto,
): ComparisonVerdict {
  const m: string[] = [];
  if (a.clock !== b.clock)
    m.push(
      `clock: ${a.name} is aggregated per ${clockLabel(a.clock)}, ${b.name} per ${clockLabel(b.clock)}`,
    );
  if (!same(a.population, b.population))
    m.push(`population: ${a.name} counts ${a.population}, ${b.name} counts ${b.population}`);
  if (!same(a.units, b.units)) m.push(`units: ${a.name} is in ${a.units}, ${b.name} in ${b.units}`);
  if (!same(a.currency, b.currency))
    m.push(
      `currency: ${a.name} is in ${a.currency ?? 'no currency'}, ${b.name} in ${b.currency ?? 'no currency'}`,
    );
  if (!same(a.denominator, b.denominator))
    m.push(`denominator: ${a.name} divides by ${a.denominator}, ${b.name} by ${b.denominator}`);
  if (a.missingTreatment !== b.missingTreatment)
    m.push(
      `missing data: ${a.name} treats missing periods as ${a.missingTreatment}, ${b.name} as ${b.missingTreatment}`,
    );
  if (
    a.windowFromUtc &&
    b.windowFromUtc &&
    (a.windowFromUtc !== b.windowFromUtc || a.windowToUtc !== b.windowToUtc)
  )
    m.push(
      `window: ${a.name} covers ${utcDate(a.windowFromUtc)} → ${utcDate(a.windowToUtc)}, ${b.name} covers ${utcDate(b.windowFromUtc)} → ${utcDate(b.windowToUtc)}`,
    );
  if (!m.length) return { allowed: true, refusalReason: null, mismatches: [] };
  return {
    allowed: false,
    refusalReason: `Refused: ${a.name} and ${b.name} cannot be compared — ${m.join('; ')}.`,
    mismatches: m,
  };
}

// ── Realtime: which views a tickle concerns ──

export type PiView =
  | 'objective'
  | 'timeline'
  | 'opportunities'
  | 'costModel'
  | 'reconciliation'
  | 'comparisons'
  | 'admin'
  | 'policies'
  | 'stress'
  | 'groups'
  | 'capacity'
  | 'observations'
  | 'commissions'
  | 'proposals'
  | 'benchmark'
  | 'decisions'
  | 'scorecard'
  | 'authority'
  | 'applications'
  | 'allocation'
  | 'p3';

export const ALL_PI_VIEWS: PiView[] = [
  'objective',
  'timeline',
  'opportunities',
  'costModel',
  'reconciliation',
  'comparisons',
  'admin',
  'policies',
  'stress',
  'groups',
  'capacity',
  'observations',
  'commissions',
  'proposals',
  'benchmark',
  'decisions',
  'scorecard',
  'authority',
  'applications',
  'allocation',
  'p3',
];

/** The views a `portfolioIntelligenceActivity` kind concerns (unknown kinds refresh everything — safe). */
export function viewsOf(e: PortfolioActivityEvent): PiView[] {
  const k = e.kind ?? '';
  // PI-3: a policy revision made a saved comparison stale — both the comparison and the policy's counts move.
  if (k === 'comparison.invalidated') return ['comparisons', 'policies'];
  // PI-4 (engine feat/pi4 2be6cf64b): commission outcomes change the observation's "existing commission" too.
  if (k.startsWith('commission.')) return ['commissions', 'observations'];
  if (k.startsWith('proposal.')) return ['proposals', 'commissions'];
  if (k.startsWith('benchmark.')) return ['benchmark'];
  // PI-5 Observe: decisions, follow-ups and scores move the decision views and the scorecard; the P2 evaluator its view.
  if (k.startsWith('decision.')) return ['decisions', 'scorecard'];
  if (k === 'authority.evaluated') return ['authority'];
  // PI-6 Govern: an application changes a live account's allocation (and stamps the decision's AppliedAtUtc).
  if (k.startsWith('application.')) return ['applications', 'allocation', 'decisions'];
  if (k === 'authority.accountEvaluated') return ['p3'];
  if (k.startsWith('comparison.')) return ['comparisons'];
  switch (k) {
    case 'objective.versioned':
    case 'rules.versioned':
      return ['objective'];
    case 'member.changed':
      return ['timeline', 'costModel'];
    case 'timeline.updated':
      return ['timeline', 'opportunities', 'admin'];
    case 'reconciliation.completed':
      return ['reconciliation'];
    case 'admin.paused':
    case 'admin.resumed':
      // The kill switch: the admin page re-reads its state (every view re-reads anyway on the next poll).
      return ['admin'];
    // PI-3 Author kinds (engine feat/ri 112c19860, PI-1's history outbox).
    case 'policy.saved':
    case 'policy.statusChanged':
      return ['policies'];
    case 'groups.updated':
      return ['groups'];
    case 'capacity.updated':
      return ['capacity'];
    case 'stress.queued':
    case 'stress.completed':
      return ['stress'];
    case 'stream.captureStarted':
      // The organisation's first captured opportunity: coverage changes (history before it is unavailable).
      return ['opportunities', 'reconciliation', 'admin'];
    default:
      return ALL_PI_VIEWS;
  }
}

export function isActivityEvent(p: unknown): p is PortfolioActivityEvent {
  return !!p && typeof p === 'object' && typeof (p as PortfolioActivityEvent).kind === 'string';
}

/** Whether a push concerns the open account (an event without an account concerns every view of its kind). */
export function concernsAccount(e: PortfolioActivityEvent, accountId: number | null): boolean {
  if (accountId === null) return true;
  return (
    e.tradingAccountId === null ||
    e.tradingAccountId === undefined ||
    e.tradingAccountId === accountId
  );
}

/** A positive integer route parameter, or null. */
export function positiveId(value: string | null | undefined): number | null {
  if (!value || !/^[1-9]\d{0,17}$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

// ── Kill switch (engine pause / resume, feat/ri 18c6f1aa8) ──

export const PAUSE_CONFIRM_WORD = 'PAUSE';
export const RESUME_CONFIRM_WORD = 'RESUME';

export interface PauseSwitch {
  /** The engine reports a paused state, so it has the switch. */
  available: boolean;
  /** The EFFECTIVE state: work is stopped (this organisation's switch OR the platform-wide one). */
  paused: boolean;
  /** Why it is stopped: `global` wins over `tenant`; null while running. */
  scope: 'tenant' | 'global' | null;
  /** This organisation's own switch. */
  tenantPaused: boolean;
  /** The platform-wide switch. */
  globalPaused: boolean;
}

/**
 * Whether this engine has the pause switch (it sends `paused`) and its EFFECTIVE state. The engine's `paused` is the
 * organisation's own switch only; work stops when it OR `globalPaused` is on. `pause` (the effective state with its scope)
 * is authoritative when sent; without it the same rule is applied here — a platform-wide pause is never shown as running.
 */
export function pauseSwitch(s: PortfolioIntelligenceStatusDto | null | undefined): PauseSwitch {
  const available = !!s && (typeof s.paused === 'boolean' || !!s.pause);
  if (!available)
    return {
      available: false,
      paused: false,
      scope: null,
      tenantPaused: false,
      globalPaused: false,
    };
  const p = s!.pause;
  const tenantPaused = p ? p.tenantPaused === true : s!.paused === true;
  const globalPaused = p ? p.globalPaused === true : s!.globalPaused === true;
  const scope: PauseSwitch['scope'] = globalPaused ? 'global' : tenantPaused ? 'tenant' : null;
  return {
    available: true,
    paused: p ? p.paused === true || scope !== null : scope !== null,
    scope: p?.scope ?? scope,
    tenantPaused,
    globalPaused,
  };
}

/** The PI shell's run-state row (`GET pause-status`, contract §1); null = nothing to show (running, or not served). */
export interface PauseBannerView {
  scope: 'tenant' | 'global';
  /** "Paused platform-wide since 22 Dec 2026, 14:05 UTC" / "Paused for this organisation since …". */
  headline: string;
  /** A second line when the organisation's own switch is on beneath a platform-wide pause. */
  alsoTenant: string | null;
  /** The engine's sentence (capture keeps running, queued work waits). */
  note: string;
  /** The engine clock at the read. */
  readAtUtc: string | null;
}

export const PAUSE_NOTE_FALLBACK = 'Capture keeps running while paused; queued work waits.';

/**
 * The banner from the engine's pause status: global wins (it stops every organisation); the time is the engine's
 * (`globalPausedAtUtc` / `tenantPausedAtUtc`, UTC) — a missing one reads "since: not recorded", never the console clock.
 */
export function pauseBanner(
  s: PortfolioIntelligencePauseStatusDto | null | undefined,
): PauseBannerView | null {
  if (!s || s.paused !== true) return null;
  const global = s.scope === 'global' || (s.scope == null && s.globalPaused === true);
  const scope: 'tenant' | 'global' = global ? 'global' : 'tenant';
  const at = global ? s.globalPausedAtUtc : s.tenantPausedAtUtc;
  const since = at ? `since ${utcStamp(at)}` : '(since: not recorded)';
  return {
    scope,
    headline: global
      ? `Paused platform-wide ${since}`
      : `Paused for this organisation ${since}`,
    alsoTenant:
      global && s.tenantPaused
        ? `This organisation's own pause is on too${
            s.tenantPausedAtUtc ? ` (since ${utcStamp(s.tenantPausedAtUtc)})` : ''
          }.`
        : null,
    note: s.note?.trim() ? s.note.trim() : PAUSE_NOTE_FALLBACK,
    readAtUtc: s.readAtUtc ?? null,
  };
}

/** The effective state in words, for every organisation (a platform-wide pause is visible to all). */
export function pauseHeadline(sw: PauseSwitch): string {
  if (!sw.paused) return 'Running';
  return sw.scope === 'global'
    ? 'PAUSED platform-wide — work is stopped for every organisation'
    : 'PAUSED for this organisation';
}
