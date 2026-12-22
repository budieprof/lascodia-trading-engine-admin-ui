/**
 * Portfolio Intelligence PI-2 decisions, pure: parse the comparison's JSON payloads (defensively — a payload that does
 * not parse is "unavailable", never guessed), the alternatives side by side with their differences from the incumbent
 * (Keep), the overlaid account paths (equity / underwater / margin on the replay's block clock), the first-divergence
 * inspector rows, and attribution with its three effects kept SEPARATE (recorded, removal, replacement — never summed:
 * engine FR-P08). Labels follow the engine's names.
 */
import type {
  AccountCompliancePayload,
  AlternativeResultPayload,
  AlternativeUncertaintyPayload,
  ChainLinkPayload,
  CompetingOrderPayload,
  ComparisonDecisionPayload,
  ComparisonStatisticEntryPayload,
  ComparisonUncertaintyPayload,
  DivergenceCapacityPayload,
  DivergencePathsPayload,
  FreshnessPayload,
  PortfolioAlternativeDto,
  PortfolioAttributionDto,
  PortfolioComparisonDto,
  PortfolioDivergenceDto,
  QueueComparisonRequest,
  UnreconstructableItemPayload,
} from '../types/pi-compare.types';

/** `JSON.parse` that never throws: null for null / blank / malformed input. */
export function parseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || !text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export const ALTERNATIVE_KIND_LABEL: Record<string, string> = {
  Keep: 'Keep (incumbent)',
  ReduceLeaveUnused: 'Reduce and leave unused',
  AddSubstitute: 'Add / substitute',
  ChangePolicy: 'Change policy',
  Defer: 'Defer',
};

export const ROLE_LABEL: Record<string, string> = {
  Incumbent: 'incumbent',
  ReduceControl: 'reduce control',
  Proposal: 'proposal',
  Removal: 'removal',
  DeferOption: 'defer option',
};

export const DIVERGENCE_KIND_LABEL: Record<string, string> = {
  Membership: 'Membership (member not in this policy)',
  Displaced: 'Displaced (lost the capacity)',
  Admitted: 'Admitted (capacity freed)',
  Resized: 'Resized',
  ExitChanged: 'Exit changed',
  Unmatched: 'Unmatched event',
  Residual: 'Unexplained residual',
};

export const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  Queued: 'muted',
  Running: 'info',
  Completed: 'ok',
  Deferred: 'warn',
  Refused: 'bad',
  Stale: 'warn',
  Failed: 'bad',
};

export function isTerminal(status: string): boolean {
  return status !== 'Queued' && status !== 'Running';
}

export function kindLabel(kind: string): string {
  return ALTERNATIVE_KIND_LABEL[kind] ?? kind;
}

// ── Alternatives side by side ──

export interface AlternativeRow {
  dto: PortfolioAlternativeDto;
  label: string;
  kind: string;
  kindLabel: string;
  role: string;
  result: AlternativeResultPayload | null;
  net: number | null;
  incumbentNet: number | null;
  candidateNet: number | null;
  maxDrawdownPct: number | null;
  costs: number | null;
  peakMarginUsePct: number | null;
  peakConcentration: number | null;
  /** Opportunities this path refused (the missed signals). */
  missed: number | null;
  collisions: number | null;
  unusedBudgetShare: number | null;
  /** Differences from the incumbent (Keep); null on Keep itself or when either side is missing. */
  vsKeep: {
    net: number | null;
    drawdownPp: number | null;
    costs: number | null;
    missed: number | null;
  } | null;
  isKeep: boolean;
  ruledOut: string | null;
  evidenceRejected: boolean;
  compliance: AccountCompliancePayload | null;
}

const diff = (a: number | null | undefined, b: number | null | undefined): number | null =>
  a === null || a === undefined || b === null || b === undefined ? null : a - b;

/** Every alternative in ordinal order with its parsed result and its difference from Keep. */
export function alternativeRows(c: Pick<PortfolioComparisonDto, 'alternatives'>): AlternativeRow[] {
  const alts = [...(c.alternatives ?? [])].sort((a, b) => a.ordinal - b.ordinal);
  const rows = alts.map<AlternativeRow>((a) => {
    const result = parseJson<AlternativeResultPayload>(a.resultJson);
    return {
      dto: a,
      label: a.label,
      kind: a.kind,
      kindLabel: kindLabel(a.kind),
      role: ROLE_LABEL[a.role] ?? a.role,
      result,
      net: a.netResult ?? result?.net ?? null,
      incumbentNet: a.incumbentNet ?? result?.incumbentNet ?? null,
      candidateNet: a.candidateNet ?? result?.candidateNet ?? null,
      maxDrawdownPct: a.maxDrawdownPct ?? result?.maxDrawdown?.pct ?? null,
      costs: result?.costs ?? null,
      peakMarginUsePct: result?.peakMarginUsePct ?? null,
      peakConcentration: result?.peakConcentration ?? null,
      missed: result?.refused ?? null,
      collisions: result?.collisions ?? null,
      unusedBudgetShare: result?.unusedBudgetShare ?? null,
      vsKeep: null,
      isKeep: a.kind === 'Keep' || a.role === 'Incumbent',
      ruledOut: a.ruledOutByConstraint,
      evidenceRejected: a.evidenceRejected,
      compliance: result?.compliance ?? null,
    };
  });
  const keep = rows.find((r) => r.isKeep) ?? null;
  if (keep)
    for (const r of rows)
      if (r !== keep)
        r.vsKeep = {
          net: diff(r.net, keep.net),
          drawdownPp: diff(r.maxDrawdownPct, keep.maxDrawdownPct),
          costs: diff(r.costs, keep.costs),
          missed: diff(r.missed, keep.missed),
        };
  return rows;
}

