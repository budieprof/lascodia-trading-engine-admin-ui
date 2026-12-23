/**
 * Wire → view for the strategy discovery DTOs whose fields are stored JSON passed through as written (`JsonElement` on the
 * engine). Pure, so specs drive them directly. A stored column keeps its WRITER's casing — the default serializer writes
 * PascalCase and numeric enums (`lockFingerprints`, `sourceOnlyNodes`, `refusal`, the shortlist `constraints`), the
 * canonical writers camelCase (`design`, `lockSet`, sd-dev/1, sd-challenge/1) — so every read here accepts both. Anything
 * that is not the expected shape becomes "none" (empty / null), never a guess.
 */
import {
  IMPORT_NODE_STATUSES,
  LOCK_VERDICT_KINDS,
  type CampaignForecast,
  type CampaignReport,
  type CampaignShortlist,
  type ChallengeRecord,
  type DesignAdaptation,
  type DesignRefusal,
  type DevelopmentFold,
  type DevelopmentSummary,
  type DiscoveryAttemptDto,
  type DiscoveryFamilyDetail,
  type DiscoveryRuleDesignDto,
  type ImportNode,
  type LockFingerprint,
  type LockVerdict,
  type PortfolioJudgement,
  type ReplayVerdict,
  type RuleDesign,
  type RuleEvaluationWindow,
  type RuleLock,
  type RuleProblem,
  type SdAttemptWire,
  type SdCampaignReportWire,
  type SdDesignWire,
  type SdFamilyDetailWire,
  type SdShortlistEntryWire,
  type SdShortlistWire,
  type SelectionRuleDoc,
  type ShortlistConstraintResult,
  type ShortlistEntry,
  type SourceSpan,
} from '../types/sd.types';

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A property by its camelCase name or its PascalCase twin. */
export function prop(o: unknown, name: string): unknown {
  if (!isObj(o)) return undefined;
  if (name in o) return o[name];
  const pascal = name.charAt(0).toUpperCase() + name.slice(1);
  return o[pascal];
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const bool = (v: unknown): boolean => v === true;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');
const ids = (v: unknown): number[] =>
  arr(v).filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x));

/** An enum written as a name or as its index. */
function enumName<T extends string>(v: unknown, names: readonly T[]): T | string {
  if (typeof v === 'number') return names[v] ?? String(v);
  return typeof v === 'string' ? v : '';
}

/** The numeric members of an object (nested objects, arrays and strings left out). */
export function numbersOf(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v))
    if (typeof x === 'number' && Number.isFinite(x))
      out[k.charAt(0).toLowerCase() + k.slice(1)] = x;
  return out;
}

// ═══════════════════════════════ designs ═══════════════════════════════

function lockOf(raw: unknown): RuleLock | null {
  const blockId = str(prop(raw, 'blockId'));
  if (!blockId) return null;
  const kind = enumName(prop(raw, 'kind'), ['Semantic', 'Dependency'] as const) || 'Dependency';
  const parameterIds = prop(raw, 'parameterIds');
  const reason = str(prop(raw, 'reason'));
  return {
    blockId,
    kind,
    ...(Array.isArray(parameterIds) ? { parameterIds: strings(parameterIds) } : {}),
    ...(reason ? { reason } : {}),
  };
}

/** Locks from either the canonical array or the record's `{ locks: [...] }`. */
export function locksOf(raw: unknown): RuleLock[] {
  const list = Array.isArray(raw) ? raw : arr(prop(raw, 'locks'));
  return list.map(lockOf).filter((l): l is RuleLock => l !== null);
}

/**
 * A served sd-rule/1 design → the record shape `POST designs/{id}/revisions` takes. The stored design is CANONICAL (locks
 * as an array, holes with `allowed`); the importer's design is the record (`locks: { locks }`, `allowedCatalogueKeys`).
 */
