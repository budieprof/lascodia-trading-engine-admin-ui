/**
 * Wire → view mapping for the Alpha Research Laboratory (the ONE place that reads `*Wire` shapes). Defensive on purpose:
 * LW-F's DTOs were not written when this was, so a stored JSON column may arrive as an object or as its JSON text, in
 * the writer's PascalCase (LW-B's C# records) or camelCase, and decimals may arrive as numbers or strings. Anything
 * unreadable maps to null ("not recorded"), never to 0 or an empty success. Pure: specs drive it.
 */
import {
  LAB_OUTCOMES,
  LAB_SWITCHES,
  type LabAttribution,
  type LabAttributionWire,
  type LabCalibrationRun,
  type LabCalibrationRunWire,
  type LabChainLinks,
  type LabCoalition,
  type LabCoalitionWire,
  type LabCounterEvidence,
  type LabCrossInvestigation,
  type LabDuplicateCheck,
  type LabFirstLoss,
  type LabInterval,
  type LabInvestigation,
  type LabInvestigationSummary,
  type LabInvestigationSummaryWire,
  type LabInvestigationWire,
  type LabLinkState,
  type LabLinks,
  type LabOutcome,
  type LabOutcomeFacts,
  type LabProtocolCurve,
  type LabRate,
  type LabSection,
  type LabSettings,
  type LabSettingsWire,
  type LabSwitch,
  type LabSyntheticSet,
  type LabSyntheticSetWire,
  type LabTrial,
  type LabTrialWire,
} from '../types/lab.types';

type Obj = Record<string, unknown>;