export interface OverlaySeries {
  label: string;
  equity: [string, number][];
  underwater: [string, number | null][];
  margin: [string, number | null][];
}

/** The overlaid account paths (downsampled curves the engine stored per alternative). */
export function overlaySeries(rows: readonly AlternativeRow[]): OverlaySeries[] {
  return rows
    .filter((r) => (r.result?.curve?.length ?? 0) > 0)
    .map((r) => ({
      label: r.label,
      equity: r.result!.curve!.map((p) => [p.atUtc, p.equity] as [string, number]),
      underwater: r.result!.curve!.map(
        (p) =>
          [p.atUtc, p.drawdownPct === undefined ? null : -Math.abs(p.drawdownPct)] as [
            string,
            number | null,
          ],
      ),
      margin: r.result!.curve!.map(
        (p) => [p.atUtc, p.marginUsed ?? null] as [string, number | null],
      ),
    }));
}

/** Per-member results of each alternative (the concentration / member view). */
export function memberMatrix(rows: readonly AlternativeRow[]): {
  members: string[];
  cells: Record<string, Record<string, number | null>>;
} {
  const members = new Set<string>();
  const cells: Record<string, Record<string, number | null>> = {};
  for (const r of rows) {
    cells[r.label] = {};
    for (const m of r.result?.members ?? []) {
      const name = m.name ? `${m.name} (${m.memberKey})` : m.memberKey;
      members.add(name);
      cells[r.label][name] = m.net ?? null;
    }
  }
  return { members: [...members].sort(), cells };
}

// ── The comparison's other payloads ──

export function decisionOf(
  c: Pick<PortfolioComparisonDto, 'decisionJson'>,
): ComparisonDecisionPayload | null {
  return parseJson<ComparisonDecisionPayload>(c.decisionJson);
}

export function uncertaintyOf(
  c: Pick<PortfolioComparisonDto, 'uncertaintyJson'>,
): ComparisonUncertaintyPayload | null {
  return parseJson<ComparisonUncertaintyPayload>(c.uncertaintyJson);
}

export function uncertaintyFor(
  u: ComparisonUncertaintyPayload | null,
  ordinal: number,
): AlternativeUncertaintyPayload | null {
  return u?.perAlternative?.[String(ordinal)] ?? null;
}

/** The statistic verdicts (each alternative's net vs Keep's): refused ones carry the engine's reason. */
export function statisticVerdicts(
  u: ComparisonUncertaintyPayload | null,
): ComparisonStatisticEntryPayload[] {
  return u?.statistics ?? [];
}

export function unreconstructableOf(
  c: Pick<PortfolioComparisonDto, 'unreconstructableJson'>,
): UnreconstructableItemPayload[] {
  return parseJson<UnreconstructableItemPayload[]>(c.unreconstructableJson) ?? [];
}

export function freshnessOf(
  c: Pick<PortfolioComparisonDto, 'freshnessJson'>,
): FreshnessPayload | null {
  return parseJson<FreshnessPayload>(c.freshnessJson);
}

/** `[low, high]` of a paired / interval result, as text with its method (`—` when absent). */
export function intervalText(
  r: { low?: number; high?: number; method?: string } | null | undefined,
  digits = 2,
): string {
  if (!r || r.low === undefined || r.high === undefined) return '—';
  return `[${r.low.toFixed(digits)}, ${r.high.toFixed(digits)}]${r.method ? ` (${r.method})` : ''}`;
}

// ── First-divergence inspector ──

export interface DivergenceView {
  dto: PortfolioDivergenceDto;
  kindLabel: string;
  competing: CompetingOrderPayload[];
  capacity: DivergenceCapacityPayload | null;
  chain: ChainLinkPayload[];
  paths: DivergencePathsPayload | null;
}