export function ruleDesignOf(raw: unknown): RuleDesign {
  const o = isObj(raw) ? raw : {};
  const holes = arr(o['holes']).map((h) => ({
    id: str(prop(h, 'id')) ?? '',
    kind: str(prop(h, 'kind')) ?? '',
    allowedCatalogueKeys: strings(prop(h, 'allowedCatalogueKeys') ?? prop(h, 'allowed')),
  }));
  return {
    schema: str(o['schema']) ?? '',
    symbol: str(o['symbol']) ?? '',
    chartTimeframe: str(o['chartTimeframe']) ?? '',
    side: str(o['side']) ?? 'Both',
    blocks: arr(o['blocks']) as RuleDesign['blocks'],
    locks: { locks: locksOf(o['locks']) },
    holes,
    templateKey: str(o['templateKey']),
  };
}

function problemOf(raw: unknown): RuleProblem | null {
  const code = str(prop(raw, 'code'));
  return code
    ? { code, blockId: str(prop(raw, 'blockId')) ?? '', message: str(prop(raw, 'message')) ?? '' }
    : null;
}

export function lockVerdictOf(raw: unknown): LockVerdict | null {
  const blockId = str(prop(raw, 'blockId'));
  if (!blockId) return null;
  return {
    blockId,
    verdict: enumName(prop(raw, 'verdict'), LOCK_VERDICT_KINDS),
    changedSymbols: strings(prop(raw, 'changedSymbols')),
    splitProposal: str(prop(raw, 'splitProposal')),
  };
}

function refusalOf(raw: unknown): DesignRefusal | null {
  if (Array.isArray(raw))
    return { problems: raw.map(problemOf).filter((p): p is RuleProblem => !!p), locks: [] };
  if (!isObj(raw)) return null;
  return {
    problems: arr(prop(raw, 'problems'))
      .map(problemOf)
      .filter((p): p is RuleProblem => !!p),
    locks: arr(prop(raw, 'locks'))
      .map(lockVerdictOf)
      .filter((v): v is LockVerdict => !!v),
  };
}

function fingerprintOf(raw: unknown): LockFingerprint | null {
  const blockId = str(prop(raw, 'blockId'));
  return blockId
    ? {
        blockId,
        semanticHash: str(prop(raw, 'semanticHash')) ?? '',
        dependencyHash: str(prop(raw, 'dependencyHash')) ?? '',
        dependencySymbols: strings(prop(raw, 'dependencySymbols')),
      }
    : null;
}

function importNodeOf(raw: unknown): ImportNode | null {
  if (!isObj(raw)) return null;
  return {
    blockId: str(prop(raw, 'blockId')),
    status: enumName(prop(raw, 'status'), IMPORT_NODE_STATUSES),
    startLine: numOrNull(prop(raw, 'startLine')) ?? 0,
    endLine: numOrNull(prop(raw, 'endLine')) ?? 0,
    exactText: str(prop(raw, 'exactText')) ?? '',
    reason: str(prop(raw, 'reason')) ?? '',
  };
}

function windowOf(raw: unknown): RuleEvaluationWindow | null {
  const fromUtc = str(prop(raw, 'fromUtc'));
  const toUtc = str(prop(raw, 'toUtc'));
  return fromUtc && toUtc
    ? {
        fromUtc,
        toUtc,
        purpose: str(prop(raw, 'purpose')) ?? '',
        foldIndex: numOrNull(prop(raw, 'foldIndex')),
      }
    : null;
}

function verdictOf(raw: unknown): ReplayVerdict | null {
  return isObj(raw)
    ? {
        decisionsAgree: bool(prop(raw, 'decisionsAgree')),
        ordersAgree: bool(prop(raw, 'ordersAgree')),
        mismatches: numOrNull(prop(raw, 'mismatches')) ?? 0,
        firstMismatch: str(prop(raw, 'firstMismatch')),
      }
    : null;
}