/** A JSON column as an object/array: objects pass, JSON text is parsed, anything else (or unparsable text) is null. */
export function jsonOf(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return null;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return null;
    }
  }
  return typeof v === 'object' ? v : null;
}

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A member by name, case-insensitively (camelCase from the API, PascalCase from a stored C# record). */
export function pick(o: unknown, name: string): unknown {
  if (!isObj(o)) return undefined;
  if (name in o) return o[name];
  const lower = name.toLowerCase();
  for (const k of Object.keys(o)) if (k.toLowerCase() === lower) return o[k];
  return undefined;
}

/** A finite number from a number or a decimal string; anything else is null. */
export function numOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function strOf(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() ? v : null;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return null;
}

export function boolOf(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function ids(v: unknown): number[] {
  return arr(v)
    .map(numOf)
    .filter((n): n is number => n !== null);
}

function strings(v: unknown): string[] {
  return arr(v)
    .map(strOf)
    .filter((s): s is string => s !== null);
}

/** The engine's `linked | withheld | none`; without one, an id is linked and no id is `unknown` (cannot tell withheld). */
export function linkStateOf(
  id: number | null | undefined,
  state: string | null | undefined,
): LabLinkState | 'unknown' {
  const s = (state ?? '').toLowerCase();
  if (s === 'linked' || s === 'withheld' || s === 'none') return s;
  return id ? 'linked' : 'unknown';
}

export function outcomeOf(v: string | null | undefined): LabOutcome | null {
  return (LAB_OUTCOMES as readonly string[]).includes(v ?? '') ? (v as LabOutcome) : null;
}

// ── settings ──

export function settingsOf(w: LabSettingsWire): LabSettings {
  const rec = (f: (k: LabSwitch) => boolean | null) =>
    Object.fromEntries(LAB_SWITCHES.map((k) => [k, f(k)])) as Record<LabSwitch, boolean | null>;
  return {
    tenantId: numOf(w.tenantId),
    organisation: rec((k) => boolOf(w[k])),
    platform: rec((k) => boolOf(pick(w.platform, k))),
    effective: rec((k) => boolOf(pick(w.effective, k))),
    paused: (w.organisationPaused ?? w.paused) === true,
    platformEnabled: boolOf(w.platformEnabled),
    workerEnabled: boolOf(w.workerEnabled),
    maxActiveInvestigations: numOf(w.maxActiveInvestigationsPerOrganisation),
    maxInterventions: numOf(w.maxInterventions),
    maxCoalitions: numOf(w.maxCoalitionsPerAttribution),
    version: numOf(w.version),
    updatedAtUtc: strOf(w.updatedAtUtc),
  };
}

// ── investigations ──

export function investigationSummaryOf(w: LabInvestigationSummaryWire): LabInvestigationSummary {
  const outcome = outcomeOf(w.outcome);
  return {
    investigationId: numOf(w.id ?? w.investigationId) ?? 0,
    questionId: numOf(w.questionId),
    questionTitle: strOf(w.questionTitle),
    kind: w.kind,
    subjectKind: strOf(w.subjectKind),
    subjectId: numOf(w.subjectId),
    trigger: strOf(w.trigger),
    status: w.status,
    statusReason: strOf(w.statusReason),
    outcome,
    outcomeRaw: outcome ? null : strOf(w.outcome),
    outcomeReason: strOf(w.outcomeReason),
    trialCount: numOf(w.trialCount),
    computeSeconds: numOf(w.computeSeconds),
    llmTokens: numOf(w.llmTokens),
    elapsedSeconds: numOf(w.elapsedSeconds),
    mandateId: numOf(w.mandateId),
    remainingTrials: numOf(w.remainingTrials),
    remainingComputeSeconds: numOf(w.remainingComputeSeconds),
    budgetState:
      w.budgetState === 'withheld' || w.budgetState === 'none' || w.budgetState === 'linked'
        ? w.budgetState
        : w.remainingTrials != null || w.remainingComputeSeconds != null
          ? 'linked'
          : 'unknown',
    closestPrior: {
      findingId: numOf(w.closestPriorFindingId),
      summary: strOf(w.closestPriorSummary),
      state: linkStateOf(numOf(w.closestPriorFindingId), w.closestPriorState),
    },
    createdAtUtc: strOf(w.createdAtUtc),
    updatedAtUtc: strOf(w.updatedAtUtc),
  };
}

function intervalOf(v: unknown): LabInterval | null {
  if (!isObj(v)) return null;
  const i = {
    estimate: numOf(pick(v, 'estimate') ?? pick(v, 'mean') ?? pick(v, 'value')),
    low: numOf(pick(v, 'low') ?? pick(v, 'lower')),
    high: numOf(pick(v, 'high') ?? pick(v, 'upper')),
  };
  return i.estimate === null && i.low === null && i.high === null ? null : i;
}

export function outcomeFactsOf(v: unknown): LabOutcomeFacts | null {
  const o = jsonOf(v);
  if (!isObj(o)) return null;
  return {
    minimumUsefulGain: numOf(pick(o, 'minimumUsefulGain') ?? pick(o, 'minimumGain')),
    unit: strOf(pick(o, 'unit')) ?? 'R per opportunity',
    idealised: intervalOf(pick(o, 'idealised')),
    realistic: intervalOf(pick(o, 'realistic')),
    independentEpisodes: numOf(pick(o, 'independentEpisodes') ?? pick(o, 'episodes')),
    rule: strOf(pick(o, 'rule')),
  };
}

export function counterEvidenceOf(v: unknown): LabCounterEvidence | null {
  const o = jsonOf(v);
  if (o === null) return typeof v === 'string' && v.trim() ? { summary: v, items: [] } : null;
  if (Array.isArray(o)) {
    const items = o
      .map((x) => strOf(x) ?? strOf(pick(x, 'summary')) ?? strOf(pick(x, 'text')))
      .filter((s): s is string => s !== null);
    return items.length ? { summary: null, items } : null;
  }
  if (!isObj(o)) return null;
  const items = arr(pick(o, 'items') ?? pick(o, 'evidence'))
    .map((x) => strOf(x) ?? strOf(pick(x, 'summary')) ?? strOf(pick(x, 'text')))
    .filter((s): s is string => s !== null);
  const summary = strOf(pick(o, 'summary') ?? pick(o, 'strongest') ?? pick(o, 'text'));
  return summary || items.length ? { summary, items } : null;
}

export function duplicateCheckOf(v: unknown): LabDuplicateCheck | null {
  const o = jsonOf(v);
  if (!isObj(o)) return null;
  const refused = boolOf(pick(o, 'refused')) ?? boolOf(pick(o, 'duplicate'));
  return {
    passed: boolOf(pick(o, 'passed')) ?? (refused === null ? null : !refused),
    reason: strOf(pick(o, 'reason')),
    precedent: strOf(pick(o, 'precedent') ?? pick(o, 'precedentKey')),
  };
}

function refusalOf(v: unknown): { code: string | null; reason: string } | null {
  const o = jsonOf(v);
  if (!isObj(o)) return null;
  const reason = strOf(pick(o, 'reason') ?? pick(o, 'message'));
  return reason ? { code: strOf(pick(o, 'code')), reason } : null;
}

export function investigationOf(w: LabInvestigationWire): LabInvestigation {
  return {
    ...investigationSummaryOf(w),
    designRecordId: numOf(w.designRecordId),
    counterEvidence: counterEvidenceOf(w.counterEvidence ?? w.counterEvidenceJson),
    duplicateCheck: duplicateCheckOf(w.duplicateCheck ?? w.duplicateCheckJson),
    outcomeFacts: outcomeFactsOf(w.outcomeFacts ?? w.outcomeFactsJson),
    reopenCondition: reopenText(w.reopenCondition) ?? reopenText(w.reopenTriggerJson),
    stop: {
      id: numOf(w.stopRecordId),
      state: linkOrNone(numOf(w.stopRecordId), w.stopRecordState),
    },
    finding: { id: numOf(w.findingId), state: linkOrNone(numOf(w.findingId), w.findingState) },
    toolsUsed: strings(w.toolsUsed),
    attributionIds: ids(w.attributionIds),
    calibrationRunIds: ids(w.calibrationRunIds),
    refusal: refusalOf(w.refusalJson),
    createdByActor: strOf(w.createdByActor),
    version: numOf(w.version),
  };
}

/** The reopening condition as words: plain text, or the summary of an `ri-reopen/1` document. */
export function reopenText(v: unknown): string | null {
  if (typeof v === 'string' && v.trim() && jsonOf(v) === null) return v;
  const o = jsonOf(v);
  if (!isObj(o)) return null;
  const words =
    strOf(pick(o, 'summary')) ??
    strOf(pick(o, 'condition')) ??
    strOf(pick(o, 'text')) ??
    strOf(pick(o, 'description')) ??
    strOf(pick(o, 'reason'));
  return words ?? JSON.stringify(o);
}

/** A detail link: the engine's state, else an id is linked and no id is `none` (the record has none yet). */
function linkOrNone(id: number | null, state: string | null | undefined): LabLinkState {
  const s = linkStateOf(id, state);
  return s === 'unknown' ? 'none' : s;
}

// ── trials ──

function variantText(v: unknown): string | null {
  const o = jsonOf(v);
  if (o === null) return strOf(v);
  if (!isObj(o)) return JSON.stringify(o);
  return Object.entries(o)
    .filter(([k]) => k !== 'schema')
    .map(([k, x]) => `${k} ${typeof x === 'object' ? JSON.stringify(x) : String(x)}`)
    .join(' · ');
}

export function trialOf(w: LabTrialWire): LabTrial {
  return {
    trialId: numOf(w.trialId ?? w.id),
    investigationId: numOf(w.investigationId),
    kind: w.kind,
    market: strOf(w.market),
    subjectKey: strOf(w.subjectKey),
    familyKey: strOf(w.familyKey),
    symbol: strOf(w.symbol),
    timeframe: strOf(w.timeframe),
    fromUtc: strOf(w.fromUtc),
    toUtc: strOf(w.toUtc),
    outcomeFamily: strOf(w.outcomeFamily),
    purpose: strOf(w.purpose),
    variant: variantText(w.variant ?? w.variantJson),
    resultDigest: strOf(w.resultDigest),
    computeSeconds: numOf(w.computeSeconds),
    exposureProducerKey: strOf(w.exposureProducerKey),
    strategyTrialId: numOf(w.strategyTrialId),
    recordedAtUtc: strOf(w.recordedAtUtc),
    failure: strOf(w.failure),
    ledgerState: strOf(w.ledgerState),
  };
}

// ── attribution ──

/** The composed sections and how a section name may be written in `hiddenSections`. */
const SECTION_NAMES: Record<keyof LabLinks, string[]> = {
  executionChains: ['executionchains', 'chains', 'sx5'],
  portfolioDivergence: [
    'portfoliodivergence',
    'portfoliodivergences',
    'portfoliodivergenceids',
    'divergence',
    'pi',
  ],
  crossInvestigation: ['crossinvestigation', 'sx6'],
  sdComparison: ['sdcomparison', 'comparison', 'sd'],
  handoff: ['discoveryhandoff', 'discoveryhandoffid', 'handoff'],
};

function section<T>(
  name: keyof LabLinks,
  hidden: readonly string[],
  value: T | null,
): LabSection<T> {
  if (hidden.some((h) => SECTION_NAMES[name].includes(h.toLowerCase()))) return { state: 'hidden' };
  return value === null ? { state: 'none' } : { state: 'visible', value };
}

/**
 * LW-F serves each composed section as `{ hidden, hiddenReason, content }` (`AlphaLabSectionDto`); a stored links document
 * (LW-B's `LabAttributionLinks`) holds the value itself. Returns the value and records a hidden section under `key`.
 */
function sectionValue(
  o: unknown,
  names: readonly string[],
  key: string,
  hidden: string[],
): unknown {
  for (const n of names) {
    const raw = pick(o, n);
    if (raw === undefined) continue;
    if (isObj(raw) && typeof pick(raw, 'hidden') === 'boolean') {
      if (pick(raw, 'hidden') === true) hidden.push(key);
      const c = pick(raw, 'content');
      return jsonOf(c) ?? c ?? null;
    }
    return raw;
  }
  return null;
}

export function linksOf(v: unknown, hiddenSections: readonly string[] = []): LabLinks {
  const o = jsonOf(v);
  const hidden = [...hiddenSections, ...strings(pick(o, 'hiddenSections') ?? pick(o, 'hidden'))];
  const ch = sectionValue(o, ['executionChains'], 'executionChains', hidden);
  const chains: LabChainLinks | null = isObj(ch)
    ? {
        chains: numOf(pick(ch, 'chains')),
        chainIds: ids(pick(ch, 'chainIds')),
        meanSpreadCost: numOf(pick(ch, 'meanSpreadCost')),
        meanDelayCost: numOf(pick(ch, 'meanDelayCost')),
        meanSlippageCost: numOf(pick(ch, 'meanSlippageCost')),
        meanCommissionCost: numOf(pick(ch, 'meanCommissionCost')),
        asOfUtc: strOf(pick(ch, 'asOfUtc')),
      }
    : null;
  const pd = sectionValue(
    o,
    ['portfolioDivergences', 'portfolioDivergenceIds'],
    'portfolioDivergence',
    hidden,
  );
  const cx = sectionValue(o, ['crossInvestigation'], 'crossInvestigation', hidden);
  const sdc = sectionValue(o, ['sdComparison'], 'sdComparison', hidden);
  const cross: LabCrossInvestigation | null = isObj(cx)
    ? {
        investigationId: numOf(pick(cx, 'investigationId')),
        cause: strOf(pick(cx, 'cause')),
        summary: strOf(pick(cx, 'summary')),
        knownAtUtc: strOf(pick(cx, 'knownAtUtc')),
      }
    : null;
  return {
    executionChains: section('executionChains', hidden, chains),
    portfolioDivergence: section('portfolioDivergence', hidden, Array.isArray(pd) ? ids(pd) : null),
    crossInvestigation: section('crossInvestigation', hidden, cross),
    sdComparison: section(
      'sdComparison',
      hidden,
      strOf(sdc) ?? strOf(pick(sdc, 'route')) ?? strOf(pick(sdc, 'key')),
    ),
    handoff: section('handoff', hidden, numOf(pick(o, 'discoveryHandoffId'))),
  };
}

export function firstLossOf(v: unknown): LabFirstLoss | null {
  const o = jsonOf(v);
  if (!isObj(o)) return null;
  const stage = pick(o, 'stage');
  return {
    stage: strOf(stage) ?? 'None',
    rule: strOf(pick(o, 'rule')),
    responsibleStep: strOf(pick(o, 'responsibleStep')),
    firstFillDivergenceUtc: strOf(pick(o, 'firstFillDivergenceUtc')),
    fillDivergenceCause: strOf(pick(o, 'fillDivergenceCause')),
    opportunityId: strOf(pick(o, 'opportunityId')),
    firstDivergenceLabel: strOf(pick(o, 'firstDivergenceLabel')),
    chain: arr(pick(o, 'chain')).map((c, i) => ({
      label:
        strOf(pick(c, 'label')) ??
        strOf(pick(c, 'kind')) ??
        strOf(pick(c, 'opportunityId')) ??
        `Step ${i + 1}`,
      atUtc: strOf(pick(c, 'atUtc') ?? pick(c, 'timeUtc') ?? pick(c, 'decisionUtc')),
      detail: strOf(pick(c, 'detail') ?? pick(c, 'reason') ?? pick(c, 'description')),
    })),
    residual: numOf(pick(o, 'residual')),
    residualExplained: boolOf(pick(o, 'residualExplained')),
    unmatchedLabels: strings(pick(o, 'unmatchedLabels')),
    trace: strOf(pick(o, 'trace')),
  };
}

export function attributionOf(w: LabAttributionWire): LabAttribution {
  const iv = jsonOf(w.interventions ?? w.interventionsJson);
  const sh = jsonOf(w.shares ?? w.sharesJson);
  const grouping = jsonOf(w.groupingJson);
  return {
    attributionId: numOf(w.attributionId ?? w.id) ?? 0,
    investigationId: numOf(w.investigationId),
    status: strOf(w.status),
    designId: numOf(w.designId),
    sourceHash: strOf(w.sourceHash),
    attemptId: numOf(w.attemptId),
    strategyId: numOf(w.strategyId),
    windowFromUtc: strOf(w.windowFromUtc),
    windowToUtc: strOf(w.windowToUtc),
    interventionSetVersion: strOf(w.interventionSetVersion) ?? strOf(pick(iv, 'version')),
    players: arr(pick(iv, 'players')).map((p) => ({
      id: strOf(pick(p, 'id')) ?? '?',
      group: strOf(pick(p, 'group')),
      idealised: strOf(pick(p, 'idealised')),
      realistic: strOf(pick(p, 'realistic')),
      implementedThrough: strOf(pick(p, 'implementedThrough')),
    })),
    missing: arr(pick(iv, 'missing')).map((p) => ({
      id: strOf(pick(p, 'id')) ?? '?',
      heldAt: strOf(pick(p, 'heldAt')),
      reason: strOf(pick(p, 'reason')),
    })),
    entryDelayBars: numOf(pick(iv, 'entryDelayBars')),
    grouped: grouping !== null && !(Array.isArray(grouping) && grouping.length === 0),
    opportunityCount: numOf(w.opportunityCount),
    referenceRisk: numOf(w.referenceRisk),
    idealisedValue: numOf(w.idealisedValue),
    realisticValue: numOf(w.realisticValue),
    method: strOf(pick(sh, 'method')),
    shares: arr(pick(sh, 'shares')).map((s) => ({
      player: strOf(pick(s, 'player')) ?? '?',
      value: numOf(pick(s, 'value')),
      minMarginal: numOf(pick(s, 'minMarginal')),
      maxMarginal: numOf(pick(s, 'maxMarginal')),
      singleStep: numOf(pick(s, 'singleStep')),
    })),
    total: numOf(pick(sh, 'total')),
    interactionResidual: numOf(w.interactionResidual ?? pick(sh, 'interactionResidual')),
    efficiencyError: numOf(w.efficiencyError ?? pick(sh, 'efficiencyError')),
    efficiencyTolerance: numOf(pick(sh, 'efficiencyTolerance')),
    withinTolerance: boolOf(pick(sh, 'withinTolerance')),
    firstLoss: withStage(firstLossOf(w.firstLoss ?? w.firstLossJson), strOf(w.lossStage)),
    links: linksOf(w.links ?? w.linksJson, w.hiddenSections ?? []),
    knownRuleMatch: boolOf(w.knownRuleMatch),
    refusal: refusalOf(w.refusal ?? w.refusalJson),
  };
}

/** The first loss, with the attribution's own `lossStage` when the stored document has none. */
function withStage(fl: LabFirstLoss | null, stage: string | null): LabFirstLoss | null {
  if (!fl) return null;
  return fl.stage === 'None' && stage ? { ...fl, stage } : fl;
}

/** `GET attributions/{id}/coalitions`: LW-F's `{ attributionId, interventionSetVersion, coalitions }`, a page, or an array. */
export function coalitionListOf(v: unknown): LabCoalition[] {
  const o = jsonOf(v);
  const rows = Array.isArray(o) ? o : (jsonOf(pick(o, 'coalitions')) ?? pick(o, 'data') ?? []);
  return Array.isArray(rows) ? rows.map((r) => coalitionOf(r as LabCoalitionWire)) : [];
}

/** One stored coalition (LW-B's `LabCoalitionRecord`, in its writer's casing). */
export function coalitionOf(w: LabCoalitionWire): LabCoalition {
  return {
    mask: numOf(pick(w, 'mask')) ?? 0,
    present: strings(pick(w, 'present')),
    designId: numOf(pick(w, 'designId')),
    value: numOf(pick(w, 'value')),
    trades: numOf(pick(w, 'trades')),
    trialId: numOf(pick(w, 'trialId')),
    replayed: boolOf(pick(w, 'replayed')),
  };
}

// ── synthetic sets ──

/**
 * Defence in depth for FR-AL11 (sealed answer keys): the engine never sends a mechanism field, and the console never
 * shows one even if it did — a spec field whose name says it is part of the answer (strength, plant, null-ness, the known
 * rule, drift, an answer) is dropped before rendering.
 */
export const SEALED_FIELD =
  /answer|mechanism|plant|knownrule|strength|isnull|nulltwin|drift|recoverable/i;

function specText(v: unknown): string {
  if (v === null || v === undefined) return 'not sent';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function syntheticSetOf(w: LabSyntheticSetWire): LabSyntheticSet {
  const specs = jsonOf(w.specs ?? w.specsJson);
  const digests = jsonOf(w.specDigests ?? w.specDigestsJson);
  return {
    syntheticSetId: numOf(w.syntheticSetId ?? w.id) ?? 0,
    name: w.name,
    platform: w.platform ?? w.tenantId === null,
    caseCount: numOf(w.caseCount) ?? (Array.isArray(specs) ? specs.length : null),
    generatorVersion: strOf(w.generatorVersion),
    specs: arr(specs).map((s, index) => ({
      index,
      fields: isObj(s)
        ? Object.entries(s)
            .filter(([k]) => !SEALED_FIELD.test(k))
            .map(([k, x]) => [k, specText(x)] as [string, string])
        : [],
    })),
    specDigests: Array.isArray(digests)
      ? strings(digests)
      : isObj(digests)
        ? Object.values(digests)
            .map(strOf)
            .filter((s): s is string => s !== null)
        : [],
    answerKeyDigest: strOf(w.answerKeyDigest),
    seedNamespace: strOf(w.seedNamespace),
    purpose: strOf(w.purpose),
    frozenAtUtc: strOf(w.frozenAtUtc),
  };
}

// ── calibration ──

function rateOf(v: unknown): LabRate {
  return {
    positive: numOf(pick(v, 'positive')),
    n: numOf(pick(v, 'n')),
    rate: numOf(pick(v, 'rate')),
    low: numOf(pick(v, 'low')),
    high: numOf(pick(v, 'high')),
  };
}

function protocolOf(p: unknown): LabProtocolCurve {
  return {
    protocol: strOf(pick(p, 'protocol')) ?? 'not sent',
    cells: arr(pick(p, 'cells')).map((c) => ({
      cell: strOf(pick(c, 'cell')) ?? '?',
      strengthPips: numOf(pick(c, 'strengthPips')),
      episodes: numOf(pick(c, 'episodes')),
      variants: numOf(pick(c, 'variants')),
      recovered: rateOf(pick(c, 'recovered')),
    })),
    nulls: arr(pick(p, 'nulls')).map((c) => ({
      point: strOf(pick(c, 'point')) ?? '?',
      episodes: numOf(pick(c, 'episodes')),
      variants: numOf(pick(c, 'variants')),
      admitted: rateOf(pick(c, 'admitted')),
      withinBar: boolOf(pick(c, 'withinBar')),
    })),
    cellsProduced: numOf(pick(p, 'cellsProduced')),
    worstNullAdmission: numOf(pick(p, 'worstNullAdmission')),
    minNullsPerPoint: numOf(pick(p, 'minNullsPerPoint')),
    nullPointsWithinBar: numOf(pick(p, 'nullPointsWithinBar')),
  };
}

/** The 5% bar of `AL-1.calibration-null` (LW-D `CalibrationLimits.NullAdmissionBar`); the document's own value wins. */
export const NULL_ADMISSION_BAR = 0.05;

export function calibrationOf(w: LabCalibrationRunWire): LabCalibrationRun {
  const doc = jsonOf(w.curve ?? w.curveJson);
  const grid = jsonOf(pick(doc, 'grid') ?? w.gridJson);
  const nums = (v: unknown) =>
    arr(v)
      .map(numOf)
      .filter((n): n is number => n !== null);
  return {
    calibrationRunId: numOf(w.calibrationRunId ?? w.id) ?? 0,
    investigationId: numOf(w.investigationId),
    protocolVersion: strOf(w.protocolVersion),
    syntheticSetId: numOf(w.syntheticSetId),
    status: strOf(w.status),
    statusReason: strOf(w.statusReason),
    completedAtUtc: strOf(w.completedAtUtc),
    schema: strOf(pick(doc, 'schema')),
    setName: strOf(pick(doc, 'setName')) ?? strOf(w.syntheticSetName),
    source: strOf(pick(doc, 'source')),
    nullAdmissionBar: numOf(pick(doc, 'nullAdmissionBar')) ?? NULL_ADMISSION_BAR,
    significanceBar: numOf(pick(doc, 'significanceBar')),
    strengths: nums(pick(grid, 'strengthsPips')),
    episodes: nums(pick(grid, 'episodes')),
    variants: nums(pick(grid, 'variants')),
    protocols: arr(pick(doc, 'protocols')).map(protocolOf),
    evaluations: numOf(pick(doc, 'evaluations')) ?? numOf(w.evaluationCount),
    trialsRecorded: numOf(pick(doc, 'trialsRecorded')) ?? numOf(w.trialCount),
    caseRefusals: strings(pick(doc, 'caseRefusals')),
    outcomesDigest: strOf(pick(doc, 'outcomesDigest')),
    evidenceLinks: evidenceOf(w.evidenceLinks),
  };
}

/** Evidence paths: a list of paths, a document listing them (`links` / `files` / `paths`), or its string values. */
function evidenceOf(v: unknown): string[] {
  const o = jsonOf(v);
  if (Array.isArray(o))
    return o.map((x) => strOf(x) ?? strOf(pick(x, 'path'))).filter((x): x is string => !!x);
  if (!isObj(o)) return typeof v === 'string' && v.trim() ? [v] : [];
  const list = pick(o, 'links') ?? pick(o, 'files') ?? pick(o, 'paths');
  if (Array.isArray(list)) return evidenceOf(list);
  return Object.values(o)
    .map(strOf)
    .filter((x): x is string => !!x);
}
