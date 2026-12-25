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
  ComparisonExportRow,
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
  AccountBridgePayload,
  ComparisonResidualsPayload,
  EvidenceSufficiencyPayload,
  FrozenTermsEnvelopePayload,
  JointInteractionPayload,
  NextObservationPayload,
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

// ── Roadmap P2 · Compare from a frozen start (engine feat/pi-p2) ──

/** The fill-origin rule (`pi-fill-origin/1`), as the engine words it. */
export const FILL_RULE =
  'Recorded = the record filled this opportunity at exactly this size and the path closes it as recorded; every other fill (refused or unseen in the record, resized, closed early, re-executed, stressed) is Hypothetical';

/** A fill's label, everywhere fills appear: "recorded" or "hypothetical"; null = not filled on that path. */
export function fillLabel(origin: string | null | undefined): 'recorded' | 'hypothetical' | null {
  if (origin === null || origin === undefined || origin === '') return null;
  return origin === 'Recorded' ? 'recorded' : 'hypothetical';
}

/** "12 recorded · 3 hypothetical" — null when the engine predates the counts. */
export function fillCountsText(
  recorded: number | null | undefined,
  hypothetical: number | null | undefined,
): string | null {
  if (
    (recorded === null || recorded === undefined) &&
    (hypothetical === null || hypothetical === undefined)
  )
    return null;
  return `${recorded ?? 0} recorded · ${hypothetical ?? 0} hypothetical`;
}

export function frozenTermsOf(
  c: Pick<PortfolioComparisonDto, 'frozenTermsJson'>,
): FrozenTermsEnvelopePayload | null {
  const f = parseJson<FrozenTermsEnvelopePayload>(c.frozenTermsJson);
  return f && typeof f === 'object' && f.terms ? f : null;
}

export function residualsOf(
  c: Pick<PortfolioComparisonDto, 'residualsJson'>,
): ComparisonResidualsPayload | null {
  const r = parseJson<ComparisonResidualsPayload>(c.residualsJson);
  return r && typeof r === 'object' && !Array.isArray(r) ? r : null;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** The account bridge per alternative, in ordinal order. */
export function bridgesOf(
  c: Pick<PortfolioComparisonDto, 'residualsJson'>,
): AccountBridgePayload[] {
  return arr<AccountBridgePayload>(residualsOf(c)?.bridges).sort((a, b) => a.ordinal - b.ordinal);
}

export function interactionsOf(
  c: Pick<PortfolioComparisonDto, 'residualsJson'>,
): JointInteractionPayload[] {
  return arr<JointInteractionPayload>(residualsOf(c)?.interactions);
}

export function sufficiencyOf(
  c: Pick<PortfolioComparisonDto, 'residualsJson'>,
): EvidenceSufficiencyPayload[] {
  return arr<EvidenceSufficiencyPayload>(residualsOf(c)?.sufficiency).sort(
    (a, b) => a.ordinal - b.ordinal,
  );
}

/** Money to the cent: the engine's decimals summed in integer cents so 0.1 + 0.2 never reads 0.30000000000000004. */
const cents = (v: number | null | undefined) => Math.round((v ?? 0) * 100);

export interface BridgeCheck {
  /** The residual the engine states (must be 0). */
  residual: number;
  /** Keep + gain + funding + displacement + residual re-added here, in cents, against the stated result. */
  sumsToResult: boolean;
  /** The inspector's decomposition of the displacement left something unexplained. */
  displacementResidual: number | null;
  /** The bridge stands: residual 0, the terms add up, the displacement explained. */
  stands: boolean;
  problems: string[];
}

/** A bridge's own check: the residual MUST be 0 (flagged otherwise) and the terms must add up to the result. */
export function bridgeCheck(b: AccountBridgePayload): BridgeCheck {
  const sum =
    cents(b.keep) +
    cents(b.candidateGain) +
    cents(b.fundingCost) +
    cents(b.displacement) +
    cents(b.residual);
  const sumsToResult = sum === cents(b.result);
  const dr =
    b.displacementExplained && typeof b.displacementExplained.residual === 'number'
      ? b.displacementExplained.residual
      : null;
  const problems: string[] = [];
  if (cents(b.residual) !== 0)
    problems.push(`residual ${b.residual} — the bridge does not rebuild the total`);
  if (!sumsToResult)
    problems.push('Keep + gain + funding cost + displacement + residual does not equal the result');
  if (dr !== null && cents(dr) !== 0) problems.push(`the displacement leaves ${dr} unexplained`);
  if (b.reconstructed === false && !problems.length)
    problems.push('the engine marks this bridge not reconstructed');
  return {
    residual: b.residual,
    sumsToResult,
    displacementResidual: dr,
    stands: problems.length === 0,
    problems,
  };
}

/** The joint interaction's own check: total = joint − Σ singles, and what no decision explains (the residual) must be 0. */
export function interactionCheck(i: JointInteractionPayload): {
  totalAddsUp: boolean;
  explained: number;
  residualFlag: boolean;
} {
  const totalAddsUp =
    cents(i.jointRemovalEffect) - cents(i.sumOfSingleRemovals) === cents(i.interaction);
  const explained =
    arr<{ interaction: number }>(i.decisions).reduce((t, d) => t + cents(d.interaction), 0) / 100;
  return { totalAddsUp, explained, residualFlag: cents(i.residual) !== 0 };
}

/** The verdicts after P2: `InsufficientEvidence` is its own outcome, never a spurious verdict. */
export const VERDICT_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  Chosen: 'ok',
  ShadowCandidate: 'info',
  Declined: 'muted',
  NotWorthwhile: 'muted',
  PreserveForStudy: 'info',
  NoIncrementalBenefit: 'muted',
  InsufficientEvidence: 'warn',
  RuledOut: 'bad',
  EvidenceRejected: 'bad',
  NotRun: 'muted',
};