/** The design's `sourceOnlyNodes` column: an adaptation record `{ SourceOnlyNodes, Equivalent, Verdict, VerifiedWindow }`, or a bare node list. */
function sourceOnlyOf(raw: unknown): { nodes: ImportNode[]; adaptation: DesignAdaptation | null } {
  const list = Array.isArray(raw) ? raw : arr(prop(raw, 'sourceOnlyNodes'));
  const nodes = list.map(importNodeOf).filter((n): n is ImportNode => !!n);
  const adaptation = isObj(raw)
    ? {
        equivalent: bool(prop(raw, 'equivalent')),
        verdict: verdictOf(prop(raw, 'verdict')),
        verifiedWindow: windowOf(prop(raw, 'verifiedWindow')),
      }
    : null;
  return { nodes, adaptation };
}

const BLOCK_MARKER = '// @sd-block ';
const END_MARKER = '// @sd-end ';

/**
 * Block id → its marker lines (1-based, inclusive), read from the STORED source exactly as the engine's
 * `EmittedRuleReader.ReadSpans` does: `// @sd-block {json with "id"}` opens, `// @sd-end {id}` closes; the first span wins.
 */
export function blockSpansOf(source: string | null | undefined): Record<string, SourceSpan> {
  const spans: Record<string, SourceSpan> = {};
  if (!source) return spans;
  const open = new Map<string, number>();
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith(BLOCK_MARKER)) {
      try {
        const id = (JSON.parse(t.slice(BLOCK_MARKER.length)) as { id?: unknown })?.id;
        if (typeof id === 'string' && id) open.set(id, i + 1);
      } catch {
        /* not a marker the emitter wrote */
      }
    } else if (t.startsWith(END_MARKER)) {
      const id = t.slice(END_MARKER.length).trim();
      const start = open.get(id);
      if (start !== undefined) {
        open.delete(id);
        if (!spans[id]) spans[id] = { startLine: start, endLine: i + 1 };
      }
    }
  });
  return spans;
}

export function designOf(w: SdDesignWire): DiscoveryRuleDesignDto {
  const so = sourceOnlyOf(w.sourceOnlyNodes);
  return {
    designId: w.designId,
    campaignId: w.campaignId,
    parentDesignId: w.parentDesignId,
    design: ruleDesignOf(w.design),
    designHash: w.designHash,
    treeHash: w.treeHash,
    emittedSource: w.emittedSource,
    sourceHash: w.sourceHash,
    effectiveInputsJson: w.effectiveInputsJson,
    configurationHash: w.configurationHash,
    emitterVersion: w.emitterVersion,
    catalogueVersion: w.catalogueVersion,
    compilerVersion: w.compilerVersion,
    languageVersion: w.languageVersion,
    lockSet: locksOf(w.lockSet),
    lockFingerprints: arr(w.lockFingerprints)
      .map(fingerprintOf)
      .filter((f): f is LockFingerprint => !!f),
    status: w.status,
    problems: w.problems ?? [],
    refusal: refusalOf(w.refusal),
    importedFromSourceHash: w.importedFromSourceHash,
    sourceOnlyNodes: so.nodes,
    adaptation: so.adaptation,
    createdByActor: w.createdByActor,
    createdAtUtc: w.createdAtUtc,
    unavailable: w.unavailable ?? null,
    blockSpans: blockSpansOf(w.emittedSource),
  };
}

// ═══════════════════════════════ attempts and families ═══════════════════════════════