export function divergenceView(d: PortfolioDivergenceDto): DivergenceView {
  return {
    dto: d,
    kindLabel: DIVERGENCE_KIND_LABEL[d.kind] ?? d.kind,
    competing: parseJson<CompetingOrderPayload[]>(d.competingOrdersJson) ?? [],
    capacity: parseJson<DivergenceCapacityPayload>(d.availableCapacity),
    chain: parseJson<ChainLinkPayload[]>(d.displacedChainJson) ?? [],
    paths: parseJson<DivergencePathsPayload>(d.pathsJson),
  };
}

/** The first divergence of an alternative (and its first collision when that is a different row). */
export function firstOf(
  rows: readonly PortfolioDivergenceDto[],
  alternativeId: number,
): {
  first: PortfolioDivergenceDto | null;
  collision: PortfolioDivergenceDto | null;
} {
  const mine = rows.filter((r) => r.alternativeId === alternativeId);
  const first = mine.find((r) => r.isFirst) ?? null;
  const col = mine.find((r) => r.isFirstCollision) ?? null;
  return { first, collision: col && col.id !== first?.id ? col : null };
}

// ── Attribution (FR-P08) ──

export interface AttributionView {
  dto: PortfolioAttributionDto;
  scope: string | null;
  alternative: string | null;
  notes: [string, string][];
  /** ± half-width of the uncertainty, when the engine computed one. */
  halfWidth: number | null;
}

export function attributionView(a: PortfolioAttributionDto): AttributionView {
  const u = parseJson<{ scope?: string; alternative?: string; halfWidth?: number }>(
    a.uncertaintyJson,
  );
  const notes = parseJson<Record<string, string>>(a.notesJson) ?? {};
  return {
    dto: a,
    scope: u?.scope ?? null,
    alternative: u?.alternative ?? null,
    notes: Object.entries(notes),
    halfWidth: a.uncertainty ?? u?.halfWidth ?? null,
  };
}

/** Joint groups whose single removals the engine refuses to sum (each listed once). */
export function jointGroups(rows: readonly PortfolioAttributionDto[]): string[] {
  return [...new Set(rows.map((r) => r.jointGroupKey).filter((k): k is string => !!k))];
}

// ── "What did this strategy add?" (FR-P05) ──

export type WhatAddedContext =
  | { kind: 'strategy'; strategyId: number }
  | { kind: 'account'; accountId: number }
  | { kind: 'portfolioBacktest'; runId: number };

/** The comparisons list query an entry point shows. */
export function listQueryFor(ctx: WhatAddedContext): { accountId?: number; strategyId?: number } {
  if (ctx.kind === 'strategy') return { strategyId: ctx.strategyId };
  if (ctx.kind === 'account') return { accountId: ctx.accountId };
  return {};
}

/**
 * The `POST comparisons` body for an entry point: the account (or portfolio backtest) and the subject strategies.
 * The idempotency key makes a double click (or a retried request) one comparison.
 */
export function whatAddedRequest(
  ctx: WhatAddedContext,
  input: {
    accountId: number | null;
    subjectStrategyIds: number[];
    fromUtc?: string | null;
    toUtc?: string | null;
  },
  nonce: string,
): QueueComparisonRequest {
  const entryPoint =
    ctx.kind === 'strategy' ? 'Strategy' : ctx.kind === 'account' ? 'Account' : 'PortfolioBacktest';
  const subjects = [...new Set(input.subjectStrategyIds)].sort((a, b) => a - b);
  const target =
    ctx.kind === 'portfolioBacktest' ? `pbt${ctx.runId}` : `acct${input.accountId ?? 0}`;
  return {
    kind: 'WhatDidThisAdd',
    entryPoint,
    tradingAccountId: ctx.kind === 'portfolioBacktest' ? null : input.accountId,
    portfolioBacktestRunId: ctx.kind === 'portfolioBacktest' ? ctx.runId : null,
    subjectStrategyIds: subjects,
    fromUtc: input.fromUtc ?? null,
    toUtc: input.toUtc ?? null,
    purpose: 'Exploratory',
    idempotencyKey: `console:what-added:${target}:s${subjects.join('-')}:${nonce}`,
  };
}

/** Problems that keep the queue button disabled (mirrors the engine validator's rules the form can break). */
export function whatAddedProblems(
  ctx: WhatAddedContext,
  input: {
    accountId: number | null;
    subjectStrategyIds: number[];
    fromUtc?: string | null;
    toUtc?: string | null;
  },
): string[] {
  const p: string[] = [];
  if (ctx.kind !== 'portfolioBacktest' && !input.accountId) p.push('Choose the account to replay.');
  if (!input.subjectStrategyIds.length)
    p.push('Choose at least one strategy (what-did-this-add names subjectStrategyIds).');
  if (input.subjectStrategyIds.length > 8) p.push('At most 8 subject strategies.');
  if (input.fromUtc && input.toUtc && input.fromUtc >= input.toUtc)
    p.push('fromUtc must be before toUtc.');
  return p;
}