export function verdictText(v: string): string {
  return v === 'InsufficientEvidence'
    ? 'insufficient evidence'
    : v.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/** "1 of 2 episodes observed · 1 more needed · expected within about 9 day(s) after 2026-12-31". */
export function nextObservationText(n: NextObservationPayload): string {
  const after = n.notBeforeUtc ? n.notBeforeUtc.slice(0, 10) : 'the window';
  const when =
    n.expectedDays === null || n.expectedDays === undefined
      ? 'no opportunity of these members in the window: the first one is the next observation'
      : `expected within about ${n.expectedDays} day(s) after ${after}`;
  return `${n.episodesObserved} of ${n.episodesRequired} independent episode(s) observed · ${n.additionalEpisodes} more needed · ${when}`;
}

/** Whether the comparison deferred for want of evidence (status Deferred + a next observation). */
export function deferredForEvidence(
  c: Pick<PortfolioComparisonDto, 'status' | 'decisionJson'>,
): NextObservationPayload | null {
  const d = parseJson<ComparisonDecisionPayload>(c.decisionJson);
  return d?.nextObservation ?? null;
}

const csvCell = (v: unknown): string => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/**
 * The engine export (`GET comparisons/{id}/export`) as CSV, one line per row in the engine's order: every row names its section;
 * a fill carries its ORIGIN (Recorded | Hypothetical) and basis, a divergence both paths' fill origin — so an export never
 * presents a hypothetical fill as a recorded one (roadmap P2). Nothing is computed here: the rows are the engine's.
 */
export function comparisonExportCsv(rows: readonly ComparisonExportRow[]): string {
  const head = [
    'section',
    'alternativeId',
    'ordinal',
    'label',
    'role',
    'verdict',
    'disposition',
    'ruledOutByConstraint',
    'sequence',
    'kind',
    'atUtc',
    'opportunityId',
    'memberKey',
    'lots',
    'netEffect',
    'bindingConstraint',
    'baselineFill',
    'alternativeFill',
    'fillOrigin',
    'fillBasis',
  ];
  const lines = rows.map((r) => {
    const d = r.decision;
    const v = r.divergence;
    const f = r.fill;
    const cells: unknown[] =
      r.section === 'decisions' && d
        ? [
            r.section,
            d.alternativeId,
            d.ordinal,
            d.label,
            d.role,
            d.verdict,
            d.disposition,
            d.ruledOutByConstraint,
            '',
            d.kind,
          ]
        : r.section === 'divergences' && v
          ? [
              r.section,
              v.alternativeId,
              '',
              v.label,
              '',
              '',
              '',
              '',
              v.sequence,
              v.kind,
              v.atUtc,
              v.opportunityId,
              '',
              '',
              v.netEffect,
              v.bindingConstraint,
              fillLabel(v.baselineFill) ?? 'not filled',
              fillLabel(v.alternativeFill) ?? 'not filled',
              '',
              v.alternativeFillBasis,
            ]
          : f
            ? [
                r.section,
                f.alternativeId,
                f.alternativeOrdinal,
                f.alternativeLabel,
                f.alternativeRole,
                '',
                '',
                '',
                f.sequence,
                '',
                '',
                f.opportunityId,
                f.memberKey,
                f.lots,
                '',
                '',
                '',
                '',
                fillLabel(f.origin) ?? String(f.origin),
                f.basis,
              ]
            : [r.section];
    while (cells.length < head.length) cells.push('');
    return cells.map(csvCell).join(',');
  });
  return [head.join(','), ...lines].join('\r\n') + '\r\n';
}

// ── Research kit page (verdict first, KPI strip, Δ vs Keep chart) ──

/** The comparison's page title: what it asks, in words ("What did Strategy #3 add?"). */
export function comparisonTitle(
  c: Pick<PortfolioComparisonDto, 'kind' | 'subjectStrategyId' | 'requestJson'>,
): string {
  if (c.kind !== 'WhatDidThisAdd') return 'Explicit alternatives';
  const req = parseJson<{ subjectStrategyIds?: number[] }>(c.requestJson);
  const ids = c.subjectStrategyId ? [c.subjectStrategyId] : (req?.subjectStrategyIds ?? []);
  if (!ids.length) return 'What did this strategy add?';
  return ids.length === 1
    ? `What did Strategy #${ids[0]} add?`
    : `What did Strategies ${ids.map((i) => '#' + i).join(', ')} add?`;
}

/** The subject strategies a comparison names (the DTO's own field first, else the request). */
export function subjectIdsOf(
  c: Pick<PortfolioComparisonDto, 'subjectStrategyId' | 'requestJson'>,
): number[] {
  if (c.subjectStrategyId) return [c.subjectStrategyId];
  const ids = parseJson<{ subjectStrategyIds?: number[] }>(c.requestJson)?.subjectStrategyIds;
  return Array.isArray(ids) ? ids.filter((i) => typeof i === 'number' && i > 0) : [];
}

/**
 * The alternative with the LARGEST difference in account net from Keep (null when no alternative has one). Derived only
 * from the rows the engine sent; ties keep the engine's order.
 */
export function bestVsKeep(rows: readonly AlternativeRow[]): AlternativeRow | null {
  let best: AlternativeRow | null = null;
  for (const r of rows) {
    if (r.isKeep || r.vsKeep?.net === null || r.vsKeep?.net === undefined) continue;
    if (!best || r.vsKeep.net > (best.vsKeep?.net ?? -Infinity)) best = r;
  }
  return best;
}

/** Keep first, then the engine's ordinal order (Keep is pinned at the top of every table). */
export function keepFirst(rows: readonly AlternativeRow[]): AlternativeRow[] {
  return [...rows].sort((a, b) =>
    a.isKeep === b.isKeep ? a.dto.ordinal - b.dto.ordinal : a.isKeep ? -1 : 1,
  );
}

/** A stable colour key per alternative (kit: colour follows the entity, never its rank). */
export function alternativeKey(r: Pick<AlternativeRow, 'kind' | 'dto'>): string {
  return `${r.kind}:${r.dto.ordinal}`;
}

export interface DeltaSeries {
  key: string;
  label: string;
  /** [atUtc, equity − Keep's equity at the SAME instant]; an instant Keep's stored curve lacks is left out. */
  points: [string, number][];
}

/**
 * Each alternative's equity MINUS Keep's at the same instant of the stored (downsampled) curves — the cumulative
 * difference from Keep, Keep = 0. Only instants present on both curves are used (never interpolated); an alternative
 * with none in common is left out. Empty when Keep has no stored curve.
 */
export function deltaVsKeepSeries(rows: readonly AlternativeRow[]): DeltaSeries[] {
  const keep = rows.find((r) => r.isKeep);
  const base = new Map((keep?.result?.curve ?? []).map((p) => [p.atUtc, p.equity] as const));
  if (!keep || !base.size) return [];
  return rows
    .filter((r) => !r.isKeep && (r.result?.curve?.length ?? 0) > 0)
    .map((r) => ({
      key: alternativeKey(r),
      label: r.label,
      points: r
        .result!.curve!.filter((p) => base.has(p.atUtc) && Number.isFinite(p.equity))
        .map((p) => [p.atUtc, p.equity - (base.get(p.atUtc) as number)] as [string, number]),
    }))
    .filter((s) => s.points.length > 0);
}

/** The alternative's label when it already says its kind; else "label · kind" (no "Keep Keep (incumbent)" repeats). */
export function alternativeSubLabel(
  r: Pick<AlternativeRow, 'label' | 'kindLabel' | 'role'>,
): string {
  const l = r.label.toLowerCase();
  const kind = r.kindLabel.toLowerCase().replace(/ \(.*\)$/, '');
  const parts: string[] = [];
  if (!l.includes(kind)) parts.push(r.kindLabel);
  if (
    r.role &&
    !l.includes(r.role.toLowerCase()) &&
    !r.kindLabel.toLowerCase().includes(r.role.toLowerCase())
  )
    parts.push(r.role);
  return parts.join(' · ');
}