/** An sd-dev/1 development record → what the pages show. Null when it is not one. */
export function developmentOf(raw: unknown): DevelopmentSummary | null {
  if (!isObj(raw)) return null;
  const folds: DevelopmentFold[] = arr(prop(raw, 'folds'))
    .map((f) => {
      const fromUtc = str(prop(f, 'fromUtc'));
      const toUtc = str(prop(f, 'toUtc'));
      if (!fromUtc || !toUtc) return null;
      return {
        index: numOrNull(prop(f, 'index')) ?? 0,
        fromUtc,
        toUtc,
        cached: bool(prop(f, 'cached')),
        metrics: numbersOf(prop(f, 'metrics')),
      };
    })
    .filter((f): f is DevelopmentFold => !!f);
  const pooledRaw = prop(raw, 'pooled');
  // A bare object of numbers (an older or hand-written record) is read as the pooled metrics.
  const pooled = isObj(pooledRaw)
    ? numbersOf(pooledRaw)
    : folds.length === 0 && Object.keys(numbersOf(raw)).length
      ? numbersOf(raw)
      : null;
  if (!folds.length && !pooled) return null;
  const sorted = [...folds].sort((a, b) => a.fromUtc.localeCompare(b.fromUtc));
  const lastEnd = folds.reduce<string | null>((m, f) => (!m || f.toUtc > m ? f.toUtc : m), null);
  return {
    pooled,
    folds: sorted,
    window: sorted.length && lastEnd ? { fromUtc: sorted[0].fromUtc, toUtc: lastEnd } : null,
    costModelKey: str(prop(raw, 'costModelKey')),
    dataHash: str(prop(raw, 'dataHash')),
    engineVersion: str(prop(raw, 'engineVersion')),
    protocol: str(prop(raw, 'protocol')),
    accountCurrency: str(prop(pooledRaw, 'accountCurrency')),
  };
}

export function attemptOf(w: SdAttemptWire): DiscoveryAttemptDto {
  const development = developmentOf(w.developmentMetrics);
  return {
    ...w,
    parentAttemptIds: ids(w.parentAttemptIds),
    developmentMetrics: development?.pooled ?? null,
    development,
  };
}

export function familyDetailOf(w: SdFamilyDetailWire): DiscoveryFamilyDetail {
  return {
    family: { ...w.family, parentFamilyIds: w.family.parentFamilyIds ?? [] },
    signature: w.signature ?? null,
    members: (w.members ?? []).map(attemptOf),
    parents: (w.parents ?? []).map(attemptOf),
    closestExistingStrategyName: w.closestExistingStrategyName ?? null,
    membersShown: w.membersShown ?? w.members?.length ?? 0,
  };
}

// ═══════════════════════════════ shortlist ═══════════════════════════════

const scalar = (v: unknown): number | boolean | null => (typeof v === 'boolean' ? v : numOrNull(v));

export function selectionRuleOf(raw: unknown): SelectionRuleDoc | null {
  if (!isObj(raw) || raw['schema'] !== 'sd-select/1') return null;
  const shortlist = raw['shortlist'];
  const finalist = raw['finalist'];
  return {
    schema: 'sd-select/1',
    constraints: arr(raw['constraints'])
      .map((c) => ({
        key: str(prop(c, 'key')) ?? '',
        op: str(prop(c, 'op')) ?? '',
        value: scalar(prop(c, 'value')) ?? 0,
      }))
      .filter((c) => c.key),
    objectives: strings(raw['objectives']),
    shortlist: isObj(shortlist)
      ? {
          method: str(shortlist['method']) ?? '',
          maxEntries: numOrNull(shortlist['maxEntries']) ?? 0,
        }
      : null,
    finalist: isObj(finalist)
      ? { order: strings(finalist['order']), tieBreak: str(finalist['tieBreak']) ?? '' }
      : null,
  };
}

/** The selection rule as the campaign view carries it (text). */
export function selectionRuleText(json: string | null | undefined): SelectionRuleDoc | null {
  if (!json) return null;
  try {
    return selectionRuleOf(JSON.parse(json));
  } catch {
    return null;
  }
}

function constraintOf(raw: unknown): ShortlistConstraintResult | null {
  const key = str(prop(raw, 'key'));
  return key
    ? {
        key,
        op: str(prop(raw, 'op')) ?? '',
        value: scalar(prop(raw, 'value')),
        actual: scalar(prop(raw, 'actual')),
        passed: bool(prop(raw, 'passed')),
      }
    : null;
}

export function challengeOf(raw: unknown): ChallengeRecord | null {
  if (!isObj(raw)) return null;
  const attemptId = numOrNull(prop(raw, 'attemptId'));
  const survived = prop(raw, 'survived');
  if (attemptId === null || typeof survived !== 'boolean') return null;
  const flags: Record<string, boolean> = {};
  const rawFlags = prop(raw, 'flags');
  if (isObj(rawFlags))
    for (const [k, v] of Object.entries(rawFlags)) if (typeof v === 'boolean') flags[k] = v;
  return {
    schema: str(prop(raw, 'schema')) ?? '',
    attemptId,
    survived,
    failedCheck: str(prop(raw, 'failedCheck')),
    checks: arr(prop(raw, 'checks'))
      .map((c) => ({
        name: str(prop(c, 'name')) ?? '',
        status: enumName(prop(c, 'status'), [
          'Pass',
          'Fail',
          'NotApplicable',
          'NotMeasurable',
          'Missing',
        ] as const),
        value: numOrNull(prop(c, 'value')),
        limit: str(prop(c, 'limit')) ?? '',
        detail: str(prop(c, 'detail')) ?? '',
      }))
      .filter((c) => c.name),
    metrics: numbersOf(prop(raw, 'metrics')),
    flags,
    variantAttemptIds: ids(prop(raw, 'variantAttemptIds')),
  };
}

function entryOf(w: SdShortlistEntryWire): ShortlistEntry {
  const objectives = w.objectives;
  const metrics = prop(objectives, 'metrics');
  return {
    id: w.id,
    familyId: w.familyId,
    attemptId: w.attemptId,
    constraints: arr(w.constraints)
      .map(constraintOf)
      .filter((c): c is ShortlistConstraintResult => !!c),
    objectives: isObj(metrics) ? numbersOf(metrics) : numbersOf(objectives),
    trialCount: numOrNull(prop(objectives, 'trialCount')),
    deflatedBar: numOrNull(prop(objectives, 'deflatedBar')),
    paretoRank: w.paretoRank,
    ruleRank: w.ruleRank,
    challenge: challengeOf(w.challenge),
    frozen: w.frozen,
  };
}

export function shortlistOf(w: SdShortlistWire): CampaignShortlist {
  return {
    campaignId: w.campaignId,
    ruleHash: w.ruleHash,
    rule: selectionRuleOf(w.rule),
    entries: (w.entries ?? []).map(entryOf),
    finalistAttemptId: w.finalistAttemptId,
    constraintFailures: w.constraintFailures ?? [],
  };
}

// ═══════════════════════════════ report ═══════════════════════════════

/** The assumed portfolio judgement shape; anything without `paths` is "not recorded". */
export function portfolioOf(raw: unknown): PortfolioJudgement | null {
  return isObj(raw) && Array.isArray(raw['paths']) && typeof raw['comparisonId'] === 'number'
    ? ({ displacedTradeIds: [], ...raw } as unknown as PortfolioJudgement)
    : null;
}

/** The assumed forecast shape; anything without `expected` and `horizonUtc` is "not registered". */
export function forecastOf(raw: unknown): CampaignForecast | null {
  return isObj(raw) && isObj(raw['expected']) && typeof raw['horizonUtc'] === 'string'
    ? ({ attribution: [], laterEvidence: [], ...raw } as unknown as CampaignForecast)
    : null;
}

export function reportOf(w: SdCampaignReportWire): CampaignReport {
  const { finalistDevelopmentMetrics, portfolio, forecast, ...rest } = w;
  return {
    ...rest,
    uncertainty: rest.uncertainty ?? [],
    whatWouldChange: rest.whatWouldChange ?? [],
    failedChecks: rest.failedChecks ?? [],
    findingIds: rest.findingIds ?? [],
    attemptsByOutcome: rest.attemptsByOutcome ?? {},
    finalistDevelopment: developmentOf(finalistDevelopmentMetrics),
    portfolio: portfolioOf(portfolio),
    forecast: forecastOf(forecast),
  };
}
